import { useCallback, useState, type ReactNode, type RefObject } from 'react';
import { cn } from '../utils/cn';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';
import { scrollFromStart, towardsEndSign } from './rtl-scroll';

// Component classes of styles/controls.css, for the bundle of `ObjectPage`. The positioning box around a horizontally scrolling list: the edge indicators are not children of the list (a
// `role="tablist"` may only own tabs). `isolate`: their sticky-level layer stays local to this box. The box does not
// scroll, so it draws the line under the list (#1188): 2px, as wide as the list whatever is in it and however far it is
// scrolled. Each item draws its own part on the same 2px, and is positioned to be painted over it.
export const SCROLL_EDGES_BOX = 'rop-scroll-edges';
// The list in it. The edge indicators replace the native scrollbar, which would be drawn over the line (and is a second,
// inconsistent affordance). `scroll-padding` keeps an item brought into view by the keyboard clear of the indicator that
// sits over the edge.
export const SCROLL_EDGES_LIST = 'overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden scroll-px-12';

// An edge indicator (styles/controls.css), and its colour under the pointer.
const EDGE = 'rop-scroll-edge rop-hover:text-rop-text';
// Physical gradient direction, chosen from the computed direction (no `[dir=rtl]` selector).
const EDGE_TOWARDS_RIGHT = 'bg-linear-to-r';
const EDGE_TOWARDS_LEFT = 'bg-linear-to-l';
/**
 * Width of an edge indicator (`w-12`) only where nothing is laid out (jsdom). In a browser the
 * scroll step uses the indicator's rendered width instead, so it follows `w-12` / `scroll-px-12`
 * (rem based) under text zoom or a changed root font size.
 */
const EDGE_FALLBACK_PX = 48;
/** Sub-pixel tolerance: a fractional scroll position at either end does not count as hidden content. */
const EDGE_EPSILON = 1;

interface EdgeState {
  /** Items are hidden past the inline start / end of the list. */
  start: boolean;
  end: boolean;
  rtl: boolean;
}

const NO_EDGES: EdgeState = { start: false, end: false, rtl: false };

/**
 * Which sides of a horizontally scrolling list hide content. The distance from the inline start is
 * normalised over the engine's RTL `scrollLeft` convention (negative, reverse or default).
 */
function readEdges(list: HTMLElement): EdgeState {
  const rtl = getComputedStyle(list).direction === 'rtl';
  const max = list.scrollWidth - list.clientWidth;
  if (max <= EDGE_EPSILON) return { start: false, end: false, rtl };
  const offset = scrollFromStart(list, rtl);
  return { start: offset > EDGE_EPSILON, end: offset < max - EDGE_EPSILON, rtl };
}

/**
 * The indicators of the hidden sides of a horizontally scrolling list, to be rendered next to it in a
 * {@link SCROLL_EDGES_BOX}: on each side that hides items, a fade ending in a chevron; a click scrolls one view towards
 * that side. One mechanism for `TabsList` and the Anchor Bar of the Object Page.
 *
 * Tracks the hidden sides: on scroll, on a resize of the list, on a resize, addition or removal of an item (a late web
 * font or a new item changes the content width without changing the list's box), and on a change of direction (`dir`: same sizes, mirrored sides).
 */
export function useScrollEdges(
  list: RefObject<HTMLElement | null>,
  enabled = true,
  dir?: 'ltr' | 'rtl',
): ReactNode {
  const [edges, setEdges] = useState<EdgeState>(NO_EDGES);
  // Re-reads the edges now, not when the `scroll` event arrives (the next frame): after an instant
  // `scrollBy` the indicators match the new position before the click that caused it has returned.
  const refresh = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const next = readEdges(el);
    setEdges((prev) => (prev.start === next.start && prev.end === next.end && prev.rtl === next.rtl ? prev : next));
  }, [list]);
  // `dir` is not read in the body: a change of direction mirrors the sides, so the edges are read again.
  useResizeAndMutationEffect(() => {
    const el = list.current;
    if (!enabled || !el) {
      setEdges(NO_EDGES);
      return undefined;
    }
    // At most one read per frame, taken in the frame callback: it runs after every `scroll` event
    // of that frame, so the last position of a burst is always the one read.
    let frame: number | null = null;
    const onScroll = () => {
      if (typeof requestAnimationFrame === 'undefined') {
        refresh();
        return;
      }
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        refresh();
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    // A change of `dir` mirrors the sides, and not every browser fires `scroll` for it (Firefox does not). Watched in the
    // document and in the list's own `ShadowRoot`: less than `useOverflowEdges` of the List Report walks, for the bundle
    // of `ObjectPage` (a `ShadowRoot` between those two is not watched).
    const dirs = typeof MutationObserver === 'undefined' ? null : new MutationObserver(refresh);
    for (const root of [el.ownerDocument, el.getRootNode()]) dirs?.observe(root, { subtree: true, attributeFilter: ['dir'] });
    return {
      target: el,
      children: true,
      update: refresh,
      cleanup: () => {
        el.removeEventListener('scroll', onScroll);
        dirs?.disconnect();
        if (frame !== null) cancelAnimationFrame(frame);
      },
    };
  }, [list, enabled, dir, refresh]);

  const scrollTowards = (side: 'start' | 'end', indicator: HTMLElement) => {
    const el = list.current;
    if (!el) return;
    // The indicator's rendered width (rem based: it grows with text zoom), not a copy of it in JS.
    const edgeWidth = indicator.offsetWidth || EDGE_FALLBACK_PX;
    // One view minus both indicators, so the item half-hidden under the indicator ends up in clear view.
    const step = Math.max(el.clientWidth - 2 * edgeWidth, edgeWidth);
    // Towards the inline end is +x in LTR; in RTL it depends on the engine's `scrollLeft` convention.
    const sign = (side === 'end' ? 1 : -1) * towardsEndSign(edges.rtl);
    // A `matchMedia` that throws (a restricted embed) must not cost the scroll: smooth, as by default.
    let reduced = false;
    try {
      reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      reduced = false;
    }
    if (typeof el.scrollBy === 'function') el.scrollBy({ left: sign * step, behavior: reduced ? 'auto' : 'smooth' });
    else el.scrollLeft += sign * step;
    // An instant scroll has already moved: update the indicators in this same event (React flushes
    // a discrete event's update synchronously), instead of a frame later with the `scroll` event.
    // Otherwise the indicator that the scroll has just made pointless (the list reached that end)
    // stays on screen for a frame and can take a second click that does nothing. A smooth scroll
    // has barely started: its own `scroll` events update the indicators as it goes.
    if (reduced || typeof el.scrollBy !== 'function') refresh();
  };
  const edge = (side: 'start' | 'end') => {
    // The start indicator fades towards the inline end, and vice versa.
    const towardsRight = (side === 'start') !== edges.rtl;
    return (
      <div
        aria-hidden="true"
        data-rop-tabs-edge={side}
        // A press must not take the focus from the item that has it (the div is not focusable, but
        // a mousedown on it would still move the focus away from it).
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => scrollTowards(side, event.currentTarget)}
        className={cn(EDGE, side === 'start' ? 'start-0 justify-start' : 'end-0 justify-end', towardsRight ? EDGE_TOWARDS_RIGHT : EDGE_TOWARDS_LEFT)}
      >
        <svg
          viewBox="0 0 16 16"
          className="mx-1 size-4 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          focusable="false"
        >
          {/* Points at the hidden items: left for start in LTR, right for end in LTR, mirrored in RTL. */}
          <path d={towardsRight ? 'M10 3 5 8l5 5' : 'm6 3 5 5-5 5'} />
        </svg>
      </div>
    );
  };
  return (
    <>
      {edges.start ? edge('start') : null}
      {edges.end ? edge('end') : null}
    </>
  );
}
