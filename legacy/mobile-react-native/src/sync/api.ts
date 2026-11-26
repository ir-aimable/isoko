import * as SecureStore from 'expo-secure-store';
import { getMeta, setMeta } from '../db/database';
import { translate } from '../i18n';

const TOKEN_KEY = 'mpos_token';
export const DEFAULT_API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://mpos-api-vm3y.onrender.com').replace(/\/+$/, '');

export class ApiError extends Error {
  /** Machine-readable reason from the server, e.g. PHONE_TAKEN. */
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** Server errors are in English; show the common ones in the app's language. */
function serverMessage(status: number, error: unknown): string {
  const text = typeof error === 'string' ? error : '';
  if (status === 429) return translate('errors.tooManyAttempts');
  if (status >= 500) return translate('errors.server');
  if (text === 'Wrong phone number or PIN') return translate('errors.wrongPhoneOrPin');
  if (text === 'Wrong phone number or recovery code') return translate('errors.wrongPhoneOrCode');
  if (text.startsWith('This phone number is already used by another shop')) return translate('sync.phoneTaken');
  return text || translate('errors.server');
}

export async function getApiUrl(): Promise<string> {
  return (await getMeta('api_url')) || DEFAULT_API_URL;
}

export async function setApiUrl(url: string): Promise<void> {
  await setMeta('api_url', url.trim().replace(/\/+$/, ''));
}

export async function getToken(): Promise<string | null> {
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function setToken(token: string | null): Promise<void> {
  if (token) await SecureStore.setItemAsync(TOKEN_KEY, token);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export async function request<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; auth?: boolean; baseUrl?: string } = {},
): Promise<T> {
  const base = options.baseUrl ?? (await getApiUrl());
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.auth !== false) {
    const token = await getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  // Render's free plan sleeps when idle and can take ~1 minute to wake up.
  const timer = setTimeout(() => controller.abort(), 75000);
  try {
    const res = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) throw new ApiError(res.status, serverMessage(res.status, data.error), data.code);
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, translate('errors.network'));
  } finally {
    clearTimeout(timer);
  }
}
