---
'@formrail/core': minor
---

`Combobox`: on a screen narrower than 768px the options open in a panel at the bottom of the screen, with a search of its own, rows of at least 48px and the title of the field. The panel stays clear of the on-screen keyboard. From 768px up nothing changes. `presentation="popover"` keeps the list next to the field at every width, `presentation="sheet"` always opens the panel. With `clearOnEmpty` the panel has a "Clear" button. The new `labels` translates its texts.

`onBlur` is not called while the focus is in the panel, and typing in its search sends no event to the form around the field.
