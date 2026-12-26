---
'@formrail/core': minor
---

List Report cell presets, second part: `dateCell` and `dateTimeCell` return the `cell` of a date column (a `<time>` written by `Intl.DateTimeFormat`; a date-only string keeps its day in every time zone, an instant is shown in `timeZone`; an unreadable date shows the named dash).
