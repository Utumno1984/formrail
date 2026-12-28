---
'@formrail/core': minor
---

Object Page: a more compact, balanced header below 640px. A level 1 title is 20px instead of 24px (levels 3 and 4 stay at 16px) and 16px in the one-row header of a scrolled page, so an order number is whole there; section titles are 16px, so the page title leads. The actions sit at the end of the title row only when the title and the status fit on one line beside them and the subtitle has at least 12rem and needs no more than about three lines; otherwise the title has the whole width and the actions fill the row under it (an icon-only action stays square). From 640px up the look does not change. At every width a `className` such as `items-stretch` no longer makes the header grow without end: the actions are always as tall as their content, at the top of the header. Tailwind consumers that import `theme.css` get the new component classes (`rop-op-*`) from it.
