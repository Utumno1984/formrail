---
'@formrail/core': patch
---

The Anchor Bar of `ObjectPage` no longer scrolls a link focused from the keyboard out of view when another section becomes active (#1256), for example when the text is enlarged, when late content moves the sections or while an animated scroll settles. The bar centres the active link again at the first change of section after the focus has left it. `aria-current` follows the active section as before.
