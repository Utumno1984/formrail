/**
 * @internal Timings of the visible cue of a pending action, in milliseconds. JavaScript timings, not CSS motion tokens: a
 * minimum stay needs a timer. Not exported from the package index.
 */
export const asyncActionTiming = {
  /** A cue appears only when the wait lasts at least this long: a quick answer shows nothing. */
  pendingDelayMs: 300,
  /** Once shown, a cue stays at least this long: it never flashes. */
  minPendingMs: 500,
} as const;
