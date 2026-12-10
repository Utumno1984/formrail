// Class names of PageInfo, kept apart from its logic. Full literals on purpose (the CSS build scans the sources,
// comments included, so no utility word is written in a comment). Logical properties only: the row mirrors in RTL.

// The root positions the edge shades. In the cards mode it is also the size container the cards query: from 40rem of
// its own width (39.5rem of its content box, inside its 4px padding) the cards wrap onto more rows, below it they stay
// on one line and scroll sideways.
// In the cards mode the root also draws the focus line of the scroller (principle 6): FOCUS_RING_INSET_OVER_CHILD of
// internal/focus-ring.ts, joined in PageInfo.tsx, on the root's `::after`. That pseudo-element is always there, a box
// over the root, the last of the row; the focus only adds the line, never a box nor a layer. The line is 2px inside the
// root, in its 4px padding, around the scroller: the scroller clips the cards at its own edge, 2px inside the line, so
// a card, its text or a shade never passes under the line at any scroll position. Forced colours leave its colour as
// written (the system `Highlight`).
export const rootClass = 'relative min-w-0 max-w-full font-rop-sans text-rop-body text-rop-text';
export const rootCardsClass =
  '@container p-1 after:pointer-events-none after:absolute after:inset-0 supports-[forced-color-adjust:none]:after:forced-color-adjust-none';

// The scroller. In the cards mode it scrolls sideways (with a thin native scrollbar, so a mouse with no sideways
// wheel can still scroll), and it is a focus stop only while it scrolls (`tabIndex` set by the component). It draws no
// line of its own: the root draws it, around it. While the cards scroll (below 40rem) the scroller sits in the root's
// 4px padding: the row lines up with the title and the filters of a page, the cards sit 4px inside it. From 40rem there
// is no region: a negative margin as wide as that padding puts the card edges on the title and the filters. A region
// that keeps the focus past 40rem (it had the focus when its container grew) stays inside the padding until it loses
// the focus, so its line never falls on the cards.
// It is positioned, so the visually hidden text of an absent value (absolutely placed) is held and clipped by it, and
// never widens the page from a card scrolled out of view. While it scrolls it is on a compositor layer of its own from
// the start (a will-change hint): Chrome otherwise moves it to one when it takes the focus, and the cards in view are
// drawn again with their rounded corners one anti-aliasing step off, a change on focus that is not the focus line
// (measured by e2e/visual/page-info-focus.spec.ts).
export const scrollerFlatClass = 'min-w-0';
export const scrollerCardsClass =
  'peer relative min-w-0 overflow-x-auto overflow-y-hidden [outline:none] [will-change:scroll-position] [scrollbar-width:thin] ' +
  '@min-[39.5rem]:-m-1 @min-[39.5rem]:overflow-visible @min-[39.5rem]:[will-change:auto] @min-[39.5rem]:focus:m-0';

// The list. Flat: one wrapping line of running text; it clips sideways (only sideways), so the separator of an item
// that starts a line, drawn in the gap before it, is cut off. Cards: one line as wide as its cards (so the scroller's
// observer sees it grow), then from 40rem the cards wrap onto more rows.
export const listFlatClass = 'm-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 [overflow-x:clip]';
export const listCardsClass = 'm-0 flex w-max min-w-full list-none gap-2 p-0 @min-[39.5rem]:w-auto @min-[39.5rem]:flex-wrap';

// An item. Flat: running text, its icon, label and value on the lines of one paragraph: the value follows the last line
// of its label, after the word space written between them, and moves to the next line, under the label, when it does
// not fit there (see the label and the value below); the space is also the word gap read between label and value.
// Cards: a stable outer width (9rem below 40rem, 10rem from it: a value that changes
// within it never moves the other cards), the label line above the value. The width never depends on the page's box
// sizing: the library ships no reset and declares none (a page's own unlayered reset would override it anyway), so the
// card has no width of its own. It is as wide as its content (min-content, the padding and the border added whatever
// the box sizing), and its content is at least as wide as the value line, which has no padding nor border: the outer
// width less the 0.75rem padding and the 1px border on each side. With the 0.5rem gap between cards, a row of 40rem
// (640px) holds three cards of that width, four from 664px and eight from 1336px. A card is never narrower than its
// value line, so a long amount widens its card instead of breaking inside the number; the label
// wraps between words to the width of the card.
export const itemFlatClass = 'relative min-w-0 [overflow-wrap:break-word]';
export const itemCardsClass =
  'flex w-min shrink-0 flex-wrap content-start items-start gap-x-1.5 rounded-rop-md border border-solid ' +
  'border-rop-border-subtle bg-rop-surface px-3 py-2 text-rop-caption text-rop-text-muted';

// The separator before every flat item but the first, drawn in the gap before the item (as wide as the gap, the dot in
// its middle). On an item that starts a line it falls outside the list and is clipped: a line never starts with a dot.
// Never in the cards mode.
export const separatorClass = 'absolute end-full top-0 w-4 text-center text-rop-text-muted';

// The decorative icon: the small step of the icon scale, on the middle of the capitals of the label line. Flat: a box
// of one text line on the first line of the item, as tall as that line and on its baseline, 0.25rem before the label.
export const iconClass = 'text-rop-text-muted [&_svg]:size-(--icon-rop-sm)';
export const iconFlatClass = 'me-1 inline-block';

// A label wraps between words; a single word longer than the line wraps inside it, never a silent cut. Flat: text of
// the item's paragraph, after its icon: a word that does not fit the rest of a line moves to the next one, and breaks
// inside only when it is wider than the whole row (the break rule of the item). Its last line ends where its text ends,
// so the value that follows it is never pushed to the far edge of a box as wide as the row.
// A plain block element around the whole label (a div or a p with no class and no style) would split that paragraph:
// it is laid out as inline text too. The rule has no specificity, so it only replaces the display of the browser's own
// stylesheet, and the `display` class of a library component inside the label (same layer) is not overridden by it.
// Only an element with no sibling (two blocks stay on two lines), that has content (a coloured bar keeps its box), that
// the browser is not hiding (hidden, a closed popover) and that carries no class or style of its own (a sized box, a
// truncating text, a track keep the box they were given, as outside the label).
export const labelFlatClass =
  'text-rop-text-muted [:where(&_:is(div,p):only-child:not(:empty,[hidden],[popover],[class],[style]))]:inline';
export const labelCardsClass = 'min-w-0 flex-1 [overflow-wrap:anywhere]';

// The value never uses the primary colour nor the size of a title (principle 8): body size in the flat row, the
// smallest title step in a card. Tabular figures, so a live count does not change width digit by digit.
// A value never breaks inside a number: the line-breaking rules of the text never break between digits and their
// group or decimal separators. Flat: one unit of the item's text, never split across the label's line: it stays after
// the last line of its label when it fits there whole, else it moves to the next line, under the label, where it
// is at most as wide as the row and wraps at a space; as a last resort only (a word wider than the whole row, an
// account number in a narrow row) it breaks inside the word, so its text is never cut by the clipping list. It sits on
// the baseline of the label's text. Cards, while they scroll
// (below 40rem): the value stays on one line and the card grows to it. From 40rem the card is as wide as its value on
// one line, capped at the row (the container's width less the card's padding and border, so the card never passes the
// root, with or without the focus clearance): a longer text wraps at a space inside the card, and the same last resort
// applies to a word wider than the row.
export const valueFlatClass = 'inline-block max-w-full font-semibold tabular-nums';
export const valueCardsClass =
  'min-w-[calc(9rem_-_1.5rem_-_2px)] basis-full whitespace-nowrap font-semibold tabular-nums text-rop-title-sm ' +
  'text-rop-text @min-[39.5rem]:w-max @min-[39.5rem]:min-w-[calc(10rem_-_1.5rem_-_2px)] ' +
  '@min-[39.5rem]:max-w-[calc(100cqi_-_1.5rem_-_2px)] @min-[39.5rem]:whitespace-normal @min-[39.5rem]:[overflow-wrap:break-word]';

// The edge shades of the cards scroller: a 12px fade on each clipped side, shown only while the scroller has the
// attribute of that edge (written by `useOverflowEdges`). Each hangs on the edge of the scroller (4px inside the root),
// clear of the focus line.
// The gradient is symmetric and half of it is clipped, so the same literal is right in both directions. Its colour is
// the text colour at 24%, written in the gradient itself (no custom property of the component): without `color-mix()`
// that gradient is dropped and the `@supports not` one, the text colour under a 24% opacity, draws the same shade.
// Forced colours drop the gradient: a 2px line in the text colour on the clipped edge carries the signal (only that side: the
// side width sets its own style, and a style on every side would draw the others at the default medium width, as the
// library ships no CSS reset). The change fades with the feedback motion tokens,
// at once under reduced motion.
export const shadeStartClass =
  'pointer-events-none absolute inset-y-1 start-1 w-3 overflow-hidden invisible opacity-0 ' +
  'before:absolute before:inset-y-0 before:-start-3 before:w-6 ' +
  'before:bg-[linear-gradient(to_right,transparent,color-mix(in_srgb,var(--color-rop-text)_24%,transparent),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,currentcolor,transparent)]:before:bg-[linear-gradient(to_right,transparent,var(--color-rop-text),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,currentcolor,transparent)]:before:opacity-24 ' +
  'motion-safe:[transition-property:opacity,visibility] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] forced-colors:border-s-2 forced-colors:border-[CanvasText] ' +
  'peer-data-[rop-overflow-start]:visible peer-data-[rop-overflow-start]:opacity-100';
export const shadeEndClass =
  'pointer-events-none absolute inset-y-1 end-1 w-3 overflow-hidden invisible opacity-0 ' +
  'before:absolute before:inset-y-0 before:-end-3 before:w-6 ' +
  'before:bg-[linear-gradient(to_right,transparent,color-mix(in_srgb,var(--color-rop-text)_24%,transparent),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,currentcolor,transparent)]:before:bg-[linear-gradient(to_right,transparent,var(--color-rop-text),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,currentcolor,transparent)]:before:opacity-24 ' +
  'motion-safe:[transition-property:opacity,visibility] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] forced-colors:border-e-2 forced-colors:border-[CanvasText] ' +
  'peer-data-[rop-overflow-end]:visible peer-data-[rop-overflow-end]:opacity-100';
