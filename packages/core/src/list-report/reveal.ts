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
export function reveal(el: Element, area: Element, bar: Element, slack = Infinity): void {
  const below = (top: number) => el.getBoundingClientRect().bottom - top;
  const hidden = below(Math.min(area.getBoundingClientRect().bottom, bar.getBoundingClientRect().top));
  if (hidden <= 0 || hidden > slack) return;
  area.scrollTop += Math.max(0, below(area.getBoundingClientRect().bottom));
  const under = below(bar.getBoundingClientRect().top);
  const page = under > 0 ? scrollerOf(area) : null;
  if (page) page.scrollTop += under;
}

/** The part of the screen `area` is seen in, cut by what scrolls or hides it; `seen` is false when nothing of it is. */
export function visiblePart(area: Element) {
  const { body, documentElement } = area.ownerDocument;
  let [top, left, bottom, right] = [0, 0, documentElement.clientHeight, documentElement.clientWidth];
  for (let node: Element | null = area; node && node !== body; node = node.parentElement) {
    if (node !== area && getComputedStyle(node).overflow === 'visible') continue;
    const box = node.getBoundingClientRect();
    top = Math.max(top, box.top);
    left = Math.max(left, box.left);
    bottom = Math.min(bottom, box.bottom);
    right = Math.min(right, box.right);
  }
  return { top, left, bottom, right, seen: bottom > top && right > left };
}

/**
 * Brings the message that has just replaced the rows of `area` in view, when a part of the table is on screen (else the
 * user is somewhere else) and the message is not. By the least, and by the browser: it honours the `scroll-padding` of a
 * page with a fixed header. Before the paint, so with no smooth scrolling to look at.
 */
export function revealMessage(area: Element): void {
  const box = area.querySelector('[data-rop-state] > td > *');
  const first = box?.firstElementChild;
  const last = box?.lastElementChild;
  if (!box || !first || !last || !visiblePart(area).seen) return;
  const show = (el: Element) => el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  const showContent = () => {
    show(last);
    show(first);
  };
  const before = first.getBoundingClientRect().top;
  showContent();
  // The empty space around the text and its button comes along, but it is not a reason to move the page.
  if (first.getBoundingClientRect().top !== before) {
    show(box);
    showContent();
  }
  // The selection bar of the report, stuck to the bottom of the screen.
  const bar = area.parentElement?.querySelector('[data-rop-selection-bar]');
  if (bar) reveal(last, area, bar);
}
