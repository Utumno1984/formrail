---
'@formrail/core': patch
---

`Menu`: a key held down no longer runs actions nobody chose (#1259). One press of Enter or Space is one gesture: it opens the menu, or it runs the item it started on, once. Its repeats do not run the first item of the menu they opened, do not open the menu again after an item has closed it, and do not press the button that takes the focus in a dialog opened by the item. The protection ends when the key is released. Arrow keys still repeat, and `onKeyDown` handlers still get every event; a repeat of Enter or Space on an item reaches them with `defaultPrevented` already `true`.
