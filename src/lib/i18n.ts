// Minimal i18n, no library: flat key -> template catalogs, `{name}`
// placeholders, English fallback, Intl for numbers.
import en from '../i18n/en.ts';
import sv from '../i18n/sv.ts';

export const LOCALES = ['en', 'sv'] as const;
export type Locale = (typeof LOCALES)[number];
export type Args = Record<string, string | number>;

const CATALOGS: Record<Locale, Record<string, string>> = { en, sv };
const STORAGE_KEY = 'heimdall.locale';

export function isLocale(x: unknown): x is Locale {
  return typeof x === 'string' && (LOCALES as readonly string[]).includes(x);
}

export function detectLocale(stored: string | null, languages: readonly string[]): Locale {
  if (isLocale(stored)) return stored;
  for (const lang of languages) {
    const base = lang.toLowerCase().split('-')[0];
    if (isLocale(base)) return base;
  }
  return 'en';
}

export function loadStoredLocale(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function storeLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* private mode: just don't remember */
  }
}

export interface Translator {
  locale: Locale;
  // Missing key -> `fallback`, or the key itself, so nothing renders empty.
  t(key: string, args?: Args, fallback?: string): string;
  has(key: string): boolean;
  formatNumber(n: number): string;
}

export function createTranslator(locale: Locale): Translator {
  const catalog = CATALOGS[locale];
  // No grouping: pulse widths read as "2500", not "2,500".
  const numbers = new Intl.NumberFormat(locale, { useGrouping: false });
  return {
    locale,
    t(key, args = {}, fallback) {
      const template = catalog[key] ?? (en as Record<string, string>)[key];
      if (template == null) return fallback ?? key;
      return template.replace(/\{(\w+)\}/g, (_, k: string) => (k in args ? String(args[k]) : `{${k}}`));
    },
    has: (key) => key in catalog || key in en,
    formatNumber: (n) => numbers.format(n),
  };
}
