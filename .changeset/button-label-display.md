---
'@formrail/core': minor
---

`Button`: new `labelDisplay` prop. With `labelDisplay="auto"` (sizes `sm`, `md` and `lg`, with a `leadingIcon` and a plain text label) the button is a square with its icon, and its label in a hint on hover and keyboard focus, where every pointer is precise and can hover. On a phone, a tablet, a laptop that also has a touch screen, and in print, it shows icon and text. The accessible name is the same in both. CSS decides before the first paint, by the input and not by the width of the window, so nothing moves at load: the form can change on an open page only when the pointing hardware does, for example when a touch screen is connected, and the toolbar then takes the other layout once. Reserving the width of the text in the compact form would remove its purpose. Without the prop nothing changes.
