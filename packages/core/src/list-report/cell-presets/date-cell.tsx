import type { ReactNode } from 'react';
import { TruncatedText } from '../../truncated-text/TruncatedText';
import { resolveLocales } from '../number-format';
import { isAbsent } from './absent';
import { parseCellDate } from './date-value';
import { EmptyValue } from './EmptyValue';
import { cellDateFormat, presetFormats } from './format-cache';
import type { CellPresetBase } from './types';
import { warnOnce } from './warn-once';

export interface DateCellOptions<Row> extends CellPresetBase {
  /**
   * The date of a row: a `Date`, epoch milliseconds, or an ISO string. A date-only string (`'2026-06-12'`) is a
   * calendar date; a string with a time (`'2026-06-12T09:30:00+02:00'`, with `T`) is an instant, in local time
   * when it has no `Z` or offset.
   */
  value: (row: Row) => Date | number | string | null | undefined;
  /**
   * Length of the written date, as in `Intl.DateTimeFormat`.
   * @default 'medium'
   */
  dateStyle?: 'full' | 'long' | 'medium' | 'short';
  /**
   * IANA time zone of an instant (default: the runtime's). A calendar date ignores it. With server rendering pass
   * it, or the text of an instant can differ between server and browser (a hydration mismatch). That is not enough
   * for a string without an offset (`'2026-06-12T00:30'`), read as the local time of the machine that runs the
   * code: pass strings with `Z` or an offset.
   */
  timeZone?: string;
  /**
   * Same resolution as `useListReport({ locale })`: an invalid tag is dropped; absent = the runtime default.
   * With server rendering pass it, or the text can differ between server and browser (a hydration mismatch).
   */
  locale?: string | readonly string[];
}

export interface DateTimeCellOptions<Row> extends DateCellOptions<Row> {
  /**
   * Length of the written time, as in `Intl.DateTimeFormat`.
   * @default 'short'
   */
  timeStyle?: 'full' | 'long' | 'medium' | 'short';
}

/** The options with their defaults resolved: each preset states its own. `timeStyle` only in `dateTimeCell`. */
type Resolved = Pick<DateTimeCellOptions<unknown>, 'dateStyle' | 'timeStyle' | 'empty'>;

function createDateCell<Row>(preset: string, options: DateCellOptions<Row>, { dateStyle, timeStyle, empty }: Resolved): (row: Row) => ReactNode {
  const { value, timeZone, locale } = options;
  const warn = warnOnce(preset);
  const formatFor = presetFormats(cellDateFormat, {
    name: 'Intl.DateTimeFormat',
    locales: resolveLocales(locale),
    // A calendar date is written in UTC, the zone it was read in, and has no time.
    optionsFor: (calendar: boolean): Intl.DateTimeFormatOptions =>
      calendar ? { dateStyle, timeZone: 'UTC' } : { dateStyle, timeStyle, timeZone },
    warn,
  });
  return (row) => {
    const raw: unknown = value(row);
    if (isAbsent(raw)) return <EmptyValue label={empty} />;
    if (typeof raw !== 'string' && typeof raw !== 'number' && !(raw instanceof Date)) {
      // From untyped data: like `numberCell`, shown as it is, never taken for absent when it has a text.
      const text = String(raw);
      warn(`value() returned a ${typeof raw}, not a date: ${text ? 'shown as it is' : 'it has no text, the dash is shown'}.`);
      return text ? <TruncatedText>{text}</TruncatedText> : <EmptyValue label={empty} />;
    }
    const date = parseCellDate(raw);
    if (!date) {
      warn('value() returned a date that cannot be read, or outside the years 0001-9999: the dash is shown.');
      return <EmptyValue label={empty} />;
    }
    if (date.calendar && timeStyle) warn(`a date without a time (${date.iso}) is shown as a date only.`);
    const format = formatFor(date.calendar);
    return (
      <TruncatedText>
        <time dateTime={date.iso}>{format ? format.format(date.time) : date.iso}</time>
      </TruncatedText>
    );
  };
}

/**
 * The `cell` of a date column: a `<time>` written by `Intl.DateTimeFormat`, one formatter for all the rows,
 * truncated with the full text in a tooltip when it does not fit. A date-only string shows that day in every
 * time zone; a `Date`, epoch milliseconds (`0` included) or a string with a time is shown in `timeZone`.
 * `null`, `undefined`, an invalid `Date`, a string that is not an ISO date (`''` and `' '` included) and a date
 * whose year in UTC is outside 0001-9999 show `EmptyValue`; all but `null` and `undefined` warn in development.
 * Options that `Intl` refuses (an unknown time zone) show the ISO text and warn. A preset warns once.
 *
 * The options are read when `dateCell` is called, and table rows are memoized: a new `locale` or `timeZone`
 * reaches the cells only through a new `columns` array, built with them as `useMemo` dependencies. The column
 * keeps `accessor` (sort and search). The default sort compares strings as text: with ISO strings of mixed offsets
 * or precision, have `accessor` return a `Date` or the milliseconds.
 */
export function dateCell<Row>(options: DateCellOptions<Row>): (row: Row) => ReactNode {
  const { dateStyle = 'medium', empty = 'Empty' } = options;
  return createDateCell('dateCell', options, { dateStyle, empty });
}

/**
 * `dateCell` with the time (`timeStyle`, default `'short'`). A date-only string shows the date only, without an
 * invented midnight, and warns once in development. Everything else is as in `dateCell`; with ISO strings of mixed
 * offsets or precision too, have `accessor` return a `Date` or the milliseconds, or they sort as text.
 */
export function dateTimeCell<Row>(options: DateTimeCellOptions<Row>): (row: Row) => ReactNode {
  const { dateStyle = 'medium', timeStyle = 'short', empty = 'Empty' } = options;
  return createDateCell('dateTimeCell', options, { dateStyle, timeStyle, empty });
}
