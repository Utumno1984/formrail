---
'@formrail/core': patch
---

`Select`: a key pressed right after a key closes the list is no longer lost (#1212). The focus is back on the trigger in the same task that removes the list, instead of a moment later: Escape followed at once by ArrowDown opens the list again, and Enter followed by ArrowDown opens it on the new value. A focus moved after the close stays where it went: Tab to the next field, or a consumer that moves the focus from an effect (`useEffect`) on the new value, or later. As before, a focus moved while the pick is still being handled (inside `onValueChange`, in a `useLayoutEffect`, with `autoFocus` on a field that appears) ends on the trigger.
