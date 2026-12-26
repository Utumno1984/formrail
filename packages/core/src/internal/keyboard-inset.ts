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

/**
 * Brings `field` into view by the least, within its scroll margins (the pinned area of an Object Page, the keyboard).
 * A field taller than the room between them cannot be whole in view: then its focused control is, rather than its label.
 */
export function scrollFieldIntoView(field: Element): void {
  const nearest: ScrollIntoViewOptions = { block: 'nearest', inline: 'nearest' };
  field.scrollIntoView(nearest);
  const { activeElement: active, defaultView: win } = field.ownerDocument;
  if (!win || !active || active === field || !field.contains(active)) return;
  const { scrollMarginTop, scrollMarginBottom } = win.getComputedStyle(field);
  // At most the window: the scroller of a page without a height from its parent is as tall as its content.
  const room = Math.min(field.closest('[data-object-page-scroller]')?.clientHeight ?? Infinity, win.innerHeight);
  const { top, bottom } = field.getBoundingClientRect();
  const needed = bottom - top + (parseFloat(scrollMarginTop) || 0) + (parseFloat(scrollMarginBottom) || 0);
  if (needed > room) active.scrollIntoView(nearest);
}
