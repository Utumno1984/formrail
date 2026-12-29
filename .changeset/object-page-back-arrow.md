---
'@formrail/core': minor
---

Object Page: `ObjectPageHeader` takes the way back as `back={{ label, href?, onNavigate? }}`: an arrow before the title at every width, a link with an `href` and a button without, with a 44px area that is always in view while the header is pinned and that mirrors right to left. Below 640px only the first line of the title gives room to the arrow: the other lines, a status that wraps and the subtitle start at the edge of the content. `label` is its accessible name. A plain click calls `onNavigate` once; a click with a modifier on a link belongs to the browser. A "Back" button left among the `actions` keeps working. In the one-row header of a scrolled page a click on the title, or the new "Scroll to top" control behind it (`labels.scrollToTop`), goes to the top and gives the title the focus. In that row an action's label is no longer broken inside a word with text at 200%. An `actions` part that renders nothing takes no room.
