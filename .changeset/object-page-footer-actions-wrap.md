---
'@formrail/core': patch
---

`ObjectPageFooter`: actions that do not fit in one row wrap instead of being cut, in the same order, and the bar grows upward. The page above it gets shorter by the same amount: the content below the edge can be scrolled into view, but a focused field near the bottom can end up behind the grown bar until the page is scrolled. Before, on a narrow screen or with enlarged text, a long label came out of the bar or broke in the middle of a word, and the page could scroll sideways.

- Below 640px each wrapped row is filled by its actions. Words stay whole, except a single word wider than the bar. Two long labels that took two lines each in a 57px bar can now take two rows.
- From 640px the actions stay at the end of the bar. A message stays beside them while it keeps 17rem (or its natural width, if shorter), otherwise it takes the row above: with a message the bar can be taller than before even where everything fitted in one row.
- From 640px an action with `className="w-full"` takes its natural width (before, such actions were stretched to equal widths and could be cut), unless it also sets a width from a breakpoint (`sm:w-40`), which it keeps. `w-1/2` and widths in percent in `style` are not handled: the actions can wrap.
- A `min-w-*` class on an action is now applied also when it comes from the stylesheet of the library (it was ignored before).
- Below 640px an action with a width of its own (`w-40`) now takes its part of the row like the others.
- Without a message, actions that fit and have no width of their own look as before; with a declared height below 3rem (`--rop-object-page-footer-height`) or buttons taller than 44px, the bar is 4 to 8px taller.
