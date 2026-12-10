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
