---
'@formrail/core': patch
---

List Report row actions: the "…" menu, the label tooltips of the inline actions and the hints of their disabled reasons
now mount when a row's actions are first used (the pointer or the focus enters the actions cell, or an event reaches
one of its controls), instead of in every row. Until then the controls are plain buttons with the same nodes, names,
`aria-haspopup`, `aria-expanded` and reason descriptions; the first hover, click, tap, focus or key opens what it
opened before. A pointer crossing a row, or a click on its other cells, mounts nothing.
