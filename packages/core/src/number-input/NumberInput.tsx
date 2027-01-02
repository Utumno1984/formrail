import {
  forwardRef,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';
import { resolveLocale } from '../calendar/locale';
import { FieldContext } from '../field/FieldContext';
import { useCommitWhenShown, useDraftReport, useFormReset } from '../field/use-draft-report';
import { useFieldControlProps } from '../field/useFieldControlProps';
import { Icon } from '../icon/Icon';
import { CONTROL_INVALID } from '../internal/field-control-styles';
import { stepperIcons } from '../internal/icons';
import { splitHostClasses } from '../internal/margin-classes';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import {
  canonicalString,
  clamp,
  createNumberLocale,
  normalizeLimit,
  normalizeStep,
  normalizeValue,
  stepFrom,
  type ParseResult,
} from './number-parse';
import { FOCUS_RING_INSET, FOCUS_RING_INVALID } from '../internal/focus-ring';

export type NumberInputSize = 'sm' | 'md';

/** Why a committed text was not accepted: see `NumberInputProps.onInvalidInput`. */
export type NumberInputInvalidReason = 'unparsable' | 'out-of-range';

/** Accessible names of the stepper buttons (spec §1.13.3), and the messages of a native form. */
export interface NumberInputLabels {
  /** Default `Increase`. */
  increment: string;
  /** Default `Decrease`. */
  decrement: string;
  /** What the browser says when it blocks a form on a text that is not a number. Default `Enter a number.` */
  unparsable?: string;
  /**
   * What the browser says when it blocks a form on a number outside the limits, which come as the field writes them
   * (`undefined`: no such limit; both the same: the only number accepted). Default `Enter a number from 0 to 100.`,
   * `Enter a number that is 0 or more.`, `Enter a number that is 100 or less.`, `Enter 5.`
   */
  outOfRange?: (min: string | undefined, max: string | undefined) => string;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx, #549). */
export const DEFAULT_LABELS: Required<NumberInputLabels> = {
  increment: 'Increase',
  decrement: 'Decrease',
  unparsable: 'Enter a number.',
  outOfRange: (min, max) =>
    min === max
      ? `Enter ${min}.`
      : `Enter a number ${min === undefined ? `that is ${max} or less` : max === undefined ? `that is ${min} or more` : `from ${min} to ${max}`}.`,
};

export interface NumberInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange' | 'size' | 'role' | 'type' | 'min' | 'max' | 'step' | 'inputMode' | 'children'
> {
  /**
   * Controlled value. `undefined` (the key being present) is the empty field; `null`, `NaN` and
   * `±Infinity` are shown as empty too (the last two with a development warning). A value outside
   * `[min, max]` is shown as it is: only a step (arrow keys, PageUp/PageDown, Home/End, steppers)
   * limits it, typed text never. Changing it from outside to a number rewrites a committed text that
   * was not accepted (see the component). Omit the prop to leave it uncontrolled.
   */
  value?: number | undefined;
  /** Initial value of the uncontrolled NumberInput, and the value a native form reset restores. */
  defaultValue?: number;
  /**
   * Called only for a user gesture, and only when the value really changes: on focus loss and on Enter
   * for typed text (never per keystroke; see the component for a field hidden while typing), at once for
   * ArrowUp/ArrowDown, PageUp/PageDown, Home/End and the stepper buttons. Emptying the text and leaving the field gives `undefined`. A committed
   * text that is not an acceptable number (not a number, or outside `[min, max]`) also gives
   * `undefined` (the form never keeps a number different from the one the user sees) followed by
   * `onInvalidInput`; the text stays as typed, to be corrected. Never called when `value` or
   * `locale` change from outside.
   */
  onValueChange?: (value: number | undefined) => void;
  /**
   * Called when a committed text is not accepted: `'unparsable'` (not a number in the locale's
   * format, see `locale`), `'out-of-range'` (below `min` or above `max`; with `min > max`, any
   * number but `min`). Showing a message is the consumer's (e.g. a Field `error` from its
   * validation). Four cases are the consumer's as well:
   *
   * - Clearing that message. An accepted number clears it from `onValueChange`, but emptying a text
   *   that was not accepted calls nothing (the value already is `undefined`): clear it in `onBlur`,
   *   and in `onKeyDown` on Enter, when `event.currentTarget.value` is blank. Not
   *   whenever the focus leaves: a text left as it was is not reported again. `onBlur` is not called for a text
   *   committed when a hidden field is shown again (see the component): clear the message where you show the field.
   * - Saving a form. In a native form the browser blocks the submit while the text stays (see the
   *   component), unless the form is `noValidate`. Any other save is the consumer's: treat `undefined`
   *   as a value it cannot save.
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
   * <Field label="Quantity" error={error} {...(locked ? { state: 'locked', stateReason: 'Approved.' } : {})}>
   *   <NumberInput
   *     value={quantity}
   *     max={100}
   *     onValueChange={(next) => {
   *       setQuantity(next);
   *       if (next !== undefined) setError(undefined);
   *     }}
   *     onInvalidInput={() => setError('Enter a number from 0 to 100.')}
   *     onBlur={(event) => {
   *       if (!event.currentTarget.value.trim()) setError(undefined);
   *     }}
   *   />
   * </Field>
   * ```
   */
  onInvalidInput?: ((text: string, reason: NumberInputInvalidReason) => void) | undefined;
  /** Lower limit. When `min > max`, `min` wins (development warning). */
  min?: number;
  /** Upper limit. */
  max?: number;
  /**
   * Amount of an arrow key or stepper press (PageUp/PageDown: × 10). A value ≤ 0 or
   * not finite falls back to `1` (development warning). Typed values are never rounded to it.
   * @default 1
   */
  step?: number;
  /**
   * BCP 47 tag of the text's format (decimal separator, digits). Default: the runtime's. An invalid
   * tag falls back to the runtime default. Typing accepts the locale's decimal separator and `.`;
   * thousands separators are never shown nor accepted.
   */
  locale?: string;
  /** Accessible names of the stepper buttons, and the messages of a native form. */
  labels?: Partial<NumberInputLabels>;
  /**
   * Height scale.
   * @default 'md'
   */
  size?: NumberInputSize;
  /**
   * Classes for the input, merged with its own: a conflicting class wins. Margin and placement utilities go on the root
   * instead, the row around the input and its steppers, so the margin is around the whole control and the place in the
   * parent is the control's. Width utilities (`w-*`, `min-w-*`, `max-w-*`) stay on the input, and the steppers stay on
   * its end edge. The end padding is the component's under a coarse pointer, where the steppers are wider: a `pe-*` has no
   * effect there. A margin set in another way (`style`, a class of your own) has no effect. A variant that reads the
   * state of the input (`focus:`, `disabled:`) reads the root instead, so it never matches and its negation always
   * does.
   */
  className?: string;
}

// Same box as Input (32px / 36px), with the end padding reserving the two 24px stepper buttons. Width cap: the
// container's stretch size, so the border box (and the steppers inside it) stays inside it (see TEXT_CONTROL_BOX, #909).
// Keyboard focus as on Input (#1047): a 2px line on the border, inside the box, in the error colour when invalid.
// Full width by default (#1076): in the row below nothing stretches it, so the width is that same stretch size (not
// `100%`, which would let a table cell squeeze it to its padding); a consumer width class replaces it in `cn()`. The end
// padding is at least 60px, as the steppers are at least 24px wide whatever the root font size. `m-0!`: a margin set in
// another way than a class (#1099) would move the input away from its steppers. Under a coarse pointer the end padding is
// the two steppers, at their width there (see `ROOT`), and 3px: a consumer `pe-*` does not replace it, as the text would
// go under them.
const INPUT = /* @__PURE__ */ (() =>
  'block w-[var(--rop-fill-max-w,100%)] max-w-[var(--rop-fill-max-w,100%)] supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] supports-[max-width:stretch]:[--rop-fill-max-w:stretch] ' +
  'm-0! min-w-0 rounded-rop-md border border-rop-border bg-rop-surface ps-3 pe-[max(3.75rem,60px)] pointer-coarse:pe-[calc(2*var(--rop-stepper)+3px)] font-rop-sans text-rop-control-responsive text-rop-text ' +
  'placeholder:text-rop-text-muted ' + FOCUS_RING_INSET + ' ' + FOCUS_RING_INVALID + ' ' +
  'read-only:bg-rop-readonly-surface read-only:not-disabled:border-dashed ' +
  'disabled:cursor-not-allowed disabled:border-rop-disabled-content disabled:bg-rop-disabled-surface disabled:text-rop-disabled-content disabled:placeholder:text-rop-disabled-content forced-colors:disabled:text-[GrayText] forced-colors:disabled:border-[GrayText]')();
const SIZE_CLASS: Record<NumberInputSize, string> = {
  sm: 'py-[5px]',
  md: 'py-[7px]',
};
// The input and, at its end, the zero-width box the steppers are positioned against: `className` and `style` are the
// input's, so only its sibling in a row follows the width they give it (#1076). The consumer's margin and placement
// classes go on this row instead (#1099): on the input a margin would move it away from the steppers. As tall as the
// input, also in a taller stretched cell. Positioned, so the whole field paints after the in-flow content next to it (a
// help text under it), not only its steppers.
// The width of a stepper under a coarse pointer (#725): 44px, the touch target of WCAG 2.5.5, where the field keeps room for
// five digits next to the two of them (153px and up at the default text size); in a narrower field what is left, never
// under 24px. Every digit in sight stays out of them: a tap on the text puts the caret there. The other terms are the start
// padding, the two borders and the 3px after the text. The width of the field is measured (see `WIDTH`).
const WIDTH = '--rop-number-input-width';
const ROOT =
  'relative flex h-fit min-w-0 max-w-full ' +
  'pointer-coarse:[--rop-stepper:clamp(24px,calc((var(--rop-number-input-width,999px)-0.75rem-5px-3*var(--text-rop-control-touch))/2),44px)]';
// Never shorter than a 24px stepper and its 3px above and below, which makes the row, and so the input, as tall (#1076):
// only a root font size under 16px gets there (the smaller field, `sm`, is 32px tall at 16px).
const STEPPERS_EDGE = 'relative min-h-[30px] w-0';
// 3px in from the top, bottom and end of the box (#1047): the focus line covers its outer 2px (the 1px border and
// 1px inside it), and the steppers keep 1px of room from that line. Each is 24px wide and 30px (md) or 26px (sm) tall, and
// never under 24px (WCAG 2.5.8), also where the host app sets a smaller root font size.
// Under a coarse pointer they end with the field, and are 44px tall: in a field of 36px (md) or 32px (sm) they pass its
// top and bottom by 4px or 6px, unseen (they have no background), and the field is not taller. The group is the one that
// passes, not each button, so a disabled stepper takes the tap too and does not leave it to what is behind.
const STEPPERS = 'absolute inset-y-[3px] end-[3px] flex pointer-coarse:inset-y-[min(0px,calc((100%-44px)/2))] pointer-coarse:end-0';
const STEPPER =
  'm-0 inline-flex w-6 min-w-[24px] pointer-coarse:w-(--rop-stepper) cursor-pointer items-center justify-center rounded-rop-sm border-0 bg-transparent p-0 text-rop-text-muted ' +
  'not-disabled:rop-hover:text-rop-text disabled:pointer-events-none disabled:text-rop-disabled-content forced-colors:disabled:text-[GrayText]';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

const warn = (message: string) => {
  if (process.env.NODE_ENV !== 'production') console.warn(`[formrail] <NumberInput> ${message}`);
};

/**
 * Numeric field: a text input with `role="spinbutton"`, a `number | undefined` value, `min`/`max`/
 * `step`, the arrow keys and two stepper buttons. Inside a `Field` it takes `id`,
 * `aria-describedby`, `aria-invalid`, `aria-required`, `aria-readonly`, `disabled`, `readOnly` and
 * `data-rop-name` from it, like `Input`.
 *
 * - Typing is a draft: the value is read on focus loss and on Enter, and not rounded to `step`. A
 *   committed text outside `[min, max]` or not a number is never corrected: it stays as typed, the
 *   value becomes `undefined` and `onInvalidInput` reports it. A `value` changed from outside while
 *   the user is typing does not replace the draft; without a draft the text follows it at once.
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
 *   user changes the text or starts an IME composition, `'commit'` just before `onValueChange` (a step included, and
 *   the empty value of a text that was not accepted), `'cancel'` when the draft ends without it (an equal value, a
 *   block, a native reset, an unmount or a hiding by `<Activity>`, a composition cancelled with no change), `'resume'`
 *   when `<Activity>` shows it again with the text it kept. Never for a value or a `locale` from outside.
 * - Focus loss and Enter check a text that was not accepted again, on every field, with a `name` or without:
 *   if `min`, `max` or `locale` changed so that it is acceptable, it is committed (see below).
 * - ArrowUp/ArrowDown ± `step`, PageUp/PageDown ± `step × 10`, Home/End → `min`/`max` (only when
 *   defined). The result is limited to `[min, max]`. From an empty field the first step sets `min`,
 *   or `0` without a `min` (then limited by `max`). Steps start from the valid draft while typing,
 *   else from the number of a committed text that was not accepted, else from the value, and carry
 *   no floating-point noise. During an IME composition Enter and the arrows do nothing.
 * - The stepper buttons are out of the tab order, keep the focus where it is and are disabled when
 *   the value a step starts from is at (or past) their limit, updated while typing. They do not
 *   repeat while held. Under a coarse pointer (a finger) each answers in 44 x 44 px: the field keeps its height, and below
 *   about 153px of width the steppers get narrower, down to 24px, to leave room for five digits.
 * - The mouse wheel never changes the value.
 * - `forced`/`locked` (or `readOnly`): focusable, and no channel (typing, paste, keys, steppers)
 *   changes the value; a draft pending when the Field becomes blocked is dropped at once (see below).
 * - With a `name` (own or the Field's), a hidden native input carries the canonical value (`"1.5"`,
 *   `""` when empty) for `FormData`; the visible input has no `name`. A native form reset restores
 *   `defaultValue` without calling `onValueChange`, also while the field is hidden.
 * - With a `name`, a committed text that was not accepted blocks the submit of a native form, which would
 *   otherwise send an empty value in silence: the browser moves the focus to the field and shows
 *   `labels.unparsable` or `labels.outOfRange`, until the user types an acceptable text. After a change of
 *   `min`, `max` or `locale` that makes the text acceptable, a submit is blocked with `labels.unparsable`
 *   until the text is committed again. Not when the field is `disabled` or read-only, nor in a form with `noValidate` (the way out of one that shows
 *   its own errors). As with a native `type="number"`, a field out of sight blocks too, with nothing
 *   shown: in a hidden panel that stays mounted or a closed `<details>`, show it before the submit, or use
 *   `noValidate`. A message set with `setCustomValidity` through the `ref` is kept, unless the field
 *   becomes disabled or read-only in the same step. Typed text not committed yet does not block: a submit
 *   from code while the user types sends the last committed value.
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
export const NumberInput = /* @__PURE__ */ forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(props, ref) {
  const {
    value: valueProp,
    defaultValue,
    onValueChange,
    onInvalidInput,
    min: minProp,
    max: maxProp,
    step: stepProp,
    locale,
    labels: labelsProp,
    size = 'md',
    className,
    onKeyDown,
    onBlur,
    onCompositionStart,
    onCompositionEnd,
    ...rest
  } = props;
  const control = useContext(FieldContext);
  const fieldProps = useFieldControlProps(rest);
  const blocked = (control?.interactionBlocked ?? false) || !!fieldProps.readOnly || !!fieldProps.disabled;

  const controlled = 'value' in props;
  const [inner, setInner] = useState<number | undefined>(() => normalizeValue(defaultValue));
  const value = controlled ? normalizeValue(valueProp) : inner;

  // --- the text and its commit contract (#1085): the rules that keep or drop a text live here and in `commit` --------
  // What the user typed; `null` = not typing, the text derives from the value.
  const [draft, setDraft] = useState<string | null>(null);
  // A committed text that was not accepted (it emitted `undefined`), shown as typed.
  const [kept, setKept] = useState<string | null>(null);
  // The value of the last render, and the last value emitted since that value came: a commit compares with both. A
  // parent may apply a value later (`startTransition`) or never: the render after a commit may still carry the old one.
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState<{ value: number | undefined } | null>(null);
  if (!Object.is(seen, value)) {
    setSeen(value);
    setSent(null);
    // Decision 1: only a value that changes to something other than the empty one drops a kept text. A render that
    // still carries the value from before the commit keeps it.
    if (value !== undefined) setKept(null);
  }
  // Decision 2: a blocked field shows its value, in this render (no frame with the text), and calls nothing.
  if (blocked && (draft !== null || kept !== null)) {
    setDraft(null);
    setKept(null);
  }
  // The draft as the Field hears it (#1092): opened by the user's text, ended here by `emit`, `commit`, a block, a reset.
  const draftReport = useDraftReport(blocked);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const composing = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const composedRef = useMemo(() => composeRefs(inputRef, ref), [ref]);

  // The width of the input, whoever sets it (`className`, `style`, a column), for the steppers under a coarse pointer. Not
  // read at the mount: the observer calls back after the layout and before the paint. No state, so no render.
  useIsomorphicLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => input.parentElement?.style.setProperty(WIDTH, `${input.offsetWidth}px`));
    observer.observe(input, { box: 'border-box' });
    return () => observer.disconnect();
  }, []);

  const resolvedLocale = resolveLocale(locale);
  const numberLocale = useMemo(() => createNumberLocale(resolvedLocale), [resolvedLocale]);
  const min = normalizeLimit(minProp);
  const max = normalizeLimit(maxProp);
  const step = normalizeStep(stepProp);
  const labels = { ...DEFAULT_LABELS, ...labelsProp };
  const name = fieldProps.name;

  const formatted = value === undefined ? '' : numberLocale.format(value);
  const text = draft ?? kept ?? formatted;

  useEffect(() => {
    if (min !== undefined && max !== undefined && min > max) warn(`min (${min}) is greater than max (${max}): min wins.`);
  }, [min, max]);
  useEffect(() => {
    if (stepProp !== undefined && normalizeStep(stepProp) !== stepProp) warn(`step ${String(stepProp)} is not a finite number > 0: 1 is used.`);
  }, [stepProp]);
  useEffect(() => {
    if (controlled && typeof valueProp === 'number' && !Number.isFinite(valueProp)) {
      warn(`value ${String(valueProp)} is not a finite number: shown as empty.`);
    }
  }, [controlled, valueProp]);

  const reasonOf = (parsed: ParseResult): NumberInputInvalidReason | null => {
    if (parsed.kind === 'invalid') return 'unparsable';
    // In range = what the limits leave unchanged (with `min > max`, only `min`, as for the steps).
    return parsed.kind === 'number' && clamp(parsed.value, min, max) !== parsed.value ? 'out-of-range' : null;
  };

  // The visible text is not what the hidden input sends (an empty value): the browser's validation is told (#1084). From
  // the commit that refused a text until the user types an acceptable one, as a native field does: Firefox closes its
  // message only for a valid text, and while it is open it lies over the button the user needs.
  let message = '';
  const refused = kept === null ? null : reasonOf(numberLocale.parse(draft ?? kept));
  if (kept !== null && name && !blocked && (draft === null || refused)) {
    const limit = (n: number | undefined) => (n === undefined ? n : numberLocale.format(n));
    // Only a limit the text breaks now: after a change of the limits it may break none, until it is committed again.
    if (refused === 'out-of-range') {
      // With `min > max` only `min` is accepted.
      const top = min !== undefined && max !== undefined && min > max ? min : max;
      message = (labels.outOfRange ?? DEFAULT_LABELS.outOfRange)(limit(min), limit(top));
    }
    // Never blank, which would let the empty value go: a blank label gives the default.
    message ||= labels.unparsable || DEFAULT_LABELS.unparsable;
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
    if (!controlled) setInner(normalizeValue(defaultValue));
    clear();
    rerender();
  });

  const emit = (next: number | undefined) => {
    // Equal to the rendered value: nothing to report, unless the field emitted another value since that value came (a
    // second commit before the parent applied the first one is a change too). Any other value is reported, also one
    // emitted before: a parent that refused it may accept it now, and one still applying it gets the same value again.
    if (Object.is(next, value) && (sent === null || Object.is(sent.value, value))) return draftReport.end('cancel');
    setSent({ value: next });
    if (!controlled) setInner(next);
    // Just before the callback, also for the empty value of a text that was not accepted.
    draftReport.end('commit');
    onValueChange?.(next);
  };

  // Focus loss and Enter. Without a draft, a text that was not accepted is read again (decision 3): the limits or the
  // locale may accept it by now; still refused, it is not reported again.
  const commit = () => {
    const typed = draft ?? kept;
    // Nothing typed and nothing kept: always so on a blocked field (decision 2). A composition with no text yet ends here.
    if (typed === null) return draftReport.end('cancel');
    setDraft(null);
    const parsed = numberLocale.parse(typed);
    const reason = reasonOf(parsed);
    if (reason) {
      if (draft === null) return draftReport.end('cancel'); // Already reported.
      setKept(typed);
      emit(undefined);
      onInvalidInput?.(typed, reason);
      return;
    }
    setKept(null);
    emit(parsed.kind === 'number' ? parsed.value : undefined);
  };

  // The focus has left the input. A composition does not survive it (as on DatePicker): the next Enter commits.
  const leave = () => {
    composing.current = false;
    commit();
  };
  useCommitWhenShown(draftReport, inputRef, resetting, { typing: draft !== null, value, sent, composing, commit, clear });

  /**
   * The value a step starts from: the valid draft while typing (an emptied one: none), else the
   * number of a committed text that was not accepted (`150` above `max`), else the current value.
   */
  const base = (): number | undefined => {
    const typed = draft === null ? null : numberLocale.parse(draft);
    if (typed?.kind === 'number') return typed.value;
    if (typed?.kind === 'empty') return undefined;
    const committed = kept === null ? null : numberLocale.parse(kept);
    return committed?.kind === 'number' ? committed.value : value;
  };

  const stepBy = (direction: 1 | -1, multiplier: number) => {
    if (blocked) return;
    const from = base();
    setDraft(null);
    setKept(null);
    emit(from === undefined ? clamp(min ?? 0, min, max) : stepFrom(from, step, direction, multiplier, min, max));
  };

  const setTo = (target: number) => {
    if (blocked) return;
    setDraft(null);
    setKept(null);
    emit(clamp(target, min, max));
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
    switch (event.key) {
      case 'Enter':
        commit();
        break;
      case 'ArrowUp':
      case 'ArrowDown':
        event.preventDefault();
        stepBy(event.key === 'ArrowUp' ? 1 : -1, 1);
        break;
      case 'PageUp':
      case 'PageDown':
        event.preventDefault();
        stepBy(event.key === 'PageUp' ? 1 : -1, 10);
        break;
      case 'Home':
        if (min === undefined) break;
        event.preventDefault();
        setTo(min);
        break;
      case 'End':
        if (max === undefined) break;
        event.preventDefault();
        setTo(max);
        break;
    }
  };

  // On the same base as a step, so the pointer and the keyboard agree (a draft of 50 under a committed 100).
  const from = base();
  const atMax = from !== undefined && max !== undefined && from >= max;
  const atMin = from !== undefined && min !== undefined && from <= min;
  const integerKeypad = Number.isInteger(step) && min !== undefined && min >= 0;
  const { host, rest: inputClasses } = splitHostClasses(className, ['margin', 'placement']);

  return (
    <div className={cn(ROOT, host)}>
      <input
        {...rest}
        {...fieldProps}
        name={undefined}
        ref={composedRef}
        type="text"
        role="spinbutton"
        inputMode={integerKeypad ? 'numeric' : 'decimal'}
        autoComplete="off"
        value={text}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={value === undefined ? undefined : formatted}
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          if (blocked) return;
          setDraft(event.currentTarget.value);
          draftReport.start();
        }}
        onBlur={(event: FocusEvent<HTMLInputElement>) => {
          onBlur?.(event);
          leave();
        }}
        onKeyDown={handleKeyDown}
        onCompositionStart={(event) => {
          composing.current = true;
          // The draft opens with the composition, before any text: an update during it is a draft's.
          if (!blocked) draftReport.composeStart(event.currentTarget.value);
          onCompositionStart?.(event);
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          // Cancelled with no change: the text follows the value again.
          if (draftReport.composeEnd(event.currentTarget.value)) setDraft(null);
          onCompositionEnd?.(event);
        }}
        className={cn(INPUT, CONTROL_INVALID, SIZE_CLASS[size], inputClasses)}
      />
      <div className={STEPPERS_EDGE}>
        {/* No focus on press, so the focus stays where it is (on the input while typing). A disabled
            button lets the press through (`pointer-events: none`) to this group, which also blocks it. */}
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
        <div className={STEPPERS} onMouseDown={(event) => event.preventDefault()}>
          {(
            [
              [-1, labels.decrement, atMin, stepperIcons.minus],
              [1, labels.increment, atMax, stepperIcons.plus],
            ] as const
          ).map(([direction, label, atLimit, icon]) => (
            <button
              key={direction}
              type="button"
              tabIndex={-1}
              aria-label={label}
              aria-controls={fieldProps.id}
              disabled={blocked || atLimit}
              onClick={() => stepBy(direction, 1)}
              className={STEPPER}
            >
              <Icon size="sm">{icon}</Icon>
            </button>
          ))}
        </div>
      </div>
      {name === undefined ? null : (
        <input type="hidden" name={name} value={canonicalString(value)} disabled={fieldProps.disabled} form={rest.form} />
      )}
    </div>
  );
});
