---
'@formrail/core': patch
---

Dialog and Sheet: the on-screen keyboard is no longer counted twice. The panel already ends above it, so `--rop-keyboard-inset` is now `0px` for the panel's content: a focused field, a `Textarea` or an Object Page inside no longer keeps the keyboard's height again as a scroll margin or a padding. A scroll container of your own inside the panel that pads with that variable now gets no padding from it, which is right for the same reason.
