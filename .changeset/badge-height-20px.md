---
'@formrail/core': minor
---

`StatusBadge` is 20px tall (it was 18px), one height everywhere: as tall as a line of body text, which it still does not
lengthen. It now sits on the text line with `vertical-align: 1px` instead of `middle`; a `className` with another
alignment still wins.
