---
'@formrail/core': patch
---

Text controls (`Input`, `Textarea`, `Combobox`, `MultiSelect`, `NumberInput`, `DatePicker`, the `Select` trigger) and `Button` (also with `asChild`) no longer overflow a container narrower than their intrinsic width: their width cap is now the container's stretch size (`max-width: stretch`, or its prefixed name, under `@supports`; `100%` otherwise), which keeps the border box inside the container whatever the box-sizing and the padding. Where a control already fitted, including inside a `Field`, its width is unchanged, and a `max-w-*` passed in `className` still replaces the cap.
