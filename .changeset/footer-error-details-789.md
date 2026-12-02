---
'@formrail/core': minor
---

`ObjectPageFooter`: an error message is never truncated. It wraps onto two lines and, when it needs more, a "Show details" button (a real button with `aria-haspopup="dialog"` and `aria-expanded`, outside the live region) opens the whole text in a panel: a popover above the control from 640px, a bottom sheet below. The panel has a title, the text with normal scrolling, a Close action, and is capped to the visual viewport; the bar itself never grows and the focus returns to the control on close. Below 640px the message row no longer reserves any height: the bar at rest is as tall as its actions and grows with a message. New optional props `showDetailsLabel`, `detailsTitle` and `closeDetailsLabel`. `info` and `success` messages are unchanged.
