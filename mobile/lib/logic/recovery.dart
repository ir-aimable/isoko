import 'dart:math';

// Recovery codes let the shop owner set a new PIN if they forget it.
// Format XXXX-XXXX-XXXX from 31 characters that can't be confused when written
// by hand (no 0/O, 1/I/L): 31^12 ≈ 2^59 possibilities.

const recoveryAlphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const recoveryLength = 12;

String generateRecoveryCode([Random? random]) {
  final rnd = random ?? Random.secure();
  final buf = StringBuffer();
  for (var i = 0; i < recoveryLength; i++) {
    buf.write(recoveryAlphabet[rnd.nextInt(recoveryAlphabet.length)]);
  }
  return formatRecoveryCode(buf.toString());
}

/// What the person typed -> canonical form used for hashing (no dashes, upper case).
String normalizeRecoveryCode(String input) => input.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '');

String formatRecoveryCode(String input) {
  var n = normalizeRecoveryCode(input);
  if (n.length > recoveryLength) n = n.substring(0, recoveryLength);
  final parts = <String>[];
  for (var i = 0; i < n.length; i += 4) {
    parts.add(n.substring(i, min(i + 4, n.length)));
  }
  return parts.join('-');
}

bool isCompleteRecoveryCode(String input) {
  final n = normalizeRecoveryCode(input);
  return n.length == recoveryLength && n.split('').every(recoveryAlphabet.contains);
}
