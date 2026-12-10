// Internal: tells whether a focus event is the result of the user moving the focus with the
// keyboard (Tab, Shift+Tab, arrows, Home/End...) as opposed to a script calling `focus()` or
// `autoFocus` (a Dialog moving the focus to its first button, a page that focuses a field on load).
//
// `:focus-visible` is not enough: browsers also match it for script focus when the previous
// interaction was the keyboard (opening a dialog with Enter), so it cannot tell "the user tabbed
// here" from "the app moved the focus here". A navigation key held down at the moment of the focus
// event can: the browser moves the focus in the default action of the keydown, before the keyup.
const NAVIGATION_KEYS = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/** A key that moves the focus, or the highlight of a list. */
export const isNavigationKey = (key: string): boolean => NAVIGATION_KEYS.has(key);

/** The keys that open the list of a closed combobox with an option highlighted. */
export const LIST_OPENING_KEYS = /* @__PURE__ */ new Set(['ArrowDown', 'ArrowUp']);

// A keyup lost to a window switch must not leave the flag stuck for ever (no window-level listener
// for it: the Tailwind scan would read a bare event name there as a utility class).
const STALE_AFTER_MS = 1000;

let navigationKeyDownAt: number | null = null;
// The last navigation key, kept after its keyup (see `followsKeyboardNavigation`); any other key or a press clears it.
let navigationKeyAt: number | null = null;
let listeners = 0;

// `performance.now()` (sub-millisecond), so that "mounted after the key went down" is a strict
// comparison even when a handler renders in the same millisecond as the keydown.
const onKeyDown = (event: KeyboardEvent) => {
  navigationKeyDownAt = NAVIGATION_KEYS.has(event.key) ? performance.now() : null;
  navigationKeyAt = navigationKeyDownAt;
};
const reset = () => {
  navigationKeyDownAt = null;
};
const resetAll = () => {
  navigationKeyDownAt = null;
  navigationKeyAt = null;
};

/** Starts tracking (reference counted); returns the function that stops it. */
export function trackKeyboardNavigation(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  if (listeners === 0) {
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', reset, true);
    document.addEventListener('pointerdown', resetAll, true);
  }
  listeners += 1;
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    listeners -= 1;
    if (listeners === 0) {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('keyup', reset, true);
      document.removeEventListener('pointerdown', resetAll, true);
      resetAll();
    }
  };
}

/** `performance.now()` for use as the `mountedAt` of `isKeyboardNavigating`. */
export const now = (): number => performance.now();

/**
 * True while a focus-moving key is held down, i.e. a focus event now is the user's, **and** the
 * element receiving it already existed when that key went down (`mountedAt`, from `now()`): an
 * element mounted afterwards, with `autoFocus` or a `focus()` call, was focused by the app in
 * reaction to the key (a menu that opens on ArrowDown), not by the user moving to it.
 */
export function isKeyboardNavigating(mountedAt: number): boolean {
  return (
    navigationKeyDownAt !== null &&
    performance.now() - navigationKeyDownAt < STALE_AFTER_MS &&
    mountedAt < navigationKeyDownAt
  );
}

/** How long after a navigation key a focus still counts as its result, in ms (see `followsKeyboardNavigation`). */
const DEFERRED_FOCUS_MS = 100;

/**
 * `isKeyboardNavigating`, or a focus that follows a navigation key by at most `DEFERRED_FOCUS_MS`, even after its
 * keyup: a roving-focus group (Radix tabs) moves the focus in a timeout after the keydown, which a quick key press
 * (a script, a test, a fast typist) has already released. Still false for a press of the pointer or another key in
 * between, and for an element mounted after the key went down.
 */
export function followsKeyboardNavigation(mountedAt: number): boolean {
  if (isKeyboardNavigating(mountedAt)) return true;
  return navigationKeyAt !== null && performance.now() - navigationKeyAt < DEFERRED_FOCUS_MS && mountedAt < navigationKeyAt;
}
