---
'@formrail/core': patch
---

Object Page: below 640px the pinned header becomes one row once its title has scrolled away, however tall the window is. Before, a tall phone kept a long title and its actions pinned whole for the entire page. A header already as short as that row stays as it is, and from 640px up its form and sizes do not change. Known limit: in Chromium and WebKit, turning a phone across 640px while the page is scrolled can move the content by the height the header gains (48px with a short title), and it adds up at every round trip.
