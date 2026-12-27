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
/** On a header too tall for the cap while its condensed form, one row, is shown. */
export const CONDENSED_ATTR = 'data-object-page-condensed';
/** Written on such a header (read by nothing else): its natural height, which it keeps in the flow while condensed. */
export const RESERVED_VAR = '--rop-object-page-header-reserved';
/** Written on such a header: the height of the one row. */
export const ROW_VAR = '--rop-object-page-header-row';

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
 * What to pin, in order of preference: the header and the bar, the condensed header and the bar, the header alone, the
 * condensed header alone, the bar alone (0: there is none). The first one within the cap wins. Only sizes decide, never
 * the scroll position. `scroller` is the height the user can see: no more than the window, without the part under the
 * virtual keyboard. `condensed` is the height of the condensed header (left out: not measured, it is not an option).
 */
export function pickArrangement(
  header: number,
  bar: number,
  scroller: number,
  condensed = Infinity,
): 'both' | 'condensed-both' | 'header' | 'condensed' | 'bar' {
  const cap = scroller * PINNED_SHARE;
  if (header <= 0) return 'bar';
  if (header + bar <= cap) return 'both';
  if (condensed + bar <= cap) return 'condensed-both';
  if (header <= cap) return 'header';
  return condensed <= cap ? 'condensed' : 'bar';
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
 * all these signals run the same `settle`, which compares with the height of the last `settle`, so it does not matter
 * which one comes first. It scrolls once, by the least that clears the control, and only a control that was clear
 * before: one scrolled away by hand stays where it is. A control taller than the room left moves like any other: a line
 * that ends up past the bottom edge comes back with the next key (the browser follows the caret), one under the header
 * does not, because the browser takes it for visible.
 *
 * A header too tall for the cap is pinned condensed: one row ({@link CONDENSED_ATTR}), which takes the place of the
 * natural header as soon as the title has scrolled out of view. The published height is that of the row from the start,
 * and the header keeps its natural height in the flow: the switch changes one attribute on the header and nothing else,
 * so the content does not move and no margin is computed again. An `IntersectionObserver` tells when.
 * The box it watches is the same in both forms, so the switch cannot undo itself. In that form the parts have a fixed
 * size, so a longer label or title changes none: a `MutationObserver` on the content of the header (typing in the rest of
 * the page does not reach it) has both forms measured again.
 *
 * The form that is not on screen is measured on a hidden copy of the header, there only for the time of the measure. The
 * header itself never changes form to be measured: a row that stops scrolling, even for an instant that is never drawn,
 * ends the gesture of who is scrolling it. A measure writes only what has changed, so one that finds the same sizes
 * leaves the header as it is.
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
    const actions = header?.children[1];
    const set = (name: string, px: number, target: HTMLElement = scroller) => {
      const value = px ? `${px}px` : '';
      // Every element of the page inherits those of the scroller: written only when they change.
      if (target.style.getPropertyValue(name) !== value) target.style.setProperty(name, value);
    };
    /** A hidden copy of the header, in its natural form and as wide, to be removed with its parent. */
    const copyOf = (source: HTMLElement) => {
      // In a form of its own: a checked radio button in the copy would clear the one it is a copy of.
      const form = document.createElement('form');
      form.className = 'invisible absolute';
      const copy = source.cloneNode(true) as HTMLElement;
      copy.removeAttribute(CONDENSED_ATTR);
      copy.style.removeProperty(ROW_VAR);
      copy.style.width = getComputedStyle(source).width;
      return scroller.appendChild(form).appendChild(copy);
    };
    /** Where the row of actions was when the focused action was last brought into view. */
    let left = 0;
    /**
     * The focused action is whole in the row of actions, which scrolls sideways (4px of padding for the focus line): when
     * the focus arrives or the form changes (`always`), and after a measure unless the row has been moved by hand since.
     */
    const reveal = (always?: unknown) => {
      const active = scroller.ownerDocument.activeElement;
      if (!active || active === actions || !actions?.contains(active) || !header?.hasAttribute(CONDENSED_ATTR)) return;
      if (!always && actions.scrollLeft !== left) return;
      const box = active.getBoundingClientRect();
      const row = actions.getBoundingClientRect();
      if (box.left < row.left + 4) actions.scrollLeft += box.left - row.left - 4;
      // One wider than the row shows its start.
      else if (box.right > row.right - 4) actions.scrollLeft += Math.min(box.right - row.right, box.left - row.left - 8) + 4;
      left = actions.scrollLeft;
    };
    /** The header is condensed while its bottom edge is less than this below the scroller's top (0: never). */
    let strip = 0;
    let switcher: IntersectionObserver | null = null;
    /** Measures and applies. */
    const measure = (first?: boolean) => {
      let headerHeight = 0;
      let reserved = 0;
      let row = 0;
      let away = 0;
      let below = 0;
      const barHeight = heightOf(bar);
      const visible = Math.min(scroller.clientHeight, win.innerHeight) - keyboardCover(scroller, win);
      let arrangement: ReturnType<typeof pickArrangement> = 'bar';
      if (header) {
        let form = header.hasAttribute(CONDENSED_ATTR) ? copyOf(header) : header;
        const [identity, buttons] = Array.from(form.children);
        const [titleRow, subtitle] = Array.from(identity?.children ?? []);
        const style = getComputedStyle(form);
        // The header's own spacing scale, read from its top padding (1rem): half of it stays pinned, a quarter is the
        // gap above the subtitle.
        const padding = parseFloat(style.paddingTop) || 0;
        const sizes = {
          title: heightOf(titleRow),
          subtitle: subtitle ? heightOf(subtitle) + padding / 4 : 0,
          actions: heightOf(buttons),
          gap: padding / 4,
        };
        // Below the title, the actions add their height to the header's; beside it, they do not.
        const content = heightOf(form) - padding - (parseFloat(style.paddingBottom) || 0);
        const split = headerSplit(sizes, content < heightOf(identity) + sizes.actions - 0.5);
        away = split.away;
        set(HEADER_ROOM_VAR, split.room);
        // Read after the room is in.
        const natural = heightOf(form);
        headerHeight = Math.max(0, natural - padding / 2 - away);
        arrangement = pickArrangement(headerHeight, barHeight, visible);
        if (headerHeight && arrangement !== 'both') {
          // What the header still has under the last line of its title when that leaves the view (the title has half the
          // padding of its own, for its focus line).
          below = natural - padding - heightOf(identity) + (sizes.title - heightOf(titleRow?.firstElementChild) + padding / 2);
          // The value `height` needs, whatever the box-sizing of the application and a border it may give to the header.
          reserved = parseFloat(style.height) || natural;
          if (form === header) form = copyOf(header);
          // Not the value of the one on screen: here the status is never hidden, so the row has room for it when it shows.
          form.setAttribute(CONDENSED_ATTR, 'copy');
          // The row of actions has half the padding of its own, for the focus lines.
          row = Math.max(heightOf(form.children[0]?.children[0]), heightOf(form.children[1]) - padding / 2);
          // Between half the padding above and as much below.
          arrangement = pickArrangement(headerHeight, barHeight, visible, row + padding);
          if (arrangement.startsWith('condensed')) {
            headerHeight = row + padding;
            away = natural - padding / 2 - headerHeight;
          } else row = 0;
        }
        if (form !== header) form.parentElement?.remove();
        set(RESERVED_VAR, row && reserved, header);
        set(ROW_VAR, row, header);
      }
      set(HEADER_AWAY_VAR, away);
      const barPinned = !!bar && arrangement !== 'header' && arrangement !== 'condensed';
      if (arrangement === 'bar') headerHeight = 0;
      header?.toggleAttribute(EDGE_ATTR, hasSections && !barPinned);
      const pinned = bar && !barPinned ? 'alone' : '';
      if (!headerHeight) header?.removeAttribute(PINNED_ATTR);
      else if (header?.getAttribute(PINNED_ATTR) !== pinned) header?.setAttribute(PINNED_ATTR, pinned);
      bar?.toggleAttribute(PINNED_ATTR, barPinned);
      const sticks = scroller.clientHeight <= win.innerHeight || !growsWithContent(scroller);
      pinnedHeight.current = sticks ? headerHeight + (barPinned ? barHeight : 0) : 0;
      set(HEADER_HEIGHT_VAR, headerHeight);
      set(STICKY_OFFSET_VAR, pinnedHeight.current);
      // At least one pixel more than what is pinned: a stuck header, whatever the rounding, is always condensed.
      const height = row && Math.ceil(Math.max(headerHeight, below)) + 1;
      // The position is read only for the first frame. Later the form stays as it was until the observer tells: changed
      // here, in a call for the title row or the actions, it would change their size again (a loop is reported).
      if (header && (first || !row)) {
        header.toggleAttribute(CONDENSED_ATTR, !!row && header.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top < height);
      }
      reveal(first);
      if (height === strip) return;
      strip = height;
      switcher?.disconnect();
      if (!header || !row || typeof IntersectionObserver === 'undefined') return;
      switcher = new IntersectionObserver(
        (entries) => {
          const condensed = !entries[entries.length - 1]?.isIntersecting;
          // A hidden page is not a page scrolled away. The first call of a new observer often changes nothing.
          if (!scroller.clientHeight || condensed === header.hasAttribute(CONDENSED_ATTR)) return;
          header.toggleAttribute(CONDENSED_ATTR, condensed);
          reveal(true);
        },
        { root: scroller, rootMargin: `-${height}px 0px 0px` },
      );
      switcher.observe(header);
    };
    const settle = () => {
      measure();
      // Hidden: nothing is in view, and the scroll position is back with the page.
      if (!scroller.clientHeight) return;
      const active = scroller.ownerDocument.activeElement;
      const before = settled.current ?? Infinity;
      const now = (settled.current = pinnedHeight.current);
      if (!active || active === scroller || !scroller.contains(active) || scroller.contains(active.closest(OVER_PAGE))) return;
      // A title focused by a jump: the jump and the scroll-spy place it.
      if (active.matches('[tabindex="-1"]')) return;
      // Grown: clear before, not any more.
      const top = active.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (top >= before && top < now) scroller.scrollTop -= now + CLEARANCE_PX - top;
    };
    // Before paint. The control in use is checked by the observer's first call, once the browser has laid the page out
    // and kept the content in place (scroll anchoring).
    measure(true);
    const viewport = win.visualViewport;
    viewport?.addEventListener('resize', settle);
    scroller.addEventListener(KEYBOARD_INSET_EVENT, settle, true);
    header?.addEventListener('focusin', reveal);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle);
    // Not the header: its parts tell, and it grows by the room written here (the observer would report a loop).
    for (const element of [scroller, ...(header?.firstElementChild?.children ?? []), actions, bar]) if (element) observer?.observe(element);
    // The parts of a condensed header have the size of the row whatever is in them: its content tells. A measure writes only
    // attributes on the header, and its copy is outside it, so it is never the reason of another one.
    const content = new MutationObserver(settle);
    if (header) content.observe(header, { childList: true, characterData: true, subtree: true });
    return () => {
      content.disconnect();
      observer?.disconnect();
      switcher?.disconnect();
      header?.removeEventListener('focusin', reveal);
      viewport?.removeEventListener('resize', settle);
      scroller.removeEventListener(KEYBOARD_INSET_EVENT, settle, true);
      for (const name of [STICKY_OFFSET_VAR, HEADER_HEIGHT_VAR, HEADER_AWAY_VAR, HEADER_ROOM_VAR]) scroller.style.removeProperty(name);
      for (const name of [RESERVED_VAR, ROW_VAR]) header?.style.removeProperty(name);
      header?.removeAttribute(PINNED_ATTR);
      header?.removeAttribute(EDGE_ATTR);
      header?.removeAttribute(CONDENSED_ATTR);
    };
  }, [scrollerRef, barRef, header, version, hasBar, hasSections]);
  return pinnedHeight;
}
