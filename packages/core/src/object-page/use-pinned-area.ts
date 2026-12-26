import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { KEYBOARD_INSET_EVENT } from '../internal/keyboard-inset';
import { bottomGap, keyboardOverScroller } from './use-bottom-gap';

/** Written on the scroller: the height of what is pinned at its top (header and Anchor Bar), in px. */
export const STICKY_OFFSET_VAR = '--rop-object-page-sticky-offset';
/** Written on the scroller: the height the pinned header keeps (0 when it is not pinned). The bar sticks below it. */
export const HEADER_HEIGHT_VAR = '--rop-object-page-header-height';
/** Written on the scroller: how much of the header's bottom part (the subtitle) scrolls away. */
export const HEADER_AWAY_VAR = '--rop-object-page-header-away';
/** Written on the scroller: room under the subtitle, for actions taller than the title beside them. */
export const HEADER_ROOM_VAR = '--rop-object-page-header-room';
/** On the header and on the bar while they are pinned; `alone` on a header pinned without the bar below it. */
export const PINNED_ATTR = 'data-object-page-pinned';
/** On a header that draws the bottom line, because no pinned bar draws it. */
export const EDGE_ATTR = 'data-object-page-edge';

/** At most this share of the scroller's height in the window (above the virtual keyboard) is pinned. */
const PINNED_SHARE = 0.4;
/** Room kept between the pinned area and a focused control: the 0.5rem of the scroll margins. */
const CLEARANCE_PX = 8;
/** What holds a focused control that a grown pinned area does not cover: the pinned area itself, a layer over the page. */
// A plain literal: a string built at load time is kept in the bundle of every export.
const OVER_PAGE = '[data-object-page-pinned], dialog, [role=dialog], [popover]';

// SSR: useLayoutEffect warns on the server (React 18).
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * What to pin, in order of preference: the header and the bar, the header alone, the bar alone (0: there is none).
 * The first one within the cap wins. Only sizes decide, never the scroll position. `scroller` is the height the user
 * can see: no more than the window, without the part under the virtual keyboard.
 */
export function pickArrangement(header: number, bar: number, scroller: number): 'both' | 'header' | 'bar' {
  const cap = scroller * PINNED_SHARE;
  if (header > 0 && header + bar <= cap) return 'both';
  return header > 0 && header <= cap ? 'header' : 'bar';
}

/**
 * How the header gives up its subtitle. `subtitle` is its height with the gap above it (0: none), `beside` whether
 * the actions sit beside the title. `away` is what scrolls away, never so much that the actions do not fit in what
 * stays; `room` is the space to add under the subtitle so that, with actions taller than the title and the gap, the
 * whole subtitle still goes behind the title (all but the gap, which the title row covers).
 */
export function headerSplit(
  { title, subtitle, actions, gap }: { title: number; subtitle: number; actions: number; gap: number },
  beside: boolean,
): { away: number; room: number } {
  if (!subtitle || !beside) return { away: subtitle, room: 0 };
  const room = Math.max(0, actions - title - gap);
  return { away: Math.min(subtitle, title + subtitle + room - actions), room };
}

/**
 * The part of the scroller under the virtual keyboard, in px. Read from the visual viewport, not from the height a
 * focused Field publishes: that one goes away between two fields and with the focus, while the keyboard may stay. The
 * viewport's own position is left out, or the answer would depend on a scroll. Zoomed in with two fingers, the visual
 * viewport is smaller for another reason: no keyboard.
 */
function keyboardCover(scroller: HTMLElement, win: Window): number {
  const viewport = win.visualViewport;
  if (viewport?.scale !== 1) return 0;
  return keyboardOverScroller(win.innerHeight - viewport.height, bottomGap(scroller.getBoundingClientRect().bottom, win.innerHeight));
}

/**
 * Whether the scroller is as tall as its content (no height from the parent), so that the document scrolls: asked with
 * one more pixel of content, put back before anything is drawn. Comparing the two heights would not tell it from a
 * scroller with a height whose content fits for now. WebKit keeps the first height of a page without one in a grid: there
 * the answer is no, and the pinned height is published.
 */
function growsWithContent(scroller: HTMLElement): boolean {
  const height = scroller.clientHeight;
  const { paddingBottom } = scroller.style;
  scroller.style.paddingBottom = `calc(${paddingBottom || '0px'} + 1px)`;
  const grows = scroller.clientHeight > height;
  scroller.style.paddingBottom = paddingBottom;
  return grows;
}

const heightOf = (element: Element | null | undefined): number => element?.getBoundingClientRect().height ?? 0;

/**
 * Pins the header (without its subtitle) and the Anchor Bar at the top of the scroller, within 40% of its height that
 * fits in the window, less the virtual keyboard, and publishes the pinned height: as {@link STICKY_OFFSET_VAR} for the
 * scroll margins, and in the returned ref for the jumps and the scroll-spy. The sticking itself is CSS
 * (`object-page-styles.ts`): this hook only measures, at the start and when a size changes, never while scrolling. Only
 * heights are read, and none of them depends on the scroll position. A page hidden at mount measures 0 and is measured
 * again when it is shown.
 *
 * A page taller than the window because its parent gives it no height never sticks: the published height is 0, or a
 * field would be kept clear of a header that is not there, under the keyboard. In any other page the height is published
 * even while the content fits: content that grows can be scrolled in the same commit, before any observer, and changes
 * no size here.
 *
 * The keyboard changes no size here: its opening and closing are the visual viewport's `resize`. It is also measured
 * at once on {@link KEYBOARD_INSET_EVENT}, sent before a synchronous scroll that reads the margins; in the capture
 * phase, so before `use-bottom-gap.ts`, which scrolls on the same event.
 *
 * A pinned area that grows (the keyboard closes, the title wraps while it is typed) must not cover the control in use:
 * all three signals run the same `settle`, which compares with the height of the last `settle`, so it does not matter
 * which one comes first. It scrolls once, by the least that clears the control, and only a control that was clear
 * before: one scrolled away by hand stays where it is. A control taller than the room left moves like any other: a line
 * that ends up past the bottom edge comes back with the next key (the browser follows the caret), one under the header
 * does not, because the browser takes it for visible.
 *
 * `header` is the header, or null when there is none that can be pinned. `version` changes when its parts do.
 */
export function usePinnedArea(
  scrollerRef: RefObject<HTMLElement | null>,
  barRef: RefObject<HTMLElement | null>,
  header: HTMLElement | null,
  version: unknown,
  hasBar: boolean,
  hasSections: boolean,
): RefObject<number> {
  const pinnedHeight = useRef(0);
  // The pinned height the focused control was last checked against (null: never). Kept when the effect runs again.
  const settled = useRef<number | null>(null);
  useIsomorphicLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const bar = hasBar ? barRef.current : null;
    const win = scroller?.ownerDocument.defaultView;
    if (!scroller || !win) return undefined;
    const [identity, actions] = Array.from(header?.children ?? []);
    const [titleRow, subtitle] = Array.from(identity?.children ?? []);
    const set = (name: string, px: number) => (px ? scroller.style.setProperty(name, `${px}px`) : scroller.style.removeProperty(name));
    /** Measures and applies. */
    const measure = () => {
      let headerHeight = 0;
      if (header) {
        const style = getComputedStyle(header);
        // The header's own spacing scale, read from its top padding (1rem): half of it stays pinned, a quarter is the
        // gap above the subtitle.
        const padding = parseFloat(style.paddingTop) || 0;
        const sizes = {
          title: heightOf(titleRow),
          subtitle: subtitle ? heightOf(subtitle) + padding / 4 : 0,
          actions: heightOf(actions),
          gap: padding / 4,
        };
        // Below the title, the actions add their height to the header's; beside it, they do not.
        const content = heightOf(header) - padding - (parseFloat(style.paddingBottom) || 0);
        const beside = content < heightOf(identity) + sizes.actions - 0.5;
        const { away, room } = headerSplit(sizes, beside);
        set(HEADER_AWAY_VAR, away);
        set(HEADER_ROOM_VAR, room);
        // Read after the room is in.
        headerHeight = Math.max(0, heightOf(header) - padding / 2 - away);
      }
      const barHeight = heightOf(bar);
      const arrangement = pickArrangement(headerHeight, barHeight, Math.min(scroller.clientHeight, win.innerHeight) - keyboardCover(scroller, win));
      const barPinned = !!bar && arrangement !== 'header';
      if (arrangement === 'bar') headerHeight = 0;
      header?.toggleAttribute(EDGE_ATTR, hasSections && !barPinned);
      if (headerHeight) header?.setAttribute(PINNED_ATTR, bar && !barPinned ? 'alone' : '');
      else header?.removeAttribute(PINNED_ATTR);
      bar?.toggleAttribute(PINNED_ATTR, barPinned);
      const sticks = scroller.clientHeight <= win.innerHeight || !growsWithContent(scroller);
      pinnedHeight.current = sticks ? headerHeight + (barPinned ? barHeight : 0) : 0;
      set(HEADER_HEIGHT_VAR, headerHeight);
      set(STICKY_OFFSET_VAR, pinnedHeight.current);
    };
    const settle = () => {
      measure();
      // Hidden: nothing is in view, and the scroll position is back with the page.
      if (!scroller.clientHeight) return;
      const before = settled.current ?? Infinity;
      const now = (settled.current = pinnedHeight.current);
      const active = now > before && scroller.ownerDocument.activeElement;
      if (!active || active === scroller || !scroller.contains(active) || scroller.contains(active.closest(OVER_PAGE))) return;
      // A title focused by a jump: the jump and the scroll-spy place it.
      if (active.matches('[tabindex="-1"]')) return;
      const top = active.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (top >= before && top < now) scroller.scrollTop -= now + CLEARANCE_PX - top;
    };
    // Before paint. The control in use is checked by the observer's first call, once the browser has laid the page out
    // and kept the content in place (scroll anchoring).
    measure();
    const viewport = win.visualViewport;
    viewport?.addEventListener('resize', settle);
    scroller.addEventListener(KEYBOARD_INSET_EVENT, settle, true);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle);
    // Not the header: its parts tell, and it grows by the room written here (the observer would report a loop).
    for (const element of [scroller, titleRow, subtitle, actions, bar]) if (element) observer?.observe(element);
    return () => {
      observer?.disconnect();
      viewport?.removeEventListener('resize', settle);
      scroller.removeEventListener(KEYBOARD_INSET_EVENT, settle, true);
      for (const name of [STICKY_OFFSET_VAR, HEADER_HEIGHT_VAR, HEADER_AWAY_VAR, HEADER_ROOM_VAR]) scroller.style.removeProperty(name);
      header?.removeAttribute(PINNED_ATTR);
      header?.removeAttribute(EDGE_ATTR);
    };
  }, [scrollerRef, barRef, header, version, hasBar, hasSections]);
  return pinnedHeight;
}
