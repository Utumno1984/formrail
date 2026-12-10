---
'@formrail/pro': patch
---

`useFormRebase`: an update from the server does not change the `resetCount` of `useObjectPageForm`. A `NumberInput` or a
`DatePicker` with `key={form.resetCount}` stays mounted, so an update of another field no longer takes away the focus,
the text being typed or a text that was not accepted. The same when `acceptTheirs` removes a top-level field. The hook
passes `{ keepResetCount: true }` as the second argument of `reset`: a `RebaseFormBinding` of your own can ignore it.
What happens to a text being typed, or not accepted, when the update concerns its own field is on `useFormRebase`.
