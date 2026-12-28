import { FOCUS_RING_INSET, FOCUS_RING_INSET_CHILD, FOCUS_RING_INSET_DEEP, FOCUS_RING_INSET_OVER_CHILD } from '../internal/focus-ring';
// Class names of the Object Page layout, kept apart from its logic. Full literals on purpose, and no
// bare utility name in a comment (the CSS build scans the sources, comments included).

// A flex column that takes the height of its parent: the parent's when it has one, the content's when
// it does not (the document then scrolls: still one scroller). The zero minimum height lets the scroll
// area shrink and scroll instead of pushing the footer slot out.
export const rootClass = 'flex h-full min-h-0 min-w-0 max-w-full flex-col font-rop-sans text-rop-body text-rop-text';

// The box around the scroller, which does not scroll: its `::after` draws the focus line of the scroller over the pinned
// area (the sticky level of the overlay scale, later in the tree).
//
// Its `::before` is the other half of the scroller's grid track (below): a percentage counts as nothing while a page as
// wide as its content is being measured, and that page came out 1rem too narrow. The 1rem of the `::before` counts in
// that measure; in the layout the scroller asks for the whole row and the `::before`, which gives way first (hence the
// number), shrinks to nothing. It is there at every width: one that comes and goes at 640px makes Firefox rebuild the
// scroller and lose the place of the content.
export const scrollerFrameClass = /* @__PURE__ */ (() =>
  'relative flex min-h-0 min-w-0 flex-1 before:shrink-9999999 sm:before:w-4 after:pointer-events-none after:absolute after:inset-0 after:z-rop-sticky ' +
  FOCUS_RING_INSET_OVER_CHILD)();

// The one scroller: header and sections scroll together inside it. A single-column grid with a zero
// minimum column width: a wide child scrolls inside its own section, never widens the page.
//
// Focus not obscured (WCAG 2.4.12): every element of the scroller outside the pinned header and Anchor Bar (marked
// with `data-object-page-pinned` while they are pinned) has a scroll margin, honoured by the browser's own focus scrolling and by
// `scrollIntoView`: at the top, the published pinned height plus 0.5rem (the focus indicator reaches 4px out,
// and air); at the bottom, the virtual keyboard's height plus the same 0.5rem (the same margins a Field gives
// itself). Margins on the elements, not padding on the scroller: a scroll padding would add up with the
// sections' own margin (which already holds the pinned height) and stop a section twice as low. The controls
// of the pinned area are left out: they are stuck at the top, and a margin there would make the browser scroll the
// page to "reveal" them. `use-focus-not-obscured.ts` covers the engine that ignores these margins for a
// control already partly in view.
//
// From 640px the 0.5rem more at each side comes from the grid track, not from the padding: a scroller that changes its
// padding makes the browser give up keeping the content in place (scroll anchoring) for that layout, and a phone turned
// while scrolled moved it by the growth of the header. One track, not a narrow one at each side: text and the children of
// an element without a box of its own (a form that only groups) cannot be given a column, and would land in the first. A zero minimum:
// with the percentage alone, wide content would widen a flex parent that has no minimum width of its own.
// No class here has a plain name that another width overrides: in an application with the same utilities in a later
// layer, its copy would win at every width (the basis is important for the same reason: `flex-1` sets one too).
//
// The last rule: a Field has an inline top margin of 0.5rem, which knows nothing of the pinned area; when it brings
// itself back into view it must land below that, hence the important one. A Field is told by the values of its
// `data-state`, an attribute other components have too (open, checked): those keep a margin of their own. A dialog opened
// from the page is mounted outside the scroller: its Fields keep their own. So does a Field given a top scroll margin
// by the application (`data-rop-own-scroll-margin`).
export const scrollerClass = /* @__PURE__ */ (() =>
  'grid min-h-0 flex-1 basis-full! grid-cols-[minmax(0,1fr)] content-start justify-center gap-6 overflow-y-auto overflow-x-hidden px-4 pt-4 ' +
  'sm:grid-cols-[minmax(0,calc(100%-1rem))] ' +
  FOCUS_RING_INSET_CHILD + ' ' +
  '[&_:not([data-object-page-pinned]):not([data-object-page-pinned]_*)]:scroll-mt-[calc(var(--rop-object-page-sticky-offset,0px)+0.5rem)] ' +
  '[&_:not([data-object-page-pinned]):not([data-object-page-pinned]_*)]:scroll-mb-[calc(var(--rop-keyboard-inset,0px)+0.5rem)] ' +
  '[&_:is([data-state=default],[data-state=disabled],[data-state=forced],[data-state=locked]):not([data-object-page-pinned]_*,[data-rop-own-scroll-margin])]:scroll-mt-[calc(var(--rop-object-page-sticky-offset,0px)+0.5rem)]!')();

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
export const footerClass = /* @__PURE__ */ (() =>
  '[--rop-object-page-footer-height:3.5rem] flex min-w-0 flex-col border-t border-rop-border bg-rop-surface px-4 ' +
  'font-rop-sans text-rop-body text-rop-text ' +
  'sm:h-(--rop-object-page-footer-height) sm:flex-row sm:items-center sm:gap-4 sm:px-6 ' +
  // The region takes the focus by program when the details control goes away with no message left.
  FOCUS_RING_INSET)();
export const footerHiddenClass = 'invisible';
// The message row. Below 640px it takes no height without a message: the bar grows upward when one arrives (the
// content being read does not move; the bottom gap follows the bar), with the details control (2rem) under the text.
// From 640px the 3.5rem footer row already holds two lines, with the control beside the text.
export const footerMessageClass = 'flex min-w-0 flex-col sm:h-auto sm:flex-1 sm:flex-row sm:items-center sm:gap-2';
// The live region inside the row: the icon, the tone name and the text, never the "Show details" control (a
// sibling), so the control is not announced as part of the message.
export const footerStatusClass = 'flex min-w-0 items-center gap-2 sm:h-auto sm:flex-1';
export const footerStatusErrorClass = 'flex min-w-0 items-start gap-2 sm:h-auto sm:flex-[0_1_auto]';
// The control sits under the text below 640px (a column beside it would squeeze the message to four words per line).
// On a coarse pointer its hit area is 44px tall (a pseudo-element: the 2rem row does not grow).
export const footerDetailsButtonClass =
  // Phone: indented to the start of the text (the icon and its gap), 4px under it; the 44px band (30 + 5 + 9, from the padding box) sits
  // between the text and the actions row, covering neither.
  "mt-1 mb-[9px] ms-[calc(var(--icon-rop-md)+0.5rem-0.6875rem)] sm:mb-0 sm:ms-0 sm:mt-0 shrink-0 self-start sm:self-auto pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-top-[5px] pointer-coarse:after:-bottom-[9px] pointer-coarse:after:content-['']";
export const footerActionsClass =
  'grid h-(--rop-object-page-footer-height) shrink-0 auto-cols-fr grid-flow-col items-center gap-2 [&>*]:min-w-0 ' +
  'sm:flex sm:h-auto sm:shrink-0 sm:justify-end';
// 4px of room on each side (cancelled by the negative margin), so the focus line does not cross the first letter.
export const footerTruncatedClass = /* @__PURE__ */ (() => '-mx-1 px-1 ' + FOCUS_RING_INSET)();
// An error message wraps (two lines, then the details control); the full text stays in the DOM, only the
// visual clamp changes. The measure (80ch) is the text's, without the room for the line, also in an app that sets
// border-box on everything. `[overflow-wrap:anywhere]`: a long unbroken token (an id, a URL) wraps instead of widening.
export const footerErrorTextClass = /* @__PURE__ */ (() =>
  'box-content! block min-w-0 -mx-1 max-w-full px-1 sm:max-w-[80ch] [overflow-wrap:anywhere] ' + FOCUS_RING_INSET)();
export const footerErrorClampClass = 'line-clamp-2';
export const footerToneIconClass = {
  info: 'text-rop-info',
  success: 'text-rop-success',
  error: 'text-rop-error',
} as const;

// Title (and status) above, actions below on a narrow screen; side by side from 640px.
// From 640px the row may wrap: when the identity block (at its minimum basis) and the actions at their natural
// width do not fit together, the actions drop below the identity block instead of being clipped by the scroller.
//
// Pinned (`data-object-page-pinned`, set by `use-pinned-area.ts` when it fits): the header sticks with its top edge
// above the scroller's by half its top padding plus the part that scrolls away (the subtitle), and inside it the title
// row and the actions stick half the padding below that edge, so they stay still while the subtitle slides behind the
// title row. Both offsets are measured from the scroller's content edge, 1rem below its top. The margins cancel the
// scroller's padding and the header has its own: the opaque background spans the width. `data-object-page-edge`: the
// bottom line, drawn without taking height, when no pinned bar draws it. On paper nothing sticks, and the layers
// drawn by pseudo-elements go too: with no positioned parent they would cover the whole page.
//
// Condensed (`data-object-page-condensed`, once the title has scrolled away: below 640px every header taller than the
// row, from 640px one too tall for its share of the page): one row, stuck half the padding below the scroller's edge, in
// a box that keeps its natural height (`--rop-object-page-header-reserved`). Both parts are as tall as the row (`--rop-object-page-header-row`), so they
// share a centre line. The subtitle stays above the edge, out of view (placed from the header: nothing between them is positioned). The title is cut with an ellipsis, the status
// takes what 5rem of title leave and never less than half of the room (text at 200% would leave it none), the actions at most half of the width, in a line that scrolls sideways. Below 640px the
// title comes first: the status is out of sight, still in the accessibility tree, unless the focus is in it or a popup
// opened from it (a menu, a list, a calendar, which takes the focus and is placed from its trigger) is open: a trigger that says it has
// one, or a combobox (a Select says no more than its role). A disclosure left open (expanded, with no popup) does not count: it would keep the title short for good. On paper it is the natural header.
export const headerClass =
  '-mx-4 -mt-4 bg-rop-surface px-4 pt-4 pb-2 sm:-mx-6 sm:px-6 ' +
  'data-object-page-pinned:sticky data-object-page-pinned:top-[calc(-1.5rem-var(--rop-object-page-header-away,0px))] ' +
  'data-object-page-pinned:z-rop-sticky print:static! ' +
  'data-object-page-edge:after:absolute data-object-page-edge:after:inset-x-0 data-object-page-edge:after:bottom-0 ' +
  'data-object-page-edge:after:border-b data-object-page-edge:after:border-rop-border relative print:after:hidden! ' +
  'not-print:data-object-page-condensed:grid not-print:data-object-page-condensed:h-(--rop-object-page-header-reserved) ' +
  'not-print:data-object-page-condensed:grid-cols-[minmax(0,1fr)_fit-content(50%)] not-print:data-object-page-condensed:items-stretch ' +
  'flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-4';
// Side by side the identity block takes the free room but never less than 16rem: below that the actions wrap.
export const headerIdentityClass =
  'not-print:[&:is([data-object-page-condensed]_*)]:pb-0 not-print:[&:is([data-object-page-condensed]_*):only-child]:col-span-full ' +
  'flex min-w-0 flex-col gap-1 pb-(--rop-object-page-header-room,0px) sm:flex-[1_1_16rem]';
// Pinned, an opaque layer behind the title row covers the subtitle under it, in the padding above it (all of it) and in
// the gap below it. The level is inside the header's own: above anything positioned in the subtitle.
export const headerTitleRowClass =
  '[&:is([data-object-page-pinned]>*>*)]:sticky [&:is([data-object-page-pinned]>*>*)]:-top-2 [&:is([data-object-page-pinned]>*>*)]:z-rop-sticky print:static! ' +
  '[&:is([data-object-page-pinned]>*>*)]:before:absolute [&:is([data-object-page-pinned]>*>*)]:before:inset-x-0 ' +
  '[&:is([data-object-page-pinned]>*>*)]:before:-top-4 [&:is([data-object-page-pinned]>*>*)]:before:-bottom-1 ' +
  '[&:is([data-object-page-pinned]>*>*)]:before:-z-rop-sticky [&:is([data-object-page-pinned]>*>*)]:before:bg-rop-surface print:before:hidden! ' +
  'not-print:[&:is([data-object-page-condensed]_*)]:h-[var(--rop-object-page-header-row,min-content)] not-print:[&:is([data-object-page-condensed]_*)]:flex-nowrap not-print:[&:is([data-object-page-condensed]_*)>:first-child]:truncate ' +
  'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1';
// A very long title wraps (it is the identity of the object); only the condensed row cuts it, for the eye.
export const headerTitleClass = 'min-w-0 [overflow-wrap:anywhere]';
export const headerStatusClass =
  "not-print:max-sm:[&:is([data-object-page-condensed='']_*):not(:focus-within,:has(:is([aria-haspopup],[role=combobox])[aria-expanded=true]))]:sr-only not-print:[&:is([data-object-page-condensed]_*)]:max-w-[max(50%,100%-5.75rem)] not-print:[&:is([data-object-page-condensed]_*)]:shrink-0 not-print:[&:is([data-object-page-condensed]_*)]:truncate";
// The title takes the focus when the footer hides with the focus inside it (programmatic, so the
// focus indicator shows only after a keyboard gesture). 4px of room around it for the line, cancelled by the negative
// margin: nothing moves.
export const headerTitleFocusClass = /* @__PURE__ */ (() => '-m-1 rounded-rop-sm p-1 ' + FOCUS_RING_INSET)();
/** Marks the part of a pinned header that scrolls away. */
export const SUBTITLE_ATTR = 'data-object-page-subtitle';
export const headerSubtitleClass =
  'min-w-0 text-rop-text-muted [overflow-wrap:anywhere] not-print:[&:is([data-object-page-condensed]_*)]:absolute not-print:[&:is([data-object-page-condensed]_*)]:inset-x-4 not-print:[&:is([data-object-page-condensed]_*)]:top-0';
// Beside the identity block the actions keep their max-content width: shrunk to min-content (a Button breaks
// anywhere) a long title squeezes "Approve" into "Appro" / "ve" at tablet width. They stay flush right when
// wrapped below, and never exceed the row (their own wrap handles a very long set).
export const headerActionsClass =
  '[&:is([data-object-page-pinned]>*)]:sticky [&:is([data-object-page-pinned]>*)]:-top-2 print:static! ' +
  // Condensed: 4px of room around the line, cancelled by the margin, so that it does not cut a focus line.
  'not-print:[&:is([data-object-page-condensed]_*)]:-top-3! not-print:[&:is([data-object-page-condensed]_*)]:box-content not-print:[&:is([data-object-page-condensed]_*)]:h-[var(--rop-object-page-header-row,min-content)] not-print:[&:is([data-object-page-condensed]_*)]:-m-1 not-print:[&:is([data-object-page-condensed]_*)]:max-w-none not-print:[&:is([data-object-page-condensed]_*)]:flex-nowrap ' +
  'not-print:[&:is([data-object-page-condensed]_*)]:overflow-x-auto not-print:[&:is([data-object-page-condensed]_*)]:overflow-y-hidden not-print:[&:is([data-object-page-condensed]_*)]:p-1 not-print:[&:is([data-object-page-condensed]_*)>*]:shrink-0 ' +
  'flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto sm:max-w-full sm:shrink-0';

// Sections stop below the pinned area (`use-pinned-area.ts` sets the variable).
export const sectionClass = 'flex min-w-0 flex-col gap-3';
// A section stops this many px below the pinned area, so the focus line of its title (in the 4px of room around it)
// is not hidden under it.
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
export const sectionTitleFocusClass = /* @__PURE__ */ (() => '-m-1 rounded-rop-sm p-1 ' + FOCUS_RING_INSET)();

// The Anchor Bar without a header: first child of the scroller, pinned at its top (the negative margins cancel the
// scroller's padding so it spans the full width and sits flush at the top; a sticky offset is measured
// from the padding edge of the scroller, hence the negative one). The sticky level is the
// `stickyLayer` of the overlay scale (a unit test pins the two together). Opaque, or the content
// would show through while scrolling under it.
export const anchorBarClass =
  'sticky -top-4 -mx-4 -mt-4 min-w-0 border-b border-rop-border bg-rop-surface sm:-mx-6 print:static!';
// After the header: right below it (the margin cancels the grid's gap), pinned under the height the header keeps. With
// a header pinned alone, for lack of room, the bar scrolls away, under it: a grid item keeps its level
// without a position, so it has one only while it is pinned.
export const anchorBarFirstClass = 'z-rop-sticky';
export const anchorBarBelowHeaderClass =
  '-mt-6 top-[calc(var(--rop-object-page-header-height,0px)-1rem)] [&:is([data-object-page-pinned=alone]+*)]:static data-object-page-pinned:z-rop-sticky';
// The list scrolls horizontally on its own (never the page) and never wraps.
export const anchorBarListClass =
  'm-0 flex min-w-0 list-none flex-nowrap gap-1 overflow-x-auto overflow-y-hidden p-0 px-4 sm:px-6';
export const anchorBarItemClass = 'min-w-0 shrink-0';
// 46px tall (padding, line and border): a touch target. A long title is cut by the max width, never wrapped.
export const anchorBarLinkClass = /* @__PURE__ */ (() =>
  'block max-w-64 cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap border-0 border-b-2 border-solid ' +
  'px-3 py-3 text-rop-label font-[500] no-underline rop-hover:bg-rop-surface-subtle active:bg-rop-surface-pressed ' +
  FOCUS_RING_INSET_DEEP)();
export const anchorBarLinkIdleClass = 'border-transparent text-rop-text-muted rop-hover:text-rop-text active:text-rop-text';
export const anchorBarLinkActiveClass = 'border-rop-primary font-[600] text-rop-primary';

// The panel with the whole message (#789). Popover from 640px: capped by the room around the control and by the visual
// viewport (style); the text scrolls inside it. Radix Popover, as the other popovers of the system.
export const footerPanelClass =
  'flex w-[min(32rem,var(--radix-popover-content-available-width))] max-w-(--radix-popover-content-available-width) flex-col ' +
  'overflow-hidden rounded-rop-md border border-rop-border-subtle bg-rop-surface font-rop-sans text-rop-body text-rop-text ' +
  '[box-shadow:0_4px_16px_rgb(0_0_0/0.2)] motion-safe:data-[state=open]:animate-rop-overlay-in';
export const footerPanelBodyClass = /* @__PURE__ */ (() =>
  'min-h-0 flex-1 overflow-y-auto px-6 py-4 [overflow-wrap:anywhere] ' + FOCUS_RING_INSET)();
