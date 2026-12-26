import type { ReactNode } from 'react';
import { CapIconSlot } from '../../internal/CapIconSlot';
import { StatusBadge, type StatusBadgeTone } from '../../status-badge/StatusBadge';
import { TruncatedText } from '../../truncated-text/TruncatedText';
import { cn } from '../../utils/cn';
import { isAbsent } from './absent';
import { EmptyValue } from './EmptyValue';
import type { CellPresetBase } from './types';
import { warnOnce } from './warn-once';

export interface StatusCellStatus {
  /** The visible text of the status: the state is never carried by colour alone. */
  label: string;
  tone: StatusBadgeTone;
  /** Decorative icon of the `badge` variant (`StatusBadge` `icon`); the `dot` variant shows the dot only. */
  icon?: ReactNode;
}

export interface StatusCellOptions<Row, S extends string> extends CellPresetBase {
  /** The status of a row. Pass the same function to the column's `accessor`, so that it sorts by the value. */
  value: (row: Row) => S | null | undefined;
  /** One entry per status, checked at compile time. */
  statuses: Record<S, StatusCellStatus>;
  /**
   * A `StatusBadge`, or a dot in the colour of the tone before the label.
   * @default 'badge'
   */
  variant?: 'badge' | 'dot';
}

// Full literals (Tailwind scan). Forced colours replace author backgrounds: a system colour keeps the dot visible.
const DOT_CLASS: Record<StatusBadgeTone, string> = {
  neutral: 'bg-rop-text-muted',
  info: 'bg-rop-info',
  success: 'bg-rop-success',
  warning: 'bg-rop-warning',
  error: 'bg-rop-error',
};

const has = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * The `cell` of a status column: the label of the status, as a `StatusBadge` or after a dot of the same tone,
 * truncated with the full label in a tooltip when it does not fit. `null` and `undefined` show `EmptyValue`.
 * A value without an entry in `statuses` (data newer than the code) shows as it is, with the `neutral` tone,
 * and warns once in development; one without text (`''`, `[]`) shows `EmptyValue`, with the same warning. An
 * entry with a blank `label` is treated as a missing one.
 *
 * The options are read when `statusCell` is called, and table rows are memoized: new `statuses` (translated
 * labels) reach the cells only through a new `columns` array, built with them as a `useMemo` dependency. The
 * column keeps `accessor` (sort and search, on the value and not on the label).
 */
export function statusCell<Row, S extends string>(options: StatusCellOptions<Row, S>): (row: Row) => ReactNode {
  const { value, statuses, variant = 'badge', empty } = options;
  const warn = warnOnce('statusCell');
  return (row) => {
    const raw: unknown = value(row);
    if (isAbsent(raw)) return <EmptyValue label={empty} />;
    // Own entries only: a value named `toString` or `__proto__` is unknown, not a member of `Object`.
    const entry = typeof raw === 'string' && has(statuses, raw) ? statuses[raw as S] : undefined;
    const known = entry?.label.trim() ? entry : undefined;
    const label = known ? known.label : String(raw);
    if (!known) {
      warn(`value() returned a status without a label in \`statuses\`: ${label ? `shown as it is (${label})` : 'it has no text, the dash is shown'}.`);
      if (!label) return <EmptyValue label={empty} />;
    }
    const tone: StatusBadgeTone = known && has(DOT_CLASS, known.tone) ? known.tone : 'neutral';
    const text = <TruncatedText>{label}</TruncatedText>;
    if (variant === 'dot') {
      return (
        <span className="inline-flex max-w-full items-start gap-2 align-top">
          <CapIconSlot aria-hidden="true">
            <span data-rop-status-dot={tone} className={cn('block size-2 rounded-full forced-colors:bg-[CanvasText]', DOT_CLASS[tone])} />
          </CapIconSlot>
          {text}
        </span>
      );
    }
    // `StatusBadge` renders nothing for a blank text: a blank raw value is written as it is (it is not absent).
    if (!label.trim()) return text;
    return (
      <StatusBadge tone={tone} icon={known?.icon}>
        {text}
      </StatusBadge>
    );
  };
}
