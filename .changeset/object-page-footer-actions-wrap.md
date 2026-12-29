---
'@formrail/core': patch
---

`ObjectPageFooter`: actions that do not fit in one row wrap instead of being cut, in the same order, and the bar grows upward. The page above it gets shorter by the same amount: the content below the edge can be scrolled into view, but a focused field near the bottom can end up behind the grown bar until the page is scrolled. Before, on a narrow screen or with enlarged text, a long label came out of the bar or broke in the middle of a word, and the page could scroll sideways.

- Below 640px each wrapped row is filled by its actions. Words stay whole, except a single word wider than the bar. Two long labels that took two lines each in a 57px bar can now take two rows.
- From 640px the actions stay at the end of the bar. A message stays beside them while it keeps 17rem (or its natural width, if shorter), otherwise it takes the row above: with a message the bar can be taller than before even where everything fitted in one row.
- From 640px an action with the class `w-full`, `!w-full` or `w-full!` takes the width of its label, also with another width beside it (`w-full sm:w-40`, `w-full md:w-40`); before, such actions were stretched to equal widths and could be cut. `max-w-*` and `min-w-*` still count. For a fixed width write `w-40` without `w-full`: below 640px the bar already makes the actions share the row. When actions wrap, each keeps its natural width, at the end of its row.
- Not handled: `sm:w-full` or `md:w-full` without `w-full` (the app asks for a whole row from there, and gets one for each action), `w-1/2`, `min-w-full` and widths in percent in `style`: the actions can wrap. A `flex-*` or `basis-*` class of the app beside `w-full` (`w-full flex-none`) can win over this rule: the actions can wrap, or with `flex-1` a long label takes two lines. Below 640px an icon-only action with `w-full` takes a row of its own.
- A `min-w-*` class on an action is now applied also when it comes from the stylesheet of the library (it was ignored before).
- Below 640px an action with a width of its own (`w-40`) now takes its part of the row like the others.
- Without a message, actions that fit and have no width of their own look as before; with a declared height below 3rem (`--rop-object-page-footer-height`) or buttons taller than 44px, the bar is 4 to 8px taller.
