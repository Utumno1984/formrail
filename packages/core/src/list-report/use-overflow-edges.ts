import type { RefObject } from 'react';
import { scrollFromStart } from '../internal/rtl-scroll';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';
import { overflowEdges } from './overflow-edges';

/** Attributes set on the scroll container while content is hidden past that inline edge. */
export const OVERFLOW_START_ATTR = 'data-rop-overflow-start';
export const OVERFLOW_END_ATTR = 'data-rop-overflow-end';

/**
 * Attribute set on the scroll container while the room of its vertical scrollbar is kept: its height is bounded (a
 * `max-height` in px, room to spare, or rows scrolled), so a scrollbar can come and go, and scrollbars take space. A
 * table in the flow of the page is as tall as its rows, never scrolls vertically, and keeps its whole width.
 */
export const SCROLLBAR_ROOM_ATTR = 'data-rop-scrollbar-room';

/**
 * Whether a scrollbar takes space from its box. Asked to the browser, because `scrollbar-gutter` alone does not tell:
 * Chromium with its scrollbars hidden (`--hide-scrollbars`, the default of headless runs) still reserves the width of
 * one, and every table would be narrower by a scrollbar that never shows.
 */
function scrollbarsTakeSpace(doc: Document): boolean {
  const probe = doc.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;width:100px;height:100px;overflow-y:scroll';
  doc.body.append(probe);
  const takes = probe.offsetWidth > probe.clientWidth;
  probe.remove();
  return takes;
}

/**
 * Where the edge layer must draw its shades, in px, or `null` when nothing overflows sideways (no
 * layer at all). `height` is the scrollport's (`clientHeight`), or the table's when the table is
 * shorter than the scrollport: the shades end where the last row ends and never cover the empty room
 * below it. `bottom` is how far the shades are moved down from the layer, which sits right after the
 * table (always 0 now: kept so the layer's custom property stays one place to tune). Nothing about the direction: the shades
 * follow the resolved direction in CSS alone (see `edgeShadowStartClass`): the geometry itself holds
 * nothing about it. (A `dir` changed after the mount still measures once, in `useOverflowEdges`: Firefox
 * moves `scrollLeft` back to the start without a `scroll` event, and which shade shows depends on it.)
 */
export interface OverflowEdgesGeometry {
  height: number;
  bottom: number;
}

export interface OverflowEdgesSink {
  setGeometry: (geometry: OverflowEdgesGeometry | null) => void;
}

/**
 * The host of a `ShadowRoot`, or `null` for any other node. Not `instanceof ShadowRoot`: that fails for a
 * node of another realm (an iframe's document, the library loaded in the parent window), and throws
 * where the global is missing.
 */
function hostOf(node: Node): Element | null {
  return node.nodeType === 11 && 'host' in node ? (node as ShadowRoot).host : null;
}

/**
 * Whether `node` is `el` or one of its ancestors, the ones across `ShadowRoot` boundaries: the DOM-tree parents, and
 * at a `ShadowRoot` the host. Not the flat tree: a `slot` is not an ancestor of what it displays.
 */
function isAncestorOrSelf(node: Node, el: Element): boolean {
  for (let n: Node | null = el; n; n = hostOf(n) ?? n.parentNode) {
    if (n === node) return true;
  }
  return false;
}

/**
 * Tracks which inline edges of the List Report's scroll container hide columns, and whether the room of
 * its vertical scrollbar is kept ({@link SCROLLBAR_ROOM_ATTR}). The state of the edges is written
 * on the container itself, as `data-rop-overflow-start` / `data-rop-overflow-end` (present or absent),
 * straight to the DOM: a scroll never renders anything, and an attribute is touched only when its
 * boolean changes. The geometry of the shades goes to `sink` (the edge layer's handle), only when the
 * container or the table is resized.
 *
 * Measured on the client only, in a layout effect (before the first paint) and then on every resize
 * of the container or of the table (columns, rows, a rotated tablet, a panel resized, a tab shown after
 * `display: none`), on every horizontal scroll (touch inertia and keyboard scrolling included: the
 * last `scroll` event gives the final state) and on every change of a `dir` attribute on the container
 * or on one of its ancestors. A vertical scroll returns at once.
 *
 * Why `dir` needs an observer: a change of direction moves the scroll position back to the inline
 * start of the new direction, and not every browser says so. Chromium fires a `scroll` event; Firefox
 * does not, and the attributes would keep the old state until the next scroll (a start shade over no
 * hidden column). The observer watches the `dir` attribute in the whole document (and in every
 * `ShadowRoot` the container is nested in, outwards to the document) and measures again only when it
 * changes on the container or on one of its ancestors, walked up through the hosts of `ShadowRoot`s: a `dir`
 * changed on a sibling or in another branch measures nothing, however many tables are mounted.
 * Limit: the ancestors are those of the DOM tree (`parentNode`, then the `host` of a `ShadowRoot`), not
 * of the flat tree. A container slotted into a host whose `ShadowRoot` sets `dir` on the `slot` or above
 * it is not seen (the `dir` of the host and of its light-DOM ancestors is).
 * Limit: the roots to observe are computed at the mount: a table moved into another `ShadowRoot` with
 * no unmount does not see the `dir` attributes of the new one (it does see the document's).
 * Limit: a direction changed through the CSS `direction` property alone (a class, a style sheet), with
 * no `dir` attribute changing, fires nothing an observer can see at a low cost; it is measured at the
 * next scroll or resize. The shades are still drawn on the correct sides (CSS alone, see
 * `edgeShadowStartClass`); only which of them shows can be stale.
 */
export function useOverflowEdges(containerRef: RefObject<HTMLElement | null>, sinkRef: RefObject<OverflowEdgesSink | null>): void {
  useResizeAndMutationEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    let start = false;
    let end = false;
    let overflow = false;
    let lastLeft: number | undefined;
    let geometry: OverflowEdgesGeometry | null = null;

    const measureGeometry = (): OverflowEdgesGeometry | null => {
      if (!overflow) return null;
      const height = el.clientHeight;
      const table = el.querySelector(':scope > table');
      const tableHeight = table ? table.getBoundingClientRect().height : height;
      // The shades are as tall as the table when it is shorter than the scrollport (they end where the
      // last row ends) and as tall as the scrollport otherwise. Floored: they must never reach past the
      // scrollport and make it scroll.
      return { height: Math.min(height, Math.floor(tableHeight)), bottom: 0 };
    };
    const publish = (next: OverflowEdgesGeometry | null) => {
      if (next === geometry || (next && geometry && next.height === geometry.height && next.bottom === geometry.bottom)) return;
      geometry = next;
      sinkRef.current?.setGeometry(next);
    };
    const measure = (resized: boolean) => {
      // The direction only says how to read `scrollLeft` (negative in rtl), not where the shades go (CSS).
      // A change of direction after the mount is measured by the `dir` observer below.
      const rtl = getComputedStyle(el).direction === 'rtl';
      const edges = overflowEdges(scrollFromStart(el, rtl), el.scrollWidth, el.clientWidth);
      if (edges.start !== start) {
        start = edges.start;
        el.toggleAttribute(OVERFLOW_START_ATTR, start);
      }
      if (edges.end !== end) {
        end = edges.end;
        el.toggleAttribute(OVERFLOW_END_ATTR, end);
      }
      const overflowChanged = edges.overflow !== overflow;
      overflow = edges.overflow;
      if (resized || overflowChanged) publish(measureGeometry());
    };
    const onScroll = () => {
      const left = el.scrollLeft;
      if (left === lastLeft) return;
      lastLeft = left;
      measure(false);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    // A `dir` changed on the container or on an ancestor (one inside the container cannot change its
    // direction). Firefox moves `scrollLeft` back to the start with no `scroll` event: read it here.
    const dirs =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver((records) => {
            if (!records.some((r) => isAncestorOrSelf(r.target, el))) return;
            lastLeft = el.scrollLeft;
            measure(false);
          });
    if (dirs) {
      const options: MutationObserverInit = { attributes: true, attributeFilter: ['dir'], subtree: true };
      dirs.observe(el.ownerDocument.documentElement, options);
      // A `ShadowRoot` is not in the document's subtree: its own `dir` attributes are watched there, in
      // every one the container is nested in (the host of one is in the next one out).
      for (let root: Node = el.getRootNode(), host = hostOf(root); host; root = host.getRootNode(), host = hostOf(root)) {
        dirs.observe(root, options);
      }
    }
    // Layout heights, not rectangles: a container that enters with a scale would look bounded. A `max-height` in % is
    // left to the heights: it bounds nothing in a parent without a height.
    const isBounded = () => {
      const table = el.querySelector<HTMLElement>(':scope > table');
      return table !== null && (Math.abs(el.clientHeight - table.offsetHeight) > 1 || getComputedStyle(el).maxHeight.endsWith('px'));
    };
    let takesSpace: boolean | undefined;
    return {
      target: el,
      // The table is a child: its box changes with the columns and the rows.
      children: true,
      update: () => {
        el.toggleAttribute(SCROLLBAR_ROOM_ATTR, isBounded() && (takesSpace ??= scrollbarsTakeSpace(el.ownerDocument)));
        lastLeft = el.scrollLeft;
        measure(true);
      },
      cleanup: () => {
        el.removeEventListener('scroll', onScroll);
        dirs?.disconnect();
        el.removeAttribute(OVERFLOW_START_ATTR);
        el.removeAttribute(OVERFLOW_END_ATTR);
        el.removeAttribute(SCROLLBAR_ROOM_ATTR);
      },
    };
  }, [containerRef, sinkRef]);
}
