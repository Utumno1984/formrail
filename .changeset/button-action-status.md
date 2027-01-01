---
'@formrail/core': minor
---

`Button`: new `actionStatus` prop (`idle`, `pending`, `success`, `error` or `partial`; type `AsyncActionStatus`) for a button that runs an asynchronous action. A spinner or the shape of the outcome takes the place of `leadingIcon`, so the width does not change. While `pending` the button is `aria-busy` and `aria-disabled`, keeps the focus, and ignores every activation: a click, a tap, Enter, Space, a submit or reset, a menu or dialog trigger around it. An Enter held down runs the action once. Pass `'idle'` between runs, and a `leadingIcon`. Without the prop nothing changes.
