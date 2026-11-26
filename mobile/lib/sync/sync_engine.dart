import 'dart:async';

import 'package:flutter/foundation.dart';

import '../data/models.dart';
import '../data/repository.dart';
import 'api_client.dart';

// Offline-first synchronisation with the cloud.
//
//  1. Every local write also puts the record in the outbox (same transaction).
//  2. Sync pushes the outbox, then pulls "everything after my cursor".
//     The cursor is a per-shop revision number stamped by PostgreSQL, so phone
//     clock errors can never cause a missed record.
//  3. A refused record (e.g. a credit sale over the limit made on two phones at
//     once) leaves the outbox and appears under Settings → Sync issues.
//
// Sync runs a couple of seconds after each change, when the internet comes
// back, every two minutes, and when the person taps the sync badge.

enum SyncState { idle, syncing, offline, error, notLinked, needsUnlock, phoneTaken }

class SyncEngine extends ChangeNotifier {
  SyncEngine({
    required this.repo,
    required this.api,
    Stream<bool>? online,
    this.interval = const Duration(minutes: 2),
    this.debounce = const Duration(seconds: 2),
  }) : _online = online;

  final Repository repo;
  final ApiClient api;
  final Stream<bool>? _online;
  final Duration interval;
  final Duration debounce;

  SyncState state = SyncState.notLinked;
  int pending = 0;
  int issues = 0;
  DateTime? lastSyncedAt;
  String? lastError;

  String? _userId;
  String? _pin;
  Future<void>? _running;
  bool _again = false;
  Timer? _debounceTimer;
  Timer? _ticker;
  final _subs = <StreamSubscription<Object?>>[];

  /// The signed-in person's PIN, held in memory only while the app is unlocked,
  /// so the engine can log in to the cloud when its token expires.
  void setCredentials(String userId, String pin) {
    _userId = userId;
    _pin = pin;
    if (state == SyncState.needsUnlock) state = SyncState.idle;
    unawaited(syncNow());
  }

  void clearCredentials() {
    _userId = null;
    _pin = null;
  }

  Future<void> start() async {
    final last = await repo.getMeta('last_synced_at');
    lastSyncedAt = last == null ? null : DateTime.tryParse(last);
    state = await repo.getMeta('cloud_registered') == '1' ? SyncState.idle : SyncState.notLinked;
    await _refreshCounts();
    _subs.add(repo.changes.listen((local) {
      unawaited(_refreshCounts());
      if (!local) return;
      _debounceTimer?.cancel();
      _debounceTimer = Timer(debounce, () => unawaited(syncNow()));
    }));
    if (_online != null) {
      _subs.add(_online.listen((up) {
        if (up) unawaited(syncNow());
      }));
    }
    _ticker = Timer.periodic(interval, (_) => unawaited(syncNow()));
    unawaited(syncNow());
  }

  Future<void> _refreshCounts() async {
    pending = await repo.pendingCount();
    issues = (await repo.syncIssues()).length;
    notifyListeners();
  }

  /// Runs one sync. If one is already running, another follows it.
  Future<void> syncNow() {
    if (_running != null) {
      _again = true;
      return _running!;
    }
    final run = _loop();
    _running = run;
    return run.whenComplete(() => _running = null);
  }

  Future<void> _loop() async {
    do {
      _again = false;
      await _syncOnce();
    } while (_again);
  }

  Future<void> _syncOnce() async {
    if (await repo.getShop() == null) return;
    state = SyncState.syncing;
    lastError = null;
    notifyListeners();
    try {
      try {
        await _exchange(await _token());
      } on ApiException catch (e) {
        if (e.status != 401 || _pin == null) rethrow;
        // Token expired or the PIN changed: log in again once.
        await repo.setMeta('auth_token', null);
        await _exchange(await _token());
      }
      lastSyncedAt = DateTime.now();
      await repo.setMeta('last_synced_at', lastSyncedAt!.toUtc().toIso8601String());
      state = SyncState.idle;
    } on _NeedsUnlock {
      state = await repo.getMeta('cloud_registered') == '1' ? SyncState.needsUnlock : SyncState.notLinked;
    } on _PhoneTaken {
      state = SyncState.phoneTaken;
    } on NetworkException {
      state = SyncState.offline;
    } on ApiException catch (e) {
      state = SyncState.error;
      lastError = e.message;
    } catch (e) {
      state = SyncState.error;
      lastError = '$e';
      debugPrint('sync failed: $e');
    }
    await _refreshCounts();
  }

  /// A cloud token: saved one, or log in / register with the in-memory PIN.
  Future<String> _token() async {
    final saved = await repo.getMeta('auth_token');
    if (saved != null) return saved;
    final userId = _userId;
    final pin = _pin;
    if (userId == null || pin == null) throw _NeedsUnlock();
    final shop = (await repo.getShop())!;

    Map<String, dynamic> session;
    if (await repo.getMeta('cloud_registered') != '1') {
      final user = await repo.getUser(userId);
      if (user == null || !user.isOwner) throw _NeedsUnlock(); // only the owner can link the shop
      try {
        session = await api.register(
          shop: {
            'id': shop.id, 'shop_name': shop.shopName, 'phone': shop.phone, 'location': shop.location,
            'tax_rate_bp': shop.taxRateBp, 'low_stock_threshold': shop.lowStockThreshold, 'currency': shop.currency,
            'recovery_hash': shop.recoveryHash, 'created_at': shop.createdAt,
          },
          owner: {'id': user.id, 'full_name': user.fullName},
          pin: pin,
        );
      } on ApiException catch (e) {
        if (e.code == 'PHONE_TAKEN') throw _PhoneTaken();
        if (e.code != 'ALREADY_REGISTERED') rethrow;
        session = await api.login(phone: shop.phone, pin: pin, userId: userId); // an earlier attempt got through
      }
      await repo.setMeta('cloud_registered', '1');
    } else {
      session = await api.login(phone: shop.phone, pin: pin, userId: userId);
    }
    final token = session['token'] as String;
    await repo.setMeta('auth_token', token);
    return token;
  }

  Future<void> _exchange(String token) async {
    // Push everything queued, in batches.
    while (true) {
      final batch = await repo.outboxBatch();
      if (batch.changes.isEmpty) break;
      final res = await api.push(token, batch.changes);
      await repo.confirmPush(
        accepted: [for (final a in (res['accepted'] as List).cast<Map<String, dynamic>>()) (table: a['table'] as String, id: a['id'] as String)],
        rejected: [
          for (final r in (res['rejected'] as List).cast<Map<String, dynamic>>())
            (table: r['table'] as String, id: r['id'] as String, code: r['code'] as String, reason: r['reason'] as String),
        ],
        stamps: batch.stamps,
        cloudCopies: {
          for (final r in (res['rejected'] as List).cast<Map<String, dynamic>>())
            if (r['current'] is Map) '${r['table']}/${r['id']}': (r['current'] as Map).cast<String, dynamic>(),
        },
      );
      if (batch.changes.length < 200) break;
    }
    // Then pull everything newer than our cursor.
    var cursor = int.tryParse(await repo.getMeta('sync_cursor') ?? '') ?? 0;
    while (true) {
      final page = await api.pull(token, cursor);
      await repo.applyPull((page['changes'] as Map).cast<String, dynamic>());
      cursor = page['cursor'] as int;
      await repo.setMeta('sync_cursor', '$cursor');
      if (page['hasMore'] != true) break;
    }
  }

  /// Puts a shop that already exists in the cloud onto this (empty) phone.
  /// Returns the signed-in user.
  Future<User> restore({required String phone, required String pin}) async {
    final session = await api.login(phone: phone, pin: pin);
    return _adoptSession(session, pin);
  }

  /// Owner forgot the PIN: resets it in the cloud with the recovery code and
  /// loads the shop. Returns the user and the next recovery code (show it once).
  Future<({User user, String nextCode})> recoverOnline({required String phone, required String code, required String newPin}) async {
    final next = await repo.hasher.newRecoveryCode();
    final session = await api.recover(phone: phone, recoveryCode: code, newPin: newPin, newRecoveryHash: next.hash);
    final user = await _adoptSession(session, newPin);
    return (user: user, nextCode: next.code);
  }

  Future<User> _adoptSession(Map<String, dynamic> session, String pin) async {
    final shop = (session['shop'] as Map).cast<String, dynamic>();
    final user = (session['user'] as Map).cast<String, dynamic>();
    final current = await repo.getShop();
    if (current == null || current.id != shop['id']) {
      await repo.wipe();
      await repo.setMeta('sync_cursor', '0');
    }
    await repo.saveSession(shop: shop, user: user);
    await repo.setMeta('cloud_registered', '1');
    await repo.setMeta('auth_token', session['token'] as String);
    await _exchange(session['token'] as String);
    lastSyncedAt = DateTime.now();
    await repo.setMeta('last_synced_at', lastSyncedAt!.toUtc().toIso8601String());
    _userId = user['id'] as String;
    _pin = pin;
    state = SyncState.idle;
    await _refreshCounts();
    return (await repo.getUser(user['id'] as String))!;
  }

  @override
  void dispose() {
    _debounceTimer?.cancel();
    _ticker?.cancel();
    for (final s in _subs) {
      unawaited(s.cancel());
    }
    super.dispose();
  }
}

class _NeedsUnlock implements Exception {}

class _PhoneTaken implements Exception {}
