---
'@formrail/core': minor
---

Object Page: a header too tall to stay pinned whole (a long title or many actions on a phone, a very low window, 400% zoom) is now pinned condensed instead of scrolling away. Once its title has left the view it becomes one row: the title on one line with an ellipsis (its accessible name is unchanged), the status, and the actions in a line that scrolls sideways. Below 640px the title takes the room of the status, which stays available to assistive technology and shows again at the top of the page, while the focus is in it or while a menu, a list or a calendar opened from it is open. Title and actions are the same elements, so the focus stays where it is, and the content does not move. `--rop-object-page-sticky-offset` is then the height of that row, with the Anchor Bar when both fit in 40% of the height. A header pinned without the bar, in its natural form too, is no longer crossed by the Anchor Bar, which covered its actions while it scrolled away.
