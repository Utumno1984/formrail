import { useEffect, useLayoutEffect, useRef, type FocusEvent, type HTMLAttributes, type RefObject } from 'react';
import { setFocusHeir } from '../overlay/use-return-focus';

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

interface SelectionBarOptions {
  shown: boolean;
  rootRef: RefObject<HTMLElement | null>;
  /** The id of the scroll area of the table. */
  tableId: string;
  /** Where the focus goes when the bar goes away with it. */
  focusTarget: () => HTMLElement | null | undefined;
}

/**
 * What a bar that comes and goes below the table needs: the row just selected and the focus stay in view when it comes,
 * a focus moved with the keyboard never ends up under it, and the focus inside it is not lost when it goes. Returns the
 * props of the bar.
 */
export function useSelectionBar({ shown, rootRef, tableId, focusTarget }: SelectionBarOptions): Pick<HTMLAttributes<HTMLElement>, 'onFocus' | 'onBlur'> & { ref: RefObject<HTMLDivElement | null> } {
  const ref = useRef<HTMLDivElement | null>(null);
  const wasShown = useRef(shown);
  // React is not told that an element it removes loses the focus: the one thing that tells a focus lost with the bar from one that left.
  const hasFocus = useRef(false);
  const latest = useRef(focusTarget);
  latest.current = focusTarget;

  useIsomorphicLayoutEffect(() => {
    const before = wasShown.current;
    wasShown.current = shown;
    const bar = ref.current;
    if (bar) setFocusHeir(bar, () => latest.current());
    const area = rootRef.current?.querySelector(`[id="${tableId}"]`);
    if (shown && !before && bar && area) {
      const row = (el: Element | null | undefined) => (el && area.contains(el) ? el.closest('tbody tr') : null);
      const selected = area.querySelectorAll('tr[data-selected]');
      // A browser that does not focus a checkbox on a click (Safari): the one row that is selected.
      const el = row(document.activeElement) ?? (selected.length === 1 ? selected[0] : null);
      if (el) reveal(el, area, bar, bar.offsetHeight + el.getBoundingClientRect().height);
    }
    if (!shown && hasFocus.current) {
      hasFocus.current = false;
      const active = document.activeElement;
      if (!active || active === document.body) latest.current()?.focus();
    }
  }, [shown, rootRef, tableId]);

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
    ref,
    onFocus: () => {
      hasFocus.current = true;
    },
    onBlur: (event: FocusEvent) => {
      // Moving inside the bar is not leaving it.
      hasFocus.current = event.currentTarget.contains(event.relatedTarget);
    },
  };
}
