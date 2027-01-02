import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import { createPortal } from 'react-dom';
import { Button } from '../button/Button';
import { Icon } from '../icon/Icon';
import { CapIconSlot } from '../internal/CapIconSlot';
import { contentBox } from '../internal/content-box';
import { internalIcons } from '../internal/icons';
import { hasContent, textOf } from '../internal/react-nodes';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { cn } from '../utils/cn';
import { overlayLayer } from '../overlay/layers';
import { useReturnFocus } from '../overlay/use-return-focus';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '../sheet/Sheet';
import { composeRefs } from '../utils/compose-refs';
import { useObjectPageContext } from './ObjectPageContext';
import {
  footerActionsClass,
  footerClass,
  footerDetailsButtonClass,
  footerErrorClampClass,
  footerErrorTextClass,
  footerHiddenClass,
  footerPanelBodyClass,
  footerPanelClass,
  footerMessageClass,
  footerStatusClass,
  footerStatusErrorClass,
  footerToneIconClass,
  footerTruncatedClass,
} from './object-page-styles';

export type ObjectPageFooterTone = 'error' | 'success' | 'info' | 'warning';

export type ObjectPageFooterProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  /**
   * Shown or hidden. Hidden, the footer still takes its room (the content above never jumps), is
   * not visible, cannot be reached with Tab or clicked (`inert`) and is out of the accessibility tree.
   */
  visible: boolean;
  /**
   * The actions that close the work on the record (Approve and Reject, Save and Cancel, Submit), one set at a time, the
   * primary one last. Edit and the other actions on the record go in the `actions` of `ObjectPageHeader`. The footer
   * aligns its actions to the end of the row (below 640px they share it). Actions that do not fit in one row wrap, in
   * the same order, and the bar grows. The footer creates no buttons of its own.
   */
  children?: ReactNode;
  /**
   * A status message for the whole form, at the start of the row. `info`, `success` and `warning`: ONE line, a
   * long text is truncated, with the full text on hover and keyboard focus. `error`: never truncated, it wraps
   * onto two lines and, when it needs more, an inline "Show details" button (see `showDetailsLabel`) shows
   * the whole text. The details are about an error that blocks saving; a warning does not block, so keep its
   * text here short and put a long one in a `MessageStrip` in the page (on a touch screen there is no hover).
   * The full text is always in the live region, the button is not. Announced politely by the footer's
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
   * Visually hidden tone name read before the message: "Error" / "Success" / "Information" / "Warning" according
   * to the tone.
   * @default 'Error' / 'Success' / 'Information' / 'Warning'
   */
  toneLabel?: string;
  /** Accessible name of the footer's `region`. */
  label?: string;
  /**
   * Text of the button that opens the whole error message in a panel when it needs more than two lines.
   * @default 'Show details'
   */
  showDetailsLabel?: string;
  /**
   * Title of the panel that shows the whole message ("Show details": a popover from 640px, a bottom sheet below).
   * @default 'Error details'
   */
  detailsTitle?: string;
  /**
   * Text of the action that closes that panel.
   * @default 'Close'
   */
  closeDetailsLabel?: string;
};

const TONE_LABEL: Record<ObjectPageFooterTone, string> = {
  error: 'Error',
  success: 'Success',
  info: 'Information',
  warning: 'Warning',
};

// From 640px the details open in a popover, below in a bottom sheet.
const WIDE_QUERY = '(min-width: 640px)';
const subscribeWide = (notify: () => void) => {
  const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY) : null;
  mq?.addEventListener('change', notify);
  return () => mq?.removeEventListener('change', notify);
};
const wideNow = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(WIDE_QUERY).matches : true);

/** Height of the visual viewport (the virtual keyboard shrinks it), followed while `active`. */
function useVisualViewportHeight(active: boolean): number {
  const read = () => (typeof window === 'undefined' ? 0 : (window.visualViewport?.height ?? window.innerHeight));
  const [height, setHeight] = useState(read);
  useEffect(() => {
    const vv = typeof window === 'undefined' ? null : window.visualViewport;
    if (!active || !vv) return;
    const update = () => setHeight(read());
    update();
    vv.addEventListener('resize', update);
    return () => vv.removeEventListener('resize', update);
  }, [active]);
  return height;
}

// `useLayoutEffect` warns on the server; the footer renders nothing there (its slot does not exist yet).
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The bar at the bottom of an `ObjectPage`, for the actions that close the work on the record: Save and Cancel, Approve
 * and Reject, Submit (the others go in the `actions` of `ObjectPageHeader`). Render it anywhere inside the page: it goes to the slot below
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
 * | Warning that does not block saving | this footer: a short `message`, `messageTone="warning"`; a long one in a `MessageStrip` `tone="warning"` in the page | the footer's `role="status"`, polite |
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
    detailsTitle = 'Error details',
    closeDetailsLabel = 'Close',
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
  const hasMessage = hasContent(message);
  const isError = messageTone === 'error' && hasMessage;
  const messageKey = isError ? `${messageTone}:${textOf(message)}` : '';

  // The details of an error (#789). `clamped`: the text really needs more than the two lines; then "Show details"
  // opens the whole message in a panel (the bar never grows): a popover above the control from 640px, a bottom sheet
  // below. A new message while it is open shows in it; the error going away closes it. The measure runs on the text,
  // and the state setter bails out on the same value, so the observer cannot loop.
  const [textEl, setTextEl] = useState<HTMLElement | null>(null);
  const [clamped, setClamped] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const wide = useSyncExternalStore(subscribeWide, wideNow, () => true);
  const titleId = useId();
  if (!isError && panelOpen) setPanelOpen(false);
  // While the panel is open the control stays (the popover is anchored to it), even if the new text is short.
  const showButton = isError && (clamped || panelOpen);
  const buttonFocused = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const sheetCloseRef = useRef<HTMLButtonElement | null>(null);
  const vvHeight = useVisualViewportHeight(panelOpen && wide);
  // The popover sits above the whole bar: the distance from the control to the bar's top edge, plus a gap.
  const [panelOffset, setPanelOffset] = useState(8);

  useIsoLayoutEffect(() => {
    if (!textEl || !isError) return;
    const measure = () => setClamped(textEl.scrollHeight > textEl.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(textEl);
    return () => observer.disconnect();
  }, [textEl, isError, messageKey]);

  // Where the focus goes when the control that had it is gone (the message went away, or its tone changed): the
  // message text, else the region itself, which activates nothing and announces its name (WCAG 2.4.3). Read from the
  // DOM: the tone may have changed in the same render.
  const focusTarget = () => {
    const bar = barRef.current;
    return textEl && textEl.isConnected
      ? textEl
      : (bar?.querySelector<HTMLElement>('[data-object-page-footer-message] [tabindex="0"]') ?? bar ?? null);
  };

  // The message no longer needs the button while it has the focus (a shorter message): the focus goes to
  // the message text, never to <body>.
  useIsoLayoutEffect(() => {
    if (showButton || !buttonFocused.current) return;
    buttonFocused.current = false;
    if (document.activeElement && document.activeElement !== document.body) return;
    focusTarget()?.focus();
  }, [showButton, textEl]);

  // The panel's way back when its opener is gone (the error went away while it was open).
  useIsoLayoutEffect(() => {
    returnFocusRef.current = focusTarget();
  });
  // The popover returns the focus through the system's hook (like the other popovers); the sheet through its own.
  useReturnFocus({
    open: panelOpen && wide && isError,
    fallbackRef: returnFocusRef,
    // A press outside on another focusable element (Save, a field, the page's scroller): the focus stays there, as with
    // the other popovers. The bar and its message text are focusable only as fallback targets (`tabIndex=-1`): a press
    // on them is a press on a non-interactive point, so the focus goes back to "Show details".
    skipWhen: () => {
      const active = document.activeElement;
      return (
        !!active &&
        active !== document.body &&
        active !== barRef.current &&
        active !== textEl &&
        !panelRef.current?.contains(active) &&
        active !== buttonRef.current
      );
    },
  });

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
      className={cn(footerClass, !visible && footerHiddenClass, className)}
    >
      <div className={footerMessageClass}>
        {/* Always mounted: a live region that is inserted already filled is not announced reliably. */}
        <div
          role="status"
          aria-live="polite"
          data-object-page-footer-message=""
          className={cn(isError ? footerStatusErrorClass : footerStatusClass, hasMessage && 'pt-2 sm:py-1.5')}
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
                  // The focus target when the details control goes away.
                  tabIndex={-1}
                  data-object-page-footer-text=""
                  className={cn(footerErrorTextClass, footerErrorClampClass)}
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
          <Popover.Root open={panelOpen && wide && isError} onOpenChange={setPanelOpen}>
            <Popover.Anchor asChild>
              <Button
                ref={buttonRef}
                variant="ghost"
                size="sm"
                className={footerDetailsButtonClass}
                aria-haspopup="dialog"
                aria-expanded={panelOpen}
                data-object-page-footer-details=""
                onFocus={() => (buttonFocused.current = true)}
                onBlur={() => (buttonFocused.current = false)}
                onClick={() => {
                  // Safari (macOS) and every iOS browser do not focus a button on click: the popover and the sheet
                  // remember the focused element as their opener when they open, so without this the focus would
                  // go back to whatever had it before (a field, or nothing) instead of this control.
                  buttonRef.current?.focus({ preventScroll: true });
                  const bar = barRef.current?.getBoundingClientRect();
                  const control = buttonRef.current?.getBoundingClientRect();
                  if (bar && control) setPanelOffset(Math.max(0, control.top - bar.top) + 8);
                  setPanelOpen((v) => !v);
                }}
              >
                {showDetailsLabel}
              </Button>
            </Popover.Anchor>
            {panelOpen && wide && isError ? (
              <Popover.Portal>
                <Popover.Content
                  ref={panelRef}
                  role="dialog"
                  aria-labelledby={titleId}
                  side="top"
                  align="start"
                  sideOffset={panelOffset}
                  collisionPadding={8}
                  // The focus goes to Close, as in the bottom sheet: a non-modal panel that Esc/Close dismisses, with no focus mark
                  // at open on a scroll box. The text stays a keyboard stop (arrows scroll it). `useReturnFocus` gives it back.
                  onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    panelRef.current?.querySelector<HTMLElement>('[data-object-page-footer-panel-close]')?.focus();
                  }}
                  onCloseAutoFocus={(event) => event.preventDefault()}
                  // A press on the control while open is its own toggle, not a press outside.
                  onInteractOutside={(event) => {
                    if (buttonRef.current?.contains(event.target as Node)) event.preventDefault();
                  }}
                  style={{ maxHeight: `min(var(--radix-popover-content-available-height), ${Math.round(vvHeight * 0.6)}px)` }}
                  className={cn(footerPanelClass, overlayLayer.popover)}
                >
                  <h2 id={titleId} className="m-0 shrink-0 border-b border-rop-border px-6 py-4 text-rop-title font-semibold">
                    {detailsTitle}
                  </h2>
                  {/* A scroll box: a focus stop, so the keyboard can scroll the text. */}
                  {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
                  <div tabIndex={0} data-object-page-footer-panel-text="" className={footerPanelBodyClass}>
                    {message}
                  </div>
                  <div className="flex shrink-0 justify-end gap-2 border-t border-rop-border px-6 py-3">
                    <Popover.Close asChild>
                      <Button variant="secondary" data-object-page-footer-panel-close="">
                        {closeDetailsLabel}
                      </Button>
                    </Popover.Close>
                  </div>
                </Popover.Content>
              </Popover.Portal>
            ) : null}
          </Popover.Root>
        ) : null}
      </div>
      {/* Below 640px: a bottom sheet. */}
      <Sheet open={panelOpen && !wide && isError} onOpenChange={setPanelOpen}>
        <SheetContent
          side="bottom"
          returnFocusRef={returnFocusRef}
          // The focus starts on Close, as in the popover: with a long text the body is a scroll box, a focus stop placed
          // before Close, and the sheet's default (its first focus stop) would land there instead.
          onOpenAutoFocus={(event) => {
            if (!sheetCloseRef.current) return;
            event.preventDefault();
            sheetCloseRef.current.focus();
          }}
        >
          <SheetHeader>
            <SheetTitle>{detailsTitle}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <p data-object-page-footer-panel-text="" className="m-0 text-rop-body text-rop-text [overflow-wrap:anywhere]">
              {message}
            </p>
          </SheetBody>
          <SheetFooter>
            <SheetClose asChild>
              <Button ref={sheetCloseRef} variant="secondary" data-object-page-footer-panel-close="">
                {closeDetailsLabel}
              </Button>
            </SheetClose>
          </SheetFooter>
        </SheetContent>
      </Sheet>
      <div data-object-page-footer-actions="" className={footerActionsClass} style={contentBox}>
        {children}
      </div>
    </div>,
    slot,
  );
});
