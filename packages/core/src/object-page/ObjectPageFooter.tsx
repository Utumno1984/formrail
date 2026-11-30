import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../button/Button';
import { Icon } from '../icon/Icon';
import { CapIconSlot } from '../internal/CapIconSlot';
import { internalIcons } from '../internal/icons';
import { hasContent, textOf } from '../internal/react-nodes';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { useObjectPageContext } from './ObjectPageContext';
import {
  footerActionsClass,
  footerClass,
  footerCapVar,
  footerDetailsButtonClass,
  footerDetailsButtonOpenClass,
  footerErrorClampClass,
  footerErrorScrollClass,
  footerErrorTextClass,
  footerExpandedClass,
  footerHiddenClass,
  footerMessageClass,
  footerMessageExpandedClass,
  footerStatusClass,
  footerStatusErrorClass,
  footerStatusErrorExpandedClass,
  footerToneIconClass,
  footerTruncatedClass,
} from './object-page-styles';

export type ObjectPageFooterTone = 'error' | 'success' | 'info';

export type ObjectPageFooterProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  /**
   * Shown or hidden. Hidden, the footer still takes its room (the content above never jumps), is
   * not visible, cannot be reached with Tab or clicked (`inert`) and is out of the accessibility tree.
   */
  visible: boolean;
  /** The actions (Save, Cancel...), aligned to the end of the row. The footer creates no buttons of its own. */
  children?: ReactNode;
  /**
   * A status message for the whole form, at the start of the row. `info` and `success`: ONE line, a long
   * text is truncated, with the full text on hover and keyboard focus. `error`: never truncated, it wraps
   * onto two lines and, when it needs more, an inline "Show details" button (see `showDetailsLabel`) shows
   * the whole text (a `warning` tone, if one is added, follows the error rule). The full text is always in
   * the live region, the button is not. Announced politely by the footer's
   * `role="status"` region (always mounted, so a message given later is read).
   *
   * Belongs here: the save error (network/server: the text of `saveError`) and the validation
   * **summary with the count** (`getErrorSummary(form.fieldErrors, { formErrors: form.formErrors })`,
   * "3 invalid fields"), both with `messageTone="error"`; when both exist, pass the save error.
   * Does not belong here: the messages of the single fields ("Supplier is required"), which stay on
   * their `Field`. See the announcement rule on `ObjectPageFooter`.
   */
  message?: ReactNode;
  /** Icon and colour of the message. */
  messageTone?: ObjectPageFooterTone;
  /**
   * Visually hidden tone name read before the message: "Error" / "Success" / "Information" according to the tone.
   * @default 'Error' / 'Success' / 'Information'
   */
  toneLabel?: string;
  /** Accessible name of the footer's `region`. */
  label?: string;
  /**
   * Text of the button that shows the whole error message when it needs more than two lines.
   * @default 'Show details'
   */
  showDetailsLabel?: string;
  /**
   * Text of that button while the whole message is shown.
   * @default 'Hide details'
   */
  hideDetailsLabel?: string;
};

const TONE_LABEL: Record<ObjectPageFooterTone, string> = {
  error: 'Error',
  success: 'Success',
  info: 'Information',
};

// `useLayoutEffect` warns on the server; the footer renders nothing there (its slot does not exist yet).
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The save-bar of an `ObjectPage`. Render it anywhere inside the page: it goes to the slot below
 * the scroller, so it never covers the content. A presentational component: the consumer decides
 * when it is `visible` and what the actions do. It always occupies the same space, so showing or
 * hiding it moves nothing; hidden, it is `inert` and invisible. If the focus is inside it when it
 * hides, the focus moves to the header's title (the page root without a header), never to `<body>`.
 * Only the first mounted footer of a page is rendered.
 *
 * While a save is in flight, mark the action `aria-disabled` rather than `disabled`: the browser drops
 * the focus from a natively disabled button on its own, before the footer can do anything about it.
 * `aria-disabled` does not stop the click: ignore it in the handler while saving.
 *
 * Server rendering: the footer goes to a slot that exists only once the page has mounted, so the server
 * HTML has no footer and no reserved room; it appears (and the scroller shortens by its height) at hydration.
 *
 * **Error announcements: which level uses which channel** (the same rule is on `useObjectPageForm`):
 *
 * | Level | Where | Announcement |
 * |---|---|---|
 * | Field | the `Field` error (`FieldMessage`), `aria-invalid` + `aria-describedby` on the control | not live: after a failed save `useFocusFirstInvalidField` moves the focus to the first invalid field and the screen reader reads its error there |
 * | Form summary | this footer: `message={getErrorSummary(...)}`, `messageTone="error"` | `role="status"`, polite, one line: the count only ("3 invalid fields"), never the field messages |
 * | Save error (network/server) | this footer: `message` = the text of `saveError`, `messageTone="error"` | the same `role="status"`, polite; when present it has priority over the summary (pass one, never both) |
 * | Root error (`formErrors`: issues with no path, e.g. `z.object(...).refine(...)` without `path`) | no `Field` shows it: the consumer renders the messages, e.g. a `MessageStrip` `tone="error"` at the top of the form; this footer's summary counts them too | the strip's `role="alert"` |
 * | Blocking page error | `MessageStrip` `tone="error"` | `role="alert"` |
 *
 * The footer does not read the form: the consumer computes the message and passes it, e.g.
 * `message={saveErrorText || getErrorSummary(form.fieldErrors, { formErrors: form.formErrors })}`
 * (`||`, not `??`: a save error with an empty text must not hide the summary).
 * With no error the message is `undefined`: the status region stays mounted and empty and the footer
 * keeps its height. A field the focus cannot reach (`forced`/`locked`/`disabled`, or with no control
 * on the page) still counts in the summary, which is then the only announcement of that error.
 */
export const ObjectPageFooter = /* @__PURE__ */ forwardRef<HTMLDivElement, ObjectPageFooterProps>(function ObjectPageFooter(
  {
    visible,
    children,
    message,
    messageTone = 'info',
    toneLabel,
    label = 'Save actions',
    showDetailsLabel = 'Show details',
    hideDetailsLabel = 'Hide details',
    className,
    ...rest
  },
  ref,
) {
  const page = useObjectPageContext('ObjectPageFooter');
  const key = useId();
  const barRef = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, barRef), [ref]);
  const wasVisible = useRef(visible);
  const claimFooter = page?.claimFooter;
  const focusFallback = page?.focusFallback;
  const claims = page?.footerClaims;
  const slot = page?.footerSlot ?? null;
  const claimed = !!claims?.includes(key);
  const first = claims?.[0] === key;
  const shown = first && !!slot;
  const textId = useId();
  const hasMessage = hasContent(message);
  const isError = messageTone === 'error' && hasMessage;

  // The details of an error (#789). `clamped`: the text really needs more than the two lines. A new message
  // (or tone) collapses them. The measure runs only while collapsed (expanded, the text is never clamped), and
  // `setClamped` with the same value renders nothing, so the observer cannot loop.
  const [textEl, setTextEl] = useState<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const messageKey = isError ? `${messageTone}:${textOf(message)}` : '';
  const [seenKey, setSeenKey] = useState(messageKey);
  if (seenKey !== messageKey) {
    setSeenKey(messageKey);
    setExpanded(false);
  }
  const showButton = isError && clamped;
  const open = expanded && showButton;
  const buttonFocused = useRef(false);

  // The cap of the expanded text follows the VISUAL viewport (the virtual keyboard shrinks it, the layout viewport
  // does not): 40% of it, set on the footer while open. Without a visual viewport the CSS falls back to 40dvh.
  useIsoLayoutEffect(() => {
    const bar = barRef.current;
    const vv = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!open || !bar || !vv) return;
    const apply = () => bar.style.setProperty(footerCapVar, `${Math.round(vv.height * 0.4)}px`);
    apply();
    vv.addEventListener('resize', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      bar.style.removeProperty(footerCapVar);
    };
  }, [open, shown]);

  // Open: more text below the visible part (a fade on the last line, updated while it scrolls).
  const [more, setMore] = useState(false);
  useIsoLayoutEffect(() => {
    if (!textEl || !open) {
      setMore(false);
      return;
    }
    const update = () => setMore(textEl.scrollTop + textEl.clientHeight < textEl.scrollHeight - 1);
    update();
    textEl.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    observer?.observe(textEl);
    return () => {
      textEl.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [textEl, open, messageKey]);

  useIsoLayoutEffect(() => {
    if (!textEl || !isError || expanded) return;
    const measure = () => setClamped(textEl.scrollHeight > textEl.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(textEl);
    return () => observer.disconnect();
  }, [textEl, isError, expanded, messageKey]);

  // The message no longer needs the button while it has the focus (a shorter message): the focus goes to
  // the message text, never to <body>.
  useIsoLayoutEffect(() => {
    if (showButton || !buttonFocused.current) return;
    buttonFocused.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    // The target is read from the DOM: the tone may have changed in the same render (the error span is gone, a
    // truncated text stands in), or the message may be gone. Last resort: the region itself, which activates nothing
    // and announces its name (WCAG 2.4.3, the focus never falls to <body>).
    const bar = barRef.current;
    const target =
      textEl && textEl.isConnected
        ? textEl
        : bar?.querySelector<HTMLElement>('[data-object-page-footer-message] [tabindex="0"]') ?? bar;
    target?.focus();
  }, [showButton, textEl]);

  useIsoLayoutEffect(() => claimFooter?.(key), [claimFooter, key]);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || !claimed || first) return;
    console.warn('ObjectPageFooter: a page can have only one footer; this one is not rendered.');
  }, [claimed, first]);

  // Before `inert` goes on (some browsers drop the focus to <body> as soon as it does), the focus is
  // moved out. `inert` is an attribute set by hand: React 18 does not know the property.
  useIsoLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (visible) bar.removeAttribute('inert');
    else {
      if (wasVisible.current && bar.contains(document.activeElement)) focusFallback?.();
      bar.setAttribute('inert', '');
    }
    wasVisible.current = visible;
  }, [visible, shown, focusFallback]);

  // The footer leaves (unmounted, or a footer mounted before it took the slot) with the focus inside.
  useIsoLayoutEffect(() => {
    const bar = barRef.current;
    return () => {
      if (bar && bar.isConnected && bar.contains(document.activeElement)) focusFallback?.();
    };
  }, [shown, focusFallback]);

  if (!shown || !slot) return null;

  return createPortal(
    <div
      {...rest}
      ref={mergedRef}
      role="region"
      aria-label={label}
      // Only so that the focus has a place to go when the details control disappears with no message left.
      tabIndex={-1}
      data-object-page-footer=""
      className={cn(footerClass, open && footerExpandedClass, !visible && footerHiddenClass, className)}
    >
      <div className={open ? footerMessageExpandedClass : footerMessageClass}>
        {/* Always mounted: a live region that is inserted already filled is not announced reliably. */}
        <div
          role="status"
          aria-live="polite"
          data-object-page-footer-message=""
          className={cn(isError ? (open ? footerStatusErrorExpandedClass : footerStatusErrorClass) : footerStatusClass, hasMessage && 'pt-2 sm:pt-0')}
        >
          {hasMessage ? (
            <>
              {/* One text line tall, centred on the cap height of the first line. */}
              <CapIconSlot>
                <Icon size="md" className={footerToneIconClass[messageTone]}>
                  {internalIcons[messageTone]}
                </Icon>
              </CapIconSlot>
              <span className="sr-only">{toneLabel ?? TONE_LABEL[messageTone]}: </span>
              {isError ? (
                <span
                  ref={setTextEl}
                  id={textId}
                  // A scroll box the keyboard can reach (and the focus target when its button goes away).
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                  tabIndex={open ? 0 : -1}
                  data-object-page-footer-text=""
                  data-more={open && more ? '' : undefined}
                  className={cn(footerErrorTextClass, open ? footerErrorScrollClass : footerErrorClampClass)}
                >
                  {message}
                </span>
              ) : (
                <TruncatedText tabIndex={0} className={footerTruncatedClass}>
                  {message}
                </TruncatedText>
              )}
            </>
          ) : null}
        </div>
        {/* Outside the live region: the control is never announced as part of the message. */}
        {showButton ? (
          <Button
            variant="ghost"
            size="sm"
            className={cn(footerDetailsButtonClass, open && footerDetailsButtonOpenClass)}
            aria-expanded={open}
            aria-controls={textId}
            data-object-page-footer-details=""
            onFocus={() => (buttonFocused.current = true)}
            onBlur={() => (buttonFocused.current = false)}
            onClick={() => setExpanded((v) => !v)}
          >
            {open ? hideDetailsLabel : showDetailsLabel}
          </Button>
        ) : null}
      </div>
      <div data-object-page-footer-actions="" className={footerActionsClass}>
        {children}
      </div>
    </div>,
    slot,
  );
});
