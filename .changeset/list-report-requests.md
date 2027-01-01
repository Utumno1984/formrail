---
'@formrail/core': minor
---

List Report:

- `showCount` (`ListReport` and `VirtualListReport`, default `true`): `false` shows no count under the table. The live region still says the number of results when it changes.
- `labels.errorTone`: the hidden tone name read before the message of the error state (default `Error`) can be translated.
- Every `align: 'end'` column renders its cells and its header with tabular figures.
- `scrollbarGutter` (`ListReportTable`, `ListReport` and `VirtualListReport`, default `auto`): `stable` keeps the room of the vertical scrollbar of the table's container (`overflow-y: scroll`), so that the columns of a table of bounded height do not move when the scrollbar comes and goes with classic scrollbars; with few rows an empty scrollbar track is shown (not on paper). It reserves nothing where scrollbars are drawn over the content.
