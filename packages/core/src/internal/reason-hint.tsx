// Internal: the hint that shows the `disabledReason` of an unavailable control (Button, TabsTrigger, the trigger of an
// AccordionItem, an inline List Report row action). Deliberately not the public `Tooltip`: that one wraps Radix's
// tooltip, about 20 kB min+gzip, which every entry using `Button` would pay even with no reason. This one, with the
// reason's description and floating-ui's `autoUpdate` (shared with every Radix popper-based overlay of the library),
// adds about 4.8 kB min+gzip to the `Button` entry (measured by the bundle budget):
// - the native `popover` attribute (`manual`) puts the hint in the top layer, above every stacking context. Where
//   `showPopover` is missing (it is not yet Baseline Widely available, spec §1.13.6), the same element is a plain
//   `position: fixed` box on the `tooltip` level of the z-index scale, mounted at the end of `<body>`: the fallback
//   works on its own, the top layer only adds to it;
// - a minimal placement in JS: above the control, below when there is no room above, kept inside the viewport; or,
//   where the caller asks for it (`preferredSide`), beside a box on its inline-start side. While shown it follows the
//   control with floating-ui's `autoUpdate`, the one the public `Tooltip` uses (through Radix): a scroll or a resize of
//   an ancestor, a resize of the control or of the hint, and a layout shift that moves the control with no scroll
//   (content inserted above it) place it again;
// - one tooltip-like overlay at a time with the public `Tooltip` (`tooltip-coordination`): a hint that shows closes the
//   tooltip or the other hint shown, and closes when one of them shows; the pointer moving from one to the other opens
//   the next at once, as between two of Radix's tooltips.
//
// The behaviour is the reason's tooltip one: shown on hover (a fine pointer resting on the control), on keyboard focus
// and on a tap, never at mount nor on a focus moved by a script; hidden on Escape (only the hint: a dialog around it
// stays open), on blur, when the pointer leaves the control and the hint, on a press elsewhere, and when a scroll moves
// the control (see `movedBy`; a move with no scroll is followed instead). No motion: it appears and goes at once, like
// the public `Tooltip`. A control that may hide its label (`label`) has a hint with that label too. On a control that acts when pressed (`closeOnPress`) the press ends the hint, shown or waiting,
// a tap opens none, and the hover starts at a move over the control, not at the entry alone. The control describes itself with the same text (`aria-describedby` on a permanent hidden
// node), so the hint is never referenced.
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import { autoUpdate } from '@floating-ui/dom';
import { Slot } from '@radix-ui/react-slot';
import { overlayLayer } from '../overlay/layers';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { followsKeyboardNavigation, now, trackKeyboardNavigation } from './keyboard-navigation';
import { announceHidden, announceShown, closeOtherTooltips, opensAtOnce, TOOLTIP_OPEN_EVENT } from './tooltip-coordination';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

// The top layer is used only where `showPopover` exists: an engine that knew the attribute but not the method would
// keep the element hidden (its user agent style), so the attribute is written only together with the method.
// A function, not a module constant: a top-level property read would be kept by every bundle that imports the library.
const hasPopover = (): boolean => typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

/** Hover delay before the hint shows, in ms: the default delay of the public `Tooltip`. */
export const HINT_DELAY = 500;
/** Time the pointer has to move from the control onto the hint (it is hoverable, WCAG 1.4.13), in ms. */
const HINT_CLOSE_GRACE = 100;
/** Distance between the control and the hint, in px (the `sideOffset` of the public `Tooltip`). */
export const HINT_GAP = 6;
/** Minimum distance between the hint and the edges of the viewport, in px. */
export const HINT_MARGIN = 8;

// Full literals (Tailwind scan). The look of the public `Tooltip`. `top-0 left-0 right-auto bottom-auto m-0`
// replace the user agent's popover box (`inset: 0; margin: auto`), so the hint is measured with the whole viewport
// as room and then placed by `top` / `left`. Content-box: 19rem plus the 1rem of padding is a 20rem box, and on a
// narrow screen the box keeps 1rem off the edges. Forced colours: a system border keeps its edge visible.
// `pointer-events-auto`: under a modal overlay the body is `pointer-events: none`, which the hint, mounted at the end
// of `<body>`, would inherit; it must still take the pointer (hoverable, and a press on it lands on it, not on the
// backdrop under it), as a toast does.
const HINT =
  'pointer-events-auto fixed top-0 left-0 right-auto bottom-auto m-0 overflow-visible border-0 ' +
  'max-w-[min(19rem,calc(100vw-2rem))] rounded-rop-md bg-rop-text px-2 py-1 font-rop-sans text-rop-label text-rop-surface ' +
  '[overflow-wrap:anywhere] [box-shadow:0_2px_8px_rgb(0_0_0/0.25)] forced-colors:[border:1px_solid_CanvasText]';

export interface HintPlacement {
  top: number;
  left: number;
  side: 'top' | 'bottom' | 'left' | 'right';
}

/** Where the content of the control starts: its padding on the inline-start side, and the writing direction. */
export interface HintStart {
  inset: number;
  rtl: boolean;
}

/**
 * Where the hint goes, in viewport coordinates: above the control, below it when it does not fit above but fits
 * below (or when there is more room below), then kept `margin` px inside the viewport on both axes. Along the line:
 * centred on a control narrower than the hint; on a wider one (an accordion trigger, a full-width button), at the
 * start of its content (`start`: its inline-start padding, on the right in RTL), so the hint stays by the label
 * instead of floating in the middle of the control.
 */
export function placeHint(
  anchor: { top: number; bottom: number; left: number; width: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  start: HintStart = { inset: 0, rtl: false },
  gap: number = HINT_GAP,
  margin: number = HINT_MARGIN,
): HintPlacement {
  const above = anchor.top - gap - size.height;
  const below = anchor.bottom + gap;
  const fitsAbove = above >= margin;
  const fitsBelow = below + size.height <= viewport.height - margin;
  const side = fitsAbove || (!fitsBelow && anchor.top >= viewport.height - anchor.bottom) ? 'top' : 'bottom';
  const clamp = (value: number, room: number, extent: number) => Math.max(margin, Math.min(value, room - margin - extent));
  return {
    top: clamp(side === 'top' ? above : below, viewport.height, size.height),
    left: clamp(
      anchor.width <= size.width
        ? anchor.left + anchor.width / 2 - size.width / 2
        : start.rtl
          ? anchor.left + anchor.width - start.inset - size.width
          : anchor.left + start.inset,
      viewport.width,
      size.width,
    ),
    side,
  };
}

/**
 * Beside `edge` on its inline-start side (on its left, on its right in RTL), centred on the control's line (`anchor`)
 * and kept `margin` px inside the viewport vertically. `null` when the hint does not fit there whole.
 */
export function placeHintBeside(
  anchor: { top: number; height: number },
  edge: { left: number; right: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  rtl: boolean,
  gap: number = HINT_GAP,
  margin: number = HINT_MARGIN,
): HintPlacement | null {
  const left = rtl ? edge.right + gap : edge.left - gap - size.width;
  if (left < margin || left + size.width > viewport.width - margin) return null;
  const centred = anchor.top + anchor.height / 2 - size.height / 2;
  return {
    top: Math.max(margin, Math.min(centred, viewport.height - margin - size.height)),
    left,
    side: rtl ? 'right' : 'left',
  };
}

/**
 * Whether a `scroll` event moves `control` away from where it was (`at`) when the hint settled: closes the hint.
 *
 * The rule of the public `Tooltip` (Radix closes it on a scroll of any element that contains the trigger), with one
 * difference: the control must also have moved. A scroller does not clip the hint, which lives in the top layer (or a
 * fixed box at the end of `<body>`): placed again instead, it would stay on screen over the header of the table or
 * beside the edge of the list while its control is clipped away or hidden under a sticky header. Closing on the scroll
 * itself is what `Tooltip` does in the same table. The position check keeps the hint that the keyboard opened on a
 * control the browser then brings into view: that scroll (focus navigation, `scrollIntoView` in a roving group) has
 * already moved the control when the hint settles, its event arrives a frame later and finds it where it was; a
 * scroll that leaves the control in place (a sticky control) is not a scroll away from it either.
 */
export function movedBy(
  target: EventTarget | null,
  control: Element,
  at: { top: number; left: number } | null,
  now: { top: number; left: number },
): boolean {
  if (!at || !(target instanceof Node) || !target.contains(control)) return false;
  return Math.abs(now.top - at.top) > 0.5 || Math.abs(now.left - at.left) > 0.5;
}

/**
 * The text of a hint that names the control and says why it is unavailable: "<label>: <reason>". A trailing ellipsis of
 * the label ("Delete…", "Export...": the action asks for more before it runs) is left out there, where it would run into
 * the colon; the control's own name keeps it.
 */
export function labelWithReason(label: string, reason: string): string {
  return `${label.replace(/\s*(?:…|\.{3})\s*$/u, '')}: ${reason}`;
}

/**
 * Whether the control hides its label now (a `Button` with `labelDisplay="auto"`): what its stylesheet says in a private
 * property, next to the rules that hide it, so the media query is written once.
 */
const hidesLabel = (control: Element | null): boolean =>
  control !== null && getComputedStyle(control).getPropertyValue('--rop-label-hidden').trim() === '1';
/**
 * A control whose hidden label is not shown: its popup is open and the hint would cover it (`aria-expanded` alone is not a
 * popup), or something around it disables it (a `<fieldset disabled>`).
 */
const NO_LABEL = ":disabled, [aria-haspopup]:not([aria-haspopup='false'])[data-state='open']";

type OpenedBy = 'hover' | 'focus' | 'tap';

export interface ReasonHintProps extends HTMLAttributes<HTMLElement> {
  /** The text shown. `undefined`: nothing shows (and an open hint closes). */
  reason: string | undefined;
  /**
   * The label of a control that may hide it. The hint then shows it, before the reason if there is one, whenever a gesture
   * finds it hidden (`hidesLabel`); with the label in view it shows the reason alone. A click on the hint stays in it.
   */
  label?: string | undefined;
  /** The control: exactly one element, which receives the props, the handlers and the `ref`. */
  children: ReactElement;
  /**
   * Where the hint goes first. `block` (default): above the control, or below it. `inline-start`: beside `sideAnchor`
   * on its inline-start side (left, right in RTL), centred on the control's line; above or below as `block` when it
   * does not fit there. The inline row actions use it, so the hint lies over the row's own text and never over the
   * controls of the rows above and below.
   */
  preferredSide?: 'block' | 'inline-start';
  /** With `inline-start`: the box the hint goes beside, from the control (default: the control itself). */
  sideAnchor?: (control: HTMLElement) => Element | null;
  /**
   * Whether a focus of the control is the user's (default: it follows a focus-moving key, see
   * `followsKeyboardNavigation`). For a control whose hint mounts at its first gesture (an inline List Report row action),
   * which judges each focus when it happens: the focus that mounted the hint reaches it afterwards.
   */
  isUserFocus?: (event: FocusEvent<HTMLElement>) => boolean;
  /**
   * For a control that acts when pressed, whose hint is only its name: what the press opens must not end up under the
   * hint. A press, and a click from any source (Enter, Space), closes the hint and cancels one still waiting for its
   * delay. The hover starts at the first move over the control after the pointer has entered it, never at the entry
   * alone: after the press it takes leaving and coming back, and closing what the press opened (a menu, a dialog) with
   * the pointer at rest on the control shows nothing. A tap opens nothing.
   * Default `false`: an unavailable control does nothing when pressed, so its reason stays, and a tap shows it.
   */
  closeOnPress?: boolean;
}

/**
 * Wraps one control (`asChild`-style): the props it receives (e.g. those of a Radix `asChild` trigger around it) go to
 * the control with its own handlers composed after theirs, and the hint is rendered in a portal while it is shown.
 */
export const ReasonHint = /* @__PURE__ */ forwardRef<HTMLElement, ReasonHintProps>(function ReasonHint(
  {
    reason,
    label,
    children,
    preferredSide = 'block',
    sideAnchor,
    isUserFocus,
    closeOnPress = false,
    onPointerEnter,
    onPointerMove,
    onPointerLeave,
    onPointerDown,
    onClick,
    onFocus,
    onBlur,
    ...props
  },
  ref,
) {
  const [openedBy, setOpenedBy] = useState<OpenedBy | null>(null);
  // Derived reset: a reason that goes away closes the hint, and does not leave it to reopen with the next one.
  // `labelled`: the label was hidden when the gesture came.
  const [labelled, setLabelled] = useState(false);
  const text = !labelled || label === undefined ? reason : reason === undefined ? label : labelWithReason(label, reason);
  if (text === undefined && openedBy !== null) setOpenedBy(null);
  const shown = text !== undefined && openedBy !== null;

  const trigger = useRef<HTMLElement | null>(null);
  const hint = useRef<HTMLDivElement | null>(null);
  const composed = useMemo(() => composeRefs(ref, trigger), [ref]);
  // A focus reaching a control mounted after the key went down is the app's, not the user's (see keyboard-navigation).
  const mountedAt = useRef<number | null>(null);
  mountedAt.current ??= now();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pressedBy = useRef<string | null>(null);

  useEffect(() => trackKeyboardNavigation(), []);
  // Also when the label is no longer given (the control is disabled): one waiting must not show if it comes back in time.
  const unlabelled = label === undefined;
  useEffect(() => () => clearTimeout(timer.current), [unlabelled]);

  // Opens the hint, if the control has something to say now: read at the gesture, and again when a delay ends.
  const open = (by: OpenedBy) => {
    const control = trigger.current;
    const hidden = label !== undefined && hidesLabel(control);
    if (hidden ? control?.matches(NO_LABEL) : reason === undefined) return;
    clearTimeout(timer.current);
    setLabelled(hidden);
    setOpenedBy((current) => (by === 'hover' && current) || by);
  };

  const later = (ms: number, next: () => void) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(next, ms);
  };
  // Leaving the control or the hint closes a hint opened by the hover, after the grace that lets the pointer cross.
  const leave = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch') return;
    later(HINT_CLOSE_GRACE, () => setOpenedBy((current) => (current === 'hover' ? null : current)));
  };
  const stay = () => clearTimeout(timer.current);
  const hover = (event: PointerEvent<HTMLElement>) => {
    // A tap also enters: the tap opens the hint through the click, the hover is a fine pointer's.
    if (event.pointerType === 'touch') return;
    // Coming from a tooltip or another hint shown (or just gone): at once, and that one closes.
    if (opensAtOnce()) open('hover');
    else later(HINT_DELAY, () => open('hover'));
  };
  // With `closeOnPress` an entry only arms the hover, and the first move over the control starts it: what the press
  // opened covers the control, and closing it gives the control an entry under a pointer that has not moved.
  const armed = useRef(false);
  // Closes the hint shown and cancels the one waiting for its delay.
  const dismiss = () => {
    armed.current = false;
    clearTimeout(timer.current);
    setOpenedBy(null);
  };

  // The side options of the latest render, for the placements run by the listeners (set while shown, see below).
  const sideOptions = useRef({ preferredSide, sideAnchor });
  const place = () => {
    const el = hint.current;
    const anchor = trigger.current;
    if (!el || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const root = document.documentElement;
    const style = getComputedStyle(anchor);
    const rtl = style.direction === 'rtl';
    const inset = parseFloat(rtl ? style.paddingRight : style.paddingLeft) || 0;
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const viewport = { width: root.clientWidth, height: root.clientHeight };
    const options = sideOptions.current;
    const beside =
      options.preferredSide === 'inline-start'
        ? placeHintBeside(rect, (options.sideAnchor?.(anchor) ?? anchor).getBoundingClientRect(), size, viewport, rtl)
        : null;
    const { top, left, side } = beside ?? placeHint(rect, size, viewport, { inset, rtl });
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    el.dataset.side = side;
  };

  // Shown: in the top layer when the browser has it (once per hint element, which is new at every opening), then
  // placed; placed again after every render (a reason that changes changes the size).
  const popped = useRef<HTMLElement | null>(null);
  useIsomorphicLayoutEffect(() => {
    sideOptions.current = { preferredSide, sideAnchor };
    const el = hint.current;
    if (!shown || !el) return;
    if (popped.current !== el) {
      popped.current = el;
      if (hasPopover()) el.showPopover();
    }
    place();
  });

  // While shown: Escape, a press elsewhere, a scroll that moves the control (`movedBy`), a move by layout that takes it
  // out of the viewport. Any other move of the control is followed (`autoUpdate`).
  useEffect(() => {
    if (!shown) return undefined;
    const close = () => setOpenedBy(null);
    // The one tooltip-like overlay shown: the `Tooltip` or the other hint shown closes (Radix's own signal, dispatched
    // before this hint listens to it), and this one closes when another one shows.
    const owner = {};
    closeOtherTooltips();
    announceShown(owner, false);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Only the hint: on the window, in the capture phase, before any dialog or menu around the control hears it.
      event.stopPropagation();
      close();
    };
    const onPress = (event: Event) => {
      const target = event.target as Node | null;
      if (target && (trigger.current?.contains(target) || hint.current?.contains(target))) return;
      close();
    };
    // Where the control is once the gesture that showed the hint is over. Not at the placement: a keyboard focus shows
    // the hint during the focus event, and the browser scrolls the control into view right after it, in the same task
    // (a roving group's `scrollIntoView` too); a task later that scroll is done. Placed again there, from the final spot.
    let settled: { top: number; left: number } | null = null;
    const settle = setTimeout(() => {
      const rect = trigger.current?.getBoundingClientRect();
      if (rect) settled = { top: rect.top, left: rect.left };
      place();
    }, 0);
    // Listened to on the window in the capture phase: it runs before `autoUpdate`'s own listener on the scroller (or
    // on the window, in the bubble phase), so the move is checked against the spot of the latest placement.
    const onScroll = (event: Event) => {
      const control = trigger.current;
      if (control && movedBy(event.target, control, settled, control.getBoundingClientRect())) close();
    };
    // A move by layout, not by a scroll (a resize or a rotation of the window, content inserted above the control):
    // followed (`autoUpdate`, which hears the window's and the visual viewport's `resize` too), unless it took the
    // control out of the viewport, where the hint would stay pinned to the edge, away from it: closed. `true` when it
    // closed.
    const closeIfOutOfView = (): boolean => {
      const rect = trigger.current?.getBoundingClientRect();
      const root = document.documentElement;
      const out = !rect || rect.bottom <= 0 || rect.top >= root.clientHeight || rect.right <= 0 || rect.left >= root.clientWidth;
      if (out) close();
      return out;
    };
    // Every move that does not close the hint places it again and becomes the spot the next scroll is checked against.
    // Not before the gesture is over (`settled` still null): the scroll that brings the control into view is not a move
    // away from it, and the control the keyboard reached below the fold is still out of view when the hint shows. A
    // scroll that moves the control closes the hint first (`onScroll`, in the capture phase).
    const control = trigger.current;
    const el = hint.current;
    const stopFollowing =
      control && el
        ? autoUpdate(control, el, () => {
            if (settled) {
              if (closeIfOutOfView()) return;
              const rect = control.getBoundingClientRect();
              settled = { top: rect.top, left: rect.left };
            }
            place();
          })
        : undefined;
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener(TOOLTIP_OPEN_EVENT, close);
    document.addEventListener('pointerdown', onPress, true);
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      clearTimeout(settle);
      stopFollowing?.();
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener(TOOLTIP_OPEN_EVENT, close);
      announceHidden(owner);
      document.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
    // `place` reads refs only: the listeners depend on `shown` alone.
  }, [shown]);

  return (
    <>
      <Slot
        {...props}
        ref={composed}
        onPointerEnter={(event: PointerEvent<HTMLElement>) => {
          onPointerEnter?.(event);
          if (closeOnPress) armed.current = true;
          else hover(event);
        }}
        onPointerMove={(event: PointerEvent<HTMLElement>) => {
          onPointerMove?.(event);
          if (!armed.current) return;
          armed.current = false;
          hover(event);
        }}
        onPointerLeave={(event: PointerEvent<HTMLElement>) => {
          onPointerLeave?.(event);
          armed.current = false;
          leave(event);
        }}
        onPointerDown={(event: PointerEvent<HTMLElement>) => {
          onPointerDown?.(event);
          // The pointer type is the press's: a click carries none in every engine.
          pressedBy.current = event.pointerType;
          if (closeOnPress) dismiss();
        }}
        onClick={(event: MouseEvent<HTMLElement>) => {
          onClick?.(event);
          const tapped = pressedBy.current === 'touch';
          pressedBy.current = null;
          // The click too: Enter and Space have no press, and a pointer dragged out and back in before its release has
          // started the delay again.
          if (closeOnPress) dismiss();
          // On touch there is no hover and no keyboard focus: the tap shows the reason (the control does nothing).
          else if (tapped) open('tap');
        }}
        onFocus={(event: FocusEvent<HTMLElement>) => {
          onFocus?.(event);
          if (isUserFocus ? isUserFocus(event) : followsKeyboardNavigation(mountedAt.current ?? 0)) open('focus');
        }}
        onBlur={(event: FocusEvent<HTMLElement>) => {
          onBlur?.(event);
          dismiss();
        }}
      >
        {children}
      </Slot>
      {shown
        ? createPortal(
            // Not a control: its click handler only stops.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
            <div
              ref={hint}
              role="tooltip"
              popover={hasPopover() ? 'manual' : undefined}
              data-rop-reason-hint=""
              // The printed page shows the label on its button, so a hint that names it is not printed.
              className={cn(HINT, overlayLayer.tooltip, label !== undefined && 'print:hidden')}
              onPointerEnter={stay}
              onPointerLeave={leave}
              // A portal: React would take the click to the ancestors of the control, a card or a row that acts on it.
              onClick={label === undefined ? undefined : (event) => event.stopPropagation()}
            >
              {text}
            </div>,
            document.body,
          )
        : null}
    </>
  );
});
