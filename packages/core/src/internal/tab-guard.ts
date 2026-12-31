// Internal: keeps Tab inside a modal panel while Radix's focus trap is paused (#1215). Not exported from the package.
import type { KeyboardEvent } from 'react';
import { isLaidOut } from './focus';

// As the trap gives the focus: no scroll, and the text of a field it moves to is selected.
function focusStop(el: HTMLElement): void {
  const moved = el !== document.activeElement;
  el.focus({ preventScroll: true });
  if (moved && el instanceof HTMLInputElement) el.select();
}

/**
 * `onKeyDown` of a modal panel. Radix pauses the focus trap of a panel while a list, a menu or a calendar opened from it
 * is there, and resumes it in a timer after that one has closed. The focus can be back on the trigger before: a Tab
 * pressed in between used to leave the panel.
 *
 * It does what the trap does, whether the trap is paused or not, and nothing more, so with an active trap nothing changes:
 * 1. from the last stop Tab goes to the first, from the first Shift+Tab goes to the last. The stops are found as the trap
 *    finds them, from `tabIndex` and not from a list of tags as in `adjacentTabbable`: with a list, an element that is not
 *    in it (an `iframe`, a video with its controls) would be jumped over;
 * 2. from anywhere else the browser moves the focus. If it takes it out of the panel (from the panel itself or its title,
 *    a group of radios, a positive `tabindex`, a shadow root), the focus comes back to where it was.
 *
 * A key from a layer above (React sends it here through the portals) and a key already handled are left alone.
 */
export function keepTabInside(event: KeyboardEvent<HTMLElement>, panel: HTMLElement | null): void {
  const at = event.target as HTMLElement;
  if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
  if (!panel?.contains(at)) return;
  const stops = [...panel.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && isLaidOut(el) && getComputedStyle(el).visibility === 'visible',
  );
  if (event.shiftKey) stops.reverse();
  if (at === (stops.at(-1) ?? panel)) {
    event.preventDefault();
    focusStop(stops[0] ?? at);
    return;
  }
  // On `window`, so an active trap (it listens on `document`) has already brought the focus back. The first `focusout` is
  // the move of this key; without one, the end of the key press takes the listener away.
  const onFocusOut = ({ relatedTarget }: FocusEvent) => {
    if (relatedTarget && !panel.contains(relatedTarget as Node) && !panel.contains(document.activeElement)) focusStop(at);
  };
  window.addEventListener('focusout', onFocusOut, { once: true });
  window.addEventListener('keyup', () => window.removeEventListener('focusout', onFocusOut), { once: true });
}
