---
'@formrail/core': minor
---

Object Page: the header's title, status and actions stay pinned while the content scrolls; the subtitle scrolls away. The order is now header, Anchor Bar, sections (the bar used to come first), on screen, in the DOM and for Tab. The pinned area takes at most 40% of the scroller's height above the virtual keyboard: when header and bar do not fit, only the header is pinned, and when it does not fit either, only the bar, as before. When it grows with the focus in a field (the keyboard closes, a title wraps while it is typed), the field stays clear of it, and a `Field` that brings itself back into view lands below it, unless it was given a top scroll margin of its own. Where the page does not scroll its own content (no height from the parent) nothing is pinned, and `--rop-object-page-sticky-offset` is not set. In print nothing is pinned. `ObjectPageHeader` must be a direct child of `ObjectPage` to stay pinned (a development warning says so).
