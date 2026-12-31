---
'@formrail/core': minor
---

List Report:

- `showCount` (`ListReport` and `VirtualListReport`, default `true`): `false` shows no count under the table. The live region still says the number of results when it changes.
- `labels.errorTone`: the hidden tone name read before the message of the error state (default `Error`) can be translated.
- Every `align: 'end'` column renders its cells and its header with tabular figures.
- The table scroller reserves the room of its vertical scrollbar (`scrollbar-gutter: stable`), so with classic scrollbars the columns do not move when it appears or disappears.
