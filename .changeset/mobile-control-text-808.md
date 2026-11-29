---
'@formrail/core': minor
---

Text controls (`Input`, `Textarea`, `NumberInput`, the `Select` trigger, `Combobox`, `MultiSelect`, `DatePicker` and the List Report search) show their value and placeholder at 16 px below 768 px and on a coarse pointer at any width, so Safari on iOS no longer zooms the page on focus. The size comes from the new token `--text-rop-control` (0.875rem by default); the line height and the control height do not change. `inputMode` and `enterKeyHint` reach the native input of every text control, and the `Input` docs gain a "Mobile keyboard" section.
