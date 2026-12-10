---
'@formrail/core': minor
---

NumberInput: the keyboard focus line is drawn on the border of the field, inside its box (2px at offset -2px), as on
Input, and no longer 2px outside it. An invalid field (`aria-invalid`) keeps the error colour: its 1px red border becomes
a 2px red line. Forced-colors mode keeps the system `Highlight` colour, also when invalid. The stepper buttons sit 3px in
from the border, 1px clear of the line, so they never cover it: they are 24px wide and 30px tall (`md`) or 26px tall
(`sm`), down from 34px and 30px.
