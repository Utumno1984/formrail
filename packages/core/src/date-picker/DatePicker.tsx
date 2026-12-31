import {
  forwardRef,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Button } from '../button/Button';
import { Calendar, type CalendarLabels } from '../calendar/Calendar';
import { isIsoDate, limitsConflict, type IsoDate, type Weekday } from '../calendar/date-math';
import { resolveLocale, toUtcDate } from '../calendar/locale';
import { FieldContext } from '../field/FieldContext';
import { useCommitWhenShown, useDraftReport, useFormReset } from '../field/use-draft-report';
import { useFieldControlProps } from '../field/useFieldControlProps';
import { Icon } from '../icon/Icon';
import { Input, type InputSize } from '../input/Input';
import { overlayLayer } from '../overlay/layers';
import { useReturnFocus } from '../overlay/use-return-focus';
import { splitHostClasses } from '../internal/margin-classes';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { formatDateText, getDateTextFormat, parseDateText, type ParsedDateText } from './date-format';

export type DatePickerSize = InputSize;

/** Why a typed text was not accepted as a date (see `onInvalidInput`). */
export type DatePickerInvalidReason = 'unparsable' | 'out-of-range' | 'disabled-date';

/** Texts of the DatePicker (spec §1.13.3: English defaults, merged key by key with `labels`). */
export interface DatePickerLabels extends CalendarLabels {
  /** Name of the calendar button with nothing selected, and of the calendar popover. Default `Choose date`. */
  chooseDate: string;
  /**
   * Name of the calendar button with a date selected, from that date written out in the locale
   * ("March 3, 2026"). Default `Choose date, selected March 3, 2026`.
   */
  chooseDateSelected: (date: string) => string;
  /** What the browser says when it blocks a form on a text that is not a date. Default `Enter a date.` */
  unparsable?: string;
  /**
   * What the browser says when it blocks a form on a date outside the limits, which come as the field writes them
   * (`undefined`: no such limit; both the same: the only date accepted). Default
   * `Enter a date from 03/01/2026 to 03/31/2026.`, `Enter a date on or after 03/01/2026.`,
   * `Enter a date on or before 03/31/2026.`, `Enter 03/01/2026.`
   */
  outOfRange?: (min: string | undefined, max: string | undefined) => string;
  /** What the browser says when it blocks a form on a date that `isDateDisabled` refuses. Default `This date is not available.` */
  disabledDate?: string;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx, #549). */
export const DEFAULT_LABELS: Required<Omit<DatePickerLabels, keyof CalendarLabels>> = {
  chooseDate: 'Choose date',
  chooseDateSelected: (date) => `Choose date, selected ${date}`,
  unparsable: 'Enter a date.',
  outOfRange: (min, max) =>
    min === max
      ? `Enter ${min}.`
      : `Enter a date ${min === undefined ? `on or before ${max}` : max === undefined ? `on or after ${min}` : `from ${min} to ${max}`}.`,
  disabledDate: 'This date is not available.',
};

export interface DatePickerProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'defaultValue' | 'onChange' | 'size' | 'type' | 'min' | 'max' | 'children' | 'role'
  > {
  /**
   * Controlled value, a calendar date `YYYY-MM-DD`. `null` (or `undefined` passed explicitly:
   * `'value' in props` makes it controlled, as for `Calendar`) = no date, an empty text. An invalid
   * string is shown as no date, with a `console.error` in development. Changing it from outside
   * (async hydration included) never calls `onValueChange`. While the user is typing, the text stays until the
   * focus leaves the input or Enter (as on `NumberInput`); without a text being typed it follows at once. A committed
   * text that was not accepted stays when the value becomes empty (see the component).
   */
  value?: IsoDate | null | undefined;
  /** Initial value when uncontrolled, and the value a native form reset restores. */
  defaultValue?: IsoDate | undefined;
  /**
   * Called **only** for a user gesture that changes the value: a date picked in the calendar, or a
   * typed text committed (focus leaving the input, Enter; see the component for a field hidden while typing) that
   * differs from the value. The empty value is `null` (emptying the text). A committed text that is not an acceptable date also gives `null` (the form
   * never keeps a valid date different from the one the user sees) followed by `onInvalidInput`;
   * the text stays as typed, to be corrected. Never called when `value`, `locale`, `min`, `max` or
   * `isDateDisabled` change from outside, nor when the popover opens or closes. Focus loss and Enter on
   * an unedited input call it only for a text that was not accepted and that the limits accept by now.
   */
  onValueChange?: ((value: IsoDate | null) => void) | undefined;
  /**
   * Called when a committed text is not accepted: `'unparsable'` (not a date in the locale's
   * numeric order with a 4-digit year, nor an ISO date), `'out-of-range'` (before `min`, after
   * `max`, or `min > max`), `'disabled-date'` (`isDateDisabled`). Showing a message is the
   * consumer's (e.g. a Field `error` from its validation). Three cases are the consumer's as well:
   *
   * - Clearing that message. An accepted date clears it from `onValueChange`, but emptying a text
   *   that was not accepted calls nothing (the value already is `null`): clear it in `onBlur`, and in
   *   `onKeyDown` on Enter, when `event.currentTarget.value` is blank. Not whenever the focus leaves:
   *   a text left as it was is not reported again. `onBlur` is not called for a text committed when a hidden
   *   field is shown again (see the component): clear the message where you show the field.
   * - Discarding a form. With an empty saved value, a reset changes no prop and the text stays (so does a text not
   *   committed yet, whatever the saved value): with `useObjectPageForm`, pass `key={form.resetCount}` (see `resetCount`).
   * - Blocking the field, or setting its value from outside. The text goes and nothing is called: clear the
   *   message there too.
   *
   * @example
   * ```tsx
   * // The message is the consumer's: set it for a refused text, clear it for an accepted value or an emptied
   * // text, and where the field is blocked or its value is set from outside (no callback tells those).
   * const lock = () => {
   *   setLocked(true);
   *   setError(undefined);
   * };
   * <Field label="Due date" error={error} {...(locked ? { state: 'locked', stateReason: 'Approved.' } : {})}>
   *   <DatePicker
   *     value={dueDate}
   *     locale="en-US"
   *     onValueChange={(next) => {
   *       setDueDate(next);
   *       if (next !== null) setError(undefined);
   *     }}
   *     onInvalidInput={() => setError('Enter a date as MM/DD/YYYY.')}
   *     onBlur={(event) => {
   *       if (!event.currentTarget.value.trim()) setError(undefined);
   *     }}
   *   />
   * </Field>
   * ```
   */
  onInvalidInput?: ((text: string, reason: DatePickerInvalidReason) => void) | undefined;
  /** First selectable date (inclusive), also for typed text. */
  min?: IsoDate | undefined;
  /** Last selectable date (inclusive), also for typed text. */
  max?: IsoDate | undefined;
  /** Dates that cannot be selected, also for typed text. */
  isDateDisabled?: ((date: IsoDate) => boolean) | undefined;
  /** The calendar's "today" (see `Calendar`). Pass it with SSR and in tests. */
  today?: IsoDate | undefined;
  /**
   * BCP 47 locale: the order and separator of the typed text (from `Intl.DateTimeFormat`), the
   * placeholder, the date in the button's name and the calendar. Default: the runtime's.
   */
  locale?: string | undefined;
  /** First day of the week of the calendar. Default: from `locale`. */
  weekStartsOn?: Weekday | undefined;
  /** Texts, merged with the English defaults. */
  labels?: Partial<DatePickerLabels> | undefined;
  /**
   * Height of the input and of the button.
   * @default 'md'
   */
  size?: DatePickerSize | undefined;
  /**
   * Classes for the input, merged with its own: a conflicting class wins. Margin, width and placement utilities go on
   * the root instead, the row around the input and the calendar button that the calendar is anchored to, so the margin
   * is around the whole control, the width and the place in the parent are the control's (the input takes the room the
   * button leaves), and the calendar starts at the input's edge. A margin set in another way (`style`, a class of your
   * own) has no effect. A variant that reads the state of the input (`focus:`, `disabled:`) reads the root instead, so
   * it never matches and its negation always does.
   */
  className?: string | undefined;
}

// Full literals (Tailwind scan). Logical properties only (spec §1.13.4).
// The row stretches in a Field column like an Input; the input takes the free width. The input and the
// calendar button each draw their focus line inside their own box (#1032, #1031), so the row has none and
// the gap only separates the two boxes.
const ROW = 'flex min-w-0 max-w-full items-center gap-2';
// `m-0!`: the consumer's margin goes on the row (#1099); a margin set in another way would change the gap to the button
// and move the input away from the calendar's edge.
const INPUT = 'm-0! min-w-0 flex-1';
// The popover holds the Calendar (which draws its own surface and frame): a drop effect and the room
// the viewport leaves, scrolling inside when there is not enough. Enter fade only under `motion-safe:`;
// the content unmounts on close at once (no exit animation, so the focus returns on the next frame).
const CONTENT =
  'max-w-(--radix-popover-content-available-width) max-h-(--radix-popover-content-available-height) overflow-auto ' +
  'rounded-rop-md [box-shadow:0_4px_16px_rgb(0_0_0/0.2)] motion-safe:data-[state=open]:animate-rop-overlay-in';
const COLLISION_PADDING = 8;

// Decorative calendar glyph (the button is named by aria-label).
const CALENDAR_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
    <path d="M3.5 10h17M8 3v4m8-4v4" />
  </svg>
);

const invalidDate = (v: unknown) => v !== undefined && v !== null && !isIsoDate(v);

function longDateFormatter(locale: string | undefined): (date: IsoDate) => string {
  const format = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  return (date) => format.format(toUtcDate(date));
}

/**
 * DatePicker: a text input in the locale's numeric format plus a button that opens a `Calendar` in
 * a popover. The value is a calendar date `YYYY-MM-DD`, like the Calendar's.
 *
 * The phone's own date picker is not used: it cannot refuse single dates (`isDateDisabled`), and it follows the phone's
 * language, not `locale`. An application that prefers it can put an `<Input type="date">` in a `Field`.
 *
 * The typed input sets no `inputMode`: the locale format contains separators that the numeric keypad of
 * iOS lacks. `inputMode` and `enterKeyHint` given by the consumer reach the input.
 *
 * - Typing: the order and separator come from the locale (`en-US` `MM/DD/YYYY`, `it-IT`
 *   `DD/MM/YYYY`), shown as the placeholder. The text is committed when the focus leaves the input and on Enter: a valid date
 *   is reformatted; an ISO date (`2026-03-15`, e.g. pasted) is accepted in every locale; see
 *   `onValueChange`/`onInvalidInput` for the empty and invalid cases.
 * - Popover: the button or Alt+ArrowDown in the input open it, with the focus on the selected date
 *   (else today, else the first selectable day). Picking a date (also the one already selected)
 *   closes it, and so does "Today"; Escape (which first goes back to the days from the months or the years of the
 *   calendar) and a click outside close it without changes. The focus then returns to the
 *   element that opened it (the button, or the input for Alt+ArrowDown), unless the user has
 *   already put it on another element. It is a `role="dialog"` on the `popover` level, above a
 *   Dialog or Sheet, whose Escape closes only the popover.
 * - Inside a `Field`: the input takes `id`, `aria-describedby`, `aria-invalid`, `aria-required`,
 *   `disabled`, `readOnly`, `data-rop-name` (as `Input`), but not `name` (see below). `disabled`: input and button out of
 *   the tab order. `forced`/`locked` (or `readOnly`): the input is read-only, the button stays
 *   focusable but never opens the calendar (click, Enter, Space; Alt+ArrowDown in the input), and
 *   carries the Field's description (the reason); an open popover closes. The button is named by its
 *   text followed by the Field's label, so two DatePickers on a page have distinct names.
 * - The calendar inside the popover is not wired to the Field (no duplicated id).
 * - `className` goes to the input, its margin, width and placement classes to the row; `ref` is the input.
 * - Focus loss and Enter check a text that was not accepted again: if `min`, `max` or `isDateDisabled` changed
 *   so that it is acceptable, it is committed (see below). A `locale` with another format rewrites the text with
 *   the value, a text that was not accepted included; a text being typed stays, and is read with the format that
 *   applies when it is committed.
 * - Hidden with the focus in the field (`<Activity>`, `<Suspense>`): the browser usually fires `focusout` after the hiding, and
 *   the text is committed then. It may take the focus with no event, when the node is moved or detached first: nothing is
 *   called while the field is hidden, and the text is committed by the same rules when it is shown again without the
 *   focus, once and before the paint (`onBlur` is not called; an `onValueChange` that throws then reaches the error
 *   boundary). Shown with the focus still in it, the draft goes on. If the value has changed meanwhile (another record, a
 *   value emptied by the app) and nothing hears the drafts (below), the text is dropped instead, and nothing is called:
 *   the field shows the new value. A change the field cannot tell (a discard to the same value, another record with the
 *   same value in this field, such as empty, or any reset with `onDraft` connected) does not drop it, and the text is
 *   committed there: with `useObjectPageForm`, pass `key={form.resetCount}` (see `resetCount`).
 * - Drafts (#1092): inside a `Field` with a `name`, the input reports the text being typed through the Field's
 *   `reportDraft` (see `DraftEvent`), which forwards it to `onDraft` of a `ValidationProvider`: `'start'` when the
 *   user changes the text or starts an IME composition, `'commit'` just before `onValueChange` (a picked date, or the
 *   empty value of a text that was not accepted), `'cancel'` when the draft ends without it (an equal value, a block,
 *   a native reset, an unmount or a hiding by `<Activity>`, a composition cancelled with no change, the date already
 *   selected picked in the calendar, which drops the text), `'resume'` when `<Activity>` shows it again with the text
 *   it kept. Never for a value or a `locale` from outside.
 * - With a `name` (own or the Field's), a hidden native input carries the value (`"2026-03-15"`, `""` when empty)
 *   for `FormData`, the same in every locale; the visible input has no `name`. A `disabled` field sends nothing. A
 *   native form reset restores `defaultValue` without calling `onValueChange` (a controlled field keeps its value),
 *   and drops a text being typed or not accepted, also while the field is hidden. The reset applies on the next task, as the browser resets the
 *   controls after the `reset` event: a submit in the same task as `form.reset()` still finds the field as it was.
 * - With a `name`, a committed text that was not accepted blocks the submit of a native form, which would otherwise
 *   send an empty value in silence: the browser moves the focus to the field and shows `labels.unparsable`,
 *   `labels.outOfRange` or `labels.disabledDate`, until the user types an acceptable text. After a change of `min`,
 *   `max` or `isDateDisabled` that makes the text acceptable, a submit is blocked with `labels.outOfRange` and the
 *   limits of now (`labels.disabledDate` when the field has no limit), never with a message saying the text is not a
 *   date, until the text is committed again. Not when the field is `disabled` or read-only, nor in a form with
 *   `noValidate` (the way out of one that shows its own errors). As with a native `type="date"`, a field out of sight
 *   blocks too, with nothing shown: in a hidden panel that stays mounted or a closed `<details>`, show it before the
 *   submit, or use `noValidate`. A message set with `setCustomValidity` through the `ref` is kept, unless the field
 *   becomes disabled or read-only in the same step. Typed text not committed yet does not block: a submit from code
 *   while the user types sends the last committed value.
 *
 * A committed text that was not accepted (the same rules on `NumberInput` and `DatePicker`):
 *
 * - It stays on screen until the value changes to something other than the empty value it gave. A render that
 *   still carries the value from before the commit keeps it: a parent may apply `onValueChange` in
 *   `startTransition`, or not apply it at all. A value from outside replaces it and calls nothing.
 * - A parent that keeps its value and refuses the empty one leaves the text on screen, as `onInvalidInput`
 *   reported it.
 * - A valid text is never kept: until the parent applies its value, the field shows the value it has (for one
 *   render under `startTransition`), and a parent that refuses it brings its own value back. A commit is compared
 *   with the value shown: the same text committed again calls `onValueChange` again (a parent that refused it may
 *   accept it now), and a commit of the value shown calls it only when the field emitted another value since then.
 * - When the field becomes blocked (a Field `forced`, `locked` or `disabled`, or the control's own `readOnly` or
 *   `disabled`), the text that was not accepted and any text being typed are dropped in the same render, and the
 *   field shows its value. Nothing is called, and the dropped text does not come back when the field is editable
 *   again.
 * - When `min` or `max` change, nothing is committed and the text stays as it is. The next focus loss or Enter
 *   checks it again against the new limits: if it is accepted, `onValueChange` is called with its value; if it is
 *   still refused, nothing is reported again.
 * - No callback tells that a kept text was dropped (a value from outside, a block, a reset): a message set from
 *   `onInvalidInput` is cleared by the consumer where it sets the value or blocks the field (see the example of
 *   `onInvalidInput`).
 */
export const DatePicker = /* @__PURE__ */ forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(props, ref) {
  const {
    value: valueProp,
    defaultValue,
    onValueChange,
    onInvalidInput,
    min: minProp,
    max: maxProp,
    isDateDisabled,
    today,
    locale: localeProp,
    weekStartsOn,
    labels,
    size = 'md',
    className,
    placeholder,
    disabled: ownDisabled,
    readOnly: ownReadOnly,
    onBlur,
    onKeyDown,
    onCompositionStart,
    onCompositionEnd,
    autoComplete,
    ...rest
  } = props;
  const controlled = 'value' in props;

  const control = useContext(FieldContext);
  // Resolved here and given to the input outside the Field's context: its `name` goes to the hidden input (#1094).
  const fieldProps = useFieldControlProps({ ...rest, disabled: ownDisabled, readOnly: ownReadOnly });
  const disabled = fieldProps.disabled === true;
  const blocked = !disabled && (fieldProps.readOnly === true || control?.interactionBlocked === true);
  const locked = disabled || blocked;

  // The calendar's own texts go to it as they are.
  const text: typeof DEFAULT_LABELS = {
    // A blank message gives its own default: never a blank one, which would let the empty value go.
    unparsable: labels?.unparsable || DEFAULT_LABELS.unparsable,
    outOfRange: (from, to) => labels?.outOfRange?.(from, to) || DEFAULT_LABELS.outOfRange(from, to),
    disabledDate: labels?.disabledDate || DEFAULT_LABELS.disabledDate,
    chooseDate: labels?.chooseDate ?? DEFAULT_LABELS.chooseDate,
    chooseDateSelected: labels?.chooseDateSelected ?? DEFAULT_LABELS.chooseDateSelected,
  };

  // --- inputs -----------------------------------------------------------------------------------
  const min = isIsoDate(minProp) ? minProp : undefined;
  const max = isIsoDate(maxProp) ? maxProp : undefined;
  const locale = resolveLocale(localeProp);
  const format = useMemo(() => getDateTextFormat(locale), [locale]);
  const longDate = useMemo(() => longDateFormatter(locale), [locale]);

  const [inner, setInner] = useState<IsoDate | null>(() => (isIsoDate(defaultValue) ? defaultValue : null));
  const selected: IsoDate | null = controlled ? (isIsoDate(valueProp) ? valueProp : null) : inner;
  const toText = (date: IsoDate | null) => (date ? formatDateText(date, format) : '');

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    if (controlled && invalidDate(valueProp)) {
      console.error(`[formrail] <DatePicker> \`value\` ${JSON.stringify(valueProp)} is not a valid ISO date (YYYY-MM-DD): the field is empty.`);
    }
  }, [controlled, valueProp]);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    for (const [name, v] of [
      ['defaultValue', defaultValue],
      ['min', minProp],
      ['max', maxProp],
    ] as const) {
      if (invalidDate(v)) console.error(`[formrail] <DatePicker> \`${name}\` ${JSON.stringify(v)} is not a valid ISO date (YYYY-MM-DD): it is ignored.`);
    }
  }, [defaultValue, minProp, maxProp]);

  // --- the text and its commit contract (#1085): the rules that keep or drop a text live here and in `commit` --------
  // What the user typed; `null` = not typing, the text derives from the value and the format.
  const [draft, setDraft] = useState<string | null>(null);
  // A committed text that was not accepted (it emitted `null`), shown as typed.
  const [kept, setKept] = useState<string | null>(null);
  // The value and format of the last render, and the last value emitted since that value came: a commit compares with
  // both. A parent may apply a value later (`startTransition`) or never: the render after a commit may still carry the
  // old one.
  const [seen, setSeen] = useState({ value: selected, pattern: format.pattern });
  const [sent, setSent] = useState<{ value: IsoDate | null } | null>(null);
  if (seen.value !== selected || seen.pattern !== format.pattern) {
    setSeen({ value: selected, pattern: format.pattern });
    // A value or a format from outside never replaces a text being typed (#1092, as on NumberInput and Combobox): the
    // draft is parsed with the format of the commit. Without a draft the text follows at once.
    if (seen.value !== selected) setSent(null);
    // Decision 1: only a value that changes to something other than the empty one drops a kept text (a new format
    // rewrites it too). A render that still carries the value from before the commit keeps it.
    if (selected !== null || seen.pattern !== format.pattern) setKept(null);
  }
  // Decision 2: a blocked field shows its value, in this render (no frame with the text), and calls nothing.
  if (locked && (draft !== null || kept !== null)) {
    setDraft(null);
    setKept(null);
  }
  const textValue = draft ?? kept ?? toText(selected);
  // The draft as the Field hears it (#1092): opened by the user's text, ended here by `emit`, `commit`, a block, a reset.
  const draftReport = useDraftReport(locked);

  const emit = (next: IsoDate | null) => {
    // Equal to the rendered value: nothing to report, unless the field emitted another value since that value came (a
    // second commit before the parent applied the first one is a change too). Any other value is reported, also one
    // emitted before: a parent that refused it may accept it now, and one still applying it gets the same value again.
    if (next === selected && (sent === null || sent.value === selected)) return draftReport.end('cancel');
    setSent({ value: next });
    if (!controlled) setInner(next);
    // Just before the callback, also for the empty value of a text that was not accepted.
    draftReport.end('commit');
    onValueChange?.(next);
  };

  const reasonOf = (parsed: ParsedDateText): DatePickerInvalidReason | null => {
    if (parsed.kind === 'invalid') return 'unparsable';
    if (parsed.kind === 'empty') return null;
    if (limitsConflict({ min, max }) || (min !== undefined && parsed.date < min) || (max !== undefined && parsed.date > max)) {
      return 'out-of-range';
    }
    return isDateDisabled?.(parsed.date) ? 'disabled-date' : null;
  };

  // Focus loss and Enter. Without a draft, a text that was not accepted is read again (decision 3): the limits may
  // accept it by now; still refused, it is not reported again.
  const commit = () => {
    const typed = draft ?? kept;
    // Nothing typed and nothing kept: always so on a blocked field (decision 2). A composition with no text yet ends here.
    if (typed === null) return draftReport.end('cancel');
    setDraft(null);
    const parsed = parseDateText(typed, format);
    const reason = reasonOf(parsed);
    if (reason) {
      if (draft === null) return draftReport.end('cancel'); // Already reported.
      setKept(typed);
      emit(null);
      onInvalidInput?.(typed, reason);
      return;
    }
    setKept(null);
    emit(parsed.kind === 'date' ? parsed.date : null);
  };

  // --- the native form (#1094) ---------------------------------------------------------------------
  const name = fieldProps.name;
  const inputRef = useRef<HTMLInputElement>(null);
  const composedRef = useMemo(() => composeRefs(inputRef, ref), [ref]);

  // The focus has left the input: a composition does not survive it.
  const composing = useRef(false);
  const leave = () => {
    composing.current = false;
    commit();
  };

  // The visible text is not what the hidden input sends (an empty value): the browser's validation is told, as on
  // NumberInput (#1084). From the commit that refused a text until the user types an acceptable one.
  let message = '';
  const refused = kept === null ? null : reasonOf(parseDateText(draft ?? kept, format));
  if (kept !== null && name && !locked && (draft === null || refused)) {
    const limit = (date: IsoDate | undefined) => (date === undefined ? date : formatDateText(date, format));
    if (refused === 'unparsable') message = text.unparsable;
    // A kept text the limits accept by now (not committed again yet): never "not a date", which it is.
    else if (refused === 'out-of-range' || (refused === null && (min !== undefined || max !== undefined))) {
      message = text.outOfRange(limit(min), limit(max));
    } else message = text.disabledDate;
  }
  const ownMessage = useRef('');
  useEffect(() => {
    const input = inputRef.current;
    if (!input || (!message && !ownMessage.current)) return;
    // A message that is not ours (the consumer's, through the ref) stays. A disabled or read-only field does not
    // tell which one it has.
    if (input.validity.customError && (!ownMessage.current || (input.willValidate && input.validationMessage !== ownMessage.current))) {
      ownMessage.current = '';
      return;
    }
    input.setCustomValidity(message);
    // Read back: a browser may shorten it.
    ownMessage.current = message && (input.validationMessage || message);
  });

  // Drops the text, typed or not accepted: the field shows its value. Nothing is called.
  const clear = () => {
    setDraft(null);
    setKept(null);
    setSent(null);
    draftReport.end('cancel');
  };
  // A native form reset, on the next task, also while the field is hidden.
  const resetting = useFormReset(inputRef, () => {
    if (!controlled) setInner(isIsoDate(defaultValue) ? defaultValue : null);
    clear();
  });
  useCommitWhenShown(draftReport, inputRef, resetting, { typing: draft !== null, value: selected, sent, composing, commit, clear });

  // --- popover ----------------------------------------------------------------------------------
  const [open, setOpen] = useState(false);
  // Never open while it cannot be used: closes at once when the Field becomes disabled/locked.
  if (open && locked) setOpen(false);
  const buttonRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  useReturnFocus({
    open,
    fallbackRef: buttonRef,
    // A click outside on another focusable element (another field): the focus stays there.
    skipWhen: () => {
      const active = document.activeElement;
      return !!active && active !== document.body && !contentRef.current?.contains(active);
    },
  });

  const pick = (date: IsoDate) => {
    setDraft(null);
    setKept(null);
    emit(date);
    setOpen(false);
  };
  // `Calendar` reports only a change: picking the date already selected is a pick too. It drops a text being typed (or
  // kept) and closes the popover; as for a typed text, the draft ends with `'cancel'` and nothing is called, unless the
  // field emitted another date since the value came (the parent may not have applied it yet).
  // So is "Today" pressed with today selected.
  const reselect = (target: EventTarget | null) => {
    const cell = (target as HTMLElement | null)?.closest?.('[data-iso]:not([aria-disabled="true"]),[data-rop-today]');
    const date = cell?.getAttribute('data-iso') ?? cell?.getAttribute('data-rop-today');
    if (date && date === selected) pick(date);
  };

  // --- rendering --------------------------------------------------------------------------------
  const buttonId = `${useId()}-button`;
  const buttonName = selected ? text.chooseDateSelected(longDate(selected)) : text.chooseDate;
  const fieldLabel = control?.['aria-labelledby'];
  const { host, rest: inputClasses } = splitHostClasses(className, ['margin', 'width', 'placement']);

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) setOpen(false);
      }}
    >
      <Popover.Anchor asChild>
        <div className={cn(ROW, host)}>
          {/* Out of the Field's context: it takes the props resolved above, without the `name`. */}
          <FieldContext.Provider value={null}>
            <Input
              {...rest}
              {...fieldProps}
              name={undefined}
              ref={composedRef}
              type="text"
              size={size}
              autoComplete={autoComplete ?? 'off'}
              placeholder={placeholder ?? format.pattern}
              value={textValue}
              className={cn(INPUT, inputClasses)}
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                if (locked) return;
                setDraft(event.target.value);
                draftReport.start();
              }}
              onCompositionStart={(event: CompositionEvent<HTMLInputElement>) => {
                composing.current = true;
                // The draft opens with the composition, before any text: an update during it is a draft's.
                if (!locked) draftReport.composeStart(event.currentTarget.value);
                onCompositionStart?.(event);
              }}
              onCompositionEnd={(event: CompositionEvent<HTMLInputElement>) => {
                composing.current = false;
                // Cancelled with no change: the text follows the value again.
                if (draftReport.composeEnd(event.currentTarget.value)) setDraft(null);
                onCompositionEnd?.(event);
              }}
              // Committed first: the consumer's onBlur already sees the committed value (validation on blur).
              onBlur={(event: FocusEvent<HTMLInputElement>) => {
                leave();
                onBlur?.(event);
              }}
              onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                onKeyDown?.(event);
                // IME (spec §1.13.5): keys belong to the composition; keyCode 229 covers the keydown
                // some engines (Safari) fire right after `compositionend`.
                if (event.defaultPrevented || composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
                if (event.key === 'Enter') commit();
                else if (event.key === 'ArrowDown' && event.altKey) {
                  event.preventDefault();
                  if (locked) return;
                  commit();
                  setOpen(true);
                }
              }}
            />
          </FieldContext.Provider>
          <Button
            ref={buttonRef}
            id={buttonId}
            type="button"
            variant="secondary"
            size={size === 'sm' ? 'icon-sm' : 'icon-md'}
            aria-label={buttonName}
            aria-labelledby={fieldLabel ? `${buttonId} ${fieldLabel}` : undefined}
            // The reason why nothing opens is read on the button too.
            aria-describedby={blocked ? control?.['aria-describedby'] : undefined}
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            onClick={(event: MouseEvent<HTMLElement>) => {
              if (locked) {
                event.preventDefault();
                return;
              }
              setOpen((current) => !current);
            }}
          >
            <Icon size={size === 'sm' ? 'sm' : 'md'}>{CALENDAR_ICON}</Icon>
          </Button>
          {name === undefined ? null : <input type="hidden" name={name} value={selected ?? ''} disabled={disabled} form={rest.form} />}
        </div>
      </Popover.Anchor>
      {open ? (
        <Popover.Portal>
          <Popover.Content
            ref={contentRef}
            aria-label={text.chooseDate}
            side="bottom"
            align="start"
            sideOffset={4}
            collisionPadding={COLLISION_PADDING}
            // The focus goes to the calendar's tab stop; it is returned by `useReturnFocus`.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              contentRef.current?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')?.focus();
            }}
            onCloseAutoFocus={(event) => event.preventDefault()}
            // A press on the button while open is its own toggle, not a click outside.
            onInteractOutside={(event) => {
              if (buttonRef.current?.contains(event.target as Node)) event.preventDefault();
            }}
            className={cn(CONTENT, overlayLayer.popover)}
          >
            {/* The calendar is a plain control here: not the Field's (its id is the input's). */}
            <FieldContext.Provider value={null}>
              <Calendar
                // The border of every panel that pops up.
                className="border-rop-border-subtle"
                value={selected}
                onValueChange={pick}
                min={min}
                max={max}
                isDateDisabled={isDateDisabled}
                today={today}
                locale={locale}
                weekStartsOn={weekStartsOn}
                labels={labels}
                // Prevented: the second click of a double click on a month or a year, which is not a pick.
                onClick={(event) => !event.defaultPrevented && reselect(event.target)}
                onKeyDown={(event) => {
                  // On a day only: "Today" is a button, which these keys click.
                  if ((event.key === 'Enter' || event.key === ' ') && (event.target as HTMLElement).dataset.iso) reselect(event.target);
                }}
              />
            </FieldContext.Provider>
          </Popover.Content>
        </Popover.Portal>
      ) : null}
    </Popover.Root>
  );
});
