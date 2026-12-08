---
'@formrail/core': minor
---

New `PageLayout`: a generic page skeleton, a flex column with a fixed row order (breadcrumbs, title and actions,
info, filters, body, footer) and empty slots. A slot that is not given, or whose content renders nothing, takes no
space and leaves no gap. In a parent with a height only the body shrinks; without one the page scrolls. No padding,
no border and no landmark of its own.
