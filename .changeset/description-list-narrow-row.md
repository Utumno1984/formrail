---
'@formrail/core': minor
---

`DescriptionList` with `layout="auto"` uses the whole width of a narrow container: below 24rem a value that fits sits at the end of its label's row, and a value that does not fit goes under the label at full width. It is decided per item, in CSS only. From 24rem up, and with `layout="inline"` or `"stacked"`, nothing changes; use `layout="stacked"` to keep every value under its label. A `Skeleton`, `ProgressBar` or horizontal `Divider` without a width takes the rest of the row, as a value or as a label; with a width of its own, or inside a box that has one, it sits at the end of the row, where a text that fits beside the label will be (inside a box with no width of its own this holds for a width in pixels; a percentage, a `maxWidth` or a width set with a class starts right after the label). A nested list always goes under its label. A custom value with no width of its own (content with a percentage width) needs a `min-width` below the threshold.
