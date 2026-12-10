---
'@formrail/core': patch
---

NumberInput: the stepper buttons stay inside the field, 3px from its edges, when `className` or `style` gives the input a
width of its own in a wider container, and in a flex or grid row taller than the field. Each is at least 24x24 CSS px also
with a root font size under 16px (for example `html { font-size: 62.5% }`): the field is then at least 30px tall and
reserves at least 60px at its end. With the default root font size the field looks the same.
