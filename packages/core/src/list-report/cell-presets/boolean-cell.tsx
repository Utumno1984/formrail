import type { ReactNode } from 'react';
import { Icon } from '../../icon/Icon';
import { CapIconSlot } from '../../internal/CapIconSlot';
import { internalIcons } from '../../internal/icons';
import { TruncatedText } from '../../truncated-text/TruncatedText';
import { isAbsent } from './absent';
import { EmptyValue } from './EmptyValue';
import { shownText } from './shown-text';
import type { CellPresetBase } from './types';
import { warnOnce } from './warn-once';

export interface BooleanCellOptions<Row> extends CellPresetBase {
  /** The flag of a row. Pass the same function to the column's `accessor`, so that it sorts by the value. */
  value: (row: Row) => boolean | null | undefined;
  /**
   * The text of each value, and the accessible name of each icon: `Yes` and `No` when not given. A blank label
   * falls back to them too.
   */
  labels?: { yes?: string; no?: string };
  /**
   * The label as text, or a check mark and a cross named by it.
   * @default 'text'
   */
  variant?: 'text' | 'icon';
}

/**
 * The `cell` of a yes/no column. `true` and `false` show their label (truncated with a tooltip when it does not
 * fit) or their icon; `null` and `undefined` show `EmptyValue`, so "unknown" never reads as "No". A value that is
 * not a boolean (`'false'`, `0`) shows as it is and warns once in development; one with nothing to show (`''`,
 * `[]`, spaces only, `NaN`, an object that `String()` cannot convert) shows `EmptyValue`, with the same warning.
 * A blank label would leave a cell empty or an icon nameless: the default is used, with a warning.
 *
 * The options are read when `booleanCell` is called, and table rows are memoized: new `labels` reach the cells
 * only through a new `columns` array, built with them as a `useMemo` dependency. The column keeps `accessor`
 * (sort and search).
 */
export function booleanCell<Row>(options: BooleanCellOptions<Row>): (row: Row) => ReactNode {
  const { value, labels, variant = 'text', empty } = options;
  const warn = warnOnce('booleanCell');
  const labelOf = (label: string | undefined, fallback: string) => {
    if (label === undefined) return fallback;
    if (typeof label === 'string' && label.trim()) return label;
    warn(`a label that is blank or not a text is replaced by "${fallback}".`);
    return fallback;
  };
  const yes = labelOf(labels?.yes, 'Yes');
  const no = labelOf(labels?.no, 'No');
  return (row) => {
    const flag: unknown = value(row);
    if (isAbsent(flag)) return <EmptyValue label={empty} />;
    if (typeof flag !== 'boolean') {
      const text = shownText(flag);
      warn(`value() returned a value of type ${typeof flag}, not a boolean: ${text ? `shown as it is (${text})` : 'it has nothing to show, the dash is shown'}.`);
      return text ? <TruncatedText>{text}</TruncatedText> : <EmptyValue label={empty} />;
    }
    const label = flag ? yes : no;
    if (variant !== 'icon') return <TruncatedText>{label}</TruncatedText>;
    return (
      // Inline, so the column's `align` places it; the icon sits on the middle of the capitals, like the text.
      <CapIconSlot className="inline-block align-top">
        <Icon size="sm" label={label}>
          {flag ? internalIcons.check : internalIcons.close}
        </Icon>
      </CapIconSlot>
    );
  };
}
