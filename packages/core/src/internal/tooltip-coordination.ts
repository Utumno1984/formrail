// Internal: one tooltip-like overlay at a time across the library, the public `Tooltip` (Radix) and the hint of a
// `disabledReason` (`ReasonHint`) together.
//
// - Closing. Radix already keeps its own tooltips to one at a time: a tooltip that opens dispatches `tooltip.open` on
//   the document, and every open Radix tooltip closes when it hears it, through its own close (its provider hears the
//   close too). The hint joins that same signal both ways: it dispatches it when it shows (an open `Tooltip` closes),
//   and it closes when it hears it (a `Tooltip` or another hint that shows). Nothing of the `Tooltip` changes for that.
// - The delay. Radix skips the hover delay of the next tooltip while one is open and for a short time after it closes
//   (`skipDelayDuration`), but only for the tooltips of its own provider, which never hears of a hint. This module keeps
//   the same "warm" state for both kinds: a hint opens at once while something tooltip-like is shown or has just gone;
//   a `Tooltip` opens at once (outside Radix's delay) only when Radix cannot know it, i.e. when the one shown or the
//   last one to go was a hint, or a `Tooltip` opened that same way. Among `Tooltip`s alone nothing changes.

/** The event Radix's tooltips dispatch when one opens, and close on (`@radix-ui/react-tooltip`, `TOOLTIP_OPEN`). */
export const TOOLTIP_OPEN_EVENT = 'tooltip.open';

/** How long after a tooltip-like overlay goes the next one still opens at once, in ms (`TOOLTIP_DEFAULT_SKIP_DELAY`). */
export const SKIP_DELAY = 300;

interface Shown {
  owner: object;
  /** Opened through Radix's own path: its provider knows, and skips the delay of the next `Tooltip` itself. */
  radix: boolean;
}

let shown: Shown | null = null;
/** The last one that went, while its skip window lasts. */
let recent: { radix: boolean } | null = null;
let recentTimer: ReturnType<typeof setTimeout> | undefined;

/** Closes every tooltip-like overlay shown (Radix's tooltips and the hints), with Radix's own signal. */
export function closeOtherTooltips(): void {
  if (typeof document === 'undefined') return;
  document.dispatchEvent(new CustomEvent(TOOLTIP_OPEN_EVENT));
}

/** `owner` is now the tooltip-like overlay shown. */
export function announceShown(owner: object, radix: boolean): void {
  shown = { owner, radix };
}

/** `owner` went (closed or unmounted): the skip window starts. Ignored when another one took its place already. */
export function announceHidden(owner: object): void {
  if (shown?.owner !== owner) return;
  recent = { radix: shown.radix };
  shown = null;
  clearTimeout(recentTimer);
  recentTimer = setTimeout(() => {
    recent = null;
  }, SKIP_DELAY);
}

/** A hint entered now opens with no delay: a tooltip-like overlay is shown, or one went less than `SKIP_DELAY` ago. */
export function opensAtOnce(): boolean {
  return shown !== null || recent !== null;
}

/**
 * A `Tooltip` entered now opens with no delay although its Radix provider would wait: the overlay shown, or the last
 * one that went, was not opened through Radix (a hint, or a `Tooltip` opened by this rule).
 */
export function opensAtOnceOutsideRadix(): boolean {
  if (shown) return !shown.radix;
  return recent !== null && !recent.radix;
}

/** Tests: forgets every overlay and the skip window. */
export function resetTooltipCoordination(): void {
  shown = null;
  recent = null;
  clearTimeout(recentTimer);
}
