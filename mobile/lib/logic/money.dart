// Money is whole Rwandan francs (int): RWF has no minor unit in daily use, so
// there is no floating-point rounding anywhere. Tax rates are basis points
// (1800 = 18 %). The server computes totals with exactly the same formula
// (server/db/migrations/001_schema.sql, view sale_totals).

/// Tax on [subtotal] at [taxRateBp] basis points, rounded half-up to a whole franc.
int taxFor(int subtotal, int taxRateBp) => (subtotal * taxRateBp + 5000) ~/ 10000;

String _groupDigits(int value) {
  final s = value.abs().toString();
  final out = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) out.write(',');
    out.write(s[i]);
  }
  return out.toString();
}

/// 12500 -> "RWF 12,500"; with currency '' -> "12,500".
String formatMoney(int amount, [String currency = 'RWF']) {
  final sign = amount < 0 ? '-' : '';
  final digits = _groupDigits(amount);
  return currency.isEmpty ? '$sign$digits' : '$sign$currency $digits';
}

String formatNumber(int n) => (n < 0 ? '-' : '') + _groupDigits(n);

/// What the person typed ("12,500", "12 500") -> 12500. Null if it is not a whole amount.
int? parseAmount(String text) {
  final cleaned = text.replaceAll(RegExp(r'[\s,]'), '');
  if (cleaned.isEmpty || !RegExp(r'^\d{1,12}$').hasMatch(cleaned)) return null;
  return int.parse(cleaned);
}

/// 1800 -> "18", 1850 -> "18.5", 1825 -> "18.25".
String formatPercent(int bp) {
  final whole = bp ~/ 100;
  final frac = bp % 100;
  if (frac == 0) return '$whole';
  return frac % 10 == 0 ? '$whole.${frac ~/ 10}' : '$whole.${frac.toString().padLeft(2, '0')}';
}

/// "18" -> 1800, "18.5" -> 1850. Null if not a percentage between 0 and 100 with at most 2 decimals.
int? parsePercent(String text) {
  final m = RegExp(r'^(\d{1,3})(?:[.,](\d{1,2}))?$').firstMatch(text.trim());
  if (m == null) return null;
  final bp = int.parse(m.group(1)!) * 100 + int.parse((m.group(2) ?? '0').padRight(2, '0'));
  return bp <= 10000 ? bp : null;
}
