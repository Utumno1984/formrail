---
'@formrail/core': patch
---

`ObjectPageFooter`: actions that do not fit in one row wrap instead of being cut, in the same order, and the bar grows upward. The page above it gets shorter by the same amount: the content below the edge can be scrolled into view, but a focused field near the bottom can end up behind the grown bar until the page is scrolled. Before, on a narrow screen or with enlarged text, a long label came out of the bar or broke in the middle of a word, and the page could scroll sideways.

- Below 640px each wrapped row is filled by its actions. Words stay whole, except a single word wider than the bar. Two long labels that took two lines each in a 57px bar can now take two rows.
- From 640px the actions stay at the end of the bar. A message stays beside them while it keeps 17rem (or its natural width, if shorter), otherwise it takes the row above: with a message the bar can be taller than before even where everything fitted in one row.
- From 640px an action with `className="w-full"` takes its natural width (before, such actions were stretched to equal widths and could be cut). One that also sets a width from a breakpoint (`w-full md:w-40`) keeps that width from the breakpoint on, and takes its natural width below it. Only the breakpoint names of Tailwind are recognised: with a prefix of the app's own (`tablet:w-40`, `min-[700px]:w-40`) the action may not get that width, and in Firefox and Safari a width narrower than its label can put it on a second row. The natural width holds while the actions fit in one row; when they wrap, they fill their rows (five full width actions at 640px: the last one is 592px wide).
- Not handled: `w-1/2`, widths in percent in `style`, `sm:w-full`, `!w-full` / `w-full!` and a `max-*` width beside `w-full` (`w-full max-sm:w-40`) can make the actions wrap. With `w-full max-w-40` a label wider than 10rem makes the actions wrap in Firefox and Safari. With `w-full min-w-32` a long label can take two lines (the bar is 69px, where it was 57px with one line).
- A `min-w-*` class on an action is now applied also when it comes from the stylesheet of the library (it was ignored before).
- Below 640px an action with a width of its own (`w-40`) now takes its part of the row like the others.
- Without a message, actions that fit and have no width of their own look as before; with a declared height below 3rem (`--rop-object-page-footer-height`) or buttons taller than 44px, the bar is 4 to 8px taller.
