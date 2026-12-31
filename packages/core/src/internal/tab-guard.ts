// Internal: keeps Tab inside a modal panel while Radix's focus trap is paused (#1215). Not exported from the package.
import type { KeyboardEvent } from 'react';
import { isLaidOut } from './focus';

// As the trap gives the focus: no scroll, and the text of a field it moves to is selected.
function focusStop(el: HTMLElement): void {
  const moved = el !== document.activeElement;
  el.focus({ preventScroll: true });
  if (moved && el instanceof HTMLInputElement) el.select();
}

// The stops of Tab as the trap finds them: from `tabIndex` and not from a list of tags as in `adjacentTabbable`, which would
// jump over an element that is not in it (an `iframe`, a video with its controls).
function stopsIn(node: Element): HTMLElement[] {
  return [...node.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && isLaidOut(el) && getComputedStyle(el).visibility === 'visible',
  );
}

// What Radix marks as open and is either in a popper or a dialog that is the `tabindex="-1"` root of a focus scope, as a
// `Dialog` with `modal={false}`: the layers that pause the trap of the panel. A toast has the same `tabindex`, not the role.
const OPEN_LAYER = '[data-radix-popper-content-wrapper] > [data-state="open"], [role$="dialog"][data-state="open"][tabindex="-1"]';

// A layer opened from the panel, still open, that Tab can enter: portalled after the panel, it is the next stop. One that
// is `aria-hidden` or inert, itself or through an ancestor, is not open to the user.
function openLayer(panel: HTMLElement): Element | undefined {
  return [...document.querySelectorAll(OPEN_LAYER)].find(
    (el) =>
      panel.compareDocumentPosition(el) === Node.DOCUMENT_POSITION_FOLLOWING &&
      !el.closest('[aria-hidden="true"], [inert]') &&
      stopsIn(el).length > 0,
  );
}

/**
 * `onKeyDown` of a modal panel. Radix pauses the focus trap of a panel while a list, a menu or a calendar opened from it
 * is there, and resumes it in a timer after that one has closed. The focus can be back on the trigger before: a Tab
 * pressed in between used to leave the panel.
 *
 * It does what the trap does, whether the trap is paused or not, and nothing more, so with an active trap nothing changes:
 * 1. from the last stop Tab goes to the first, from the first Shift+Tab goes to the last. With a layer open (a
 *    popover, a `Dialog` with `modal={false}`), Tab goes from the last stop into the layer, as it does without the guard;
 * 2. from anywhere else the browser moves the focus. If it takes it out of the panel (from the panel itself or its title,
 *    a group of radios, a positive `tabindex`, a ShadowRoot), the focus comes back to where it was, or
 *    goes on into the open layer when Tab met something of the page before it (a notice added to `body`).
 *
 * A key from a layer above (React sends it here through the portals) and a key already handled are left alone.
 */
export function keepTabInside(event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null): void {
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
  // Not `event.target`: a handler of this key may have moved the focus, and the browser goes on from there.
  const at = document.activeElement as HTMLElement;
  if (!panel?.contains(event.target as Node) || !panel.contains(at)) return;
  const stops = stopsIn(panel);
  if (event.shiftKey) stops.reverse();
  const layer = openLayer(panel);
  if (at === (stops.at(-1) ?? panel) && (event.shiftKey || !layer)) {
    event.preventDefault();
    focusStop(stops[0] ?? at);
    return;
  }
  const back = (!event.shiftKey && layer && stopsIn(layer)[0]) || at;
  const inside = (node: Node | null) => panel.contains(node) || !!layer?.contains(node);
  // On `window`, so an active trap (it listens on `document`) has already brought the focus back. The first `focusout` is
  // the move of this key; without one, the end of the key press takes the listener away (in capture: a control may stop it).
  const onFocusOut = ({ relatedTarget }: FocusEvent) => {
    if (relatedTarget && !inside(relatedTarget as Node) && !inside(document.activeElement)) focusStop(back);
  };
  window.addEventListener('focusout', onFocusOut, { once: true });
  window.addEventListener('keyup', () => window.removeEventListener('focusout', onFocusOut), { once: true, capture: true });
}
