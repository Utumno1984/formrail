---
'@formrail/core': patch
---

`Dialog` and `Sheet`: Tab and Shift+Tab at the edges of the panel no longer leave it while its focus trap is paused (#1215). The trap stays paused for a moment after a list, a menu or a calendar opened from the panel has closed: with the focus already back on the trigger, a Tab pressed in that moment went to the page underneath. Nothing changes when the trap is active.
