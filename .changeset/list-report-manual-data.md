---
'@formrail/core': minor
---

`useListReport`: `manualFiltering`, `manualSearch` and `manualSorting` turn a pipeline stage off for rows a server has already filtered, searched or sorted, and the new `query` is one stable, serializable object to derive the request from. Under a list narrowed with `manualFiltering` or `manualSearch`, the default count reads "n results" where it would read "n of n". "Clear filters" is never a dead end: already on the default pill with no search, it goes to the unfiltered pill, and the button of the "no results" state is shown only when the click would change something. A pill without a `predicate` narrows the list only with `manualFiltering`.
