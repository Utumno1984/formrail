---
'@formrail/core': minor
---

Select, Combobox and MultiSelect: the keyboard focus line is drawn on the border of the field, inside its box (2px at
offset -2px), as on Input, and no longer 2px outside it. On a MultiSelect one line goes around the chips and the text
input. An invalid field keeps the error colour: its 1px red border becomes a 2px red line, and the line turns to the
focus colour as soon as the field becomes valid, without moving anything. Forced-colors mode keeps the system
`Highlight` colour, also when invalid.
