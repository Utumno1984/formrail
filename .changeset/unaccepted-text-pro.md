---
'@formrail/pro': minor
---

`useFormRebase` merges a server update on the form's latest state (#1092): a value the app has set but React has not rendered yet (a `setValue` in `startTransition`, as when a control's change callback is applied in a transition) is kept and, when it differs from the server value, the field becomes a conflict (`mine` that value). Before, the reset that applies the update came after that value in React's queue, so the form ended with the server value and no conflict. A discard or a hydration still queued is merged the same way. `RebaseFormBinding` has a new optional member, `getLatest()`, which core's form provides; the React Hook Form and TanStack Form bindings do not need it (their stores are synchronous) and behave the same.
