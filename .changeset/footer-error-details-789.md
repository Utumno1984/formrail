---
'@formrail/core': minor
---

`ObjectPageFooter`: an error message is never truncated. It wraps onto two lines and, when it needs more, an inline "Show details" button (a real button with `aria-expanded` and `aria-controls`, outside the live region) shows the whole text; the footer then grows upward up to 40% of the viewport. Below 640px the message row now reserves two lines, so the footer height is the same with no message, one line or two. New optional props `showDetailsLabel` and `hideDetailsLabel`. `info` and `success` messages are unchanged.
