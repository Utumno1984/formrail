---
'@formrail/core': patch
---

The edge shades of the List Report table (both the start and the end one) no longer count as a layout shift when rows arrive: each edge shade is hung by its top and moved up by its own height, so a new measured height changes its translation only, never its place.
