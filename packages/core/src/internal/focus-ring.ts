// The keyboard focus indicator, one full-literal constant per variant (#863). Full literals on purpose: the CSS build scans
// the sources (comments included) for utilities, so there is no template interpolation and no bare utility name in a
// comment (see list-report-table-styles.ts: avoid the words of the shadow-like and contour utilities here). The declaration
// is the CSS contour property only, never one of the box-shading utilities (those make Tailwind v4 emit global `--tw-*` defaults, see
// button/Button.tsx), gated on `:focus-visible` (keyboard only, never on click) or on `:has(:focus-visible)` for a box
// that owns the indicator of the control inside it. Its colour is `--color-rop-focus` (independent of the primary, so a
// light primary does not turn the line into a faint one). In forced-colors mode the system `Highlight` colour is used.
// Design principle 6: docs/design-principles.md.
// A consumer that joins a constant to its own classes at module level (`'a ' + FOCUS_RING_INSET`) wraps the expression in
// a pure-annotated arrow called on the spot, as internal/icons.tsx does: a bundler cannot prove a `+` on an imported
// binding free of side effects, so without the annotation that string (and the ring) stays in the bundle of every export
// of the package, which the per-import bundle budget catches.

/** 2px line drawn inside the contour (offset -2px): light controls, items, regions. */
export const FOCUS_RING_INSET =
  'focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:-outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight]';

/** As INSET, in the error colour: on focus the 1px red border of an invalid field becomes a 2px red line (it thickens). */
export const FOCUS_RING_INSET_ERROR =
  'focus-visible:[outline:2px_solid_var(--color-rop-error)] focus-visible:-outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight]';

/**
 * Colour only, joined to INSET on a field (#1032, #1034): on a control carrying `aria-invalid` the focus line is in the
 * error colour, so its 1px red border becomes a 2px red line, and it turns to the focus colour the moment the field
 * becomes valid, without moving anything. Its forced-colors rule has the same selector, so it comes after the error
 * colour and keeps `Highlight`.
 */
export const FOCUS_RING_INVALID =
  'aria-invalid:focus-visible:[outline-color:var(--color-rop-error)] forced-colors:aria-invalid:focus-visible:[outline-color:Highlight]';

/** White (`primary-contrast`) line inside a filled control (offset -4px, clear of its 2px border). */
export const FOCUS_RING_FILLED =
  'focus-visible:[outline:2px_solid_var(--color-rop-primary-contrast)] focus-visible:-outline-offset-4 forced-colors:focus-visible:[outline-color:Highlight]';

/** As FILLED, for the extra-small filled control (offset -3px). */
export const FOCUS_RING_FILLED_XS =
  'focus-visible:[outline:2px_solid_var(--color-rop-primary-contrast)] focus-visible:-outline-offset-3 forced-colors:focus-visible:[outline-color:Highlight]';

/**
 * Joined to INSET on a control that is filled while selected (`aria-checked`, a pill of the FilterBar): the line of FILLED, which the
 * browser applies only then.
 */
export const FOCUS_RING_SELECTED =
  'aria-checked:focus-visible:[outline-color:var(--color-rop-primary-contrast)] aria-checked:focus-visible:-outline-offset-4 forced-colors:aria-checked:focus-visible:[outline-color:Highlight]';

/**
 * As INSET, in the colour of the control's content (`currentColor`): transparent and icon-only buttons, whose line
 * follows their label or icon, a consumer text colour included (#1031, #866).
 */
export const FOCUS_RING_CONTENT =
  'focus-visible:[outline:2px_solid_currentColor] focus-visible:-outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight]';

/** Inside a trigger whose selection indicator is a 2px border: 1px clear of it (offset -5px). */
export const FOCUS_RING_INSET_DEEP =
  'focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:-outline-offset-5 forced-colors:focus-visible:[outline-color:Highlight]';

/**
 * The highlighted item of a menu or of a list of options (offset -3px: at -2px the background of the next item touches
 * it), above its highlighted background. The item has the DOM focus (Menu, Select) or the mark `data-rop-key-active`
 * (Combobox, MultiSelect, whose focus stays on the input). Never while the highlight follows the pointer: the panel then
 * has `data-rop-pointer` (a browser matches `:focus-visible` on the item under the pointer when the list was opened from
 * the keyboard). See internal/item-focus.ts.
 */
export const FOCUS_RING_ITEM =
  '[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline:2px_solid_var(--color-rop-focus)] [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:-outline-offset-3 ' +
  'forced-colors:[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline-color:Highlight]';

/**
 * A link and an `inline` Button: the text in the contrast colour on a background in the focus colour, with no size, border
 * or padding of its own, so nothing moves. Important: it wins over the hover and pressed colours of the control. The
 * transparent contour is for forced colours, which remove the background. `clone` gives every line of a wrapped link its
 * own corners; it is there without focus too (a link with padding would move otherwise).
 */
export const FOCUS_FILL_LINK =
  'focus-visible:bg-rop-focus! focus-visible:text-rop-primary-contrast! focus-visible:rounded-[2px] focus-visible:[outline:2px_solid_transparent] focus-visible:outline-offset-0 ' +
  'forced-colors:focus-visible:[outline-color:Highlight] supports-[box-decoration-break:clone]:[box-decoration-break:clone]';

/** 2px line 2px outside the contour: today's geometry, only for a choice control without a label outside a table cell. */
export const FOCUS_RING_OUTSET =
  'focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight]';

/** INSET for a box that owns the indicator of the input inside it (`:has(input:focus-visible)`): the MultiSelect (#1034). */
export const FOCUS_RING_INSET_WITHIN =
  'has-[input:focus-visible]:[outline:2px_solid_var(--color-rop-focus)] has-[input:focus-visible]:-outline-offset-2 forced-colors:has-[input:focus-visible]:[outline-color:Highlight]';

/** INVALID for such a box, joined to INSET_WITHIN: the box carries `data-invalid` (the `aria-invalid` is on its input). */
export const FOCUS_RING_INVALID_WITHIN =
  'data-[invalid]:has-[input:focus-visible]:[outline-color:var(--color-rop-error)] forced-colors:data-[invalid]:has-[input:focus-visible]:[outline-color:Highlight]';

/**
 * INSET for the label of a choice control (Checkbox, Radio, #1035), around the box and its inline text. The box
 * is in the first child of the label: a link, a button or a text field inside the text draws its own line, not this one.
 * The text keeps 4px of padding at its end as room for the line, focused or not, so nothing moves on focus.
 */
export const FOCUS_RING_LABEL =
  'has-[>:first-child_input:focus-visible]:[outline:2px_solid_var(--color-rop-focus)] has-[>:first-child_input:focus-visible]:-outline-offset-2 ' +
  'forced-colors:has-[>:first-child_input:focus-visible]:[outline-color:Highlight]';

/**
 * As LABEL, for the Switch (#1091), whose track fills the row to its edges: the line is 2px outside the label's `::after`,
 * where the line of the track would be, and the owner ends that pseudo-element 4px before the end of the label.
 */
export const FOCUS_RING_LABEL_AFTER =
  'has-[>:first-child_input:focus-visible]:after:[outline:2px_solid_var(--color-rop-focus)] has-[>:first-child_input:focus-visible]:after:outline-offset-2 ' +
  'forced-colors:has-[>:first-child_input:focus-visible]:after:[outline-color:Highlight]';

/**
 * For the box of such a control, joined to LABEL or LABEL_AFTER on its label (`group/row`): the OUTSET line, which the label removes
 * through `:has()` as it draws its own. A browser without `:has()` applies neither rule, so the box keeps its line.
 */
export const FOCUS_RING_LABELLED_BOX =
  'focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight] ' +
  'group-has-[:focus-visible]/row:focus-visible:[outline-style:none]';

/**
 * INSET drawn by a box for its focusable direct child marked `data-rop-focus-child`, on the box's `::after`: the owner
 * makes that pseudo-element a positioned box over its own (the line then covers the box of the child) and painted
 * above the child's content and its later siblings, for a scroll region whose edge shades would cover a line of its
 * own (PageInfo cards). The child removes its own line (an entry of the guard's allowlist names it).
 */
export const FOCUS_RING_INSET_OVER_CHILD =
  'has-[>[data-rop-focus-child]:focus-visible]:after:[outline:2px_solid_var(--color-rop-focus)] has-[>[data-rop-focus-child]:focus-visible]:after:-outline-offset-2 ' +
  'forced-colors:has-[>[data-rop-focus-child]:focus-visible]:after:[outline-color:Highlight]';

/**
 * INSET for that child, removed through `:has()` while the box draws the line: a browser without `:has()` applies neither
 * rule, so the child keeps its own line.
 */
export const FOCUS_RING_INSET_CHILD =
  'focus-visible:[outline:2px_solid_var(--color-rop-focus)] focus-visible:-outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight] ' +
  '[&:is(:has(>:focus-visible)>*)]:focus-visible:[outline-style:none]';

/**
 * For a table cell whose only control (a checkbox, a sort button) has the focus: the line is the cell's, 3px inside it so
 * that it clears the edge of the scroll area, and the control draws none, again through `:has()`. With forced colours it is
 * 4px inside: the edge of the scroll area that hides columns is then an opaque 2px line over the cells.
 */
export const FOCUS_RING_CELL =
  'has-[:focus-visible]:[outline:2px_solid_var(--color-rop-focus)] has-[:focus-visible]:-outline-offset-3 ' +
  'forced-colors:has-[:focus-visible]:[outline-color:Highlight] forced-colors:has-[:focus-visible]:-outline-offset-4 [&:has(:focus-visible)_:focus-visible]:[outline-style:none]';

/**
 * As CELL, for a cell whose content is the consumer's: only when the control is a link or a focusable text, the only
 * element of the cell. Any other content (a button, a field, two controls) keeps the line of its own, and a link that is
 * filled while focused (an `inline` Button, marked `data-rop-focus-fill`) keeps its fill alone.
 */
export const FOCUS_RING_CELL_LINK =
  'has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:[outline:2px_solid_var(--color-rop-focus)] has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:-outline-offset-3 ' +
  'forced-colors:has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:[outline-color:Highlight] forced-colors:has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:-outline-offset-4 ' +
  '[&:has(>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible)>div>:focus-visible]:[outline-style:none]';
