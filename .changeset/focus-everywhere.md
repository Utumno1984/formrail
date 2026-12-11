---
'@formrail/core': minor
---

One keyboard focus indicator across every component, whose look is in custom properties:

- The focus colour is a darker blue (`--color-rop-focus`: `blue-800` instead of `blue-600`).
- Links (Breadcrumb, the skip link, `inline` Button): a pale band behind the text and a 2px line under it.
- Menu items and the options of Select, Combobox and MultiSelect: a pale band and a 3px bar at the start, from the keyboard only; under the pointer they stay grey.
- Tabs, tab panels, Accordion and Collapsible triggers, Anchor Bar links, filter pills, the AppSwitcher button and the AppLauncher tiles draw their line inside the box, with corners where the control has none. A clicked tab draws none.
- Tables: the line of a sort button or of a single link is drawn by its cell, with corners; a checkbox alone in a cell has a 28px box around it, smaller in a row too low for it. Each row action draws its own line, in a button of 34px (no taller than `--rop-list-report-row-height`). A control reached upwards with the keyboard stops below the sticky header with its whole line.
- The scroll areas of the table, Object Page, AppShell, Dialog and Sheet draw their line inside their edge, above sticky headers; the titles of Object Page and Toast draw it inside their box.

A transparent or icon-only Button that is pressed, or whose menu or panel is open (`aria-haspopup` with `data-state="open"`), is a filled plate in the colour of its content.

The scroll container of `ObjectPage` has one more element around it.

The border of the panels of Menu, Select, Combobox, MultiSelect and DatePicker is lighter (`--color-rop-border-subtle`).

The custom properties of the look: `--color-rop-focus`, `--focus-rop-width`, `--focus-rop-radius`, `--color-rop-focus-item`, `--focus-rop-item-bar`, `--focus-rop-item-line`, `--color-rop-focus-link`, `--color-rop-focus-link-text`, `--focus-rop-link-underline`. They change in real time. To have a line alone around the items, and filled links:

```css
:root {
  --color-rop-focus-item: var(--color-rop-surface);
  --focus-rop-item-bar: 0px;
  --focus-rop-item-line: 2px;
  --color-rop-focus-link: var(--color-rop-focus);
  --color-rop-focus-link-text: var(--color-rop-primary-contrast);
  --focus-rop-link-underline: 0px;
}
```
