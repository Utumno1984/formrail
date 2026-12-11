---
'@formrail/core': minor
---

Field rhythm and table lines, and a development warning for faint buttons. `--space-rop-field-message-offset` is now `0.25rem` (4px, the focus line of a field is drawn inside it) and `--space-rop-field-gap` is `1.5rem` (24px); the step between two fields with no message stays 44px. The lines between the rows of a List Report table use `--color-rop-border-subtle`; the line under the header stays `--color-rop-border`. `--color-rop-focus-item` and `--color-rop-focus-link` mix the primary with `--color-rop-surface` instead of white (the same colour in the default theme, and a dark surface of your own gives a dark fill). In development, a `ghost` or icon-only `Button` whose content colour is below 3:1 on the colour behind it logs one `console.warn`; production builds carry no trace of it.
