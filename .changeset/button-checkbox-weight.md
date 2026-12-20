---
'@formrail/core': patch
---

Button and Checkbox: their state and variant utilities (hover, pressed, open, disabled, unavailable, read-only, invalid, forced colours, motion) are now a few component classes (`rop-btn*`, `rop-checkbox*`) with the same selectors and the same look, so a List Report row carries some 4.5 KB of class names instead of 10.5 KB. A `className` that overrides a plain utility of the components (padding, height, colours, border, radius, weight, the box size of a Checkbox) still replaces the default. A `className` with the same state variant the component sets (for example `aria-disabled:cursor-wait`) now wins through the cascade only: see "Styles" in the README. `theme.css` (Tailwind v4 projects) now also ships the focus line of the table cells, which it lacked since the cell focus classes were introduced, and the new Button and Checkbox classes.
