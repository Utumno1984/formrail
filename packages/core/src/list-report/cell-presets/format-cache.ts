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

/**
 * The formatters of one preset instance, over the shared cache: a row costs one lookup, and on the server without
 * `locale`, where the shared cache keeps nothing, a formatter is still chosen once per column. `null`: `Intl`
 * refused the options; the preset shows the raw value and warns, and the table stays up.
 */
export function presetFormats<Key, Options extends object, Format>(
  cache: (locales: string[] | undefined, options: Options) => Format,
  { name, locales, optionsFor, warn }: { name: string; locales: string[] | undefined; optionsFor: (key: Key) => Options; warn: (message: string) => void },
): (key: Key) => Format | null {
  const formats = new Map<Key, Format | null>();
  return (key) => {
    let format = formats.get(key);
    if (format === undefined) {
      try {
        format = cache(locales, optionsFor(key));
      } catch (error) {
        format = null;
        warn(`${name} refused the options, the raw value is shown: ${String(error)}`);
      }
      formats.set(key, format);
    }
    return format;
  };
}

export const cellNumberFormat = /* @__PURE__ */ formatterCache(
  (locales, options: Intl.NumberFormatOptions) => new Intl.NumberFormat(locales, options),
);

export const cellDateFormat = /* @__PURE__ */ formatterCache(
  (locales, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locales, options),
);
