import {
  cloneElement,
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ElementRef,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type SVGProps,
  type CSSProperties,
} from 'react';
import { flushSync } from 'react-dom';
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { contentBox } from '../internal/content-box';
import { controlText, designWarn, DisabledReasonReported } from '../internal/design-warn';
import { iconClass } from '../icon/Icon';
import { joinIds, presentReason } from '../internal/disabled-reason';
import { adjacentTabbable } from '../internal/focus';
import { FOCUS_RING_CONTENT, FOCUS_RING_ITEM } from '../internal/focus-ring';
import { internalIcons, trashIcon } from '../internal/icons';
import { itemFocusProps } from '../internal/item-focus';
import { MODAL_BACKDROP } from '../internal/modal';
import { handleNavigationClick, hasNavigableHref } from '../internal/navigation';
import { useTouchOutsideSwallow } from '../internal/outside-interaction';
import { trackVisualViewport } from '../internal/visual-viewport';
import { composeRefs } from '../utils/compose-refs';
import { overlayLayer } from '../overlay/layers';
import { setFocusHeir, useReturnFocus } from '../overlay/use-return-focus';
import { cn } from '../utils/cn';

type OpenedBy = 'pointer' | 'first' | 'last';

interface MenuContextValue {
  open: boolean;
  setOpen: (open: boolean) => void;
  triggerRef: { current: HTMLElement | null };
  contentRef: { current: HTMLDivElement | null };
  openedBy: { current: OpenedBy };
  mounted: { current: boolean };
  /** The Tab that asked to close the menu, and where it takes the focus in place of the trigger (`null`: nowhere to go). */
  moveOn: { current: { tab: Event; to: HTMLElement | null } | null };
  /** The page behind is inert: `modal`, and always behind a panel. */
  modal: boolean;
  /** The open menu is a panel (`presentation` of `MenuContent`). */
  panel: boolean;
  setPanel: (panel: boolean) => void;
}

const MenuContext = /* @__PURE__ */ createContext<MenuContextValue | null>(null);

function useMenuContext(part: string): MenuContextValue {
  const context = useContext(MenuContext);
  if (!context) throw new Error(`${process.env.NODE_ENV !== 'production' ? '[formrail] ' : ''}<${part}> must be rendered inside <Menu>.`);
  return context;
}

export interface MenuProps {
  /** The `MenuTrigger` and the `MenuContent`. */
  children?: ReactNode;
  /**
   * Controlled open state. Whatever opens the menu (the trigger, or the application setting `open`),
   * the focus goes to the first enabled item, and back to where it was when the menu closes.
   * `onOpenChange` reports the user's opening and closing, not the application's own changes.
   */
  open?: boolean;
  /** Open state at mount, when `open` is not controlled. */
  defaultOpen?: boolean;
  /** Called when the user opens or closes the menu (trigger, Escape, outside click, an item's selection). */
  onOpenChange?: (open: boolean) => void;
  /**
   * Modal: the page behind is inert while the menu is open, and an outside click or
   * tap only closes it (it never reaches what is underneath). With `false` the page stays
   * interactive. A panel (`presentation` of `MenuContent`) is always modal.
   */
  modal?: boolean;
  /** Reading direction. Default: inherited. */
  dir?: 'ltr' | 'rtl';
}

/** Enter or Space, held down or not. One press is one gesture: its repeats (`event.repeat`) open, close and run nothing. */
const isPress = (event: KeyboardEvent) => event.key === 'Enter' || event.key === ' ';

/**
 * The press that runs an item can take the focus out of the menu (an item that opens a Dialog), to a button that its
 * repeats would press. They are cancelled wherever they land, until that key is released. Of a release that is never
 * seen (the window lost the focus) nothing is left at the next press of the key, which is not a repeat.
 */
function cancelRepeats(key: string) {
  const press = new AbortController();
  const options = { capture: true, signal: press.signal };
  window.addEventListener('keydown', (event) => {
    if (event.key !== key) return;
    if (event.repeat) event.preventDefault();
    else press.abort();
  }, options);
  window.addEventListener('keyup', (event) => event.key === key && press.abort(), options);
}

/** Whether the focus is on an element outside the menu's panel (not on `body`, where a removed panel leaves it). */
function focusLeft(content: HTMLElement | null): boolean {
  const active = document.activeElement;
  return !!active && active !== document.body && !content?.contains(active);
}

/**
 * Menu button pattern (wraps `@radix-ui/react-dropdown-menu`): a trigger and a `role="menu"` in a
 * portal, on the `popover` level (above a Dialog or Sheet). The focus returns to the trigger on
 * close through `useReturnFocus`, however the menu was opened (trigger or `open` state).
 *
 * Declared limits:
 * - If the trigger is unmounted while the menu is open the menu closes and the focus is left alone.
 * - Do not give the trigger an `id` (or an `asChild` child with one): the menu takes its name from
 *   the trigger through the id Radix generates for it.
 * - Tab closes the menu and moves the focus to the next tabbable element after the trigger (inside
 *   the enclosing modal `Dialog`/`Sheet` when there is one, wrapping around); positive `tabindex`
 *   ordering is not honoured. With nothing tabbable beyond the trigger on a page, the focus leaves
 *   the page (it ends on `body`) and is not returned to the trigger.
 * - `MenuContent` `loop` (default `true`) wraps the arrow keys from the last item to the first and
 *   back; `loop={false}` stops at the ends. Typeahead and Home / End are Radix's and unaffected.
 * - No submenus, in either `presentation` of `MenuContent`.
 */
export function Menu({ children, open: openProp, defaultOpen = false, onOpenChange, modal: modalProp = true, dir }: MenuProps) {
  const controlled = openProp !== undefined;
  const [inner, setInner] = useState(defaultOpen);
  const open = controlled ? openProp : inner;
  const [panel, setPanel] = useState(false);
  const modal = modalProp || panel;
  const triggerRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const openedBy = useRef<OpenedBy>('first');
  const mounted = useRef(true);
  const moveOn = useRef<{ tab: Event; to: HTMLElement | null } | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const openRef = useRef(open);
  openRef.current = open;

  // Layout effect: its cleanup runs in the commit that removes the menu, before the microtask that
  // checks whether the trigger went away on its own.
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const setOpen = useCallback(
    (next: boolean) => {
      if (!controlled) setInner(next);
      if (next !== openRef.current) onOpenChangeRef.current?.(next);
    },
    [controlled],
  );

  // Decided when the menu closes, the moment its return of the focus is scheduled: an item that opened another
  // overlay (a Dialog) has handed the focus to it already. The return of the focus can run after that
  // overlay has closed too (slow frames), when the focus is on `body` again: the menu must not take it back then.
  const handedOff = useRef(false);
  useEffect(() => {
    if (!open) handedOff.current = focusLeft(contentRef.current);
  }, [open]);

  useReturnFocus({
    open,
    fallbackRef: triggerRef,
    // Opened by a pointer press on the trigger: Radix prevents the press's default, so the trigger
    // never takes the focus and whatever had it before (another button) is still focused when the
    // menu opens. The menu belongs to its trigger: the focus returns there, not to that element
    // (ticket #463). Opened from the keyboard the trigger has the focus already; opened from the
    // `open` state the focused element is the opener, as before.
    opener: () => (openedBy.current === 'pointer' ? triggerRef.current : null),
    skipWhen: (lastInput) => {
      // Closed by Tab, at once or later by an application that takes its time: the focus goes on from the trigger, which
      // never takes it. Only while that Tab is the last thing the user did: the application can have kept the menu open,
      // and the next key or press closes it for its own reason. A focus already elsewhere stays there.
      const next = moveOn.current;
      if (next && next.tab === lastInput && !focusLeft(contentRef.current)) {
        if (!next.to) return true;
        // Gone, disabled or hidden since the Tab, it does not take the focus, which returns as after any other close.
        next.to.focus();
      }
      // Another overlay (a Dialog opened by an item) held the focus when the menu closed: it returns the focus on its
      // own close, to its opener or its `returnFocusRef`, so the menu leaves the focus to it, whatever the order of
      // the two returns. Or something took the focus since the menu closed: leave it there.
      return handedOff.current || focusLeft(contentRef.current);
    },
  });

  const value = useMemo(
    () => ({ open, setOpen, triggerRef, contentRef, openedBy, mounted, moveOn, modal, panel, setPanel }),
    [open, setOpen, modal, panel],
  );
  return (
    <MenuContext.Provider value={value}>
      <RadixMenu.Root open={open} onOpenChange={setOpen} modal={modal} dir={dir}>
        {children}
      </RadixMenu.Root>
    </MenuContext.Provider>
  );
}

export interface MenuTriggerProps extends Omit<ComponentPropsWithoutRef<'button'>, 'id'> {
  /** Render the child as the trigger instead of a `<button>`. */
  asChild?: boolean;
}

/** The button that opens the menu: Enter, Space or ArrowDown open it on the first item, ArrowUp on the last. */
export const MenuTrigger = /* @__PURE__ */ forwardRef<HTMLButtonElement, MenuTriggerProps>(
  function MenuTrigger(props, ref) {
    const { onKeyDown, onPointerDown, ...rest } = props;
    const menu = useMenuContext('MenuTrigger');
    const { triggerRef, openedBy, open, setOpen, modal, mounted } = menu;
    const openRef = useRef(open);
    openRef.current = open;
    // A trigger that goes away under an open menu closes it. The check is deferred a microtask: a
    // ref detached and re-attached in the same commit (StrictMode, a re-parent) is not an unmount,
    // and neither is the whole menu going away (then nothing is reported).
    const track = useCallback(
      (node: HTMLButtonElement | null) => {
        triggerRef.current = node;
        if (node) return;
        queueMicrotask(() => {
          if (mounted.current && !triggerRef.current && openRef.current) setOpen(false);
        });
      },
      [triggerRef, mounted, setOpen],
    );
    // `track` is stable, so `composed` changes only with the consumer's `ref`. An unstable ref (an
    // inline callback) detaches and re-attaches the node on every render: harmless because `track`
    // reacts to the detach in a microtask and by then the node is attached again in the same commit
    // (`triggerRef.current` is set again). Keep it that way: do not act synchronously on `null`.
    const composed = useMemo(() => composeRefs(ref, track), [ref, track]);
    return (
      <RadixMenu.Trigger
        {...rest}
        ref={composed}
        // A modal menu hides everything outside itself with `aria-hidden`, trigger included; a
        // focusable control under `aria-hidden` is an axe violation. The focus is in the panel while
        // open and comes back on close (a programmatic focus ignores tabindex).
        tabIndex={modal && open ? -1 : rest.tabIndex}
        onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => {
          onPointerDown?.(event);
          // Radix opens on the primary button only. `openedBy` is "pointer" just for the instant in
          // which that opening happens: a press that opens nothing (right button, a consumer that
          // refuses `onOpenChange(true)`) must not leave it set for a later opening from state.
          if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || rest.disabled) return;
          openedBy.current = 'pointer';
          setTimeout(() => {
            if (!openRef.current) openedBy.current = 'first';
          }, 0);
        }}
        onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
          onKeyDown?.(event);
          // The press that ran an item, back on the trigger: cancelled, Radix does not toggle the menu for it.
          if (event.repeat && isPress(event)) event.preventDefault();
          if (event.defaultPrevented) return;
          if (event.key === 'ArrowUp' && !open && !(event.currentTarget as HTMLButtonElement).disabled) {
            event.preventDefault();
            openedBy.current = 'last';
            setOpen(true);
          } else if (['Enter', ' ', 'ArrowDown'].includes(event.key)) {
            openedBy.current = 'first';
          }
        }}
      />
    );
  },
);

type RadixMenuContentProps = ComponentPropsWithoutRef<typeof RadixMenu.Content>;

// The Radix props below are redeclared (same types) only to document them: Radix's own declarations
// carry no description, or one this component does not honour (`onCloseAutoFocus`: the focus return
// is `useReturnFocus`'s), and the props table shows the TSDoc of the declaration (ticket #401).
export type MenuPresentation = 'menu' | 'auto' | 'sheet';

export interface MenuContentLabels {
  /** Name of the button that closes the panel. Default `Close`. */
  close: string;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx). */
export const DEFAULT_LABELS: MenuContentLabels = { close: 'Close' };

export interface MenuContentProps extends Omit<RadixMenuContentProps, 'asChild' | 'forceMount' | 'title'> {
  /**
   * What the menu looks like. `menu`: anchored to its trigger. `sheet`: a panel at the bottom of the screen, as wide
   * as it, with a `title` and a button that closes it. `auto`: the panel on a screen narrower than 768px, the anchored
   * menu otherwise; for a menu that can be long, on a phone. Decided when the menu opens.
   *
   * The items, their `onSelect` and the keyboard are the same. The panel is modal whatever `modal` says; the props
   * about the position have no effect on it, nor do the sizes and the spacing of `className`.
   * @default 'menu'
   */
  presentation?: MenuPresentation;
  /** Title of the panel: give it with a `presentation` other than `menu`. Without it, the name of the trigger. */
  title?: string;
  /** Texts of the panel, for localization. */
  labels?: Partial<MenuContentLabels>;
  /**
   * Arrow-key navigation wraps from the last item to the first and back. With
   * `false` it stops at the first / last item. (Radix itself does not wrap, `false`; this
   * component has always wrapped, so `true` is kept.)
   * @default true
   */
  loop?: boolean;
  /**
   * The side of the trigger the menu opens on.
   * @default 'bottom'
   */
  side?: 'top' | 'right' | 'bottom' | 'left';
  /**
   * Alignment of the menu against the trigger.
   * @default 'start'
   */
  align?: 'start' | 'center' | 'end';
  /**
   * Distance in px between the trigger and the menu.
   * @default 4
   */
  sideOffset?: RadixMenuContentProps['sideOffset'];
  /**
   * Offset in px from the `align` edge (`start` / `end`); ignored with `center`.
   * @default 0
   */
  alignOffset?: RadixMenuContentProps['alignOffset'];
  /**
   * Whether the menu flips side or shifts to stay inside the collision boundary.
   * @default true
   */
  avoidCollisions?: RadixMenuContentProps['avoidCollisions'];
  /** The element(s) the menu stays inside when `avoidCollisions` is on. Default: the viewport. */
  collisionBoundary?: RadixMenuContentProps['collisionBoundary'];
  /**
   * Distance in px kept from the collision boundary edges (a number, or one per side).
   * @default 8
   */
  collisionPadding?: RadixMenuContentProps['collisionPadding'];
  /**
   * Padding in px between an arrow and the menu's corners. The menu draws no arrow, so it has no effect unless you add one.
   * @default 0
   */
  arrowPadding?: RadixMenuContentProps['arrowPadding'];
  /**
   * `partial` keeps the menu in the boundary on the align axis even when the trigger leaves it; `always` also keeps it when the trigger is fully out.
   * @default 'partial'
   */
  sticky?: RadixMenuContentProps['sticky'];
  /**
   * Hides the menu when the trigger is fully clipped out of view (e.g. scrolled away).
   * @default false
   */
  hideWhenDetached?: RadixMenuContentProps['hideWhenDetached'];
  /**
   * `always` recomputes the position on every animation frame (for a trigger that moves without a scroll or resize); `optimized` only on layout changes.
   * @default 'optimized'
   */
  updatePositionStrategy?: RadixMenuContentProps['updatePositionStrategy'];
  /** Called on Escape, before the menu closes. Call `event.preventDefault()` to keep it open. */
  onEscapeKeyDown?: RadixMenuContentProps['onEscapeKeyDown'];
  /**
   * Called on a pointer press outside the menu, before it closes. Call `event.preventDefault()` to
   * keep it open. Except for a touch tap outside a modal menu (the default) that is not a panel: that one closes the menu
   * at the press whatever the handler does, so the tap cannot reach the page underneath.
   */
  onPointerDownOutside?: RadixMenuContentProps['onPointerDownOutside'];
  /**
   * Called when the focus moves outside the menu. A modal menu (the default) never closes for it (the
   * focus is kept inside); with `modal={false}` it closes, unless you call `event.preventDefault()`.
   */
  onFocusOutside?: RadixMenuContentProps['onFocusOutside'];
  /**
   * Called on any interaction outside the menu, right after `onPointerDownOutside` or
   * `onFocusOutside`, with the same event. Call `event.preventDefault()` to keep it open, with the
   * same exceptions: a touch tap outside a modal menu closes it whatever the handler does, and a
   * focus moving out never closes a modal menu.
   */
  onInteractOutside?: RadixMenuContentProps['onInteractOutside'];
  /**
   * Called once the menu has closed and left the DOM. It does not control the focus: the menu
   * returns it itself: to the trigger when the menu was opened from it (pointer or keyboard), else
   * to the element that had it before opening (when Tab closed the menu, the focus moves on to the
   * next element instead). So `event.preventDefault()` has no effect. Closed by a key or by the click of a mouse, the focus is
   * already back when this is called, and a focus moved from here stays; closed in another way, it can
   * race with that return, which comes with the next animation frame.
   */
  onCloseAutoFocus?: RadixMenuContentProps['onCloseAutoFocus'];
  /**
   * Classes for the menu (the panel with the items), merged with its own: a conflicting class wins. In the panel at
   * the bottom of the screen (`presentation` `sheet`, or `auto` on a narrow screen) the library's size, spacing and
   * position classes are merged after `className` and win: the sizes of `className` are the anchored menu's.
   */
  className?: string;
}

// Full literals (Tailwind scan). The stacking level is `overlayLayer.popover`, set on the element.
// The library has no box-sizing reset, so the `max-h` subtracts what the box adds around its content
// (4px of padding and 1px of border on each side): the panel never exceeds the room that is left.
// The `10px` in the three `calc()` below is exactly that: 2 x (`p-1` = 4px) + 2 x (`border` = 1px).
// Change the padding or the border classes and this number with them.
const CONTENT =
  'min-w-[calc(10rem-10px)] max-w-[calc(var(--radix-dropdown-menu-content-available-width)-10px)] ' +
  'max-h-[calc(var(--radix-dropdown-menu-content-available-height)-10px)] ' +
  'overflow-y-auto overflow-x-hidden rounded-rop-md border border-rop-border-subtle bg-rop-surface p-1 font-rop-sans text-rop-body ' +
  'text-rop-text outline-none [box-shadow:0_4px_16px_rgb(0_0_0/0.2)]';

/**
 * Mounted with the panel: when the menu was not opened by a pointer (keyboard, or `open` state) the
 * focus goes to the first enabled item (the last for ArrowUp), else stays on the panel. Radix's
 * dropdown does not expose `onOpenAutoFocus`, and its focus scope focuses the panel in an effect
 * that runs after this one (it is an ancestor): the move waits for the end of that effect flush.
 */
function OpenFocus() {
  const { contentRef, openedBy } = useMenuContext('MenuContent');
  useEffect(() => {
    if (openedBy.current === 'pointer') return undefined;
    let cancelled = false;
    queueMicrotask(() => {
      const panel = contentRef.current;
      if (cancelled || !panel) return;
      // An item unavailable with a reason is reachable (it explains itself) but never the first choice.
      const reachable = [...panel.querySelectorAll<HTMLElement>(`[role="menuitem"]:not([data-disabled]):not([${CLOSE_ITEM}])`)];
      const enabled = reachable.filter((item) => item.getAttribute('aria-disabled') !== 'true');
      const items = enabled.length > 0 ? enabled : reachable;
      (openedBy.current === 'last' ? items[items.length - 1] : items[0])?.focus();
    });
    return () => {
      cancelled = true;
    };
  }, [contentRef, openedBy]);
  return null;
}

/**
 * Modal menu, touch: a tap outside closes it and does not reach the page (see `useTouchOutsideSwallow`). A panel needs
 * none of it: the backdrop takes the tap.
 */
function TouchOutsideGuard() {
  const { contentRef, triggerRef, setOpen, modal, panel } = useMenuContext('MenuContent');
  const close = useCallback(() => setOpen(false), [setOpen]);
  useTouchOutsideSwallow({ enabled: modal && !panel, contentRef, anchorRef: triggerRef, close });
  return null;
}

// The panel of `presentation="sheet"`: the same Radix menu, drawn at the bottom of the screen. Radix positions its content
// through a wrapper with inline styles: the important declarations below win over them. Lifted by the on-screen keyboard
// and as tall as its content up to 85% of what is visible (`trackVisualViewport`).
const PANEL_ROOT =
  '[--rop-vv-top:0px] [--rop-vv-h:100dvh] [&>[data-radix-popper-content-wrapper]]:transform-none! ' +
  '[&>[data-radix-popper-content-wrapper]]:inset-x-0! [&>[data-radix-popper-content-wrapper]]:top-auto! ' +
  '[&>[data-radix-popper-content-wrapper]]:bottom-[calc(100dvh-var(--rop-vv-top)-var(--rop-vv-h))]! [&>[data-radix-popper-content-wrapper]]:min-w-0!';
// After the consumer's `className`, whose sizes are the anchored menu's. No exit animation: the focus goes back to the
// trigger as soon as the menu is closed (see `useReturnFocus`).
const PANEL =
  'flex w-auto min-w-0 max-w-none flex-col h-auto min-h-0 max-h-[calc(var(--rop-vv-h)*0.85)] overflow-hidden rounded-b-none rounded-t-rop-lg ' +
  'border-0 p-0 pb-[env(safe-area-inset-bottom)] [box-shadow:0_-10px_30px_rgb(0_0_0/0.25)] ' +
  '[--rop-modal-from-translate:0_100%] motion-safe:animate-rop-modal-in';
// The end keeps the room of the button that closes the panel.
const PANEL_HEADER = 'flex shrink-0 items-center border-b border-rop-border-subtle py-4 ps-4 pe-14';
const PANEL_TITLE = 'min-w-0 text-rop-title-md font-[600] [overflow-wrap:anywhere]';
// Under a finger a row is 48px tall: 36px and the padding of the item, whose box is `contentBox` in the panel, so that an
// application's border-box reset does not make it 36px. Inline and on the item itself, which takes the consumer's `className`:
// an inner box or a pseudo-element as tall as the row would be one more part of the item's own flex line, and move what
// a `gap` or a `justify-*` of the consumer places. An item of the anchored menu has no height to keep, and no inline style.
const PANEL_BODY =
  'min-h-0 overflow-y-auto overflow-x-hidden supports-[overscroll-behavior:contain]:overscroll-contain p-1 [&_[role=menuitem]]:max-w-none pointer-coarse:[&_[role=menuitem]]:min-h-9';
// A row of the panel with that box, given the whole width of the list by the application, would add its padding to it and be
// cut at the end. Its largest width is then the list less the padding (`ps-3 pe-3`). Twice the attribute: above the `none`
// of PANEL_BODY. A `style` of the application with another `boxSizing` has no such cap.
const panelRowBox = (panel: boolean, own: CSSProperties | undefined) => {
  const style: CSSProperties | undefined = panel ? { ...contentBox, ...own } : own;
  return { style, cap: panel && style?.boxSizing === 'content-box' && '[&[role][role]]:max-w-[calc(100%-1.5rem)]' };
};
// Its glyph ends where the icons of the items do. An icon alone, not a row of the list: the fill is the pointer's, and from
// the keyboard it has the line of the icon buttons (the close button of a Dialog or a Sheet).
const PANEL_CLOSE = /* @__PURE__ */ (() =>
  'absolute top-2 end-0.5 flex size-11 cursor-pointer items-center justify-center rounded-rop-md ' +
  '[&:is([data-rop-pointer]_*)]:data-[highlighted]:not-active:bg-rop-surface-subtle active:bg-rop-surface-pressed ' +
  FOCUS_RING_CONTENT +
  ' [&:is([data-rop-pointer]_*)]:focus-visible:[outline-style:none]')();
/** On the item that closes the panel: never the one that receives the focus on opening. */
const CLOSE_ITEM = 'data-rop-menu-close';

const isNarrow = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && !window.matchMedia('(min-width: 768px)').matches;

interface PanelPartsProps {
  title: string | undefined;
  titleId: string;
  closeLabel: string;
  children?: ReactNode;
}

/** The title, the items and, last for the keyboard, the item that closes the panel (no text: typeahead skips it). */
function PanelParts({ title, titleId, closeLabel, children }: PanelPartsProps) {
  const { openedBy, triggerRef } = useMenuContext('MenuContent');
  const [triggerName] = useState(() => triggerRef.current?.getAttribute('aria-label') ?? triggerRef.current?.textContent);
  const header = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => trackVisualViewport(header.current!.closest<HTMLElement>('[data-rop-menu-panel]')!), []);
  // The press on the trigger opens the panel, which can come up under it: its release must not choose an item, nor close.
  useEffect(() => {
    if (openedBy.current !== 'pointer') return undefined;
    const press = new AbortController();
    const over = () => press.abort();
    const options = { capture: true, signal: press.signal };
    document.addEventListener('click', (event) => {
      event.stopPropagation();
      event.preventDefault();
      over();
    }, options);
    document.addEventListener('pointerdown', over, options);
    document.addEventListener('keydown', over, options);
    return over;
  }, [openedBy]);
  return (
    <>
      <div ref={header} className={PANEL_HEADER}>
        <span id={titleId} className={PANEL_TITLE}>
          {title ?? triggerName}
        </span>
      </div>
      <div className={PANEL_BODY}>{children}</div>
      <RadixMenu.Item aria-label={closeLabel} {...{ [CLOSE_ITEM]: '' }} className={PANEL_CLOSE}>
        {cloneElement(internalIcons.close, { className: iconClass('md'), 'aria-hidden': true, focusable: 'false' })}
      </RadixMenu.Item>
    </>
  );
}

/** The menu, in a portal on the `popover` level. Scrolls inside when the room runs out. */
export const MenuContent = /* @__PURE__ */ forwardRef<ElementRef<typeof RadixMenu.Content>, MenuContentProps>(
  function MenuContent(props, ref) {
    const {
      className,
      side = 'bottom',
      align = 'start',
      loop = true,
      sideOffset = 4,
      collisionPadding = 8,
      onCloseAutoFocus,
      onKeyDownCapture,
      onPointerMoveCapture,
      onInteractOutside,
      presentation = 'menu',
      title: titleProp,
      labels,
      children,
      ...rest
    } = props;
    const { contentRef, open, openedBy, panel, setPanel, triggerRef, setOpen, moveOn } = useMenuContext('MenuContent');
    const composed = useMemo(
      () =>
        composeRefs(ref, contentRef, (node: HTMLDivElement | null) => {
          // A dialog opened from an item: the item is gone when it closes, and the focus goes to the trigger.
          const trigger = triggerRef.current;
          if (node) setFocusHeir(node, () => [triggerRef.current ?? trigger]);
        }),
      [ref, contentRef, triggerRef],
    );
    const title = titleProp?.trim() ? titleProp : undefined;
    const titleId = useId();
    const refused = useRef(false);
    // At the opening, and not again if the screen turns: the menu would be mounted again and lose the focus. Radix mounts
    // a portal in the commit after this effect, so the menu is mounted once.
    useLayoutEffect(() => {
      if (open) setPanel(presentation === 'sheet' || (presentation === 'auto' && isNarrow()));
    }, [open, presentation, setPanel]);
    const untitled = presentation !== 'menu' && title === undefined;
    useEffect(() => {
      if (process.env.NODE_ENV !== 'production' && untitled) {
        console.warn('[formrail] <MenuContent>: a menu that can open as a panel needs a `title`. Without it the panel shows the name of the trigger.');
      }
    }, [untitled]);
    const content = (
      <RadixMenu.Content
        {...rest}
        {...(panel && { hideWhenDetached: false, 'data-presentation': 'sheet' })}
        {...(panel && title !== undefined && { 'aria-labelledby': titleId })}
        ref={composed}
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        loop={loop}
        onPointerMoveCapture={(event) => {
          onPointerMoveCapture?.(event);
          itemFocusProps.onPointerMoveCapture(event);
        }}
        // Radix swallows Tab inside a menu; here it closes the menu and moves on in the page.
        // Captured and stopped before Radix's handler and the focus trap, then the focus goes to
        // the neighbour of the trigger once the panel (and its trap) are gone.
        onKeyDownCapture={(event) => {
          onKeyDownCapture?.(event);
          itemFocusProps.onKeyDownCapture(event);
          // The press that opened the menu, or that ran an item which keeps it open. Radix skips a cancelled key; the
          // handlers of the application still run.
          if (isPress(event) && (event.target as Element).matches('[role^=menuitem]')) {
            if (event.repeat) event.preventDefault();
            else cancelRepeats(event.key);
          }
          if (event.key !== 'Tab' || event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          const from = triggerRef.current;
          const target = from ? adjacentTabbable(from, event.shiftKey, contentRef.current) : null;
          // The return of the focus takes it there, whenever the application closes the menu. Nowhere to go (a trigger that
          // is the last or first tabbable of the page): the focus ends on `body`, as it would have from the trigger itself.
          moveOn.current = { tab: event.nativeEvent, to: target };
          setOpen(false);
        }}
        // A press outside a panel closes it on its click, on the backdrop, unless it was refused here. Radix would close on
        // the press, and the click would reach the page.
        onInteractOutside={(event) => {
          onInteractOutside?.(event);
          if (!panel) return;
          refused.current = event.defaultPrevented;
          event.preventDefault();
        }}
        // The return of the focus is `useReturnFocus`'s, not Radix's.
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          event.preventDefault();
          openedBy.current = 'first';
        }}
        className={cn(CONTENT, overlayLayer.popover, className, panel && PANEL)}
      >
        <OpenFocus />
        <TouchOutsideGuard />
        {panel ? (
          <PanelParts title={title} titleId={titleId} closeLabel={labels?.close ?? DEFAULT_LABELS.close}>
            {children}
          </PanelParts>
        ) : (
          children
        )}
      </RadixMenu.Content>
    );
    return (
      <RadixMenu.Portal>
        {panel ? (
          <div data-rop-menu-panel="" className={PANEL_ROOT}>
            <div
              aria-hidden="true"
              data-state="open"
              className={cn(MODAL_BACKDROP, 'pointer-events-auto', overlayLayer.popover)}
              // The focus stays in the menu.
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                event.stopPropagation();
                if (!refused.current) setOpen(false);
              }}
            />
            {content}
          </div>
        ) : (
          content
        )}
      </RadixMenu.Portal>
    );
  },
);

export type MenuItemTone = 'default' | 'danger';

export interface MenuItemProps extends Omit<ComponentPropsWithoutRef<typeof RadixMenu.Item>, 'asChild' | 'onSelect'> {
  /**
   * Classes for the item, merged with its own. In the panel (`presentation` of `MenuContent`) the item is always
   * `content-box`, so that a row is at least 48px tall under a finger whatever reset the page has: a class or a rule that
   * sets `box-sizing` has no effect there, `style={{ boxSizing }}` does. A `content-box` row of the panel with
   * `w-full` is as wide as the list; `min-w-full` adds its padding. A `max-w-*` utility has an effect there only where
   * your CSS wins over the library's layer, `style={{ maxWidth }}` always does.
   */
  className?: string;
  /**
   * Called once per click, Enter or Space on an enabled item, before the menu closes. Call
   * `event.preventDefault()` to keep the menu open. Never called while `disabled` or with a
   * `disabledReason` (also when it appears while the menu is open).
   */
  onSelect?: (event: Event) => void;
  /**
   * `danger`: a destructive action; marked with a bin at its end besides the colour, unless the item has an icon of its own. Name the action in the text ("Delete…").
   * @default 'default'
   */
  tone?: MenuItemTone;
  /**
   * Skipped by arrow keys and typeahead, and never calls `onSelect`. Give a `disabledReason` instead whenever the
   * user may wonder why the action is unavailable: a disabled item with no reason logs a development warning
   * (`[formrail] design: disabled-reason`).
   * @default false
   */
  disabled?: boolean;
  /**
   * Why the action is unavailable right now (e.g. "Only completed items can be archived"). Given, the item is
   * `aria-disabled` and never calls `onSelect` (a click, Enter or Space does nothing and the menu stays open), but it
   * stays reachable with the arrow keys and typeahead, so a keyboard or screen reader user can hear why. The reason
   * is shown inside the item, as secondary text under its content (a long one wraps, it is never cut), and is its
   * accessible description (`aria-describedby`); the accessible name stays the item's content. Not a tooltip: it
   * would fight the menu for the focus. Opening the menu focuses the first available item, an item with a reason
   * only when no other is available.
   *
   * Plain text only.
   * `false`, `null`, `undefined` and a blank string count as no reason, so `!selected && reason` can be passed as is.
   * It wins over `disabled`.
   */
  disabledReason?: string | false | null | undefined;
  /** The text typeahead matches for this item. Default: the item's text content (set it when the content is not plain text). */
  textValue?: string;
}

const ITEM = /* @__PURE__ */ (() =>
  'relative flex min-w-0 cursor-pointer select-none items-center rounded-rop-md py-1.5 ps-3 pe-3 outline-none ' +
  'data-[highlighted]:bg-rop-surface-subtle not-data-[disabled]:not-aria-disabled:active:bg-rop-surface-pressed ' +
  'data-[disabled]:cursor-not-allowed data-[disabled]:text-rop-disabled-content forced-colors:data-[disabled]:text-[GrayText] ' +
  FOCUS_RING_ITEM)();
// On the focus fill the red is a step darker (4.5:1). One icon per item: no mark next to the item's own.
const ITEM_DANGER =
  'text-rop-error focus-visible:text-rop-error-hover has-[svg:not([data-rop-menu-danger])]:[&_[data-rop-menu-danger]]:hidden';
// The mark of a dangerous item, at its end so that the texts stay aligned. The room before the bin is the padding of a
// box around it, which has no size of its own: a `box-sizing` rule of the application cannot take it out of the drawing.
const DANGER_MARK = 'ms-auto flex shrink-0 ps-3';
// Unavailable with a reason. The content is grey like a disabled item (#876), the reason under it is not (it is text the
// user must read: the full muted colour, AA on the item's backgrounds). Forced colours: the content in the system's
// "disabled" colour. Highlighted from the keyboard, its line and bar are grey too and its fill the neutral one of the
// pointer highlight, never red or blue (FOCUS_RING_ITEM, for an `aria-disabled` item).
// At most 20rem for the whole menu (the width of the reason's hint elsewhere): the item's content box is 20rem minus
// its own padding (1.5rem) and the panel's padding and border (10px), so a long reason wraps instead of widening the
// menu. On the item, not on the reason: the intrinsic width of a wrapping flex row is still the sum of its parts.
const ITEM_UNAVAILABLE = 'group/rop-menu-item cursor-not-allowed flex-wrap max-w-[calc(20rem-1.5rem-10px)]';
// The content in the disabled grey, also for a danger item (never red), on every background of the item. The reason
// under it is the muted text colour (5.09:1 on the neutral focus fill), and a step darker while focused.
const ITEM_UNAVAILABLE_CONTENT = 'flex min-w-0 grow items-center text-rop-disabled-content forced-colors:text-[GrayText]';
const ITEM_REASON =
  'basis-full text-start text-rop-caption text-rop-text-muted not-forced-colors:group-focus-visible/rop-menu-item:text-[color-mix(in_srgb,var(--color-rop-text-muted)_80%,var(--color-rop-text))] [overflow-wrap:anywhere]';

// Both carry the attribute: the box to be hidden next to an icon of the item's own, the drawing not to count as one.
const dangerMark = /* @__PURE__ */ (() => (
  <span aria-hidden="true" className={DANGER_MARK} data-rop-menu-danger="">
    {cloneElement(trashIcon, { className: iconClass('sm'), 'aria-hidden': true, focusable: 'false', 'data-rop-menu-danger': '' } as SVGProps<SVGSVGElement>)}
  </span>
))();

/** The content of an item, and the mark of a dangerous one. */
const withMark = (tone: MenuItemTone, children: ReactNode) =>
  tone === 'danger' ? (
    <>
      {children}
      {dangerMark}
    </>
  ) : (
    children
  );

/**
 * The content of an item unavailable with a reason: the content, then the reason as secondary text. The reason is
 * left out of the item's accessible name (`aria-hidden`) and is its description instead (`aria-describedby` reads a
 * node it references even when that node is hidden this way).
 */
function UnavailableContent({ reasonId, reason, children }: { reasonId: string; reason: string; children?: ReactNode }) {
  return (
    <>
      <span data-rop-menu-item-content="" className={ITEM_UNAVAILABLE_CONTENT}>
        {children}
      </span>
      <span id={reasonId} aria-hidden="true" data-rop-menu-item-reason="" className={ITEM_REASON}>
        {reason}
      </span>
    </>
  );
}

/**
 * Development only: the `disabled-reason` warning for an item that is `disabled` with no reason, naming it by its
 * text (read after mount). Silent inside a part of the library that reports it itself (`DisabledReasonReported`).
 */
function useDisabledWithoutReasonWarning(
  part: string,
  missing: boolean,
  node: { current: HTMLElement | null },
  textValue: string | undefined,
) {
  const reported = useContext(DisabledReasonReported);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || !missing || reported) return;
    designWarn(
      'disabled-reason',
      `<${part}> "${textValue ?? controlText(node.current)}" is disabled with no disabledReason. Say why it is unavailable ` +
        '(disabledReason), or leave the item out of the menu if it never applies there.',
    );
  }, [part, missing, reported, node, textValue]);
}

/**
 * One action. `disabled` items are skipped by arrows and typeahead and never call `onSelect`; items with a
 * `disabledReason` never call it either, but stay reachable and show why.
 */
export const MenuItem = /* @__PURE__ */ forwardRef<ElementRef<typeof RadixMenu.Item>, MenuItemProps>(
  function MenuItem(props, ref) {
    const { tone = 'default', disabled, disabledReason, onSelect, className, children, ...rest } = props;
    const reason = presentReason(disabledReason);
    const unavailable = reason !== undefined;
    const reasonId = useId();
    const node = useRef<HTMLDivElement | null>(null);
    const composed = useMemo(() => composeRefs(ref, node), [ref]);
    const { panel } = useMenuContext('MenuItem');
    const content = withMark(tone, children);
    const box = panelRowBox(panel, rest.style);
    useDisabledWithoutReasonWarning('MenuItem', !!disabled && !unavailable, node, rest.textValue);
    return (
      <RadixMenu.Item
        {...rest}
        ref={composed}
        // With a reason the item is not disabled for Radix: the arrows and typeahead reach it.
        disabled={unavailable ? false : disabled}
        // Radix writes `aria-disabled` on a disabled item; a value given here replaces its own.
        aria-disabled={unavailable || disabled ? true : rest['aria-disabled']}
        aria-describedby={unavailable ? joinIds(reasonId, rest['aria-describedby']) : rest['aria-describedby']}
        data-tone={tone === 'danger' ? 'danger' : undefined}
        onSelect={(event) => {
          if (disabled || unavailable) {
            event.preventDefault();
            return;
          }
          onSelect?.(event);
        }}
        className={cn(ITEM, tone === 'danger' && ITEM_DANGER, unavailable && ITEM_UNAVAILABLE, className, box.cap)}
        style={box.style}
      >
        {unavailable ? (
          <UnavailableContent reasonId={reasonId} reason={reason}>
            {content}
          </UnavailableContent>
        ) : (
          content
        )}
      </RadixMenu.Item>
    );
  },
);

export interface MenuLinkItemProps
  extends Omit<ComponentPropsWithoutRef<'a'>, 'href' | 'onSelect' | 'children'> {
  /**
   * Classes for the item, merged with its own. In the panel (`presentation` of `MenuContent`) the item is always
   * `content-box`, so that a row is at least 48px tall under a finger whatever reset the page has: a class or a rule that
   * sets `box-sizing` has no effect there, `style={{ boxSizing }}` does. A `content-box` row of the panel with
   * `w-full` is as wide as the list; `min-w-full` adds its padding. A `max-w-*` utility has an effect there only where
   * your CSS wins over the library's layer, `style={{ maxWidth }}` always does.
   */
  className?: string;
  /** Where the item leads: it is rendered as a real `<a href>`. Without one the item is meaningless: use a `MenuItem` for an action. Not rendered while `disabled`. */
  href: string;
  /**
   * Hands a plain click (primary button, no modifier) or Enter to your router instead of the browser: the browser's
   * navigation is cancelled, the menu closes and the focus is back on the trigger, then `onNavigate` is called once.
   * A click with Ctrl, Cmd, Shift or Alt, or with another button, is left to the browser (new tab or window) and
   * never calls it. Never called while `disabled`. If it throws, the menu is already closed and the error propagates.
   */
  onNavigate?: (event: ReactMouseEvent<HTMLAnchorElement>) => void;
  /**
   * `danger`: marked with a bin at its end besides the colour, unless the item has an icon of its own.
   * @default 'default'
   */
  tone?: MenuItemTone;
  /**
   * Skipped by arrow keys and typeahead; has no `href` in the DOM and never navigates nor calls `onNavigate`. Give a
   * `disabledReason` instead whenever the user may wonder why: a disabled item with no reason logs a development
   * warning (`[formrail] design: disabled-reason`).
   * @default false
   */
  disabled?: boolean;
  /**
   * Why the destination is unavailable right now (e.g. "Only workspace owners can see billing"). Given, the item has
   * no `href` in the DOM, never navigates nor calls `onNavigate`, and is `aria-disabled`, but it stays reachable with
   * the arrow keys and typeahead; the reason is secondary text inside the item and its accessible description, as on
   * `MenuItem`. Plain text only.
   * `false`, `null`, `undefined` and a blank string count as no reason, so `!selected && reason` can be passed as is.
   * It wins over `disabled`.
   */
  disabledReason?: string | false | null | undefined;
  /** The text typeahead matches for this item. Default: the item's text content (set it when the content is not plain text). */
  textValue?: string;
  /** The item's content: its text, which names the link and is what typeahead matches (unless `textValue` is set). */
  children?: ReactNode;
}

const ITEM_LINK = 'text-inherit no-underline';

/**
 * A navigation item: a `role="menuitem"` rendered as a real `<a href>`. Enter or a click navigates (with the browser,
 * or through `onNavigate`); Space does nothing, as on any link (typed during a typeahead search it is part of the
 * search, as on a `MenuItem`). A middle click opens the `href` in a new tab and closes the menu. Same focus, typeahead
 * and `disabled` rules as `MenuItem`.
 *
 * Known limits:
 * - Ctrl/Cmd/Shift+Enter does not open a new tab or window: the menu turns Enter into a click without modifiers, so it
 *   navigates like a plain Enter (through `onNavigate` when given). Use Ctrl/Cmd/Shift+click or the middle button.
 * - With a menu opened from state (`open` / `defaultOpen`), `onNavigate` finds the focus on the menu's trigger, not on
 *   the element that set the state.
 * - The focus is on the trigger before `onNavigate` only when the panel unmounts at once on close. An exit animation
 *   on `MenuContent` keeps it mounted: the focus has not moved yet when `onNavigate` runs.
 */
export const MenuLinkItem = /* @__PURE__ */ forwardRef<HTMLAnchorElement, MenuLinkItemProps>(
  function MenuLinkItem(props, ref) {
    const {
      tone = 'default',
      disabled: disabledProp = false,
      disabledReason,
      href,
      onNavigate,
      textValue,
      className,
      onClick,
      onKeyDown,
      onAuxClick,
      children,
      ...rest
    } = props;
    const reason = presentReason(disabledReason);
    const unavailable = reason !== undefined;
    // Blocked either way: no `href`, no navigation, no `onNavigate`.
    const disabled = disabledProp || unavailable;
    const reasonId = useId();
    const node = useRef<HTMLAnchorElement | null>(null);
    const composed = useMemo(() => composeRefs(ref, node), [ref]);
    const content = withMark(tone, children);
    useDisabledWithoutReasonWarning('MenuLinkItem', disabledProp && !unavailable, node, textValue);
    const { setOpen, triggerRef, contentRef, panel } = useMenuContext('MenuLinkItem');
    const box = panelRowBox(panel, rest.style);
    // Radix turns Space (outside a typeahead search) into a click on the item, after this item's keydown handler.
    // Cancelling the keydown would also drop the Space from a typeahead search, so the click is stopped instead.
    // Cleared after the keydown's dispatch: a Space that started no click (typeahead) never blocks a later click.
    const activatedBySpace = useRef(false);
    const missingHref = !disabled && !hasNavigableHref(href);
    useEffect(() => {
      if (process.env.NODE_ENV !== 'production' && missingHref) {
        console.error('[formrail] <MenuLinkItem>: an item without an `href` leads nowhere; use a <MenuItem> for an action.');
      }
    }, [missingHref]);
    return (
      <RadixMenu.Item asChild disabled={unavailable ? false : disabled} textValue={textValue}>
        <a
          {...rest}
          ref={composed}
          href={disabled ? undefined : href}
          // Radix writes `aria-disabled` on a disabled item; a value on the child replaces its own.
          aria-disabled={disabled ? true : rest['aria-disabled']}
          aria-describedby={unavailable ? joinIds(reasonId, rest['aria-describedby']) : rest['aria-describedby']}
          data-tone={tone === 'danger' ? 'danger' : undefined}
          onClick={(event) => {
            const bySpace = activatedBySpace.current;
            activatedBySpace.current = false;
            if (disabled) {
              event.preventDefault();
              return;
            }
            if (bySpace) {
              // Space does not navigate on a link: no browser navigation, no `onNavigate`, the menu stays open (Radix
              // skips a cancelled click), and the click Radix made up does not reach the page as a user's click.
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            onClick?.(event);
            // The menu closes and the focus returns to the trigger before the app is told: a dirty-guard called from
            // `onNavigate` then remembers the trigger as the element to return to.
            handleNavigationClick(
              event,
              onNavigate &&
                ((navigation) => {
                  flushSync(() => setOpen(false));
                  if (!contentRef.current) triggerRef.current?.focus();
                  onNavigate(navigation);
                }),
              { native: hasNavigableHref(href) },
            );
          }}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            activatedBySpace.current = event.key === ' ';
            if (activatedBySpace.current) {
              queueMicrotask(() => {
                activatedBySpace.current = false;
              });
            }
          }}
          // The middle button opens the `href` in a new tab (`auxclick`, never handed to Radix): the menu closes as
          // for any click on an item, and the browser's navigation is left alone.
          onAuxClick={(event) => {
            onAuxClick?.(event);
            if (event.defaultPrevented || disabled || event.button !== 1 || !hasNavigableHref(href)) return;
            setOpen(false);
          }}
          className={cn(ITEM, ITEM_LINK, tone === 'danger' && ITEM_DANGER, unavailable && ITEM_UNAVAILABLE, className, box.cap)}
          style={box.style}
        >
          {unavailable ? (
            <UnavailableContent reasonId={reasonId} reason={reason}>
              {content}
            </UnavailableContent>
          ) : (
            content
          )}
        </a>
      </RadixMenu.Item>
    );
  },
);

const GroupContext = /* @__PURE__ */ createContext<{ register: (id: string, on: boolean) => void } | null>(null);

export interface MenuGroupProps extends ComponentPropsWithoutRef<typeof RadixMenu.Group> {
  /** Renders your single child element instead of the default `<div role="group">`, with the group's props merged onto it. */
  asChild?: boolean;
}

/** A named set of items: its `MenuLabel`s (usually one) are the group's accessible name. */
export const MenuGroup = /* @__PURE__ */ forwardRef<ElementRef<typeof RadixMenu.Group>, MenuGroupProps>(
  function MenuGroup(props, ref) {
    const { children, ...rest } = props;
    const [labelIds, setLabelIds] = useState<readonly string[]>([]);
    const group = useMemo(
      () => ({
        register: (id: string, on: boolean) =>
          setLabelIds((ids) => (on ? (ids.includes(id) ? ids : [...ids, id]) : ids.filter((other) => other !== id))),
      }),
      [],
    );
    return (
      // The labels and the consumer's own `aria-labelledby` compose into one name.
      <RadixMenu.Group
        {...rest}
        ref={ref}
        aria-labelledby={[...labelIds, rest['aria-labelledby']].filter(Boolean).join(' ') || undefined}
      >
        <GroupContext.Provider value={group}>{children}</GroupContext.Provider>
      </RadixMenu.Group>
    );
  },
);

export interface MenuLabelProps extends ComponentPropsWithoutRef<typeof RadixMenu.Label> {
  /** Renders your single child element instead of the default `<div>`, with the label's props merged onto it. */
  asChild?: boolean;
}

const LABEL = 'select-none px-3 py-1.5 text-rop-caption font-semibold text-rop-text-muted';

/** A caption: not focusable; inside a `MenuGroup` it names the group. */
export const MenuLabel = /* @__PURE__ */ forwardRef<ElementRef<typeof RadixMenu.Label>, MenuLabelProps>(
  function MenuLabel(props, ref) {
    const { className, id, ...rest } = props;
    const ownId = useId();
    const labelId = id ?? ownId;
    const register = useContext(GroupContext)?.register;
    useEffect(() => {
      register?.(labelId, true);
      return () => register?.(labelId, false);
    }, [register, labelId]);
    return <RadixMenu.Label {...rest} ref={ref} id={labelId} className={cn(LABEL, className)} />;
  },
);

export interface MenuSeparatorProps extends ComponentPropsWithoutRef<typeof RadixMenu.Separator> {
  /** Renders your single child element instead of the default `<div role="separator">`, with the separator's props merged onto it. */
  asChild?: boolean;
}

/** A `role="separator"` rule between items (its own, not the `Divider`). */
export const MenuSeparator = /* @__PURE__ */ forwardRef<ElementRef<typeof RadixMenu.Separator>, MenuSeparatorProps>(
  function MenuSeparator(props, ref) {
    const { className, ...rest } = props;
    return (
      <RadixMenu.Separator {...rest} ref={ref} className={cn('-mx-1 my-1 h-px bg-rop-border-subtle', className)} />
    );
  },
);
