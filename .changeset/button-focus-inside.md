---
'@formrail/core': minor
---

Button: the keyboard focus line is drawn inside the button, with the geometry of its family, and no longer 2px
outside it, where it touched the controls around it. Light buttons (`secondary`) take a 2px line in the focus colour
on their border; filled buttons (`primary`, `danger`) a 2px line in `--color-rop-primary-contrast` inside the fill
(1px further in on `icon-xs`); transparent (`ghost`) and icon-only buttons a 2px line in the colour of their content,
which follows a custom text colour. A button unavailable with a reason (`disabledReason`) takes the light line on
every variant. Forced-colors mode keeps the system `Highlight` colour. `size="inline"` is unchanged.
