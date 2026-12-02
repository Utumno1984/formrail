---
'@formrail/core': minor
---

`SheetContent`: new `side="bottom"`, a panel across the whole width anchored to the bottom edge of the visual viewport (lifted by the on-screen keyboard), with rounded top corners and an upward shadow. On this side `size` is the maximum height (40%, 70% or 90% of the visual viewport) instead of the width. Same focus handling, layers and reduced-motion behaviour as the other sides. `ObjectPageFooter` uses it for its error details below 640px.
