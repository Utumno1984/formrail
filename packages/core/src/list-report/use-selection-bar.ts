import { useCallback, useEffect, useLayoutEffect, useRef, type FocusEvent, type HTMLAttributes, type RefObject } from 'react';
import { setFocusHeir, type Heir } from '../overlay/use-return-focus';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** The element that scrolls `el` up and down: an ancestor, or the page. */
function scrollerOf(el: Element): Element | null {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) return node;
  }
  return document.scrollingElement;
}

/**
 * Scrolls by the least that brings the bottom of `el` back in view: inside the scroll area of the table, that the bar
 * makes shorter, and above the bar, when it is the page that scrolls and the bar is stuck to the bottom of the screen.
 * An element that was out of view before the bar came (more than `slack` below) is left there.
 */
function reveal(el: Element, area: Element, bar: Element, slack = Infinity): void {
  const below = (top: number) => el.getBoundingClientRect().bottom - top;
  const hidden = below(Math.min(area.getBoundingClientRect().bottom, bar.getBoundingClientRect().top));
  if (hidden <= 0 || hidden > slack) return;
  area.scrollTop += Math.max(0, below(area.getBoundingClientRect().bottom));
  const under = below(bar.getBoundingClientRect().top);
  const page = under > 0 ? scrollerOf(area) : null;
  if (page) page.scrollTop += under;
}

/**
 * Where the focus goes when the bar goes away with it: to the first checkbox of the table that is wholly in view, the one
 * of "select all results" before those of the rows; without one (no rows), to the scroll area of the table. Nothing
 * scrolls for it, unless no part of the table is in view.
 */
function focusTargetOf(area: HTMLElement): [HTMLElement, FocusOptions] {
  const { body, documentElement } = area.ownerDocument;
  // The part of the screen the table is seen in.
  let [top, left, bottom, right] = [0, 0, documentElement.clientHeight, documentElement.clientWidth];
  for (let node: Element | null = area; node && node !== body; node = node.parentElement) {
    if (getComputedStyle(node).overflow === 'visible') continue;
    const box = node.getBoundingClientRect();
    top = Math.max(top, box.top);
    left = Math.max(left, box.left);
    bottom = Math.min(bottom, box.bottom);
    right = Math.min(right, box.right);
  }
  const cellOf = (box: Element) => box.closest('th,td')!;
  const boxes = [...area.querySelectorAll<HTMLElement>('th[data-rop-select] input:enabled, tbody td:first-child input[type="checkbox"]')].filter((box) => {
    const rect = cellOf(box).getBoundingClientRect();
    return rect.top >= top - 1 && rect.bottom <= bottom + 1 && rect.left >= left - 1 && rect.right <= right + 1;
  });
  // Nor under what is stuck there: the header of the table, a bar of the page. (While a modal menu closes the page takes no pointer: the whole
  // document is what is found.)
  const bare = boxes.find((box) => {
    const cell = cellOf(box);
    const { left: x, top: y, width } = cell.getBoundingClientRect();
    const hit = area.ownerDocument.elementFromPoint?.(x + width / 2, y + 2);
    return !hit || cell.contains(hit) || hit.contains(cell);
  });
  const target = bare ?? boxes[0];
  return [target ?? area, { preventScroll: !!target || (bottom > top && right > left) }];
}

interface SelectionBarOptions {
  shown: boolean;
  rootRef: RefObject<HTMLElement | null>;
  /** The id of the scroll area of the table. */
  tableId: string;
  /**
   * The bar has a line more than its one (the offered "Select all N results" below 640px): when it takes it, the row
   * just selected stays in view, as when the bar comes.
   */
  grown?: boolean;
}

interface SelectionBar {
  /** The props of the bar. */
  bar: Pick<HTMLAttributes<HTMLElement>, 'onFocus' | 'onBlur'> & { ref: RefObject<HTMLDivElement | null> };
  /** Moves the focus where it goes when the bar goes away with it. */
  focusTable: () => void;
}

/**
 * What a bar that comes and goes below the table needs: the row just selected and the focus stay in view when it comes,
 * a focus moved with the keyboard never ends up under it, and the focus inside it (or in an overlay opened from it) is
 * not lost when it goes.
 */
export function useSelectionBar({ shown, rootRef, tableId, grown = false }: SelectionBarOptions): SelectionBar {
  const ref = useRef<HTMLDivElement | null>(null);
  const wasShown = useRef(shown);
  const wasGrown = useRef(grown);
  // React is not told that an element it removes loses the focus: the one thing that tells a focus lost with the bar from one that left.
  const hasFocus = useRef(false);
  const focusTarget = useCallback((): Heir => {
    const area = rootRef.current?.querySelector<HTMLElement>(`[id="${tableId}"]`);
    return area ? focusTargetOf(area) : [];
  }, [rootRef, tableId]);
  const focusTable = useCallback(() => {
    const [target, options] = focusTarget();
    target?.focus(options);
  }, [focusTarget]);

  useIsomorphicLayoutEffect(() => {
    const before = wasShown.current;
    wasShown.current = shown;
    const grew = grown && !wasGrown.current;
    wasGrown.current = grown;
    const bar = ref.current;
    if (bar) setFocusHeir(bar, focusTarget);
    const area = rootRef.current?.querySelector(`[id="${tableId}"]`);
    if (shown && (!before || grew) && bar && area) {
      const row = (el: Element | null | undefined) => (el && area.contains(el) ? el.closest('tbody tr') : null);
      const selected = area.querySelectorAll('tr[data-selected]');
      // A browser that does not focus a checkbox on a click (Safari): the one row that is selected.
      const el = row(document.activeElement) ?? (selected.length === 1 ? selected[0] : null);
      if (el) reveal(el, area, bar, bar.offsetHeight + el.getBoundingClientRect().height);
    }
    if (!shown && hasFocus.current) {
      hasFocus.current = false;
      const active = document.activeElement;
      if (!active || active === document.body) focusTable();
    }
  }, [shown, grown, rootRef, tableId, focusTarget, focusTable]);

  useEffect(() => {
    const root = rootRef.current;
    if (!shown || !root) return undefined;
    let frame = 0;
    const onFocusIn = ({ target }: globalThis.FocusEvent) => {
      const bar = ref.current;
      const area = root.querySelector(`[id="${tableId}"]`);
      if (!bar || !area || !(target instanceof Element) || target === area || !area.contains(target) || !target.matches(':focus-visible')) return;
      cancelAnimationFrame(frame);
      // Once the browser has done its own scrolling. The line of the focus is the cell's.
      frame = requestAnimationFrame(() => reveal(target.closest('td,th') ?? target, area, bar));
    };
    root.addEventListener('focusin', onFocusIn);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener('focusin', onFocusIn);
    };
  }, [shown, rootRef, tableId]);

  return {
    bar: {
      ref,
      onFocus: () => {
        hasFocus.current = true;
      },
      onBlur: (event: FocusEvent) => {
        // Moving inside the bar is not leaving it.
        hasFocus.current = event.currentTarget.contains(event.relatedTarget);
      },
    },
    focusTable,
  };
}
