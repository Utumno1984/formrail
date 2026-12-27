---
'@formrail/core': minor
---

Object Page: a more compact, balanced header below 640px. A level 1 title is 20px instead of 24px (levels 3 and 4 stay at 16px) and 16px in the one-row header of a scrolled page, so an order number is whole there. The actions sit at the end of the title row when they are short enough (one button, say), otherwise under the title, where they fill the row; an icon-only action stays square. Only the width of the actions decides, not the length of the title. From 640px up nothing changes. Tailwind consumers that import `theme.css` get the new component classes (`rop-op-header*`) from it.
