---
"@formrail/core": minor
---

The keyboard focus line is drawn by component classes (`rop-focus-*`) instead of long utility lists, and the hover, pressed and selected states of the List Report rows by one component class: a full List Report row carries fewer class bytes. The look is unchanged. The focus line moves to a component class on: Button (and every control built on it), Checkbox, Radio, Switch, the Menu triggers, the AppSwitcher trigger and its items, the AppLauncher region and tiles, the AppShell navigation links, Breadcrumb links, the text fields (Input, Textarea, NumberInput), the Select trigger, the Combobox input, the Calendar days, Toast, the scrolling body of Dialog and Sheet, the Tabs panels, the Collapsible trigger, the List Report container, sort buttons and filter pills, and the Object Page titles, footer and footer message panel.

A consumer focus class (`focus-visible:...`) on any of these still wins over the line; it now wins through the cascade, so a consumer stylesheet placed in a CSS layer before the library's (`styles.css` imported last) no longer overrides it.

In forced colours the system colour of the focus line (`Highlight`) now wins over a consumer focus colour on all of these and on the List Report table cells, which already had the issue: a `focus-visible:outline-<colour>` class compiled by the consumer's own Tailwind build (`theme.css`) came after the line and replaced `Highlight` (visible in Firefox). The forced-colours declarations of the focus classes are `!important`; a consumer offset, radius or outline style still wins.
