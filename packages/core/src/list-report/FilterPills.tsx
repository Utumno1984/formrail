import { forwardRef, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { cn } from '../utils/cn';
import { OpticalLabel } from '../utils/OpticalLabel';
import { groupClass, pillClass, pillLabelClass } from './list-report-filter-bar-styles';
import type { ListReportFilter } from './types';

export interface FilterPillsProps {
  /**
   * The state of the pills, in the shape of what `useListReport` returns: `filters` (only `id` and `label` are
   * read), the id of the active one and `setFilter`. Any source with these three members works.
   */
  table: {
    filters: readonly Pick<ListReportFilter<unknown>, 'id' | 'label'>[];
    filter: string | null;
    setFilter: (filter: string) => void;
  };
  /**
   * Accessible name of the group.
   * @default 'Filters'
   */
  label?: string;
  /** Extra classes for the root element, merged with the component's own (tailwind-merge: yours win on a conflict). */
  className?: string;
  /** Inline style of the root element. */
  style?: CSSProperties;
}

// An array literal, not a `Set`: a module-level `new Set(...)` is not provably pure and would stay in
// the bundle of every export (the bundle budget caught it).
const ARROWS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];

// `direction` of the element, from CSS or, when the environment does not compute it, the nearest `dir`.
function isRtl(el: Element): boolean {
  const computed = getComputedStyle(el).direction;
  if (computed === 'rtl' || computed === 'ltr') return computed === 'rtl';
  return el.closest('[dir]')?.getAttribute('dir') === 'rtl';
}

function FilterPillsImpl({ table, label = 'Filters', className, style }: FilterPillsProps, ref: Ref<HTMLButtonElement>) {
  const { filters, filter, setFilter } = table;
  if (filters.length === 0) return null;
  // The tab stop is the checked pill; when the checked filter is not (or no longer) there, the first.
  const checkedIndex = filters.findIndex((f) => f.id === filter);
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;

  const onPillKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!ARROWS.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const pills = Array.from(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]') ?? []);
    const from = pills.indexOf(event.currentTarget);
    const last = pills.length - 1;
    const flip = isRtl(event.currentTarget) ? -1 : 1;
    let to = from;
    if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = last;
    else {
      const step = event.key === 'ArrowRight' ? flip : event.key === 'ArrowLeft' ? -flip : event.key === 'ArrowDown' ? 1 : -1;
      to = (from + step + pills.length) % pills.length;
    }
    if (to === from) return;
    pills[to]?.focus();
    const next = filters[to];
    if (next) setFilter(next.id);
  };

  return (
    <div role="radiogroup" aria-label={label} className={cn(groupClass, className)} style={style}>
      {filters.map((f, index) => (
        <button
          key={f.id}
          ref={index === tabStop ? ref : undefined}
          type="button"
          role="radio"
          aria-checked={f.id === filter}
          tabIndex={index === tabStop ? 0 : -1}
          className={pillClass}
          onClick={() => setFilter(f.id)}
          onKeyDown={onPillKeyDown}
        >
          <OpticalLabel className={pillLabelClass}>{f.label}</OpticalLabel>
        </button>
      ))}
    </div>
  );
}

/**
 * Single-choice filter pills, on their own, wired to `useListReport`: a `radiogroup` of `role="radio"`
 * buttons with a roving tab stop (the checked pill, else the first). `ref` points to the pill that holds
 * the tab stop, so `ref.current?.focus()` enters the group.
 *
 * - Arrows move the focus **and** select (wrapping), Home/End jump to the ends; Right/Left swap in `dir="rtl"`.
 * - Long labels wrap onto more lines inside the pill.
 * - No `filters`: nothing is rendered.
 */
export const FilterPills = /* @__PURE__ */ forwardRef(FilterPillsImpl);
