// Class names of ListReport, kept apart from its logic. Full literals on purpose, and no bare utility
// name in a comment (the CSS build scans the sources, comments included).

// A flex column that takes the height of its parent: the full height is the parent's when it has one,
// the content height when it does not (the page then scrolls and the layout never collapses to zero).
// The zero minimum height lets the table container shrink and scroll instead of pushing the page.
export const rootClass = 'flex h-full min-h-0 min-w-0 max-w-full flex-col gap-3 font-rop-sans text-rop-body text-rop-text';

// The rows above the table: the title (or the path), then one row of commands. Its width, not the screen's, decides
// between the two layouts, at 48rem (768px): the one place of that rule is the variants below, and the script reads the
// result (`flex-direction` of the row of commands).
export const topClass = '@container/list-report flex min-w-0 shrink-0 flex-col gap-3';

export const headerClass = 'relative min-w-0';
export const titleClass = 'min-w-0 [overflow-wrap:anywhere]';
// With a path the title is its last node: the heading is there for screen readers only.
export const titleInPathClass = 'sr-only';
export const breadcrumbsClass = 'min-w-0 [&_[aria-current=page]]:font-semibold';

// Wide: one row, what the user looks for at the start and the actions at the end. The start keeps its natural width
// and is the first to yield, its own content wrapping. Narrow: one row each, as wide as the report.
export const commandsClass =
  'flex min-w-0 flex-col gap-2 @min-[48rem]/list-report:flex-row @min-[48rem]/list-report:items-start @min-[48rem]/list-report:gap-4';
export const startClass = 'max-w-full @max-[48rem]/list-report:min-w-0 @min-[48rem]/list-report:shrink-[999]';
// Free actions: they wrap when there is no room for them on one line.
export const actionsClass =
  'flex min-w-0 flex-wrap items-center gap-2 @max-[48rem]/list-report:[&>:is(button,a)]:grow ' +
  '@min-[48rem]/list-report:ms-auto @min-[48rem]/list-report:justify-end';
// Actions given as data: the room left by the start, whatever is in the menu (a width that followed the buttons would
// never see the room come back), with a floor for a primary action and the button of the menu.
export const actionItemsClass = 'min-w-0 @min-[48rem]/list-report:min-w-56 @min-[48rem]/list-report:flex-1 @min-[48rem]/list-report:basis-0';
export const actionBarClass = '@max-[48rem]/list-report:[&>*]:grow @min-[48rem]/list-report:justify-end';

// The bar of the search and of the pills: its own row on a narrow report.
export const filterBarClass = 'shrink-0';

// Under the table, small and muted: how many rows the search and the pills leave.
export const countClass =
  'shrink-0 whitespace-nowrap text-rop-label text-rop-text-muted [overflow-wrap:anywhere] transition-colors duration-[var(--motion-rop-feedback-duration)] ' +
  'ease-[var(--motion-rop-feedback-easing)] motion-reduce:transition-none';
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
// Wide: count, actions, "clear" on one line. Narrow (a screen below 640px) with bulk actions: the count on its own line,
// then the actions and "clear" at the end. Narrow without (`data-rop-bulk-actions="false"`, decided at render): count and
// "clear" on one line while there is room, the count yields down to a minimum of 8ch (about "3 selecte", the digits plus
// the start of the word: enough to read the number even when truncated; `max-sm:` so that from 640px the minimum is 0);
// below that the bar wraps to two lines (count, then "clear" at the end).
export const selectionBarClass =
  'group sticky bottom-[env(safe-area-inset-bottom)] z-rop-sticky order-last flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-rop-md ' +
  'border border-rop-border bg-rop-surface-subtle px-3 py-1 sm:flex-nowrap';
export const selectionCountClass =
  'min-w-0 basis-full text-rop-text max-sm:group-data-[rop-bulk-actions=false]:min-w-[8ch] group-data-[rop-bulk-actions=false]:flex-1 ' +
  'group-data-[rop-bulk-actions=false]:basis-0 sm:flex-1 sm:basis-0';
export const selectionActionsClass = 'flex min-w-0 flex-wrap items-center gap-2';
// The bulk actions of a frame that gets them from the Pro alone (the frame's internal `bulkActionsWideOnly`):
// not displayed below 640px (the same breakpoint as the rest of the bar), so the bar is the one-line bar
// without `bulkActions` there; from 640px the slot is laid out as above.
export const selectionActionsWideOnlyClass = 'max-sm:hidden';
// Bulk actions given as data: the room the count and "clear" leave, as for the actions above the table.
export const selectionItemsClass = 'min-w-24 flex-1 basis-0 sm:grow-3';
export const selectionItemsBarClass = 'justify-end max-sm:justify-start';
export const selectionClearClass = 'ms-auto shrink-0 whitespace-nowrap';
