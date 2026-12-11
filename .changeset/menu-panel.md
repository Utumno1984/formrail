---
'@formrail/core': minor
---

A menu can open as a panel at the bottom of the screen, on a phone:

- `MenuContent` takes `presentation`: `auto` is the panel on a screen narrower than 768px and the anchored menu otherwise, `sheet` is always the panel. The default, `menu`, changes nothing. Same items, `onSelect` and keyboard; the panel has a `title` and a button that closes it (`labels.close`). `title` is not an HTML attribute of the menu any more.
- The menus of `ActionBar` and `Breadcrumb` are panels on a phone (`labels.close` names the button).
- A bottom `Sheet` keeps the safe area of the screen free below its last part.
- The scroll of a `DialogBody` or `SheetBody` that reaches its end does not go on to the page.
