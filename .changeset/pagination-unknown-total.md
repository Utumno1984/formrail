---
'@formrail/core': minor
---

`Pagination` supports an unknown total, for servers that page with a cursor or give no row count:
`pageCount={null}` renders Previous, the current page and Next, and the new `hasNextPage` prop decides
whether Next is enabled. The control keeps one width from page 1 to 999, and when Next is disabled while
it has the focus the focus moves to the current page. `null` is the only "unknown" value: `0`, negative
and invalid numbers still mean a single page, and with a numeric `pageCount` the output is unchanged
(`hasNextPage` is ignored).
