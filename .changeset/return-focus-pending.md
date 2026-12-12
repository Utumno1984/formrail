---
'@formrail/core': patch
---

A Dialog or Sheet opened from a menu item now returns the focus to the same place whatever the timing of the animation frames (#1107). On a slow or loaded machine, pressing Escape before the next frame could leave the focus on the menu's trigger instead of the Dialog's `returnFocusRef` (or its opener). An element focused by another component while an overlay's return of the focus is still pending is no longer taken for its opener (a field the user clicks or tabs to in that moment keeps the focus, as before), and a menu whose item handed the focus to another overlay no longer takes it back to its trigger, so screen readers do not announce the trigger in between. Behaviour with normal frames, the `returnFocusRef` contract and the public API are unchanged.
