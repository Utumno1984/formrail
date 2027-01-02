import { FOCUS_RING_CONTENT, FOCUS_RING_INSET, FOCUS_RING_INSET_CHILD, FOCUS_RING_INSET_DEEP, FOCUS_RING_INSET_OVER_CHILD } from '../internal/focus-ring';
// Class names of the Object Page layout, kept apart from its logic. Full literals on purpose, and no
// bare utility name in a comment (the CSS build scans the sources, comments included).

// A flex column that takes the height of its parent: the parent's when it has one, the content's when
// it does not (the document then scrolls: still one scroller). The zero minimum height lets the scroll
// area shrink and scroll instead of pushing the footer slot out.
export const rootClass = 'flex h-full min-h-0 min-w-0 max-w-full flex-col font-rop-sans text-rop-body text-rop-text';

// The box around the scroller, which does not scroll: its `::after` draws the focus line of the scroller over the pinned
// area (the sticky level of the overlay scale, later in the tree). Its smallest height is 0, except in the body of a
// Dialog or Sheet with the keyboard open, which gives one (`OBJECT_PAGE_ROOM` in `internal/modal.tsx`) and scrolls the
// page past it (#615).
export const scrollerFrameClass = /* @__PURE__ */ (() =>
  'relative flex min-h-[var(--rop-object-page-min-height,0px)] flex-1 flex-col after:pointer-events-none after:absolute after:inset-0 after:z-rop-sticky ' +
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
// The last rule: a Field has an inline top margin of 0.5rem, which knows nothing of the pinned area; when it brings
// itself back into view it must land below that, hence the important one. A Field is told by the values of its
// `data-state`, an attribute other components have too (open, checked): those keep a margin of their own. A dialog opened
// from the page is mounted outside the scroller: its Fields keep their own. So does a Field given a top scroll margin
// by the application (`data-rop-own-scroll-margin`).
export const scrollerClass = /* @__PURE__ */ (() =>
  'grid min-h-0 flex-1 grid-cols-1 content-start gap-6 overflow-y-auto overflow-x-hidden px-4 pt-4 sm:px-6 ' +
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
// itself, overridable with a `className`) is the smallest height of the actions row; the 1px border
// comes on top of it (the library sets no box-sizing). From 640px the row is the whole footer;
// below it a message row (no height without a message, #789) sits above the actions, which share the row in equal
// parts. Actions that do not fit in one row wrap and the bar grows upward (#1201): the scroller above it shrinks by as
// much, so the content below the edge is reached by scrolling (nothing scrolls by itself, a focused field included). The
// rules of the actions and of the message beside them are component classes in styles/controls.css (`rop-op-footer-*`).
export const footerClass = /* @__PURE__ */ (() =>
  '[--rop-object-page-footer-height:3.5rem] flex min-w-0 flex-col border-t border-rop-border bg-rop-surface px-4 ' +
  'font-rop-sans text-rop-body text-rop-text ' +
  'sm:min-h-(--rop-object-page-footer-height) sm:flex-row sm:flex-wrap sm:content-center sm:items-center sm:gap-x-4 sm:px-6 ' +
  // The region takes the focus by program when the details control goes away with no message left.
  FOCUS_RING_INSET)();
export const footerHiddenClass = 'invisible';
// The message row. Below 640px it takes no height without a message: the bar grows upward when one arrives (the
// content being read does not move; the bottom gap follows the bar), with the details control (2rem) under the text.
// From 640px the 3.5rem footer row already holds two lines, with the control beside the text.
export const footerMessageClass = 'rop-op-footer-message flex min-w-0 flex-col sm:flex-row sm:items-center sm:gap-2';
// The live region inside the row: the icon, the tone name and the text, never the "Show details" control (a
// sibling), so the control is not announced as part of the message.
export const footerStatusClass = 'flex min-w-0 items-center gap-2 sm:flex-1';
export const footerStatusErrorClass = 'flex min-w-0 items-start gap-2 sm:flex-[0_1_auto]';
// The control sits under the text below 640px (a column beside it would squeeze the message to four words per line).
// On a coarse pointer its hit area is 44px tall (a pseudo-element: the 2rem row does not grow).
export const footerDetailsButtonClass =
  // Phone: indented to the start of the text (the icon and its gap), 4px under it; the 44px band (30 + 5 + 9, from the padding box) sits
  // between the text and the actions row, covering neither.
  "mt-1 mb-[9px] ms-[calc(var(--icon-rop-md)+0.5rem-0.6875rem)] sm:mb-0 sm:ms-0 sm:mt-0 shrink-0 self-start sm:self-auto pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-top-[5px] pointer-coarse:after:-bottom-[9px] pointer-coarse:after:content-['']";
export const footerActionsClass = 'rop-op-footer-actions';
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
  warning: 'text-rop-warning',
  error: 'text-rop-error',
} as const;

// The rules that depend on a state (pinned, condensed) or on the width are component classes in styles/controls.css
// (`rop-op-header*`); the box of the header, which a consumer `className` may override, is the utilities here.
//
// Below 640px (#1185): the actions sit at the end of the title row only when the title and the status fit on one line
// beside them, otherwise under them, filling the row, and the title has the whole width. The natural width of the
// title row decides (a flex basis of its content), in CSS alone; a plain text subtitle counts for its length less
// 20rem and at least 12rem: a longer one, which would be a tall narrow column beside them, sends them under it. One
// with an element in it, which may start new lines, counts for its whole length. The condensed row is a grid, where
// that width plays no part: a cut title keeps its actions beside. Beside, the title takes all the free room (its
// share is 9999 to 1); under it, the actions grow. An icon-only action stays square. At every width the actions are
// as tall as their content, whatever alignment or height a `className` asks for: the room under the subtitle is
// measured from them, and as tall as the header they would make it grow without end. The title row has 4px above, so
// that its 28px line is level with a 36px button.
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
// The line of actions has 4px of room around it, cancelled by the margin, so that it does not cut a focus line.
export const headerClass = 'rop-op-header relative -mx-4 -mt-4 bg-rop-surface px-4 pt-4 pb-2 sm:-mx-6 sm:px-6 flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2 sm:flex-row sm:justify-between sm:gap-4';
// Below 640px, under a level 1 title (which is smaller there), the actions keep 12px above them.
export const headerFirstLevelClass = 'gap-y-3';
// From 640px the identity block takes the free room but never less than 16rem: below that the actions wrap.
export const headerIdentityClass = 'rop-op-header-identity flex min-w-0 flex-col gap-1 pb-(--rop-object-page-header-room,0px)';
// Pinned, an opaque layer behind the title row covers the subtitle under it, in the padding above it (all of it) and in
// the gap below it. The level is inside the header's own: above anything positioned in the subtitle.
export const headerTitleRowClass = 'rop-op-header-row flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1';
// A very long title wraps (it is the identity of the object); only the condensed row cuts it, for the eye.
// On a phone a level 1 title is 20px instead of 24px, and any title 16px in the condensed row: two fixed sizes.
export const headerTitleClass = 'rop-op-header-title min-w-0 [overflow-wrap:anywhere]';
// With a way back: the arrow and the title are one part of the title row, still its first child, so the page measures the
// title as it does without the arrow.
export const headerLeadClass = 'rop-op-header-lead';
// Under the pointer it is as a ghost button.
export const headerBackClass = /* @__PURE__ */ (() => 'rop-op-header-back rop-btn-ghost ' + FOCUS_RING_CONTENT)();
export const headerTopClass = /* @__PURE__ */ (() => 'rop-op-header-top ' + FOCUS_RING_INSET)();
export const headerStatusClass = 'rop-op-header-status';
// The title takes the focus when the footer hides with the focus inside it (programmatic, so the
// focus indicator shows only after a keyboard gesture). 4px of room around it for the line, cancelled by the negative
// margin: nothing moves.
export const headerTitleFocusClass = /* @__PURE__ */ (() => '-m-1 rounded-rop-sm p-1 ' + FOCUS_RING_INSET)();
/** Marks the part of a pinned header that scrolls away. */
export const SUBTITLE_ATTR = 'data-object-page-subtitle';
export const headerSubtitleClass = 'rop-op-header-subtitle min-w-0 text-rop-text-muted [overflow-wrap:anywhere]';
// Beside the identity block the actions keep their max-content width: shrunk to min-content (a Button breaks
// anywhere) a long title squeezes "Approve" into "Appro" / "ve" at tablet width. They stay flush right when
// wrapped below, and never exceed the row (their own wrap handles a very long set).
export const headerActionsClass = 'rop-op-header-actions flex min-w-0 flex-wrap items-center gap-2';
// The actions given as data (`ObjectPageActions`): the bar in that group, and the empty element that is as wide as their share.
export const actionsBarClass = 'rop-op-actions';
export const headerShareClass = 'rop-op-header-share';

// Sections stop below the pinned area (`use-pinned-area.ts` sets the variable).
export const sectionClass = 'flex min-w-0 flex-col gap-3';
// A section stops this many px below the pinned area, so the focus line of its title (in the 4px of room around it)
// is not hidden under it.
// A plain literal (not built from the constant): a string built at load time is kept in the bundle of
// every export; a unit test pins the two together.
export const SECTION_GAP_PX = 4;
export const sectionStyle = { scrollMarginTop: 'calc(var(--rop-object-page-sticky-offset, 0px) + 4px)' } as const;
export const sectionTitleClass = 'rop-op-section-title min-w-0 [overflow-wrap:anywhere]';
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
  'sticky -top-4 -mx-4 -mt-4 min-w-0 bg-rop-surface sm:-mx-6 print:static!';
// After the header: right below it (the margin cancels the grid's gap), pinned under the height the header keeps. With
// a header pinned alone, for lack of room, the bar scrolls away, under it: a grid item keeps its level
// without a position, so it has one only while it is pinned.
export const anchorBarFirstClass = 'z-rop-sticky';
export const anchorBarBelowHeaderClass =
  '-mt-6 top-[calc(var(--rop-object-page-header-height,0px)-1rem)] [&:is([data-object-page-pinned=alone]+*)]:static data-object-page-pinned:z-rop-sticky';
// One line of 2px (#1188), as in `Tabs`: the box around the list draws the grey, and the link of the current section its
// own part in the primary colour. An idle link does not paint the grey again (a step at a fractional pixel density): its
// line is transparent and its background stops above it.
// The list scrolls horizontally on its own (never the page) and never wraps (see `internal/scroll-edges.tsx`).
export const anchorBarListClass = 'm-0 flex min-w-0 list-none flex-nowrap gap-1 overflow-y-hidden p-0 px-4 sm:px-6';
export const anchorBarItemClass = 'min-w-0 shrink-0';
// 46px tall (padding, text and the 2px line): a touch target. A long title is cut by the max width, never wrapped.
export const anchorBarLinkClass = /* @__PURE__ */ (() =>
  'relative block max-w-64 cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap border-0 border-b-2 border-solid ' +
  'px-3 py-3 text-rop-label font-[500] no-underline rop-hover:bg-rop-surface-subtle active:bg-rop-surface-pressed ' +
  FOCUS_RING_INSET_DEEP)();
export const anchorBarLinkIdleClass = 'border-transparent bg-clip-padding forced-colors:border-[CanvasText] text-rop-text-muted rop-hover:text-rop-text active:text-rop-text';
export const anchorBarLinkActiveClass = 'border-rop-primary forced-colors:border-[Highlight] font-[600] text-rop-primary-text';

// The panel with the whole message (#789). Popover from 640px: capped by the room around the control and by the visual
// viewport (style); the text scrolls inside it. Radix Popover, as the other popovers of the system.
export const footerPanelClass =
  'flex w-[min(32rem,var(--radix-popover-content-available-width))] max-w-(--radix-popover-content-available-width) flex-col ' +
  'overflow-hidden rounded-rop-md border border-rop-border-subtle bg-rop-surface font-rop-sans text-rop-body text-rop-text ' +
  '[box-shadow:0_4px_16px_rgb(0_0_0/0.2)] motion-safe:data-[state=open]:animate-rop-overlay-in';
export const footerPanelBodyClass = /* @__PURE__ */ (() =>
  'min-h-0 flex-1 overflow-y-auto px-6 py-4 [overflow-wrap:anywhere] ' + FOCUS_RING_INSET)();
