import { createContext } from 'react';

export type FieldState = 'default' | 'disabled' | 'forced' | 'locked';

/**
 * How a draft of a control that commits when the focus leaves it (a text being typed that the form does not hold yet) opens and ends,
 * as reported through `FieldControlProps.reportDraft`:
 *
 * - `'start'`: the user changes the text (typing, paste, cut, the start of an IME composition). A `'start'` while a
 *   draft is open does nothing, so a control may report it on every input event. Never for a value or a `locale` from
 *   outside, a mount, a hydration or a reset.
 * - `'commit'`: the draft ends and the control calls its change callback, with an accepted value or with the empty value
 *   of a text it did not accept; reported just before that call. A step, an arrow key or a calendar pick that ends a
 *   draft is a commit too.
 * - `'cancel'`: the draft ends and the change callback is not called: the text gives the value the control already
 *   holds, the field becomes blocked, a native form reset, an IME composition cancelled with no change, or the control
 *   unmounts (or is hidden by `<Activity>`) with a draft open.
 * - `'resume'`: the control is shown again by `<Activity>` with the text it kept while hidden, after the `'cancel'` of
 *   its hiding: the draft opens again with that text, typed before the user could see what changed meanwhile. A
 *   receiver that ended something on that `'cancel'` takes it up again; a `'start'` is a new draft, typed from what the
 *   field shows. When the control is shown without the focus (the browser may take it with no event), nothing would end
 *   the draft any more: `NumberInput` and `DatePicker` end it at once, with a `'commit'` or a `'cancel'` as on focus
 *   loss, and a control of your own should too. (With no `onDraft` to tell the user, they drop a text whose value has
 *   changed meanwhile.)
 *
 * A `'commit'` or `'cancel'` with no draft open does nothing.
 */
export type DraftEvent = 'start' | 'resume' | 'commit' | 'cancel';

/**
 * What a form control receives from its `Field`. Spread it on a native `<input>` or on a control
 * whose role supports these attributes (`switch`, `checkbox`, `textbox`...): the enumerable keys
 * below are HTML/ARIA attributes, but `readOnly`/`aria-readonly` are not valid on e.g. a bare
 * `<button>` (pick the keys you need there). Keys that do not apply are absent (never
 * `undefined`/`"false"`), so they cannot override a control's own props.
 *
 * `state`, `interactionBlocked` and `reportDraft` are NOT attributes: they are non-enumerable,
 * readable only explicitly (`control.interactionBlocked`), and therefore lost by a spread. A custom
 * control that is not a native input must read `interactionBlocked` (true for `disabled`, `forced`
 * and `locked`) and ignore Space/Enter/click while it is true.
 *
 * The object keeps its identity while the Field's props that shape it do not change.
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
  /**
   * Not enumerable: a spread (`<Custom {...control} />`) drops it, so pass it by name
   * (`<Custom {...control} reportDraft={control.reportDraft} />`). Always a function.
   *
   * For a control that commits when the focus leaves it: it reports when a draft opens and how it ends (`DraftEvent`). The Field
   * forwards the report, with its `name`, to `onDraft` of the nearest `ValidationProvider`; with no `name`, or no
   * `onDraft`, it does nothing. Call it from event handlers and effect clean-ups, never while rendering. Core's
   * `NumberInput` and `DatePicker` report their own drafts. A report never writes the form.
   */
  readonly reportDraft: (event: DraftEvent) => void;
}

/** `null` outside a Field. */
export const FieldContext = /* @__PURE__ */ createContext<FieldControlProps | null>(null);
