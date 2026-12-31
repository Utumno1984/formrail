---
'@formrail/core': patch
---

Dialog and Sheet: the on-screen keyboard is no longer counted twice. The panel already ends above it, so `--rop-keyboard-inset` is now `0px` for the panel's content: a focused field, a `Textarea` or an Object Page inside no longer keeps the keyboard's height again as a scroll margin or a padding. A scroll container of your own inside the panel that pads with that variable now gets no padding from it, which is right for the same reason.

The focused field also stays in view when the keyboard opens in steps or grows once open: it is compared with the panel's scrolling body, not only with the screen, so it no longer ends under the footer. Of a field taller than the body, the focused control is brought into view. A keyboard that closes no longer scrolls the panel.

A panel you gave a height of its own, one that ignores `--rop-vv-h`, does not end above the keyboard: its fields no longer have the extra margin that used to lift them, and can stay under the keyboard.
