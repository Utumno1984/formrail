---
'@formrail/core': minor
---

`Button`: new `pressed` prop for a toggle, controlled, with your `onClick`. It renders `aria-pressed`, and a button that is on is a filled plate, the same for `secondary`, `ghost` and the icon-only sizes, in forced colours too; its box never changes. New `pressedIcon`, drawn in place of `leadingIcon` while the button is on. In development, a warning says when the label changes together with `pressed`, when a `primary` or `danger` button is made a toggle, and when there is no icon for `pressedIcon` to replace. Without `pressed` nothing changes, also with an `aria-pressed` of your own.
