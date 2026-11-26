import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { getLocales } from 'expo-localization';
import en, { Messages } from './en';
import fr from './fr';
import rw from './rw';
import sw from './sw';

export type Lang = 'en' | 'fr' | 'rw' | 'sw';

/** Shown in the language picker, each in its own language. */
export const LANGUAGES: { code: Lang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'fr', name: 'Français' },
  { code: 'rw', name: 'Ikinyarwanda' },
  { code: 'sw', name: 'Kiswahili' },
];

const DICTS: Record<Lang, Messages> = { en, fr, rw, sw };
const STORAGE_KEY = 'mpos_language'; // kept outside the shop database so it survives logout

// "home.title" style keys from the English dictionary. Plural keys are written
// "x_one" / "x_other" in the dictionary and used as t('x', { count }).
type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];
type StripPlural<K> = K extends `${infer B}_one` ? B : K extends `${infer B}_other` ? B : K;
export type TKey = StripPlural<Leaves<Messages>>;
export type TVars = Record<string, string | number>;

let current: Lang = 'en';

function lookup(dict: unknown, key: string): string | undefined {
  const v = key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), dict);
  return typeof v === 'string' ? v : undefined;
}

/** Translate outside React (errors, receipts, sync messages). Uses the current language. */
export function translate(key: TKey, vars?: TVars): string {
  const dict = DICTS[current];
  let text: string | undefined;
  if (vars && typeof vars.count === 'number') {
    const form = vars.count === 1 ? 'one' : 'other';
    text = lookup(dict, `${key}_${form}`) ?? lookup(en, `${key}_${form}`);
  }
  text = text ?? lookup(dict, key) ?? lookup(en, key) ?? key;
  if (!vars) return text;
  return text.replace(/\{\{(\w+)\}\}/g, (m, name: string) => (vars[name] !== undefined ? String(vars[name]) : m));
}

export function currentLanguage(): Lang {
  return current;
}

function deviceLanguage(): Lang {
  try {
    const code = getLocales()[0]?.languageCode ?? 'en';
    return (['en', 'fr', 'rw', 'sw'] as const).find((l) => l === code) ?? 'en';
  } catch {
    return 'en';
  }
}

/** Load the saved language (or the phone's language on first launch). Call before rendering. */
export async function loadLanguage(): Promise<Lang> {
  let saved: string | null = null;
  try {
    saved = await SecureStore.getItemAsync(STORAGE_KEY);
  } catch {
    saved = null;
  }
  current = saved && saved in DICTS ? (saved as Lang) : deviceLanguage();
  return current;
}

interface I18nValue {
  lang: Lang;
  setLang: (lang: Lang) => Promise<void>;
  t: (key: TKey, vars?: TVars) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);

  const setLang = useCallback(async (next: Lang) => {
    current = next;
    setLangState(next);
    try {
      await SecureStore.setItemAsync(STORAGE_KEY, next);
    } catch {
      // Not saved; the choice still applies until the app restarts.
    }
  }, []);

  // A new function per language makes every screen using t() re-render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const t = useCallback((key: TKey, vars?: TVars) => translate(key, vars), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
