---
'@formrail/core': patch
---

List Report, selection bar, Free and Pro. Without pagination, below 640px, the `bulkActions` that do not fit beside the count now take the next line at the full width of the bar, instead of a narrow column: with seven short actions at 320px the bar is 173px tall instead of 289px. One or two short actions that fit beside the count stay there, and from 640px and with pagination nothing changes. With `bulkActions` and `bulkActionItems` together, the button that clears and the count stay on one line, the actions that share a line are next to each other at the end of the bar, and the button of the menu fills the room that is left. With client-side pagination, when "Select all N results" goes away because the selection or the rows changed from outside while it had the focus, the focus goes to the table and is no longer lost.
