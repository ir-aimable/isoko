import '../i18n/i18n.dart';

// Month names come from the current language (comma-separated in the dictionaries).
List<String> _monthsShort() => tr('dates.monthsShort').split(',');
List<String> _monthsLong() => tr('dates.monthsLong').split(',');

DateTime startOfDay(DateTime d) => DateTime(d.year, d.month, d.day);
DateTime addDays(DateTime d, int n) => DateTime(d.year, d.month, d.day + n);
DateTime startOfMonth(DateTime d) => DateTime(d.year, d.month);
DateTime addMonths(DateTime d, int n) => DateTime(d.year, d.month + n);
bool isSameDay(DateTime a, DateTime b) => a.year == b.year && a.month == b.month && a.day == b.day;

String _two(int n) => n.toString().padLeft(2, '0');

DateTime _local(Object d) => d is DateTime ? d.toLocal() : DateTime.parse(d as String).toLocal();

/// "14:05"
String formatTime(Object iso) {
  final d = _local(iso);
  return '${_two(d.hour)}:${_two(d.minute)}';
}

/// "26 Nov 2026"
String formatDate(Object iso) {
  final d = _local(iso);
  return '${d.day} ${_monthsShort()[d.month - 1]} ${d.year}';
}

String formatDateTime(Object iso) => '${formatDate(iso)}, ${formatTime(iso)}';

/// "November 2026"
String formatMonth(DateTime d) => '${_monthsLong()[d.month - 1]} ${d.year}';

/// "Today", "Yesterday" or the date.
String formatDayLabel(DateTime d) {
  final today = startOfDay(DateTime.now());
  if (isSameDay(d, today)) return tr('dates.today');
  if (isSameDay(d, addDays(today, -1))) return tr('dates.yesterday');
  return formatDate(d);
}

String relativeTime(DateTime? when) {
  if (when == null) return tr('dates.never');
  final min = DateTime.now().difference(when).inMinutes;
  if (min < 1) return tr('dates.justNow');
  if (min < 60) return tr('dates.minutesAgo', {'n': min});
  final h = (min / 60).round();
  if (h < 24) return tr('dates.hoursAgo', {'n': h});
  return formatDate(when);
}
