---
'@formrail/pro': patch
---

`useFormRebase` and `resetCount`, the new number of `useObjectPageForm`: applying an update from the server does not
change it, and neither does accepting the removal of a top-level field. A `NumberInput` or a `DatePicker` with
`key={form.resetCount}` stays mounted, so an update of another field leaves alone the focus, the text being typed and
a text that was not accepted. The hook passes `{ keepResetCount: true }` as the second argument of `reset`: a
`RebaseFormBinding` of your own can ignore it, unless it wraps `useObjectPageForm` (`reset: (b) => form.reset(b)`
drops it, and the update counts: pass it on). What happens to a text being typed, or not accepted, when the update
concerns its own field is on `useFormRebase`.
