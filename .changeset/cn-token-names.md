---
'@formrail/core': patch
---

Smaller bundles: every entry that uses `cn()` now embeds only the names of the design tokens, not the whole stylesheet with their values (about 1.4 kB less, minified and gzipped). No behaviour change.
