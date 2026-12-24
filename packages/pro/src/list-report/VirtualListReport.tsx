import { forwardRef, useId, useMemo, useRef, useState, type ReactElement, type Ref } from 'react';
import { composeRefs } from '@formrail/core';
import { ListReportFrame, getNumberFormat, type ListReportFrameLabels, type ListReportFrameProps } from '@formrail/core/internal';
import { VirtualListReportTable, type VirtualListReportTableInternalProps, type VirtualListReportTableProps } from './VirtualListReportTable';
import { useKeepBulkActionsFocus } from './use-keep-bulk-actions-focus';

/** Texts of `VirtualListReport`: those of the core floorplan plus the Pro selection action. */
export interface VirtualListReportLabels extends ListReportFrameLabels {
  /**
   * The "select every result" action of the selection bar (the core's, see `ListReportFrameLabels`), shown in every mode
   * when some but not all of the results are selected. Distinct from the header checkbox's `selectAllResults` on purpose
   * (two controls, two names). Default: "Select all 100,000 results", the number formatted in the `locale` of
   * `useListReport` (`Intl.NumberFormat`; with SSR pass `locale`). A custom function receives the raw number and formats it itself.
   */
  selectAllResultsAction: (resultCount: number) => string;
  /**
   * The same action with server-side pagination (`useListReport({ manualPagination: true })`), where the client has
   * only the rows of the page: it selects every row of the page. Default: "Select all 25 rows on this page", the number
   * formatted in the `locale` of `useListReport`. A custom function receives the raw number and formats it itself.
   * Optional, as it has a default.
   */
  selectAllOnPageAction?: (rowCount: number) => string;
  /**
   * Description of the header checkbox (its name stays `selectAllResults`), linked with `aria-describedby`: it
   * selects every current result, also the rows the virtualization has not mounted. Not rendered while there is no
   * result (the checkbox is disabled then), nor with pagination (the checkbox is then "Select all rows on this page",
   * `labels.selectAllOnPage`). Default: "All 100,000 results, including those not on screen" (for a single
   * result just the number and the word), the number formatted in the `locale` of `useListReport` (`Intl.NumberFormat`; with SSR pass `locale`).
   * A custom function receives the raw number and formats it itself. Those words are English only, in every
   * `locale`, like the other labels (only the number follows the `locale`): to localize them, pass this function
   * in `labels`. Optional, as it has a default: a complete `VirtualListReportLabels` object may leave it out.
   */
  selectAllResultsDescription?: (resultCount: number) => string;
}

const defaultSelectAllOnPageAction =
  (fmt: (n: number) => string) =>
  (rowCount: number): string =>
    `Select all ${fmt(rowCount)} ${rowCount === 1 ? 'row' : 'rows'} on this page`;

const defaultSelectAllDescription =
  (fmt: (n: number) => string) =>
  (resultCount: number): string =>
    resultCount === 1 ? `${fmt(1)} result` : `All ${fmt(resultCount)} results, including those not on screen`;

// The table with the props only this floorplan passes (the header checkbox's description).
const Table = VirtualListReportTable as <Row>(
  props: VirtualListReportTableProps<Row> & VirtualListReportTableInternalProps<Row> & { ref?: Ref<HTMLDivElement> },
) => ReactElement | null;

export type VirtualListReportProps<Row> = Omit<ListReportFrameProps<Row>, 'renderTable' | 'labels'> &
  Pick<VirtualListReportTableProps<Row>, 'virtualizeThreshold' | 'overscan' | 'handleRef'> & {
    /** Texts of the table, of the count and of the selection bar (partial: the rest keeps the English defaults). */
    labels?: Partial<VirtualListReportLabels>;
  };

function VirtualListReportImpl<Row>(props: VirtualListReportProps<Row>, ref: Ref<HTMLDivElement>) {
  const { virtualizeThreshold, overscan, handleRef, labels, scrollerRef, ...frameProps } = props;
  const { table } = props;
  const scroller = useRef<HTMLDivElement | null>(null);
  const mergedScrollerRef = useMemo(() => composeRefs(scrollerRef, scroller), [scrollerRef]);
  // The slot of the bulk actions (the frame's internal ref): a focused action hidden or removed hands the focus to
  // the header checkbox. The slot exists only with the selection (the bar is not rendered without it).
  const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);
  useKeepBulkActionsFocus(actionsSlot, scroller);
  const fmt = (n: number) => getNumberFormat(table.locale).format(n);
  // "Select all N results" is the core's action (`ListReportFrame`), offered here in every mode while the selection is
  // partial. Server-side the results the client has are the rows of the page, and the action says so.
  const selectAllWhenPartial = {
    label: table.manualPagination === true ? (labels?.selectAllOnPageAction ?? defaultSelectAllOnPageAction(fmt)) : undefined,
  };
  // The header checkbox selects every result, mounted or not: a description says so (and how many), since the
  // "Select all N results" action that says it on a wide screen is not there below 640px. Paginated, the checkbox is
  // the core's "Select all rows on this page": its name says what it does, and the description would not be true.
  const descriptionId = `${useId()}-select-all-description`;
  const description =
    table.selection.enabled && table.resultCount > 0 && table.pagination == null
      ? (labels?.selectAllResultsDescription ?? defaultSelectAllDescription(fmt))(table.resultCount)
      : undefined;

  return (
    <ListReportFrame
      {...frameProps}
      ref={ref}
      labels={labels}
      scrollerRef={mergedScrollerRef}
      bulkActionsSlotRef={setActionsSlot}
      selectAllWhenPartial={table.selection.enabled ? selectAllWhenPartial : undefined}
      renderTable={(tableProps) => (
        <>
          <Table
            {...tableProps}
            virtualizeThreshold={virtualizeThreshold}
            overscan={overscan}
            handleRef={handleRef}
            headSelectAllProps={description === undefined ? undefined : { 'aria-describedby': descriptionId }}
          />
          {description === undefined ? null : (
            <span id={descriptionId} hidden>
              {description}
            </span>
          )}
        </>
      )}
    />
  );
}

/**
 * The List Report floorplan of `@formrail/core` (`ListReport`) with the virtualized table
 * (`VirtualListReportTable`): the same title, row of commands, count and selection bar (the core's
 * `ListReportFrame`, not a copy), the same props, plus `virtualizeThreshold`, `overscan` and `handleRef`.
 *
 * - With `useListReport({ selectable: true })` the selection bar has "Select all N results", the core's action
 *   (`labels.selectAllResultsAction`; "Select all N rows on this page", `labels.selectAllOnPageAction`, with
 *   `manualPagination`), here visible in every mode while some but not all of the results are selected (the core's
 *   `ListReport` offers it only with client-side pagination, once the page is whole): it selects every current result
 *   (the core's `toggleAllResults`, on the data — no row is mounted for it), then the focus goes to the header
 *   checkbox, which says its new state; with client-side pagination, where that checkbox was already checked, the live
 *   region of the table says the new count of the bar instead. The consumer's `bulkActions` follow it (with
 *   client-side pagination it is on the last line of the bar, after them).
 * - Below 640px, without pagination and with `manualPagination`, the action is not there (CSS: out of the layout, of
 *   the accessibility tree and of the tab order): the bar is the one of `ListReport`, on one line, and the header
 *   checkbox does the same. Without pagination it selects every result, unmounted rows included, and its description
 *   says so ("All 10,000 results, including those not on screen", `labels.selectAllResultsDescription`). With
 *   client-side pagination (`paginated`) the header checkbox selects only the page ("Select all rows on this page"),
 *   so the action stays at every width, with its short text below 640px ("Select all 10,000",
 *   `labels.selectAllResultsActionShort`), on a line of its own at the bottom of the bar: it is the one way to select every page. When the action (or a consumer
 *   action) has the focus and goes away (a viewport resized or a tablet rotated across 640px, `bulkActions` dropped),
 *   the focus goes to the header checkbox.
 * - `scrollerRef` is the table's scroll container, as in `ListReport` (`useListReportScrollRestoration`).
 *
 * See `VirtualListReportTable` for the virtualization contract (threshold, fixed pitch, focus, range
 * selection, Escape, limits).
 */
export const VirtualListReport = /* @__PURE__ */ forwardRef(VirtualListReportImpl) as <Row>(
  props: VirtualListReportProps<Row> & {
    /** The floorplan's root `<div>` (the table's scroll container is `scrollerRef`). */
    ref?: Ref<HTMLDivElement>;
  },
) => ReactElement | null;
