import { useState } from 'react';
import type { ListReportQuery, UseListReportReturn } from './types';

// The live region of a paginated table (`paginated` / `manualPagination`): one announcement for each arrival of
// data, never one at the gesture (a load that lasts is said by `ListReportTableLive`). Without pagination the table
// keeps its own rule (a change of state, or of the number of results).

/** What the body shows, as the live region names it. */
export type AnnouncedKind = 'loading' | 'error' | 'empty' | 'noResults' | 'data';

/** The state of the table the live region compares with the one it last announced. */
export interface PagedSnapshot {
  kind: AnnouncedKind;
  /** The rows on screen (`table.rows`). */
  rows: readonly unknown[];
  /** The query of the data last announced (a loading or error state keeps the previous one). */
  query: ListReportQuery;
  /** The page of the data last announced (same rule as `query`). */
  page: number;
  /**
   * While an error is on screen, the query it was noted for (`query` keeps the one of the data before it, for the
   * text of the data after it); `null` otherwise. A render of the same error is not news, a new gesture is.
   */
  failedQuery: ListReportQuery | null;
  /** `table.resultCount`. */
  count: number;
  /** `manualPagination`: the data arrives after the gesture, as a new `rows`. */
  server: boolean;
}

/**
 * Whether `next` is something to announce after `prev`. A change of state always is. Server-side, new data is a new
 * `rows` (a request that came back), also with the same rows count; an empty `rows` built again for the same query
 * (`data?.rows ?? []` on every render) is not. Client-side the data follows the gesture at once: a new query (page,
 * sort, pill, search) or a new number of results.
 */
export function arrived(prev: PagedSnapshot, next: PagedSnapshot): boolean {
  if (next.kind !== prev.kind) return true;
  // The query the state on screen was noted for: in an error, the failed one, not the one of the data before it.
  const query = prev.failedQuery ?? prev.query;
  // With no rows (no results, empty, an error) a new empty array is news only for a new query.
  if (next.server) return next.rows !== prev.rows && (next.kind === 'data' || next.query !== query);
  return next.query !== query || next.count !== prev.count;
}

/** The query minus the page: what a sort, pill or search gesture changes. */
const sameNarrowing = (a: ListReportQuery, b: ListReportQuery): boolean =>
  a.searchQuery === b.searchQuery &&
  a.filter === b.filter &&
  a.pageSize === b.pageSize &&
  a.sort?.columnId === b.sort?.columnId &&
  a.sort?.direction === b.sort?.direction;

/** The texts of an announcement, each computed only when it is the one said. */
export interface PagedTexts {
  error: () => string;
  empty: () => string;
  noResults: () => string;
  /** The number of results (`null` while the total is unknown). */
  count: () => string | null;
  /** "Page 3 of 40". */
  page: () => string;
}

/**
 * What to say for `next`: the text of its state; for data, the page when only the page changed, else the number of
 * results (the page again when that number is unknown).
 */
export function announcementText(prev: PagedSnapshot, next: PagedSnapshot, texts: PagedTexts): string {
  if (next.kind === 'loading') return '';
  if (next.kind !== 'data') return texts[next.kind]();
  if (sameNarrowing(prev.query, next.query) && next.page !== prev.page) return texts.page();
  return texts.count() ?? texts.page();
}

/**
 * The text of the live region of a paginated table, derived while rendering (no effect, nothing at mount), or `null`
 * without pagination. A load adds nothing here (`ListReportTableLive` says one that lasts): the arrival of its data
 * will. The same text twice in a row (two searches with no result) differs by a trailing no-break space, so the
 * region changes and is read again.
 */
export function usePagedAnnouncement<Row>(table: UseListReportReturn<Row>, kind: AnnouncedKind, texts: PagedTexts): string | null {
  const paging = table.pagination;
  const next: PagedSnapshot = {
    kind,
    rows: table.rows,
    query: table.query,
    page: paging?.page ?? 1,
    count: table.resultCount,
    server: table.manualPagination === true,
    failedQuery: null,
  };
  const [last, setLast] = useState(() => ({ ...next, text: '', said: '' }));
  if (paging === null) {
    // Pagination may be turned on later: the state is noted and the old text dropped, or it would be said again then.
    if (last.kind !== kind || last.text !== '') setLast({ ...last, kind, text: '', said: '' });
    return null;
  }
  if (kind === 'loading') {
    // Nothing said; noted, so that whatever the request brings back (the same error, the same empty result) is news.
    if (last.kind !== 'loading') setLast({ ...last, kind });
  } else if (arrived(last, next)) {
    const data = kind !== 'error';
    const said = announcementText(last, next, texts);
    const text = said === last.said && last.text === said ? `${said}\u00a0` : said;
    setLast({
      ...next,
      query: data ? next.query : last.query,
      page: data ? next.page : last.page,
      failedQuery: data ? null : next.query,
      text,
      said,
    });
  }
  return last.text;
}
