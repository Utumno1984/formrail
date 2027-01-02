---
'@formrail/core': minor
---

`Combobox`: on a screen narrower than 768px the options open in a panel at the bottom of the screen, with a search of its own, rows of at least 48px and the title of the field. The panel stays clear of the on-screen keyboard. From 768px up nothing changes. `presentation="popover"` keeps the list next to the field at every width, `presentation="sheet"` always opens the panel. With `clearOnEmpty` the panel has a "Clear" button. The new `labels` translates its texts.

`onBlur` is not called while the focus is in the panel, and typing in its search sends no event to the form around the field.

A field with `inputmode="none"` that is in the window takes the focus back from an overlay with no scroll: Safari on an iPhone moved the page to centre it. While such a field has the focus, its `Field` publishes `--rop-keyboard-inset` as `0px`: a keyboard that is still up is going, and what the page keeps above it no longer goes up and down.
