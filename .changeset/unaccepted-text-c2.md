---
'@formrail/core': minor
---

`useObjectPageForm` returns `getLatest()` (#1092), with a stable identity: the `baseline` and `values` the next render shows once React has applied every change made so far, including one it has not rendered yet (a `setValue` called in `startTransition`). `values` and `baseline` stay those of the current render. `useFormRebase` of `@formrail/pro` merges a server update on it, so a value the app applies in a transition is never replaced by the server value in silence. `UseObjectPageFormReturn` has a new required member: a type written by hand for it needs `getLatest`.

`DatePicker`: picking in the calendar the date already selected while a text is being typed drops that text. The field shows the selected date, the draft ends with `'cancel'` and nothing is called, so the next focus loss commits nothing (before, the popover closed and the text stayed, and the focus loss committed it). Over a text that was not accepted, or after a date the parent has not applied yet, the pick sends the date, as typing it and leaving the field would.
