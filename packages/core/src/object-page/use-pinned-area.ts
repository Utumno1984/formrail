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
/** On a header while its condensed form, one row, is shown. */
export const CONDENSED_ATTR = 'data-object-page-condensed';
/** Written on such a header (read by nothing else): its last natural height, which it keeps in the flow while condensed. */
export const RESERVED_VAR = '--rop-object-page-header-reserved';
/** Written on such a header: the height of the one row. */
export const ROW_VAR = '--rop-object-page-header-row';
/** Written on such a header: how tall it can be with the bar still pinned under it. The styles take a second row only within it. */
export const CAP_VAR = '--rop-object-page-header-cap';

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
 * A header that the condensed form makes shorter by more than `gain` is never pinned whole, however tall the window is (a
 * phone; left out, or `Infinity`: the cap alone decides).
 */
export function pickArrangement(
  header: number,
  bar: number,
  scroller: number,
  condensed = Infinity,
  gain?: number,
): 'both' | 'condensed-both' | 'header' | 'condensed' | 'bar' {
  const cap = scroller * PINNED_SHARE;
  if (header <= 0) return 'bar';
  if (condensed + gain! < header) header = Infinity;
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

/**
 * What is read of a header in its natural form. `inset`: half of its top padding, which stays pinned; `pinned`: the height
 * it keeps when pinned; `below`: what it still has under the last line of its title when that leaves the view; `reserved`:
 * the value `height` needs to keep it as tall.
 */
type Natural = [width: number, inset: number, height: number, pinned: number, below: number, reserved: number];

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
 * A header too tall for the cap, and on a phone every header taller than the row, is pinned condensed: one row
 * ({@link CONDENSED_ATTR}), which takes the place of the natural header as soon as the title has scrolled out of view. The published height is that of the row from the start,
 * and the header keeps its natural height in the flow: the switch changes one attribute on the header and nothing else,
 * so the content does not move and no margin is computed again. An `IntersectionObserver` tells when.
 * The box it watches is the same in both forms, so the switch cannot undo itself. In that form the parts have a fixed
 * size, so a longer label or title changes none: a `MutationObserver` on the content of the header (typing in the rest of
 * the page does not reach it) has it measured again.
 *
 * Only the header itself is measured, never a copy: a copy is not faithful (a custom element draws later, a radio button
 * takes the choice from the original, the focus is elsewhere), and two heights that disagree make the form flicker. While
 * the header is natural the row is read by giving it the condensed form for an instant that is never drawn: nothing
 * scrolls in it, so no gesture ends. While it is condensed only the row is read, in place: natural for an instant, the row
 * of actions would not be a scroller any more and the browser would end the gesture of who is scrolling it. The natural
 * sizes are then those of the last time, so a title that changes meanwhile moves nothing. They are read again when the
 * header is natural again: if its height is another one, the content below stays where it is (scroll anchoring, or
 * `scrollTop` written here where the browser has none). Only another width, a subtitle or the whole group of actions that
 * appears or disappears, or a page that seems to have room for the natural header, makes a condensed one natural to be
 * measured; one action more or less in the group has only the row measured again.
 *
 * Known limit, in every browser: after a title that became longer while the header was condensed, the Home key or a scroll
 * to a position that is not instant stops before the top, because the content is kept in place while the page scrolls. A
 * second one arrives at the top.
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
  // The sizes of the natural header, read while it is on screen: used as they are while it is condensed.
  const natural = useRef<Natural | null>(null);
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
    /** How far the end of the content is: a condensed header that takes another height must not move it. */
    const end = () => scroller.scrollHeight - scroller.scrollTop;
    // Puts the page back at that distance from its end. Nothing is written when it is there already: a write would end a smooth
    // scroll. The header is as tall in all its forms, so a change of form moves nothing; WebKit takes it for content that moved
    // when the header is a size container (actions given as data), and scrolls a page that is near its end.
    const keep = (from: number) => {
      const moved = end() - from;
      if (moved) scroller.scrollTop += moved;
    };
    const isCondensed = () => header?.hasAttribute(CONDENSED_ATTR);
    /** Where the row of actions was when the focused action was last brought into view. */
    let left = 0;
    /**
     * The focused action is whole in the row of actions, which scrolls sideways (4px of padding for the focus line): when
     * the focus arrives or the form changes (`always`), and after a measure unless the row has been moved by hand since.
     */
    const reveal = (always?: unknown) => {
      const active = scroller.ownerDocument.activeElement;
      if (!active || active === actions || !actions?.contains(active) || !isCondensed()) return;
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
    /**
     * The form has been chosen from the position since the header last went out of view: the observer is right from now on.
     * In a page made smaller by CSS (`zoom`, `scale`) the two disagree by some pixels, and would take turns without end.
     */
    let placed: boolean | undefined;
    /**
     * Measures and applies. `place`: the header is natural (again), and its form is chosen here, from the position.
     * `before`: where the end of the content was, for a header that was condensed (0: it was not).
     */
    const measure = (place?: boolean, before = isCondensed() && end()): void => {
      const barHeight = heightOf(bar);
      const visible = Math.min(scroller.clientHeight, win.innerHeight) - keyboardCover(scroller, win);
      let arrangement = 'bar' as ReturnType<typeof pickArrangement>;
      let headerHeight = 0;
      let away = 0;
      let row = 0;
      let height = 0;
      let held = 0;
      if (header) {
        const identity = header.firstElementChild!;
        const [titleRow, subtitle] = identity.children;
        // The sizes of a condensed header are the remembered ones, unless it is natural again or has another width.
        const fresh = place || !isCondensed() || header.clientWidth !== natural.current?.[0];
        if (fresh) {
          header.removeAttribute(CONDENSED_ATTR);
          const style = getComputedStyle(header);
          // The header's own spacing scale, read from its top padding (1rem): half of it stays pinned, a quarter (`inset / 2`)
          // is the gap above the subtitle.
          const inset = (parseFloat(style.paddingTop) || 0) / 2;
          const title = heightOf(titleRow);
          const sizes = { title, subtitle: subtitle ? heightOf(subtitle) + inset / 2 : 0, actions: heightOf(actions), gap: inset / 2 };
          // Below the title, the actions add their height to the header's; beside it, they do not.
          const content = heightOf(header) - 2 * inset - (parseFloat(style.paddingBottom) || 0);
          const { away: scrolls, room } = headerSplit(sizes, content < heightOf(identity) + sizes.actions - 0.5);
          set(HEADER_ROOM_VAR, room);
          // Read after the room is in.
          const tall = heightOf(header);
          natural.current = [
            header.clientWidth,
            inset,
            tall,
            tall - inset - scrolls,
            // The title has half the padding of its own, for its focus line.
            tall - inset - heightOf(identity) + title - heightOf(titleRow?.firstElementChild),
            // It depends on the box-sizing of the application and on a border it may give to the header.
            parseFloat(style.height) || tall,
          ];
        }
        const [, inset, tall, whole, below, reserved] = natural.current!;
        headerHeight = whole;
        arrangement = pickArrangement(whole, barHeight, visible);
        // The `sm` breakpoint of the styles, in the same unit: a larger text or a zoom moves the two together.
        const phone = win.matchMedia?.('(width < 40rem)')?.matches;
        if (whole > 0 && (phone || arrangement !== 'both')) {
          // First its height, or the page would be shorter for an instant, and one at its end would be scrolled.
          set(RESERVED_VAR, reserved, header);
          set(ROW_VAR, 0, header);
          held = end();
          set(CAP_VAR, visible * PINNED_SHARE - barHeight, header);
          // Not the value of the one on screen: here the status is never hidden, so the row has room for it when it shows.
          header.setAttribute(CONDENSED_ATTR, 'row');
          // The row of actions has half the padding of its own, for the focus lines.
          row = Math.max(heightOf(titleRow), heightOf(actions) - inset);
          // Between half the padding above and as much below. On a phone the room that actions with nothing to see still
          // add (4px above the title, a gap of 12px when they go under it: the padding, 1rem) is not worth the size of the
          // title and its status; a pixel more, as the heights are sums of fractions. A second line is more than that.
          arrangement = pickArrangement(whole, barHeight, visible, row + 2 * inset, phone ? 1 + 2 * inset : Infinity);
          if (arrangement.startsWith('condensed')) headerHeight = row + 2 * inset;
          else row = 0;
        }
        away = tall - inset - headerHeight;
        // It seems to fit: measured in its natural form, which it is about to take.
        if (!row && !fresh) {
          held = end();
          header.removeAttribute(CONDENSED_ATTR);
          keep(held);
          return measure(false, before);
        }
        set(RESERVED_VAR, row && reserved, header);
        set(ROW_VAR, row, header);
        // At least one pixel more than what is pinned: a stuck header, whatever the rounding, is always condensed.
        height = row && Math.ceil(Math.max(headerHeight, below)) + 1;
        // The position is read only for the first frame and when the observer calls, once. Otherwise the form stays as it
        // was: changed here, in a call for the title row or the actions, it would change their size again (a loop is reported).
        if (row && (place ? !placed && header.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top < height : before)) {
          header.setAttribute(CONDENSED_ATTR, '');
        } else header.removeAttribute(CONDENSED_ATTR);
        placed ||= place;
        if (held) keep(held);
      }
      set(HEADER_AWAY_VAR, away);
      const barPinned = !!bar && arrangement !== 'header' && arrangement !== 'condensed';
      if (arrangement === 'bar') headerHeight = 0;
      header?.toggleAttribute(EDGE_ATTR, hasSections && !barPinned);
      if (headerHeight) header?.setAttribute(PINNED_ATTR, bar && !barPinned ? 'alone' : '');
      else header?.removeAttribute(PINNED_ATTR);
      bar?.toggleAttribute(PINNED_ATTR, barPinned);
      const sticks = scroller.clientHeight <= win.innerHeight || !growsWithContent(scroller);
      pinnedHeight.current = sticks ? headerHeight + (barPinned ? barHeight : 0) : 0;
      set(HEADER_HEIGHT_VAR, headerHeight);
      set(STICKY_OFFSET_VAR, pinnedHeight.current);
      // A browser with scroll anchoring does it by itself, and a write would end a smooth scroll. At the top of the page
      // nobody does: the title is whole there.
      if (before && scroller.scrollTop && !('overflowAnchor' in scroller.style)) keep(before);
      reveal(place);
      // Condensed by the position read above, which may still be corrected (here, or by the browser): the old observer has
      // already told that the header is in view and would not tell it again. A new one does.
      if (height === strip && (!place || !isCondensed())) return;
      strip = height;
      switcher?.disconnect();
      if (!height || typeof IntersectionObserver === 'undefined') return;
      switcher = new IntersectionObserver(
        (entries) => {
          const gone = !entries[entries.length - 1]?.isIntersecting;
          placed &&= !gone;
          // A hidden page is not a page scrolled away. The first call of a new observer often changes nothing.
          if (!scroller.clientHeight || gone === isCondensed()) return;
          if (gone) {
            header!.setAttribute(CONDENSED_ATTR, '');
            reveal(true);
          } else settle(true);
        },
        { root: scroller, rootMargin: `-${height}px 0px 0px` },
      );
      switcher.observe(header!);
    };
    const settle = (place?: unknown) => {
      // Hidden: nothing is in view, and the scroll position is back with the page.
      if (!scroller.clientHeight) return;
      measure(place === true);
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
    measure(!isCondensed());
    const viewport = win.visualViewport;
    viewport?.addEventListener('resize', settle);
    scroller.addEventListener(KEYBOARD_INSET_EVENT, settle, true);
    header?.addEventListener('focusin', reveal);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(settle);
    // Not the header: its parts tell, and it grows by the room written here (the observer would report a loop).
    for (const element of [scroller, ...(header?.firstElementChild?.children ?? []), actions, bar]) if (element) observer?.observe(element);
    // The parts of a condensed header have the size of the row whatever is in them: its content tells. A measure writes only
    // attributes on the header, so it is never the reason of another one.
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
      for (const name of [RESERVED_VAR, ROW_VAR, CAP_VAR]) header?.style.removeProperty(name);
      header?.removeAttribute(PINNED_ATTR);
      header?.removeAttribute(EDGE_ATTR);
      header?.removeAttribute(CONDENSED_ATTR);
    };
  }, [scrollerRef, barRef, header, version, hasBar, hasSections]);
  return pinnedHeight;
}
