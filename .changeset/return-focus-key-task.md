---
'@formrail/core': patch
---

A key pressed right after Escape, or right after the Enter that chooses an item or a day, is no longer lost (#1215). `Menu`, `DatePicker`, and `Dialog` and `Sheet` with no exit animation gave the focus back in the next animation frame: a key pressed before it went to `body`, and inside a `Dialog` or a `Sheet` a Tab left the panel. Closed by a key, they now give the focus back in the same task; Tab in a `Menu` moves on to the next control in the same task too. With an exit animation the focus still returns when the animation has ended.
