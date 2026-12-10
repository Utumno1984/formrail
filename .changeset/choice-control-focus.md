---
'@formrail/core': minor
---

Checkbox and RadioGroupItem: with an inline label, the keyboard focus is one line around the box and the text,
drawn inside the label, and no longer 2px outside the box; nothing moves. Without an inline label the line stays 2px
outside the box. An invalid control keeps the focus colour (its box is red). Forced-colors mode keeps the system
`Highlight` colour.
