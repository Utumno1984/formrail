// The keyboard focus indicator, one full-literal constant per variant (#863). Full literals on purpose: the CSS build scans
// the sources (comments included) for utilities, so there is no template interpolation and no bare utility name in a
// comment (see list-report-table-styles.ts: avoid the words of the shadow-like and contour utilities here). The declaration
// is the CSS contour property only, never one of the box-shading utilities (those make Tailwind v4 emit global `--tw-*` defaults, see
// button/Button.tsx), gated on `:focus-visible` (keyboard only, never on click) or on `:has(:focus-visible)` for a box
// that owns the indicator of the control inside it. Its colour is `--color-rop-focus` (independent of the primary, so a
// light primary does not turn the line into a faint one). In forced-colors mode the system `Highlight` colour is used.
// The look is all in custom properties (tokens.css: `--color-rop-focus*`, `--focus-rop-*`): the constants read them, so
// that a theme changes the look by changing values only.
// Design principle 6: docs/design-principles.md.
// A consumer that joins a constant to its own classes at module level (`'a ' + FOCUS_RING_INSET`) wraps the expression in
// a pure-annotated arrow called on the spot, as internal/icons.tsx does: a bundler cannot prove a `+` on an imported
// binding free of side effects, so without the annotation that string (and the ring) stays in the bundle of every export
// of the package, which the per-import bundle budget catches.

/**
 * A line (2px by default, as every line below) drawn inside the contour: light controls, regions. A box without corners
 * of its own takes some while it has the focus: no specificity, so any radius of its own wins.
 */
export const FOCUS_RING_INSET =
  '[:where(&:focus-visible)]:rounded-(--focus-rop-radius) focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] focus-visible:-outline-offset-(--focus-rop-width) forced-colors:focus-visible:[outline-color:Highlight]';

/** As INSET, in the error colour: on focus the 1px red border of an invalid field becomes a 2px red line (it thickens). */
export const FOCUS_RING_INSET_ERROR =
  'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-error)] focus-visible:-outline-offset-(--focus-rop-width) forced-colors:focus-visible:[outline-color:Highlight]';

/**
 * Colour only, joined to INSET on a field (#1032, #1034): on a control carrying `aria-invalid` the focus line is in the
 * error colour, so its 1px red border becomes a 2px red line, and it turns to the focus colour the moment the field
 * becomes valid, without moving anything. Its forced-colors rule has the same selector, so it comes after the error
 * colour and keeps `Highlight`.
 */
export const FOCUS_RING_INVALID =
  'aria-invalid:focus-visible:[outline-color:var(--color-rop-error)] forced-colors:aria-invalid:focus-visible:[outline-color:Highlight]';

/** White (`primary-contrast`) line inside a filled control (2px inside, clear of its border). */
export const FOCUS_RING_FILLED =
  'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-primary-contrast)] focus-visible:outline-offset-[calc(-2px_-_var(--focus-rop-width))] forced-colors:focus-visible:[outline-color:Highlight]';

/** As FILLED, for the extra-small filled control (1px inside). */
export const FOCUS_RING_FILLED_XS =
  'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-primary-contrast)] focus-visible:outline-offset-[calc(-1px_-_var(--focus-rop-width))] forced-colors:focus-visible:[outline-color:Highlight]';

/**
 * As INSET, in the colour of the control's content (`currentColor`): transparent and icon-only buttons, whose line
 * follows their label or icon, a consumer text colour included (#1031, #866).
 */
export const FOCUS_RING_CONTENT =
  'focus-visible:[outline:var(--focus-rop-width)_solid_currentColor] focus-visible:-outline-offset-(--focus-rop-width) forced-colors:focus-visible:[outline-color:Highlight]';

/**
 * Colour only, joined to the constant of its family on a control that is disabled but stays focusable (`aria-disabled`,
 * with a `disabledReason`, #876): the line takes the colour of the disabled content, `--color-rop-disabled-content`, with
 * the geometry of the family unchanged. A deliberate, scoped rule of design principle 6: WCAG 1.4.11 exempts an inactive
 * control, the line still shows where the focus is, and a line in the focus colour would make the control look
 * available. Its forced-colors rule has the same selector, so it keeps `Highlight`.
 */
export const FOCUS_RING_DISABLED =
  'aria-disabled:focus-visible:[outline-color:var(--color-rop-disabled-content)] forced-colors:aria-disabled:focus-visible:[outline-color:Highlight]';

/** As DISABLED, for a line drawn on the `::after` of a trigger (DEEP, a tab) marked `data-disabled`. */
export const FOCUS_RING_DISABLED_DEEP =
  'data-[disabled]:focus-visible:after:[outline-color:var(--color-rop-disabled-content)] forced-colors:data-[disabled]:focus-visible:after:[outline-color:Highlight]';


/** The INSET line of a region that reaches the edge of what clips it, or a rule: 1px further inside. Joined to INSET. */
export const FOCUS_RING_INSET_CLEAR = 'focus-visible:outline-offset-[calc(-1px_-_var(--focus-rop-width))]';

/**
 * Inside a trigger whose selection indicator is a border (a tab): a line with corners, 3px clear of it, on the trigger's `::after`
 * (the corners of the trigger itself would bend that border).
 */
export const FOCUS_RING_INSET_DEEP =
  'focus-visible:after:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] focus-visible:after:-outline-offset-(--focus-rop-width) forced-colors:focus-visible:after:[outline-color:Highlight] ' +
  'focus-visible:relative focus-visible:after:absolute focus-visible:after:inset-[3px] focus-visible:after:rounded-(--focus-rop-radius) focus-visible:after:pointer-events-none focus-visible:[outline-style:none]';

/**
 * The highlighted item of a menu or of a list of options, from the keyboard: a fill, a bar at its start (its `::after`,
 * so the item is positioned) and, in a theme that gives it a width, a line around it. The item
 * has the DOM focus (Menu, Select) or the mark `data-rop-key-active` (Combobox, MultiSelect, whose focus stays on the
 * input). Never while the highlight follows the pointer: the panel then has `data-rop-pointer` (a browser matches
 * `:focus-visible` on the item under the pointer when the list was opened from the keyboard). Forced colours remove the
 * fill, and the bar would hide a side of the line: the line alone is there, whatever the theme. See internal/item-focus.ts.
 * An item that stays reachable while unavailable (`aria-disabled="true"` or `data-disabled`: a menu item with a reason,
 * any option or item of a family that keeps a disabled one in the arrow-key order) is never blue nor red (#876): its
 * line, whatever width a theme gives it, and its bar are `--color-rop-disabled-content`, and its fill is the neutral
 * `--color-rop-surface-subtle` of the pointer highlight, not the `focus-item` tint. The same scoped rule of design
 * principle 6 as DISABLED; its forced-colors rule has the same selector, so the line keeps `Highlight` there.
 */
export const FOCUS_RING_ITEM =
  '[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline:var(--focus-rop-item-line)_solid_var(--color-rop-focus)] [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:outline-offset-[calc(-1px_-_var(--focus-rop-item-line))] ' +
  '[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:bg-rop-focus-item [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:rounded-rop-sm ' +
  '[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:absolute [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:start-0 [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:inset-y-[3px] ' +
  '[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:w-(--focus-rop-item-bar) [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:rounded-e-full [&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:bg-rop-focus ' +
  'forced-colors:[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline-width:2px] forced-colors:[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:-outline-offset-3 forced-colors:[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline-color:Highlight] forced-colors:[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:hidden ' +
  '[&:is([aria-disabled=true],[data-disabled]):is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline-color:var(--color-rop-disabled-content)] [&:is([aria-disabled=true],[data-disabled]):is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:bg-rop-surface-subtle [&:is([aria-disabled=true],[data-disabled]):is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:after:bg-rop-disabled-content ' +
  'forced-colors:[&:is([aria-disabled=true],[data-disabled]):is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline-color:Highlight]';

/**
 * A link and an `inline` Button: the text on a fill, with a line under it in place of its own. The line is drawn inside
 * the box (no size, border or padding, so nothing moves, and nothing clips it), on every line of a wrapped link. Important:
 * it wins over the hover and pressed colours of the control. The transparent contour is for forced colours, which remove
 * the fill. `clone` gives every line of a wrapped link its own corners; it is there without focus too (a link with padding
 * would move otherwise).
 */
export const FOCUS_FILL_LINK =
  'focus-visible:bg-rop-focus-link! focus-visible:text-rop-focus-link-text! focus-visible:no-underline! focus-visible:[box-shadow:inset_0_calc(var(--focus-rop-link-underline)_*_-1)_0_var(--color-rop-focus)] ' +
  'focus-visible:rounded-[2px] focus-visible:[outline:2px_solid_transparent] focus-visible:outline-offset-0 forced-colors:focus-visible:[outline-color:Highlight] supports-[box-decoration-break:clone]:[box-decoration-break:clone]';

/** A line 2px outside the contour: only for a choice control without a label outside a table cell. */
export const FOCUS_RING_OUTSET =
  'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] focus-visible:outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight]';

/** INSET for a box that owns the indicator of the input inside it (`:has(input:focus-visible)`): the MultiSelect (#1034). */
export const FOCUS_RING_INSET_WITHIN =
  'has-[input:focus-visible]:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] has-[input:focus-visible]:-outline-offset-(--focus-rop-width) forced-colors:has-[input:focus-visible]:[outline-color:Highlight]';

/** INVALID for such a box, joined to INSET_WITHIN: the box carries `data-invalid` (the `aria-invalid` is on its input). */
export const FOCUS_RING_INVALID_WITHIN =
  'data-[invalid]:has-[input:focus-visible]:[outline-color:var(--color-rop-error)] forced-colors:data-[invalid]:has-[input:focus-visible]:[outline-color:Highlight]';

/**
 * INSET for the label of a choice control (Checkbox, Radio, #1035), around the box and its inline text. The box
 * is in the first child of the label: a link, a button or a text field inside the text draws its own line, not this one.
 * The text keeps 4px of padding at its end as room for the line, focused or not, so nothing moves on focus.
 */
export const FOCUS_RING_LABEL =
  'has-[>:first-child_input:focus-visible]:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] has-[>:first-child_input:focus-visible]:-outline-offset-(--focus-rop-width) ' +
  'forced-colors:has-[>:first-child_input:focus-visible]:[outline-color:Highlight]';

/**
 * As LABEL, for the Switch (#1091), whose track fills the row to its edges: the line is 2px outside the label's `::after`,
 * where the line of the track would be, and the owner ends that pseudo-element 4px before the end of the label.
 */
export const FOCUS_RING_LABEL_AFTER =
  'has-[>:first-child_input:focus-visible]:after:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] has-[>:first-child_input:focus-visible]:after:outline-offset-2 ' +
  'forced-colors:has-[>:first-child_input:focus-visible]:after:[outline-color:Highlight]';

/**
 * For the box of such a control, joined to LABEL or LABEL_AFTER on its label (`group/row`): the OUTSET line, which the label removes
 * through `:has()` as it draws its own. A browser without `:has()` applies neither rule, so the box keeps its line.
 */
export const FOCUS_RING_LABELLED_BOX =
  'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] focus-visible:outline-offset-2 forced-colors:focus-visible:[outline-color:Highlight] ' +
  'group-has-[:focus-visible]/row:focus-visible:[outline-style:none]';

/**
 * INSET drawn by a box for its focusable direct child marked `data-rop-focus-child`, on the box's `::after`: the owner
 * makes that pseudo-element a positioned box over its own (the line then covers the box of the child) and painted
 * above the child's content and its later siblings, for a scroll region whose edge shades would cover a line of its
 * own (PageInfo cards). The child removes its own line (an entry of the guard's allowlist names it).
 */
export const FOCUS_RING_INSET_OVER_CHILD =
  'has-[>[data-rop-focus-child]:focus-visible]:after:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] has-[>[data-rop-focus-child]:focus-visible]:after:-outline-offset-(--focus-rop-width) has-[>[data-rop-focus-child]:focus-visible]:after:rounded-(--focus-rop-radius) ' +
  'forced-colors:has-[>[data-rop-focus-child]:focus-visible]:after:[outline-color:Highlight]';

/**
 * INSET for that child, removed through `:has()` while the box draws the line: a browser without `:has()` applies neither
 * rule, so the child keeps its own line.
 */
export const FOCUS_RING_INSET_CHILD =
  'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] focus-visible:-outline-offset-(--focus-rop-width) forced-colors:focus-visible:[outline-color:Highlight] ' +
  '[&:is(:has(>:focus-visible)>*)]:focus-visible:[outline-style:none]';

/**
 * For a positioned table cell whose only control (a sort button) has the focus: the line is the cell's, with corners, on its
 * `::after` (corners of the cell itself would bend its rule), 1px inside it so that it clears the edge of the scroll area,
 * and the control draws none, again through `:has()`. With forced colours it is 2px inside: the edge of the scroll area
 * that hides columns is then an opaque 2px line over the cells.
 */
export const FOCUS_RING_CELL =
  'has-[:focus-visible]:after:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] has-[:focus-visible]:after:-outline-offset-(--focus-rop-width) forced-colors:has-[:focus-visible]:after:[outline-color:Highlight] ' +
  'has-[:focus-visible]:after:absolute has-[:focus-visible]:after:inset-px forced-colors:has-[:focus-visible]:after:inset-0.5 has-[:focus-visible]:after:rounded-(--focus-rop-radius) has-[:focus-visible]:after:pointer-events-none ' +
  '[&:has(:focus-visible)_:focus-visible]:[outline-style:none]';

/**
 * As CELL, for a cell whose content is the consumer's: only when the control is a link or a focusable text, the only
 * element of the cell. Any other content (a button, a field, two controls) keeps the line of its own, and a link that is
 * filled while focused (an `inline` Button, marked `data-rop-focus-fill`) keeps its fill alone.
 */
export const FOCUS_RING_CELL_LINK =
  'has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)] has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:-outline-offset-(--focus-rop-width) forced-colors:has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:[outline-color:Highlight] ' +
  'has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:absolute has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:inset-px forced-colors:has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:inset-0.5 has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:rounded-(--focus-rop-radius) has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:after:pointer-events-none ' +
  'has-[>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible]:relative ' +
  '[&:has(>div>:is(a,span):only-child:not([data-rop-focus-fill]):focus-visible)>div>:focus-visible]:[outline-style:none]';

/**
 * For a table cell: a checkbox or a radio without a label in it draws its OUTSET line as a 28px box around it, smaller in
 * a row too low for it.
 */
export const FOCUS_RING_CELL_CHOICE =
  '[&_label>:only-child_input:not([role=switch]):focus-visible]:[outline-offset:calc((min(28px,var(--rop-list-report-row-height)_-_4px)_-_14px)_/_2_-_var(--focus-rop-width))]';
