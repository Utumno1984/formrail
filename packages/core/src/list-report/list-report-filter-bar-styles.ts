import { FOCUS_RING_INSET } from '../internal/focus-ring';
// Class names of ListReportFilterBar, kept apart from its logic (some words in the component would be
// taken for utilities by the CSS build). Full literals on purpose, and no bare utility name in a
// comment. Logical properties so that the right-to-left direction mirrors the bar.

// Search and pills on one row from 640px up; below, the search takes the whole row and the pills wrap.
export const barClass = 'flex min-w-0 max-w-full flex-wrap items-center gap-x-4 gap-y-2 font-rop-sans text-rop-body text-rop-text';

// In a List Report too narrow for the pills (see `topClass` there): one row, the search and the button that opens their panel.
export const barInReportClass = '@max-[48rem]/list-report:flex-nowrap @max-[48rem]/list-report:gap-x-2';
// It fills the row when there is no search. One line and, under a finger, 44px, like the buttons of an ActionBar.
export const filtersButtonClass =
  'shrink-0 grow max-w-none whitespace-nowrap pointer-coarse:min-h-11 @min-[48rem]/list-report:hidden';
// The panel of the pills looks like the one of a menu (`Menu`): the same sides, the same line under the title.
export const panelHeaderClass = 'border-rop-border-subtle ps-4';
export const panelBodyClass = 'px-4';
// The margin of that panel is 16px, not the 24px of a Sheet: its close button is as much closer to the edge.
export const panelClass = 'pointer-coarse:[&>[data-rop-default-close]]:end-0.5 [&>[data-rop-default-close]]:end-2';
export const groupInPanelClass = '@max-[48rem]/list-report:hidden';

export const groupClass = 'flex min-w-0 max-w-full flex-wrap gap-2';

// A pill is as wide as its label up to the width of the bar; a longer label wraps inside it.
// As tall as a button, 44px under a finger. The checked one is tinted: the solid blue is the primary action's. Forced
// colours, which drop the tint, paint it as a selection, with a `HighlightText` focus line: `!important`, as the
// `Highlight` of the focus class under it is, so that it comes after that class and wins.
export const pillClass = /* @__PURE__ */ (() =>
  'inline-flex min-w-0 max-w-full cursor-pointer select-none items-center rounded-full border border-rop-border bg-rop-surface ' +
  'px-3.5 py-[7px] font-rop-sans text-rop-label text-rop-text pointer-coarse:min-h-11 not-aria-checked:rop-hover:bg-rop-surface-subtle ' +
  'not-aria-checked:active:bg-rop-surface-pressed ' +
  'aria-checked:border-rop-primary-text aria-checked:bg-rop-primary-subtle-hover aria-checked:text-rop-primary-text-active aria-checked:active:bg-rop-surface-pressed ' +
  'supports-[forced-color-adjust:none]:forced-colors:aria-checked:forced-color-adjust-none forced-colors:aria-checked:border-[Highlight] ' +
  'forced-colors:aria-checked:bg-[Highlight] forced-colors:aria-checked:text-[HighlightText] ' +
  FOCUS_RING_INSET + ' forced-colors:aria-checked:focus-visible:[outline-color:HighlightText]!')();

// Optical centering comes from the shared `OpticalLabel` wrapper (same 1px offset as Button). Unlike
// Button, the label keeps the pill's 20px line height (no line-height 1): a long label wraps onto
// several lines and 14px lines would be cramped.
export const pillLabelClass = 'text-start [overflow-wrap:anywhere]';

// A field on its own fills its container; in a flex row it may shrink.
export const searchFieldRootClass = 'min-w-0';

// With its box below, for a List Report between a phone and a wide one: as wide as from 640px, and it yields to the
// actions next to it, down to 12rem.
export const searchFieldClass =
  'w-full min-w-0 sm:w-72 @max-[40rem]/list-report:w-full @min-[40rem]/list-report:@max-[48rem]/list-report:w-auto';

// A column, so that the input is a stretched flex item (the library has no box-sizing reset: no `w-full` on it).
export const searchBoxClass = 'relative flex min-w-0 flex-col';
// Only for the field composed by `ListReportFilterBar`: its column in a List Report between 640 and 768px (see
// `searchFieldClass`). A field placed elsewhere in such a report keeps the width of its container.
export const searchBoxInBarClass =
  '@min-[40rem]/list-report:@max-[48rem]/list-report:grid @min-[40rem]/list-report:@max-[48rem]/list-report:grid-cols-[minmax(12rem,18rem)]';

// The native clear button of a search input is hidden: the system has its own, with a name.
// Under a finger it is as tall as the buttons next to it. The text starts after the icon (38px from the outer edge) and
// is on one line with the labels of the pills and of the buttons, which are 1px up (see `OpticalLabel`); the larger text under a finger is 1px down.
export const searchInputClass =
  'ps-[37px] pe-9 pt-1.5 pb-2 pointer-coarse:min-h-11 pointer-coarse:pt-2 pointer-coarse:pb-1.5 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-cancel-button]:appearance-none ' +
  '[&::-webkit-search-decoration]:appearance-none';

export const searchIconClass = 'pointer-events-none absolute inset-y-0 start-3 my-auto text-rop-text-muted';

export const clearButtonClass = 'absolute inset-y-0 end-1 my-auto';
