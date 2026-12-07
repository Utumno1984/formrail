---
'@formrail/core': patch
---

AppLauncher: the pressed tile uses the primary tint token (`bg-rop-primary-subtle-hover`) instead of the internal blue
scale, so the pressed fill follows `--color-rop-primary` in the default, root and scoped themes.
