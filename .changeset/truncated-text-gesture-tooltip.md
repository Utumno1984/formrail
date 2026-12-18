---
'@formrail/core': patch
---

`TruncatedText` mounts its tooltip at the first gesture that can open it (#1112): a non-touch pointer moving onto a truncated text, or a keyboard focus on one. An untouched `TruncatedText` is now one element and one component instead of a full tooltip per text, so a List Report with many truncated cells, headers and breadcrumbs mounts and re-renders much faster. Once mounted the tooltip stays mounted, around the same element: the text node, its box, its accessible name and its attributes are the same before and after. Behaviour is unchanged: the first hover opens the full text after the usual delay and the first Tab onto a text with `tabIndex={0}` opens it at once, Escape closes it with the focus left on the text, a tap opens nothing, and one tooltip-like hint is open at a time. New: an open tooltip also closes when a resize leaves the text fitting (before, only a new text did).
