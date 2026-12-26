import { MAX_YEAR, MIN_YEAR, parseIsoDate, toDayNumber } from '../../calendar/date-math';

export interface CellDate {
  /** The `dateTime` of the `<time>`: `YYYY-MM-DD` for a calendar date, else the full ISO instant in UTC. */
  iso: string;
  /** Epoch milliseconds; for a calendar date, its midnight in UTC (format it in UTC). */
  time: number;
  /** A date without a time (`2026-06-12`): the same day in every time zone. */
  calendar: boolean;
}

// ISO 8601 extended form: a date, `T`, hours and minutes, optional seconds and fraction, optional `Z` or `±hh:mm`.
const ISO_INSTANT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

function instant(time: number): CellDate | null {
  const date = new Date(time);
  const year = date.getUTCFullYear();
  // `NaN` (an invalid date, an epoch out of the range of `Date`) fails both comparisons.
  return year >= MIN_YEAR && year <= MAX_YEAR ? { iso: date.toISOString(), time: date.getTime(), calendar: false } : null;
}

/** The date of a cell value, or `null` when it cannot be read or its year (in UTC) is outside 0001-9999. */
export function parseCellDate(value: Date | number | string): CellDate | null {
  if (typeof value !== 'string') return instant(typeof value === 'number' ? value : value.getTime());
  const day = parseIsoDate(value);
  if (day) return { iso: value, time: toDayNumber(day) * 86_400_000, calendar: true };
  const match = ISO_INSTANT.exec(value);
  // The day must exist: engines roll `2026-02-30T10:00` over into March.
  if (!match || !parseIsoDate(match[1])) return null;
  // Without an offset the time is local, as `Date` reads it. Three decimals are what every engine reads.
  return instant(new Date(value.replace(/\.(\d+)/, (_, digits: string) => `.${digits.padEnd(3, '0').slice(0, 3)}`)).getTime());
}
