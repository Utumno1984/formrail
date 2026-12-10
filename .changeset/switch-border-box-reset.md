---
'@formrail/core': patch
---

Switch: the track no longer shrinks to 36x20, and the thumb no longer touches its border, when the host page applies
a `box-sizing: border-box` reset (unlayered, or in a layer declared after the library's). The 40x24 track is now sized
by a box without border or padding that it fills, so its size does not depend on `box-sizing`.
