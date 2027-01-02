import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

export interface UseReturnFocusOptions {
  /** Whether the overlay is open. */
  open: boolean;
  /**
   * `true` while the overlay is closed but still on screen (its exit animation), when `open` includes that time. A focus
   * the user moves meanwhile, with a pointer, is kept: the return leaves it there.
   */
  exiting?: boolean;
  /** Receives the focus when the opener is gone, disabled or in an `inert` part of the page at close time. */
  fallbackRef?: RefObject<HTMLElement | null>;
  /**
   * Checked when the focus is about to be returned: when it answers `true` the focus is left where
   * it is. For a caller whose return is delayed (an exit animation) and that knows another overlay
   * can have taken the focus in the meantime. Default: always return, as before.
   *
   * It receives the last key, press or click on the page since the opening, `null` when there was none.
   */
  skipWhen?: (lastInput: Event | null) => boolean;
  /**
   * Read at the moment `open` turns true: an element returned here is remembered as the
   * opener instead of the focused one. For a trigger that does not take the focus when pressed (a
   * Radix menu trigger prevents the pointer press's default so the panel can take it), the focused
   * element is still whatever had the focus before the press. `null` / `undefined`: the focused
   * element, as by default. It is read in an effect cleanup, which sees the callback of the render
   * before the one that opens: read refs in it, not values of the opening render.
   */
  opener?: () => HTMLElement | null | undefined;
}

/** @internal An element, and how it is focused. */
export type Heir = [el?: HTMLElement | null, options?: FocusOptions];
const heirs = /* @__PURE__ */ new WeakMap<Element, () => Heir>();

/**
 * @internal Says where the focus goes once `el`, a part of the page that comes and goes (the selection bar of the List
 * Report, a menu), is gone with the opener of an overlay in it. A `returnFocusRef` of the overlay comes first.
 */
export function setFocusHeir(el: Element, heir: () => Heir): void {
  heirs.set(el, heir);
}

// React removes a part of the page from its top: the opener is still inside it. So can be the heir, in a part that is
// gone too (the button of a menu of the selection bar).
function heirOf(opener: HTMLElement | null): Heir {
  let heir: Heir = [opener];
  while (heir[0] && !heir[0].isConnected) {
    let el: Element | null = heir[0];
    while (el && !heirs.has(el)) el = el.parentElement;
    heir = el ? heirs.get(el)!() : [];
  }
  return heir;
}

/** Whether a focused node can be remembered as the opener: `body` is where a focus lands when it is lost. */
function isOpenerCandidate(node: unknown): node is HTMLElement {
  return node instanceof HTMLElement && node !== document.body;
}

// Asked before the focus is given, not read from `document.activeElement` after `focus()`: an element that has the focus
// and becomes `inert` or disabled in the commit that closes is still the active one in the frame of the return, and the
// browser takes the focus from it right after. `:disabled` counts a disabled `fieldset` (not its first legend).
function canTakeFocus(el: HTMLElement | null | undefined): el is HTMLElement {
  return !!el && el.isConnected && !el.matches(':disabled') && !el.closest('[inert]');
}

/**
 * Gives the focus back to the element that had it before an overlay opened, however the overlay
 * was opened (Radix trigger, keyboard shortcut, a button elsewhere: `open` is all it looks at).
 *
 * - The element is remembered by listening to `focusin` on the document **only while `open` is
 *   false**, and confirmed against `document.activeElement` at the moment `open` turns true (a focus
 *   lost to `body` in between is not mistaken for the last focused element). The listener is
 *   attached in a layout effect and detached when `open` turns true,
 *   before the children of the newly opened overlay can focus anything, so an `autoFocus` field
 *   inside the content (children's effects run before the parent's) never overwrites it.
 *   When `opener` returns an element at that moment, that element is the opener instead.
 * - On `open: true -> false` inside the handling of a key (Escape, or Enter on an item) or of the click of a mouse, the
 *   focus returns in the same task, in a microtask: after the content has unmounted, and before another key can be
 *   handled, which would be lost on `body`. The key must have nothing left to do on the element that takes the focus:
 *   Escape, or a key whose default was prevented (the default of an Enter would press the button the focus returns to).
 * - Any other close returns it in the next animation frame, also after the content has unmounted. A press outside
 *   closes on `pointerdown`: its `mousedown`, still to come, would take the focus away again. A tap waits for the frame
 *   too: a focus given inside the gesture can open the virtual keyboard. A click is a mouse's only when the click and
 *   the last press since the opening both say so (WebKit gives the click of a tap the type of a mouse); a click with no
 *   such press waits for the frame.
 * - Closing and reopening before the return cancels it.
 *
 * Declared limits:
 * - If the remembered element was unmounted, is `disabled` or is in an `inert` part of the page (or `inert` itself: a bar
 *   that is hidden) at close time, the focus goes to `fallbackRef` (same checks); without a usable fallback, an element
 *   unmounted with a menu or with the selection bar of a List Report leaves it to the trigger of that menu, or to the
 *   table. Else nothing is focused and nothing throws: the focus is never moved to an arbitrary node.
 * - An element that is in the page but not rendered (`display: none`, `hidden`, `visibility: hidden`), or behind a native
 *   modal `<dialog>`, passes those checks and does not take the focus: the fallback is not used
 *   and nothing is focused.
 * - A field that brings no keyboard (`inputmode="none"`) and is in the window takes the focus with no scroll; any other
 *   element, and such a field out of the window, is scrolled by the browser as it does by itself. A field in the window
 *   but hidden in a container that scrolls is not brought into view.
 * - If nothing but `body` had the focus before opening, there is nothing to return to (fallback,
 *   else left as is). An overlay mounted already open has no remembered element either.
 * - The focus is returned even if the user moved it elsewhere in the meantime (as Radix does).
 * - An element focused while a return is pending (from the close to the return of the focus) is not
 *   recorded as the opener: it was focused by someone else (the deferred return of another overlay, such as a menu
 *   whose item opened this one), so the return still goes to the opener captured at opening, or to `fallbackRef`
 *   when that one cannot take it. With no opener captured, the fallback (else nothing) as above. Unless the
 *   user pressed a pointer or a key since the close: then the element the user focused is the opener, and the return
 *   leaves the focus there (a click into a field right after the close is not undone).
 * - The content must be unmounted in the commit in which `open` becomes false; an exit animation
 *   that keeps it mounted longer must delay `open` accordingly (`ModalRoot` passes
 *   "open or still mounted", so the focus returns after the exit animation) and say so with `exiting`: the page
 *   already takes the pointer then, and an element the user focuses with it becomes the opener, as during a pending
 *   return (after a press, any focus moved during the exit is taken as the user's). The repeat press of a double click
 *   does not count (see the exit effect), nor does a key alone: the
 *   panel has just lost the focus to `body`, so Tab starts from there, not from the opener.
 *   An element chosen this way and then disabled or unmounted does not give the return back to the original opener, and
 *   a click on a field that already has the focus chooses nothing (no `focusin`).
 * - Closing and reopening before the return does not forget the real opener: while a return
 *   is still pending, the listener's cleanup (which runs on the same reopen) does not overwrite
 *   `openerRef` with `document.activeElement` (transiently `body` right after the content
 *   unmounts, not a genuine new focus target) — see `pendingReturnRef` below.
 * - Only the main document is observed: an opener inside an iframe or in an encapsulated DOM tree
 *   (web component) is not supported (the document never sees the inner element as the `focusin`
 *   target). A key or a click handled in an iframe is not seen either: the focus returns in the next frame.
 *
 * Wrappers use this instead of Radix's own `onCloseAutoFocus` (call `preventDefault()` there).
 */
export function useReturnFocus({ open, exiting = false, fallbackRef, skipWhen, opener }: UseReturnFocusOptions): void {
  const openerRef = useRef<HTMLElement | null>(null);
  const fallbackRefRef = useRef(fallbackRef);
  const skipWhenRef = useRef(skipWhen);
  const explicitOpenerRef = useRef(opener);
  const wasOpenRef = useRef(open);
  // True from the commit that closes the overlay (its return to the opener is scheduled right after) until that
  // return runs or is cancelled.
  // Guards the race where closing and reopening before it makes the layout effect's
  // cleanup (which also runs on reopen, and runs before the return's own cancellation) see
  // `document.activeElement === body` — the content just unmounted, nothing has claimed focus yet
  // — and mistake that transient state for "the user focused something else", wiping `openerRef`.
  const pendingReturnRef = useRef(false);
  // Whether the user pressed a pointer or a key since the overlay closed (its exit animation included): a focus moved
  // then is the user's own. Reset at each opening and at the start of an exit, not when the exit ends: a press can
  // start during the exit and move the focus after it (a tap).
  const userInputRef = useRef(false);

  useLayoutEffect(() => {
    fallbackRefRef.current = fallbackRef;
    skipWhenRef.current = skipWhen;
    explicitOpenerRef.current = opener;
  });

  useLayoutEffect(() => {
    if (open) return undefined;
    // The return is pending from the commit that closes, not only from the passive effect that schedules it:
    // a component can move the focus in between (a layout effect, a frame of its own).
    if (wasOpenRef.current) {
      pendingReturnRef.current = true;
    }
    const onUserInput = () => {
      userInputRef.current = true;
    };
    const onFocusIn = (event: FocusEvent) => {
      // While a return is pending and the user has pressed nothing, the focus is moved by someone else (the deferred
      // return of another overlay, a component's own focus): that element is not the opener of this overlay, which
      // returns to the one it captured. A focus the user moved (a click into a field, Tab) is recorded as before.
      if (pendingReturnRef.current && !userInputRef.current) return;
      if (isOpenerCandidate(event.target)) openerRef.current = event.target;
    };
    document.addEventListener('pointerdown', onUserInput, true);
    document.addEventListener('keydown', onUserInput, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onUserInput, true);
      document.removeEventListener('keydown', onUserInput, true);
      document.removeEventListener('focusin', onFocusIn);
      userInputRef.current = false;
      // Runs in the mutation phase of the commit that opens the overlay, before any child can take
      // the focus. `focusin` never fires when the focus is lost to `body` (click on an empty area),
      // so the truth is read here: whatever has the focus right now is the opener, or nothing.
      // An explicit opener (see `opener`) wins, also while a return is pending: it is the caller's
      // own signal, not a reading of `document.activeElement`.
      const explicit = explicitOpenerRef.current?.();
      if (explicit) {
        openerRef.current = explicit;
        return;
      }
      // Skipped while a return is pending (see `pendingReturnRef`): `document.activeElement` is
      // transiently `body` right after the previous overlay's content unmounted, not a real signal.
      if (pendingReturnRef.current) return;
      const active = document.activeElement;
      openerRef.current = isOpenerCandidate(active) ? active : null;
    };
  }, [open]);

  // The exit animation: `open` is still true, the listeners above are not attached yet.
  useLayoutEffect(() => {
    if (!exiting) return undefined;
    userInputRef.current = false;
    let beforePress = false;
    const onPointerDown = () => {
      beforePress = userInputRef.current;
      userInputRef.current = true;
    };
    // The second press of a double click (on "Confirm", say) finds the panel gone from under the pointer and lands on
    // the page: it chooses nothing. Only `mousedown` carries the browser's click count (`detail`), so the press is
    // counted on `pointerdown` (a tap has no `mousedown` before the exit ends) and taken back here.
    const onMouseDown = (event: MouseEvent) => {
      if (event.detail > 1) userInputRef.current = beforePress;
    };
    const onFocusIn = (event: FocusEvent) => {
      if (userInputRef.current && isOpenerCandidate(event.target)) openerRef.current = event.target;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('mousedown', onMouseDown, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [exiting]);

  // The key or the click of a mouse being handled, until its task ends. On `window`, before Radix's listener on
  // `document`: React can render the close in the microtask between the two. Not `window.event`: Firefox has none in a
  // microtask. A press right after a key is a press.
  const gestureRef = useRef<KeyboardEvent | MouseEvent | null>(null);
  const lastInputRef = useRef<Event | null>(null);
  useLayoutEffect(() => {
    if (!open) return undefined;
    lastInputRef.current = null;
    // What made the last press since the opening. WebKit gives the click of a tap the type of a mouse.
    let pressedWith = '';
    const onGesture = (event: KeyboardEvent | MouseEvent) => {
      lastInputRef.current = event;
      if (event.type === 'click' && (pressedWith !== 'mouse' || (event as PointerEvent).pointerType !== 'mouse')) return;
      gestureRef.current = event;
      setTimeout(() => {
        gestureRef.current = null;
      });
    };
    const onPointerDown = (event: PointerEvent) => {
      lastInputRef.current = event;
      pressedWith = event.pointerType;
      gestureRef.current = null;
    };
    window.addEventListener('keydown', onGesture, true);
    window.addEventListener('click', onGesture, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onGesture, true);
      window.removeEventListener('click', onGesture, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = open;
    if (open || !wasOpen) return undefined;
    let frame = 0;
    let cancelled = false;
    const giveBack = () => {
      pendingReturnRef.current = false;
      if (skipWhenRef.current?.(lastInputRef.current)) return;
      const [heir, options] = heirOf(openerRef.current);
      const target = [openerRef.current, fallbackRefRef.current?.current, heir].find(canTakeFocus);
      // Safari centres a text field that takes the focus, also one in view.
      const box = target?.getAttribute('inputmode') === 'none' ? target.getBoundingClientRect() : undefined;
      const stays = !!box && box.top >= 0 && box.bottom <= window.innerHeight;
      target?.focus(stays ? { preventScroll: true } : target === heir ? options : undefined);
    };
    const inNextFrame = () => {
      frame = requestAnimationFrame(giveBack);
    };
    const gesture = gestureRef.current;
    if (gesture) {
      // Read in the microtask, once every listener of the key has run.
      queueMicrotask(() => {
        if (cancelled) return;
        if (gesture.type === 'click' || gesture.defaultPrevented || (gesture as KeyboardEvent).key === 'Escape') giveBack();
        else inNextFrame();
      });
    } else inNextFrame();
    return () => {
      cancelled = true;
      pendingReturnRef.current = false;
      cancelAnimationFrame(frame);
    };
  }, [open]);
}
