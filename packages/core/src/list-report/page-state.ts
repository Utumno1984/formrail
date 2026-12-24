// Pure helpers of the page state of `useListReport` (`paginated` / `manualPagination`).

/** Rows per page when `pageSize` is not given (or is not a whole number of at least 1). */
export const DEFAULT_PAGE_SIZE = 25;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A 1-based page: fractions are floored; below 1, `NaN`, `Infinity` or not a number is page 1. */
export function toPage(value: unknown): number {
  return isNumber(value) ? Math.max(1, Math.floor(value)) : 1;
}

/** Rows per page: a whole number of at least 1 (fractions floored), else `null` (not valid). */
export function toPageSize(value: unknown): number | null {
  return isNumber(value) && value >= 1 ? Math.floor(value) : null;
}

/** A known row count: a whole number of at least 0 (anything else counts as no rows); `null` = unknown. */
export function toRowCount(value: number | null): number | null {
  if (value === null) return null;
  return isNumber(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Pages of a known count, at least 1 (no rows is one empty page); `null` while the total is unknown. */
export function pageCountOf(rowCount: number | null, pageSize: number): number | null {
  return rowCount === null ? null : Math.max(1, Math.ceil(rowCount / pageSize));
}

/** 1-based numbers of the first and last of `length` rows shown on `page`; both `0` with none. */
export function pageRange(page: number, pageSize: number, length: number): { firstRow: number; lastRow: number } {
  if (length <= 0) return { firstRow: 0, lastRow: 0 };
  const firstRow = (page - 1) * pageSize + 1;
  return { firstRow, lastRow: firstRow + length - 1 };
}
