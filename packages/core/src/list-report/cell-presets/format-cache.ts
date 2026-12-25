import { perLocales } from '../number-format';

/** The same options give the same key whatever their order; an option set to `undefined` counts as not set. */
export function optionsKey(options: object): string {
  return JSON.stringify(
    Object.entries(options)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );
}

/**
 * One `Intl` object per options and resolved locale list, shared by every cell preset (building one costs
 * milliseconds): see `perLocales` for the runtime default and the server.
 */
export function formatterCache<Options extends object, Format>(make: (locales: string[] | undefined, options: Options) => Format) {
  const byOptions = new Map<string, Map<string, Format>>();
  return (locales: string[] | undefined, options: Options): Format => {
    const key = optionsKey(options);
    let byLocales = byOptions.get(key);
    if (!byLocales) byOptions.set(key, (byLocales = new Map()));
    return perLocales(byLocales, locales, (resolved) => make(resolved, options));
  };
}

export const cellNumberFormat = /* @__PURE__ */ formatterCache(
  (locales, options: Intl.NumberFormatOptions) => new Intl.NumberFormat(locales, options),
);
