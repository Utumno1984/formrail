// Full literals everywhere (Tailwind's scan cannot see a class built by concatenation, and a
// module-level template literal would count as a side effect for the bundler). One rule for every
// value, whatever its type (string, link, mono text, button, multi-line node): `dd` never branches
// on what it holds.

/**
 * The `<dl>` is BOTH the size container and the grid, so `className`, `style` and `ref` act on the
 * very box the container query measures (an element cannot query itself, so the elements that
 * change layout are the items, its descendants). It always has two tracks: the label column (as
 * wide as the longest label, at most 40% of the list) and the values.
 *
 * Inline-size containment gives the box NO intrinsic width: `w-full` keeps it from collapsing as a
 * flex item, but in a shrink-to-fit parent (auto-width table cell, `inline-block`, `fit-content`)
 * the parent would size it to 0. `min-w-32` (8rem) is the floor that keeps such a list readable
 * instead of one character per line; the parent should still be given a real width.
 */
export const LIST =
  '@container m-0 grid w-full min-w-32 max-w-full grid-cols-[fit-content(40%)_minmax(0,1fr)] gap-x-4 gap-y-3 p-0';

/**
 * Item: spans the whole row. Inline = subgrid, sharing the list's two tracks, so every value
 * starts on the same vertical line; stacked = its own single column (`dt` above `dd`).
 *
 * `auto` is the subgrid from the `--container-rop-description-list` threshold up. Below it the item
 * is a wrapping row, so each pair decides for itself with nothing measured: when label and value fit
 * on one line the value sits at the end of the row, otherwise it wraps under the label, at the start
 * and with the whole width available. Details that are easy to undo by mistake:
 * - `display` goes through a custom property because a `@rop-description-list:grid` class would come
 *   after a consumer's `hidden` (or `sm:hidden`) and show the item again from the threshold up;
 * - the column gap is inherited from the list: on a subgrid that is the list's own gap, whatever the
 *   consumer set;
 * - `grid-cols-[minmax(0,1fr)]` does nothing in the wrapping row: it is the fallback, from the
 *   threshold up, of a browser without subgrid.
 *
 * The `@max-rop-description-list:` classes are for what has no width of its own, which a wrapping row
 * would shrink to nothing. They read `data-rop-fluid`, which the component itself declares
 * (`internal/fluid-width.ts`), never its styles:
 * - a label or a value that holds a fluid element takes the rest of the line, at least 4rem of it, or a
 *   line of its own. A minimum and not a basis: other content beside the fluid element (a paragraph and a
 *   divider) still counts for the wrap;
 * - that value is wider than the text it stands for, so what it holds is pushed to the end of it: a block
 *   narrower than the room (a percentage, a `max-width`, a wrapper with a width of its own around a skeleton
 *   or a bar) sits where the text will be. The rule is on the children of the `dd`, not on the fluid element,
 *   which may be deeper. A block as wide as the room does not move, and an automatic margin does nothing on
 *   text and inline boxes: those stay at the start of the value. Under the label the block is at the end too,
 *   because nothing in CSS tells the two lines apart. A value with a nested list is left out: it always has
 *   its own line, where text sits at the start;
 * - a nested list has a minimum of 8rem that must not stick out: it always takes its own line. It is a
 *   different property from the one above, so what the nested list holds makes no difference.
 */
export const ITEM_CLASS = {
  inline: 'rop-dl-item col-span-full grid grid-cols-subgrid items-start gap-y-0.5',
  stacked: 'rop-dl-item col-span-full grid grid-cols-[minmax(0,1fr)] items-start gap-y-0.5',
  auto: 'rop-dl-item col-span-full [display:var(--rop-dl-display)] [--rop-dl-display:flex] @rop-description-list:[--rop-dl-display:grid] flex-wrap justify-between grid-cols-[minmax(0,1fr)] @rop-description-list:grid-cols-subgrid items-start gap-x-[inherit] gap-y-0.5 @max-rop-description-list:[&>:has([data-rop-fluid])]:grow @max-rop-description-list:[&>:has([data-rop-fluid])]:min-w-16 @max-rop-description-list:[&>dd:has([data-rop-fluid]):not(:has(dl))>*]:ms-auto @max-rop-description-list:[&>:has(dl)]:basis-full',
} as const;

export const TERM =
  'm-0 min-w-0 p-0 font-rop-sans text-rop-body text-start text-rop-text-muted [overflow-wrap:anywhere]';
export const DETAILS =
  'm-0 min-w-0 p-0 font-rop-sans text-rop-body text-start text-rop-text [overflow-wrap:anywhere]';

/**
 * Status row (a sibling above the `<dl>`). `min-height` is one `body` line taken from the token
 * (a `StatusBadge` is never taller), so an empty row and a full one are the same height; rem-based,
 * so it grows with the text at 200% zoom.
 */
export const STATUS_ROOT =
  'flex min-h-[var(--text-rop-body--line-height)] w-full min-w-0 max-w-full items-center gap-x-2 font-rop-sans text-rop-body text-rop-text';
// `empty:hidden`: a `status` node that renders nothing (e.g. a badge component returning `null`)
// must not leave a gap before the detail. The detail keeps a floor of width so that a long badge
// shrinks (and truncates itself) instead of squeezing the detail down to nothing.
export const STATUS_SLOT = 'flex min-w-0 max-w-full shrink items-center empty:hidden';
export const STATUS_DETAIL = 'min-w-[6rem] flex-1 text-start text-rop-text-muted';

/**
 * Summary item (totals): emphasis from the typographic tokens (semibold, tabular figures, `dt` in
 * the main text colour) and ONE separator above the first item of each run of summaries, i.e. when
 * the previous sibling is not a summary (a summary that is first in the list has no previous
 * sibling: no separator at the top). Same subgrid / columns as a normal item.
 * The separator is a variant rule (it depends on the previous sibling), so a plain `border-0` in a
 * consumer `className` does not beat it (`cn` cannot merge across variants); the documented way to
 * drop it is the important modifier: `className="border-0! pt-0!"`.
 */
export const SUMMARY_ITEM =
  'font-semibold [font-variant-numeric:tabular-nums] [&>dt]:text-rop-text [.rop-dl-item:not([data-rop-summary])+&]:pt-3 [.rop-dl-item:not([data-rop-summary])+&]:[border-top:1px_solid_var(--color-rop-border)]';
