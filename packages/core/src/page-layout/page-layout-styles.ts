// Class names of PageLayout, kept apart from its logic. Full literals on purpose, and no bare utility
// name in a comment (the CSS build scans the sources, comments included). Logical properties only.

// A flex column that takes the height of its parent: the full height is the parent's when it has one,
// the content height when it does not (the page then scrolls and the layout never collapses to zero).
// The zero minimum height lets the body shrink and scroll instead of pushing the page. The gap between
// rows (0.75rem) is declared here once: the same value as the List Report root.
export const rootClass = 'flex h-full min-h-0 min-w-0 max-w-full flex-col gap-3 font-rop-sans text-rop-body text-rop-text';

// Breadcrumbs above the title row, inside the title area.
export const titleAreaClass = 'flex shrink-0 flex-col gap-2';

// Title above, actions below on a narrow screen; side by side from 640px.
export const titleRowClass = 'flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4';

// The title keeps a minimum basis from 640px and a long word wraps; the actions can shrink to zero.
export const titleClass = 'min-w-0 [overflow-wrap:anywhere] empty:hidden sm:shrink-0 sm:grow sm:basis-48';
export const actionsClass = 'flex min-w-0 flex-wrap items-center gap-2 empty:hidden sm:ms-auto sm:shrink';

// A slot whose component renders nothing is empty, so its wrapper is not laid out and leaves no gap.
export const slotClass = 'min-w-0 shrink-0 empty:hidden';

// The body takes what is left of the column; a flex column itself, so a child can fill it with `flex-1`.
export const bodyClass = 'flex min-h-0 min-w-0 flex-1 flex-col';
