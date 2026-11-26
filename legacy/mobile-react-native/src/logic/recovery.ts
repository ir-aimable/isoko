// Recovery codes let the shop owner set a new PIN if they forget it.
// Format: XXXX-XXXX-XXXX from 31 characters that can't be confused when
// written by hand (no 0/O, 1/I/L). 31^12 ≈ 2^59 possibilities.

export const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const RECOVERY_LENGTH = 12;

/**
 * @param randomBytes secure random source (expo-crypto on the phone).
 * Uses rejection sampling so every character is equally likely.
 */
export function generateRecoveryCode(randomBytes: (n: number) => Uint8Array): string {
  const n = RECOVERY_ALPHABET.length;
  const limit = 256 - (256 % n); // discard bytes that would bias the result
  let out = '';
  while (out.length < RECOVERY_LENGTH) {
    for (const b of randomBytes(32)) {
      if (b < limit) out += RECOVERY_ALPHABET[b % n];
      if (out.length === RECOVERY_LENGTH) break;
    }
  }
  return formatRecoveryCode(out);
}

/** What the person typed -> canonical form used for hashing (no dashes, upper case). */
export function normalizeRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/O/g, '0') // keep typos visible as invalid rather than silently "fixing" them
    .replace(/[^A-Z0-9]/g, '');
}

export function formatRecoveryCode(input: string): string {
  const n = normalizeRecoveryCode(input).slice(0, RECOVERY_LENGTH);
  return n.match(/.{1,4}/g)?.join('-') ?? '';
}

export function isCompleteRecoveryCode(input: string): boolean {
  const n = normalizeRecoveryCode(input);
  return n.length === RECOVERY_LENGTH && [...n].every((c) => RECOVERY_ALPHABET.includes(c));
}
