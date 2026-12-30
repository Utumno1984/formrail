---
'@formrail/core': patch
---

`ActionBar`: when another action becomes the `primary` one, a focused button that changes its place on the line keeps the focus. Until now the button was mounted again and the focus was lost, so a keyboard user had to start again from the top of the page.
