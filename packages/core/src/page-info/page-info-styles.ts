// Class names of PageInfo, kept apart from its logic. Full literals on purpose (the CSS build scans the sources,
// comments included, so no utility word is written in a comment). Logical properties only: the row mirrors in RTL.

// The root positions the edge shades. In the cards mode it is also the size container the cards query: from 40rem of
// its own width the cards wrap on a grid, below it they stay on one line and scroll sideways.
// In the cards mode the root also draws the focus line of the scroller (principle 6): the 2px line 2px inside its box,
// on its `::after`, the last box of the row, so it is painted above the cards, their icons and the shades wherever the
// cards are scrolled. The pseudo-element is always there, its line transparent until the scroller has the keyboard
// focus: the focus only changes a colour, never the boxes nor the layers the browser paints them on. Forced colours keep
// that transparency (the adjustment is off on the pseudo-element) and draw the focused line in the system colour.
export const rootClass = 'relative min-w-0 max-w-full font-rop-sans text-rop-body text-rop-text';
export const rootCardsClass =
  '@container after:pointer-events-none after:absolute after:inset-0 after:forced-color-adjust-none ' +
  'after:[outline:2px_solid_transparent] after:-outline-offset-2 ' +
  'has-[>[data-rop-page-info-scroller]:focus-visible]:after:[outline-color:var(--color-rop-focus)] ' +
  'forced-colors:has-[>[data-rop-page-info-scroller]:focus-visible]:after:[outline-color:Highlight]';

// The scroller. In the cards mode it scrolls sideways (with a thin native scrollbar, so a mouse with no sideways
// wheel can still scroll), and it is a focus stop only while it scrolls (`tabIndex` set by the component). It draws no
// line of its own: the root draws it, above everything in the row. The 4px padding keeps the cards clear of that line.
// It is positioned, so the visually hidden text of an absent value (absolutely placed) is held and clipped by it, and
// never widens the page from a card scrolled out of view. While it scrolls it is on a compositor layer of its own from
// the start (a will-change hint): Chrome otherwise moves it to one when it takes the focus, and the cards in view are
// drawn again with their rounded corners one anti-aliasing step off, a change on focus that is not the focus line
// (measured by e2e/visual/page-info-focus.spec.ts).
export const scrollerFlatClass = 'min-w-0';
export const scrollerCardsClass =
  'peer relative min-w-0 overflow-x-auto overflow-y-hidden p-1 [outline:none] [will-change:scroll-position] [scrollbar-width:thin] ' +
  '@min-[40rem]:overflow-visible @min-[40rem]:[will-change:auto]';

// The list. Flat: one wrapping line of running text. Cards: one line as wide as its cards (so the scroller's observer
// sees it grow), then a grid of equal columns from 40rem.
export const listFlatClass = 'm-0 flex list-none flex-wrap gap-x-2 gap-y-1 p-0';
export const listCardsClass =
  'm-0 flex w-max min-w-full list-none gap-2 p-0 ' +
  '@min-[40rem]:grid @min-[40rem]:w-auto @min-[40rem]:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]';

// An item. Flat: label and value side by side. Cards: a stable width below 40rem (a value that grows never moves the
// other cards), the label line above the value. A long word wraps, never a silent cut.
export const itemFlatClass = 'flex min-w-0 items-start gap-1 [overflow-wrap:anywhere]';
export const itemCardsClass =
  'flex w-36 min-w-0 shrink-0 flex-wrap content-start items-start gap-x-1.5 rounded-rop-md border border-solid ' +
  'border-rop-border-subtle bg-rop-surface px-3 py-2 text-rop-caption text-rop-text-muted [overflow-wrap:anywhere] ' +
  '@min-[40rem]:w-auto';

// The separator before every flat item but the first; never in the cards mode.
export const separatorClass = 'me-1 text-rop-text-muted';

// The decorative icon: the small step of the icon scale, on the middle of the capitals of the label line.
export const iconClass = 'text-rop-text-muted [&_svg]:size-(--icon-rop-sm)';

export const labelFlatClass = 'min-w-0 text-rop-text-muted';
export const labelCardsClass = 'min-w-0 flex-1';

// The value never uses the primary colour nor the size of a title (principle 8): body size in the flat row, the
// smallest title step in a card. Tabular figures, so a live count does not change width digit by digit.
export const valueFlatClass = 'min-w-0 font-semibold tabular-nums';
export const valueCardsClass = 'min-w-0 basis-full font-semibold tabular-nums text-rop-title-sm text-rop-text';

// The edge shades of the cards scroller: a 12px fade on each clipped side, shown only while the scroller has the
// attribute of that edge (written by `useOverflowEdges`). Each hangs 4px inside the scroller, clear of its focus line.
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
  'not-supports-[color:color-mix(in_srgb,red,blue)]:before:bg-[linear-gradient(to_right,transparent,var(--color-rop-text),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,red,blue)]:before:opacity-24 ' +
  'motion-safe:[transition-property:opacity,visibility] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] forced-colors:border-s-2 forced-colors:border-[CanvasText] ' +
  'peer-data-[rop-overflow-start]:visible peer-data-[rop-overflow-start]:opacity-100';
export const shadeEndClass =
  'pointer-events-none absolute inset-y-1 end-1 w-3 overflow-hidden invisible opacity-0 ' +
  'before:absolute before:inset-y-0 before:-end-3 before:w-6 ' +
  'before:bg-[linear-gradient(to_right,transparent,color-mix(in_srgb,var(--color-rop-text)_24%,transparent),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,red,blue)]:before:bg-[linear-gradient(to_right,transparent,var(--color-rop-text),transparent)] ' +
  'not-supports-[color:color-mix(in_srgb,red,blue)]:before:opacity-24 ' +
  'motion-safe:[transition-property:opacity,visibility] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)] forced-colors:border-e-2 forced-colors:border-[CanvasText] ' +
  'peer-data-[rop-overflow-end]:visible peer-data-[rop-overflow-end]:opacity-100';
