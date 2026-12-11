---
'@formrail/core': minor
---

One keyboard focus indicator across every component:

- Links (Breadcrumb, the skip link, `inline` Button) are filled in the focus colour.
- Menu items and the options of Select, Combobox and MultiSelect draw a focus line, from the keyboard only.
- Tabs, tab panels, Accordion and Collapsible triggers, Anchor Bar links, filter pills, the AppSwitcher button and the AppLauncher tiles draw their line inside the box. A clicked tab draws none.
- Tables: the line of a checkbox, a sort button or a single link is drawn by its cell; each row action draws its own, in a 34px button. While a cell draws it, the shades on the edges that hide columns are off.
- The scroll areas of the table, Object Page, AppShell, Dialog and Sheet draw their line inside their edge, above sticky headers; the titles of Object Page and Toast draw it inside their box.

A transparent or icon-only Button that is pressed, or whose menu or panel is open (`aria-haspopup` with `data-state="open"`), is a filled plate in the colour of its content.

**`ListReportTable`, `VirtualListReportTable`: one more element.** The scroll container now sits inside a frame that does not scroll. `className`, `style` and `maxHeight` go to the frame; the ref and every other attribute go to the scroll container, as before. Sizes, borders, rounded corners and `--rop-list-report-row-height` work as before, but an `overflow-*` class (or an `overflow` style) no longer acts on the scrolling. The scroll container of `ObjectPage` also has one more element around it.
