---
'@formrail/core': patch
---

`--font-rop-sans` no longer starts with `system-ui`; it names the platform UI fonts explicitly (`-apple-system`, `BlinkMacSystemFont`, `Segoe UI`, `Roboto`, `Noto Sans`, `Helvetica Neue`, `Arial`, `Liberation Sans`). macOS, iOS, Windows and Android keep the font they use today. Visible change on systems where `system-ui` was a CJK font (a Chinese or Japanese display language, some Linux set-ups): Latin text is now drawn with a Latin face, so the ellipsis in labels such as "Delete…" sits on the baseline with normal spacing. No font file is shipped.

Two components that depended on the metrics of the old stack are made font-independent: the pagination slots get 1px of slack so a four-digit page number never makes its slot a sub-pixel wider than the others, and the inline Spinner is centred on the capital letters of its text line (the same rule as icons next to text) instead of the x-height middle. The offset is applied to the Spinner's svg, not to its root, so a `className` such as `top-0` or `absolute top-1/2` on the Spinner keeps working; inside `Text` the svg no longer inherits the text icons' negative vertical margin. Where the `cap` unit is not supported the previous `-0.1em` offset is used.
