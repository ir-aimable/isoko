import { translate } from '../i18n';

// Month names come from the current language (comma-separated in the dictionaries).
const monthsShort = () => translate('dates.monthsShort').split(',');
const monthsLong = () => translate('dates.monthsLong').split(',');

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function addMonths(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function pad(n: number) {
  return String(n).padStart(2, '0');
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${d.getDate()} ${monthsShort()[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDateTime(iso: string): string {
  return `${formatDate(iso)}, ${formatTime(iso)}`;
}

export function formatMonth(d: Date): string {
  return `${monthsLong()[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDayLabel(d: Date): string {
  const today = startOfDay(new Date());
  if (isSameDay(d, today)) return translate('dates.today');
  if (isSameDay(d, addDays(today, -1))) return translate('dates.yesterday');
  return formatDate(d);
}

export function relativeTime(iso: string | null): string {
  if (!iso) return translate('dates.never');
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return translate('dates.justNow');
  if (min < 60) return translate('dates.minutesAgo', { n: min });
  const h = Math.round(min / 60);
  if (h < 24) return translate('dates.hoursAgo', { n: h });
  return formatDate(iso);
}
