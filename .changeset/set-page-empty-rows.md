---
'@formrail/core': patch
---

`useListReport`: with client-side pagination and no rows yet (first load, empty reload), `setPage` keeps the requested page instead of limiting it to page 1.
