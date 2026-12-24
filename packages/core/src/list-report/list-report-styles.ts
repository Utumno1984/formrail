// Class names of ListReport, kept apart from its logic. Full literals on purpose, and no bare utility
// name in a comment (the CSS build scans the sources, comments included).

// A flex column that takes the height of its parent: the full height is the parent's when it has one,
// the content height when it does not (the page then scrolls and the layout never collapses to zero).
// The zero minimum height lets the table container shrink and scroll instead of pushing the page.
export const rootClass = 'flex h-full min-h-0 min-w-0 max-w-full flex-col font-rop-sans text-rop-body text-rop-text';

// The rows above the table: the title (or the path), then one row of commands. Its width, not the screen's, decides:
// from 40rem (640px) the commands are on one row, from 48rem (768px) the pills take the place of the button that opens
// them. The one place of those two rules is the variants here and those of `ListReportFilterBar`; the script reads the
// results (`flex-direction` of the row of commands, `display` of that button).
export const topClass = '@container/list-report mb-3 flex min-w-0 shrink-0 flex-col';

export const headerClass = 'relative min-w-0 not-last:mb-3 @min-[40rem]/list-report:not-last:mb-4';
export const titleClass = 'min-w-0 [overflow-wrap:anywhere]';
// With a path the title is its last node: the heading is there for screen readers only.
export const titleInPathClass = 'sr-only';
// That node is as large as a title, and the path before it sits on its baseline.
export const breadcrumbsClass =
  'min-w-0 [&_ol]:items-baseline [&_li]:items-baseline [&_[aria-current=page]]:font-semibold [&_[aria-current=page]]:text-rop-title-sm ' +
  '@min-[40rem]/list-report:[&_[aria-current=page]]:text-rop-title-md';

// One row: what the user looks for at the start and the actions at the end. The start keeps its natural width
// and is the first to yield, its own content wrapping. On a phone: one row each, as wide as the report.
export const commandsClass =
  'flex min-w-0 flex-col gap-2 @min-[40rem]/list-report:flex-row @min-[40rem]/list-report:items-start @min-[40rem]/list-report:gap-4';
export const startClass = 'max-w-full @max-[40rem]/list-report:min-w-0 @min-[40rem]/list-report:shrink-[999]';
// Free actions: they wrap when there is no room for them on one line.
export const actionsClass =
  'flex min-w-0 flex-wrap items-center gap-2 pointer-coarse:[&>:is(button,a)]:min-h-11 @max-[40rem]/list-report:[&>:is(button,a)]:grow ' +
  '@min-[40rem]/list-report:ms-auto @min-[40rem]/list-report:justify-end';
// Actions given as data: the room left by the start, whatever is in the menu (a width that followed the buttons would
// never see the room come back), with a floor for a primary action and the button of the menu. Between the two widths the
// search yields to them first, down to its own floor.
export const actionItemsClass =
  'min-w-0 @min-[40rem]/list-report:min-w-28 @min-[40rem]/list-report:grow @min-[40rem]/list-report:basis-64 @min-[48rem]/list-report:min-w-56 @min-[48rem]/list-report:basis-0';
// On a phone, the buttons of the row are as wide as each other.
export const actionBarClass = '@max-[40rem]/list-report:[&>*]:grow @max-[40rem]/list-report:[&>*]:basis-0 @min-[40rem]/list-report:justify-end';

// The bar of the search and of the pills: its own row on a phone.
export const filterBarClass = 'shrink-0';

// Under the table, small and muted: how many rows the search and the pills leave. It starts where the first column does:
// the text of a cell, or the checkbox. The line closes the table, over the border of the last row as in the selection bar: a
// row cut by the scroller would read as one with the count. It is the line of a row, so it takes the colour of the lines
// between the rows (`border-rop-border-subtle`).
export const countClass =
  'relative -mt-px shrink-0 border-t border-rop-border-subtle pt-2 whitespace-nowrap ps-3 text-rop-caption text-rop-text-muted [overflow-wrap:anywhere] transition-colors duration-[var(--motion-rop-feedback-duration)] ' +
  'ease-[var(--motion-rop-feedback-easing)] motion-reduce:transition-none';
export const countSelectableClass = 'ps-3.75';
// With no rows the message has its own line under it.
export const countNoRowsClass = 'border-transparent';
// A custom `labels.count` can be any length: it wraps. The default (two numbers) never does.
export const countWrapClass = 'whitespace-normal';
// While the value just changed: a stronger tone, which the transition above eases in and out. With reduced motion the
// text keeps its resting tone (the new value simply appears).
export const countFlashClass = 'text-rop-text motion-reduce:text-rop-text-muted';
// Invisible (not removed) while there is nothing true to say: the table keeps the same box.
export const countHiddenClass = 'invisible';

// The one scroller: it takes what is left of the column (and, without a bounded parent, the height of
// its rows).
export const tableClass = 'min-h-0 flex-1';

// Selection bar: there only with a selection, below the table, which gives it its room (nothing above moves). Before the
// table in the DOM (and in the Tab order: after it, the actions would be one Tab per row away), shown after it. When it
// is the page that scrolls it sticks to the bottom of the screen, above the safe area.
// The foot of the table, as its header is the head: as wide, on the same surface, with no gap and one line between them
// (over the border of the last row). One row at every width: the button that clears, as wide as the column of the
// checkboxes; the count, from where the text of the first column starts; the actions at the end. The
// corners are painted, not cut: stuck to the screen, no row shows through them.
export const selectionBarClass =
  'sticky bottom-[env(safe-area-inset-bottom)] z-rop-sticky order-last -mt-px flex shrink-0 items-center gap-2 overflow-clip border-t border-rop-border bg-rop-surface-subtle py-2 pe-2 ' +
  'after:pointer-events-none after:absolute after:inset-0 after:rounded-b-rop-md after:[box-shadow:0_0_0_var(--radius-rop-md)_var(--color-rop-surface)]';
// As wide as the column of the checkboxes (see `frameClass` of the table).
export const selectionClearSlotClass = 'flex w-11 shrink-0 justify-center';
export const selectionClearClass = 'text-rop-text pointer-coarse:size-11 [&_svg]:size-(--icon-rop-md)';
// The count yields before the actions do, down to its first words: the number stays readable. Moved up like the labels
// of the buttons next to it (see `OpticalLabel`).
export const selectionCountClass = 'relative -top-px min-w-[10ch] shrink-[999] ps-1 font-semibold text-rop-text';
// With pagination, alone on its line (no actions of the consumer), it is never cut below 640px: it wraps, and the bar takes the line from
// the table as it takes its room ("10,000 selected (9,975 on other pages)" is wider than a 320px screen leaves it).
export const selectionCountAloneClass = 'max-sm:whitespace-normal';
// Next to free actions it takes what they leave, and takes nothing from them: a fraction of a pixel less and they would wrap.
export const selectionCountFillClass = 'grow basis-0';
// Free actions: they wrap when there is no room for them on one line.
export const selectionActionsClass = 'ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2 pointer-coarse:[&>:is(button,a)]:min-h-11';
// "Select all N results" is not displayed below 640px, where it would cost a line, when the checkbox of the header does
// the same: without pagination (the Pro's action) and server-side. Never with client-side pagination, where the header
// selects only the page and the action is the one way to select every result. Here and not in the Pro, whose styles
// never win over the ones of a core button.
export const selectionActionsNarrowClass = 'max-sm:[&>[data-rop-select-all-results]]:hidden';
// The two texts of the action with client-side pagination: the long one from 640px, the short one below.
export const selectAllLongClass = 'max-sm:hidden';
export const selectAllShortClass = 'sm:hidden';
// With client-side pagination the action is out of the layout while not offered (the `hidden` attribute: it takes no
// room from the count). Offered below 640px it takes a line of its own at the bottom of the bar, its text under the
// count's (the ghost button's padding before it), as the "Select all N conversations" line of a mail list: the count
// keeps the whole first line, the bar grows downwards and nothing above it moves. The slot of the actions lends its
// children to the bar for that (a box-less `div`, no role), so the consumer's actions stay on the first line. From
// 640px the line is box-less and the action sits in the slot, on the bar's one line.
export const selectionBarWrapClass = 'max-sm:flex-wrap';
export const selectionActionsLentClass = 'max-sm:contents';
export const selectAllLineClass = 'max-sm:order-last max-sm:flex max-sm:basis-full max-sm:ps-11.5 sm:contents';
// Not a direct child of the slot, whose rule gives its buttons the touch height: its own.
export const selectAllInLineClass = 'pointer-coarse:min-h-11';
// Bulk actions given as data: the room the count leaves, at least that of the button of the menu.
export const selectionItemsClass = 'min-w-28 flex-1 basis-0';
export const selectionItemsBarClass = 'justify-end';

// Pagination row (with `paginated` or `manualPagination`): under the table, and under the selection bar when there is
// one (shown last, like the bar; after it in the DOM). It takes the place of the count and closes the table with the
// same line. Reserved in every state: its parts are hidden, never removed, so the row keeps one height. Its own width
// decides its form: from 40rem one line, the range at the start and the control at the end; narrower two set lines.
export const paginationRowClass = '@container/list-report-pages relative order-last -mt-px shrink-0 border-t border-rop-border-subtle pt-2';
export const paginationRowInnerClass =
  'flex flex-col items-start gap-1 @min-[40rem]/list-report-pages:flex-row @min-[40rem]/list-report-pages:items-center @min-[40rem]/list-report-pages:justify-between @min-[40rem]/list-report-pages:gap-4';
// The range starts where the first column does, like the count; one line, in tabular digits so it does not jitter.
export const paginationRangeClass =
  'min-w-0 ps-3 whitespace-nowrap text-rop-caption text-rop-text-muted [font-variant-numeric:tabular-nums]';
export const paginationRangeSelectableClass = 'ps-3.75';
// A narrow row (under 20rem: a phone, a side panel): no sibling of the current page, so the control keeps one line and
// the row its two. Chosen in CSS, by the width of the row, so a server rendering is the one the client keeps: the
// slots of one form only are not displayed (out of the accessibility tree too) in the other. Without container queries,
// the wide form.
export const paginationWideOnlyClass = '@max-[20rem]/list-report-pages:hidden';
export const paginationNarrowOnlyClass = 'hidden @max-[20rem]/list-report-pages:list-item';
// Hidden (not removed): no rows to describe, or a single page to move between.
export const paginationHiddenClass = 'invisible';
