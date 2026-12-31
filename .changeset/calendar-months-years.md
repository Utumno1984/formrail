---
'@formrail/core': minor
---

`Calendar` and `DatePicker`: a distant date in a few presses. Double arrows change the year; the month and the year in the title are buttons that show the 12 months, or 24 years at a time, in place of the days and in the same room; "Today" under the days selects today. Everything works from the keyboard (arrows, Home/End, Page Up/Down for the years, Enter), and Escape goes back to the days before it closes a `DatePicker`, a `Dialog` or a `Sheet` around the calendar. `min` and `max` apply to months and years too. Month names wrap between words; with enlarged text, where a single word is wider than its cell, the months are in 2 columns. The title shows the short month name, in the order of the locale; the full name is still announced and read.

New texts in `CalendarLabels` and `DatePickerLabels`: `previousYear`, `nextYear`, `previousYears`, `nextYears`, `chooseMonth`, `chooseYear`, `today`. The calendar is 47px taller, and there are more buttons before the days in the Tab order. In a locale whose titles are too long for the room between the arrows (such as Arabic), the title has a line of its own in every month, 32px more.
