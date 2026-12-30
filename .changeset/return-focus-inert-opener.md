---
'@formrail/core': patch
---

`Dialog`, `ConfirmDialog`, `useConfirmDialog` and `Sheet`: when the element that had the focus before the opening is still in the page but in an `inert` part of it, the focus on close goes to `returnFocusRef`, as when that element is gone or disabled, and is no longer lost to `body`. It happened in Safari, which gives the focus to the bar of an `ObjectPageFooter` and not to the pressed button, when the confirmed action hides the footer.
