import type { HTMLAttributes } from 'react';
import { Checkbox } from '../checkbox/Checkbox';
import { Icon } from '../icon/Icon';
import { CapIconSlot } from '../internal/CapIconSlot';
import { internalIcons } from '../internal/icons';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { cn } from '../utils/cn';
import { DEFAULT_LABELS, type ListReportTableLabels } from './ListReportTableStates';
import { toCss } from './list-report-table-layout';
import {
  ALIGN_JUSTIFY,
  ALIGN_TEXT,
  headerCellClass,
  ROW_ACTIONS_COLUMN_WIDTH,
  rowActionsHeaderCellClass,
  SELECT_COLUMN_WIDTH,
  selectBoxClass,
  selectHeaderCellClass,
  sortButtonClass,
  sortIconAscendingClass,
  sortIconClass,
  sortIconIdleClass,
} from './list-report-table-styles';
import type { UseListReportReturn } from './types';

/** @internal Props of {@link ListReportTableHead}. */
export interface ListReportTableHeadProps<Row> {
  table: UseListReportReturn<Row>;
  /** Whether to render the leading selection column (header checkbox + its `<col>`). */
  selectable: boolean;
  labels: ListReportTableLabels;
  /** Extra attributes merged onto the header `<tr>` (e.g. `aria-rowindex={1}` in a virtualized table). Without it the `<tr>` has none. */
  rowProps?: HTMLAttributes<HTMLTableRowElement>;
  /** Whether to render the trailing row actions column (its header + its `<col>`). Default `false`. */
  rowActions?: boolean;
  /** Width of the row actions `<col>` (a CSS length). Default: one row height (the "…" trigger alone). */
  rowActionsWidth?: string;
  /**
   * Extra attributes of the header "select all results" checkbox (e.g. `aria-describedby` with the id of a node
   * the caller renders, in `VirtualListReport`). Its name stays `labels.selectAllResults` (`labels.selectAllOnPage` with
   * pagination). Without it the checkbox has none.
   */
  selectAllProps?: { 'aria-describedby'?: string };
}

/**
 * @internal `<colgroup>` + `<thead>` of the List Report table (`ListReportTableShell`'s head): column
 * widths, the optional leading selection column (tri-state "select all results" checkbox; "select all rows on this
 * page" with pagination), the
 * sortable column headers and the optional trailing row actions column (a visually hidden name). Exported from `@formrail/core/internal` for
 * `@formrail/pro`; not public API, no semver guarantee, not meant to be used standalone.
 */
export function ListReportTableHead<Row>({
  table,
  selectable,
  labels,
  rowProps,
  rowActions = false,
  rowActionsWidth = ROW_ACTIONS_COLUMN_WIDTH,
  selectAllProps,
}: ListReportTableHeadProps<Row>) {
  const { columns, selection } = table;
  // Paginated, the header checkbox is the page's: the other pages keep their selection.
  const paged = table.pagination != null;
  return (
    <>
      <colgroup>
        {selectable ? <col style={{ width: SELECT_COLUMN_WIDTH }} /> : null}
        {columns.map((column) => (
          <col key={column.id} style={column.width !== undefined ? { width: toCss(column.width) } : undefined} />
        ))}
        {rowActions ? <col style={{ width: rowActionsWidth }} /> : null}
      </colgroup>
      <thead>
        <tr {...rowProps}>
          {selectable ? (
            <th scope="col" data-rop-select="" className={selectHeaderCellClass}>
              <div className={selectBoxClass}>
                <Checkbox
                  checked={paged ? selection.allPageRowsState : selection.allResultsState}
                  disabled={paged ? table.rows.length === 0 : table.resultCount === 0}
                  aria-label={paged ? (labels.selectAllOnPage ?? DEFAULT_LABELS.selectAllOnPage) : labels.selectAllResults}
                  aria-describedby={selectAllProps?.['aria-describedby']}
                  onCheckedChange={paged ? selection.toggleAllPageRows : selection.toggleAllResults}
                />
              </div>
            </th>
          ) : null}
          {columns.map((column) => {
            const align = column.align ?? 'start';
            const sortable = table.getSortButtonProps(column.id).onClick !== undefined;
            const sorted = table.sort?.columnId === column.id ? table.sort.direction : null;
            return (
              <th
                key={column.id}
                scope="col"
                {...table.getHeaderProps(column.id)}
                className={cn(headerCellClass, ALIGN_TEXT[align])}
              >
                {sortable ? (
                  <button {...table.getSortButtonProps(column.id)} className={cn(sortButtonClass, ALIGN_JUSTIFY[align])}>
                    <TruncatedText>{column.header}</TruncatedText>
                    <CapIconSlot>
                      <Icon size="xs" className={cn(sortIconClass, sorted === null && sortIconIdleClass, sorted === 'asc' && sortIconAscendingClass)}>
                        {internalIcons['chevron-down']}
                      </Icon>
                    </CapIconSlot>
                  </button>
                ) : (
                  <TruncatedText>{column.header}</TruncatedText>
                )}
              </th>
            );
          })}
          {rowActions ? (
            <th scope="col" className={rowActionsHeaderCellClass}>
              <span className="sr-only">{labels.rowActionsColumn}</span>
            </th>
          ) : null}
        </tr>
      </thead>
    </>
  );
}
