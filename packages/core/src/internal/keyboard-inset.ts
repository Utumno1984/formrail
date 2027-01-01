/**
 * Dispatched (bubbling) by a focused Field on its own root right after it changes `--rop-keyboard-inset` on `<html>`,
 * and before it measures and scrolls itself above the keyboard. A container that lowers that height for its content
 * (the Object Page, by the room below its scroller: `use-bottom-gap.ts`) re-measures on it, synchronously, so the
 * scroll margins the Field's scroll reads are already those of the new keyboard (#498).
 *
 * More generally: "measure again now, a scroll is about to read the margins". The Object Page also re-measures its
 * pinned area on it (`use-pinned-area.ts`), and the Pro `RebaseNotice` dispatches it on its scroll container itself
 * (not bubbling), before it scrolls in the same commit that resized that container (#791).
 */
export const KEYBOARD_INSET_EVENT = 'rop-keyboard-inset';

/** The focused control of a `field` that, with its scroll margins, is taller than `room`; otherwise nothing. */
function controlOfTallField(field: Element, room: number): Element | null {
  const active = field.ownerDocument.activeElement;
  if (!field.contains(active)) return null;
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(field);
  const { top, bottom } = field.getBoundingClientRect();
  const needed = bottom - top + (parseFloat(scrollMarginTop) || 0) + (parseFloat(scrollMarginBottom) || 0);
  // At most `room`: the scroller of a page without a height from its parent is as tall as its content.
  return needed > Math.min(field.closest('[data-object-page-scroller]')?.clientHeight ?? room, room) ? active : null;
}

/**
 * Brings `field` into view by the least, within its scroll margins (the pinned area of an Object Page, the keyboard).
 * A field taller than the room between them cannot be whole in view: then its focused control is, rather than its
 * label. `room`: the height of the lowest container that scrolls the field, the window's when there is none.
 */
export function scrollFieldIntoView(field: Element, room = window.innerHeight): void {
  const nearest: ScrollIntoViewOptions = { block: 'nearest', inline: 'nearest' };
  field.scrollIntoView(nearest);
  controlOfTallField(field, room)?.scrollIntoView(nearest);
}

/**
 * The containers that scroll `field`, inside out, up to the panel fixed on the screen that holds it (what scrolls
 * behind a panel does not move it). `undefined` outside such a panel.
 */
function scrollersInPanel(field: Element): HTMLElement[] | undefined {
  const found: HTMLElement[] = [];
  for (let node = field.parentElement; node; node = node.parentElement) {
    const { overflowY, position } = getComputedStyle(node);
    if (node.scrollHeight > node.clientHeight && overflowY !== 'visible' && overflowY !== 'clip') found.push(node);
    if (position === 'fixed') return found;
  }
  return undefined;
}

/**
 * Moves `node` by the least that shows the most of `control`, margins left out. For a container too low for the control
 * with its scroll margins: the browser takes them for part of the control, finds that it fills the container, and does
 * not scroll, although the control alone fits (an Object Page's margins hold its pinned header, which is not in the way
 * in the panel's body around it).
 */
function showControlIn(node: HTMLElement, control: Element): void {
  const { scrollMarginTop, scrollMarginBottom } = getComputedStyle(control);
  const box = control.getBoundingClientRect();
  const margins = (parseFloat(scrollMarginTop) || 0) + (parseFloat(scrollMarginBottom) || 0);
  if (box.height + margins <= node.clientHeight) return;
  const top = node.getBoundingClientRect().top + node.clientTop;
  // The one in the middle: 0 when the control is whole, or fills the container.
  node.scrollTop += [0, box.top - top, box.bottom - top - node.clientHeight].sort((a, b) => a - b)[1]!;
}

const sticksOut = (box: DOMRect, top: number, bottom: number): boolean => box.top < top || box.bottom > bottom;

/**
 * Scrolls `field` into view when it is not whole inside the visual viewport. `change`: how much taller (positive) or
 * lower (negative) the visual viewport has just become at the same width; 0 for the first measure.
 *
 * Inside a panel fixed on the screen (Dialog, Sheet) it is also compared with the containers that scroll it (#615): the
 * keyboard lowers the panel's body and leaves the field under the footer, still inside the visual viewport. Of a field
 * taller than its container, the focused control is what must be whole there. Only when the visual viewport became
 * lower: at any other time a field out of its container is where the user scrolled it. A keyboard that closes hides
 * nothing, so nothing is scrolled. Outside a panel the page, or the Object Page (`use-bottom-gap.ts`), decides.
 */
export function keepFieldInView(field: Element, view: { offsetTop: number; height: number }, change: number): void {
  const scrollers = scrollersInPanel(field);
  if (scrollers && change > 0) return;
  const room = Math.min(window.innerHeight, ...(scrollers ?? []).map((node) => node.clientHeight));
  const clipped = () => {
    const box = (controlOfTallField(field, room) ?? field).getBoundingClientRect();
    return scrollers?.some((node) => {
      const outer = node.getBoundingClientRect();
      // Inside the borders and above a horizontal scrollbar.
      const below = node.offsetHeight - node.clientTop - node.clientHeight;
      return sticksOut(box, outer.top + node.clientTop, outer.bottom - below);
    });
  };
  if (sticksOut(field.getBoundingClientRect(), view.offsetTop, view.offsetTop + view.height) || (change < 0 && clipped())) {
    scrollFieldIntoView(field, room);
    const control = controlOfTallField(field, room);
    if (control) scrollers?.forEach((node) => showControlIn(node, control));
  }
}
