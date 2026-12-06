---
'@formrail/core': patch
'@formrail/pro': patch
---

The keyboard focus ring now has its own colour token, `--color-rop-focus` (blue-600 by default, not derived from `--color-rop-primary`), so it stays at least 3:1 on the surfaces and on the tinted selection fills whatever primary an app declares. **Visible change for themed apps:** with a custom primary, the ring no longer takes that colour; redeclare `--color-rop-focus` to retheme it (it wins everywhere, in core and Pro). Default-theme output is unchanged. In forced-colors mode the ring is the system `Highlight` colour. Every ring is now built from shared constants (`internal/focus-ring.ts`), the four RebaseNotice rules of Pro use the same token, and a static guard rejects new literal rings.
