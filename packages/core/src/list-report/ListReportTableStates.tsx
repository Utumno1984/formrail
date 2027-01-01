import type { ReactNode } from 'react';
import { Button } from '../button/Button';
import { MessageStrip } from '../message-strip/MessageStrip';
import {
  bodyCellAlignClass,
  fillerCellClass,
  ROW_PITCH_EXTRA_PX,
  rowActionsSkeletonCellClass,
  selectBodyCellClass,
  skeletonBarClass,
  stateBoxClass,
  stateCellClass,
  stateCellTopClass,
  stateStripClass,
} from './list-report-table-styles';
import type { ListReportColumn } from './types';

/** Texts of `ListReportTable` (all overridable; the defaults are in English). */
export interface ListReportTableLabels {
  /**
   * Announced when the table starts loading, also when it is mounted loading; with `paginated` or
   * `manualPagination`, only when the load lasts more than 1 second. Default `Loading…`.
   */
  loading: string;
  /** `status="ready"` and no rows at all. Default `No data`. */
  empty: string;
  /** There are rows, but the current filters (or search) leave none visible. Default `No results for the current filters`. */
  noResults: string;
  /** Message of the error strip when `errorMessage` is not given; also its announcement. Default `Unable to load data`. */
  error: string;
  /**
   * Name of the tone of the error strip, hidden on screen and read before its message ("Error: …"). Default `Error`.
   * Optional, as it has a default.
   */
  errorTone?: string;
  /** Button of the error strip (when `onRetry` is given). Default `Retry`. */
  retry: string;
  /** Button of the "no results" state (when `onClearFilters` is given). Default `Clear filters`. */
  clearFilters: string;
  /**
   * Announced when the data is back: the number of results. Default: "1 result", "10,000 results", the number
   * formatted in the `locale` of `useListReport` (`Intl.NumberFormat`; with SSR pass `locale`). A custom function
   * receives the raw number and formats it itself.
   */
  resultCount: (count: number) => string;
  /**
   * Announced when the rows of another page arrive (with `paginated` or `manualPagination`), instead of the number
   * of results: the page and, when the total is known, the number of pages. Default: "Page 3 of 40", or "Page 3" with
   * an unknown total (`pageCount` `null`), the numbers formatted in the `locale` of `useListReport`. A custom function
   * receives the raw numbers and formats them itself. Optional, as it has a default.
   */
  pageAnnouncement?: (page: number, pageCount: number | null) => string;
  /** Name of the "select all results" checkbox in the header (with `selectable`). Default `Select all results`. */
  selectAllResults: string;
  /**
   * Name of the header checkbox with pagination (`paginated` or `manualPagination`, with `selectable`), where it selects
   * or clears only the rows of the current page (`selection.toggleAllPageRows`). Default `Select all rows on this page`.
   * Optional, as it has a default.
   */
  selectAllOnPage?: string;
  /** Name of the checkbox of a row, from `selection.getRowLabel(row)` (with `selectable`). Keep it distinct per row. Default `Select <row label>`. */
  selectRow: (label: string) => string;
  /**
   * Name of the trigger of a row's actions menu, from `selection.getRowLabel(row)` (with `rowActions`).
   * Keep it distinct per row. Default `Actions for <row label>`.
   */
  rowActions: (label: string) => string;
  /**
   * Name of an inline action button (with `rowActionsInline`), from the action's `label` and
   * `selection.getRowLabel(row)`: "Delete REC-00001". Keep it distinct per row (200 buttons all
   * named "Delete" cannot be told apart). Default `<action label> <row label>`.
   */
  rowAction: (actionLabel: string, rowLabel: string) => string;
  /** Name of the header of the row actions column (visually hidden; with `rowActions`). Default `Actions`. */
  rowActionsColumn: string;
}

/** The default announcement of the number of results, with the number formatted by `fmt`. */
export const defaultResultCount =
  (fmt: (n: number) => string) =>
  (count: number): string =>
    count === 1 ? '1 result' : `${fmt(count)} results`;

/** The default announcement of a page, with the numbers formatted by `fmt`. */
export const defaultPageAnnouncement =
  (fmt: (n: number) => string) =>
  (page: number, pageCount: number | null): string =>
    pageCount === null ? `Page ${fmt(page)}` : `Page ${fmt(page)} of ${fmt(pageCount)}`;

export const DEFAULT_LABELS: ListReportTableLabels = {
  loading: 'Loading…',
  empty: 'No data',
  noResults: 'No results for the current filters',
  error: 'Unable to load data',
  errorTone: 'Error',
  retry: 'Retry',
  clearFilters: 'Clear filters',
  resultCount: (count) => defaultResultCount(String)(count),
  pageAnnouncement: (page, pageCount) => defaultPageAnnouncement(String)(page, pageCount),
  selectAllResults: 'Select all results',
  selectAllOnPage: 'Select all rows on this page',
  selectRow: (label) => `Select ${label}`,
  rowActions: (label) => `Actions for ${label}`,
  rowAction: (actionLabel, rowLabel) => `${actionLabel} ${rowLabel}`,
  rowActionsColumn: 'Actions',
};

export const DEFAULT_LOADING_ROW_COUNT = 5;

/** A non-negative whole number of rows (anything else counts as 0). */
export const wholeRows = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

// `height` (content box) of a single cell whose whole box, together with its own padding (2px) and
// `trailing` px of border, is as tall as n data rows (each `height + 2px + 1px`).
const rowsHeight = (n: number, trailing: number): string =>
  `calc((var(--rop-list-report-row-height) + ${ROW_PITCH_EXTRA_PX}px) * ${n} - ${2 + trailing}px)`;

export function SkeletonRows<Row>({
  columns,
  count,
  selectable = false,
  rowActions = false,
}: {
  columns: readonly ListReportColumn<Row>[];
  count: number;
  /** A leading empty cell for the selection column (no fake, focusable checkbox). */
  selectable?: boolean;
  /** A trailing empty cell for the row actions column (no fake trigger). */
  rowActions?: boolean;
}) {
  return Array.from({ length: count }, (_, index) => (
    <tr key={index} aria-hidden="true" data-rop-skeleton="">
      {selectable ? <td className={selectBodyCellClass} /> : null}
      {columns.map((column) => (
        <td key={column.id} className={bodyCellAlignClass(column.align)}>
          <span className={skeletonBarClass} />
        </td>
      ))}
      {rowActions ? <td className={rowActionsSkeletonCellClass} /> : null}
    </tr>
  ));
}

/** Blank space under fewer data rows than the minimum, so that the body never shrinks below it. */
export function Filler({ columnCount, rows }: { columnCount: number; rows: number }) {
  if (rows <= 0) return null;
  return (
    <tr aria-hidden="true" data-rop-filler="">
      <td colSpan={Math.max(1, columnCount)} className={fillerCellClass} style={{ height: rowsHeight(rows, 0) }} />
    </tr>
  );
}

/**
 * One row with one cell across all the columns, at least `rows` tall, holding the state content: in the middle of the
 * first `messageRows` rows. One cell also when the message takes a part of it: no line in the empty space, no other row.
 */
export function StateRow({
  columnCount,
  rows,
  messageRows = rows,
  children,
}: {
  columnCount: number;
  rows: number;
  messageRows?: number;
  children: ReactNode;
}) {
  const atTop = messageRows < rows;
  return (
    <tr data-rop-state="">
      <td colSpan={Math.max(1, columnCount)} className={atTop ? stateCellTopClass : stateCellClass} style={{ height: rowsHeight(rows, 1) }}>
        <div
          className={stateBoxClass}
          // Both without the 2rem of its own padding.
          style={{
            width: 'calc(var(--rop-list-report-view-width, 100%) - 2rem)',
            minHeight: atTop ? `calc(${rowsHeight(messageRows, 1)} - 2rem)` : undefined,
          }}
        >
          {children}
        </div>
      </td>
    </tr>
  );
}

export function ErrorContent({
  message,
  toneLabel,
  retryLabel,
  onRetry,
}: {
  message: ReactNode;
  toneLabel: string | undefined;
  retryLabel: string;
  onRetry: (() => void) | undefined;
}) {
  // `live={false}`: the announcement is the job of the always-mounted region of the table (a strip
  // mounted already filled is not reliably read).
  return (
    <MessageStrip tone="error" toneLabel={toneLabel} live={false} className={stateStripClass}>
      {message}
      {onRetry ? (
        <div className="mt-2">
          <Button size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
      ) : null}
    </MessageStrip>
  );
}

export function NoResultsContent({
  message,
  clearLabel,
  onClearFilters,
}: {
  message: ReactNode;
  clearLabel: string;
  onClearFilters: (() => void) | undefined;
}) {
  return (
    <>
      <p className="m-0">{message}</p>
      {onClearFilters ? (
        <Button size="sm" onClick={onClearFilters}>
          {clearLabel}
        </Button>
      ) : null}
    </>
  );
}
