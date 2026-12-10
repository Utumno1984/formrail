---
'@formrail/core': minor
---

NumberInput: the stepper buttons stay inside the field, 3px from its edges, when `className` or `style` gives the input a
width of its own in a wider container, and in a flex or grid row taller than the field. Each is at least 24x24 CSS px also
with a root font size under 16px (for example `html { font-size: 62.5% }`): the field is then at least 30px tall and
reserves at least 60px at its end. With the default root font size, and no size of your own on the input, the field looks
the same.

If you size the input yourself with `className`, `style` or your own CSS, check these cases:

1. `height: 100%` (`h-full`) or `flex: 1` on the input no longer fills a flex row or a grid cell taller than the field.
   Give it an explicit height.
2. `width: auto` (`w-auto`, also from an app rule such as `input { width: auto }`) now gives the input its own intrinsic
   width. Before, the field stayed at full width. Remove the `w-auto` class, or replace it with `w-full`. For an app rule,
   remove it, narrow its selector, or set `style={{ width: '100%' }}` on the input: `w-full` does not win over a rule
   outside every cascade layer.
3. With the library stylesheet imported last, a width from an earlier cascade layer, or a responsive class such as
   `md:w-64`, no longer wins. Import `@formrail/core/styles.css` first, as the README says (your layers then win), or use
   an inline style.
4. An explicit height under 30px: the 24px steppers pass the bottom edge of the input. Use at least 30px.
5. `align-self` on the input now moves it vertically, not horizontally. Align an element around the component instead.
