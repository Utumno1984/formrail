---
'@formrail/core': minor
---

Switch: with an inline label, the keyboard focus is one line around the track and the text, and no longer around the
track only. Nothing moves on focus. The label is 4px wider, focused or not (the room between text and line): what
follows it on the same line starts 4px later, and a label as wide as its column has 4px less for its text. The label is
now a positioned element (`position: relative`). Without an inline label the line stays around the track. An invalid
switch keeps the focus colour (its track is red). Forced-colors mode keeps the system `Highlight` colour.
