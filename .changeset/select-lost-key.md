---
'@formrail/core': patch
---

`Select`: a key pressed right after the list closes is no longer lost (#1212). The focus is back on the trigger in the same task that removes the list, instead of a moment later: Escape followed at once by ArrowDown opens the list again, and Enter followed by ArrowDown opens it on the new value. A focus moved in that moment (Tab to the next field) is no longer taken back to the trigger.
