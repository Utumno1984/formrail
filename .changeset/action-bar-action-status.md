---
'@formrail/core': minor
---

`ActionBarAction`: new `actionStatus` (`AsyncActionStatus`, as on `Button`) for an action that is asynchronous, in `ActionBar`, `ObjectPageActions` and the `actionItems` and `bulkActionItems` of `ListReport`. A spinner or the shape of the outcome takes the place of the icon, on the line and on the item of the "More actions" menu, also while the menu is open. While `pending` the action does nothing, keeps the focus and its place, and the line is not measured again. Pass `'idle'` between runs, and an `icon`. Without it nothing changes.
