---
'@formrail/core': patch
---

Field rhythm and control states:

- A `Field` now carries the distance to the next field: a new token, `--space-rop-field-gap` (2.25rem), measured
  from the bottom of the control (or of its help / state reason) to the top of the next field's label. The
  reserved error line sits inside it, with more room under the message than above it, so an error reads as part
  of its own field and appearing moves nothing below. Stack Fields with no gap of your own (a page that keeps a
  `gap` adds it on top). It is a bottom margin of the Field (its box still ends with the error line), so a
  consumer `mb-*` such as `mb-0` wins. `reserveMessageSpace={false}` takes neither the error line nor the distance.
- `FileUpload`: an invalid control gets an error border on its drop area. The area is solid by default and
  dashed only in the forced / locked states (the read-only convention of every control), so the two states stay
  distinct in greyscale too.
- `Button` (and the filter-bar pill, through the shared label wrapper): a label that wraps keeps the 20px label
  line height between its lines; a one-line button keeps its height (32 / 36 / 44px).
