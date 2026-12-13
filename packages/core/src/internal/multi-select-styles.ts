import { FOCUS_RING_INSET_WITHIN, FOCUS_RING_INVALID_WITHIN } from './focus-ring';
// Class strings of the MultiSelect, kept apart from `multi-select/MultiSelect.tsx` because that file
// is excluded from the Tailwind scan (a prop named like a utility would generate it; see
// styles/index.css). Full literals: the CSS build scans the sources for utilities. The popover and
// its options are the Combobox's (`listbox-styles.ts`, `combobox-styles.ts`).

/**
 * The visible box (border, surface, focus line on the border) is the wrapper of the chips and the text input,
 * not the input: the states come from data attributes the component sets from the input's own
 * resolved state. Same paddings, border and line height as the Combobox's input, so an empty
 * MultiSelect is exactly as tall as a Combobox of the same size.
 */
// Width cap: the container's stretch size, so the border box stays inside it (see TEXT_CONTROL_BOX, #909). `m-0!`: the
// consumer's margin goes on the popover anchor around the box (#1099); a margin set in another way would move the box
// inside it, away from the list's edge.
export const MULTI_SELECT_BOX = /* @__PURE__ */ (() =>
  'group/multi-select m-0! flex min-w-0 max-w-[var(--rop-fill-max-w,100%)] supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] supports-[max-width:stretch]:[--rop-fill-max-w:stretch] ' +
  'cursor-text flex-wrap items-center gap-1 rounded-rop-md border border-rop-border bg-rop-surface px-3 ' +
  'font-rop-sans text-rop-control-responsive text-rop-text ' + FOCUS_RING_INSET_WITHIN + ' ' + FOCUS_RING_INVALID_WITHIN + ' ' +
  'data-[readonly]:bg-rop-readonly-surface data-[readonly]:not-data-[disabled]:border-dashed data-[disabled]:cursor-not-allowed ' +
  'data-[disabled]:border-rop-disabled-content data-[disabled]:bg-rop-disabled-surface data-[disabled]:text-rop-disabled-content ' +
  'forced-colors:data-[disabled]:text-[GrayText] forced-colors:data-[disabled]:border-[GrayText] ' +
  'data-[invalid]:not-data-[disabled]:border-rop-error')();

export const MULTI_SELECT_SIZE = {
  sm: 'py-[5px]',
  md: 'py-[7px]',
} as const;

/** The text input inside the box: no box of its own, it takes the rest of the last row (at least 4rem). */
export const MULTI_SELECT_INPUT =
  'm-0 block min-w-16 max-w-full grow basis-16 border-0 bg-transparent p-0 font-rop-sans text-rop-control-responsive text-rop-text outline-none ' +
  'placeholder:text-rop-text-muted disabled:cursor-not-allowed disabled:text-rop-disabled-content disabled:placeholder:text-rop-disabled-content forced-colors:disabled:text-[GrayText]';

/**
 * One chip: one body line tall at most (caption text + 1px padding + 1px border = 20px), so a row of
 * chips is as tall as a row of text. `max-w-full` + `min-w-0` are the real width constraint that lets
 * the label inside truncate.
 */
export const MULTI_SELECT_CHIP =
  'inline-flex min-w-0 max-w-full items-center gap-0.5 rounded-rop-sm border border-rop-border-subtle bg-rop-surface-subtle py-px ps-1.5 pe-0.5 ' +
  'text-rop-caption text-rop-text group-data-[disabled]/multi-select:text-rop-disabled-content forced-colors:group-data-[disabled]/multi-select:text-[GrayText]';

/** A chip without a remove button (disabled, forced, locked): the same box, symmetric padding. */
export const MULTI_SELECT_CHIP_STATIC = 'pe-1.5';

/** The chip's remove button: 16px, pointer/touch only (`tabIndex={-1}`). */
export const MULTI_SELECT_CHIP_REMOVE =
  'm-0 flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-rop-sm border-0 bg-transparent p-0 text-rop-text-muted ' +
  'rop-hover:bg-rop-border-subtle active:bg-rop-surface-pressed';

/** Visually hidden nodes (the list of the selected labels, the live region). */
export const MULTI_SELECT_SR_ONLY = 'sr-only';
