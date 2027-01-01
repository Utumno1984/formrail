---
'@formrail/core': minor
---

`Tabs` and the Anchor Bar of `ObjectPage`: the selected line and the grey line are one line (#1188). It is 2px thick, the same grey on both (`--color-rop-border-subtle`: the line of the Anchor Bar is lighter than it was), and takes the primary colour under the selected item, with the same two edges: horizontal, vertical, left to right and right to left, and while the list scrolls sideways. Before, the 2px selected line sat on top of a 1px grey one. A horizontal tab list and the Anchor Bar are 1px less tall, a vertical tab list 1px less wide. In a horizontal `TabsList` the grey line is drawn by the box around the list: a border class on the `className` of `TabsList` no longer removes or recolours it. A padding on the line side of `TabsList` separates the line of the selected tab from the line of the list. In a vertical `TabsList` the grey line is a background of the list: a background image class on its `className` replaces it.

The Anchor Bar shows no native scrollbar over its line: when it overflows it has the same edge indicators as `Tabs` (a fade ending in a chevron, a click scrolls one view), so a mouse without a sideways wheel reaches every section. A link focused from the keyboard is brought clear of them. In forced colours the line under the current section is `Highlight`. The indicators are not printed.
