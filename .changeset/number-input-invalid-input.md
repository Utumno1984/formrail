---
'@formrail/core': minor
---

NumberInput: a committed text outside `[min, max]` or that is not a number is no longer corrected. It stays as
typed, the value becomes `undefined` (`onValueChange(undefined)` when the value changes) and the new
`onInvalidInput(text, reason)` is called, with `reason` `'out-of-range'` or `'unparsable'` (exported type
`NumberInputInvalidReason`), the same contract and order of calls as `DatePicker`. Arrow keys, PageUp/PageDown,
Home/End and the stepper buttons still produce values limited to `[min, max]`. The stepper buttons are now disabled
from the value a step would start from (the valid draft while typing, else the committed value or the number of a
committed text that was not accepted), so a click and the arrow keys agree.

Migration (breaking): the clamp of a typed value on commit is replaced by `onInvalidInput`. Typing `150` with
`max={100}` and leaving the field used to emit `100`; it now emits `undefined` and calls
`onInvalidInput('150', 'out-of-range')`, and typed text that is not a number no longer restores the last valid value
in silence. Show the message from `onInvalidInput` (for example a `Field` `error`), and treat `undefined` as a value
the form cannot save, as for an emptied field.

In a native form, a NumberInput with a `name` (its own or the Field's) now blocks the submit while it shows a text that
was not accepted, also when it is not required: its hidden input would send an empty value. The browser moves the focus
to the field and says why, with the new optional labels `unparsable` ("Enter a number.") and `outOfRange` ("Enter a
number from 0 to 100."). A form that shows its own errors opts out with `noValidate`; a message set with
`setCustomValidity` through the `ref` is kept.

`useObjectPageForm` returns `resetCount`, a number that starts from `0` and grows by one at a `reset` (with or
without a new baseline), never on an edit, a save or a validation. `reset` takes a new optional second argument:
`reset(newBaseline, { keepResetCount: true })` leaves the number as it is, for data that arrives while the user is
working. With `reset` passed directly as a callback that receives a second argument (a mutation's
`onSuccess: form.reset`), the code may stop compiling: write `onSuccess: (saved) => form.reset(saved)`. A wrapper that
takes the baseline only (`reset: (b) => form.reset(b)`) drops the option, so each of its calls counts.

Pass `resetCount` as the `key` of a `NumberInput` or a `DatePicker` whose saved value can be empty
(`key={form.resetCount}`): discarding the form, or hydrating it to an empty value, then drops a text that was not
accepted, which the field could not see otherwise (its value is empty before and after).
