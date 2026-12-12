import { FOCUS_RING_INSET, FOCUS_RING_INVALID } from './focus-ring';
// Class strings of the Combobox, kept apart from `combobox/Combobox.tsx` because that file is
// excluded from the Tailwind scan (a prop named like a utility would generate it; see styles/index.css).
// Full literals: the CSS build scans the sources for utilities. The popover's own classes (surface,
// sizes, items) are shared with the Select in `listbox-styles.ts`.

// Same box as Input (32px / 36px); the text is clipped by the input itself, whose width cap / `min-w-0` keep
// a long label from widening the Field. The cap is the container's stretch size (see TEXT_CONTROL_BOX, #909). `m-0!`:
// the consumer's margin goes on the anchor (#1099), and a margin set in another way would move the input inside it,
// away from the list's edge.
export const COMBOBOX_INPUT = /* @__PURE__ */ (() =>
  'm-0! block max-w-[var(--rop-fill-max-w,100%)] supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] supports-[max-width:stretch]:[--rop-fill-max-w:stretch] ' +
  'min-w-0 rounded-rop-md border border-rop-border bg-rop-surface px-3 font-rop-sans text-rop-control-responsive text-rop-text ' +
  'placeholder:text-rop-text-muted ' + FOCUS_RING_INSET + ' ' + FOCUS_RING_INVALID + ' ' +
  'read-only:bg-rop-readonly-surface read-only:not-disabled:border-dashed ' +
  'disabled:cursor-not-allowed disabled:border-rop-disabled-content disabled:bg-rop-disabled-surface disabled:text-rop-disabled-content disabled:placeholder:text-rop-disabled-content forced-colors:disabled:text-[GrayText] forced-colors:disabled:border-[GrayText]')();

export const COMBOBOX_SIZE = {
  sm: 'py-[5px]',
  md: 'py-[7px]',
} as const;

/**
 * The popover anchor and the root of the control: a stretched flex item like the Input, and a column whose input
 * stretches to fill it, so the list is as wide as the input. It takes the consumer's margin, width and placement
 * classes (#1099).
 */
export const COMBOBOX_ANCHOR = 'flex min-w-0 max-w-full flex-col';

/** The list inside the panel: shrinks with the panel's max height (the panel is a flex column). */
export const COMBOBOX_LIST = 'min-h-0';

/** Long labels in the list wrap anywhere instead of overflowing. */
export const COMBOBOX_OPTION = '[overflow-wrap:anywhere]';

/** The always-mounted live region that announces the "no results" state (visually hidden, not `display: none`). */
export const COMBOBOX_STATUS = 'sr-only';
