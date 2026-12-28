---
'@formrail/core': minor
---

`StatusBadge` is 20px tall (it was 18px), one height everywhere: as tall as a line of body text, which it still does not
lengthen with the font of the library (with another font, such as Georgia, DejaVu Sans, Noto Sans or `system-ui`, a
14px/20px line can grow by 1px). It now sits on the text line with `vertical-align: 1px` instead of `middle`; a
`className` with another alignment still wins. In a title larger than 20px/28px it sits below the centre of the capitals
(by 4px at 24px/32px): put the two in a flex container that centres them, or pass `className="align-middle"`.
