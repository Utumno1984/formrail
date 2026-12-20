import {
  forwardRef,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  type ChangeEvent,
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { FieldContext } from '../field/FieldContext';
import { useFieldControlProps } from '../field/useFieldControlProps';
import { CAP_ICON_SLOT, CapIconSlot } from '../internal/CapIconSlot';
import { CONTROL_INVALID } from '../internal/field-control-styles';
import { splitHostClasses } from '../internal/margin-classes';
import { useFormResetSync } from '../internal/form-reset-sync';
import { hasContent } from '../internal/react-nodes';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { FOCUS_RING_LABEL, FOCUS_RING_LABELLED_BOX, FOCUS_RING_OUTSET } from '../internal/focus-ring';

/** The state of a controlled Checkbox. */
export type CheckedState = boolean | 'indeterminate';

export interface CheckboxProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'checked' | 'defaultChecked' | 'onChange' | 'children' | 'readOnly' | 'size'
  > {
  /**
   * Controlled state. `'indeterminate'` shows a dash and sets the DOM `indeterminate` property
   * (exposed as "mixed"); a click moves it to `true`. Omit the prop to leave the Checkbox uncontrolled.
   */
  checked?: CheckedState;
  /** Initial state when uncontrolled. */
  defaultChecked?: boolean;
  /**
   * Called with the new state **only** when the user toggles the box (click on the box or on a
   * label, Space). Never called when `checked` changes from outside, nor on a form reset.
   */
  onCheckedChange?: (checked: boolean) => void;
  /** Inline label, to the right of the box. */
  children?: ReactNode;
  /**
   * Classes for the box (the native input), merged with its own: a conflicting class wins. Margin utilities go on the
   * root instead, the `<label>` around box, mark and inline label, so the margin is around the whole control. A margin
   * set in another way (`style`, a class of your own) has no effect. A variant that reads the state of the input
   * (`checked:`, `focus:`) reads the root instead, so it never matches and its negation always does. The size of the box
   * is fixed, 16x16: classes for its size, padding or alignment are not supported.
   */
  className?: string;
}

// Full literals (Tailwind scan). The box is drawn on a native input (`appearance-none`); the check
// and the dash are sibling SVGs shown through `peer-*` variants, so they follow the real DOM state
// whether the Checkbox is controlled or not. No preflight: boxes are content-box, hence 14px + 2px
// border = 16px. The cell around the box is 24px tall (the minimum target size): one 20px text line
// plus the same 2px padding as the label, so the box is centred on the cap height of the label's
// first line (`CapIconSlot`), whatever the font. The consumer's margin classes go on the row (`splitHostClasses`); any
// other margin is cancelled on the box, which would leave its cell and the mark (#1099).
const ROW =
  'group/row inline-flex max-w-full min-w-0 cursor-pointer items-start gap-1 font-rop-sans text-rop-body text-rop-text ' +
  'has-[:disabled]:cursor-not-allowed has-[:disabled]:text-rop-disabled-content forced-colors:has-[:disabled]:text-[GrayText] ' +
  'has-[[aria-readonly=true]]:cursor-not-allowed';
// With an inline label the row draws the focus line, 2px inside its edge (FOCUS_RING_LABEL). The cell already keeps it 2px
// from the box; on the other side TEXT has 4px of padding, focused or not. The padding is on the text and not on the row,
// so the row's `max-w-full` includes it: the line of a label as wide as its column ends at the column's edge.
const ROW_LABELLED = 'rounded-rop-md';
// The cell is one 20px text line plus the label's 2px padding (24px): the box is centred on the cap
// height of the label's first line (`CapIconSlot`), whatever the font.
const CELL = 'w-6 py-0.5 text-center';
//
// States (#223), with mutually exclusive selectors instead of relying on the order of the rules:
// - default: the "on" fill is primary;
// - invalid (`aria-invalid`, not read-only): the border AND the fill are error, so a ticked invalid
//   box is as visibly red as a Radio or a Switch;
// - forced / locked (`aria-readonly`): dashed border, read-only surface, a neutral tick / dash and no
//   fill at all (never primary); with an error the border is red, the tick stays neutral;
// - disabled (#876): grey border and mark, a grey fill whether ticked or not, grey label (on the row); never an opacity.
// The colours live under `not-forced-colors:` so the forced-colors rules (system colours) are left
// alone; the dashed border stays in forced colours too. Disabled there: the system "disabled" colour, no fill.
// `focusClasses`: the focus constant, by the presence of an inline label.
const box = (focusClasses: string) =>
  'peer m-0! block h-3.5 w-3.5 cursor-pointer appearance-none rounded-rop-sm border border-rop-text-muted bg-rop-surface ' +
  'not-forced-colors:not-disabled:not-aria-readonly:not-aria-invalid:checked:bg-rop-primary not-forced-colors:not-disabled:not-aria-readonly:not-aria-invalid:indeterminate:bg-rop-primary ' +
  'not-forced-colors:not-disabled:not-aria-readonly:aria-invalid:checked:bg-rop-error not-forced-colors:not-disabled:not-aria-readonly:aria-invalid:indeterminate:bg-rop-error ' +
  'not-forced-colors:disabled:border-rop-disabled-content not-forced-colors:disabled:bg-rop-disabled-surface ' +
  'aria-readonly:border-dashed not-forced-colors:aria-readonly:bg-rop-readonly-surface ' +
  'disabled:cursor-not-allowed aria-readonly:cursor-not-allowed ' +
  'not-checked:not-indeterminate:not-disabled:not-aria-readonly:group-rop-hover/row:bg-rop-surface-subtle ' +
  'not-checked:not-indeterminate:not-disabled:not-aria-readonly:group-active/row:bg-rop-surface-pressed ' +
  'not-forced-colors:not-disabled:not-aria-readonly:not-aria-invalid:checked:group-rop-hover/row:bg-rop-primary-hover not-forced-colors:not-disabled:not-aria-readonly:not-aria-invalid:indeterminate:group-rop-hover/row:bg-rop-primary-hover ' +
  'not-forced-colors:not-disabled:not-aria-readonly:not-aria-invalid:checked:group-active/row:bg-rop-primary-active not-forced-colors:not-disabled:not-aria-readonly:not-aria-invalid:indeterminate:group-active/row:bg-rop-primary-active ' +
  'not-forced-colors:not-disabled:not-aria-readonly:aria-invalid:checked:group-rop-hover/row:bg-rop-error-hover not-forced-colors:not-disabled:not-aria-readonly:aria-invalid:indeterminate:group-rop-hover/row:bg-rop-error-hover ' +
  'not-forced-colors:not-disabled:not-aria-readonly:aria-invalid:checked:group-active/row:bg-rop-error-active not-forced-colors:not-disabled:not-aria-readonly:aria-invalid:indeterminate:group-active/row:bg-rop-error-active ' +
  focusClasses + ' ' +
  'motion-safe:[transition-property:background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] ' +
  'forced-colors:border-[ButtonText] forced-colors:not-disabled:checked:bg-[Highlight] forced-colors:not-disabled:indeterminate:bg-[Highlight] ' +
  'forced-colors:disabled:border-[GrayText]';
// The check is shown on a ticked box, the dash on an indeterminate one.
const CHECK_SHOWN = 'peer-[:checked:not(:indeterminate)]:block';
const MARK =
  'pointer-events-none absolute inset-0 m-auto hidden h-3 w-3 text-rop-primary-contrast ' +
  'not-forced-colors:peer-aria-readonly:text-rop-readonly-indicator not-forced-colors:peer-disabled:text-rop-disabled-content ' +
  'forced-colors:text-[HighlightText] forced-colors:peer-disabled:text-[GrayText]';
const TEXT = 'min-w-0 py-0.5 pe-1 [overflow-wrap:anywhere]';

/** @internal The class names of an unlabelled Checkbox, computed as its render computes them. */
export interface BareCheckboxClasses {
  row: string;
  cell: string;
  box: string;
  check: string;
}
let bare: BareCheckboxClasses | undefined;
/**
 * @internal The classes of a Checkbox without an inline label, a Field or classes of the consumer, computed once: the row
 * checkbox of the List Report table draws the same markup without the hooks of this component (#1112). Not exported from
 * the package.
 */
export const bareCheckboxClasses = (): BareCheckboxClasses =>
  (bare ??= {
    row: cn(ROW),
    cell: cn(CAP_ICON_SLOT, CELL),
    box: cn(box(FOCUS_RING_OUTSET), CONTROL_INVALID),
    check: cn(MARK, CHECK_SHOWN),
  });

/**
 * Checkbox: a styled native `<input type="checkbox">` with an optional inline label. Inside a
 * `Field` it takes `id`, `name`, `aria-describedby` (merged with its own), `aria-invalid`,
 * `aria-required`, `aria-readonly`, `disabled` and `data-rop-name` from it; the accessible name is
 * the Field's label followed by the inline label.
 *
 * Native `readOnly` does not stop a checkbox, so `forced`/`locked` (`interactionBlocked`) cancel the
 * `click` event instead: that covers the box, the Field's label, the inline label and Space. The
 * control stays focusable and keeps its value. `onCheckedChange` is called only from the user's
 * toggle, never when `checked` changes from outside or on a form reset.
 */
export const Checkbox = /* @__PURE__ */ forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(props, ref) {
  const { checked, defaultChecked, onCheckedChange, children, className, onClick, ...rest } = props;
  const control = useContext(FieldContext);
  const fieldProps = useFieldControlProps(rest);
  const blocked = control?.interactionBlocked ?? false;
  const controlled = checked !== undefined;
  const inlineId = useId();
  const generatedId = useId();
  const id = fieldProps.id ?? generatedId;
  const input = useRef<HTMLInputElement>(null);
  const mergedRef = useMemo(() => composeRefs(ref, input), [ref]);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const warned = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && controlled && defaultChecked !== undefined && !warned.current) {
      warned.current = true;
      console.error(
        '[formrail] <Checkbox> received both `checked` and `defaultChecked`: `checked` wins and `defaultChecked` is ignored.',
      );
    }
  }, [controlled, defaultChecked]);

  // The browser clears `indeterminate` on a click and React never writes it: apply it after every
  // render (a click also forces one, see `handleChange`), so a consumer that keeps 'indeterminate' wins.
  const hadMixed = useRef(false);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    if (controlled) {
      el.indeterminate = checked === 'indeterminate';
      hadMixed.current = el.indeterminate;
    } else if (hadMixed.current) {
      // Controlled 'indeterminate' -> uncontrolled: React never clears the property.
      el.indeterminate = false;
      hadMixed.current = false;
    }
  });

  // A cancelled click or a form reset changes `checked` behind React's back: see `useFormResetSync`.
  const realign = useFormResetSync(input, { controlled, rerender });

  const { host: margin, rest: boxClasses } = splitHostClasses(className, ['margin']);
  const hasInline = hasContent(children);
  const labelledBy = [fieldProps['aria-labelledby'], hasInline ? inlineId : undefined].filter(Boolean).join(' ');

  const handleClick = (event: MouseEvent<HTMLInputElement>) => {
    onClick?.(event);
    if (blocked) event.preventDefault();
    if (event.nativeEvent.defaultPrevented) rerender();
    // An ancestor's onClick (or a native listener) can still cancel the click after this handler
    // ran, so always realign after an uncontrolled click: re-assigning the same value is harmless.
    if (!controlled) realign();
  };
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (!blocked && !event.nativeEvent.defaultPrevented) onCheckedChange?.(event.currentTarget.checked);
    rerender();
  };

  const stateProps = controlled ? { checked: checked === true } : { defaultChecked };

  return (
    <label className={cn(ROW, hasInline && ROW_LABELLED, hasInline && FOCUS_RING_LABEL, margin)} htmlFor={id}>
      <CapIconSlot className={CELL}>
        <input
          {...rest}
          {...stateProps}
          type="checkbox"
          ref={mergedRef}
          id={id}
          name={fieldProps.name}
          disabled={fieldProps.disabled}
          aria-describedby={fieldProps['aria-describedby']}
          aria-labelledby={labelledBy || undefined}
          aria-invalid={fieldProps['aria-invalid']}
          aria-required={fieldProps['aria-required']}
          aria-readonly={fieldProps['aria-readonly']}
          data-rop-name={fieldProps['data-rop-name']}
          onClick={handleClick}
          onChange={handleChange}
          className={cn(box(hasInline ? FOCUS_RING_LABELLED_BOX : FOCUS_RING_OUTSET), CONTROL_INVALID, boxClasses)}
        />
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
          className={cn(MARK, CHECK_SHOWN)}
        >
          <path d="m5 12.5 5 5L19 7" />
        </svg>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={3.5}
          strokeLinecap="round"
          aria-hidden="true"
          focusable="false"
          className={cn(MARK, 'peer-indeterminate:block')}
        >
          <path d="M6 12h12" />
        </svg>
      </CapIconSlot>
      {hasInline ? (
        <span id={inlineId} className={TEXT}>
          {children}
        </span>
      ) : null}
    </label>
  );
});
