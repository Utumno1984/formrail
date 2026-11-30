---
'@formrail/core': minor
---

`disabledReason` on `Button`, `MenuItem`, `MenuLinkItem`, `TabsTrigger`, `AccordionItem` and `ListReportRowAction`: an unavailable action says why. The control is `aria-disabled`, does nothing when activated, is described by the reason (`aria-describedby`, the accessible name does not change) and shows it: a tooltip on hover, keyboard focus and tap for `Button`, the inline row action ("<label>: <reason>"), `TabsTrigger` and the `AccordionItem` trigger; secondary text inside the item for `MenuItem`, `MenuLinkItem` and the row action's menu item. Keyboard reach: a `Button` and an `AccordionItem` trigger stay in the Tab order; a menu item stays reachable with the arrow keys; a tab and an accordion trigger are still skipped by the arrow keys, and the `TabsList` is described by "<tab>: <reason>" for its unavailable tabs. A blank reason counts as none.

In development, a `MenuItem`, `MenuLinkItem`, `TabsTrigger`, `AccordionItem` or row action that is `disabled` with no `disabledReason` logs one `[formrail] design: disabled-reason` warning naming it (never in production), and a `Button` with both `disabled` and `disabledReason` logs a warning (the reason wins). The behaviour with `disabled` alone is unchanged.
