import { forwardRef, type ReactElement, type Ref } from 'react';
import { ListReportFrame, type ListReportFrameLabels, type ListReportFrameProps } from './ListReportFrame';
import { ListReportTable, type ListReportTableProps } from './ListReportTable';

export type ListReportLabels = ListReportFrameLabels;
export type ListReportProps<Row> = Omit<ListReportFrameProps<Row>, 'renderTable'> &
  /**
   * Passed to `ListReportTable` (see there): the rows after the first 30 mount over the next frames. On by default;
   * `false` mounts every row in the first commit. Never rendered to the DOM.
   * @default true
   */
  Pick<ListReportTableProps<Row>, 'progressiveRows'>;

function ListReportImpl<Row>(props: ListReportProps<Row>, ref: Ref<HTMLDivElement>) {
  const { progressiveRows, ...frameProps } = props;
  return (
    <ListReportFrame
      {...frameProps}
      ref={ref}
      renderTable={(tableProps) => <ListReportTable {...tableProps} progressiveRows={progressiveRows} />}
    />
  );
}

// Implementation: `ListReportFrame` with `renderTable` = `ListReportTable`.
/**
 * The List Report floorplan (simple version): the title, one row of commands (search, pills, actions) right above
 * the table, and the table, in one flex column that fills its parent, with a **single scroller** (the table's
 * container: what is above stays put, the table header sticks to its top). Below the table, only when there is
 * something to say: the count or the selection bar.
 *
 * - Wide (the report at least 768px): the search and the pills at the start of the row, wrapping, the actions at its
 *   end. From 640px: the same row, with a "Filters (n)" button that opens the pills in a panel at the bottom of the
 *   screen. Narrower: at most three rows, the title, the search with that button, the actions.
 * - `actionItems` are the actions as data (`ActionBar`'s): what does not fit goes into a menu. `actions` is a free slot,
 *   which wraps. `toolbarStart` replaces the search and the pills, `breadcrumbs` the title (which stays a heading for
 *   screen readers).
 * - Give it a parent with a height (`height`, or a flex/grid cell with `min-height: 0`) and only the
 *   table scrolls. In the normal flow of the document (no height) it does not collapse: the table grows
 *   with its rows and the page scrolls. Either way there is one scroller.
 * - The table is named by the title text (`aria-labelledby`, no duplicated text; a title with an icon
 *   still names it by its text). The count ("12 of 40") is there while a pill or the search narrows the list, below
 *   the table, in the place of the selection bar; it is **not** a live region. The only live region is the table's: it announces its changes of state (loading, empty, no
 *   results, error, data back), not a change of the number of results while the data stays on screen.
 * - "Clear filters" works without wiring (`table.clearFilters()`; when the default pill itself leaves no
 *   result the hook goes to the unfiltered pill), then the focus goes to the search box or the first pill of the bar.
 * - `status`, `errorMessage`, `onRetry`, `loadingRowCount`, `labels` and `progressiveRows` reach `ListReportTable` unchanged;
 *   `filtersLabel`, `searchLabel`, `showSearch`, `clearSearchLabel`,
 *   `searchPlaceholder`, `filterBarLabel` (as `aria-label`) and `filterBarLabelledBy` (as `aria-labelledby`) reach `ListReportFilterBar`. The other props go on the root.
 *
 * - Selection (`useListReport({ selectable: true })`): with rows selected, a bar below the table, which gives it its
 *   room from the bottom: nothing above moves, and the row just selected stays in view. When it is the page that
 *   scrolls, the bar sticks to the bottom of the screen. It has the count ("3 selected (2 hidden by filters)"), the bulk
 *   actions (`bulkActions`, a free slot, or `bulkActionItems`, as data with a "More" menu) and "Clear selection". In
 *   the Tab order it is before the table. Its buttons leave with the selection: the focus then goes to the "select all
 *   results" checkbox or, when that is out of view, to the one of the first row in view, and nothing scrolls. The same
 *   when an action empties the selection, or a Dialog opened from the bar (no `returnFocusRef` needed). The bar is a
 *   named group, not a live region: the checkbox that was toggled already says its new state.
 *
 * The parts stay exported (`ListReportFilterBar`, `ListReportTable`) for other layouts.
 *
 * ## Rows that arrive in a few frames
 *
 * A List Report of more than 30 rows mounts the first 30 in the first commit, plus the ones needed to fill the view before
 * the first paint, then one block per animation frame, in the order of `table.rows`: 30 rows, then each block twice the
 * one before (30, 60, 120, 240…; 200 rows: 3 frames, 1,000 rows: 6). Up to 30 rows, every row is in the first commit.
 * It is not virtualisation: no row is ever removed, and a complete table is the table of `progressiveRows={false}`.
 *
 * - **The spacer.** While rows are pending, the body ends with one row, `<tr aria-hidden="true" data-rop-pending>`,
 *   as tall as the pending rows, and the scroll container carries `data-rop-rows-pending`: the table and its scrollbar
 *   have their final size from the first frame. The spacer follows the row-height token,
 *   `--rop-list-report-row-height`: rows taller than the token (a cell that wraps, `truncate: false`) give a shorter
 *   spacer, and the scrollbar shrinks a little as they arrive.
 * - **What mounts every row at once.** Any key (not a modifier alone: Tab, Ctrl+F, Cmd+F and F3 reach every row), any
 *   scroll (wheel, keys, scrollbar, touch, `scrollTop`, a restored position), a print, the page being hidden, and a
 *   change of `table.rows` (a sort, a search, a filter, new rows). A hidden page, or no `requestAnimationFrame`, mounts
 *   every row in the first commit. "Select all results", the counts and the announcements cover every result from the
 *   first frame.
 * - **Server rendering.** The HTML of the server has the first 30 rows and the spacer, until the hydration: without
 *   JavaScript, or while it loads, the other rows are not in the page. They mount after the hydration, over the next
 *   frames.
 * - **Find in page from the browser menu.** No key reaches the page: the rows not mounted yet are found once they
 *   arrive, a few frames later.
 * - **Printing.** A print from an event handler (a button) has every row. A print started during a React render or
 *   commit (from an effect or a layout effect) prints only the rows already mounted. When it runs after the table's
 *   own layout effects (any `useEffect`, or a layout effect of a parent or of a component after the table), the
 *   pending rows are mounted right after, and a development warning says so once per table. A layout effect that runs
 *   before the table's own, in the commit that mounts the table (a component before it, or inside one of its cells),
 *   prints the first rows with no warning, and the others keep arriving over the next frames; in a later commit the
 *   table's listener is in place, and the warning is given. In a print view, pass `progressiveRows={false}`, or print
 *   once `data-rop-rows-pending` is gone.
 * - **Tests.** A test that reads every row right after a render first waits until the scroll container has no
 *   `data-rop-rows-pending`. `scroller` below is that container, the parent of the `<table>`: in Testing Library
 *   `screen.getByRole('table').parentElement`, in Playwright `page.getByRole('table').locator('..')`, or the element of
 *   the table's `ref` (`scrollerRef` on `ListReport`). The attribute is never on the root of `ListReport` (its `ref`, a
 *   `data-testid` given to it): a check that it is absent there always passes. With data that loads (`status="loading"`,
 *   then the rows), the attribute is not there yet while the table loads: wait for your first data row first (Testing
 *   Library `findByText`, Playwright `toBeVisible` on its text), then for the attribute to go:
 *   - Testing Library: `await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'))`, with
 *     `scroller` found once before the wait (a role query walks the whole table on every check). jsdom renders rich
 *     rows slowly: give `waitFor` a `timeout` above its default second for a few hundred rows;
 *   - Playwright: `await expect(scroller).not.toHaveAttribute('data-rop-rows-pending')`;
 *   - with fake timers the frames advance with the fake clock (Vitest and Jest fake `requestAnimationFrame`): Jest's
 *     `waitFor` advances it by itself; with Vitest, advance it one frame at a time
 *     (`act(() => vi.advanceTimersToNextFrame())`), then read the rows.
 *
 *   Or pass `progressiveRows={false}` to have every row in the first commit, as before.
 */
export const ListReport = /* @__PURE__ */ forwardRef(ListReportImpl) as <Row>(
  props: ListReportProps<Row> & {
    /** The floorplan's root `<div>` (the table's scroll container is `scrollerRef`). */
    ref?: Ref<HTMLDivElement>;
  },
) => ReactElement | null;
