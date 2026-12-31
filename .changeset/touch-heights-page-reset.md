---
'@formrail/core': patch
'@formrail/pro': patch
---

Touch heights are the same under a page-wide `box-sizing: border-box` reset. Under that reset these boxes were smaller, and now measure what they do without it:

- the rows of a menu shown as a bottom panel (`Menu`, `ActionBar`), 48px under a finger instead of 36px;
- the links of the `AppSwitcher` sheet, 44px instead of 36px;
- in the Object Page, the actions of the condensed header (44px instead of 36px) and its title row with a way back (36px instead of 32px), and on a phone the actions of the footer (56px instead of 48px);
- an empty `ChangeSummary`, 78px instead of 54px;
- the row actions menu of the List Report, 160px wide instead of 150px, and 24px wider with the reason of an unavailable action.

Under the reset, a size your application gives to a row of a menu panel is now the size without the padding, as it is with no reset: a row with `min-height: 44px` goes from 44px to 56px. A row with `w-full` fills the list and stays in it, with and without the reset; `min-w-full` adds the padding of the row. As before, a `max-w-*` utility has an effect on the rows of a panel only where your CSS wins over the library's layer; `style={{ maxWidth }}` always does. There a class or a rule that sets `box-sizing` on `MenuItem` or `MenuLinkItem` has no effect; `style={{ boxSizing: 'border-box' }}` does. Everywhere else the `box-sizing` your application gives to a component is kept, and with no reset the library's own sizes do not change.

The smallest height of an empty `ChangeSummary` is now on its content, not on its box: a taller `min-h-*` in `className` works as before, one smaller than the reserved 44px no longer makes the box shorter. With `items-start min-h-40` on an empty `ChangeSummary` the text is 12px lower.
