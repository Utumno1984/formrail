import { resolveLocale } from '../calendar/locale';

/**
 * Locales for `Intl.NumberFormat` from the `locale` option of `useListReport` (spec §1.13.3): each
 * structurally invalid tag is dropped (same rule as `resolveLocale`), none left means the runtime
 * default (`undefined`). The library never reads `navigator.language`.
 */
export function resolveLocales(locale: string | readonly string[] | undefined): string[] | undefined {
  const list: readonly unknown[] = typeof locale === 'string' ? [locale] : Array.isArray(locale) ? locale : [];
  const valid = list
    .map((l) => (typeof l === 'string' ? resolveLocale(l) : undefined))
    .filter((l): l is string => l !== undefined);
  return valid.length > 0 ? valid : undefined;
}

/**
 * One `Intl` object per resolved locale list (#1112): building a collator or a number format costs milliseconds, and every
 * List Report mount asked for one. The key is the RESOLVED list (`'en_US'` and `''` share the default's entry, `'de'` and
 * `['de']` share one). Without a usable locale the object follows the runtime default: cached in a browser, where that
 * default is the page's, and built again on every call on a server (no `window`), where it can differ per call.
 */
export function perLocales<T>(cache: Map<string, T>, locales: string[] | undefined, make: (locales: string[] | undefined) => T): T {
  if (!locales && typeof window === 'undefined') return make(undefined);
  const key = locales ? locales.join(',') : '';
  let value = cache.get(key);
  if (value === undefined) {
    value = make(locales);
    cache.set(key, value);
  }
  return value;
}

const formats = new Map<string, Intl.NumberFormat>();

/** `Intl.NumberFormat` of `locale`, one per resolved locale list (see {@link perLocales}), not one per render. */
export function getNumberFormat(locale: string | readonly string[] | undefined): Intl.NumberFormat {
  return perLocales(formats, resolveLocales(locale), (locales) => new Intl.NumberFormat(locales));
}
