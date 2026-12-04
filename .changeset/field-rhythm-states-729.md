---
'@formrail/core': patch
---

Field rhythm and control states:

- `Field` messages come in a new order: the error right under the control, then the state reason, then the help,
  both on screen and in `aria-describedby` (which lists the rendered messages in the order they are shown; it used
  to be reason, error, help).
- Form rhythm, from three new tokens: `--space-rop-field-message-offset` (0.5rem) from the control to its first
  message, `--space-rop-field-message-gap` (0.125rem) between two messages of the same field, and
  `--space-rop-field-gap` (1.25rem) from the last message, or the reserved error line, to the next field. The step
  between two fields with no message is 44px (8 + 16 + 20); override the offset and the gap together to keep it.
  A `Field` carries the field gap as a bottom margin: stack Fields with no gap of your own (a page that keeps a
  `gap` adds it on top); a consumer `mb-*` wins. The last child of its container takes no field gap
  (`:last-child`): a card, a section or a dialog body ending on a Field needs no `mb-0`. A Field wrapped alone in
  your own element is that element's last child, so the wrapper carries the distance:
  `mb-[var(--space-rop-field-gap)]` on it, or a `gap` of that size between the wrappers. The Field still reserves
  one caption line for its error (#147): with no message it sits under the control; with a reason or a help and
  no error it stays under the last of them, so a one-line error appearing moves nothing below the Field.
  `reserveMessageSpace={false}` takes neither the reserved line nor the distance.
- `FileUpload`: an invalid control gets an error border on its drop area. The area is solid by default and
  dashed only in the forced / locked states (the read-only convention of every control), so the two states stay
  distinct in greyscale too.
- `Button` (and the filter-bar pill, through the shared label wrapper): a label that wraps keeps the 20px label
  line height between its lines; a one-line button keeps its height (32 / 36 / 44px).
