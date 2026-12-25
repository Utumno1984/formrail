import type { ReactNode } from 'react';
import { TruncatedText } from '../../truncated-text/TruncatedText';
import { resolveLocales } from '../number-format';
import { isAbsent } from './absent';
import { EmptyValue } from './EmptyValue';
import { cellNumberFormat } from './format-cache';
import type { CellPresetBase } from './types';
import { warnOnce } from './warn-once';

export interface NumberCellOptions<Row> extends Omit<Intl.NumberFormatOptions, 'currency'>, CellPresetBase {
  /** The number of a row. Pass the same function to the column's `accessor`, so that it sorts by the number. */
  value: (row: Row) => number | bigint | null | undefined;
  /** A fixed ISO 4217 code, or one per row (an order in its own currency). Used with `style: 'currency'`. */
  currency?: string | ((row: Row) => string);
  /** Same resolution as `useListReport({ locale })`: an invalid tag is dropped; absent = the runtime default. */
  locale?: string | readonly string[];
}

/**
 * The `cell` of a number column: `Intl.NumberFormat` with the options given here (decimal, percent, currency,
 * unit), one formatter for all the rows, tabular figures, truncated with the full text in a tooltip when it
 * does not fit. `null`, `undefined` and `NaN` show `EmptyValue`; a value that is not a number, or options that
 * `Intl` refuses (an unknown currency code), show the raw value and warn once in development.
 *
 * The options are read when `numberCell` is called, and table rows are memoized: a new `locale` reaches the
 * cells only through a new `columns` array, built with the locale as a `useMemo` dependency. The column keeps
 * `accessor` (sort and search) and `align: 'end'`.
 */
export function numberCell<Row>(options: NumberCellOptions<Row>): (row: Row) => ReactNode {
  const { value, currency, locale, empty, ...intlOptions } = options;
  const locales = resolveLocales(locale);
  const warn = warnOnce('numberCell');
  // One entry per currency of this column, so that a row costs one lookup; `null`: `Intl` refused the options.
  const formats = new Map<string | undefined, Intl.NumberFormat | null>();
  const formatFor = (code: string | undefined): Intl.NumberFormat | null => {
    let format = formats.get(code);
    if (format === undefined) {
      try {
        format = cellNumberFormat(locales, { ...intlOptions, currency: code });
      } catch (error) {
        format = null;
        warn(`Intl.NumberFormat refused the options, the raw value is shown: ${String(error)}`);
      }
      formats.set(code, format);
    }
    return format;
  };
  return (row) => {
    const number: unknown = value(row);
    if (isAbsent(number) || Number.isNaN(number)) return <EmptyValue label={empty} />;
    let text: string;
    if (typeof number === 'number' || typeof number === 'bigint') {
      const format = formatFor(typeof currency === 'function' ? currency(row) : currency);
      text = format ? format.format(number) : String(number);
    } else {
      text = String(number);
      warn(`value() returned a ${typeof number}, not a number: shown as it is.`);
    }
    return <TruncatedText className="tabular-nums">{text}</TruncatedText>;
  };
}
