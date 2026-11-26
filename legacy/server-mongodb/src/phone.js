// One phone number, one spelling. Everything is stored as E.164, e.g. +250790728121.
//
//   0790728121 · 079 072 8121 · 790728121 · 250790728121 · +250 79 072 8121 · 00250790728121
//     -> +250790728121
//
// Rwandan numbers are 9 digits after the country code and start with 7 (mobile)
// or 2 (landline). Numbers from other countries must be written with + or 00.
// The same rules live in mobile/src/logic/phone.ts; test/phone.test.js keeps them aligned.

const RWANDA = '250';

function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let s = input.trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;

  if (s.startsWith('+')) {
    const digits = s.slice(1);
    if (!/^\d+$/.test(digits)) return null;
    if (digits.startsWith(RWANDA)) return /^250[27]\d{8}$/.test(digits) ? `+${digits}` : null;
    return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null; // other countries (E.164)
  }

  if (!/^\d+$/.test(s)) return null;
  if (/^250[27]\d{8}$/.test(s)) return `+${s}`;
  if (/^0[27]\d{8}$/.test(s)) return `+${RWANDA}${s.slice(1)}`;
  if (/^[27]\d{8}$/.test(s)) return `+${RWANDA}${s}`;
  return null;
}

/**
 * Spellings a number may have been saved under before numbers were normalised.
 * Used when looking a shop up, so older records are still found.
 */
function phoneVariants(normalized) {
  const variants = new Set([normalized]);
  if (normalized.startsWith(`+${RWANDA}`)) {
    const national = normalized.slice(4); // 790728121
    variants.add(`0${national}`).add(national).add(`${RWANDA}${national}`).add(`00${RWANDA}${national}`);
  }
  return [...variants];
}

module.exports = { normalizePhone, phoneVariants };
