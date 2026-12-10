---
'@formrail/core': patch
---

PageInfo, flat variant: a label whose content is one `div` or `p` (directly, or inside inline elements) no longer splits
the line: it is laid out as inline text, so the icon, the label and the value share the line as they do with a text
label. The text before and after such an element now reads on one line, attached (`text<div>other</div>` was two lines).
The rule has no specificity: a `display` set by inline style, by CSS outside any layer, or by an app layer declared after
the library's (import `styles.css` first, as the README says) replaces it; with `styles.css` imported last the library's
rule wins. Labels with inline content and the cards variant are unchanged.
The documentation of `label` now says what content it accepts.
