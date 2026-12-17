---
'@formrail/core': minor
---

`DatePicker` in a native form (#1094), with the model of `NumberInput`.

- With a `name` (its own or the Field's), a hidden input carries the value as `YYYY-MM-DD`, `""` when the field is empty, the same in every locale. The visible input no longer has a `name`, also inside a named Field. A `disabled` field sends nothing; a read-only, `forced` or `locked` field sends its value.
- A committed text that was not accepted blocks the submit: the browser moves the focus to the field and shows one of three new labels, `labels.unparsable` (`Enter a date.`), `labels.outOfRange(min, max)` (`Enter a date from 03/01/2026 to 03/31/2026.`, with the limits in the field's own format) or `labels.disabledDate` (`This date is not available.`). Not in a form with `noValidate`, nor on a `disabled`, read-only, `forced` or `locked` field. A message set with `setCustomValidity` through the `ref` is kept.
- A native form reset restores `defaultValue` (a controlled field keeps its value) and drops a text being typed or not accepted, without calling `onValueChange`. This is the `DatePicker` part of #328.

**Migration**: a named `DatePicker` now submits `YYYY-MM-DD` instead of the text in the locale's format (`03/15/2026`, `15/03/2026`): a server that parsed that text must read ISO dates. The visible input no longer has the `name` attribute, so a selector `input[name="…"]` now finds the hidden input: select the visible one by its label or role (`getByRole('textbox', { name })`), or by `data-rop-name` inside a named Field. A form that was submitted with a refused text (which sent that text) is now blocked until the text is corrected or emptied; use `noValidate` to keep the submit and show your own errors.
