---
'@formrail/core': minor
---

`useListReportUrlState` keeps the page in the URL with `paginated: true` (`page=<n>`, under the `prefix` and renamable with `params.page`; page 1 is not written; an invalid value reads as page 1 with no rewrite). A filter, search or sort gesture writes its parameter and the reset to page 1 in one write (one history entry with `history: 'push'`), and Back to another page sets that page with no callback. `useListReportScrollRestoration` includes the page in its default key, so coming back to a row of page 3 restores the position of page 3.
