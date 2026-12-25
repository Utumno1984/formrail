---
'@formrail/core': patch
'@formrail/pro': patch
---

A text typed in a `NumberInput` or a `DatePicker` and not committed yet no longer stays on screen over another value of the form when the field is hidden and the browser takes the focus from it with no `blur` (#1166). This happened when `<Activity>` hid the panel while an update moved the field's row: a save of an `ObjectPage` then sent the value of the form, not the one on screen, and with `useFormRebase` there was no conflict. Now, when `<Activity>` or `<Suspense>` shows the field again without the focus, its text is committed by the usual rules, once: `onValueChange`, or `onInvalidInput` after the empty value for a text that is not accepted. `onBlur` is not called. Nothing is called while the field stays hidden, a field that still has the focus keeps its draft, and nothing changes when the `blur` arrives. With `onDraft` connected, `useFormRebase` opens the conflict as soon as the panel is shown. With no `onDraft`, a text whose field has another value by then (another record, a value emptied by the app) is dropped, and the field shows that value.

The two controls cannot tell a discard, or another record, that leaves their value as it was (both empty, for example), nor, with `onDraft` connected, another record from an update: the text is then committed there. Pass `key={form.resetCount}`, which drops any text typed and not committed yet, as it does for a text that was not accepted. A native form reset is now heard while `<Activity>` hides the field too: it was ignored, and the old text was sent.
