import { forwardRef, type ReactElement, type Ref } from 'react';
import { ListReportFrame, type ListReportFrameLabels, type ListReportFrameProps } from './ListReportFrame';
import { ListReportTable, type ListReportTableProps } from './ListReportTable';

export type ListReportLabels = ListReportFrameLabels;
export type ListReportProps<Row> = Omit<ListReportFrameProps<Row>, 'renderTable'> &
  /** Passed to `ListReportTable` (see there): the rows mount over a few frames. Never rendered to the DOM. */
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
 */
export const ListReport = /* @__PURE__ */ forwardRef(ListReportImpl) as <Row>(
  props: ListReportProps<Row> & {
    /** The floorplan's root `<div>` (the table's scroll container is `scrollerRef`). */
    ref?: Ref<HTMLDivElement>;
  },
) => ReactElement | null;
