import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from 'react';
import { FieldMessage } from '../field-message/FieldMessage';
import { defineHidden } from '../internal/define-hidden';
import { KEYBOARD_INSET_EVENT } from '../internal/keyboard-inset';
import { hasContent } from '../internal/react-nodes';
import { errorAt } from '../object-page/field-errors';
import { cn } from '../utils/cn';
import { FieldContext, type FieldControlProps } from './FieldContext';
import { ValidationContext } from './ValidationContext';

/**
 * `forced`: the value is decided by a business rule. `locked`: not editable because of
 * permissions or the record's status. Same interaction (focusable, read-only), so the reason is
 * required in both; `disabled` may have one. In `default` there is none.
 */
export type FieldStateProps =
  | {
      /**
       * `default` (editable), `disabled`, `forced` (value decided by a business rule) or `locked` (not editable: permissions, record status). `forced` and `locked` are focusable but read-only.
       * @default 'default'
       */
      state?: 'default';
      /** Why the field is not editable, read by assistive technology through `aria-describedby`. Required with `forced` and `locked`, optional with `disabled`, not allowed with `default`. */
      stateReason?: never;
    }
  | {
      /** `default` (editable), `disabled`, `forced` (value decided by a business rule) or `locked` (not editable: permissions, record status). `forced` and `locked` are focusable but read-only. */
      state: 'disabled';
      /** Why the field is not editable, read by assistive technology through `aria-describedby`. Required with `forced` and `locked`, optional with `disabled`, not allowed with `default`. */
      stateReason?: ReactNode;
    }
  | {
      /** `default` (editable), `disabled`, `forced` (value decided by a business rule) or `locked` (not editable: permissions, record status). `forced` and `locked` are focusable but read-only. */
      state: 'forced' | 'locked';
      /** Why the field is not editable, read by assistive technology through `aria-describedby`. Required with `forced` and `locked`, optional with `disabled`, not allowed with `default`. */
      stateReason: ReactNode;
    };

export type FieldProps = Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'id'> &
  FieldStateProps & {
    /** Accessible name of the control. A required marker is added visually, never to the name. */
    label: ReactNode;
    /** Hint shown under the control and linked to it with `aria-describedby`, after the error and the state reason. */
    help?: ReactNode;
    /**
     * Logical name of the field (the key used in the form's errors). Exposed on the control as
     * `data-rop-name` (all controls, `Select` included) and, on `Input` and `Combobox`, also as the
     * native `name` unless they get their own. Never set on the Field's `<div>`. Inside a
     * `ValidationProvider` it is also the path whose error the Field shows (exact match).
     */
    name?: string;
    /**
     * Non-empty: the control gets `aria-invalid`. Empty is the same as absent. With content it wins
     * over the error of a `ValidationProvider`; empty or absent, the provider's (if any) is used.
     * A provider value other than `undefined` always sets `aria-invalid` (same rule as the form),
     * even if blank; the message is rendered only when it has content (blank: `console.error` in dev).
     */
    error?: ReactNode;
    /**
     * Marks the field as required: a visual marker next to the label (not part of the accessible name) and `aria-required` on the control.
     * @default false
     */
    required?: boolean;
    /**
     * The Field always reserves one caption line for its error, even with no error and whatever
     * reason or help it shows, so a one-line error appearing later moves nothing below it (a
     * wrapped error still grows it). The error is shown right under the control, before the reason
     * and the help; with no error the reserved line stays under the last message. The Field also
     * carries the distance to what follows it (`--space-rop-field-gap`: stack Fields with no gap of
     * your own), except as the last child of its container. Set `false` for a Field that never shows an error (e.g. a search box) or sits
     * inline: it then takes neither the error line nor the distance to the next Field.
     * @default true
     */
    reserveMessageSpace?: boolean;
    /**
     * Hides the label visually (it stays in the DOM as the accessible name, `sr-only`). For controls
     * that already show what they are, e.g. a search box with a placeholder.
     */
    hideLabel?: boolean;
    /** Id of the control (the label's `htmlFor`). Default: generated. */
    id?: string;
    /** A node, or a render-prop to wire any control by hand: `(control) => <X {...control} />`. */
    children: ReactNode | ((control: FieldControlProps) => ReactNode);
  };

// Full literals (Tailwind scan). The scroll margin (inline: it reads a runtime variable) lets
// scrollIntoView stop above the virtual keyboard.
const ROOT = 'flex min-w-0 flex-col font-rop-sans';
const SCROLL_MARGIN = { scrollMarginTop: '0.5rem', scrollMarginBottom: 'calc(var(--rop-keyboard-inset, 0px) + 0.5rem)' };
// Messages under the control, in this order: error, state reason, help (#729). The first one sits
// `--space-rop-field-message-offset` under the control, the next ones `--space-rop-field-message-gap`
// under the previous one. The error is first so it reads as the control's own feedback; reason and
// help are static descriptions of the field and come after it.
const MESSAGE_FIRST = 'mt-[var(--space-rop-field-message-offset)]';
const MESSAGE_NEXT = 'mt-[var(--space-rop-field-message-gap)]';
// Reserved room for a one-line error (#147), so it appearing or going away moves nothing below the
// Field (a wrapped error still grows it: accepted, never clamped). With no other message, the error
// slot holds the offset and one caption line. With a reason or a help and no error, the same room
// (one message gap and one caption line) stays under the last of them: an error then pushes them
// down by exactly that much, and the Field keeps its height.
const ERROR_SLOT = 'min-h-[calc(var(--space-rop-field-message-offset)+var(--text-rop-caption--line-height))]';
const RESERVED_UNDER_MESSAGES = 'pb-[calc(var(--space-rop-field-message-gap)+var(--text-rop-caption--line-height))]';
// With the reserved room, the Field also carries the distance to what follows it
// (`--space-rop-field-gap`, from its last message or reserved line), as a margin on the root, outside
// its box: a consumer `mb-*` wins through `cn`, except as the last child of its container, where
// `last:mb-0` is more specific (use `last:mb-*` there). The last child of its container takes no distance
// (`:last-child`, nothing follows it there: the container's own padding closes it), so a card, a
// section or a dialog body ending on a Field needs no `mb-0`. The reserved error line stays.
const FIELD_GAP = 'mb-[var(--space-rop-field-gap)] last:mb-0';
const LABEL_HIDDEN = 'sr-only';
const LABEL = 'mb-2 text-rop-label text-rop-text [overflow-wrap:anywhere]';
const KEYBOARD_INSET = '--rop-keyboard-inset';

/**
 * While focus is inside the Field, keeps it clear of the on-screen keyboard (spec §1.10). The
 * keyboard shrinks the visual viewport, not the layout one, so media queries and `vh` do not see
 * it: the covered height is published as `--rop-keyboard-inset` on `<html>` (consumers can pad their
 * scroll container with it) and, if the Field is not inside the visual viewport, it is scrolled
 * into view. Re-run on every visual-viewport resize (the keyboard animates in after the focus).
 */
function useKeyboardSafe(active: boolean, ref: RefObject<HTMLElement | null>, onFocusLost: () => void) {
  useEffect(() => {
    const vv = typeof window === 'undefined' ? null : window.visualViewport;
    if (!active || !vv) return undefined;
    const root = document.documentElement;
    let published = '';
    const ensureVisible = () => {
      const el = ref.current;
      if (!el) return;
      // The focused control may have been unmounted or disabled with no focusout event (Safari): stop here.
      if (!el.contains(document.activeElement)) {
        onFocusLost();
        return;
      }
      // Pinch-zoom also resizes the visual viewport: the arithmetic below is for scale 1 only.
      if (vv.scale !== 1) return;
      const covered = `${Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`;
      if (covered !== published) {
        published = covered;
        root.style.setProperty(KEYBOARD_INSET, covered);
        // The Object Page re-measures the room under its scroller now, before the scroll below reads the margins.
        el.dispatchEvent(new Event(KEYBOARD_INSET_EVENT, { bubbles: true }));
      }
      const rect = el.getBoundingClientRect();
      if (rect.top < vv.offsetTop || rect.bottom > vv.offsetTop + vv.height) {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };
    ensureVisible();
    vv.addEventListener('resize', ensureVisible);
    return () => {
      vv.removeEventListener('resize', ensureVisible);
      root.style.removeProperty(KEYBOARD_INSET);
    };
  }, [active, ref, onFocusLost]);
}

/**
 * Container of a form control: label, help, error and state reason, and the ARIA wiring.
 * `Input` inside a Field connects itself; any other control takes the props from the render-prop
 * or from `useFieldControl()`. `aria-describedby` lists exactly the messages that are rendered, in
 * the order they are shown: error, then state reason, then help.
 *
 * Layout: stack Fields with no gap of your own. Each Field carries the distance to what follows it
 * (`--space-rop-field-gap`), except the last child of its container. A Field wrapped alone in your own
 * element (a grid cell, a `div` per field) is that element's last child: give the wrapper
 * `mb-[var(--space-rop-field-gap)] last:mb-0`, or give the container of the wrappers a `row-gap` of
 * `var(--space-rop-field-gap)`. A `mb-*` in `className` replaces the field gap, except on the last
 * child of its container: use `last:mb-*` there.
 */
export function Field(props: FieldProps) {
  const {
    label,
    help,
    name,
    error,
    required,
    reserveMessageSpace = true,
    hideLabel,
    id: idProp,
    state = 'default',
    stateReason,
    children,
    className,
    style,
    onFocus,
    onBlur,
    ...rest
  } = props;
  const generatedId = useId();
  const id = idProp ?? generatedId;
  const rootRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const onFocusLost = useCallback(() => setFocused(false), []);
  useKeyboardSafe(focused, rootRef, onFocusLost);

  const hasReason = state !== 'default' && hasContent(stateReason);
  // An explicit error with content wins; otherwise the nearest ValidationProvider's, by exact path.
  // From the provider, "invalid" follows the form's rule (`invalidPaths`: anything but `undefined`),
  // so a path that blocks the save is never shown as valid; the message node (and its id in
  // aria-describedby) exists only when it has content.
  const fieldErrors = useContext(ValidationContext);
  const explicitError = hasContent(error);
  const providerError = !explicitError && name && fieldErrors ? errorAt(fieldErrors, name) : undefined;
  const shownError = explicitError ? error : providerError;
  const hasError = hasContent(shownError);
  const invalid = explicitError || providerError !== undefined;
  const emptyProviderError = providerError !== undefined && !hasError;
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && emptyProviderError) {
      console.error(
        `[formrail] Field "${name}": the ValidationProvider error for this path is empty or blank. The control is marked aria-invalid (the form treats the path as invalid), but no message is shown: give it a text.`,
      );
    }
  }, [emptyProviderError, name]);
  const hasHelp = hasContent(help);
  const labelId = `${id}-label`;
  const reasonId = `${id}-reason`;
  const errorId = `${id}-error`;
  const helpId = `${id}-help`;
  const describedBy = [hasError && errorId, hasReason && reasonId, hasHelp && helpId].filter(Boolean).join(' ');
  const readOnly = state === 'forced' || state === 'locked';

  const control = useMemo(() => {
    const c = defineHidden({ id, 'aria-labelledby': labelId } as FieldControlProps, {
      state,
      interactionBlocked: state !== 'default',
    });
    // Assigned only when set: an absent key cannot override the control's own prop on spread.
    if (describedBy) c['aria-describedby'] = describedBy;
    if (name) c['data-rop-name'] = name;
    if (invalid) c['aria-invalid'] = true;
    if (required) c['aria-required'] = true;
    if (state === 'disabled') c.disabled = true;
    if (readOnly) {
      c.readOnly = true;
      c['aria-readonly'] = true;
    }
    return c;
  }, [id, labelId, name, state, describedBy, invalid, required, readOnly]);

  return (
    <FieldContext.Provider value={control}>
      <div
        {...rest}
        ref={rootRef}
        data-state={state}
        className={cn(
          ROOT,
          reserveMessageSpace && FIELD_GAP,
          reserveMessageSpace && !hasError && (hasReason || hasHelp) && RESERVED_UNDER_MESSAGES,
          className,
        )}
        style={{ ...SCROLL_MARGIN, ...style }}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
          onBlur?.(event);
        }}
      >
        <label id={labelId} htmlFor={id} className={hideLabel ? LABEL_HIDDEN : LABEL}>
          {label}
          {required ? (
            <span aria-hidden="true" className="ms-0.5 text-rop-error">
              *
            </span>
          ) : null}
        </label>
        {typeof children === 'function' ? children(control) : children}
        {/* Error first, right under its control (#729); the slot exists even when empty. */}
        <div data-field-error-slot="" className={reserveMessageSpace && !hasReason && !hasHelp ? ERROR_SLOT : undefined}>
          <FieldMessage id={errorId} tone="error" className={MESSAGE_FIRST}>
            {shownError}
          </FieldMessage>
        </div>
        {hasReason ? (
          <FieldMessage id={reasonId} tone="help" data-field-reason={state} className={hasError ? MESSAGE_NEXT : MESSAGE_FIRST}>
            {stateReason}
          </FieldMessage>
        ) : null}
        <FieldMessage id={helpId} tone="help" className={hasError || hasReason ? MESSAGE_NEXT : MESSAGE_FIRST}>
          {help}
        </FieldMessage>
      </div>
    </FieldContext.Provider>
  );
}
