import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListReport } from './ListReport';
import type { ListReportColumn, ListReportFilter, UseListReportOptions } from './types';
import { useListReport } from './use-list-report';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

interface Invoice {
  id: string;
  customer: string;
  amount: number;
  open: boolean;
}

// Deliberately in no order: what a client-side stage would change is visible.
const ROWS: readonly Invoice[] = [
  { id: 'c', customer: 'Verdi', amount: 20, open: false },
  { id: 'a', customer: 'Rossi', amount: 30, open: true },
  { id: 'b', customer: 'Bianchi', amount: 10, open: true },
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

type Options = Partial<UseListReportOptions<Invoice>>;
const setup = (initial: Options = {}) =>
  renderHook((options: Options) => useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: FILTERS, ...options }), {
    initialProps: initial,
  });

describe('manualFiltering', () => {
  it('does not apply the active filter, and the state and callback work as usual', () => {
    const onFilterChange = vi.fn();
    const { result } = setup({ manualFiltering: true, onFilterChange });
    act(() => result.current.setFilter('open'));
    expect(result.current.filter).toBe('open');
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('open');
    expect(result.current.rows).toBe(ROWS);
    expect(result.current.resultCount).toBe(3);
    expect(result.current.totalCount).toBe(3);
  });

  it('keeps the other stages on the client', () => {
    const { result } = setup({ manualFiltering: true, defaultFilter: 'open', defaultSort: { columnId: 'amount', direction: 'asc' }, defaultSearchQuery: 'i' });
    // "i" is in Verdi, Rossi and Bianchi.
    expect(ids(result.current.rows)).toEqual(['b', 'c', 'a']);
    act(() => result.current.setSearchDraft('ros'));
    act(() => result.current.commitSearch());
    expect(ids(result.current.rows)).toEqual(['a']);
  });

  it('clearFilters goes back to the default filter without judging it from rows the server filtered', () => {
    // The rows of "Open" hold none of the default pill's ("Closed"): that says nothing about the data.
    const onFilterChange = vi.fn();
    const filters: ListReportFilter<Invoice>[] = [...FILTERS, { id: 'closed', label: 'Closed', predicate: (r) => !r.open }];
    const rows = ROWS.filter((r) => r.open);
    const { result } = setup({ manualFiltering: true, rows, filters, defaultFilter: 'closed', onFilterChange });
    act(() => result.current.setFilter('open'));
    act(() => result.current.clearFilters());
    expect(result.current.filter).toBe('closed');
    expect(onFilterChange).toHaveBeenLastCalledWith('closed');
  });
});

describe('manualSearch', () => {
  it('does not apply the text search, and the draft, the query and the callback work as usual', () => {
    vi.useFakeTimers();
    const onSearchQueryChange = vi.fn();
    const getSearchText = vi.fn(() => '');
    const { result } = setup({ manualSearch: true, onSearchQueryChange, getSearchText });
    act(() => result.current.setSearchDraft('zzz'));
    expect(result.current.searchDraft).toBe('zzz');
    expect(result.current.searchQuery).toBe('');
    act(() => vi.advanceTimersByTime(300));
    expect(result.current.searchQuery).toBe('zzz');
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('zzz');
    expect(result.current.rows).toBe(ROWS);
    expect(result.current.resultCount).toBe(3);
    expect(getSearchText).not.toHaveBeenCalled();
    act(() => result.current.setSearchDraft('yy'));
    act(() => result.current.commitSearch());
    expect(result.current.searchQuery).toBe('yy');
    expect(result.current.rows).toBe(ROWS);
  });

  it('clearFilters does not judge the default filter from rows searched with the text being cleared', () => {
    const filters: ListReportFilter<Invoice>[] = [...FILTERS, { id: 'closed', label: 'Closed', predicate: (r) => !r.open }];
    const rows = ROWS.filter((r) => r.open);
    const { result } = setup({ manualSearch: true, rows, filters, defaultFilter: 'closed', defaultSearchQuery: 'ro' });
    act(() => result.current.clearFilters());
    expect(result.current.filter).toBe('closed');
    expect(result.current.searchQuery).toBe('');
  });

  it('clearFilters still leaves an empty default filter when no search narrowed the rows', () => {
    const filters: ListReportFilter<Invoice>[] = [...FILTERS, { id: 'closed', label: 'Closed', predicate: (r) => !r.open }];
    const rows = ROWS.filter((r) => r.open);
    const { result } = setup({ manualSearch: true, rows, filters, defaultFilter: 'closed' });
    act(() => result.current.clearFilters());
    expect(result.current.filter).toBe('all');
  });
});

describe('manualSorting', () => {
  it('keeps the order of rows while sort, the cycle, aria-sort and onSortChange work as usual', () => {
    const onSortChange = vi.fn();
    const { result } = setup({ manualSorting: true, onSortChange });
    act(() => result.current.toggleSort('amount'));
    expect(result.current.sort).toEqual({ columnId: 'amount', direction: 'asc' });
    expect(result.current.getHeaderProps('amount')).toEqual({ 'aria-sort': 'ascending' });
    expect(result.current.rows).toBe(ROWS);
    act(() => result.current.toggleSort('amount'));
    expect(result.current.getHeaderProps('amount')).toEqual({ 'aria-sort': 'descending' });
    expect(result.current.rows).toBe(ROWS);
    act(() => result.current.toggleSort('amount'));
    expect(result.current.sort).toBeNull();
    expect(result.current.getHeaderProps('amount')).toEqual({});
    act(() => result.current.setSort({ columnId: 'customer', direction: 'asc' }));
    expect(result.current.rows).toBe(ROWS);
    expect(onSortChange.mock.calls.map(([sort]) => sort)).toEqual([
      { columnId: 'amount', direction: 'asc' },
      { columnId: 'amount', direction: 'desc' },
      null,
      { columnId: 'customer', direction: 'asc' },
    ]);
  });

  it('keeps the order with a custom compare too, without calling it', () => {
    const compare = vi.fn(() => -1);
    const columns: ListReportColumn<Invoice>[] = [{ id: 'amount', header: 'Amount', compare }];
    const { result } = setup({ manualSorting: true, columns, defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(result.current.rows).toBe(ROWS);
    expect(compare).not.toHaveBeenCalled();
  });
});

describe('flag matrix', () => {
  // Filter "open", search "i", amount ascending. What each client stage does to the three rows:
  // filter drops "c"; search "ss" keeps only Rossi ("a"); sort orders b (10), c (20), a (30).
  const expected = (manualFiltering: boolean, manualSearch: boolean, manualSorting: boolean): string[] => {
    let rows = [...ROWS];
    if (!manualFiltering) rows = rows.filter((r) => r.open);
    if (!manualSearch) rows = rows.filter((r) => r.customer.toLowerCase().includes('ss'));
    if (!manualSorting) rows.sort((a, b) => a.amount - b.amount);
    return ids(rows);
  };
  const flags = [false, true];
  const cases = flags.flatMap((f) => flags.flatMap((q) => flags.map((s) => [f, q, s] as const)));

  it.each(cases)('manualFiltering %s, manualSearch %s, manualSorting %s', (manualFiltering, manualSearch, manualSorting) => {
    const { result } = setup({
      manualFiltering,
      manualSearch,
      manualSorting,
      defaultFilter: 'open',
      defaultSearchQuery: 'ss',
      defaultSort: { columnId: 'amount', direction: 'asc' },
    });
    expect(ids(result.current.rows)).toEqual(expected(manualFiltering, manualSearch, manualSorting));
    expect(result.current.resultCount).toBe(result.current.rows.length);
    expect(result.current.manualNarrowing).toBe(manualFiltering || manualSearch);
  });

  it('absent flags are false', () => {
    const { result } = setup({ defaultFilter: 'open', defaultSearchQuery: 'ss', defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(ids(result.current.rows)).toEqual(expected(false, false, false));
  });

  it('turning manualSearch off and on again follows the flag, with the same search', () => {
    const { result, rerender } = setup({ manualSearch: true, defaultSearchQuery: 'ros' });
    expect(result.current.rows).toBe(ROWS);
    rerender({ manualSearch: false, defaultSearchQuery: 'ros' });
    expect(ids(result.current.rows)).toEqual(['a']);
    rerender({ manualSearch: true, defaultSearchQuery: 'ros' });
    expect(result.current.rows).toBe(ROWS);
  });

  it('turning a flag off again runs the stage', () => {
    const { result, rerender } = setup({ manualSorting: true, defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(result.current.rows).toBe(ROWS);
    rerender({ manualSorting: false, defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(ids(result.current.rows)).toEqual(['b', 'c', 'a']);
  });
});

describe('query identity', () => {
  it('describes the state, without pagination: page 1, no page limit, offset 0', () => {
    const { result } = setup();
    expect(result.current.query).toStrictEqual({ page: 1, pageSize: null, offset: 0, sort: null, filter: 'all', searchQuery: '' });
  });

  it('is the same object while no field changes', () => {
    const { result, rerender } = setup({ sort: { columnId: 'amount', direction: 'asc' } });
    const first = result.current.query;
    // New rows, a new (equal) sort literal, new callbacks: nothing of the request changed.
    rerender({ sort: { columnId: 'amount', direction: 'asc' }, rows: [...ROWS], onSortChange: () => {} });
    expect(result.current.query).toBe(first);
    // A draft is not a committed query.
    act(() => result.current.setSearchDraft('typing'));
    expect(result.current.query).toBe(first);
  });

  it('is a new object when the sort column, the direction, the filter or the search changes', () => {
    const { result } = setup();
    const seen = [result.current.query];
    const step = (gesture: () => void) => {
      act(gesture);
      expect(seen).not.toContain(result.current.query);
      seen.push(result.current.query);
    };
    step(() => result.current.setSort({ columnId: 'amount', direction: 'asc' }));
    step(() => result.current.setSort({ columnId: 'amount', direction: 'desc' }));
    step(() => result.current.setSort({ columnId: 'customer', direction: 'desc' }));
    step(() => result.current.setFilter('open'));
    step(() => {
      result.current.setSearchDraft('  Ros ');
      result.current.commitSearch();
    });
    expect(result.current.query).toStrictEqual({
      page: 1,
      pageSize: null,
      offset: 0,
      sort: { columnId: 'customer', direction: 'desc' },
      filter: 'open',
      searchQuery: '  Ros ',
    });
  });

  it('survives a JSON round trip', () => {
    for (const options of [{}, { filters: [], defaultSort: { columnId: 'amount', direction: 'desc' } as const, defaultSearchQuery: 'x' }]) {
      const { result } = setup(options);
      expect(JSON.parse(JSON.stringify(result.current.query))).toStrictEqual(result.current.query);
    }
  });

  it('holds the effective sort: none for a column that is not sortable or not there yet', () => {
    const { result, rerender } = setup({ columns: [], defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(result.current.query.sort).toBeNull();
    rerender({ columns: COLUMNS, defaultSort: { columnId: 'amount', direction: 'asc' } });
    expect(result.current.query.sort).toStrictEqual({ columnId: 'amount', direction: 'asc' });
  });
});

describe('server pills without a predicate', () => {
  const filters: ListReportFilter<Invoice>[] = [
    { id: 'all', label: 'All' },
    { id: 'open', label: 'Open' },
  ];
  function Host({ defaultFilter, manualFiltering }: { defaultFilter: string; manualFiltering: boolean }) {
    const table = useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters, defaultFilter, manualFiltering });
    return <ListReport title="Invoices" table={table} />;
  }
  const count = () => document.querySelector('[data-rop-count]')?.textContent ?? null;

  it('the chosen pill counts as an active filter on the "Filters" button and shows the count', () => {
    render(<Host manualFiltering defaultFilter="open" />);
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
    expect(count()).toBe('3 results');
  });

  it('a pill with a predicate counts in client mode', () => {
    function ClientHost() {
      const table = useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: FILTERS, defaultFilter: 'open' });
      return <ListReport title="Invoices" table={table} />;
    }
    render(<ClientHost />);
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
    expect(count()).toBe('2 of 3');
  });

  it('the first pill does not, nor does any pill without a predicate in client mode', () => {
    const { unmount } = render(<Host manualFiltering defaultFilter="all" />);
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(count()).toBeNull();
    unmount();
    render(<Host manualFiltering={false} defaultFilter="open" />);
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(count()).toBeNull();
  });
});

describe('the count under a list narrowed on the server', () => {
  type Props = Partial<UseListReportOptions<Invoice>> & { labels?: Parameters<typeof ListReport>[0]['labels'] };
  function Host({ labels, ...options }: Props) {
    const table = useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: FILTERS, defaultSearchQuery: 'i', ...options });
    return <ListReport title="Invoices" table={table} labels={labels} />;
  }
  const count = () => document.querySelector('[data-rop-count]');

  it.each([
    ['manualFiltering', { manualFiltering: true, manualSearch: false }, '3 results'],
    ['manualSearch', { manualSearch: true }, '3 results'],
    ['manualSorting only', { manualSorting: true }, '3 of 3'],
    ['client mode', {}, '3 of 3'],
  ] as const)('%s: %s', (_name, options, text) => {
    render(<Host {...options} />);
    expect(count()?.textContent).toBe(text);
  });

  it('keeps "n of m" when a client stage still narrows the rows received', () => {
    render(<Host manualFiltering defaultSearchQuery="ros" />);
    expect(count()?.textContent).toBe('1 of 3');
  });

  it('formats the number in the locale, and says "1 result" for one', () => {
    // Arabic-Indic digits: the formatting shows without a thousand rows.
    const { unmount } = render(<Host manualSearch locale="ar-EG" />);
    expect(count()?.textContent).toBe(`${new Intl.NumberFormat('ar-EG').format(3)} results`);
    unmount();
    render(<Host manualSearch rows={[ROWS[0]!]} />);
    expect(count()?.textContent).toBe('1 result');
  });

  it('uses a custom `resultCount` in the count, which may wrap', () => {
    render(<Host manualSearch labels={{ resultCount: (n) => `Found ${n}` }} />);
    expect(count()?.textContent).toBe('Found 3');
    expect(count()).toHaveClass('whitespace-normal');
  });

  it('a custom `count` always wins, and may wrap', () => {
    render(<Host manualSearch labels={{ count: (n, total) => `${n}/${total}`, resultCount: (n) => `Found ${n}` }} />);
    expect(count()?.textContent).toBe('3/3');
    expect(count()).toHaveClass('whitespace-normal');
  });

  it('lets a custom `count` wrap on its own, with no custom `resultCount`', () => {
    render(<Host labels={{ count: (n, total) => `${n}/${total}` }} />);
    expect(count()).toHaveClass('whitespace-normal');
  });

  it.each([
    ['the number of results', { manualSearch: true }],
    ['"n of n"', {}],
  ] as const)('the default text (%s) does not wrap', (_name, options) => {
    render(<Host {...options} />);
    expect(count()).not.toHaveClass('whitespace-normal');
  });
});
