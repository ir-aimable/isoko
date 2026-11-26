// Translations: every language must say the same things, with the same blanks to fill in.
import en from '../src/i18n/en';
import fr from '../src/i18n/fr';
import rw from '../src/i18n/rw';
import sw from '../src/i18n/sw';
import { LANGUAGES, translate, currentLanguage } from '../src/i18n';

type Dict = Record<string, unknown>;

function flatten(obj: Dict, prefix = ''): Record<string, string> {
  return Object.entries(obj).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') acc[key] = v;
    else Object.assign(acc, flatten(v as Dict, key));
    return acc;
  }, {});
}

const placeholders = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();

const base = flatten(en as unknown as Dict);
const others = { fr, rw, sw } as const;

describe.each(Object.entries(others))('%s', (_code, dict) => {
  const flat = flatten(dict as unknown as Dict);

  test('has exactly the same keys as English', () => {
    expect(Object.keys(flat).sort()).toEqual(Object.keys(base).sort());
  });

  test('keeps every {{placeholder}} of the English text', () => {
    for (const [key, text] of Object.entries(base)) {
      expect({ key, slots: placeholders(flat[key]) }).toEqual({ key, slots: placeholders(text) });
    }
  });

  test('has no empty text and 12 months', () => {
    for (const [key, text] of Object.entries(flat)) expect({ key, empty: text.trim() === '' }).toEqual({ key, empty: false });
    expect(flat['dates.monthsShort'].split(',')).toHaveLength(12);
    expect(flat['dates.monthsLong'].split(',')).toHaveLength(12);
  });
});

test('English months and plural forms are complete', () => {
  expect(base['dates.monthsShort'].split(',')).toHaveLength(12);
  const pluralBases = Object.keys(base).filter((k) => k.endsWith('_one')).map((k) => k.slice(0, -4));
  for (const b of pluralBases) expect(base[`${b}_other`]).toBeDefined();
});

test('the picker offers the four languages, each named in its own language', () => {
  expect(LANGUAGES.map((l) => l.name)).toEqual(['English', 'Français', 'Ikinyarwanda', 'Kiswahili']);
});

test('translate fills in values, picks plural forms and starts in English', () => {
  expect(currentLanguage()).toBe('en');
  expect(translate('home.salesCount', { count: 1 })).toBe('1 sale');
  expect(translate('home.salesCount', { count: 3 })).toBe('3 sales');
  expect(translate('checkout.complete', { total: 'RWF 7,500' })).toBe('Complete sale · RWF 7,500');
});
