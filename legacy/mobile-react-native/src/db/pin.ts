import bcrypt from 'bcryptjs';
import * as Crypto from 'expo-crypto';
import { generateRecoveryCode, isCompleteRecoveryCode, normalizeRecoveryCode } from '../logic/recovery';

// bcryptjs needs a secure random source for salts; React Native provides it via expo-crypto.
bcrypt.setRandomFallback((len: number) => Array.from(Crypto.getRandomBytes(len)));

// Cost 8 keeps hashing under a second on low-end Android phones. The server
// re-hashes the PIN at cost 10 when the shop registers online.
const ROUNDS = 8;

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function hashPin(pin: string): Promise<string> {
  return bcrypt.hash(pin, ROUNDS);
}

export function verifyPin(pin: string, hash: string): Promise<boolean> {
  return bcrypt.compare(pin, hash);
}

/** A fresh recovery code (shown once) and the hash that is stored. */
export async function newRecoveryCode(): Promise<{ code: string; hash: string }> {
  const code = generateRecoveryCode((n) => Crypto.getRandomBytes(n));
  return { code, hash: await bcrypt.hash(normalizeRecoveryCode(code), ROUNDS) };
}

export async function verifyRecoveryCode(input: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash || !isCompleteRecoveryCode(input)) return false;
  return bcrypt.compare(normalizeRecoveryCode(input), hash);
}

/** PINs that are too easy to guess. */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1{3}$/.test(pin)) return true; // 1111
  const seqUp = '0123456789';
  const seqDown = '9876543210';
  return seqUp.includes(pin) || seqDown.includes(pin);
}
