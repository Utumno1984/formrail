import { createContext, useInsertionEffect, useMemo, useRef, type ReactNode } from 'react';
import type { FieldErrors } from '../object-page/field-errors';
import type { DraftEvent } from './FieldContext';

/** `null` outside a `ValidationProvider`. The value is the `fieldErrors` object itself. */
export const ValidationContext = /* @__PURE__ */ createContext<FieldErrors | null>(null);

/** Hands a report to the latest `onDraft` of the provider. */
export interface DraftSink {
  (name: string, event: DraftEvent): void;
  /** Whether the provider has an `onDraft` now. */
  heard: () => boolean;
}

/**
 * `null` outside a `ValidationProvider`. A function of stable identity that calls the latest `onDraft` of the nearest
 * provider: a new `onDraft` on every render re-renders no Field (it is never part of a context value).
 */
export const DraftContext = /* @__PURE__ */ createContext<DraftSink | null>(null);

export interface ValidationProviderProps {
  /**
   * Errors keyed by dot-notation path (`FieldErrors`), e.g. `useObjectPageForm().fieldErrors`, or any
   * object of the same shape. Pass it as is: its identity is the context value, so it changes only
   * when this object does.
   */
  fieldErrors: FieldErrors;
  /**
   * Called when the control of a `Field` below with a `name` reports a draft (`FieldControlProps.reportDraft`): a text
   * being typed that the form does not hold yet, in a control that commits when the focus leaves it (`NumberInput`, `DatePicker`).
   * `name` is the Field's `name`. Pass `useFormRebase().reportDraft` here, so an update of a field the user is typing
   * in becomes a conflict instead of a silent overwrite. A new function on every render is fine: the latest one is
   * called, and no Field renders again because of it. Nothing writes the form.
   */
  onDraft?: (name: string, event: DraftEvent) => void;
  /** The form: every `Field` below shows the error found at its `name` in `fieldErrors`. */
  children?: ReactNode;
}

/**
 * Hands `fieldErrors` to every `Field` below it: a `Field` with a `name` shows
 * `fieldErrors[name]` as its error (same rendering as the `error` prop: `aria-invalid`, the error
 * message, its id in `aria-describedby`), so the key is written once, as `name`.
 *
 * - The lookup is by exact path (`address.city` never sees `address` nor `address.city.zip`); an
 *   absent key or `undefined` means no error. "Invalid" is the form's rule (any value other than
 *   `undefined`): an empty or blank message still sets `aria-invalid`, but renders no message node
 *   (so no id in `aria-describedby`) and logs a `console.error` in development: always give a text.
 * - Wrap only the Fields of this form: any `Field` with a matching `name` below the provider, even
 *   an unrelated one, reads its error.
 * - A `Field` `error` with content wins over the provider; an empty or absent `error` falls back
 *   to it. A `Field` without `name`, or outside any provider, ignores it.
 * - Nested providers: the innermost is the only source (no merge with the outer ones), for `fieldErrors` and for
 *   `onDraft`: a Field under an inner provider with no `onDraft` reports to nobody, even when an outer one has it.
 * - Every `Field` below re-renders when the `fieldErrors` object changes identity (whatever path
 *   changed), as with any React context; nothing re-renders while it keeps the same identity.
 *
 * Renders no DOM of its own and does not depend on `useObjectPageForm`.
 */
export function ValidationProvider({ fieldErrors, onDraft, children }: ValidationProviderProps) {
  // The latest `onDraft`, read when a report comes (from an event handler or a clean-up, never while rendering). Set in
  // an insertion effect, before any effect that may report: a render React discards never reaches it.
  const latest = useRef(onDraft);
  useInsertionEffect(() => {
    latest.current = onDraft;
  });
  const report = useMemo<DraftSink>(
    () => Object.assign((name: string, event: DraftEvent) => latest.current?.(name, event), { heard: () => latest.current != null }),
    [],
  );
  return (
    <DraftContext.Provider value={report}>
      <ValidationContext.Provider value={fieldErrors}>{children}</ValidationContext.Provider>
    </DraftContext.Provider>
  );
}
