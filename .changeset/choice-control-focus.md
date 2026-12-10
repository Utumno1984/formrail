---
'@formrail/core': minor
---

Checkbox and RadioGroupItem: with an inline label, the keyboard focus is one line around the box and the text,
drawn inside the label, and no longer 2px outside the box. Nothing moves on focus. The label is 4px wider, focused or
not (the room between text and line): what follows it on the same line starts 4px later, and a label as wide as its
column has 4px less for its text. Without an inline label the line stays 2px outside the box. An invalid control keeps the focus colour (its box is red). Forced-colors mode keeps the system
`Highlight` colour.
