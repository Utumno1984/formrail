---
"@formrail/core": patch
---

List Report: a table mounted with `status="loading"` announces `labels.loading`, as it already did when the status changed later. With `paginated` or `manualPagination`, a load that lasts more than 1 second announces it once, on the first load and after a page, sort, filter or search change; a shorter one still announces nothing. Each wait is announced at most once, in the table's one live region.
