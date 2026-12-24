import type { ComponentType } from 'react';
import { Pagination, type PaginationInternalProps, type PaginationLabels, type PaginationProps } from '../pagination/Pagination';
import { cn } from '../utils/cn';
import {
  paginationHiddenClass,
  paginationNarrowOnlyClass,
  paginationRangeClass,
  paginationRangeSelectableClass,
  paginationRowClass,
  paginationRowInnerClass,
  paginationWideOnlyClass,
} from './list-report-styles';
import type { ListReportTableStatus } from './ListReportTableShell';
import type { ListReportPagination } from './types';

/** The default range summary, with the numbers formatted by `fmt`: "26–50 of 1,234", "26–50 of more than 50", "51 of 51". */
export const defaultRange =
  (fmt: (n: number) => string) =>
  (firstRow: number, lastRow: number, rowCount: number | null): string => {
    const rows = firstRow === lastRow ? fmt(firstRow) : `${fmt(firstRow)}–${fmt(lastRow)}`;
    return rowCount === null ? `${rows} of more than ${fmt(lastRow)}` : `${rows} of ${fmt(rowCount)}`;
  };

// The control with the props only this row gives it.
const RowPagination = Pagination as ComponentType<PaginationProps & PaginationInternalProps>;

// Under 20rem of row, no sibling of the current page: the form is chosen by the CSS of the row (see the classes).
const NARROW_FORM = { siblingCount: 0, wideOnlyClassName: paginationWideOnlyClass, narrowOnlyClassName: paginationNarrowOnlyClass };

/** @internal Props of {@link ListReportPaginationRow}. */
export interface ListReportPaginationRowProps {
  pagination: ListReportPagination;
  status: ListReportTableStatus;
  /** The range summary (`labels.range`, or the default formatted in the report's locale). */
  range: (firstRow: number, lastRow: number, rowCount: number | null) => string;
  labels: PaginationLabels | undefined;
  /** Ids: the hidden text that starts the name of the `nav`, the title that ends it, the table it controls. */
  nameStartId: string;
  titleId: string;
  tableId: string;
  /** The table has a selection column: the range starts where its first text column does. */
  selectable: boolean;
}

/**
 * @internal The row under the table of a paginated `ListReportFrame`: the range summary and a `Pagination`. Rendered in
 * every state, so its appearance never moves the page; what it has nothing true to say about is hidden, not removed.
 */
export function ListReportPaginationRow(props: ListReportPaginationRowProps) {
  const { pagination, status, range, labels, nameStartId, titleId, tableId, selectable } = props;
  const { firstRow, lastRow, hasNextPage, pageCount } = pagination;
  // Rows replaced by the error strip, or none on screen: no range to give.
  const rangeShown = status !== 'error' && firstRow > 0;
  // An unknown total is known once there is no next page: the rows up to the last.
  const rowCount = pagination.rowCount ?? (hasNextPage ? null : lastRow);
  // The first load, before any count: nothing to page through yet.
  const waiting = status === 'loading' && firstRow === 0 && pagination.rowCount === null && !hasNextPage;
  return (
    <div data-rop-pagination-row="" className={paginationRowClass}>
      <div className={paginationRowInnerClass}>
        <span
          data-rop-range=""
          className={cn(paginationRangeClass, selectable && paginationRangeSelectableClass, !rangeShown && paginationHiddenClass)}
        >
          {rangeShown ? range(firstRow, lastRow, rowCount) : '\u00a0'}
        </span>
        <span id={nameStartId} hidden>
          {labels?.navigation ?? 'Pagination'}
        </span>
        <RowPagination
          page={pagination.page}
          pageCount={pageCount}
          hasNextPage={hasNextPage}
          onPageChange={pagination.setPage}
          disabled={waiting}
          labels={labels}
          aria-labelledby={`${nameStartId} ${titleId}`}
          aria-controls={tableId}
          siblingCount={1}
          narrowForm={NARROW_FORM}
          // A single page: nothing to move between, the space stays.
          className={pageCount === 1 ? paginationHiddenClass : undefined}
        />
      </div>
    </div>
  );
}
