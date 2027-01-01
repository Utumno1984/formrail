---
'@formrail/core': minor
---

`Tooltip` takes `relationship`: `'description'` (the default, as before) or `'label'`, for a tooltip that only shows the
name its trigger already has. A `'label'` tooltip adds no `aria-describedby`, so screen readers do not read the name
twice. The "Clear selection" button of the List Report uses it.
