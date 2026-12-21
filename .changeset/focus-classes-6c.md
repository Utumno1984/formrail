---
"@formrail/core": minor
---

The focus line of Button, Checkbox, Radio, Switch, the Menu triggers and the AppSwitcher trigger, and the hover, pressed and selected states of the List Report rows and sort buttons, are component classes instead of long utility lists: a full List Report row carries fewer class bytes. The look is unchanged. A consumer focus class (`focus-visible:...`) still wins over the line; it now wins through the cascade, so a consumer stylesheet placed in a CSS layer before the library's no longer overrides it.
