---
'@formrail/core': patch
---

Dialog and Sheet: the on-screen keyboard is no longer counted twice. The panel already ends above it, so `--rop-keyboard-inset` is now `0px` for the panel's content: a focused field, a `Textarea` or an Object Page inside no longer keeps the keyboard's height again as a scroll margin or a padding. A scroll container of your own inside the panel that pads with that variable now gets no padding from it, which is right for the same reason.

The focused field also stays in view when the keyboard opens in steps or grows once open: it is compared with the panel's scrolling body, not only with the screen, so it no longer ends under the footer. Of a field taller than the body, the focused control is brought into view. A keyboard that closes no longer scrolls the panel's body; an Object Page inside, which scrolls by itself, still keeps its focused field in view.

An Object Page in the body of a Dialog or Sheet keeps at least 10rem for its content while the keyboard is open. On a short screen the body used to be lower than the page's header and save bar, and the content was drawn over the save bar: now the panel's body scrolls the page. Without the keyboard nothing changes, on a page whose viewport is `width=device-width`. Set `--rop-object-page-min-height` in the `style` of the body for a height of your own, which then applies without the keyboard too. A box of your own between the body and the page that has a fixed height or hides its overflow must scroll, or set the variable to `0px`: otherwise it can cut the save bar on a short screen with the keyboard open.

A panel you gave a height of its own, one that ignores `--rop-vv-h`, does not end above the keyboard: its fields no longer have the extra margin that used to lift them, and can stay under the keyboard.
