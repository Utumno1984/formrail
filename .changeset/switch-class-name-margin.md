---
'@formrail/core': patch
---

Switch: margin utilities passed to `className` (such as `m-2`) now go around the whole control, on its `<label>`. They
used to move the track away from the thumb and shrink it. Every other class still goes to the track. The track itself
takes no margin any more: one set with `style` or with a class of your own has no effect.
