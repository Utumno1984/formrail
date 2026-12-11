// Internal: what does not fit on a line goes into a menu (ActionBar, Breadcrumb). The room is the container's, not the
// screen's. No copy of the items: when the split may change, every item is rendered, measured and split again in one
// go before the browser paints (layout effects, `flushSync` in the observer), so no frame shows the items unsplit.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** On the child of the container that holds the trigger of the menu. Every other child is an item, in order. */
export const OVERFLOW_MORE = 'data-rop-overflow-more';
/** On an item of the menu: its index. */
export const OVERFLOW_INDEX = 'data-rop-overflow-index';

export interface OverflowRules {
  /** The items that may go, in groups that go together; the first group goes first. */
  order: readonly (readonly number[])[];
  /** The items in the menu at every width. */
  always?: readonly number[];
  /** At most this many items out of the menu. */
  max?: number;
}

export interface OverflowMeasure {
  /** Width of each item, on one line. */
  widths: readonly number[];
  /** Width of the trigger of the menu. */
  more: number;
  gap: number;
  /** Width of the container's content box. */
  room: number;
}

/** Sub-pixel noise of the measures, in px. */
const TOLERANCE = 0.5;

/** The items that go into the menu: as few groups as it takes for the rest, and the trigger, to fit. */
export function splitToFit({ widths, more, gap, room }: OverflowMeasure, { order, always = [], max = Infinity }: OverflowRules): number[] {
  const inMenu = new Set(always);
  const fits = () => {
    const out = widths.filter((_, index) => !inMenu.has(index));
    const line = inMenu.size > 0 ? [...out, more] : out;
    return out.length <= max && line.reduce((sum, width) => sum + width + gap, -gap) <= room + TOLERANCE;
  };
  for (const group of order) {
    if (fits()) break;
    for (const index of group) inMenu.add(index);
  }
  return [...inMenu].sort((a, b) => a - b);
}

function measure(container: HTMLElement): OverflowMeasure {
  const style = getComputedStyle(container);
  const px = (value: string) => parseFloat(value) || 0;
  const gap = px(style.columnGap);
  const room =
    container.getBoundingClientRect().width -
    [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((sum, value) => sum + px(value), 0);
  // As wide as its content for the time of a read, so that no item is shrunk.
  const own = container.style.width;
  container.style.width = 'max-content';
  let more = 0;
  const widths: number[] = [];
  for (const child of container.children) {
    const { width } = child.getBoundingClientRect();
    if (child.hasAttribute(OVERFLOW_MORE)) more = width;
    else widths.push(width);
  }
  container.style.width = own;
  if (!container.getAttribute('style')) container.removeAttribute('style');
  return { widths, more, gap, room };
}

const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((value, index) => Math.abs(value - b[index]!) <= TOLERANCE);

const FOCUSABLE = 'a[href],button:not(:disabled)';

/**
 * Called while every item is on the page, before `next` goes into the menu: a focus that would be lost goes to the
 * trigger (its item goes into the menu) or back to the line (the trigger, or the item of the menu, goes away), never to
 * `primary`: when no other item takes it, it stays on the line itself.
 */
function keepFocus(container: HTMLElement, menu: HTMLElement | null, next: readonly number[], primary: number): void {
  const active = document.activeElement;
  if (!active || active === document.body) return;
  const items = [...container.children].filter((child) => !child.hasAttribute(OVERFLOW_MORE));
  const trigger = container.querySelector(`[${OVERFLOW_MORE}]`);
  const focusable = (el: Element | null | undefined) => (el?.matches(FOCUSABLE) ? el : el?.querySelector(FOCUSABLE)) as HTMLElement | null | undefined;
  const focus = (el: Element | null | undefined) => focusable(el)?.focus({ preventScroll: true });
  if (trigger?.contains(active) || menu?.contains(active)) {
    const index = active.closest(`[${OVERFLOW_INDEX}]`)?.getAttribute(OVERFLOW_INDEX);
    if (index && !next.includes(Number(index))) focus(items[Number(index)]);
    else if (next.length === 0) {
      const last = items.filter((el, i) => i !== primary && focusable(el)).pop();
      if (last) return focus(last);
      container.tabIndex = -1;
      container.focus({ preventScroll: true });
      container.addEventListener('focusout', () => container.removeAttribute('tabindex'), { once: true });
    }
  } else if (next.some((index) => items[index]?.contains(active))) {
    focus(trigger);
  }
}

export interface MeasuredOverflowOptions extends OverflowRules {
  /** The line: its children are the items, all of them or the ones out of the menu, and the trigger. */
  containerRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  /** How many items there are. A container with another number of children is never split. */
  count: number;
  /** What the widths depend on, as a text: a new one measures again (an array that is new at every render does not). */
  signature: string;
  /** The item that does not get the focus of a trigger that goes away: an Enter would do what nobody asked for. */
  primary?: number;
  /** What goes into the menu before the first measure (on a server). */
  initial?: readonly number[];
  enabled?: boolean;
}

export interface MeasuredOverflow {
  /** The items in the menu. While `measuring`, the ones of the previous split: the menu keeps its content. */
  inMenu: readonly number[];
  /** Render every item and the trigger. Never painted. */
  measuring: boolean;
}

const NONE: readonly number[] = [];

export function useMeasuredOverflow({ containerRef, menuRef, count, signature, initial = NONE, enabled = true, primary = -1, ...rules }: MeasuredOverflowOptions): MeasuredOverflow {
  const key = JSON.stringify([signature, count, rules]);
  // `null`: not mounted yet. `key: null`: to be measured again.
  const [split, setSplit] = useState<{ key: string | null; inMenu: readonly number[] } | null>(null);
  const measuring = enabled && split !== null && split.key !== key;
  const input = useRef({ count, initial, primary, rules });
  input.current = { count, initial, primary, rules };
  /** Measured with every item on the page, and the split that came out of it. */
  const full = useRef<{ measure: OverflowMeasure; inMenu: readonly number[] } | null>(null);
  /** Measured after the split: what a later resize is compared with. */
  const settled = useRef<OverflowMeasure | null>(null);

  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    // Not measured for a while: what comes next is measured like the first time.
    if (!enabled) setSplit(null);
    if (!enabled || !container) return;
    const { count: items, initial: first, primary: main, rules: current } = input.current;
    if (split === null) {
      setSplit({ key: null, inMenu: first });
    } else if (measuring) {
      const all = measure(container);
      const inMenu = all.widths.length === items ? splitToFit(all, current) : NONE;
      keepFocus(container, menuRef.current, inMenu, main);
      full.current = { measure: all, inMenu };
      settled.current = null;
      setSplit({ key, inMenu });
    } else {
      settled.current = measure(container);
    }
  }, [containerRef, menuRef, enabled, split, measuring, key]);

  useResizeAndMutationEffect(() => {
    const container = enabled ? containerRef.current : null;
    if (!container) return undefined;
    return {
      target: container,
      children: true,
      update: () => {
        const before = settled.current;
        if (!before || !full.current) return;
        const now = measure(container);
        settled.current = now;
        // The same widths in the same room, or in a room that calls for the same split: nothing to render. Compared
        // with what the page measured after the split, so a container whose width follows the split ends here too.
        if (sameList(now.widths, before.widths) && Math.abs(now.more - before.more) <= TOLERANCE) {
          if (now.room === before.room) return;
          if (sameList(splitToFit({ ...full.current.measure, room: now.room }, input.current.rules), full.current.inMenu)) return;
        }
        flushSync(() => setSplit((last) => last && { ...last, key: null }));
      },
      cleanup: () => {
        settled.current = null;
      },
    };
  }, [containerRef, enabled]);

  if (!enabled) return { inMenu: NONE, measuring: false };
  return { inMenu: split?.inMenu ?? initial, measuring };
}
