---
'@formrail/core': minor
---

Under a coarse pointer (a finger on a phone or a tablet) the steppers of `NumberInput` and the close button of a toast
and of a `MessageStrip` answer in 44 x 44 px instead of 24 px. With a mouse nothing changes.

- `NumberInput`: the steppers are 44px wide and tall, and the field keeps its height. Below about 153px of width (a
  quantity column) they get narrower, down to 24px, to leave room for five digits. The end padding of the input is the
  component's there: a `pe-*` in `className` has no effect under a coarse pointer.
- Toast and `MessageStrip`: the close button looks the same and nothing moves; the area around it answers too.
