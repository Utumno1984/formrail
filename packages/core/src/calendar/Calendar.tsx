import {
  forwardRef,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { Button } from '../button/Button';
import { FieldContext } from '../field/FieldContext';
import { useFieldControlProps } from '../field/useFieldControlProps';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import {
  MAX_YEAR,
  MIN_YEAR,
  YEARS_PER_PAGE,
  addMonthsToMonth,
  clampMonth,
  dayInMonth,
  formatIsoMonth,
  getFocusableDate,
  getKeyboardTarget,
  getMonthGrid,
  getPanelStep,
  isDateSelectable,
  isGridNavigationKey,
  isIsoDate,
  isIsoMonth,
  isMonthNavigable,
  isYearNavigable,
  canNavigateMonth,
  limitsConflict,
  localToday,
  monthOf,
  stepYear,
  stepYearPage,
  yearPageOf,
  type DateLimits,
  type GridNavigationKey,
  type IsoDate,
  type IsoMonth,
  type Weekday,
} from './date-math';
import { createCalendarFormatters, getWeekStartsOn, resolveLocale } from './locale';
import { FOCUS_RING_INSET } from '../internal/focus-ring';
import { CalendarPanel, useIsomorphicLayoutEffect, type ChoiceClick, type PanelItem } from './CalendarPanel';

export type { IsoDate, IsoMonth, Weekday } from './date-math';

/** Texts of the calendar (spec §1.13.3: English defaults, merged key by key with `labels`). */
export interface CalendarLabels {
  /** Name of the previous-month button. Default `Previous month`. */
  previousMonth: string;
  /** Name of the next-month button. Default `Next month`. */
  nextMonth: string;
  /** Name of the previous-year button. Default `Previous year`. */
  previousYear?: string;
  /** Name of the next-year button. Default `Next year`. */
  nextYear?: string;
  /** Name of the button that shows the years before, while a year is being chosen. Default `Previous years`. */
  previousYears?: string;
  /** Name of the button that shows the years after, while a year is being chosen. Default `Next years`. */
  nextYears?: string;
  /**
   * Name of the month in the title, a button that shows the months in place of the days, from the month written out in the
   * locale. Default `Choose month, March`. The short name shown in the title follows it when it is another one:
   * `Choose month, March, Mar`.
   */
  chooseMonth?: (month: string) => string;
  /** Name of the year in the title, a button that shows the years in place of the days. Default `Choose year, 2026`. */
  chooseYear?: (year: string) => string;
  /** The button that selects today. Default `Today`. */
  today?: string;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx, #549). */
export const DEFAULT_LABELS: Required<CalendarLabels> = {
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
  previousYear: 'Previous year',
  nextYear: 'Next year',
  previousYears: 'Previous years',
  nextYears: 'Next years',
  chooseMonth: (month) => `Choose month, ${month}`,
  chooseYear: (year) => `Choose year, ${year}`,
  today: 'Today',
};

function mergeLabels(labels: Partial<CalendarLabels> | undefined): Required<CalendarLabels> {
  const given = Object.entries(labels ?? {}).filter(([, text]) => text !== undefined && text !== null);
  return { ...DEFAULT_LABELS, ...Object.fromEntries(given) };
}

export interface CalendarProps
  extends Omit<HTMLAttributes<HTMLDivElement>, 'defaultValue' | 'onChange' | 'children' | 'role' | 'aria-readonly' | 'aria-required' | 'aria-invalid'> {
  /**
   * Controlled selection, a calendar date `YYYY-MM-DD`. `null` (or `undefined` passed explicitly:
   * `'value' in props` makes the calendar controlled, as for `Select`/`Combobox`) = nothing selected.
   * An invalid string (`'2026-02-30'`, `''`, another format) is shown as no selection, with a
   * `console.error` in development. Changing it from outside never calls `onValueChange` nor
   * `onMonthChange`; when the new date is outside the visible month and `month` is not controlled,
   * the calendar shows the month of the new date.
   */
  value?: IsoDate | null | undefined;
  /** Initial selection when uncontrolled. */
  defaultValue?: IsoDate | undefined;
  /**
   * Called **only** when the user selects a selectable date (click, Enter, Space), with its ISO
   * string. Never for an external `value`, never when the date is already selected. The user cannot
   * clear the selection: the empty value (`undefined`, as `Select`) is never emitted by `Calendar`.
   */
  onValueChange?: ((value: IsoDate) => void) | undefined;
  /** Controlled visible month, `YYYY-MM`. */
  month?: IsoMonth | undefined;
  /**
   * Initial visible month when uncontrolled. Default: the month of the selection, else the month of
   * `today` moved inside `min`/`max`.
   */
  defaultMonth?: IsoMonth | undefined;
  /**
   * Called only when the USER changes month (buttons, keyboard, a month or a year chosen, "Today"), once per choice; never
   * for an external `value`/`month`, for the month already shown, nor when the months or the years are opened.
   */
  onMonthChange?: ((month: IsoMonth) => void) | undefined;
  /** First selectable date (inclusive). Months and years entirely before it cannot be reached. */
  min?: IsoDate | undefined;
  /** Last selectable date (inclusive). `min > max`: nothing is selectable (`console.error`). */
  max?: IsoDate | undefined;
  /** Dates that cannot be selected. They stay reachable with the keyboard, so the focus is never trapped. */
  isDateDisabled?: ((date: IsoDate) => boolean) | undefined;
  /**
   * The date marked `aria-current="date"` and selected by the "Today" button. Default: today in the runtime's local time zone, read once
   * at mount. Pass it when rendering on the server (the server's "today" can differ from the
   * browser's around midnight, which would be a hydration mismatch) and in tests/stories.
   */
  today?: IsoDate | undefined;
  /**
   * BCP 47 locale of the month and day names. Default: the runtime's (`undefined` to `Intl`). With
   * SSR pass it explicitly: the server's default locale can differ from the browser's.
   */
  locale?: string | undefined;
  /**
   * First day of the week, 0 = Sunday ... 6 = Saturday. Default, from `locale`:
   * `Intl.Locale#getWeekInfo()`/`weekInfo` where the engine has it, else a CLDR table by region,
   * else Monday.
   */
  weekStartsOn?: Weekday | undefined;
  /** No interaction at all and out of the tab order. A disabled `Field` does the same. */
  disabled?: boolean | undefined;
  /**
   * Navigable (Tab, arrows, month and year buttons) but nothing can be selected. A `forced`/`locked` `Field`
   * does the same.
   */
  readOnly?: boolean | undefined;
  /** Texts, merged with the English defaults. */
  labels?: Partial<CalendarLabels> | undefined;
}

// Full literals (Tailwind scan). Logical properties only (spec §1.13.4).
// `max-[22rem]:p-[3px]`: 7 cells of 40px, the 1px borders and 3px of padding are 288px, the room a 320px
// screen leaves inside 16px page margins; the room comes from the padding, never from the cells.
// `self-start`: keeps its intrinsic width inside a stretching flex column (a Field), so the columns
// stay 40px wide.
const ROOT =
  'inline-flex max-w-full self-start flex-col gap-2 rounded-rop-md border border-rop-border bg-rop-surface p-3 max-[22rem]:p-[3px] ' +
  'font-rop-sans text-rop-body text-rop-text';
// In a box narrower than the seven columns (text at 200% on a phone) the title goes on a line of its own, over the arrows.
const HEADER = 'flex items-center @max-[17rem]:flex-wrap @max-[17rem]:justify-between';
// The two buttons of the title wrap when a font wider than ours leaves no room for both: they never go under the arrows.
const HEADING = 'flex min-w-0 flex-1 flex-wrap justify-center @max-[17rem]:order-first @max-[17rem]:basis-full';
// The same own line at any width, in a locale with a title too long for the room between the arrows: for every month of it, so
// the height never changes from one month to the next.
const HEADER_LONG = 'flex-wrap justify-between';
const HEADING_LONG = 'order-first basis-full';
const TITLE_BUTTON = 'h-8 gap-0.5 whitespace-nowrap px-[3px] py-0 text-rop-title-sm font-[600]';
// Open: the title says what is shown under it.
const TITLE_BUTTON_OPEN = 'bg-rop-primary-subtle text-rop-primary forced-colors:border-[Highlight]';
const FOOTER = 'flex justify-center border-t border-rop-border-subtle pt-1.5';
// The title and what is under it. As wide as 7 cells, except with text so large that 7 cells do not fit a phone
// screen (40px: the page margins, the padding and the border): the columns then share that room.
const BODY = 'grid grid-cols-[minmax(min(17.5rem,100vw_-_40px),17.5rem)]';
const GRID = 'm-0 w-full border-separate [border-spacing:0] [table-layout:fixed]';
const TH = 'h-8 p-0 text-center align-middle text-rop-caption @max-[17rem]:text-[0.5625rem] font-[500] text-rop-text-muted';
// Every cell is 40×40 (the touch target) and every grid has 6 rows: the height never changes.
const CELL = 'h-10 p-0 text-center align-middle';
const DAY_CELL = /* @__PURE__ */ (() =>
  'group/day rounded-rop-md ' + FOCUS_RING_INSET)();
const DAY =
  'pointer-events-none inline-flex h-8 w-8 max-w-full items-center justify-center rounded-rop-md border border-transparent ' +
  '[font-variant-numeric:tabular-nums]';
// The day span is `pointer-events-none`: `:hover`, `:active` and the cursor all belong to the td,
// hence group variants here and `DAY_CELL_ACTIVE` on the td. `:active` (unlike hover) also fires on
// a touch tap.
const DAY_HOVER = 'group-rop-hover/day:bg-rop-surface-subtle group-active/day:bg-rop-surface-pressed';
const DAY_CELL_ACTIVE = 'cursor-pointer';
// The selected day per state (#223), chosen in the render so the three never compete: default =
// primary fill; invalid = error fill; forced / locked (`readOnly`) = an outlined day in neutral
// colours, never primary (an invalid read-only calendar shows its error on the frame only).
const DAY_SELECTED =
  'bg-rop-primary font-[600] text-rop-primary-contrast forced-colors:border-[Highlight]';
const DAY_SELECTED_INVALID =
  'not-forced-colors:bg-rop-error font-[600] text-rop-primary-contrast forced-colors:border-[Highlight]';
const DAY_SELECTED_READONLY =
  'font-[600] text-rop-text not-forced-colors:border-rop-readonly-indicator forced-colors:border-[Highlight]';
const DAY_TODAY = 'font-[600] underline underline-offset-2';
const DAY_TODAY_UNSELECTED = 'border-rop-primary text-rop-primary forced-colors:border-[CanvasText]';
// Forced / locked: today keeps its underline and frame, in neutral colours.
const DAY_TODAY_UNSELECTED_READONLY = 'border-rop-readonly-indicator text-rop-text forced-colors:border-[CanvasText]';
// Forced / locked frame: dashed, on the read-only surface (the dashed border stays in forced colours).
const ROOT_READONLY = 'border-dashed not-forced-colors:bg-rop-readonly-surface';
// A day that cannot be picked in an enabled calendar: struck through, in the disabled grey (#876).
const DAY_UNAVAILABLE = 'text-rop-disabled-content line-through forced-colors:text-[GrayText]';
// A disabled calendar (#876): frame, headers, days and month buttons in the disabled grey, never an opacity; the selected
// day keeps its fill, grey. Forced colours: the system "disabled" colour, no fill.
const ROOT_DISABLED =
  'border-rop-disabled-content text-rop-disabled-content [&_th]:text-rop-disabled-content ' +
  'forced-colors:border-[GrayText] forced-colors:text-[GrayText] forced-colors:[&_th]:text-[GrayText]';
const DAY_SELECTED_DISABLED = 'bg-rop-disabled-surface font-[600] text-rop-disabled-content forced-colors:border-[GrayText] forced-colors:text-[GrayText]';
const DAY_TODAY_UNSELECTED_DISABLED =
  'border-rop-disabled-content text-rop-disabled-content forced-colors:border-[GrayText] forced-colors:text-[GrayText]';

/**
 * Two taps closer than this (ms) are a double tap, the usual double-click time of the systems. Only for touch and pen, where
 * Firefox and Safari count each tap as a single click (`detail` 1); for a mouse, `detail` tells.
 */
const DOUBLE_TAP_MS = 500;
/** ... and at most this far apart on each axis (CSS px): a tap farther away is a tap of its own, on the day under it. */
const DOUBLE_TAP_PX = 24;

const ARROWS = { month: 'M10 3 5 8l5 5', year: 'M8 3 3 8l5 5m5-10L8 8l5 5' };

// Decorative glyphs (the buttons are named by aria-label). The arrows are drawn for "previous" and mirrored for "next", the
// other way round in RTL. The direction comes from the computed style (a `rtl:` variant would emit a global selector).
function Glyph({ path, className }: { path: string; className: string | false }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('size-4 shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={path} />
    </svg>
  );
}

/**
 * The accessible name of a month, with the short name on the screen too when it is not a word of it: the visible text is
 * part of the name (WCAG 2.5.3), so that a user can say what they see ("March 2026, Mar", but "May 2026").
 */
function withShown(name: string, shown: string): string {
  const at = name.indexOf(shown);
  return at >= 0 && !/^\p{L}/u.test(name.slice(at + shown.length)) ? name : `${name}, ${shown}`;
}

const isWeekday = (n: unknown): n is Weekday => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 6;
/** `undefined`/`null` are "absent", never an error; any other non-ISO value is. */
const invalidDate = (v: unknown) => v !== undefined && v !== null && !isIsoDate(v);

/**
 * Calendar: an inline month grid to pick one date, following the generic "date picker grid" pattern.
 *
 * - Values are calendar dates (`IsoDate`, `YYYY-MM-DD`), computed with integer arithmetic (never local
 *   hours), so a selection never shifts by a day across time zones or daylight saving changes.
 * - One tab stop in the grid (roving tabindex): the selected date, else today, else the first
 *   selectable day of the month. Arrows ±1 day / ±1 week, Home/End start/end of the week,
 *   PageUp/PageDown ±1 month, Shift+PageUp/PageDown ±1 year (clamped to the last valid day),
 *   Enter/Space select. Left/right are swapped when the computed `direction` is `rtl` (best effort,
 *   RTL is not guaranteed: spec §1.13.4).
 * - Unselectable dates (`min`, `max`, `isDateDisabled`) are reachable but not selectable; months
 *   entirely outside `min`/`max` cannot be reached.
 * - The grid always has 6 rows. The month is announced by a polite live region mounted from the start.
 * - The month and the year in the title are buttons: each shows the 12 months, or 24 years, in place of the days and in
 *   the same room (the arrows then change the year, or show other years). One tab stop, arrows, Home/End, PageUp/PageDown
 *   for the years, Enter/Space choose, Escape goes back to the days (before a dialog or popover around it sees it). The
 *   focus goes to the current month or year, then back to the button in the title.
 * - "Today", under the days, selects today. It is disabled when today cannot be selected.
 * - Inside a `Field`, the container (`role="group"`) gets the Field's `id`, `aria-labelledby`,
 *   `aria-describedby` (so the error message is read); the grid gets `aria-readonly` for
 *   `forced`/`locked`; the Field's `data-rop-name` is on the tab-stop day (what
 *   `useFocusFirstInvalidField` focuses). `required`/`invalid` are not exposed as
 *   `aria-required`/`aria-invalid`: in ARIA 1.2 neither `group` nor `grid` supports them. An invalid
 *   Field shows an error border; the error text is part of the description.
 * - A visible month outside `min`/`max` (external value or month) can always be left towards the range.
 * - Becoming `disabled` while the focus is inside moves the focus to the container (`tabIndex=-1`
 *   only while disabled, so it is still out of the tab order) rather than losing it on `<body>`.
 */
export const Calendar = /* @__PURE__ */ forwardRef<HTMLDivElement, CalendarProps>(function Calendar(props, ref) {
  const {
    value: valueProp,
    defaultValue,
    onValueChange,
    month: monthProp,
    defaultMonth,
    onMonthChange,
    min: minProp,
    max: maxProp,
    isDateDisabled,
    today: todayProp,
    locale: localeProp,
    weekStartsOn: weekStartsOnProp,
    disabled: ownDisabled,
    readOnly: ownReadOnly,
    labels,
    className,
    id: ownId,
    'aria-labelledby': ownLabelledBy,
    'aria-describedby': ownDescribedBy,
    ...rest
  } = props;
  const valueControlled = 'value' in props;
  const monthControlled = monthProp !== undefined;

  const control = useContext(FieldContext);
  const fieldProps = useFieldControlProps({
    id: ownId,
    'aria-labelledby': ownLabelledBy,
    'aria-describedby': ownDescribedBy,
    disabled: ownDisabled,
    readOnly: ownReadOnly,
  });
  const disabled = fieldProps.disabled === true;
  const readOnly = !disabled && (fieldProps.readOnly === true || control?.interactionBlocked === true);
  const fieldName = fieldProps['data-rop-name'];
  const invalid = control?.['aria-invalid'] === true;

  const text = mergeLabels(labels);

  // --- inputs, validated ------------------------------------------------------------------------
  const [mountToday] = useState(localToday);
  const today = isIsoDate(todayProp) ? todayProp : mountToday;
  const min = isIsoDate(minProp) ? minProp : undefined;
  const max = isIsoDate(maxProp) ? maxProp : undefined;
  const limits: DateLimits = { min, max, isDateDisabled };
  const locale = resolveLocale(localeProp);
  const formatters = useMemo(() => createCalendarFormatters(locale), [locale]);
  const weekStartsOn = useMemo(
    () => (isWeekday(weekStartsOnProp) ? weekStartsOnProp : getWeekStartsOn(locale)),
    [weekStartsOnProp, locale],
  );

  const [internalValue, setInternalValue] = useState<IsoDate | null>(() =>
    isIsoDate(defaultValue) ? defaultValue : null,
  );
  const selected: IsoDate | null = valueControlled ? (isIsoDate(valueProp) ? valueProp : null) : internalValue;

  const [internalMonth, setInternalMonth] = useState<IsoMonth>(() => {
    if (isIsoMonth(defaultMonth)) return defaultMonth;
    if (selected) return monthOf(selected);
    return clampMonth(monthOf(today), { min, max });
  });
  const visibleMonth: IsoMonth = monthControlled && isIsoMonth(monthProp) ? monthProp : internalMonth;
  const year = Number(visibleMonth.slice(0, 4));
  const monthNumber = Number(visibleMonth.slice(5));
  // The page of years follows the visible year, also when it changes from outside with the years open.
  const [page, setPage] = useState(() => yearPageOf(year));
  const [previousVisibleYear, setPreviousVisibleYear] = useState(year);
  if (previousVisibleYear !== year) {
    setPreviousVisibleYear(year);
    setPage(yearPageOf(year));
  }

  // An external selection outside the visible month brings its month into view (uncontrolled month
  // only), during render so there is no frame on the old month, and without any callback (no echo).
  // A new selection also resets the remembered focus, so the tab stop follows the new value.
  // It also goes back from the months or the years to the days: the new date is there to be seen.
  const [view, setView] = useState<'days' | 'months' | 'years'>('days');
  const [focused, setFocused] = useState<IsoDate | null>(null);
  const [previousSelected, setPreviousSelected] = useState(selected);
  if (previousSelected !== selected) {
    setPreviousSelected(selected);
    setFocused(null);
    setView('days');
    if (selected && !monthControlled && monthOf(selected) !== internalMonth) setInternalMonth(monthOf(selected));
  }

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    if (valueControlled && invalidDate(valueProp)) {
      console.error(`[formrail] <Calendar> \`value\` ${JSON.stringify(valueProp)} is not a valid ISO date (YYYY-MM-DD): nothing is selected.`);
    }
  }, [valueControlled, valueProp]);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    for (const [name, v] of [
      ['defaultValue', defaultValue],
      ['min', minProp],
      ['max', maxProp],
      ['today', todayProp],
    ] as const) {
      if (invalidDate(v)) console.error(`[formrail] <Calendar> \`${name}\` ${JSON.stringify(v)} is not a valid ISO date (YYYY-MM-DD): it is ignored.`);
    }
    for (const [name, v] of [
      ['month', monthProp],
      ['defaultMonth', defaultMonth],
    ] as const) {
      if (v !== undefined && !isIsoMonth(v)) console.error(`[formrail] <Calendar> \`${name}\` ${JSON.stringify(v)} is not a valid ISO month (YYYY-MM): it is ignored.`);
    }
    if (weekStartsOnProp !== undefined && !isWeekday(weekStartsOnProp)) {
      console.error(`[formrail] <Calendar> \`weekStartsOn\` ${JSON.stringify(weekStartsOnProp)} is not an integer 0-6: derived from the locale instead.`);
    }
    if (valueControlled && defaultValue !== undefined) {
      console.error(`[formrail] <Calendar> received both \`value\` and \`defaultValue\`: \`value\` wins and \`defaultValue\` is ignored.`);
    }
  }, [defaultValue, minProp, maxProp, todayProp, monthProp, defaultMonth, weekStartsOnProp, valueControlled]);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && limitsConflict({ min, max })) {
      console.error(`[formrail] <Calendar> \`min\` (${min}) is after \`max\` (${max}): no date can be selected.`);
    }
  }, [min, max]);

  // --- focus ------------------------------------------------------------------------------------
  const [focusInside, setFocusInside] = useState(false);
  // While the focus is in the grid and the month changes from outside, it stays on the same day
  // number of the new month (or its last day); otherwise the default tab stop applies.
  const tabStop: IsoDate =
    focused && monthOf(focused) === visibleMonth
      ? focused
      : focusInside && focused
        ? dayInMonth(visibleMonth, Number(focused.slice(8)))
        : getFocusableDate(visibleMonth, { selected, today, limits });

  const container = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, container), [ref]);
  const gridRef = useRef<HTMLTableElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const monthButtonRef = useRef<HTMLButtonElement | null>(null);
  const yearButtonRef = useRef<HTMLButtonElement | null>(null);

  // The direction is read once after mount and when the locale changes (for the arrow icons), and
  // again at every navigation key (for the keys themselves), never on every render.
  const [rtl, setRtl] = useState(false);
  const readRtl = () => {
    const node = container.current;
    return node ? getComputedStyle(node).direction === 'rtl' : false;
  };
  useIsomorphicLayoutEffect(() => {
    const node = container.current;
    if (node) setRtl(getComputedStyle(node).direction === 'rtl');
  }, [locale]);

  // Keeps the DOM focus on the tab stop while the focus is in the grid (keyboard moves, a month
  // changed from outside). Cells are keyed by position, so the focused cell is reused, not removed.
  // When the calendar becomes disabled with the focus inside it (a cell or a month button), the
  // focus moves to the container (focusable only while disabled) instead of being lost on <body>.
  useIsomorphicLayoutEffect(() => {
    const grid = gridRef.current;
    const root = container.current;
    if (!grid || !root) return;
    const active = document.activeElement;
    if (disabled) {
      if (active !== root && root.contains(active)) root.focus();
      setView('days');
      return;
    }
    // A button disabled under the focus, by its own click (end of the range) or by new limits, would drop it on <body>: the
    // focus goes to the opposite button (the header is symmetric), else to the year, which is always enabled here.
    if (active instanceof HTMLButtonElement && active.disabled && root.contains(active)) {
      const buttons = Array.from(headerRef.current?.querySelectorAll('button') ?? []);
      const opposite = buttons[buttons.length - 1 - buttons.indexOf(active)];
      (opposite && !opposite.disabled ? opposite : yearButtonRef.current)?.focus();
      return;
    }
    if (!grid.contains(active) && !focusInside) return;
    const cell = grid.querySelector<HTMLElement>(`[data-iso="${tabStop}"]`);
    if (cell && cell !== active) cell.focus();
  });
  // Escape in the months or the years goes back to the days. On `window`, in the capture phase: before the listener of a
  // popover, dialog or sheet around the calendar, which then leaves a prevented Escape alone. An Escape pressed in
  // another part of the page is not ours; one on what is around the calendar (the dialog itself, <body>) is.
  useEffect(() => {
    if (view === 'days') return;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      const root = container.current;
      const target = event.target;
      if (event.key !== 'Escape' || event.defaultPrevented || !root || !(target instanceof Node)) return;
      if (!root.contains(target) && !target.contains(root)) return;
      event.preventDefault();
      setView('days');
    };
    window.addEventListener('keydown', onEscape, true);
    return () => window.removeEventListener('keydown', onEscape, true);
  }, [view]);

  // --- actions ----------------------------------------------------------------------------------
  const goToMonth = (next: IsoMonth) => {
    if (next === visibleMonth) return;
    if (!monthControlled) setInternalMonth(next);
    onMonthChange?.(next);
  };
  // From an out-of-range month (external value/month), steps towards min/max stay possible.
  const canReach = (month: IsoMonth | null): month is IsoMonth =>
    month !== null && canNavigateMonth(visibleMonth, month, { min, max });
  const previousMonth = addMonthsToMonth(visibleMonth, -1);
  const nextMonth = addMonthsToMonth(visibleMonth, 1);
  const canPrevious = !disabled && canReach(previousMonth);
  const canNext = !disabled && canReach(nextMonth);
  // The double arrows: a year, or a page of years while the years are shown.
  const previousYear = view === 'years' ? stepYearPage(page, -1, limits) : stepYear(visibleMonth, -1, limits);
  const nextYear = view === 'years' ? stepYearPage(page, 1, limits) : stepYear(visibleMonth, 1, limits);
  const goToYear = (to: IsoMonth | number | null) => {
    if (typeof to === 'number') setPage(to);
    else if (to !== null) goToMonth(to);
  };
  // `focus()` here and in `selectToday`: Safari does not focus a button on a click, and the focused cell goes away.
  const toggleView = (next: 'months' | 'years', button: HTMLElement) => {
    button.focus();
    setPage(yearPageOf(year));
    setView(view === next ? 'days' : next);
  };
  // The month a year leads to: the same month, or the nearest one `min`/`max` allow.
  const monthInYear = (value: number) => clampMonth(formatIsoMonth(value, monthNumber), limits);
  // A double click on a month or a year is one choice, but its second click falls on the day that has come under the
  // pointer: it neither selects it nor takes the focus. `chosenBy` is the click that chose, until the next click of its own.
  const chosenBy = useRef<ChoiceClick | null>(null);
  const timed = useRef(false);
  const isEndOfChoice = ({ detail, timeStamp, clientX, clientY }: MouseEvent) => {
    const first = chosenBy.current;
    if (!first) return false;
    if (!timed.current) return detail > 1;
    // A click without coordinates is made by a script or an assistive technology, not by a second tap.
    if (detail === 0 || (clientX === 0 && clientY === 0)) return false;
    return (
      timeStamp - first.timeStamp < DOUBLE_TAP_MS &&
      Math.abs(clientX - first.clientX) <= DOUBLE_TAP_PX &&
      Math.abs(clientY - first.clientY) <= DOUBLE_TAP_PX
    );
  };
  const choose = (value: number, click: ChoiceClick | null) => {
    chosenBy.current = click;
    setView('days');
    goToMonth(view === 'months' ? formatIsoMonth(year, value) : monthInYear(value));
  };
  const moveInPanel = (from: number, index: number, key: GridNavigationKey, isRtl: boolean, columns: number): number => {
    if (view === 'months') {
      const to = from + getPanelStep(index, key, columns, isRtl);
      return to < 1 || to > 12 ? from : to;
    }
    const to = from + (key === 'PageUp' ? -YEARS_PER_PAGE : key === 'PageDown' ? YEARS_PER_PAGE : getPanelStep(index, key, columns, isRtl));
    if (yearPageOf(to) === page) return to < MIN_YEAR || to > MAX_YEAR ? from : to;
    // Another page: the same place in the nearest one with an allowed year.
    const next = stepYearPage(page, to < from ? -1 : 1, limits);
    if (next === null) return from;
    setPage(next);
    return Math.min(Math.max(next + to - yearPageOf(to), MIN_YEAR), MAX_YEAR);
  };

  const select = (date: IsoDate) => {
    if (disabled || readOnly || date === selected || !isDateSelectable(date, limits)) return;
    if (!valueControlled) setInternalValue(date);
    onValueChange?.(date);
  };

  const canSelectToday = !disabled && !readOnly && isDateSelectable(today, limits);
  const selectToday = (event: MouseEvent<HTMLElement>) => {
    event.currentTarget.focus();
    setView('days');
    setFocused(null);
    goToMonth(monthOf(today));
    select(today);
  };

  const dateOf = (target: EventTarget | null): IsoDate | null => {
    const cell = (target as HTMLElement | null)?.closest?.('[data-iso]');
    return (cell?.getAttribute('data-iso') as IsoDate | undefined) ?? null;
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    if (disabled) return;
    const from = dateOf(event.target);
    if (!from) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(from);
      return;
    }
    if (!isGridNavigationKey(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const isRtl = readRtl();
    if (isRtl !== rtl) setRtl(isRtl);
    const target = getKeyboardTarget(from, event.key, { shift: event.shiftKey, rtl: isRtl, weekStartsOn });
    if (!target) return;
    const month = monthOf(target);
    if (month !== visibleMonth && !canReach(month)) return;
    setFocused(target);
    goToMonth(month);
  };
  const handleClick = (event: MouseEvent<HTMLTableElement>) => {
    // Prevented: the DatePicker around leaves it alone too.
    if (isEndOfChoice(event)) return event.preventDefault();
    chosenBy.current = null;
    const date = dateOf(event.target);
    if (date) select(date);
  };
  const handleFocus = (event: FocusEvent<HTMLTableElement>) => {
    const date = dateOf(event.target);
    if (date) setFocused(date);
    setFocusInside(true);
  };
  const handleBlur = (event: FocusEvent<HTMLTableElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocusInside(false);
  };

  // --- rendering --------------------------------------------------------------------------------
  const headingId = `${useId()}-month`;
  const rows = getMonthGrid(visibleMonth, weekStartsOn);
  const weekdays = Array.from({ length: 7 }, (_, i) => ((weekStartsOn + i) % 7) as Weekday);
  const interactive = !disabled && !readOnly;
  const titleId = `${headingId}-title`;
  const title = formatters.title(visibleMonth, 'short');
  // In a calendar whose year does not start in January (Persian, Islamic) the year depends on the month: a cell says the year
  // the title will show, and the current one the year it shows.
  const yearText = (value: number) =>
    formatters.title(value !== year && isYearNavigable(value, limits) ? monthInYear(value) : formatIsoMonth(value, monthNumber), 'short').year;
  const panelItems = (): (PanelItem | null)[] =>
    view === 'months'
      ? Array.from({ length: 12 }, (_, i) => {
          const month = formatIsoMonth(year, i + 1);
          const { month: name, year: itsYear, yearFirst } = formatters.title(month, 'short');
          // The months of another year than the one in the title say it (same calendars as above).
          const withYear = itsYear !== title.year;
          const text = !withYear ? name : yearFirst ? `${itsYear} ${name}` : `${name} ${itsYear}`;
          return { value: i + 1, text, small: withYear, name: withShown(formatters.month(month), text), unavailable: !isMonthNavigable(month, limits) };
        })
      : Array.from({ length: YEARS_PER_PAGE }, (_, i) => {
          const value = page + i;
          return value < MIN_YEAR || value > MAX_YEAR ? null : { value, text: yearText(value), unavailable: !isYearNavigable(value, limits) };
        });
  // Out of sight and of reach, but still there: their room is the same with the days, the months and the years.
  const hiddenUnderPanel = view === 'days' ? undefined : ({ visibility: 'hidden' } as const);
  const arrow = (unit: 'month' | 'year', next: boolean, name: string, enabled: boolean, onClick: () => void) => (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={name}
      disabled={disabled || !enabled}
      onClick={onClick}
      // While the months or the years are shown only the double arrows act; the others keep their room.
      style={unit === 'month' ? hiddenUnderPanel : undefined}
    >
      <Glyph path={ARROWS[unit]} className={rtl !== next && '[transform:scaleX(-1)]'} />
    </Button>
  );
  const titleButton = (shows: 'months' | 'years', name: string, shown: string) => (
    <Button
      key={shows}
      ref={shows === 'months' ? monthButtonRef : yearButtonRef}
      id={`${titleId}-${shows}`}
      type="button"
      variant="ghost"
      size="sm"
      aria-label={name}
      aria-expanded={view === shows}
      disabled={disabled}
      onClick={(event) => toggleView(shows, event.currentTarget)}
      // The key that chose a month or a year, still held down when the focus comes back here, does not open them again.
      onKeyDown={(event) => event.repeat && (event.key === 'Enter' || event.key === ' ') && event.preventDefault()}
      className={cn(TITLE_BUTTON, !disabled && 'text-rop-text', view === shows && TITLE_BUTTON_OPEN)}
    >
      {shown}
      <Glyph path="m4 6 4 4 4-4" className="size-3" />
    </Button>
  );
  const fullMonth = formatters.title(visibleMonth, 'long').month;
  const titleButtons = [
    titleButton('months', withShown(text.chooseMonth(fullMonth), title.month), title.month),
    titleButton('years', text.chooseYear(title.year), title.year),
  ];

  return (
    <div
      {...rest}
      ref={mergedRef}
      role="group"
      id={fieldProps.id}
      aria-labelledby={fieldProps['aria-labelledby']}
      aria-describedby={fieldProps['aria-describedby']}
      aria-disabled={disabled || undefined}
      /* Focusable by script only while disabled: where the focus goes when it is disabled under the user. */
      tabIndex={disabled ? -1 : rest.tabIndex}
      data-invalid={invalid || undefined}
      className={cn(ROOT, invalid && !disabled && 'border-rop-error', disabled && ROOT_DISABLED, readOnly && ROOT_READONLY, className)}
    >
      <div className={BODY} onPointerDown={(event) => (timed.current = event.pointerType === 'touch' || event.pointerType === 'pen')}>
        <div className="flex flex-col gap-2 @container">
          <div ref={headerRef} className={cn(HEADER, formatters.longTitle && HEADER_LONG)}>
            {arrow('year', false, view === 'years' ? text.previousYears : text.previousYear, previousYear !== null, () => goToYear(previousYear))}
            {arrow('month', false, text.previousMonth, canPrevious, () => goToMonth(previousMonth!))}
            <div className={cn(HEADING, formatters.longTitle && HEADING_LONG)}>{title.yearFirst ? titleButtons.reverse() : titleButtons}</div>
            {arrow('month', true, text.nextMonth, canNext, () => goToMonth(nextMonth!))}
            {arrow('year', true, view === 'years' ? text.nextYears : text.nextYear, nextYear !== null, () => goToYear(nextYear))}
          </div>
          <div className="relative">
            <div id={headingId} aria-live="polite" className="sr-only">
              {view === 'years'
                ? `${yearText(Math.max(page, MIN_YEAR))} – ${yearText(Math.min(page + YEARS_PER_PAGE - 1, MAX_YEAR))}`
                : formatters.month(visibleMonth)}
            </div>
            <table
              ref={gridRef}
              role="grid"
              aria-labelledby={headingId}
              aria-readonly={readOnly || undefined}
              aria-disabled={disabled || undefined}
              className={GRID}
              style={hiddenUnderPanel}
              onKeyDown={handleKeyDown}
              onMouseDown={(event) => isEndOfChoice(event) && event.preventDefault()}
              onClick={handleClick}
              onFocus={handleFocus}
              onBlur={handleBlur}
            >
              <thead>
                <tr>
                  {weekdays.map((weekday) => (
                    <th key={weekday} scope="col" aria-label={formatters.weekdayLong(weekday)} className={TH}>
                      {formatters.weekdayShort(weekday)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((date, c) => {
                      if (!date) return <td key={c} className={CELL} />;
                      const isSelected = date === selected;
                      const isToday = date === today;
                      const selectable = isDateSelectable(date, limits);
                      return (
                        <td
                          key={c}
                          role="gridcell"
                          data-iso={date}
                          data-rop-name={date === tabStop && view === 'days' ? fieldName : undefined}
                          aria-label={formatters.fullDate(date)}
                          aria-selected={isSelected}
                          aria-current={isToday ? 'date' : undefined}
                          aria-disabled={!selectable || undefined}
                          tabIndex={disabled ? undefined : date === tabStop ? 0 : -1}
                          className={cn(
                            CELL,
                            !disabled && DAY_CELL,
                            interactive && selectable && !isSelected && DAY_CELL_ACTIVE,
                            interactive && !selectable && 'cursor-not-allowed',
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              DAY,
                              interactive && selectable && !isSelected && DAY_HOVER,
                              isToday && DAY_TODAY,
                              isToday &&
                                !isSelected &&
                                (disabled ? DAY_TODAY_UNSELECTED_DISABLED : readOnly ? DAY_TODAY_UNSELECTED_READONLY : DAY_TODAY_UNSELECTED),
                              !selectable && !isSelected && DAY_UNAVAILABLE,
                              isSelected &&
                                (disabled ? DAY_SELECTED_DISABLED : readOnly ? DAY_SELECTED_READONLY : invalid ? DAY_SELECTED_INVALID : DAY_SELECTED),
                            )}
                          >
                            {formatters.day(date)}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            {view !== 'days' && (
              <CalendarPanel
                key={view}
                columns={view === 'months' ? 3 : 4}
                items={panelItems()}
                current={view === 'months' ? monthNumber : year}
                labelledBy={`${titleId}-${view}`}
                disabled={disabled}
                fieldName={fieldName}
                isRtl={readRtl}
                opener={view === 'months' ? monthButtonRef : yearButtonRef}
                onMove={moveInPanel}
                onChoose={choose}
                classes={{
                  cell: DAY_CELL,
                  face: DAY,
                  available: DAY_CELL_ACTIVE,
                  underPointer: DAY_HOVER,
                  unavailable: DAY_UNAVAILABLE,
                  current: readOnly ? DAY_SELECTED_READONLY : DAY_SELECTED,
                }}
              />
            )}
          </div>
        </div>
      </div>
      <div className={FOOTER}>
        {/* `data-rop-today`: the DatePicker closes also when today is already selected. */}
        <Button type="button" variant="ghost" size="sm" disabled={!canSelectToday} data-rop-today={today} onClick={selectToday}>
          {text.today}
        </Button>
      </div>
    </div>
  );
});
