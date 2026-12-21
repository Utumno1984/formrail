---
'@formrail/core': patch
---

The end edge shade of the List Report table no longer counts as a layout shift when rows arrive: each edge shade is hung by its top and moved up by its own height, so a new measured height changes its translation only, never its place.
