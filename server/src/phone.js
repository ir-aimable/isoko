// One phone number, one spelling: E.164, e.g. +250788123456.
//
//   0788123456 · 078 812 3456 · 788123456 · 250788123456 · +250 78 812 3456 · 00250788123456
//     -> +250788123456
//
// Rwandan numbers are 9 digits after +250 and start with 7 (mobile) or 2 (landline).
// Numbers from other countries must be written with + or 00.
// The same rules live in mobile/lib/logic/phone.dart; both test suites use the same cases.

const RWANDA = '250';

function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;

  if (s.startsWith('+')) {
    const digits = s.slice(1);
    if (!/^\d+$/.test(digits)) return null;
    if (digits.startsWith(RWANDA)) return /^250[27]\d{8}$/.test(digits) ? `+${digits}` : null;
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  }

  if (!/^\d+$/.test(s)) return null;
  if (/^250[27]\d{8}$/.test(s)) return `+${s}`;
  if (/^0[27]\d{8}$/.test(s)) return `+${RWANDA}${s.slice(1)}`;
  if (/^[27]\d{8}$/.test(s)) return `+${RWANDA}${s}`;
  return null;
}

module.exports = { normalizePhone };
