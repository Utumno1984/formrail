---
'@formrail/core': minor
'@formrail/pro': minor
---

The List Report (`ListReport`, `VirtualListReport`) has its commands in one row right above the table and its selection right below it. No code to change, but check these points:

- **Commands.** From 768px of its own width: the search, the pills, then the actions at the end. From 640px: the same row, with a "Filters" button that opens the pills in a panel. Below: the path or the title, the search with that button, then the actions. `actionItems` takes the actions as data: the ones that do not fit go into the "Actions" menu. `breadcrumbs` puts a path in place of the title, `toolbarStart` replaces the search and the pills. `actions` still takes buttons of your own, which wrap.
- **The search comes before the pills**, on screen and in the Tab order, also in a `ListReportFilterBar` on its own.
- **Count.** It is not next to the title any more: it is under the table, small, and only while a pill or the search narrows the list and nothing is selected. Its default text is `24 of 200`, without brackets, and `labels.count` is called only then.
- **Selection bar.** Only with a selection, at the foot of the table, which gives it its room: nothing above moves. The button that clears is an icon at the start, named by `labels.clearSelection`. `labels.selectionCount` is not called at zero ("No items selected" is gone) and `bulkActions` are not mounted at zero. `bulkActionItems` takes the bulk actions as data, with a "More" menu.
- **`VirtualListReport` below 640px** has no "Select all N results" in the selection bar, with `bulkActions` of your own too: the bar stays on one line, and the checkbox of the header selects every result, as its description says.
- **Focus.** A dialog opened from the bar and confirmed empties the selection, so its button is gone: the focus goes to the "select all" checkbox, as "Clear selection" does, with no `returnFocusRef` needed. When that checkbox is out of view it goes to the one of the first row in view: clearing the selection never scrolls. A dialog opened from an item of a menu gives the focus back to the button of that menu.
- **The primary action of an `ActionBar` is always last**, after the button of the menu, whatever its place in `actions`.
- **Menus.** A dangerous item with no icon of its own has a bin at its end, instead of a red bar at its start.
- **Panels.** The close button of every `Dialog` and `Sheet` is in the colour of the text, and its glyph ends at the margin of the panel (the target keeps its size). `Sheet side="bottom"` has no outline.
- **Columns.** The header of a column with `align: 'end'` ends where its values do: the sort arrow is before the text.
- Pills are as tall as the buttons, and the checked one is a tint: the solid colour is the primary action's.
