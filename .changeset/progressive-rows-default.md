---
'@formrail/core': minor
---

`progressiveRows` is now on by default. ListReport and ListReportTable now mount the rows after the first 30 over the next frames. Tests that read every row right after a render: wait until the table's scroll container has no `data-rop-rows-pending` attribute, or pass `progressiveRows={false}`.

- Testing Library: `await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'))`; with Vitest fake timers, advance the frames with `act(() => vi.advanceTimersToNextFrame())`.
- Playwright: `await expect(scroller).not.toHaveAttribute('data-rop-rows-pending')`.
- A print started from a React effect or layout effect prints only the rows already mounted: print from an event handler, or pass `progressiveRows={false}` in print views.
- The spacer that stands for the pending rows follows `--rop-list-report-row-height`: rows taller than the token give a shorter spacer.

The Docs of the List Report and of the List Report table have a section "Rows that arrive in a few frames". The virtualized tables of `@formrail/pro` are unchanged.
