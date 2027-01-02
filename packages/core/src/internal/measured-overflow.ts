// Internal: what does not fit on a line goes into a menu (ActionBar, Breadcrumb). The room is the container's, not the
// screen's. No copy of the items: when the split may change, every item is rendered, measured and split again in one
// go before the browser paints (layout effects, `flushSync` in the observer), so no frame shows the items unsplit.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** On the child of the container that holds the trigger of the menu. Every other child is an item, in order. */
export const OVERFLOW_MORE = 'data-rop-overflow-more';
/** On an item of the menu: its index. */
export const OVERFLOW_INDEX = 'data-rop-overflow-index';

/** The least room the line can do with: a length, on the element of `leastRef`, or where `onMeasure` writes it. Zero on the line while it is measured, so that styles that follow it cannot change the measure. */
export const LEAST_ROOM = '--rop-overflow-least';
/** How the items break their words, for styles that let them: on the line while its least width is measured, when none is to be broken. */
const WRAP = '--rop-overflow-wrap';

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

/** Every split the rules allow, one group more in the menu each time, and how wide its line is. Never empty. */
function splitsOf({ widths, more, gap }: Omit<OverflowMeasure, 'room'>, { order, always = [], max = Infinity }: OverflowRules) {
  const inMenu = new Set(always);
  const splits = [[], ...order].map((group: readonly number[]) => {
    for (const index of group) inMenu.add(index);
    const out = widths.filter((_, index) => !inMenu.has(index));
    const line = inMenu.size > 0 ? [...out, more] : out;
    return { inMenu: [...inMenu].sort((a, b) => a - b), out: out.length, width: line.reduce((sum, width) => sum + width + gap, -gap) };
  });
  return splits.filter(({ out }, index) => out <= max || index === splits.length - 1);
}

/** The items that go into the menu, `least` or more: as few groups as it takes for the rest, and the trigger, to fit. */
export function splitToFit({ room, ...measure }: OverflowMeasure, rules: OverflowRules, least = 0): number[] {
  const splits = splitsOf(measure, rules);
  return (splits.find(({ inMenu, width }) => inMenu.length >= least && width <= room + TOLERANCE) ?? splits.at(-1)!).inMenu;
}

/**
 * The same with `slack`: an item is on the line only with that much room to spare, unless it was there `before`, so that
 * a room that changes by less (a scrollbar that comes and goes) never sends the split back and forth. The split before
 * counts only while its line fits. With none, the room to spare is asked for as well: a new page is split like one that
 * got to its width from a narrower one; one that got there from a wider one can have an item more on the line.
 */
export function splitWithSlack(measure: OverflowMeasure, rules: OverflowRules, slack: number, before?: readonly number[]): readonly number[] {
  const wary = splitToFit({ ...measure, room: measure.room - slack }, rules);
  return !before || wary.length <= before.length ? wary : splitToFit(measure, rules, before.length);
}

/**
 * The least room the line can do with: its narrowest split. It depends on the widths of the items alone, never on the
 * room there is, so a layout that follows it cannot go back and forth.
 */
export function leastRoom(measure: Omit<OverflowMeasure, 'room'>, rules: OverflowRules): number {
  return Math.min(...splitsOf(measure, rules).map(({ width }) => width));
}

/** How wide each item and the trigger are while the line is as wide as its content: on one line, or (`min-content`) as its longest word. */
function itemsOf(container: HTMLElement, width: 'max-content' | 'min-content', given: boolean): Pick<OverflowMeasure, 'widths' | 'more'> {
  // For the time of a read, so that no item is shrunk.
  const { style } = container;
  const own = style.width;
  style.width = width;
  // One that is always as wide as its content can be made to shrink to the row it is in: not now.
  if (given) {
    style.setProperty('flex-shrink', '0', 'important');
    style.setProperty('flex-wrap', 'nowrap', 'important');
    style.setProperty(LEAST_ROOM, '0px');
    style.setProperty(WRAP, 'break-word');
  }
  let more = 0;
  const widths: number[] = [];
  for (const child of container.children) {
    const box = child.getBoundingClientRect();
    if (child.hasAttribute(OVERFLOW_MORE)) more = box.width;
    else widths.push(box.width);
  }
  style.width = own;
  if (given) for (const name of ['flex-shrink', 'flex-wrap', LEAST_ROOM, WRAP]) style.removeProperty(name);
  if (!container.getAttribute('style')) container.removeAttribute('style');
  return { widths, more };
}

function measure(container: HTMLElement, given?: Element | null): OverflowMeasure {
  const style = getComputedStyle(container);
  const px = (value: string) => parseFloat(value) || 0;
  const gap = px(style.columnGap);
  const room =
    given?.getBoundingClientRect().width ??
    container.getBoundingClientRect().width -
      [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth].reduce((sum, value) => sum + px(value), 0);
  return { ...itemsOf(container, 'max-content', !!given), gap, room };
}

/**
 * The least room of the line as it is, whatever could still leave it: with one item, its longest word and the trigger;
 * with more, their natural width, as they go on more rows before a label wraps.
 */
const leastOf = (container: HTMLElement, line: OverflowMeasure, given: boolean) =>
  lengthOf(line.widths.length > 1 ? line : { ...itemsOf(container, 'min-content', given), gap: line.gap });

/** The items on the line and the trigger, if there, one after the other. */
const lengthOf = ({ widths, more, gap }: Omit<OverflowMeasure, 'room'>) => (more ? [...widths, more] : widths).reduce((sum, width) => sum + width + gap, -gap);

const sameList = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((value, index) => Math.abs(value - b[index]!) <= TOLERANCE);

const FOCUSABLE = 'a[href],button:not(:disabled)';
const focusable = (el: Element | null | undefined) => (el?.matches(FOCUSABLE) ? el : el?.querySelector(FOCUSABLE)) as HTMLElement | null | undefined;

/**
 * Who gets the focus of a trigger that is gone: the Tab stop of the line, else its last item that takes the focus, never
 * `primary` (its index among the items on the line): an Enter would do what nobody asked for. With no such item, the line
 * itself, which takes the focus from now until it loses it: focus it at once.
 */
export function heirOfTrigger(line: HTMLElement, primary: number): HTMLElement {
  const others = [...line.children].filter((child) => !child.hasAttribute(OVERFLOW_MORE)).flatMap((el, index) => (index === primary ? [] : (focusable(el) ?? [])));
  const heir = others.find((el) => el.getAttribute('tabindex') === '0') ?? others.pop();
  if (heir) return heir;
  const reset = (event?: FocusEvent) => {
    // The element that loses the focus to the line: Firefox gives none to a line that stops being focusable meanwhile.
    if (event?.relatedTarget === line) return;
    line.removeAttribute('tabindex');
    line.removeEventListener('focusout', reset);
  };
  line.tabIndex = -1;
  line.addEventListener('focusout', reset);
  // Not focused after all: a line that is hidden.
  queueMicrotask(() => document.activeElement !== line && reset());
  return line;
}

/**
 * Called while every item is on the page, before `next` goes into the menu: a focus that would be lost goes to the
 * trigger (its item goes into the menu) or back to the line (the trigger, or the item of the menu, goes away: see
 * `heirOfTrigger`).
 *
 * The focus moves at once. With nothing left in the menu the move is also returned, to be made again if the focus is on
 * nothing when the menu is gone: a menu that is a panel has a focus trap, which takes back a focus that moves out of it.
 * A focus that is already on nothing waits for that: the trap would give it to a menu whose item is gone, which fails.
 */
function keepFocus(container: HTMLElement, menu: HTMLElement | null, next: readonly number[], primary: number): (() => void) | undefined {
  const active = document.activeElement;
  // An open menu has the focus: on nothing, it was on an item that is gone (fewer items).
  const lost = !active || active === document.body;
  if (lost && !menu) return undefined;
  const items = [...container.children].filter((child) => !child.hasAttribute(OVERFLOW_MORE));
  const trigger = container.querySelector(`[${OVERFLOW_MORE}]`);
  const focus = (el: Element | null | undefined) => () => focusable(el)?.focus({ preventScroll: true });
  let move: (() => void) | undefined;
  if (lost || trigger?.contains(active) || menu?.contains(active)) {
    const index = active?.closest(`[${OVERFLOW_INDEX}]`)?.getAttribute(OVERFLOW_INDEX);
    if (index && !next.includes(Number(index))) move = focus(items[Number(index)]);
    else if (next.length === 0) {
      const heir = heirOfTrigger(container, primary);
      // The line takes the focus only right after it is asked.
      move = () => (heir === container ? heirOfTrigger(container, primary) : heir).focus({ preventScroll: true });
    }
  } else if (next.some((index) => items[index]?.contains(active))) {
    move = focus(trigger);
  }
  if (!lost) move?.();
  return next.length === 0 ? move : undefined;
}

export interface MeasuredOverflowOptions extends OverflowRules {
  /** The line: its children are the items, all of them or the ones out of the menu, and the trigger. */
  containerRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  /** An element around the line: it gets the least room the line can do with (`LEAST_ROOM`), before the line is split. */
  leastRef?: RefObject<HTMLElement | null>;
  /** How many items there are. A container with another number of children is never split. */
  count: number;
  /** What the widths depend on, as a text: a new one measures again (an array that is new at every render does not). */
  signature: string;
  /** The item that does not get the focus of a trigger that goes away: an Enter would do what nobody asked for. */
  primary?: number;
  /**
   * The element whose width is the room of the line, instead of the container's: for a container as wide as its content.
   * Looked up from the container once, when the line is mounted: it has to be there as long as the line is. It has to
   * be higher in the page than the container (fewer ancestors): a split made in answer to the resize of a sibling is
   * reported by the browser as a "ResizeObserver loop" error. With `null`, the container's.
   */
  roomOf?: (container: HTMLElement) => Element | null;
  /**
   * Told after every split, and while it is `frozen` when an item changes: the last measure with all the items on the page,
   * the same for the same items, whatever the room; `least`, the least room of the line as it is now (see `leastOf`); and
   * `line`, how wide that line is when no label wraps.
   */
  onMeasure?: (measure: OverflowMeasure, least: number, line: number) => void;
  /** Room to spare, in px, for an item to come back to the line (see `splitWithSlack`). */
  slack?: number;
  /** What goes into the menu before the first measure (on a server). */
  initial?: readonly number[];
  enabled?: boolean;
  /** The split is kept, whatever changes, until it is `false` again: what changed meanwhile counts then. */
  frozen?: boolean;
}

export interface MeasuredOverflow {
  /** The items in the menu. While `measuring`, the ones of the previous split: the menu keeps its content. */
  inMenu: readonly number[];
  /** Render every item and the trigger. Never painted. */
  measuring: boolean;
}

const NONE: readonly number[] = [];

export function useMeasuredOverflow({ containerRef, menuRef, leastRef, count, signature, initial = NONE, enabled = true, primary = -1, roomOf, onMeasure, slack = 0, frozen = false, ...rules }: MeasuredOverflowOptions): MeasuredOverflow {
  const key = JSON.stringify([signature, count, rules]);
  // `null`: not mounted yet. `key: null`: to be measured again.
  const [split, setSplit] = useState<{ key: string | null; inMenu: readonly number[] } | null>(null);
  const measuring = enabled && !frozen && split !== null && split.key !== key;
  const input = useRef({ count, initial, primary, roomOf, onMeasure, slack, frozen, rules });
  input.current = { count, initial, primary, roomOf, onMeasure, slack, frozen, rules };
  const given = useRef<Element | null | undefined>(null);
  /** Measured with every item on the page, and the split that came out of it. */
  const full = useRef<{ key: string; measure: OverflowMeasure; inMenu: readonly number[] } | null>(null);
  /** Measured after the split: what a later resize is compared with. */
  const settled = useRef<OverflowMeasure | null>(null);
  /** Gives the focus back to the line, for when the menu is gone (see `keepFocus`). */
  const refocus = useRef<(() => void) | undefined>(undefined);

  useIsomorphicLayoutEffect(() => {
    const container = containerRef.current;
    // Not measured for a while: what comes next is measured like the first time.
    if (!enabled) setSplit(null);
    if (!enabled || !container) return;
    const { count: items, initial: first, primary: main, slack: spare, rules: current } = input.current;
    const tell = (line: OverflowMeasure) => full.current && input.current.onMeasure?.(full.current.measure, leastOf(container, line, !!given.current), lengthOf(line));
    if (input.current.frozen) {
      // The items on the line can change all the same. Not what a resize is compared with: one that came meanwhile counts later.
      tell(measure(container, given.current));
    } else if (split === null) {
      setSplit({ key: null, inMenu: first });
    } else if (measuring) {
      let all = measure(container, given.current);
      if (leastRef?.current) {
        leastRef.current.style.setProperty(LEAST_ROOM, `${leastRoom(all, current)}px`);
        // The room can follow it.
        all = measure(container, given.current);
      }
      const before = full.current?.key === key ? full.current.inMenu : undefined;
      const inMenu = all.widths.length === items ? splitWithSlack(all, current, spare, before) : NONE;
      refocus.current = keepFocus(container, menuRef.current, inMenu, main);
      full.current = { key, measure: all, inMenu };
      settled.current = null;
      setSplit({ key, inMenu });
    } else {
      // Not when something else took it in the meantime. Once only: React runs this again, with no new measure, when
      // hidden content is shown again (Suspense, Activity).
      if (document.activeElement === document.body) refocus.current?.();
      refocus.current = undefined;
      settled.current = measure(container, given.current);
      tell(settled.current);
    }
  }, [containerRef, menuRef, leastRef, enabled, split, measuring, key]);

  const update = useCallback(() => {
    const container = containerRef.current;
    const before = settled.current;
    const last = full.current;
    if (!before || !last || !container) return;
    const now = measure(container, given.current);
    const { slack: spare, rules: current } = input.current;
    // Off the page: with `slack` a split made for no room would outlast it.
    if (spare > 0 && now.room <= 0) return;
    settled.current = now;
    // The same widths in the same room, or in a room that calls for the same split: nothing to render. Compared
    // with what the page measured after the split, so a container whose width follows the split ends here too.
    if (sameList(now.widths, before.widths) && Math.abs(now.more - before.more) <= TOLERANCE) {
      if (now.room === before.room) return;
      if (sameList(splitWithSlack({ ...last.measure, room: now.room }, current, spare, last.inMenu), last.inMenu)) return;
    }
    flushSync(() => setSplit((held) => held && { ...held, key: null }));
  }, [containerRef]);

  useResizeAndMutationEffect(() => {
    const container = enabled ? containerRef.current : null;
    if (!container) return undefined;
    given.current = input.current.roomOf?.(container);
    return {
      target: container,
      children: true,
      update,
      cleanup: () => {
        settled.current = null;
      },
    };
  }, [containerRef, enabled, update]);
  useResizeAndMutationEffect(() => (enabled && given.current ? { target: given.current, update } : undefined), [enabled, update]);

  if (!enabled) return { inMenu: NONE, measuring: false };
  return { inMenu: split?.inMenu ?? initial, measuring };
}
