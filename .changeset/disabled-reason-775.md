---
'@formrail/core': minor
---

`disabledReason` on `Button`, `MenuItem`, `MenuLinkItem`, `TabsTrigger`, `AccordionItem` and `ListReportRowAction`: an unavailable action says why. The control is `aria-disabled`, does nothing when activated, is described by the reason (`aria-describedby`, the accessible name does not change) and shows it: a hint (a small tooltip) on hover, keyboard focus and tap for `Button`, the inline row action ("<label>: <reason>"), `TabsTrigger` and the `AccordionItem` trigger, hidden by Escape; secondary text inside the item for `MenuItem`, `MenuLinkItem` and the row action's menu item. Keyboard reach: a `Button` and an `AccordionItem` trigger stay in the Tab order; a menu item, a tab and an accordion trigger with a reason are stops of the arrow keys (focusable, never activated), while a plain `disabled` one is still skipped. A blank reason counts as none.

The hint is a lightweight internal element, not the Radix-based `Tooltip`: the native `popover` attribute puts it in the top layer where the browser supports it, and it falls back to a fixed box on the `tooltip` level of the z-index scale elsewhere. An entry that uses `Button` grows by about 2 kB (min+gzip). The public `Tooltip` is unchanged.

In development, a `MenuItem`, `MenuLinkItem`, `TabsTrigger`, `AccordionItem` or row action that is `disabled` with no `disabledReason` logs one `[formrail] design: disabled-reason` warning naming it (never in production), and a `Button` with both `disabled` and `disabledReason` logs a warning (the reason wins). The behaviour with `disabled` alone is unchanged.
