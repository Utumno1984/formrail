// Reviewed exceptions of the CSS Baseline check (spec §1.13.6, "Progressive-enhancement rule").
//
// The floor is Baseline "Widely available" in the data pinned with `@eslint/css` (see
// scripts/css-baseline-config.mjs). A feature below that floor is used behind `@supports`; the only other way
// in is an entry here, one per feature, each with the reason its use is safe.
//
// Lists (`list`):
//   tailwind       emitted by Tailwind v4 itself, not by a class the sources wrote (maintainer decision on #813,
//                  question 2): the build output is not post-processed.
//   ignorable      the CSS parser drops the declaration (or the rule) when the feature is missing and the
//                  component works the same, only with less polish (maintainer decision on #813, question 1). A
//                  feature whose absence changes behaviour (`animation-timeline`, anchor positioning, View
//                  Transitions) never goes here: it needs a real guard.
//   interoperable  the data marks the feature as not Widely available because it tracks a different form of it,
//                  while the form used here works in every major engine since 2020 or earlier. Scoped as narrowly
//                  as the rule allows (`onlyIn`).
//
// Kinds (`kind`) and where they go:
//   atRule, property, function, selector, propertyValue   `css/use-baseline` options (allowAtRules, ...)
//   vendorProperty, vendorValue, vendorSelector             `formrail-css/baseline-gaps`: prefixed names the
//                                                          data does not know, never allowed silently;
//                                                          `withDeclaration` limits a vendor property or value to
//                                                          rules that also hold that declaration (`value`
//                                                          optional); a vendor value in a custom property counts
//                                                          only for an entry without it, or one naming that custom
//                                                          property
//
// `probe` is a CSS snippet that uses the feature. scripts/css-baseline.mjs lints it WITHOUT this list: if the
// pinned data no longer reports it, the feature is now Widely available and the entry must be removed (the list
// can only shrink). It also fails when the probe still reports with the list (the entry does not cover it) and
// when no source or compiled stylesheet uses the entry any more.
export const CSS_BASELINE_ALLOWLIST = [
  {
    list: 'tailwind',
    kind: 'atRule',
    name: 'property',
    probe: '@property --probe { syntax: "*"; inherits: false; }',
    reason:
      'Tailwind registers its internal --tw-* variables with @property (typed initial values). Without support the at-rule is dropped: the variables stay plain custom properties, and the `@layer properties` block Tailwind emits re-declares their initial values for the engines that lack @property.',
  },
  {
    list: 'ignorable',
    kind: 'property',
    name: 'resize',
    probe: 'a { resize: vertical; }',
    reason:
      'The resize handle of the multi-line text field (`resize-y`, `resize-none` in Textarea). Missing on iOS/iPadOS Safari, where the field keeps its size: typing, scrolling and the value are unaffected.',
  },
  {
    list: 'ignorable',
    kind: 'property',
    name: 'user-select',
    probe: 'a { user-select: none; }',
    reason:
      'Prevents text selection on a drag of a few controls (`select-none`). Safari reads the prefixed -webkit-user-select that Tailwind emits next to it; without either, a drag can select text and nothing else changes.',
  },
  {
    list: 'ignorable',
    kind: 'vendorProperty',
    name: '-webkit-user-select',
    probe: 'a { -webkit-user-select: none; }',
    reason: 'The Safari form of user-select, emitted by Tailwind next to the standard property (see user-select).',
  },
  {
    list: 'ignorable',
    kind: 'property',
    name: 'scrollbar-width',
    probe: 'a { scrollbar-width: none; }',
    reason:
      'Hides the scrollbar of the horizontal tab strip. Without it the scrollbar is visible and the strip still scrolls by wheel, touch and keyboard.',
  },
  {
    list: 'ignorable',
    kind: 'vendorProperty',
    name: '-webkit-text-size-adjust',
    probe: 'html { -webkit-text-size-adjust: 100%; }',
    reason:
      'site-root/landing.css and the sheet of the picking controls (picker-sheet.tsx): stops iOS Safari from enlarging the text of the page, or of some rows, when the phone turns to landscape. Without it the text may be inflated; the page still lays out and works.',
  },
  {
    list: 'ignorable',
    kind: 'vendorValue',
    property: '--font-rop-sans',
    name: '-apple-system',
    probe: ':root { --font-rop-sans: -apple-system, sans-serif; }',
    reason:
      'A font family name in the system font stack of tokens.css, not a CSS feature: an engine that does not know it skips it and uses the next family of the stack.',
  },
  {
    list: 'ignorable',
    kind: 'vendorSelector',
    name: '-webkit-scrollbar',
    probe: 'a::-webkit-scrollbar { display: none; }',
    reason:
      'The Blink/WebKit form of the hidden tab-strip scrollbar (see scrollbar-width). Tailwind emits every utility as its own rule, so an engine that drops the rule drops only this one.',
  },
  {
    list: 'ignorable',
    kind: 'vendorSelector',
    name: '-webkit-search-cancel-button',
    probe: 'a::-webkit-search-cancel-button { appearance: none; }',
    reason:
      'Hides the native clear button that Blink and WebKit draw in a search field (the component draws its own). Engines without the pseudo-element draw no native button either.',
  },
  {
    list: 'ignorable',
    kind: 'vendorSelector',
    name: '-webkit-search-decoration',
    probe: 'a::-webkit-search-decoration { appearance: none; }',
    reason: 'Same as -webkit-search-cancel-button, for the native search-field decoration of Blink and WebKit.',
  },
  {
    list: 'interoperable',
    kind: 'function',
    name: 'fit-content',
    onlyIn: ['grid-template-columns', 'grid-template-rows'],
    probe: 'a { grid-template-columns: fit-content(40%) 1fr; }',
    reason:
      'The data tracks fit-content() on sizing properties (width, height, ...), which only one engine supports. In a grid track list it is part of CSS Grid, Widely available since 2020. Allowed only in grid track lists (formrail-css/baseline-gaps reports it anywhere else).',
  },
  {
    list: 'interoperable',
    kind: 'vendorValue',
    property: 'display',
    name: '-webkit-box',
    withDeclaration: { property: '-webkit-line-clamp' },
    probe: 'a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }',
    reason:
      'Part of the multi-line clamp that Tailwind emits for `line-clamp-*` (display: -webkit-box, -webkit-box-orient, -webkit-line-clamp). The data tracks only the unprefixed `line-clamp`, which no engine ships yet; the prefixed form works in Chrome, Edge, Safari and Firefox (since 68, 2019). Allowed only in a rule that also sets -webkit-line-clamp: elsewhere `-webkit-box` is the legacy flexbox, which is not this entry.',
  },
  {
    list: 'interoperable',
    kind: 'vendorProperty',
    name: '-webkit-box-orient',
    withDeclaration: { property: 'display', value: '-webkit-box' },
    probe: 'a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }',
    reason:
      'Part of the multi-line clamp of `line-clamp-*` (see display: -webkit-box); allowed only in a rule that also sets display: -webkit-box, where it has an effect.',
  },
  {
    list: 'interoperable',
    kind: 'vendorProperty',
    name: '-webkit-line-clamp',
    withDeclaration: { property: 'display', value: '-webkit-box' },
    probe: 'a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }',
    reason:
      'Part of the multi-line clamp of `line-clamp-*` (see display: -webkit-box); allowed only in a rule that also sets display: -webkit-box, where it has an effect.',
  },
];
