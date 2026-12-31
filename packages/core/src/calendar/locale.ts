import { parseIsoDate, type IsoDate, type IsoMonth, type Weekday } from './date-math';

/**
 * Locale handling of `Calendar` (spec §1.13.3). The locale comes from the `locale` prop, else the
 * runtime default: `undefined` is passed to `Intl`, which in a browser is the user's language and on
 * a server the process locale. The library never reads `navigator.language`. An invalid tag degrades
 * to the runtime default, never an exception.
 */
export function resolveLocale(locale: string | undefined): string | undefined {
  if (locale === undefined) return undefined;
  try {
    // Throws a RangeError on a structurally invalid tag ("en_US", "", "!!").
    return new Intl.Locale(locale).toString();
  } catch {
    return undefined;
  }
}

/**
 * Regions whose week does not start on Monday, from CLDR `weekData.firstDay` (supplemental data).
 * Used only when the engine has no `Intl.Locale#getWeekInfo`/`weekInfo`; every other region starts on
 * Monday (ISO 8601).
 */
const SUNDAY_REGIONS =
  ' AG AS BD BR BS BT BW BZ CA CN CO DM DO ET GT GU HK HN ID IL IN JM JP KE KH KR LA MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW ';
const SATURDAY_REGIONS = ' AE AF BH DJ DZ EG IQ IR JO KW LY OM QA SD SY ';

/** First day of the week of a region (ISO 3166 alpha-2), per the CLDR table above; Monday otherwise. */
export function weekStartForRegion(region: string | undefined): Weekday {
  if (!region || !/^[A-Z]{2}$/.test(region)) return 1;
  // Space-delimited lookup: a whole two-letter code, never a substring across two codes.
  if (SUNDAY_REGIONS.includes(` ${region} `)) return 0;
  if (SATURDAY_REGIONS.includes(` ${region} `)) return 6;
  if (region === 'MV') return 5;
  return 1;
}

interface WeekInfo {
  firstDay?: unknown;
}
interface LocaleWithWeekInfo extends Intl.Locale {
  getWeekInfo?: () => WeekInfo;
  weekInfo?: WeekInfo;
}

/**
 * First day of the week for `locale`, in this order (spec §1.13.3): (1) `Intl.Locale#getWeekInfo()`
 * or the older `weekInfo` accessor, where the engine has one; (2) the CLDR region table above, on the
 * maximized locale's region (`ja` → `JP`, `en` → `US`); (3) Monday. `locale` `undefined` means the
 * runtime default.
 */
export function getWeekStartsOn(locale: string | undefined): Weekday {
  let loc: LocaleWithWeekInfo;
  try {
    loc = new Intl.Locale(resolveLocale(locale) ?? new Intl.DateTimeFormat().resolvedOptions().locale) as LocaleWithWeekInfo;
  } catch {
    return 1;
  }
  let info: WeekInfo | undefined;
  try {
    info = typeof loc.getWeekInfo === 'function' ? loc.getWeekInfo() : loc.weekInfo;
  } catch {
    info = undefined;
  }
  const first = info?.firstDay;
  // weekInfo numbers the days 1 (Monday) ... 7 (Sunday).
  if (typeof first === 'number' && Number.isInteger(first) && first >= 1 && first <= 7) return (first % 7) as Weekday;
  let region = loc.region;
  if (!region) {
    try {
      region = loc.maximize().region;
    } catch {
      region = undefined;
    }
  }
  return weekStartForRegion(region);
}

/** The two buttons of the calendar's title, as the locale writes them ("Mar", "2026"; "3月", "2026年"). */
export interface CalendarTitle {
  month: string;
  year: string;
  /** The year is written before the month. */
  yearFirst: boolean;
}

/** Localized texts of a calendar, all computed with `Intl.DateTimeFormat` in UTC (never shifts). */
export interface CalendarFormatters {
  /** "March 2026" (`YYYY-MM`). */
  month: (month: IsoMonth) => string;
  /** The month (its short or full name) and the year, apart. */
  title: (month: IsoMonth, width: 'short' | 'long') => CalendarTitle;
  /**
   * Some short title of the locale may be too wide for the room between the arrows: the same answer for every month, not for
   * every engine (their language data differs).
   */
  longTitle: boolean;
  /**
   * Weekday name for a column header ("Mon"), 0 = Sunday: the locale's short name, or its narrow
   * name ("M") when some short name of the locale is longer than 4 characters (e.g. `ar-EG`, whose
   * "short" names are the full ones and would not fit a 40px column). The same form for all 7 days.
   */
  weekdayShort: (weekday: Weekday) => string;
  /** Full weekday name ("Monday"), 0 = Sunday. */
  weekdayLong: (weekday: Weekday) => string;
  /** Day of the month, in the locale's digits ("3", "٣"). */
  day: (date: IsoDate) => string;
  /** Full date, the accessible name of a day ("Tuesday, March 3, 2026"). */
  fullDate: (date: IsoDate) => string;
}

/** A `Date` at noon UTC of a calendar date: formatted with `timeZone: 'UTC'` it is always that day. */
export function toUtcDate(date: IsoDate): Date {
  const d = parseIsoDate(date);
  if (!d) throw new RangeError(`toUtcDate: invalid ISO date ${JSON.stringify(date)}`);
  const out = new Date(0);
  // setUTCFullYear, not Date.UTC: Date.UTC maps years 0-99 to 1900-1999.
  out.setUTCFullYear(d.year, d.month - 1, d.day);
  out.setUTCHours(12, 0, 0, 0);
  return out;
}

function formatter(locale: string | undefined, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
}

/** Longest short weekday name used as a column header; longer ones switch the locale to narrow names. */
const MAX_HEADER_LENGTH = 4;

/**
 * Longest short title (month, space, year) kept between the arrows, in characters: 152px for the two buttons, of which 108px
 * for the text. Measured in three engines on 86 locales, with 10% to spare for a wider system font. Arabic, Indic and other
 * scripts have wider letters. An estimate from the month names, never a measure of the page. The names come from the engine's
 * language data, which differs between engines (`et`, `vi`): a server and a browser may answer differently.
 */
const MAX_INLINE_TITLE = 11;
const WIDE_SCRIPT = /[\u0590-\u1dff]/;

/** Formatters for `locale` (already resolved with `resolveLocale`). */
export function createCalendarFormatters(locale: string | undefined): CalendarFormatters {
  const monthFormat = formatter(locale, { month: 'long', year: 'numeric' });
  // The month on its own, as on a button: with the year some locales write another form (Czech has "čvc" but "červenec 2026").
  const monthNames = { short: formatter(locale, { month: 'short' }), long: formatter(locale, { month: 'long' }) };
  const longFormat = formatter(locale, { weekday: 'long' });
  const dayFormat = formatter(locale, { day: 'numeric' });
  const fullFormat = formatter(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  // 2023-01-01 was a Sunday: weekday `n` is 2023-01-(1 + n).
  const weekday = (n: Weekday) => toUtcDate(`2023-01-0${n + 1}`);
  const days = [0, 1, 2, 3, 4, 5, 6] as const;
  const shortFormat = formatter(locale, { weekday: 'short' });
  let headers = days.map((n) => shortFormat.format(weekday(n)));
  if (headers.some((name) => Array.from(name).length > MAX_HEADER_LENGTH)) {
    const narrowFormat = formatter(locale, { weekday: 'narrow' });
    headers = days.map((n) => narrowFormat.format(weekday(n)));
  }
  // Years below 1000 are written with 4 digits ("January 1, 0001", not "January 1, 1", which reads
  // as a day or a two-digit year). Only when the locale writes the year in ASCII digits; other
  // numbering systems are left as the locale formats them.
  const partsOf = (format: Intl.DateTimeFormat, date: IsoDate) => {
    const d = toUtcDate(date);
    const parts = format.formatToParts(d);
    if (d.getUTCFullYear() >= 1000) return parts;
    return parts.map((part) => (part.type === 'year' && /^\d+$/.test(part.value) ? { ...part, value: part.value.padStart(4, '0') } : part));
  };
  const withYear = (format: Intl.DateTimeFormat, date: IsoDate) =>
    partsOf(format, date)
      .map((part) => part.value)
      .join('');
  const title = (month: IsoMonth, width: 'short' | 'long'): CalendarTitle => {
    const date = `${month}-01`;
    const parts = partsOf(monthFormat, date);
    const at = parts.findIndex((part) => part.type === 'year');
    // A word written against the number belongs to it (2026年3月); a separate one ("de", "г.") is only in the full heading.
    const suffix = parts[at + 1]?.value ?? '';
    return {
      month: monthNames[width].format(toUtcDate(date)),
      // Not found: a calendar whose dates have no plain year (`-u-ca-chinese`).
      year: at < 0 ? month.slice(0, 4) : parts[at]!.value + (/^\p{L}/u.test(suffix) ? suffix.trim() : ''),
      yearFirst: at >= 0 && at < parts.findIndex((part) => part.type === 'month'),
    };
  };
  // Steps of 28 days for more than a year: every month of any calendar, whenever it starts.
  const longTitle = Array.from({ length: 14 }, (_, i) => {
    const date = toUtcDate('2026-01-01');
    date.setUTCDate(1 + i * 28);
    return monthNames.short.format(date);
  }).some((name) => name.length + 1 + title('2026-01', 'short').year.length > MAX_INLINE_TITLE - (WIDE_SCRIPT.test(name) ? 1 : 0));
  return {
    longTitle,
    month: (month) => withYear(monthFormat, `${month}-01`),
    title,
    weekdayShort: (n) => headers[n] as string,
    weekdayLong: (n) => longFormat.format(weekday(n)),
    day: (date) => dayFormat.format(toUtcDate(date)),
    fullDate: (date) => withYear(fullFormat, date),
  };
}
