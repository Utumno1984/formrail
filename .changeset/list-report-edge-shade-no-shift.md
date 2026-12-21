---
'@formrail/core': patch
---

The end edge shade of the List Report table no longer counts as a layout shift when rows arrive: its measured height is written on the shade layer in the frame that measured it, so the shade keeps its top while the table grows.
