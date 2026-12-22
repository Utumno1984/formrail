---
'@formrail/core': minor
---

`progressiveRows` is now on by default. ListReport and ListReportTable now mount the rows after the first 30 over the next frames: one block per frame, 30 rows and then each block twice the one before (30, 60, 120, 240…; 200 rows in 3 frames, 1,000 rows in 6). Tests that read every row right after a render: wait until the table's scroll container has no `data-rop-rows-pending` attribute, or pass `progressiveRows={false}`.

- The scroll container is the parent of the `<table>` (`screen.getByRole('table').parentElement`, `page.getByRole('table').locator('..')`, or `scrollerRef` on ListReport). The attribute is never on the root of ListReport: a check that it is absent there always passes.
- Testing Library: `await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'))`; with Vitest fake timers, advance the frames with `act(() => vi.advanceTimersToNextFrame())`.
- Playwright: `await expect(scroller).not.toHaveAttribute('data-rop-rows-pending')`.
- With data that loads (`status="loading"`, then the rows), the attribute is not there while the table loads: wait for the first data row first, then for the attribute to go.
- Server rendering: the server's HTML has the first 30 rows and the spacer until the hydration; the other rows mount after it, over the next frames.
- A print started from a React effect or layout effect prints only the rows already mounted: print from an event handler, or pass `progressiveRows={false}` in print views.
- The spacer that stands for the pending rows follows `--rop-list-report-row-height`: rows taller than the token give a shorter spacer.

The Docs of the List Report and of the List Report table have a section "Rows that arrive in a few frames". The virtualized tables of `@formrail/pro` are unchanged.
