---
'@formrail/core': patch
---

Lighter List Report rows (#1112). The focus line of a table cell over its only control is now drawn by three component classes in the core stylesheet (`rop-focus-cell`, `rop-focus-cell-link`, `rop-focus-cell-choice`) instead of some 1.8 KB of utilities on every cell, with the same geometry, colours and forced-colours look. The class of a body cell is computed once per alignment. The row checkbox draws the markup of an unlabelled `Checkbox` without its Field hooks: a click, a tap and Space toggle it as before, it has no `id`, and a reset of a form around the table leaves the selection unchanged. One `Intl.Collator` and one `Intl.NumberFormat` per resolved locale list are shared by every List Report, so a second mount with the same locale builds none; on a server (no `window`) the runtime default is still built on every call.
