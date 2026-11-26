import 'dart:isolate';

import 'package:bcrypt/bcrypt.dart';
import 'package:flutter/foundation.dart' show kIsWeb;

import '../logic/recovery.dart';

/// PINs and recovery codes are only ever stored as bcrypt hashes.
///
/// Cost 8 keeps hashing under a second on low-end Android phones; the server
/// re-hashes the owner PIN at cost 10 when the shop registers. Hashing runs in
/// a background isolate so the screen never freezes.
class Hasher {
  const Hasher({this.rounds = 8}) : _isolate = true;

  /// Fast hashing on the calling isolate, for tests.
  const Hasher.fast()
      : rounds = 4,
        _isolate = false;

  final int rounds;
  final bool _isolate;

  // Browsers have no isolates: hash on the main thread there.
  Future<T> _run<T>(T Function() work) async => _isolate && !kIsWeb ? Isolate.run(work) : work();

  Future<String> hash(String secret) {
    final r = rounds;
    return _run(() => BCrypt.hashpw(secret, BCrypt.gensalt(logRounds: r)));
  }

  Future<bool> verify(String secret, String? hash) async {
    if (hash == null || hash.isEmpty) return false;
    return _run(() {
      try {
        return BCrypt.checkpw(secret, hash);
      } catch (_) {
        return false;
      }
    });
  }

  /// A fresh recovery code (shown once) and the hash that is stored.
  Future<({String code, String hash})> newRecoveryCode() async {
    final code = generateRecoveryCode();
    return (code: code, hash: await hash(normalizeRecoveryCode(code)));
  }

  Future<bool> verifyRecoveryCode(String input, String? hash) async {
    if (!isCompleteRecoveryCode(input)) return false;
    return verify(normalizeRecoveryCode(input), hash);
  }
}
