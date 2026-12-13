---
'@formrail/core': minor
---

`NumberInput` and `DatePicker` keep a committed text that was not accepted by one contract (#1085), stated in the same words in the JSDoc of both.

- The text stays until the value changes to something other than the empty value it gave (`undefined`, `null`). A render that still carries the value from before the commit keeps it, so a parent that applies `onValueChange` inside `startTransition` no longer loses the text the user typed (the field went empty while `onInvalidInput` reported the text). A value from outside still replaces it, and calls nothing. A commit made before the parent applied the previous one is compared with the last value the field emitted, so it is reported too (a refused `150` then `10`, under a transition, ends with `10`).
- A field that becomes blocked (a Field `forced`, `locked` or `disabled`, or the control's own `readOnly` or `disabled`) drops the text that was not accepted and any text being typed in the same render, and shows its value. Nothing is called, and the text does not come back when the field is editable again. Before, `NumberInput` kept showing such a text under a block and dropped a draft only on focus loss, and a native form was blocked again once the field was editable.
- A change of `min` or `max` commits nothing: the next focus loss or Enter checks the text again against the new limits, calls `onValueChange` if it is accepted now, and reports nothing again if it is still refused. `DatePicker` now does this re-check too (also for `isDateDisabled`); before, it never checked an unedited text again.
- `NumberInput`: a focus loss during an IME composition ends the composition, so the next Enter commits (as on `DatePicker`).

**Migration**: a parent that keeps its value and refuses the empty one (`onValueChange={() => {}}`) no longer brings its own number or date back on screen after a text that was not accepted: the text stays, `onInvalidInput` has reported it, and a named `NumberInput` keeps a native form blocked. A valid text the parent refuses still goes back to the parent's value. A message set from `onInvalidInput` is the consumer's to clear when the field is blocked or its value is set from outside: no callback tells those (see the example in the JSDoc of `onInvalidInput`).
