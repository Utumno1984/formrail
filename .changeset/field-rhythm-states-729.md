---
'@formrail/core': minor
---

Field rhythm and control states:

- `Field` messages, on screen and in `aria-describedby` alike, come in this order: the state reason, the help, then
  the error. `aria-describedby` now lists them in the order they are shown (it used to be reason, error, help).
  Reason and help keep their place with or without an error; the error comes last, in the line the Field reserves
  for it.
- Form rhythm, from three new tokens: `--space-rop-field-message-offset` (0.5rem) from the control to its first
  message, `--space-rop-field-message-gap` (0.125rem) between two messages of the same field, and
  `--space-rop-field-gap` (1.25rem) from the last message, or the reserved error line, to the next field. The step
  between two fields with no message is 44px (8 + 16 + 20); override the offset and the gap together to keep it.
  A `Field` carries the field gap as a bottom margin: stack Fields with no gap of your own (a page that keeps a
  `gap` adds it on top); a consumer `mb-*` wins, except as the last child of its container (use `last:mb-*` there). The last child of its container takes no field gap
  (`:last-child`): a card, a section or a dialog body ending on a Field needs no `mb-0`. A Field wrapped alone in
  your own element is that element's last child, so the wrapper carries the distance:
  `mb-[var(--space-rop-field-gap)] last:mb-0` on it, or a `gap` / `row-gap` of `var(--space-rop-field-gap)` on the
  container of the wrappers. The Field still reserves
  one caption line for its error (#147), last, so a one-line error appearing moves nothing below the Field.
  `reserveMessageSpace={false}` takes neither the reserved line nor the distance.
- `FileUpload`: an invalid control gets an error border on its drop area. The area is solid by default and
  dashed only in the forced / locked states (the read-only convention of every control), so the two states stay
  distinct in greyscale too.
- `Button`: a label that wraps keeps the 20px label line height between its lines; a one-line button keeps its
  height (32 / 36 / 44px). Only `Button` passes it to its label: the filter-bar pill and other components that
  share the label wrapper are unchanged.

Migration:

- Remove the `gap` / `row-gap` you set between stacked Fields (it now adds to the Field's own distance), and any
  `mb-0` you put on the last Field of a container (no longer needed).
- A Field wrapped alone in your own element (a grid cell, a `div` per field): give the wrapper
  `mb-[var(--space-rop-field-gap)] last:mb-0`, or give the container a `row-gap` of `var(--space-rop-field-gap)`.
- Code or tests that read `aria-describedby` (or the accessible description) of a Field in order: the state
  reason, then the help, then the error (the error used to come before the help).
