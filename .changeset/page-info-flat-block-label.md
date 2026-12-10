---
'@formrail/core': patch
---

PageInfo, flat variant: a label whose content is one `div` or `p` (directly, or inside inline elements) no longer splits
the line: it is laid out as inline text, so the icon, the label and the value share the line as they do with a text
label. An element whose `display` the page sets keeps it. Labels with inline content and the cards variant are unchanged.
The documentation of `label` now says what content it accepts.
