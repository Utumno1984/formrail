---
'@formrail/core': minor
---

A draft channel for the controls that commit on blur (#1092): a form can know that a text is being typed that it does not hold yet.

- New type `DraftEvent` (`'start' | 'resume' | 'commit' | 'cancel'`) and a new member of `FieldControlProps`, `reportDraft(event)`. Like `state` and `interactionBlocked` it is not enumerable, so `{...control}` never puts it on the DOM, and a spread drops it: pass it by name (`reportDraft={control.reportDraft}`). The `control` object keeps its identity.
- New prop `ValidationProvider` › `onDraft(name, event)`: every `Field` below it with a `name` forwards the reports of its control with that name. A new function on every render re-renders no Field; the latest one is called. Nested providers: the innermost one is the only source, as for `fieldErrors`.
- `NumberInput` and `DatePicker` report their own drafts: `'start'` when the user changes the text or starts an IME composition; `'commit'` just before `onValueChange` (a step, an arrow key, a calendar pick, and the empty value of a text that was not accepted included); `'cancel'` when the draft ends with no callback (an equal value, a block, a native form reset, an unmount or a hiding by `<Activity>`, a composition cancelled with no change); `'resume'` when `<Activity>` shows the control again with the text it kept, so a receiver can tell that draft from a new one typed after the user saw the value. A value, a `locale` or a hydration from outside reports nothing. Pass `useFormRebase().reportDraft` (`@formrail/pro`) as `onDraft`, so that an update of a field the user is typing in becomes a conflict instead of a silent overwrite.
- `DatePicker` keeps the text being typed when a value or a `locale` comes from outside, as `NumberInput` and `Combobox` do: the text stays until the focus leaves the input or Enter, and is read with the format that applies then. Without a text being typed, the text follows the value at once, and a kept text that was not accepted is still replaced.

**Migration**:

- `DatePicker`: a value set from outside while the user types (an update from the server, a hydration that comes late) no longer replaces the text being typed. When the user leaves the field, the typed date (or the empty value of a text that was not accepted) replaces the value from outside, as on `NumberInput`. With `useFormRebase`, pass `onDraft={rebase.reportDraft}` to the `ValidationProvider`: the field then becomes a conflict. Without `onDraft`, the commit replaces the server value.
- `FieldControlProps` has a new required member, `reportDraft`. Code that builds that type by hand (a test fixture, a mock of `useFieldControl`) adds it, for example `reportDraft: () => {}`.
