---
'@formrail/core': minor
---

Two components that put what does not fit their container into a menu:

- New `ActionBar`: a toolbar of actions given as data. It shows as many as fit, in order of `priority`, and moves the others into a "More actions" menu; the primary is the last to go, destructive actions are in the menu. One Tab stop, then the arrow keys.
- `Breadcrumb`: when four or more items do not fit, the ones between the first and the parent of the current page go into the menu of a "…" button, then the parent too. `labels.more` names the button. A path that fits looks and reads as before. `Breadcrumb`, `BreadcrumbItem` and `BreadcrumbLink` now bring `Menu` with them: an app that does not use `Menu` ships it too.
