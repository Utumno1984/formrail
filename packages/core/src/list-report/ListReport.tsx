import { forwardRef, type ReactElement, type Ref } from 'react';
import { ListReportFrame, type ListReportFrameLabels, type ListReportFrameProps } from './ListReportFrame';
import { ListReportTable } from './ListReportTable';

export type ListReportLabels = ListReportFrameLabels;
export type ListReportProps<Row> = Omit<ListReportFrameProps<Row>, 'renderTable'>;

function ListReportImpl<Row>(props: ListReportProps<Row>, ref: Ref<HTMLDivElement>) {
  return <ListReportFrame {...props} ref={ref} renderTable={(tableProps) => <ListReportTable {...tableProps} />} />;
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
 * - `scrollbarGutter="stable"` keeps the room of the table's vertical scrollbar: for a report with a height, where
 *   narrowing the list or searching it can leave too few rows to scroll.
 * - The table is named by the title text (`aria-labelledby`, no duplicated text; a title with an icon
 *   still names it by its text). The count ("12 of 40") is there while a pill or the search narrows the list, below
 *   the table, in the place of the selection bar; it is **not** a live region. The only live region is the table's: it announces its changes of state (loading, empty, no
 *   results, error, data back) and a first load, not a change of the number of results while the data stays on screen.
 * - "Clear filters" works without wiring (`table.clearFilters()`: back to the default pill and no search; already
 *   there, or when the default pill itself leaves no result, the unfiltered pill), then the focus goes to the search box or the first pill of the bar. It is
 *   shown only when it would change something.
 * - `status`, `errorMessage`, `onRetry`, `loadingRowCount` and `labels` reach `ListReportTable` unchanged;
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
 *   named group, not a live region: the checkbox that was toggled already says its new state. "Select all N results",
 *   which toggles no checkbox, has the live region of the table say the new count instead ("10,000 selected (9,975 on
 *   other pages)", the bar's own text), once per use, never for a selection changed from outside.
 *   With pagination the header checkbox is "Select all rows on this page": it selects or clears only the current page,
 *   and the selection is kept by id across pages, so the bar also says the selected rows of the other pages ("3
 *   selected (2 on other pages)", `labels.selectionOtherPages`). With client-side pagination, once every row of the page
 *   is selected while other results are not, the bar offers "Select all 1,234 results" (`labels.selectAllResultsAction`,
 *   "Select all 1,234" below 640px), which selects every page; then the focus goes to the header checkbox. It has a
 *   line of its own at the bottom of the bar, last in its Tab order, at every width; not offered, it takes no room. The
 *   count and your actions keep their place in the bar: the line comes from the table when the report has a bounded
 *   height (the bar grows upwards) and adds to the page otherwise, and the row just selected stays in view. Below 640px,
 *   with pagination, the count has the first line of the bar with "Clear selection" and is never cut (it wraps); your
 *   actions are on the next one. Not server-side (`manualPagination`): the client does not know the ids of the other pages.
 *
 * - Pagination (`useListReport({ paginated: true })` for rows already in the browser, `manualPagination` for one page
 *   of a server-side result): a row under the table (and under the selection bar) with the range summary ("26–50 of
 *   1,234", `labels.range`) at the start and a `Pagination` at the end, on two lines in a report narrower than 640px.
 *   It takes the place of the count. It is there in every state (loading, empty, no results, error, data) with the same
 *   height: the range is hidden while there are no rows to describe, the control while there is a single page, and
 *   the body keeps the height of a page (`loadingRowCount` defaults to `pageSize`), so nothing moves from page to
 *   page. The control stays enabled while a page loads (the focus stays on Next; on the last page it moves to the
 *   current page), except on the first load. The `nav` is named "Pagination" followed by the title
 *   (`labels.pagination`) and controls the table. When the rows of another page arrive, the live region of the table
 *   says "Page 3 of 40" (`labels.pageAnnouncement`) and a scroller with a height goes back to the top; a sort, pill
 *   or search gesture announces the number of results instead. Server-side, keep the previous rows with
 *   `status="loading"` while the next page loads: they stay on screen, marked busy. A load that lasts more than 1
 *   second is announced once (`labels.loading`), a shorter one is not: only the rows that arrive are.
 *
 * The parts stay exported (`ListReportFilterBar`, `ListReportTable`) for other layouts.
 */
export const ListReport = /* @__PURE__ */ forwardRef(ListReportImpl) as <Row>(
  props: ListReportProps<Row> & {
    /** The floorplan's root `<div>` (the table's scroll container is `scrollerRef`). */
    ref?: Ref<HTMLDivElement>;
  },
) => ReactElement | null;
