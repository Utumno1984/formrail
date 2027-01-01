import { FOCUS_RING_CELL, FOCUS_RING_CELL_CHOICE, FOCUS_RING_CELL_LINK, FOCUS_RING_INSET } from '../internal/focus-ring';
import { cn } from '../utils/cn';
// Class names of ListReportTable, kept apart from its logic. Full literals on purpose: the CSS build
// scans the sources (comments included) for utilities, so no bare utility name appears in a comment.
// Logical properties (`text-start`, `justify-start`) so that `dir="rtl"` mirrors the layout.
// The row height is a component-owned CSS variable (`--rop-list-report-row-height`), declared on the
// scroll container so that everything inside it (the loading/empty states of the List Report, which
// must have the same footprint) reads the same value; a consumer overrides it with `style` or
// `className` on that container. Cells carry a 1px border on top of it, with the default
// content-box sizing: the row pitch is constant.
export const ROW_HEIGHT_CLASS = 'h-(--rop-list-report-row-height)';

// The one scroller: the consumer sizes it (flex parent or `maxHeight`). Focusable so that a
// keyboard user can scroll it; `min-h-0` lets it shrink inside a flex column. An element focused behind
// the sticky header is still inside the scrollport, so the browser would not scroll it into view; the
// scroll padding moves the snapport edge below the header, with room for the focus line around the element: up to half a
// row less 7px (the cell of a one-line link, the box around a checkbox). It is the sum of that and of the header's real
// height (row height + 3px of cell padding and bottom line, the same as ROW_PITCH_EXTRA_PX, which a class literal cannot
// interpolate).
// The end-aligned cells and headers have digits of one width: the values of a numeric column stack, and an updated one
// keeps its width. One rule here, not a class on every cell (the markup of a row has a budget), with no specificity, so
// any class of the content wins.
// Its focus line is drawn inside its edge, over the sticky header and the edge shades: a browser paints the line of
// a stacking context above its children on a negative level, and the table and the shades are there.
export const containerClass = /* @__PURE__ */ (() =>
  '[--rop-list-report-row-height:2.75rem] relative isolate min-h-0 max-w-full scroll-pt-[calc(var(--rop-list-report-row-height)*1.5-4px)] overflow-auto [:where(&_:is(th,td).text-end)]:tabular-nums font-rop-sans text-rop-body text-rop-text ' +
  FOCUS_RING_INSET)();

// `scrollbarGutter="stable"`: a classic vertical scrollbar is there with and without rows to scroll. The longhand is
// emitted after the shorthand of `containerClass`, so it wins on the vertical axis. Not the CSS gutter property: in
// Chromium (left-to-right) it puts the end of a table wider than its container out of reach while there are no rows to scroll.
// On paper nothing scrolls: the track would only take its room from the columns.
export const stableGutterClass = 'overflow-y-scroll print:overflow-y-auto';

// Separate borders (not merged ones): cell borders and sticky cells behave with them. The negative level keeps it, sticky
// cells included, under the focus line of the scroller.
export const tableClass = 'relative -z-rop-sticky table-fixed border-separate border-spacing-0 text-start';

export const captionClass = 'sr-only';

// Plain literals, no template interpolation: a bundler cannot prove an interpolation pure, so it
// would keep these strings in the bundle of every export. The sticky level is the `stickyLayer` of
// the overlay scale (a unit test pins the two together). The focus line of the one control of a cell is the cell's.
export const headerCellClass = /* @__PURE__ */ (() =>
  'sticky top-0 z-rop-sticky h-(--rop-list-report-row-height) overflow-hidden whitespace-nowrap border-b ' +
  'border-rop-border bg-rop-surface-subtle px-3 align-middle font-semibold text-rop-text ' + FOCUS_RING_CELL)();

// The line between two rows is the subtle border; the one under the header (and the start border of the sticky
// actions column) stays `border-rop-border`. `py-px` is the user-agent padding of a cell, made explicit: a row is `height + 2px + 1px` tall
// (ROW_PITCH_EXTRA), and the state/filler cells of the loading, empty and error body are sized with it.
export const bodyCellClass = /* @__PURE__ */ (() =>
  'h-(--rop-list-report-row-height) overflow-hidden border-b border-rop-border-subtle px-3 py-px align-middle ' + FOCUS_RING_CELL_LINK + ' ' + FOCUS_RING_CELL_CHOICE)();
// `cn(base, variants[key])` computed once per key and kept: a merge (a conflict between the two still resolves as one),
// not one `cn()` per cell of every row.
export const mergedPerKey = <K extends string>(base: string, variants: Readonly<Record<K, string>>): ((key: K) => string) => {
  const merged: Partial<Record<K, string>> = {};
  return (key) => (merged[key] ??= cn(base, variants[key]));
};
export const ROW_PITCH_EXTRA_PX = 3;

// Content that is not plain text: its layout is up to the consumer, the cell only contains it. A checkbox or a radio without
// a label is as tall as its wrapper: the focus line around it is not clipped.
// The state is a component class (#1112, part 6c, styles/controls.css): `rop-list-node`.
export const nodeWrapperClass = 'min-w-0 overflow-hidden rop-list-node';

export const sortButtonClass = /* @__PURE__ */ (() =>
  'flex w-full min-w-0 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-start [font:inherit] ' +
  'rounded-rop-sm text-inherit rop-hover:bg-rop-border-subtle/30 active:bg-rop-border-subtle/60 ' +
  // Seen only without `:has()`: the cell draws the line instead.
  FOCUS_RING_INSET)();

// The arrow always takes its space (no shift when a column becomes sorted): unsorted it is invisible.
export const sortIconClass = 'text-rop-text-muted';
export const sortIconIdleClass = 'opacity-0';
export const sortIconAscendingClass = 'rotate-180';

export const ALIGN_TEXT = {
  start: 'text-start',
  center: 'text-center',
  end: 'text-end',
} as const;

// The class of a body cell for each alignment (#1112): merged once per alignment.
const bodyCellByAlign = /* @__PURE__ */ mergedPerKey(bodyCellClass, ALIGN_TEXT);
export const bodyCellAlignClass = (align: keyof typeof ALIGN_TEXT = 'start'): string => bodyCellByAlign(align);

// The content of a sort button: its text, then the arrow. At the end the arrow comes before the text, which so ends where
// the values of the column do.
export const ALIGN_JUSTIFY = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'flex-row-reverse justify-start',
} as const;

// Stable states (loading / empty / no results / error). The body of every state is at least
// `rows x row height` tall. The message cell has no overflow clipping (a sticky child would then stick
// to the cell instead of the scroller) and no padding; its content is a sticky box as wide as the
// visible part of the scroller, so that in a wide, horizontally scrolled table the message stays
// in view instead of sitting in the middle of the whole table.
export const stateCellClass = 'border-b border-rop-border px-0 py-px align-middle';
// A body a page tall: the message is in its first rows, not in the middle of all of them (out of view in a bounded frame).
export const stateCellTopClass = 'border-b border-rop-border px-0 py-px align-top';
export const fillerCellClass = 'px-0 py-px';
export const stateBoxClass =
  'sticky start-0 flex max-w-full flex-col items-center justify-center gap-3 p-4 text-center text-rop-text-muted';
export const stateStripClass = 'w-full max-w-prose text-start text-rop-text';
export const skeletonBarClass = 'block h-3 w-3/4 max-w-48 rounded-rop-md bg-rop-border-subtle';

// Selection column (only with `selection.enabled`): a square column as wide as a row is tall, the box
// centred in it. The header cell keeps the sticky classes of the other header cells.
export const SELECT_COLUMN_WIDTH = 'var(--rop-list-report-row-height)';
export const selectHeaderCellClass = /* @__PURE__ */ (() =>
  'sticky top-0 z-rop-sticky h-(--rop-list-report-row-height) border-b border-rop-border bg-rop-surface-subtle px-0 align-middle ' + FOCUS_RING_CELL_CHOICE)();
export const selectBodyCellClass = /* @__PURE__ */ (() =>
  'h-(--rop-list-report-row-height) border-b border-rop-border-subtle px-0 py-px align-middle ' + FOCUS_RING_CELL_CHOICE)();
export const selectBoxClass = 'flex items-center justify-center';
// A selectable row: a subtle hover, and the selected tone (from the primary scale) with a stronger tone on
// hover. Pressing keeps the hover tone (no flicker while the checkbox is pressed). In forced colours the
// backgrounds are dropped and the checkbox alone carries the state. Its states only: a component class (#1112, part 6c,
// styles/controls.css).
export const selectableRowClass = 'rop-list-row-select';

// Row actions column (only with `rowActions`): a trailing square column as wide as a row is tall, sticky
// at the inline end of the scroller, so that on a narrow container the menu trigger stays in view while
// the rest of the row scrolls under it. A start border separates it from that content.
// Stacking without a z-index of its own (the scale has no level for it and none is needed): a sticky
// body cell is positioned and the last cell of its row, so it is painted above the rest of its row,
// and below the header cells, which are on the sticky level (the header covers it on a vertical scroll).
// Its background is the row's own (`bg-inherit`), so the row is given an opaque surface
// (`rowActionsRowClass`): normal, selected and hovered rows keep one colour across the sticky cell.
// The header cell is sticky on both axes, on the header's level, and is painted after the other
// header cells (last in the row).
export const ROW_ACTIONS_COLUMN_WIDTH = 'var(--rop-list-report-row-height)';
export const rowActionsHeaderCellClass =
  'sticky top-0 end-0 z-rop-sticky h-(--rop-list-report-row-height) border-b border-s border-rop-border bg-rop-surface-subtle px-0 align-middle';
export const rowActionsBodyCellClass =
  'sticky end-0 h-(--rop-list-report-row-height) border-b border-s border-rop-border border-b-rop-border-subtle bg-inherit px-0 py-px align-middle';
// The skeleton row has no row background: the cell takes the surface itself.
export const rowActionsSkeletonCellClass =
  'sticky end-0 h-(--rop-list-report-row-height) border-b border-s border-rop-border border-b-rop-border-subtle bg-rop-surface px-0 py-px align-middle';
export const rowActionsRowClass = 'bg-rop-surface';
// Items of the actions menu: an optional decorative icon, then the label, which wraps (a long word
// breaks) instead of widening the menu beyond the room the menu leaves it.
export const rowActionsItemIconClass = 'me-2 inline-flex shrink-0 [&>svg]:size-4';
export const rowActionsItemLabelClass = 'min-w-0 [overflow-wrap:anywhere]';

// Inline row actions (`rowActionsInline` > 0). The scroll container becomes a size container
// (inline-size containment: its width comes from its parent, never from the table) and the two forms
// of the actions cell switch on its width alone, at 40rem: the wide form (inline icon buttons, then
// the slot of the "…" trigger) from 40rem up, the narrow form (the trigger alone) below. The hidden
// form is `display: none`: out of the accessibility tree and of the tab order. No measuring in JS.
// The threshold is a literal: a custom property cannot appear in a container condition.
export const rowActionsInlineContainerClass = '@container';
// The width of the actions column, on the table (its `<col>` and its `min-width` read it): one row
// height (the slot of the trigger, as in the narrow form) plus, in the wide form, 2.375rem per inline
// slot (a 34px button and a 0.25rem gap) and 0.875rem of start padding, the room between the first button (its
// focus line runs along its edge) and the column line. It depends only on the count
// (`--rop-list-report-row-actions-inline`, set on the table) and on the form, never on a row.
export const ROW_ACTIONS_INLINE_COLUMN_WIDTH = 'var(--rop-list-report-row-actions-width)';
export const rowActionsInlineTableClass =
  '[--rop-list-report-row-actions-width:var(--rop-list-report-row-height)] ' +
  '@min-[40rem]:[--rop-list-report-row-actions-width:calc(var(--rop-list-report-row-height)+var(--rop-list-report-row-actions-inline)*2.375rem+0.875rem)]';
// Wide form: the inline buttons, aligned to the end of the cell next to the trigger's slot (a row with
// fewer inline actions leaves the first slots empty; the trigger is always at the same place).
export const rowActionsWideClass = 'hidden items-center justify-end gap-1 @min-[40rem]:flex';
// Narrow form: the trigger alone, centred in a column as wide as a row is tall (as without inline actions).
export const rowActionsNarrowClass = 'flex items-center justify-center @min-[40rem]:hidden';
// The trigger's slot in the wide form: as wide as the narrow cell's content (row height minus the
// start border), so the trigger does not move when the form changes. Empty when no action is left
// for the menu.
export const rowActionsTriggerSlotClass = 'flex w-[calc(var(--rop-list-report-row-height)-1px)] shrink-0 items-center justify-center';
// Every button of the cell: 34px, an icon-sm button with room for its focus line, and never taller than the row
// (a compact row keeps its height).
export const rowActionsButtonClass = 'size-[min(2.125rem,var(--rop-list-report-row-height))]';
// The icon of an inline action, on the scale of an icon-sm button.
export const rowActionsInlineIconClass = 'inline-flex [&>svg]:size-(--icon-rop-md)';
// A danger action inline: the danger colour on the ghost button (and its pressed shade).
export const rowActionsInlineDangerClass = 'text-rop-error not-disabled:not-aria-disabled:active:text-rop-error-active';

// Edge shades (`ListReportTableEdges`): a layer after the table, inside the scroller, rendered only while
// the table overflows sideways. Sticky at the bottom and at the inline start of the scrollport, as wide
// as it and 0px tall: it adds no scrollable size. On the level of the table and after it in the tree, so it is
// painted above the sticky header and the opaque cells, below the focus line of the scroller and below every
// overlay (menus, tooltips, modals are on higher levels). It never takes a pointer event. The colour is
// the text colour at a low alpha, resolved on the layer: a scoped theme (a dark surface with a light
// text) gets a light shade. Translucent, so the focus line of a cell under it stays in sight.
// Without `color-mix()` (Safari 16.0 and 16.1) the custom property would hold a value that is invalid
// where it is used, and no shade would be drawn: there, and only there (`@supports not`), the colour is
// the text colour itself and each shade's `::before` is at 24% opacity (see `edgeShadowStartClass`), the
// same alpha over the same gradient, still following a scoped theme. Where `color-mix()` is supported
// neither rule applies, so the rendering is unchanged.
export const edgeLayerClass =
  'pointer-events-none sticky start-0 bottom-0 -z-rop-sticky h-0 ' +
  '[--rop-list-report-edge-color:color-mix(in_srgb,var(--color-rop-text)_24%,transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,red,blue)]:[--rop-list-report-edge-color:var(--color-rop-text)]';
// Each shade hangs from the layer, as tall as the scrollport, or as the table when it is shorter than
// the scrollport so the shade ends where the last row ends (`--rop-list-report-edge-height`, measured;
// `--rop-list-report-edge-bottom` is 0). Out of view and fully transparent until the scroller has the attribute of its edge; the
// change fades with the feedback motion tokens, and at once under reduced motion. In forced colours the
// gradient is dropped by the browser: a line in the text colour on the outer side carries the signal.
// The end shade stops at the start of the sticky row actions column (`--rop-list-report-edge-end`,
// its width, 0 without it), so it never covers the "…" button.
// The direction is CSS alone, with no direction selector (a build may lower `:dir()` to a list of
// languages) and nothing read from script (a `dir` changed after the mount would leave it stale): each
// shade is a 12px box that clips a `::before` twice as wide, holding a symmetric gradient (transparent,
// full colour, transparent) and placed with a logical inset half outside the box, on its outer side.
// The full colour, in the middle of the gradient, lands on the outer edge in either resolved direction
// (from `dir` or from the `direction` property), and the clipped half is never painted.
// Hung by its top, then moved up by its own height (`top` at the layer, `translate` -100%, the property itself: the utility would declare global `--tw-translate-*`), not placed by
// its `bottom`: the same place on screen. The layer moves with the table (the browser does not count that
// as a layout shift), and rows that arrive or grow change the measured height. A box placed by its `bottom`
// had its top moved within the layer by that change, reported as a layout shift; a box hung by its top keeps
// its place in the layer and only its translation changes, which is never one.
// String literals only, no shared constant interpolated: a template literal with an identifier is not
// tree-shaken by the bundler and would put both strings in every import of the package.
export const edgeShadowStartClass =
  'absolute start-0 -top-(--rop-list-report-edge-bottom) [translate:0_-100%] h-(--rop-list-report-edge-height) w-3 overflow-hidden invisible opacity-0 ' +
  'before:absolute before:inset-y-0 before:-start-3 before:w-6 ' +
  'before:bg-[linear-gradient(to_right,transparent,var(--rop-list-report-edge-color),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,red,blue)]:before:opacity-24 ' +
  'motion-safe:[transition-property:opacity,visibility] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] forced-colors:border-s-2 forced-colors:border-[CanvasText] ' +
  '[&:is([data-rop-overflow-start]>*>*)]:visible [&:is([data-rop-overflow-start]>*>*)]:opacity-100';
export const edgeShadowEndClass =
  'absolute end-(--rop-list-report-edge-end) -top-(--rop-list-report-edge-bottom) [translate:0_-100%] h-(--rop-list-report-edge-height) w-3 overflow-hidden invisible opacity-0 ' +
  'before:absolute before:inset-y-0 before:-end-3 before:w-6 ' +
  'before:bg-[linear-gradient(to_right,transparent,var(--rop-list-report-edge-color),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,red,blue)]:before:opacity-24 ' +
  'motion-safe:[transition-property:opacity,visibility] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] forced-colors:border-e-2 forced-colors:border-[CanvasText] ' +
  '[&:is([data-rop-overflow-end]>*>*)]:visible [&:is([data-rop-overflow-end]>*>*)]:opacity-100';
// Reload line (`ListReportTableReload`): a layer before the table, inside the scroller, sticky at the top and at the
// inline start of the scrollport and 0px tall. The table is on the negative sticky level and comes later in the tree, so
// the layer is one level above it, derived from the same token, and still negative: under the focus line of the
// scroller. It never takes a pointer event.
export const reloadLayerClass =
  'pointer-events-none sticky start-0 top-0 h-0 [--rop-list-report-reload-level:calc(var(--z-index-rop-sticky)-1)] -z-(--rop-list-report-reload-level)';
// The bar at the bottom edge of the header: 2px that end with it, clear of the focus line of a header cell (drawn further
// in) and of the first row. Its segment has no stripes (they read as a dashed rule this thin); under reduced motion it is
// still and as wide as the track. Forced colours are those of `ProgressBar`: its contour and the system colour.
export const reloadBarClass =
  'absolute inset-x-0 top-[calc(var(--rop-list-report-head-height)-2px)] h-0.5 rounded-none [&>div]:[background-image:none] ' +
  'motion-reduce:[&>div]:w-full';
