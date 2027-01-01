---
'@formrail/core': patch
---

`Field`: a control with `inputmode="none"`, which opens no on-screen keyboard, no longer makes the page scroll when it takes the focus or when the keyboard changes. If the control opens a keyboard of its own, drawn by the page, the Field is no longer brought into view for it: do it where that keyboard opens. When the screen turns, the Field is still brought into view.
