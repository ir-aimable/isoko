// One phone number, one spelling: E.164, e.g. +250788123456.
// Same rules as server/src/phone.js; both test suites read shared/phone_cases.json.

const _rwanda = '250';

String? normalizePhone(String? input) {
  if (input == null) return null;
  var s = input.trim().replaceAll(RegExp(r'[\s\-().]'), '');
  if (s.startsWith('00')) s = '+${s.substring(2)}';

  if (s.startsWith('+')) {
    final digits = s.substring(1);
    if (!RegExp(r'^\d+$').hasMatch(digits)) return null;
    if (digits.startsWith(_rwanda)) return RegExp(r'^250[27]\d{8}$').hasMatch(digits) ? '+$digits' : null;
    return RegExp(r'^[1-9]\d{7,14}$').hasMatch(digits) ? '+$digits' : null;
  }

  if (!RegExp(r'^\d+$').hasMatch(s)) return null;
  if (RegExp(r'^250[27]\d{8}$').hasMatch(s)) return '+$s';
  if (RegExp(r'^0[27]\d{8}$').hasMatch(s)) return '+$_rwanda${s.substring(1)}';
  if (RegExp(r'^[27]\d{8}$').hasMatch(s)) return '+$_rwanda$s';
  return null;
}

/// +250788123456 -> "0788 123 456" (how Rwandans write it). Others unchanged.
String formatPhone(String? phone) {
  if (phone == null || phone.isEmpty) return '';
  final m = RegExp(r'^\+250(\d{3})(\d{3})(\d{3})$').firstMatch(phone);
  if (m == null) return phone;
  return '0${m.group(1)} ${m.group(2)} ${m.group(3)}';
}
