---
'@formrail/core': patch
'@formrail/pro': patch
---

`ListReport`, `ListReportTable` and `VirtualListReport` with pagination: "No data", "No results" and the error with its Retry button are in the first rows of the table, where a table without pagination has them, instead of in the middle of a page of empty rows. The table keeps the height of a page in every state, and a scrolled one goes back to the top when a message replaces its rows. Without a bounded height it is the page that scrolls, by the least that shows a message that has just arrived, if a part of the table is on screen; never for the first load.
