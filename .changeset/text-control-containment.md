---
'@formrail/core': patch
---

Text controls (`Input`, `Textarea`, `Combobox`, `MultiSelect`, `NumberInput`, the `Select` trigger) and text `Button`s no longer overflow a container narrower than their intrinsic width: the width cap now subtracts the horizontal padding and the border, so the border box stays inside the container. Heights and the width inside a `Field` are unchanged.
