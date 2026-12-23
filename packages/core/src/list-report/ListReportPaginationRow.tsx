import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pagination, type PaginationLabels } from '../pagination/Pagination';
import { cn } from '../utils/cn';
import {
  paginationHiddenClass,
  paginationRangeClass,
  paginationRangeSelectableClass,
  paginationRowClass,
  paginationRowInnerClass,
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

// SSR: useLayoutEffect warns on the server (React 18).
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** Below this width of the row (px, 20rem) the control shows no sibling of the current page, so it holds on one line. */
export const NARROW_ROW_WIDTH = 320;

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
  // A narrow row (a phone, a side panel): first, current and last page only, so the control keeps one line and the
  // row its two. Measured before paint, then on every resize of the row.
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [narrow, setNarrow] = useState(false);
  useIsomorphicLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    // 0: not laid out (hidden, or no layout engine), nothing to fit.
    const measure = () => setNarrow(row.clientWidth > 0 && row.clientWidth < NARROW_ROW_WIDTH);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={rowRef} data-rop-pagination-row="" className={paginationRowClass}>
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
        <Pagination
          page={pagination.page}
          pageCount={pageCount}
          hasNextPage={hasNextPage}
          onPageChange={pagination.setPage}
          disabled={waiting}
          labels={labels}
          aria-labelledby={`${nameStartId} ${titleId}`}
          aria-controls={tableId}
          siblingCount={narrow ? 0 : 1}
          // A single page: nothing to move between, the space stays.
          className={pageCount === 1 ? paginationHiddenClass : undefined}
        />
      </div>
    </div>
  );
}
