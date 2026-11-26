import 'dart:async';

import 'package:flutter/widgets.dart';

import '../data/models.dart';
import '../data/repository.dart';
import '../sync/sync_engine.dart';

enum Phase { onboarding, locked, unlocked }

/// Who is using the app right now, and whether it is locked.
class Session extends ChangeNotifier with WidgetsBindingObserver {
  Session({required this.repo, required this.sync, this.autoLockAfter = const Duration(minutes: 5)});

  final Repository repo;
  final SyncEngine sync;
  final Duration autoLockAfter;

  Phase phase = Phase.onboarding;
  Shop? shop;
  User? user;
  DateTime? _backgroundedAt;
  StreamSubscription<bool>? _sub;

  /// Wrong PIN attempts in a row, and when entry is allowed again.
  int failedAttempts = 0;
  DateTime? lockedUntil;
  static const maxAttempts = 5;
  static const lockout = Duration(seconds: 30);

  bool get isAdmin => user?.isAdmin ?? false;

  Future<void> init() async {
    shop = await repo.getShop();
    phase = shop == null ? Phase.onboarding : Phase.locked;
    // Shop settings or the signed-in user can change from the cloud.
    _sub = repo.changes.listen((_) => unawaited(_reload()));
    WidgetsBinding.instance.addObserver(this);
    notifyListeners();
  }

  Future<void> _reload() async {
    shop = await repo.getShop();
    if (user != null) {
      final fresh = await repo.getUser(user!.id);
      if (fresh == null || fresh.deletedAt != null) {
        lock(); // removed by the owner on another phone
        return;
      }
      user = fresh;
    }
    if (shop == null && phase != Phase.onboarding) {
      phase = Phase.onboarding;
      user = null;
    }
    notifyListeners();
  }

  /// Starts a session for [u] (after registering, restoring or unlocking).
  Future<void> begin(User u, String pin) async {
    shop = await repo.getShop();
    user = u;
    phase = Phase.unlocked;
    failedAttempts = 0;
    lockedUntil = null;
    sync.setCredentials(u.id, pin);
    notifyListeners();
  }

  /// Checks a PIN. Five wrong attempts lock entry for 30 seconds.
  Future<bool> unlock(String userId, String pin) async {
    if (lockedUntil != null && DateTime.now().isBefore(lockedUntil!)) return false;
    final u = await repo.getUser(userId);
    if (u != null && u.deletedAt == null && await repo.hasher.verify(pin, u.pinHash)) {
      await begin(u, pin);
      return true;
    }
    failedAttempts++;
    if (failedAttempts >= maxAttempts) {
      lockedUntil = DateTime.now().add(lockout);
      failedAttempts = 0;
    }
    notifyListeners();
    return false;
  }

  void lock() {
    sync.clearCredentials();
    user = null;
    phase = shop == null ? Phase.onboarding : Phase.locked;
    notifyListeners();
  }

  /// Removes the shop from this phone (cloud data is untouched). Needs an admin PIN.
  Future<bool> logout(String adminPin) async {
    final admins = (await repo.listUsers()).where((u) => u.isAdmin);
    for (final a in admins) {
      if (await repo.hasher.verify(adminPin, a.pinHash)) {
        sync.clearCredentials();
        await repo.wipe();
        shop = null;
        user = null;
        phase = Phase.onboarding;
        notifyListeners();
        return true;
      }
    }
    return false;
  }

  // Auto-lock after five minutes in the background.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      _backgroundedAt ??= DateTime.now();
    } else if (state == AppLifecycleState.resumed) {
      final since = _backgroundedAt;
      _backgroundedAt = null;
      if (phase == Phase.unlocked && since != null && DateTime.now().difference(since) >= autoLockAfter) lock();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_sub?.cancel());
    super.dispose();
  }
}
