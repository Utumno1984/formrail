---
'@formrail/core': patch
---

Field rhythm and control states:

- `Field` messages come in a new order: the error right under the control, then the state reason, then the help,
  both on screen and in `aria-describedby` (which lists the rendered messages in the order they are shown; it used
  to be reason, error, help).
- Form rhythm, from three new tokens: `--space-rop-field-message-offset` (0.5rem) from the control to its first
  message, `--space-rop-field-message-gap` (0.125rem) between two messages of the same field, and
  `--space-rop-field-gap` (1.5rem) from the last message, or the reserved error line, to the next field. A `Field`
  carries that last distance: stack Fields with no gap of your own (a page that keeps a `gap` adds it on top). It
  is a bottom margin of the Field, so a consumer `mb-*` such as `mb-0` wins. The Field still reserves one caption
  line for its error (#147): with no message it sits under the control; with a reason or a help and no error it
  stays under the last of them, so a one-line error appearing moves nothing below the Field.
  `reserveMessageSpace={false}` takes neither the reserved line nor the distance.
- `FileUpload`: an invalid control gets an error border on its drop area. The area is solid by default and
  dashed only in the forced / locked states (the read-only convention of every control), so the two states stay
  distinct in greyscale too.
- `Button` (and the filter-bar pill, through the shared label wrapper): a label that wraps keeps the 20px label
  line height between its lines; a one-line button keeps its height (32 / 36 / 44px).
