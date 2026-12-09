---
'@formrail/core': patch
---

PageInfo, flat variant: a value that fits after a label that wraps now follows the end of the label's last line,
separated by the word space, instead of sitting at the far edge of a label box as wide as the row. A value that does
not fit there still moves under its label, whole, and breaks inside a word only when it is wider than the row. The
icon, label and value of an item are now laid out as one line of running text; the cards variant is unchanged.
