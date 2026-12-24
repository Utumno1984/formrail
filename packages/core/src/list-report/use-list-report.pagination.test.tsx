import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ListReport } from './ListReport';
import type { ListReportTableStatus } from './ListReportTable';
import type { ListReportColumn, ListReportFilter, ListReportQuery, ListReportSort, UseListReportOptions, UseListReportReturn } from './types';
import { useListReport } from './use-list-report';

interface Invoice {
  id: string;
  amount: number;
  open: boolean;
  customer: string;
}

// Seven rows in no order of amount; "open" is not the first rows of the input, so a stage applied to one
// page instead of every row gives other rows.
const ROWS: readonly Invoice[] = [
  { id: 'a', amount: 70, open: false, customer: 'Rossi' },
  { id: 'b', amount: 10, open: true, customer: 'Bianchi' },
  { id: 'c', amount: 60, open: false, customer: 'Verdi' },
  { id: 'd', amount: 20, open: true, customer: 'Neri' },
  { id: 'e', amount: 50, open: true, customer: 'Rossi' },
  { id: 'f', amount: 30, open: false, customer: 'Gallo' },
  { id: 'g', amount: 40, open: true, customer: 'Rossi' },
];

const COLUMNS: ListReportColumn<Invoice>[] = [
  { id: 'customer', header: 'Customer', accessor: (r) => r.customer },
  { id: 'amount', header: 'Amount', accessor: (r) => r.amount },
];

const FILTERS: ListReportFilter<Invoice>[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open', predicate: (r) => r.open },
];

const getRowId = (r: Invoice) => r.id;
const ids = (rows: readonly Invoice[]) => rows.map((r) => r.id);
const makeRows = (n: number, from = 1): Invoice[] =>
  Array.from({ length: n }, (_, i) => ({ id: `r${from + i}`, amount: from + i, open: true, customer: `C${from + i}` }));

type Options = Partial<UseListReportOptions<Invoice>>;
const setup = (initial: Options = {}) =>
  renderHook((options: Options) => useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: FILTERS, ...options }), {
    initialProps: initial,
  });

/** The hook, recording every committed `query` that differs from the previous one. */
const setupRecording = (initial: Options = {}) => {
  const queries: ListReportQuery[] = [];
  const hook = renderHook(
    (options: Options) => {
      const table = useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: FILTERS, ...options });
      useEffect(() => {
        if (queries.at(-1) !== table.query) queries.push(table.query);
      });
      return table;
    },
    { initialProps: initial },
  );
  return { ...hook, queries };
};

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  warn.mockRestore();
});
const warnings = (text: string) => warn.mock.calls.filter(([message]) => String(message).includes(text));

describe('pagination implies manual stages', () => {
  it('no stage runs on the page: rows stay as received under a filter, a search and a sort', () => {
    const { result } = setup({ manualPagination: true, pageSize: 10, defaultFilter: 'open', defaultSearchQuery: 'rossi', defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(result.current.rows).toBe(ROWS);
    expect(result.current.filter).toBe('open');
    expect(result.current.searchQuery).toBe('rossi');
    expect(result.current.sort).toEqual({ columnId: 'amount', direction: 'asc' });
    expect(result.current.query).toMatchObject({ filter: 'open', searchQuery: 'rossi', sort: { columnId: 'amount', direction: 'asc' } });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(['manualFiltering', 'manualSearch', 'manualSorting'] as const)('an explicit `%s: false` is ignored with one warning', (stage) => {
    const { result, rerender } = setup({
      manualPagination: true, pageSize: 10, [stage]: false,
      defaultFilter: 'open', defaultSearchQuery: 'rossi', defaultSort: { columnId: 'amount', direction: 'asc' },
    });
    expect(result.current.rows).toBe(ROWS);
    rerender({ manualPagination: true, pageSize: 10, [stage]: false, rows: [...ROWS] });
    expect(warnings(`\`${stage}: false\` is ignored`)).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('an explicit `true` warns nothing', () => {
    setup({ manualPagination: true, pageSize: 10, manualFiltering: true, manualSearch: true, manualSorting: true });
    expect(warn).not.toHaveBeenCalled();
  });

  it('the internal fields follow the implied stages', () => {
    const { result } = setup({ manualPagination: true, pageSize: 10, manualFiltering: false, manualSearch: false });
    expect(result.current.manualFiltering).toBe(true);
    expect(result.current.manualNarrowing).toBe(true);
  });
});

describe('client pagination', () => {
  it('filters, searches and sorts every row, then shows one page', () => {
    const { result } = setup({ paginated: true, pageSize: 2, defaultFilter: 'open', defaultSort: { columnId: 'amount', direction: 'asc' } });
    // Open rows by amount: b 10, d 20, g 40, e 50.
    expect(ids(result.current.rows)).toEqual(['b', 'd']);
    expect(result.current.resultCount).toBe(4);
    expect(result.current.totalCount).toBe(7);
    expect(result.current.pagination).toMatchObject({ page: 1, pageSize: 2, pageCount: 2, rowCount: 4, hasNextPage: true, hasPreviousPage: false, firstRow: 1, lastRow: 2 });
    act(() => result.current.pagination!.setPage(2));
    expect(ids(result.current.rows)).toEqual(['g', 'e']);
    expect(result.current.pagination).toMatchObject({ page: 2, hasNextPage: false, hasPreviousPage: true, firstRow: 3, lastRow: 4 });
    expect(result.current.query).toMatchObject({ page: 2, pageSize: 2, offset: 2 });
  });

  it('sorts every row before slicing', () => {
    const { result } = setup({ paginated: true, pageSize: 3, defaultSort: { columnId: 'amount', direction: 'desc' } });
    expect(ids(result.current.rows)).toEqual(['a', 'c', 'e']);
  });

  it('filters every row before slicing', () => {
    const { result } = setup({ paginated: true, pageSize: 3, defaultFilter: 'open' });
    expect(ids(result.current.rows)).toEqual(['b', 'd', 'e']);
    expect(result.current.pagination!.rowCount).toBe(4);
  });

  it('searches every row before slicing', () => {
    const { result } = setup({ paginated: true, pageSize: 2, defaultSearchQuery: 'rossi' });
    expect(ids(result.current.rows)).toEqual(['a', 'e']);
    act(() => result.current.pagination!.setPage(2));
    expect(ids(result.current.rows)).toEqual(['g']);
    expect(result.current.pagination).toMatchObject({ rowCount: 3, pageCount: 2, firstRow: 3, lastRow: 3 });
  });

  it('`rowCount` and `hasNextPage` are ignored with one warning', () => {
    const { result, rerender } = setup({ paginated: true, pageSize: 3, rowCount: 1000, hasNextPage: true });
    expect(result.current.pagination).toMatchObject({ rowCount: 7, pageCount: 3, hasNextPage: true });
    act(() => result.current.pagination!.setPage(3));
    expect(result.current.pagination!.hasNextPage).toBe(false);
    rerender({ paginated: true, pageSize: 3, rowCount: 1000, hasNextPage: true, rows: [...ROWS] });
    expect(warnings('ignored with client-side pagination')).toHaveLength(1);
  });

  it.each([{ rowCount: 5 }, { rowCount: null }, { hasNextPage: false }])('warns for %o alone', (extra) => {
    setup({ paginated: true, pageSize: 3, ...extra });
    expect(warnings('ignored with client-side pagination')).toHaveLength(1);
  });

  it('warns nothing without them, and passing every row is expected', () => {
    setup({ paginated: true, pageSize: 3 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('a gesture goes back to page 1, an outside change of the results does not report it', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ paginated: true, pageSize: 2, defaultPage: 3, onPageChange });
    expect(ids(result.current.rows)).toEqual(['e', 'f']);
    act(() => result.current.toggleSort('amount'));
    expect(result.current.pagination!.page).toBe(1);
    expect(ids(result.current.rows)).toEqual(['b', 'd']);
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    act(() => result.current.pagination!.setPage(4));
    // Fewer results (the parent drops rows): an uncontrolled page beyond the last becomes the last, silently.
    onPageChange.mockClear();
    rerender({ paginated: true, pageSize: 2, onPageChange, rows: ROWS.slice(0, 3) });
    expect(result.current.pagination).toMatchObject({ page: 2, pageCount: 2 });
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('the selection still counts every result (the client has them all)', () => {
    const { result } = setup({ paginated: true, pageSize: 2, selectable: true });
    act(() => result.current.selection.toggleAllResults());
    expect(result.current.selection.selectedResultCount).toBe(7);
  });
});

describe('page options need pagination', () => {
  it.each<[string, Options]>([
    ['page', { page: 2 }],
    ['defaultPage', { defaultPage: 2 }],
    ['onPageChange', { onPageChange: () => {} }],
    ['pageSize', { pageSize: 10 }],
    ['rowCount', { rowCount: 5 }],
    ['rowCount null', { rowCount: null }],
    ['hasNextPage', { hasNextPage: true }],
  ])('%s is ignored with one warning', (_, extra) => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...extra, defaultPage: undefined, onPageChange: extra.onPageChange ? onPageChange : undefined, ...('defaultPage' in extra ? { defaultPage: 2 } : {}) });
    expect(result.current.pagination).toBeNull();
    expect(result.current.rows).toBe(ROWS);
    expect(result.current.query).toMatchObject({ page: 1, pageSize: null, offset: 0 });
    act(() => result.current.toggleSort('amount'));
    act(() => result.current.setFilter('open'));
    rerender({ ...extra, rows: [...ROWS] });
    expect(onPageChange).not.toHaveBeenCalled();
    expect(warnings('ignored without `paginated` or `manualPagination`')).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('without them nothing warns and nothing is paged', () => {
    const { result } = setup();
    expect(result.current.pagination).toBeNull();
    expect(result.current.query).toEqual({ page: 1, pageSize: null, offset: 0, sort: null, filter: 'all', searchQuery: '' });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('whole dataset passed', () => {
  it('more rows than `pageSize` server-side logs one warning', () => {
    const { rerender } = setup({ manualPagination: true, pageSize: 3, rowCount: 7 });
    rerender({ manualPagination: true, pageSize: 3, rowCount: 7, rows: [...ROWS] });
    expect(warnings('pass one page of the result')).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('exactly `pageSize` rows is one page', () => {
    setup({ manualPagination: true, pageSize: 7, rowCount: 7 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('the previous, larger page still shown after a smaller `pageSize` is not the whole dataset', () => {
    const { rerender } = setup({ manualPagination: true, pageSize: 7, rowCount: 20 });
    rerender({ manualPagination: true, pageSize: 3, rowCount: 20 });
    expect(warn).not.toHaveBeenCalled();
    rerender({ manualPagination: true, pageSize: 3, rowCount: 20, rows: ROWS.slice(0, 3) });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('page controlled and uncontrolled', () => {
  it('uncontrolled: setPage moves the page and reports it once', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, onPageChange });
    act(() => result.current.pagination!.setPage(3));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(3);
    expect(result.current.pagination!.page).toBe(3);
    expect(result.current.query).toMatchObject({ page: 3, pageSize: 2, offset: 4 });
  });

  it('setPage on the current page does nothing', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, defaultPage: 2, onPageChange });
    const query = result.current.query;
    act(() => result.current.pagination!.setPage(2));
    expect(onPageChange).not.toHaveBeenCalled();
    expect(result.current.query).toBe(query);
  });

  it('setPage keeps to the pages that exist', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, defaultPage: 2, onPageChange });
    act(() => result.current.pagination!.setPage(99));
    expect(onPageChange).toHaveBeenLastCalledWith(4);
    act(() => result.current.pagination!.setPage(0));
    expect(onPageChange).toHaveBeenLastCalledWith(1);
    act(() => result.current.pagination!.setPage(2.7));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
    expect(onPageChange).toHaveBeenCalledTimes(3);
  });

  it('with an unknown total, setPage goes where it is asked', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: null, onPageChange });
    act(() => result.current.pagination!.setPage(40));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(40);
  });

  it('controlled: setPage only reports, the page follows the prop', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, page: 1, onPageChange });
    act(() => result.current.pagination!.setPage(3));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(3);
    expect(result.current.pagination!.page).toBe(1);
    rerender({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, page: 3, onPageChange });
    expect(result.current.pagination!.page).toBe(3);
    expect(result.current.query.page).toBe(3);
  });

  it('controlled: a page that is not a whole number of at least 1 reads as page 1, or floored', () => {
    const { result, rerender } = setup({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7, page: 0 });
    expect(result.current.pagination!.page).toBe(1);
    rerender({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7, page: 2.5 });
    expect(result.current.pagination!.page).toBe(2);
  });

  it('a `defaultPage` that is not valid starts on page 1', () => {
    const { result } = setup({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7, defaultPage: Number.NaN });
    expect(result.current.pagination!.page).toBe(1);
  });

  it('setPage is a stable function', () => {
    const { result, rerender } = setup({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7 });
    const setPage = result.current.pagination!.setPage;
    rerender({ manualPagination: true, pageSize: 2, rows: [], rowCount: 9, onPageChange: () => {} });
    act(() => result.current.pagination!.setPage(2));
    expect(result.current.pagination!.setPage).toBe(setPage);
  });

  it('the pagination object keeps its identity while nothing in it changes', () => {
    const { result, rerender } = setup({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7 });
    const pagination = result.current.pagination;
    rerender({ manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7 });
    expect(result.current.pagination).toBe(pagination);
  });
});

describe('no echo', () => {
  it('a `page` changed from outside calls nothing', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7, page: 1, onPageChange });
    rerender({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7, page: 4, onPageChange });
    expect(result.current.pagination!.page).toBe(4);
    rerender({ manualPagination: true, pageSize: 2, rows: [], rowCount: 7, page: 2, onPageChange });
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('a page the hook moves on its own (shorter count, new page size) calls nothing', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ manualPagination: true, pageSize: 2, rows: [], rowCount: 9, defaultPage: 5, onPageChange });
    rerender({ manualPagination: true, pageSize: 2, rows: [], rowCount: 5, onPageChange });
    expect(result.current.pagination!.page).toBe(3);
    rerender({ manualPagination: true, pageSize: 1, rows: [], rowCount: 5, onPageChange });
    expect(result.current.pagination!.page).toBe(1);
    expect(onPageChange).not.toHaveBeenCalled();
  });
});

/** A parent that controls the sort, the filter, the search and the page, and applies what the hook reports. */
function ControlledHarness({ initialPage, record, onReady, searchCommitDelay }: {
  initialPage: number;
  record: (query: ListReportQuery) => void;
  onReady: (table: UseListReportReturn<Invoice>, calls: string[]) => void;
  searchCommitDelay?: number | null;
}) {
  const [sort, setSort] = useState<ListReportSort>(null);
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(initialPage);
  const [calls] = useState<string[]>([]);
  const table = useListReport<Invoice>({
    rows: ROWS.slice(0, 2), columns: COLUMNS, getRowId, filters: FILTERS, manualPagination: true, pageSize: 2, rowCount: 7,
    sort, filter, searchQuery, page, searchCommitDelay,
    onSortChange: (next) => { calls.push('sort'); setSort(next); },
    onFilterChange: (next) => { calls.push('filter'); setFilter(next); },
    onSearchQueryChange: (next) => { calls.push('search'); setSearchQuery(next); },
    onPageChange: (next) => { calls.push(`page:${next}`); setPage(next); },
  });
  useEffect(() => record(table.query));
  onReady(table, calls);
  return null;
}

const renderControlled = (initialPage: number, searchCommitDelay?: number | null) => {
  const queries: ListReportQuery[] = [];
  let table!: UseListReportReturn<Invoice>;
  let calls!: string[];
  render(
    <ControlledHarness
      initialPage={initialPage}
      searchCommitDelay={searchCommitDelay}
      record={(query) => { if (queries.at(-1) !== query) queries.push(query); }}
      onReady={(t, c) => { table = t; calls = c; }}
    />,
  );
  return { queries, get table() { return table; }, get calls() { return calls; } };
};

describe('gesture resets to page 1', () => {
  const PAGE_3: Options = { manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, defaultPage: 3 };

  it('a sort gesture on page 3: page 1, both callbacks, one new query', () => {
    const onPageChange = vi.fn();
    const onSortChange = vi.fn();
    const { result, queries } = setupRecording({ ...PAGE_3, onPageChange, onSortChange });
    expect(queries).toHaveLength(1);
    act(() => result.current.toggleSort('amount'));
    expect(onSortChange).toHaveBeenCalledExactlyOnceWith({ columnId: 'amount', direction: 'asc' });
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    expect(queries).toHaveLength(2);
    expect(queries[1]).toMatchObject({ page: 1, offset: 0, sort: { columnId: 'amount', direction: 'asc' } });
  });

  it('a filter gesture on page 3', () => {
    const onPageChange = vi.fn();
    const { result, queries } = setupRecording({ ...PAGE_3, onPageChange });
    act(() => result.current.setFilter('open'));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    expect(queries).toHaveLength(2);
    expect(queries[1]).toMatchObject({ page: 1, filter: 'open' });
  });

  it('a search committed with Enter on page 3', () => {
    const onPageChange = vi.fn();
    const { result, queries } = setupRecording({ ...PAGE_3, onPageChange });
    act(() => result.current.setSearchDraft('rossi'));
    act(() => result.current.commitSearch());
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    expect(queries).toHaveLength(2);
    expect(queries[1]).toMatchObject({ page: 1, searchQuery: 'rossi' });
  });

  it('the delayed commit of the search on page 3', () => {
    vi.useFakeTimers();
    const onPageChange = vi.fn();
    const { result, queries } = setupRecording({ ...PAGE_3, onPageChange });
    act(() => result.current.setSearchDraft('rossi'));
    expect(onPageChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    expect(queries).toHaveLength(2);
    expect(queries[1]).toMatchObject({ page: 1, searchQuery: 'rossi' });
  });

  it('clearFilters on page 3 changes the filter and the search and reports page 1 once', () => {
    const onPageChange = vi.fn();
    const { result, queries } = setupRecording({ ...PAGE_3, defaultFilter: 'all', onPageChange });
    act(() => result.current.setFilter('open'));
    act(() => result.current.pagination!.setPage(3));
    act(() => result.current.setSearchDraft('rossi'));
    act(() => result.current.commitSearch());
    act(() => result.current.pagination!.setPage(3));
    onPageChange.mockClear();
    const before = queries.length;
    act(() => result.current.clearFilters());
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    expect(queries).toHaveLength(before + 1);
    expect(queries.at(-1)).toMatchObject({ page: 1, filter: 'all', searchQuery: '' });
  });

  it('on page 1 a gesture reports no page', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...PAGE_3, defaultPage: 1, onPageChange });
    act(() => result.current.toggleSort('amount'));
    act(() => result.current.setFilter('open'));
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('controlled: the parent applies both values and renders once with one new query', () => {
    const harness = renderControlled(3);
    expect(harness.queries).toHaveLength(1);
    act(() => harness.table.toggleSort('amount'));
    expect(harness.calls).toEqual(['sort', 'page:1']);
    expect(harness.queries).toHaveLength(2);
    expect(harness.queries[1]).toMatchObject({ page: 1, sort: { columnId: 'amount', direction: 'asc' } });
  });

  it('controlled: clearFilters reports page 1 once', () => {
    const harness = renderControlled(1);
    act(() => harness.table.setFilter('open'));
    act(() => harness.table.setSearchDraft('rossi'));
    act(() => harness.table.commitSearch());
    act(() => harness.table.pagination!.setPage(3));
    harness.calls.length = 0;
    const before = harness.queries.length;
    act(() => harness.table.clearFilters());
    expect(harness.calls).toEqual(['filter', 'page:1', 'search']);
    expect(harness.queries).toHaveLength(before + 1);
    expect(harness.queries.at(-1)).toMatchObject({ page: 1, filter: 'all', searchQuery: '' });
  });

  it('client-side too', () => {
    const onPageChange = vi.fn();
    const { result, queries } = setupRecording({ paginated: true, pageSize: 2, defaultPage: 3, onPageChange });
    act(() => result.current.setFilter('open'));
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
    expect(queries).toHaveLength(2);
    expect(ids(result.current.rows)).toEqual(['b', 'd']);
  });

  it('a selection gesture keeps the page', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...PAGE_3, selectable: true, onPageChange });
    act(() => result.current.selection.toggle('a'));
    expect(result.current.pagination!.page).toBe(3);
    expect(onPageChange).not.toHaveBeenCalled();
  });
});

describe('outside changes and echoes', () => {
  const BASE: Options = { manualPagination: true, pageSize: 2, rows: ROWS.slice(0, 2), rowCount: 7, defaultPage: 3 };

  it('an outside sort, filter or search keeps the page and reports nothing', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...BASE, sort: null, filter: 'all', searchQuery: '', onPageChange });
    rerender({ ...BASE, sort: { columnId: 'amount', direction: 'desc' }, filter: 'all', searchQuery: '', onPageChange });
    expect(result.current.pagination!.page).toBe(3);
    rerender({ ...BASE, sort: { columnId: 'amount', direction: 'desc' }, filter: 'open', searchQuery: '', onPageChange });
    expect(result.current.pagination!.page).toBe(3);
    rerender({ ...BASE, sort: { columnId: 'amount', direction: 'desc' }, filter: 'open', searchQuery: 'rossi', onPageChange });
    expect(result.current.pagination!.page).toBe(3);
    expect(result.current.query).toMatchObject({ page: 3, filter: 'open', searchQuery: 'rossi' });
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('an outside page drops the pending search commit', () => {
    vi.useFakeTimers();
    const onSearchQueryChange = vi.fn();
    const props: Options = { ...BASE, page: 3, searchQuery: '', onSearchQueryChange };
    const { result, rerender } = setup(props);
    act(() => result.current.setSearchDraft('rossi'));
    rerender({ ...props, page: 4 });
    act(() => vi.advanceTimersByTime(1000));
    expect(onSearchQueryChange).not.toHaveBeenCalled();
    expect(result.current.searchDraft).toBe('rossi');
  });

  it('the same page given again is not an outside change', () => {
    vi.useFakeTimers();
    const onSearchQueryChange = vi.fn();
    const props: Options = { ...BASE, page: 3, searchQuery: '', onSearchQueryChange };
    const { result, rerender } = setup(props);
    act(() => result.current.setSearchDraft('rossi'));
    rerender({ ...props, rows: ROWS.slice(2, 4) });
    act(() => vi.advanceTimersByTime(300));
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('rossi');
  });

  it('the echo of the reported page 1 is not taken for an outside change: the pending search still commits', () => {
    vi.useFakeTimers();
    const harness = renderControlled(3);
    act(() => harness.table.setSearchDraft('rossi'));
    // Before the search commits, a sort gesture reports the sort and page 1; the parent applies both.
    act(() => harness.table.toggleSort('amount'));
    expect(harness.calls).toEqual(['sort', 'page:1']);
    expect(harness.table.pagination!.page).toBe(1);
    act(() => vi.advanceTimersByTime(300));
    expect(harness.calls).toEqual(['sort', 'page:1', 'search']);
    expect(harness.table.query).toMatchObject({ page: 1, searchQuery: 'rossi' });
  });

  it('the echo of a page from setPage is not an outside change either', () => {
    vi.useFakeTimers();
    const harness = renderControlled(1);
    act(() => harness.table.setSearchDraft('rossi'));
    act(() => harness.table.pagination!.setPage(2));
    act(() => vi.advanceTimersByTime(300));
    expect(harness.calls).toEqual(['page:2', 'search', 'page:1']);
  });

  it('switching from uncontrolled to controlled is not an outside change', () => {
    vi.useFakeTimers();
    const onSearchQueryChange = vi.fn();
    const props: Options = { ...BASE, onSearchQueryChange };
    const { result, rerender } = setup(props);
    act(() => result.current.setSearchDraft('rossi'));
    rerender({ ...props, page: 3 });
    act(() => vi.advanceTimersByTime(300));
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('rossi');
  });
});

describe('row count states', () => {
  const SERVER: Options = { manualPagination: true, pageSize: 25, rows: makeRows(25) };

  it('a number at mount: known total', () => {
    const { result } = setup({ ...SERVER, rowCount: 60 });
    expect(result.current.pagination).toMatchObject({ rowCount: 60, pageCount: 3, hasNextPage: true });
  });

  it('`null` at mount: unknown total, `hasNextPage` decides', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: null, hasNextPage: true });
    expect(result.current.pagination).toMatchObject({ rowCount: null, pageCount: null, hasNextPage: true });
    rerender({ ...SERVER, rowCount: null, hasNextPage: false });
    expect(result.current.pagination).toMatchObject({ rowCount: null, pageCount: null, hasNextPage: false });
  });

  it('`undefined` at mount: nothing known, nothing to page to', () => {
    const { result } = setup({ ...SERVER, rows: [] });
    expect(result.current.pagination).toMatchObject({ page: 1, rowCount: null, pageCount: null, hasNextPage: false, hasPreviousPage: false });
  });

  it('`undefined` at mount keeps a starting page', () => {
    const { result } = setup({ ...SERVER, rows: [], defaultPage: 3 });
    expect(result.current.pagination).toMatchObject({ page: 3, hasPreviousPage: true, pageCount: null });
  });

  it('`undefined` after a number keeps the number and never moves the page', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...SERVER, rowCount: 100, defaultPage: 4, onPageChange });
    rerender({ ...SERVER, rowCount: undefined, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 4, rowCount: 100, pageCount: 4, hasNextPage: false, hasPreviousPage: true });
    rerender({ ...SERVER, rows: [], rowCount: undefined, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 4, rowCount: 100, pageCount: 4 });
    expect(result.current.query.page).toBe(4);
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('`undefined` after `null` keeps the unknown total and the last `hasNextPage`', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: null, hasNextPage: true });
    rerender({ ...SERVER, rowCount: undefined, hasNextPage: undefined });
    expect(result.current.pagination).toMatchObject({ rowCount: null, pageCount: null, hasNextPage: true });
  });

  it('`null` after a number: unknown again', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: 60, defaultPage: 3 });
    rerender({ ...SERVER, rowCount: null, hasNextPage: false });
    expect(result.current.pagination).toMatchObject({ page: 3, rowCount: null, pageCount: null, hasNextPage: false });
  });

  it('a number after `null`: known, and `hasNextPage` is ignored', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: null, hasNextPage: false, defaultPage: 2 });
    rerender({ ...SERVER, rowCount: 60, hasNextPage: false });
    expect(result.current.pagination).toMatchObject({ rowCount: 60, pageCount: 3, hasNextPage: true });
    rerender({ ...SERVER, rowCount: 50, hasNextPage: true });
    expect(result.current.pagination).toMatchObject({ pageCount: 2, hasNextPage: false });
  });

  it('`hasNextPage: false` with `null` ends the paging and the total stays unknown on the last page', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: null, hasNextPage: true });
    act(() => result.current.pagination!.setPage(2));
    act(() => result.current.pagination!.setPage(3));
    // The last page arrives: 10 rows, nothing after them.
    rerender({ ...SERVER, rows: makeRows(10, 51), rowCount: null, hasNextPage: false });
    expect(result.current.pagination).toMatchObject({ page: 3, rowCount: null, pageCount: null, hasNextPage: false, hasPreviousPage: true, firstRow: 51, lastRow: 60 });
  });

  it('while a page loads, `hasNextPage` keeps its last value until the answer', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: null, hasNextPage: true });
    act(() => result.current.pagination!.setPage(2));
    // The parent has no answer for page 2 yet: `hasNextPage` unknown.
    rerender({ ...SERVER, rowCount: null, hasNextPage: undefined });
    expect(result.current.pagination).toMatchObject({ page: 2, hasNextPage: true });
    rerender({ ...SERVER, rows: makeRows(25, 26), rowCount: null, hasNextPage: false });
    expect(result.current.pagination).toMatchObject({ page: 2, hasNextPage: false });
  });

  it('a count that is not a whole number counts as one empty page', () => {
    const { result, rerender } = setup({ ...SERVER, rows: [], rowCount: Number.NaN });
    expect(result.current.pagination).toMatchObject({ rowCount: 0, pageCount: 1 });
    rerender({ ...SERVER, rows: [], rowCount: -5 });
    expect(result.current.pagination).toMatchObject({ rowCount: 0, pageCount: 1 });
    rerender({ ...SERVER, rows: makeRows(25), rowCount: 50.5 });
    expect(result.current.pagination).toMatchObject({ rowCount: 50, pageCount: 2 });
  });
});

describe('page out of range', () => {
  const SERVER: Options = { manualPagination: true, pageSize: 25, rows: [] };

  it('uncontrolled: beyond the last page after the count shrinks, the last page, no callback', () => {
    const onPageChange = vi.fn();
    const { result, queries, rerender } = setupRecording({ ...SERVER, rowCount: 100, defaultPage: 4, onPageChange });
    rerender({ ...SERVER, rowCount: 60, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 3, pageCount: 3, hasNextPage: false });
    expect(result.current.query).toMatchObject({ page: 3, offset: 50 });
    // The page moved with the count, in the same render: no request for the page that is gone.
    expect(queries.map((q) => q.page)).toEqual([4, 3]);
    // It stays there when the count grows again.
    rerender({ ...SERVER, rowCount: 100, onPageChange });
    expect(result.current.pagination!.page).toBe(3);
    expect(onPageChange).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('uncontrolled: every row deleted, page 1', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: 100, defaultPage: 4 });
    rerender({ ...SERVER, rowCount: 0 });
    expect(result.current.pagination).toMatchObject({ page: 1, pageCount: 1, rowCount: 0, hasNextPage: false, hasPreviousPage: false, firstRow: 0, lastRow: 0 });
  });

  it('uncontrolled: a starting page beyond a known total is the last page', () => {
    const { result } = setup({ ...SERVER, rowCount: 30, defaultPage: 9 });
    expect(result.current.pagination!.page).toBe(2);
    expect(result.current.query.page).toBe(2);
  });

  it('controlled: kept as it is, one warning', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...SERVER, rowCount: 100, page: 4, onPageChange });
    rerender({ ...SERVER, rowCount: 60, page: 4, onPageChange });
    rerender({ ...SERVER, rows: [...[]], rowCount: 60, page: 4, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 4, pageCount: 3, hasNextPage: false, hasPreviousPage: true });
    expect(result.current.query.page).toBe(4);
    expect(onPageChange).not.toHaveBeenCalled();
    expect(warnings('the controlled `page` 4 is beyond the last page')).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('controlled: the last page itself warns nothing', () => {
    setup({ ...SERVER, rowCount: 60, page: 3 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('an unknown total never moves the page', () => {
    const { result } = setup({ ...SERVER, rowCount: null, defaultPage: 7 });
    expect(result.current.pagination!.page).toBe(7);
  });
});

describe('range numbers', () => {
  const SERVER: Options = { manualPagination: true, pageSize: 25, rowCount: 60 };

  it('full, short last and empty pages', () => {
    const { result, rerender } = setup({ ...SERVER, rows: makeRows(25, 26), defaultPage: 2 });
    expect(result.current.pagination).toMatchObject({ firstRow: 26, lastRow: 50 });
    act(() => result.current.pagination!.setPage(3));
    rerender({ ...SERVER, rows: makeRows(10, 51) });
    expect(result.current.pagination).toMatchObject({ firstRow: 51, lastRow: 60 });
    rerender({ ...SERVER, rows: [] });
    expect(result.current.pagination).toMatchObject({ firstRow: 0, lastRow: 0 });
  });

  it('`pageSize` 1', () => {
    const { result } = setup({ manualPagination: true, pageSize: 1, rowCount: 3, rows: makeRows(1, 2), defaultPage: 2 });
    expect(result.current.pagination).toMatchObject({ page: 2, pageCount: 3, firstRow: 2, lastRow: 2, hasNextPage: true, hasPreviousPage: true });
  });

  it('client-side: full, short last and empty pages', () => {
    const { result, rerender } = setup({ paginated: true, pageSize: 3, defaultPage: 2 });
    expect(result.current.pagination).toMatchObject({ firstRow: 4, lastRow: 6 });
    act(() => result.current.pagination!.setPage(3));
    expect(result.current.pagination).toMatchObject({ firstRow: 7, lastRow: 7 });
    rerender({ paginated: true, pageSize: 3, rows: [] });
    expect(result.current.pagination).toMatchObject({ page: 1, firstRow: 0, lastRow: 0, rowCount: 0, pageCount: 1 });
  });

  it('`hasNextPage` true on a page that turns out empty: no rows, Previous still there', () => {
    const { result, rerender } = setup({ manualPagination: true, pageSize: 25, rows: makeRows(25), rowCount: null, hasNextPage: true });
    act(() => result.current.pagination!.setPage(2));
    rerender({ manualPagination: true, pageSize: 25, rows: [], rowCount: null, hasNextPage: false });
    expect(result.current.pagination).toMatchObject({ page: 2, firstRow: 0, lastRow: 0, hasPreviousPage: true, hasNextPage: false });
  });

  it('while the next page loads, the range and the counts still describe the rows on screen', () => {
    const page1 = makeRows(25);
    const { result, rerender } = setup({ ...SERVER, rows: page1 });
    act(() => result.current.pagination!.setPage(2));
    // The parent keeps the previous rows until the answer (`status="loading"`).
    rerender({ ...SERVER, rows: page1, rowCount: undefined });
    expect(result.current.pagination).toMatchObject({ page: 2, firstRow: 1, lastRow: 25 });
    expect(result.current.resultCount).toBe(25);
    expect(result.current.query.page).toBe(2);
    rerender({ ...SERVER, rows: makeRows(25, 26) });
    expect(result.current.pagination).toMatchObject({ page: 2, firstRow: 26, lastRow: 50 });
  });

  it('a gesture on page 3: the range stays on the old rows until the first page arrives', () => {
    const page3 = makeRows(10, 51);
    const { result, rerender } = setup({ ...SERVER, rows: page3, defaultPage: 3 });
    act(() => result.current.toggleSort('amount'));
    expect(result.current.pagination).toMatchObject({ page: 1, firstRow: 51, lastRow: 60 });
    rerender({ ...SERVER, rows: makeRows(25) });
    expect(result.current.pagination).toMatchObject({ page: 1, firstRow: 1, lastRow: 25 });
  });

  it('a new `pageSize`: uncontrolled back to page 1 with no callback; the old rows keep their range', () => {
    const onPageChange = vi.fn();
    const rows = makeRows(25, 51);
    const { result, rerender } = setup({ ...SERVER, rowCount: 100, rows, defaultPage: 3, onPageChange });
    rerender({ ...SERVER, rowCount: 100, rows, pageSize: 10, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 1, pageSize: 10, pageCount: 10, firstRow: 51, lastRow: 75 });
    expect(result.current.query).toMatchObject({ page: 1, pageSize: 10, offset: 0 });
    rerender({ ...SERVER, rowCount: 100, rows: makeRows(10), pageSize: 10, onPageChange });
    expect(result.current.pagination).toMatchObject({ firstRow: 1, lastRow: 10 });
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('after a new `pageSize`, the page moves again on a gesture', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: 100, rows: [], defaultPage: 3 });
    rerender({ ...SERVER, rowCount: 100, rows: [], pageSize: 10 });
    act(() => result.current.pagination!.setPage(2));
    expect(result.current.pagination!.page).toBe(2);
    rerender({ ...SERVER, rowCount: 100, rows: [], pageSize: 10 });
    expect(result.current.query).toMatchObject({ page: 2, pageSize: 10, offset: 10 });
  });

  it('a new `pageSize` on page 1 gives a new query', () => {
    const { result, rerender } = setup({ ...SERVER, rows: [] });
    const query = result.current.query;
    rerender({ ...SERVER, rows: [], pageSize: 10 });
    expect(result.current.query).not.toBe(query);
    expect(result.current.query).toMatchObject({ page: 1, pageSize: 10, offset: 0 });
  });

  it('a new `pageSize`: a controlled page stays', () => {
    const { result, rerender } = setup({ ...SERVER, rowCount: 100, rows: [], page: 3 });
    rerender({ ...SERVER, rowCount: 100, rows: [], page: 3, pageSize: 10 });
    expect(result.current.pagination).toMatchObject({ page: 3, pageSize: 10 });
    expect(result.current.query).toMatchObject({ page: 3, offset: 20 });
  });

  it('a `pageSize` that is not a whole number of at least 1: 25 rows per page, one warning', () => {
    const { result, rerender } = setup({ ...SERVER, rows: [], pageSize: 0 });
    expect(result.current.pagination!.pageSize).toBe(25);
    rerender({ ...SERVER, rows: [...[]], pageSize: 0 });
    expect(warnings('`pageSize` 0 is not a whole number')).toHaveLength(1);
    rerender({ ...SERVER, rows: [], pageSize: 10.9 });
    expect(result.current.pagination!.pageSize).toBe(10);
  });

  it('without `pageSize`: 25', () => {
    const { result } = setup({ manualPagination: true, rows: [], rowCount: 60 });
    expect(result.current.pagination).toMatchObject({ pageSize: 25, pageCount: 3 });
    expect(result.current.query.pageSize).toBe(25);
  });
});

describe('without pagination', () => {
  it('`pagination` is null and the query asks for every row', () => {
    const { result } = setup({ defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(result.current.pagination).toBeNull();
    expect(result.current.rows).toHaveLength(7);
    expect(result.current.query).toMatchObject({ page: 1, pageSize: null, offset: 0 });
  });

  it('turning `paginated` off with the same `pageSize`: every row again, no page in the query', () => {
    const { result, rerender } = setup({ paginated: true, pageSize: 3 });
    expect(result.current.query.pageSize).toBe(3);
    rerender({ pageSize: 3 });
    expect(result.current.rows).toBe(ROWS);
    expect(result.current.query).toMatchObject({ page: 1, pageSize: null, offset: 0 });
  });

  it('the manual flags alone, `false` included, warn nothing', () => {
    setup({ manualFiltering: false, manualSearch: false, manualSorting: false });
    setup({ manualFiltering: true, manualSorting: false });
    expect(warn).not.toHaveBeenCalled();
  });

  it('turning `paginated` on later starts paging', () => {
    const { result, rerender } = setup({});
    rerender({ paginated: true, pageSize: 3 });
    expect(ids(result.current.rows)).toEqual(['a', 'b', 'c']);
    rerender({});
    expect(result.current.rows).toBe(ROWS);
    expect(result.current.pagination).toBeNull();
  });
});

describe('rows built inline', () => {
  it('a new `rows` array on every render (`data?.rows ?? []`) does not render forever, and is taken as new rows', () => {
    let renders = 0;
    let table!: UseListReportReturn<Invoice>;
    function Report({ data }: { data?: readonly Invoice[] }) {
      renders++;
      table = useListReport<Invoice>({ rows: data?.slice() ?? [], columns: COLUMNS, getRowId, manualPagination: true, pageSize: 2, rowCount: 7 });
      return null;
    }
    const { rerender } = render(<Report data={ROWS.slice(0, 2)} />);
    act(() => table.pagination!.setPage(2));
    rerender(<Report data={ROWS.slice(2, 4)} />);
    expect(table.pagination).toMatchObject({ page: 2, firstRow: 3, lastRow: 4 });
    expect(renders).toBeLessThan(10);
  });
});

describe('the summary under the table while a page loads', () => {
  let table!: UseListReportReturn<Invoice>;
  function Report({ rows, status }: { rows: readonly Invoice[]; status: ListReportTableStatus }) {
    // A narrowed list (the "Open" pill): without pagination the count would be shown; the range of the pagination row
    // takes its place (#400, part 4).
    table = useListReport<Invoice>({ rows, columns: COLUMNS, getRowId, filters: FILTERS, defaultFilter: 'open', manualPagination: true, pageSize: 3, rowCount: 7 });
    return <ListReport title="Invoices" table={table} status={status} />;
  }
  const count = () => document.querySelector('[data-rop-count]')?.textContent;
  const range = () => document.querySelector('[data-rop-range]')?.textContent;

  it('stays on the rows on screen and changes with them when the next page arrives', () => {
    const page1 = ROWS.slice(0, 3);
    const { rerender } = render(<Report rows={page1} status="ready" />);
    expect(count()).toBeUndefined();
    expect(range()).toBe('1–3 of 7');
    act(() => table.pagination!.setPage(3));
    rerender(<Report rows={page1} status="loading" />);
    // The previous page stays, busy: its rows and its range together.
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(range()).toBe('1–3 of 7');
    expect(table.pagination).toMatchObject({ page: 3, firstRow: 1, lastRow: 3 });
    rerender(<Report rows={ROWS.slice(6)} status="ready" />);
    expect(range()).toBe('7 of 7');
    expect(table.pagination).toMatchObject({ page: 3, firstRow: 7, lastRow: 7 });
  });
});

describe('a controlled page the parent refuses', () => {
  // The parent does not apply the page (no render): two separate gestures, so two tasks, as two clicks are.
  const SERVER: Options = { manualPagination: true, pageSize: 10, rows: makeRows(10, 21), rowCount: 100, page: 3 };

  it('a refused controlled page change is reported again', async () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...SERVER, onPageChange });
    await act(async () => result.current.pagination!.setPage(4));
    await act(async () => result.current.pagination!.setPage(4));
    expect(onPageChange.mock.calls.map(([page]) => page)).toEqual([4, 4]);
    expect(result.current.pagination!.page).toBe(3);
  });

  it('setPage on the shown page emits nothing', async () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...SERVER, onPageChange });
    await act(async () => result.current.pagination!.setPage(4));
    await act(async () => result.current.pagination!.setPage(3));
    await act(async () => result.current.pagination!.setPage(5));
    expect(onPageChange.mock.calls.map(([page]) => page)).toEqual([4, 5]);
  });

  it('a render in between forgets the reported page too', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...SERVER, onPageChange });
    act(() => result.current.pagination!.setPage(4));
    // The parent renders again but keeps page 3, in the same task (no microtask in between).
    rerender({ ...SERVER, onPageChange });
    act(() => result.current.pagination!.setPage(4));
    expect(onPageChange.mock.calls.map(([page]) => page)).toEqual([4, 4]);
  });

  it('a refused page: a gesture after it still resets from the page on screen', async () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...SERVER, page: 1, onPageChange });
    await act(async () => result.current.pagination!.setPage(4));
    onPageChange.mockClear();
    // Page 1 is on screen: a sort reports no page.
    await act(async () => result.current.toggleSort('amount'));
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('in one batch a second gesture starts from the page the first one reported', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...SERVER, page: 1, onPageChange });
    act(() => {
      result.current.pagination!.setPage(3);
      result.current.pagination!.setPage(3);
      result.current.toggleSort('amount');
    });
    expect(onPageChange.mock.calls.map(([page]) => page)).toEqual([3, 1]);
  });

  it('clearFilters on a controlled page 3 the parent never moves reports page 1 once', async () => {
    const onPageChange = vi.fn();
    const { result } = setup({ paginated: true, rows: makeRows(100), pageSize: 10, page: 3, onPageChange, defaultFilter: 'open', defaultSearchQuery: '1' });
    await act(async () => result.current.clearFilters());
    expect(onPageChange).toHaveBeenCalledExactlyOnceWith(1);
  });
});

describe('latest page state for the gestures', () => {
  it('a controlled page moved to 1 from outside: a sort reports no page', () => {
    const onPageChange = vi.fn();
    const base: Options = { paginated: true, rows: makeRows(100), pageSize: 10, onPageChange };
    const { result, rerender } = setup({ ...base, page: 3 });
    rerender({ ...base, page: 1 });
    act(() => result.current.toggleSort('amount'));
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('a setPage kept after `paginated` goes off does nothing', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ paginated: true, rows: makeRows(100), pageSize: 10, onPageChange });
    const setPage = result.current.pagination!.setPage;
    rerender({ paginated: false, rows: makeRows(100), onPageChange });
    act(() => setPage(3));
    expect(onPageChange).not.toHaveBeenCalled();
    expect(result.current.pagination).toBeNull();
  });
});

describe('client-side with no rows yet', () => {
  const CLIENT: Options = { paginated: true, pageSize: 10 };

  it('client: defaultPage survives rows loaded after mount', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: [], defaultPage: 3, onPageChange });
    // Nothing to show yet: page 1 on screen, an empty range.
    expect(result.current.pagination).toMatchObject({ page: 1, pageCount: 1, rowCount: 0, firstRow: 0, lastRow: 0 });
    rerender({ ...CLIENT, rows: makeRows(100), defaultPage: 3, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 3, pageCount: 10, firstRow: 21, lastRow: 30 });
    expect(ids(result.current.rows)[0]).toBe('r21');
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('client: an empty reload keeps the page', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: makeRows(100), onPageChange });
    act(() => result.current.pagination!.setPage(5));
    onPageChange.mockClear();
    rerender({ ...CLIENT, rows: [], onPageChange });
    expect(result.current.pagination!.page).toBe(1);
    rerender({ ...CLIENT, rows: makeRows(100), onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 5, firstRow: 41, lastRow: 50 });
    expect(onPageChange).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('client: no warning while rows are still empty', () => {
    const { result, rerender } = setup({ ...CLIENT, rows: [], page: 3 });
    expect(result.current.pagination!.page).toBe(3);
    rerender({ ...CLIENT, rows: makeRows(100), page: 3 });
    expect(result.current.pagination).toMatchObject({ page: 3, firstRow: 21, lastRow: 30 });
    expect(warn).not.toHaveBeenCalled();
    // With rows, a page that is really beyond the last one still warns.
    rerender({ ...CLIENT, rows: makeRows(15), page: 3 });
    expect(warnings('the controlled `page` 3 is beyond the last page')).toHaveLength(1);
  });

  it('client: no warning for a controlled page while rows are still empty', () => {
    // `?page=3` from the URL, the rows arriving after the mount: nothing is known until they do.
    const { result, rerender } = setup({ ...CLIENT, rows: [], page: 3 });
    rerender({ ...CLIENT, rows: [], page: 3 });
    expect(result.current.pagination).toMatchObject({ page: 3, rowCount: 0 });
    expect(warn).not.toHaveBeenCalled();
    rerender({ ...CLIENT, rows: makeRows(100), page: 3 });
    expect(result.current.pagination).toMatchObject({ page: 3, firstRow: 21, lastRow: 30 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('client: rows with no result is a real end, so the last page is stored', () => {
    const base: Options = { ...CLIENT, rows: makeRows(100) };
    const { result, rerender } = setup({ ...base, searchQuery: '' });
    act(() => result.current.pagination!.setPage(5));
    // The query changes from outside (no gesture, no reset) to one nothing matches, then back.
    rerender({ ...base, searchQuery: 'nothing matches this' });
    expect(result.current.pagination).toMatchObject({ page: 1, rowCount: 0 });
    rerender({ ...base, searchQuery: '' });
    expect(result.current.pagination!.page).toBe(1);
  });

  it('client: a new page size with no rows yet still starts again from page 1', () => {
    const { result, rerender } = setup({ ...CLIENT, rows: [], defaultPage: 3 });
    rerender({ ...CLIENT, rows: [], defaultPage: 3, pageSize: 5 });
    rerender({ ...CLIENT, rows: makeRows(100), defaultPage: 3, pageSize: 5 });
    expect(result.current.pagination!.page).toBe(1);
  });

  // A gesture resets the stored page, not the page limited for display: with no rows, page 1 is on screen while
  // page 5 (or `defaultPage`) is still stored, and the gesture must not leave it there for the rows to bring back.
  it('client: a sort during an empty reload returns to page 1', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: makeRows(100), onPageChange });
    act(() => result.current.pagination!.setPage(5));
    onPageChange.mockClear();
    rerender({ ...CLIENT, rows: [], onPageChange });
    act(() => result.current.toggleSort('amount'));
    expect(onPageChange.mock.calls).toEqual([[1]]);
    rerender({ ...CLIENT, rows: makeRows(100), onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 1, firstRow: 1, lastRow: 10 });
    expect(onPageChange.mock.calls).toEqual([[1]]);
  });

  it('client: a filter while the first load is pending returns to page 1', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: [], defaultPage: 3, onPageChange });
    act(() => result.current.setFilter('open'));
    expect(onPageChange.mock.calls).toEqual([[1]]);
    rerender({ ...CLIENT, rows: makeRows(100), defaultPage: 3, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 1, firstRow: 1, lastRow: 10 });
  });

  it('client: a search while the first load is pending returns to page 1', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: [], defaultPage: 3, onPageChange });
    act(() => result.current.setSearchDraft('C'));
    act(() => result.current.commitSearch());
    expect(onPageChange.mock.calls).toEqual([[1]]);
    rerender({ ...CLIENT, rows: makeRows(100), defaultPage: 3, onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 1, firstRow: 1, lastRow: 10 });
  });

  it('client: setPage(1) while the first load is pending stores page 1', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: [], defaultPage: 3, onPageChange });
    act(() => result.current.pagination!.setPage(1));
    expect(onPageChange.mock.calls).toEqual([[1]]);
    rerender({ ...CLIENT, rows: makeRows(100), defaultPage: 3, onPageChange });
    expect(result.current.pagination!.page).toBe(1);
  });

  it('client: on page 1 with no rows yet a gesture reports no page', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...CLIENT, rows: [], onPageChange });
    act(() => result.current.toggleSort('amount'));
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('client: controlled, a sort while the rows are empty reports page 1', () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...CLIENT, rows: [], page: 3, onPageChange });
    act(() => result.current.toggleSort('amount'));
    expect(onPageChange.mock.calls).toEqual([[1]]);
  });

  it('client: one row left is a real count, so the last page is stored', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: makeRows(100), onPageChange });
    act(() => result.current.pagination!.setPage(5));
    onPageChange.mockClear();
    rerender({ ...CLIENT, rows: makeRows(1), onPageChange });
    expect(result.current.pagination).toMatchObject({ page: 1, pageCount: 1 });
    rerender({ ...CLIENT, rows: makeRows(100), onPageChange });
    expect(result.current.pagination!.page).toBe(1);
    expect(onPageChange).not.toHaveBeenCalled();
  });

  // `setPage` is not limited to the single page shown while nothing is known: the rows decide later.
  it.each([4, 5])('client: setPage(%i) during an empty reload stores the page asked for', (asked) => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: makeRows(100), onPageChange });
    act(() => result.current.pagination!.setPage(5));
    onPageChange.mockClear();
    rerender({ ...CLIENT, rows: [], onPageChange });
    act(() => result.current.pagination!.setPage(asked));
    // Page 5 is already the stored one, so it is not reported.
    expect(onPageChange.mock.calls).toEqual(asked === 5 ? [] : [[asked]]);
    expect(result.current.pagination).toMatchObject({ page: 1, pageCount: 1 });
    rerender({ ...CLIENT, rows: makeRows(100), onPageChange });
    expect(result.current.pagination).toMatchObject({ page: asked, firstRow: (asked - 1) * 10 + 1 });
    expect(onPageChange.mock.calls).toEqual(asked === 5 ? [] : [[asked]]);
  });

  it('client: setPage while the first load is pending keeps a whole page of at least 1', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: [], onPageChange });
    act(() => result.current.pagination!.setPage(0));
    expect(onPageChange).not.toHaveBeenCalled();
    act(() => result.current.pagination!.setPage(4.7));
    act(() => result.current.pagination!.setPage(4));
    expect(onPageChange.mock.calls).toEqual([[4]]);
    rerender({ ...CLIENT, rows: makeRows(100), onPageChange });
    expect(result.current.pagination!.page).toBe(4);
  });

  it('client: a page beyond the last one asked with no rows becomes the last one when they arrive', () => {
    const onPageChange = vi.fn();
    const { result, rerender } = setup({ ...CLIENT, rows: [], onPageChange });
    act(() => result.current.pagination!.setPage(99));
    rerender({ ...CLIENT, rows: makeRows(100), onPageChange });
    expect(result.current.pagination!.page).toBe(10);
    expect(onPageChange.mock.calls).toEqual([[99]]);
  });

  it('client: controlled, setPage with no rows reports the page asked for, and the shown one is silent', async () => {
    const onPageChange = vi.fn();
    const { result } = setup({ ...CLIENT, rows: [], page: 5, onPageChange });
    await act(async () => result.current.pagination!.setPage(5));
    expect(onPageChange).not.toHaveBeenCalled();
    await act(async () => result.current.pagination!.setPage(4));
    expect(onPageChange.mock.calls).toEqual([[4]]);
  });

  // Rows that a filter or a search leaves with no result are a real end: `setPage` stays limited to the one page.
  it.each<[string, Options]>([
    ['filter', { filter: 'none', filters: [{ id: 'none', label: 'None', predicate: () => false }] }],
    ['search', { searchQuery: 'nothing matches this' }],
  ])('client: setPage with rows but no %s result stays on page 1 and reports nothing', async (_, noResult) => {
    const onPageChange = vi.fn();
    const options: Options = { ...CLIENT, ...noResult, rows: makeRows(100), onPageChange };
    const uncontrolled = setup(options);
    await act(async () => uncontrolled.result.current.pagination!.setPage(4));
    expect(uncontrolled.result.current.pagination).toMatchObject({ page: 1, pageCount: 1, rowCount: 0 });
    const controlled = setup({ ...options, page: 1 });
    await act(async () => controlled.result.current.pagination!.setPage(4));
    expect(onPageChange).not.toHaveBeenCalled();
  });
});

describe('selection across pages', () => {
  // Pages of 2 over the input order: [a, b], [c, d], [e, f], [g].
  const CLIENT = { paginated: true, pageSize: 2, selectable: true } as const;
  const page = (result: { current: UseListReportReturn<Invoice> }, n: number) => act(() => result.current.pagination!.setPage(n));
  const toggle = (result: { current: UseListReportReturn<Invoice> }, ...idList: string[]) => {
    for (const id of idList) act(() => result.current.selection.toggle(id));
  };
  const selected = (result: { current: UseListReportReturn<Invoice> }) => [...result.current.selection.selectedIds].sort();

  it('client-side: kept by id across pages; selectedIds holds every page, getSelectedRows only the page', () => {
    const onSelectedIdsChange = vi.fn();
    const { result } = setup({ ...CLIENT, onSelectedIdsChange });
    toggle(result, 'a', 'b');
    page(result, 2);
    expect(selected(result)).toEqual(['a', 'b']);
    expect(ids(result.current.selection.getSelectedRows())).toEqual([]);
    expect(result.current.selection.otherPagesSelectedCount).toBe(2);
    expect(result.current.selection.allPageRowsState).toBe(false);
    toggle(result, 'c');
    expect(selected(result)).toEqual(['a', 'b', 'c']);
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['c']);
    expect(result.current.selection.selectedResultCount).toBe(3);
    expect(result.current.selection.otherPagesSelectedCount).toBe(2);
    expect(result.current.selection.hiddenSelectedCount).toBe(0);
    expect(result.current.selection.allPageRowsState).toBe('indeterminate');
    // Every result is still counted: the client has them all.
    expect(result.current.selection.allResultsState).toBe('indeterminate');
    onSelectedIdsChange.mockClear();
    page(result, 1);
    expect(selected(result)).toEqual(['a', 'b', 'c']);
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['a', 'b']);
    expect(result.current.selection.otherPagesSelectedCount).toBe(1);
    expect(result.current.selection.allPageRowsState).toBe(true);
    page(result, 4);
    expect(ids(result.current.selection.getSelectedRows())).toEqual([]);
    expect(result.current.selection.otherPagesSelectedCount).toBe(3);
    // A page change is not a selection gesture.
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
  });

  it('client-side: sort, filter and search gestures keep it; ids hidden by the filter are not on other pages', () => {
    const onSelectedIdsChange = vi.fn();
    const { result } = setup({ ...CLIENT, onSelectedIdsChange });
    toggle(result, 'a', 'b', 'c');
    onSelectedIdsChange.mockClear();
    act(() => result.current.toggleSort('amount'));
    expect(result.current.pagination!.page).toBe(1);
    expect(selected(result)).toEqual(['a', 'b', 'c']);
    // Ascending amount: [b, d], [f, g], [e, c], [a].
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['b']);
    expect(result.current.selection.otherPagesSelectedCount).toBe(2);
    act(() => result.current.setFilter('open'));
    // Open by amount: [b, d], [g, e]; a and c are hidden by the pill.
    expect(selected(result)).toEqual(['a', 'b', 'c']);
    expect(result.current.selection.selectedResultCount).toBe(1);
    expect(result.current.selection.hiddenSelectedCount).toBe(2);
    expect(result.current.selection.otherPagesSelectedCount).toBe(0);
    act(() => result.current.setSearchDraft('Rossi'));
    act(() => result.current.commitSearch());
    expect(selected(result)).toEqual(['a', 'b', 'c']);
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
  });

  it('server-side: the ids of the other pages are kept and counted, the rows of the page are the page', () => {
    const onSelectedIdsChange = vi.fn();
    const pages: Record<number, readonly Invoice[]> = { 1: ROWS.slice(0, 2), 2: ROWS.slice(2, 4) };
    const server = { manualPagination: true, pageSize: 2, rowCount: 7, selectable: true, onSelectedIdsChange } as const;
    const { result, rerender } = setup({ ...server, rows: pages[1] });
    toggle(result, 'a', 'b');
    page(result, 2);
    // Loading: the rows of page 1 are still shown.
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['a', 'b']);
    rerender({ ...server, rows: pages[2] });
    expect(selected(result)).toEqual(['a', 'b']);
    expect(ids(result.current.selection.getSelectedRows())).toEqual([]);
    expect(result.current.selection.selectedResultCount).toBe(2);
    expect(result.current.selection.otherPagesSelectedCount).toBe(2);
    expect(result.current.selection.hiddenSelectedCount).toBe(0);
    expect(result.current.selection.allPageRowsState).toBe(false);
    toggle(result, 'c');
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['c']);
    expect(result.current.selection.selectedResultCount).toBe(3);
    expect(result.current.selection.otherPagesSelectedCount).toBe(2);
    // The results the client has are the page.
    expect(result.current.selection.allResultsState).toBe('indeterminate');
    expect(result.current.selection.allPageRowsState).toBe('indeterminate');
    onSelectedIdsChange.mockClear();
    act(() => result.current.toggleSort('amount'));
    act(() => result.current.setFilter('open'));
    act(() => result.current.setSearchDraft('Rossi'));
    act(() => result.current.commitSearch());
    rerender({ ...server, rows: pages[1] });
    expect(result.current.pagination!.page).toBe(1);
    expect(selected(result)).toEqual(['a', 'b', 'c']);
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['a', 'b']);
    expect(result.current.selection.otherPagesSelectedCount).toBe(1);
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
  });

  it('controlled: a page change reports nothing and the selection prop stays the source', () => {
    const onSelectedIdsChange = vi.fn();
    const chosen = new Set(['a', 'c']);
    const { result } = setup({ ...CLIENT, selectedIds: chosen, onSelectedIdsChange });
    page(result, 2);
    expect(result.current.selection.selectedIds).toBe(chosen);
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['c']);
    expect(result.current.selection.otherPagesSelectedCount).toBe(1);
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
  });

  it('toggleAllPageRows selects, then clears, only the rows of the page; the other pages and the hidden ids stay', () => {
    const onSelectedIdsChange = vi.fn();
    const { result } = setup({ ...CLIENT, onSelectedIdsChange });
    toggle(result, 'a');
    page(result, 2);
    act(() => result.current.selection.toggleAllPageRows());
    expect(selected(result)).toEqual(['a', 'c', 'd']);
    expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['a', 'c', 'd']));
    expect(result.current.selection.allPageRowsState).toBe(true);
    act(() => result.current.selection.toggleAllPageRows());
    expect(selected(result)).toEqual(['a']);
    // Partly selected: the page is completed, not cleared.
    toggle(result, 'd');
    act(() => result.current.selection.toggleAllPageRows());
    expect(selected(result)).toEqual(['a', 'c', 'd']);
    // toggleAllResults still means every result.
    act(() => result.current.selection.toggleAllResults());
    expect(selected(result)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });

  it('toggleAllPageRows server-side and with no row on the page', () => {
    const onSelectedIdsChange = vi.fn();
    const server = { manualPagination: true, pageSize: 2, rowCount: 7, selectable: true, onSelectedIdsChange, defaultSelectedIds: new Set(['a']) } as const;
    const { result, rerender } = setup({ ...server, rows: ROWS.slice(2, 4), defaultPage: 2 });
    act(() => result.current.selection.toggleAllPageRows());
    expect(selected(result)).toEqual(['a', 'c', 'd']);
    act(() => result.current.selection.toggleAllPageRows());
    expect(selected(result)).toEqual(['a']);
    onSelectedIdsChange.mockClear();
    rerender({ ...server, rows: [], defaultPage: 2 });
    act(() => result.current.selection.toggleAllPageRows());
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
    expect(result.current.selection.allPageRowsState).toBe(false);
  });

  it('without pagination the page is every result', () => {
    const { result } = setup({ selectable: true });
    toggle(result, 'a', 'b');
    expect(result.current.selection.otherPagesSelectedCount).toBe(0);
    expect(result.current.selection.allPageRowsState).toBe('indeterminate');
    expect(ids(result.current.selection.getSelectedRows())).toEqual(['a', 'b']);
    act(() => result.current.selection.toggleAllPageRows());
    expect(selected(result)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(result.current.selection.allPageRowsState).toBe(true);
    expect(result.current.selection.allResultsState).toBe(true);
  });

  it('with `selectable` off the page members are inert', () => {
    const onSelectedIdsChange = vi.fn();
    const { result } = setup({ paginated: true, pageSize: 2, onSelectedIdsChange, defaultSelectedIds: new Set(['a']) });
    act(() => result.current.selection.toggleAllPageRows());
    expect(onSelectedIdsChange).not.toHaveBeenCalled();
    expect(result.current.selection.allPageRowsState).toBe(false);
    expect(result.current.selection.otherPagesSelectedCount).toBe(0);
    expect(result.current.selection.getSelectedRows()).toEqual([]);
  });

  it('a change of page walks only the rows of the page: the counts over the results are not computed again', () => {
    const rows = makeRows(10_000);
    const { result } = setup({ rows, paginated: true, pageSize: 25, selectable: true, defaultSelectedIds: new Set(ids(rows)) });
    expect(result.current.selection.otherPagesSelectedCount).toBe(9_975);
    const has = vi.spyOn(Set.prototype, 'has');
    page(result, 2);
    const calls = has.mock.calls.length;
    has.mockRestore();
    expect(result.current.selection.otherPagesSelectedCount).toBe(9_975);
    expect(result.current.selection.allPageRowsState).toBe(true);
    // The 25 ids of the page, not the 10,000 results (twice: with the results and with the input) once more.
    expect(calls).toBeLessThan(1_000);
  });
});
