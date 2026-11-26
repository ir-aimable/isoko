// One phone number, one spelling. Stored as E.164 (+250790728121), shown as 079 072 8121.
// Same rules as server/src/phone.js (both are covered by tests).
//
//   0790728121 · 079 072 8121 · 790728121 · 250790728121 · +250 79 072 8121 · 00250790728121
//     -> +250790728121

const RWANDA = '250';

/** The stored form, or null if this isn't a phone number. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;

  if (s.startsWith('+')) {
    const digits = s.slice(1);
    if (!/^\d+$/.test(digits)) return null;
    if (digits.startsWith(RWANDA)) return /^250[27]\d{8}$/.test(digits) ? `+${digits}` : null;
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null; // other countries
  }

  if (!/^\d+$/.test(s)) return null;
  if (/^250[27]\d{8}$/.test(s)) return `+${s}`;
  if (/^0[27]\d{8}$/.test(s)) return `+${RWANDA}${s.slice(1)}`;
  if (/^[27]\d{8}$/.test(s)) return `+${RWANDA}${s}`;
  return null;
}

/** How a number is shown: Rwandan numbers the familiar local way, others as stored. */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  const n = normalizePhone(phone);
  if (n && n.startsWith(`+${RWANDA}`)) {
    const local = `0${n.slice(4)}`; // 0790728121
    return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
  }
  return n ?? phone;
}
