---
'@formrail/core': minor
---

List Report:

- `showCount` (`ListReport` and `VirtualListReport`, default `true`): `false` shows no count under the table. The live region still says the number of results when it changes.
- `labels.errorTone`: the hidden tone name read before the message of the error state (default `Error`) can be translated.
- Every `align: 'end'` column renders its cells and its header with tabular figures.
- With classic scrollbars, a table of bounded height keeps the room of its vertical scrollbar (`scrollbar-gutter: stable`), so the columns do not move when it appears or disappears. Nothing changes where scrollbars take no space, nor for a table in the flow of the page.
