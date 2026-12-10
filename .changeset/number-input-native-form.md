---
'@formrail/core': minor
---

In a native form, a NumberInput with a `name` (its own or the Field's) now blocks the submit while it shows a text that
was not accepted, also when it is not required: its hidden input would send an empty value. The browser moves the focus
to the field and says why, with the new optional `NumberInput` labels `unparsable` ("Enter a number.") and `outOfRange`
("Enter a number from 0 to 100."). A form that shows its own errors opts out with `noValidate`; a message set with
`setCustomValidity` through the `ref` is kept.
