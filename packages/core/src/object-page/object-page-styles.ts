// Class names of the Object Page layout, kept apart from its logic. Full literals on purpose, and no
// bare utility name in a comment (the CSS build scans the sources, comments included).

// A flex column that takes the height of its parent: the parent's when it has one, the content's when
// it does not (the document then scrolls: still one scroller). The zero minimum height lets the scroll
// area shrink and scroll instead of pushing the footer slot out.
export const rootClass = 'flex h-full min-h-0 min-w-0 max-w-full flex-col font-rop-sans text-rop-body text-rop-text';

// The one scroller: header and sections scroll together inside it. A single-column grid with a zero
// minimum column width: a wide child scrolls inside its own section, never widens the page.
//
// Focus not obscured (WCAG 2.4.12): every element of the scroller outside the Anchor Bar (marked with
// `data-object-page-anchor-bar`) has a scroll margin, honoured by the browser's own focus scrolling and by
// `scrollIntoView`: at the top, the bar's published height plus 0.5rem (the focus indicator reaches 4px out,
// and air); at the bottom, the virtual keyboard's height plus the same 0.5rem (the same margins a Field gives
// itself). Margins on the elements, not padding on the scroller: a scroll padding would add up with the
// sections' own margin (which already holds the bar's height) and stop a section twice as low. The bar's own
// links are left out: they are stuck at the top, and a margin there would make the browser scroll the
// page to "reveal" them. `use-focus-not-obscured.ts` covers the engine that ignores these margins for a
// control already partly in view.
export const scrollerClass =
  'grid min-h-0 flex-1 grid-cols-1 content-start gap-6 overflow-y-auto overflow-x-hidden px-4 pt-4 sm:px-6 ' +
  'focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:-2px] ' +
  '[&_:not([data-object-page-anchor-bar]):not([data-object-page-anchor-bar]_*)]:scroll-mt-[calc(var(--rop-object-page-sticky-offset,0px)+0.5rem)] ' +
  '[&_:not([data-object-page-anchor-bar]):not([data-object-page-anchor-bar]_*)]:scroll-mb-[calc(var(--rop-keyboard-inset,0px)+0.5rem)]';

// The virtual keyboard counted once (#498). `--rop-keyboard-inset` (published on the document's root by a
// focused Field) is the keyboard's height from the bottom of the window, but the scroller ends above the save
// bar, which the keyboard covers first. Inside the scroller the variable is lowered by the room under it,
// `--rop-object-page-bottom-gap` (written on the scroller by `use-bottom-gap.ts`), never below 0: the scroll
// margins built on it (a Field's own, and the scroller's above) make a focused field land just above the
// keyboard, not a save bar's height higher. The page's root relays the window's value as
// `--rop-object-page-keyboard-inset` (a property cannot read itself on the element that declares it): the
// scroller's bottom padding keeps it. Inline, not in the class: the shipped CSS declares no new property.
export const rootStyle = { '--rop-object-page-keyboard-inset': 'var(--rop-keyboard-inset, 0px)' } as const;

// Room below the last section: the virtual keyboard's height (published by Field, the window's value relayed
// by the root) plus a margin, so the last field can be scrolled above the keyboard.
export const scrollerStyle = {
  paddingBottom: 'calc(var(--rop-object-page-keyboard-inset, var(--rop-keyboard-inset, 0px)) + 1rem)',
  '--rop-keyboard-inset': 'max(0px, var(--rop-object-page-keyboard-inset, 0px) - var(--rop-object-page-bottom-gap, 0px))',
} as const;

// Where the footer goes. Never inside the scroller; empty (zero height) until a footer is mounted.
export const footerSlotClass = 'shrink-0';

// The footer is always there (hidden, it only turns invisible), so the room below the scroller never
// changes. The component-owned variable `--rop-object-page-footer-height` (3.5rem, declared on the footer
// itself, overridable with a `className`) is the declared height of the actions row; the 1px border
// comes on top of it (the library sets no box-sizing). From 640px the row is the whole footer;
// below it a message row (no height without a message, #789) sits above the actions, which share the row in equal
// columns.
export const footerClass =
  '[--rop-object-page-footer-height:3.5rem] flex min-w-0 flex-col border-t border-rop-border bg-rop-surface px-4 ' +
  'font-rop-sans text-rop-body text-rop-text ' +
  'sm:h-(--rop-object-page-footer-height) sm:flex-row sm:items-center sm:gap-4 sm:px-6 ' +
  // The region takes the focus by program when the details control goes away with no message left.
  'focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:-2px]';
export const footerHiddenClass = 'invisible';
// The details of an error message opened by the user (#789): the one exception to the reserved height. The footer
// grows upward (it sits at the bottom of the page); only the TEXT scrolls, once it reaches the cap (40% of the
// visual viewport, see `footerCapVar`), so the actions and the "Hide details" control never leave the screen.
// From 640px the row aligns to its bottom edge: a centred overflow would be unreachable.
export const footerExpandedClass = 'sm:h-auto sm:min-h-(--rop-object-page-footer-height) sm:items-end sm:py-2.5';
export const footerCapVar = '--rop-object-page-footer-cap';
// The message row. Below 640px it takes no height without a message: the bar grows upward when one arrives (the
// content being read does not move; the bottom gap follows the bar), with the details control (2rem) under the text.
// From 640px the 3.5rem footer row already holds two lines, with the control beside the text.
export const footerMessageClass = 'flex min-w-0 flex-col sm:h-auto sm:flex-1 sm:flex-row sm:items-center sm:gap-2';
export const footerMessageExpandedClass = 'flex h-auto min-w-0 flex-col pt-2 sm:flex-1 sm:py-0 sm:flex-row sm:items-end sm:gap-2';
// The live region inside the row: the icon, the tone name and the text, never the "Show details" control (a
// sibling), so the control is not announced as part of the message.
export const footerStatusClass = 'flex min-w-0 items-center gap-2 sm:h-auto sm:flex-1';
export const footerStatusErrorClass = 'flex min-w-0 items-start gap-2 sm:h-auto sm:flex-[0_1_auto]';
export const footerStatusErrorExpandedClass = 'flex min-w-0 items-start gap-2 sm:flex-[0_1_auto]';
// The control sits under the text below 640px (a column beside it would squeeze the message to four words per line).
// On a coarse pointer its hit area is 44px tall (a pseudo-element: the 2rem row does not grow).
export const footerDetailsButtonClass =
  // Phone: indented to the start of the text (the icon and its gap), 4px under it; the 44px band (30 + 5 + 9, from the padding box) sits
  // between the text and the actions row, covering neither.
  "mt-1 mb-[9px] ms-[calc(var(--icon-rop-md)+0.5rem-0.6875rem)] sm:mb-0 sm:ms-0 sm:mt-0 shrink-0 self-start sm:self-auto pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-top-[5px] pointer-coarse:after:-bottom-[9px] pointer-coarse:after:content-['']";
// Open, from 640px: the control shares the bottom edge of the actions, and is centred on them (their buttons are 4px taller).
export const footerDetailsButtonOpenClass = 'sm:mb-0.5';
export const footerActionsClass =
  'grid h-(--rop-object-page-footer-height) shrink-0 auto-cols-fr grid-flow-col items-center gap-2 [&>*]:min-w-0 ' +
  'sm:flex sm:h-auto sm:shrink-0 sm:justify-end';
export const footerTruncatedClass =
  'focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:-2px]';
// An error message wraps (two lines, then the details control); the full text stays in the DOM, only the
// visual clamp changes. `[overflow-wrap:anywhere]`: a long unbroken token (an id, a URL) wraps instead of widening.
export const footerErrorTextClass =
  'block min-w-0 max-w-full sm:max-w-[80ch] [overflow-wrap:anywhere] focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:-2px]';
export const footerErrorClampClass = 'line-clamp-2';
// Expanded: the text scrolls inside this box (a focus stop, so the keyboard can scroll it). The room is the cap minus
// what stays around it: below 640px the actions row, the control row and the paddings; from 640px the paddings.
export const footerErrorScrollClass =
  // Text still below the visible part: the last line fades (a mask only reads the alpha, any opaque token does).
  'data-[more]:[mask-image:linear-gradient(to_bottom,var(--color-rop-primary)_calc(100%-1.25rem),transparent)] ' +
  'overflow-y-auto max-h-[max(2.5rem,calc(var(--rop-object-page-footer-cap,40dvh)_-_8rem))] ' +
  'sm:max-h-[max(2.5rem,calc(var(--rop-object-page-footer-cap,40dvh)_-_1.25rem_-_1px))]';
export const footerToneIconClass = {
  info: 'text-rop-info',
  success: 'text-rop-success',
  error: 'text-rop-error',
} as const;

// Title (and status) above, actions below on a narrow screen; side by side from 640px.
// From 640px the row may wrap: when the identity block (at its minimum basis) and the actions at their natural
// width do not fit together, the actions drop below the identity block instead of being clipped by the scroller.
export const headerClass =
  'flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4';
// Side by side the identity block takes the free room but never less than 16rem: below that the actions wrap.
export const headerIdentityClass = 'flex min-w-0 flex-col gap-1 sm:flex-[1_1_16rem]';
export const headerTitleRowClass = 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1';
// A very long title wraps; it is never truncated (it is the identity of the object).
export const headerTitleClass = 'min-w-0 [overflow-wrap:anywhere]';
// The title takes the focus when the footer hides with the focus inside it (programmatic, so the
// focus indicator shows only after a keyboard gesture).
export const headerTitleFocusClass =
  'focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:2px]';
export const headerSubtitleClass = 'min-w-0 text-rop-text-muted [overflow-wrap:anywhere]';
// Beside the identity block the actions keep their max-content width: shrunk to min-content (a Button breaks
// anywhere) a long title squeezes "Approve" into "Appro" / "ve" at tablet width. They stay flush right when
// wrapped below, and never exceed the row (their own wrap handles a very long set).
export const headerActionsClass = 'flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto sm:max-w-full sm:shrink-0';

// Sections stop below whatever the Anchor Bar will pin at the top (it sets the variable).
export const sectionClass = 'flex min-w-0 flex-col gap-3';
// A section stops this many px below the bar, so the focus indicator of its title (2px wide, 2px away)
// is not hidden under the bar.
// A plain literal (not built from the constant): a string built at load time is kept in the bundle of
// every export; a unit test pins the two together.
export const SECTION_GAP_PX = 4;
export const sectionStyle = { scrollMarginTop: 'calc(var(--rop-object-page-sticky-offset, 0px) + 4px)' } as const;
export const sectionTitleClass = 'min-w-0 [overflow-wrap:anywhere]';
// A wide child (a table) scrolls inside the section body, not the page. An overflow container clips on
// every side, so it gets 4px of padding (cancelled by the negative margin): the focus indicator, drawn
// up to 4px outside a control that fills the body, must not be cut.
export const sectionBodyClass = 'min-w-0 -m-1 overflow-x-auto p-1';

// Keyboard focus lands on a section title after an Anchor Bar jump (programmatic, so the focus indicator shows
// only when the jump came from the keyboard).
export const sectionTitleFocusClass =
  'focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:2px]';

// The Anchor Bar: first child of the scroller, pinned at its top (the negative margins cancel the
// scroller's padding so it spans the full width and sits flush at the top; a sticky offset is measured
// from the padding edge of the scroller, hence the negative one). The sticky level is the
// `stickyLayer` of the overlay scale (a unit test pins the two together). Opaque, or the content
// would show through while scrolling under it.
export const anchorBarClass =
  'sticky -top-4 z-rop-sticky -mx-4 -mt-4 min-w-0 border-b border-rop-border bg-rop-surface sm:-mx-6';
// The list scrolls horizontally on its own (never the page) and never wraps.
export const anchorBarListClass =
  'm-0 flex min-w-0 list-none flex-nowrap gap-1 overflow-x-auto overflow-y-hidden p-0 px-4 sm:px-6';
export const anchorBarItemClass = 'min-w-0 shrink-0';
// 46px tall (padding, line and border): a touch target. A long title is cut by the max width, never wrapped.
export const anchorBarLinkClass =
  'block max-w-64 cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap border-0 border-b-2 border-solid ' +
  'px-3 py-3 text-rop-label font-[500] no-underline rop-hover:bg-rop-surface-subtle active:bg-rop-surface-pressed ' +
  'focus-visible:[outline:2px_solid_var(--color-rop-primary)] focus-visible:[outline-offset:-2px]';
export const anchorBarLinkIdleClass = 'border-transparent text-rop-text-muted rop-hover:text-rop-text active:text-rop-text';
export const anchorBarLinkActiveClass = 'border-rop-primary font-[600] text-rop-primary';
