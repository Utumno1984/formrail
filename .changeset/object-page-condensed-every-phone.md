---
'@formrail/core': patch
---

Object Page: below 640px the pinned header becomes one row once its title has scrolled away, however tall the window is. Before, a tall phone kept a long title and its actions pinned whole for the entire page. A header already as short as that row stays as it is, and from 640px up nothing changes. Turning a phone, or resizing the window across 640px, while the page is scrolled now keeps the content where it was.
