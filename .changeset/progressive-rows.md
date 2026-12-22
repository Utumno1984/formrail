---
'@formrail/core': minor
---

`ListReport` and `ListReportTable` accept `progressiveRows` (default `false`): with more than 30 rows, the first commit holds the first 30 (plus the ones needed to fill the view) and a spacer as tall as the others, and the other rows arrive over the next animation frames, 30 per frame, so a large table answers at once. It is not virtualisation: no row is ever removed, and a complete table is the table of today. Any key, any scroll, a print, the page being hidden or a change of the rows mounts the pending rows at once; "select all results", the counts and the announcements cover every result. While rows are pending the scroll container carries `data-rop-rows-pending`: tests that read every row right after a render wait until it is gone, or pass `progressiveRows={false}`. The virtualized table of `@formrail/pro` does not accept the property.
