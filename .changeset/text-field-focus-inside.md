---
'@formrail/core': minor
---

Input, Textarea, NumberInput and DatePicker: the keyboard focus line is drawn on the border of the field, inside its
box (2px at offset -2px), and no longer 2px outside it, where it came close to the label and the messages. An invalid
field (`aria-invalid`) keeps the error colour: its 1px red border becomes a 2px red line, and the line turns to the
focus colour as soon as the field becomes valid, without moving anything. Forced-colors mode keeps the system
`Highlight` colour, also when invalid. The NumberInput steppers sit 3px inside the border (were 1px), clear of the
line. The DatePicker calendar button draws the Button line inside itself; the row draws none.
