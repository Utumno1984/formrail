import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type HTMLAttributes, type ReactNode, type RefObject } from 'react';
import { FieldMessage } from '../field-message/FieldMessage';
import { defineHidden } from '../internal/define-hidden';
import { KEYBOARD_INSET_EVENT, keepFieldInView } from '../internal/keyboard-inset';
import { hasContent } from '../internal/react-nodes';
import { errorAt } from '../object-page/field-errors';
import { cn } from '../utils/cn';
import { FieldContext, type DraftEvent, type FieldControlProps } from './FieldContext';
import { DraftContext, ValidationContext } from './ValidationContext';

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
    /** Hint shown under the control and linked to it with `aria-describedby`. A Field's messages come in this order: state reason, help, error. */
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
     * wrapped error still grows it). The reason and the help stay right under the control, in the same
     * place with or without an error; the error line is the last one. The Field also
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
// scrollIntoView stop above the virtual keyboard. The scroller of an Object Page raises the top one of the Fields in it
// by what it keeps pinned (`object-page-styles.ts`), unless the application gave the Field its own (marked on the root).
const ROOT = 'flex min-w-0 flex-col font-rop-sans';
const OWN_SCROLL_MARGIN = /^scrollMargin(Top|Block|BlockStart)?$/;
const SCROLL_MARGIN = { scrollMarginTop: '0.5rem', scrollMarginBottom: 'calc(var(--rop-keyboard-inset, 0px) + 0.5rem)' };
// Messages under the control, in this order: state reason, help, error (#729). The first one sits
// `--space-rop-field-message-offset` under the control, the next ones `--space-rop-field-message-gap`
// under the previous one. Reason and help describe the field and keep their place whether an error
// is shown or not; the error comes last.
const MESSAGE_FIRST = 'mt-[var(--space-rop-field-message-offset)]';
const MESSAGE_NEXT = 'mt-[var(--space-rop-field-message-gap)]';
// The error slot, last, reserves room for a one-line error (#147) so it appearing or going away moves
// nothing (a wrapped error still grows the Field: accepted, never clamped): the message's own margin
// (the offset when it is the first message, the message gap after a reason or a help) and one line.
const ERROR_SLOT_FIRST = 'min-h-[calc(var(--space-rop-field-message-offset)+var(--text-rop-caption--line-height))]';
const ERROR_SLOT_NEXT = 'min-h-[calc(var(--space-rop-field-message-gap)+var(--text-rop-caption--line-height))]';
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
 * scroll container with it) and, if the Field is not inside the visual viewport, or the keyboard has just
 * lowered the body of the panel that scrolls it and left it out, it is scrolled into view (`keepFieldInView`). Re-run
 * on every visual-viewport resize (the keyboard animates in after the focus, and can grow again).
 */
function useKeyboardSafe(active: boolean, ref: RefObject<HTMLElement | null>, onFocusLost: () => void) {
  useEffect(() => {
    const vv = typeof window === 'undefined' ? null : window.visualViewport;
    if (!active || !vv) return undefined;
    const root = document.documentElement;
    let published = '';
    let height = 0;
    let width = 0;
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
      // No keyboard comes for this control (it opens a sheet), and the one that is still up is going: a scroll, here or in
      // the Object Page, would take the field from under the finger, and its click with it.
      // Nor does the page make room for that keyboard: what is kept above it would go up and come down again.
      // A screen that turns moves the field out of view instead, as it does any field.
      const still = (!width || vv.width === width) && document.activeElement!.getAttribute('inputmode') === 'none';
      const covered = `${still ? 0 : Math.max(0, window.innerHeight - vv.height - vv.offsetTop)}px`;
      if (covered !== published) {
        published = covered;
        root.style.setProperty(KEYBOARD_INSET, covered);
        // The Object Page re-measures the room under its scroller now, before the scroll below reads the margins.
        if (!still) el.dispatchEvent(new Event(KEYBOARD_INSET_EVENT, { bubbles: true }));
      }
      // Another width: the first measure, or the screen turned. Taller is then not a keyboard that closes.
      const taller = vv.height - height;
      const change = vv.width === width ? taller : Math.min(0, taller);
      ({ height, width } = vv);
      if (!still) keepFieldInView(el, vv, change);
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
 * the order they are shown: state reason, then help, then error.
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
    onFocusCapture,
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
  const describedBy = [hasReason && reasonId, hasHelp && helpId, hasError && errorId].filter(Boolean).join(' ');
  const readOnly = state === 'forced' || state === 'locked';
  // Stable identity (a provider's function): a new `onDraft` on every render changes nothing here.
  const draftSink = useContext(DraftContext);

  const control = useMemo(() => {
    const c = defineHidden({ id, 'aria-labelledby': labelId } as FieldControlProps, {
      state,
      interactionBlocked: state !== 'default',
      // Forwarded with the Field's `name` (the one of the render the control last saw); nothing without one.
      reportDraft: (event: DraftEvent) => {
        if (name && draftSink) draftSink(name, event);
      },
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
  }, [id, labelId, name, state, describedBy, invalid, required, readOnly, draftSink]);

  return (
    <FieldContext.Provider value={control}>
      <div
        {...rest}
        ref={rootRef}
        data-state={state}
        data-rop-own-scroll-margin={style && Object.keys(style).some((key) => OWN_SCROLL_MARGIN.test(key)) ? '' : undefined}
        className={cn(
          ROOT,
          reserveMessageSpace && FIELD_GAP,
          className,
        )}
        style={{ ...SCROLL_MARGIN, ...style }}
        // In the capture phase: the focus that comes back from the sheet of the control is kept from the application
        // (`keepFromField`), and the Field still has to know.
        onFocusCapture={(event) => {
          setFocused(true);
          onFocusCapture?.(event);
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
        {hasReason ? (
          <FieldMessage id={reasonId} tone="help" data-field-reason={state} className={MESSAGE_FIRST}>
            {stateReason}
          </FieldMessage>
        ) : null}
        <FieldMessage id={helpId} tone="help" className={hasReason ? MESSAGE_NEXT : MESSAGE_FIRST}>
          {help}
        </FieldMessage>
        {/* Last: reason and help keep their place; the slot exists even when empty. */}
        <div data-field-error-slot="" className={reserveMessageSpace ? (hasReason || hasHelp ? ERROR_SLOT_NEXT : ERROR_SLOT_FIRST) : undefined}>
          <FieldMessage id={errorId} tone="error" className={hasReason || hasHelp ? MESSAGE_NEXT : MESSAGE_FIRST}>
            {shownError}
          </FieldMessage>
        </div>
      </div>
    </FieldContext.Provider>
  );
}
