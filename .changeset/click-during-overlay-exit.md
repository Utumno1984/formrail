---
'@formrail/core': patch
---

A field clicked or tapped while a Dialog or a Sheet is still playing its exit animation keeps the focus. Before, the end of the animation moved the focus back to the element that had opened the panel, so what was typed next was lost and Enter could open the panel again (for example the search of a List Report right after closing its "Filters" panel). When the user does not press anywhere, the focus still returns to the opener (or, when the opener is gone, to its fallback), as before; so it does after the second click of a double click on a confirm button, which finds the panel no longer taking the pointer and lands on the page behind.
