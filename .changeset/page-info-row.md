---
'@formrail/core': minor
---

New `PageInfo`: a row of key figures for the `info` slot of `PageLayout`, from a list of label and value items with an
optional decorative icon. `variant="flat"` (the default) is one line of running text; `variant="cards"` shows small
read-only stat cards, which below 40rem of width stay on one line and scroll sideways, with a shade on each clipped
side and a named, focusable region scrolled by the arrow keys. Numbers are formatted in `locale`, an absent value
shows a dash read as `labels.empty`, and an empty list renders nothing.
