---
'@formrail/core': minor
---

One keyboard focus indicator across every component:

- Links (Breadcrumb, the skip link, `inline` Button) are filled in the focus colour.
- Menu items and the options of Select, Combobox and MultiSelect draw a focus line, from the keyboard only.
- Tabs, tab panels, Accordion and Collapsible triggers, Anchor Bar links, filter pills, the AppSwitcher button and the AppLauncher tiles draw their line inside the box. A clicked tab draws none.
- Tables: the line of a checkbox, a sort button or a single link is drawn by its cell; each row action draws its own, in a button of 34px (no taller than `--rop-list-report-row-height`). While a cell draws it, the shades on the edges that hide columns are off.
- The scroll areas of the table, Object Page, AppShell, Dialog and Sheet draw their line inside their edge, above sticky headers; the titles of Object Page and Toast draw it inside their box.

A transparent or icon-only Button that is pressed, or whose menu or panel is open (`aria-haspopup` with `data-state="open"`), is a filled plate in the colour of its content.

The scroll container of `ObjectPage` has one more element around it.
