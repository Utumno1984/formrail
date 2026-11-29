---
'@formrail/core': patch
'@formrail/pro': patch
---

Browser support policy: the README of `@formrail/core` gains a "Browser support" section (Baseline Widely
available for everything a component needs, newer features only as progressive enhancements). The inline SVG of
the built-in icons and of the Checkbox, Calendar, Pagination, Spinner, Tabs, DatePicker and ChangeSummary is
written in its optimised form (same geometry, shorter path data); nothing renders differently. The compiled
`styles.css` of both packages is unchanged.
