---
'@formrail/core': minor
---

New `ObjectPageActions`, for the `actions` of `ObjectPageHeader`: the actions of the page as data. The ones that do not fit in their share of the header go into a "⋯" menu (a panel at the bottom of a phone) and come back when there is room; the main action is always in view, the destructive ones are last in the menu, and nothing scrolls sideways in the one-row header. Actions given as elements work as before.

`ActionBar`: a double click on a button of the line that closes the "More actions" menu runs the action of that button both times: the line is split again some time after the last click, not in the frame after the first one. When that click puts other actions in the place of these ("Edit", then "Save" and "Cancel"), the new ones are split at once, and the second click of a double one runs none of them.
