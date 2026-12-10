---
'@formrail/core': patch
---

PageInfo, flat variant: a label whose content is one plain `div` or `p` (no class, no style; directly, or inside inline elements) no longer splits
the line: it is laid out as inline text, so the icon, the label and the value share the line as they do with a text
label. A `div` with a class or a style keeps its box, as before. Text next to the block (`text<div>other</div>`) now reads on
one line, attached, and is read and copied so (`textother`): put the whole label inside the block, or use a `span`.
The rule has no specificity: a `display` set by inline style, by CSS outside any layer, or by an app layer declared after
the library's (import `styles.css` first, as the README says) replaces it; with `styles.css` imported last the library's
rule wins. With your own Tailwind build, a `display` in your `base` or `components` layer loses to the rule. Labels with inline content and the cards variant are unchanged.
The documentation of `label` now says what content it accepts.
