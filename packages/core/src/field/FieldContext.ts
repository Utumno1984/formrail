import { createContext } from 'react';

export type FieldState = 'default' | 'disabled' | 'forced' | 'locked';

/**
 * What a form control receives from its `Field`. Spread it on a native `<input>` or on a control
 * whose role supports these attributes (`switch`, `checkbox`, `textbox`...): the enumerable keys
 * below are HTML/ARIA attributes, but `readOnly`/`aria-readonly` are not valid on e.g. a bare
 * `<button>` (pick the keys you need there). Keys that do not apply are absent (never
 * `undefined`/`"false"`), so they cannot override a control's own props.
 *
 * `state` and `interactionBlocked` are NOT attributes: they are non-enumerable, readable only
 * explicitly (`control.interactionBlocked`), and therefore lost by a spread. A custom control that
 * is not a native input must read `interactionBlocked` (true for `disabled`, `forced` and
 * `locked`) and ignore Space/Enter/click while it is true.
 */
export interface FieldControlProps {
  /** The control's id: the `<label for>` of the Field points at it. */
  id: string;
  /**
   * The label's id: names controls that `<label for>` cannot reach (e.g. a `div role="switch"`).
   * The name is the label text, the `aria-hidden` required marker excluded.
   */
  'aria-labelledby': string;
  /** Ids of the state reason, help and error, in this order (the order they are shown); only of messages that exist. */
  'aria-describedby'?: string;
  /** Present while the Field is invalid: it has an `error`, or its `ValidationProvider` reports one for its `name`. */
  'aria-invalid'?: true;
  /** Present when the Field is `required`. */
  'aria-required'?: true;
  /** `disabled` state: native, out of the tab order. */
  disabled?: true;
  /** `forced` / `locked`: focusable but not editable. */
  readOnly?: true;
  /** `forced` / `locked`, for a control with no native `readOnly` (`role="switch"`, `combobox`, ...). */
  'aria-readonly'?: true;
  /**
   * The Field's logical `name`, as a DOM attribute valid on any element (a `<button>` trigger
   * included), so `useFocusFirstInvalidField` can find the control whatever it is. Absent (never
   * `undefined`) when the Field has no `name`. A render-prop control must spread it to be found.
   */
  'data-rop-name'?: string;
  /** Not enumerable. */
  readonly state: FieldState;
  /** Not enumerable. True when the user must not be able to change the value. */
  readonly interactionBlocked: boolean;
}

/** `null` outside a Field. */
export const FieldContext = /* @__PURE__ */ createContext<FieldControlProps | null>(null);
