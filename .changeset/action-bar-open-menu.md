---
'@formrail/core': patch
---

`ActionBar`: while the "More actions" menu is open, no action changes place. When `actions` or the room change, the line and the menu keep the actions they had (a new action goes into the menu), the focus stays in the menu, and the menu stays open when the bar gets wider. The line is split again when the menu closes: the focus goes to the button of the menu or, when everything fits on the line, to an action of the line.
