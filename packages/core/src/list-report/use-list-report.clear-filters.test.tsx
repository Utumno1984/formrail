import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListReport } from './ListReport';
import { ListReportTable } from './ListReportTable';
import type { ListReportColumn, ListReportFilter, UseListReportOptions } from './types';
import { useListReport } from './use-list-report';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Invoice {
  id: string;
  customer: string;
  open: boolean;
}

const ROWS: readonly Invoice[] = [
  { id: 'a', customer: 'Rossi', open: true },
  { id: 'b', customer: 'Bianchi', open: true },
  { id: 'c', customer: 'Verdi', open: false },
];
const OPEN_ROWS = ROWS.filter((r) => r.open);
const COLUMNS: ListReportColumn<Invoice>[] = [{ id: 'customer', header: 'Customer', accessor: (r) => r.customer }];
const getRowId = (r: Invoice) => r.id;

const ALL: ListReportFilter<Invoice> = { id: 'all', label: 'All' };
const OPEN: ListReportFilter<Invoice> = { id: 'open', label: 'Open', predicate: (r) => r.open };
const CLOSED: ListReportFilter<Invoice> = { id: 'closed', label: 'Closed', predicate: (r) => !r.open };
// As a server's pills are declared: no predicate, the unfiltered one first.
const SERVER_PILLS: ListReportFilter<Invoice>[] = [ALL, { id: 'open', label: 'Open' }];

type Options = Partial<UseListReportOptions<Invoice>>;
const setup = (options: Options) =>
  renderHook(() => useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: SERVER_PILLS, ...options }));

const NO_RESULTS = 'No results for the current filters';
const clearButton = () => screen.queryByRole('button', { name: 'Clear filters' });

function Report(options: Options) {
  const table = useListReport<Invoice>({ rows: [], columns: COLUMNS, getRowId, filters: SERVER_PILLS, ...options });
  return <ListReport title="Invoices" table={table} searchLabel="Search" />;
}

describe('clearFilters: rows searched on the server are judged by the applied query', () => {
  it('a search cleared but not applied yet by the parent: the default pill stays, not "All"', async () => {
    vi.useFakeTimers();
    const onFilterChange = vi.fn();
    const filters = [ALL, OPEN, CLOSED];
    const { result } = renderHook(() => {
      const [query, setQuery] = useState('a');
      // The server's answer for "a": open rows only, none of the default pill ("Closed").
      return useListReport<Invoice>({
        rows: OPEN_ROWS, columns: COLUMNS, getRowId, filters, defaultFilter: 'closed',
        manualSearch: true, searchQuery: query, searchCommitDelay: null, onFilterChange,
        onSearchQueryChange: (q) => void setTimeout(() => setQuery(q), 0),
      });
    });
    act(() => result.current.setSearchDraft(''));
    act(() => result.current.commitSearch());
    expect(result.current.searchQuery).toBe('a');
    act(() => result.current.clearFilters());
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(result.current.filter).toBe('closed');
    await act(async () => void vi.advanceTimersByTime(10));
    expect(result.current.searchQuery).toBe('');
    expect(result.current.filter).toBe('closed');
    expect(onFilterChange).not.toHaveBeenCalled();
  });
});

describe('clearFilters: the default pill judged from the rows', () => {
  const filters = [ALL, OPEN, CLOSED];

  it('server search with no applied query: the rows are the whole data, an empty default pill goes to "All"', () => {
    const onFilterChange = vi.fn();
    const { result } = setup({ rows: OPEN_ROWS, filters, defaultFilter: 'closed', manualSearch: true, onFilterChange });
    act(() => result.current.setFilter('open'));
    act(() => result.current.clearFilters());
    expect(onFilterChange).toHaveBeenLastCalledWith('all');
    expect(result.current.filter).toBe('all');
  });

  it('server filtering: from another pill, canClearFilters is true even when the rows hold none of the default pill', () => {
    const { result } = setup({ rows: OPEN_ROWS, filters, defaultFilter: 'closed', manualFiltering: true, filter: 'all' });
    expect(result.current.canClearFilters).toBe(true);
  });

  it('client: from another pill, canClearFilters is false when the default pill leaves nothing and "All" is chosen', () => {
    const { result } = setup({ rows: OPEN_ROWS, filters, defaultFilter: 'closed', filter: 'all' });
    expect(result.current.canClearFilters).toBe(false);
  });
});

describe('clearFilters: never a no-op while something narrows the list', () => {
  it('server: on the default pill with no search, goes to the unfiltered pill, with a new query', () => {
    const onFilterChange = vi.fn();
    const { result } = setup({ rows: [], manualFiltering: true, defaultFilter: 'open', onFilterChange });
    const before = result.current.query;
    expect(result.current.canClearFilters).toBe(true);
    act(() => result.current.clearFilters());
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('all');
    expect(result.current.query).not.toBe(before);
    expect(result.current.query.filter).toBe('all');
    // From another pill it goes back to the default one (there the table says "No data", with no button).
    expect(result.current.canClearFilters).toBe(true);
    act(() => result.current.clearFilters());
    expect(onFilterChange).toHaveBeenLastCalledWith('open');
  });

  it('server, on the default pill with a search typed but not committed: the search goes, the pill stays', () => {
    const onFilterChange = vi.fn();
    const { result } = setup({ rows: [], manualFiltering: true, manualSearch: true, searchCommitDelay: null, defaultFilter: 'open', onFilterChange });
    act(() => result.current.setSearchDraft('x'));
    act(() => result.current.clearFilters());
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(result.current.filter).toBe('open');
    expect(result.current.searchDraft).toBe('');
  });

  it('server, nothing to clear: no call and the same query', () => {
    const onFilterChange = vi.fn();
    const { result } = setup({ rows: [], manualFiltering: true, onFilterChange });
    expect(result.current.canClearFilters).toBe(false);
    const before = result.current.query;
    act(() => result.current.clearFilters());
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(result.current.query).toBe(before);
  });

  it('server, with a default search: the first click clears the search only, the second goes to the unfiltered pill', () => {
    const onFilterChange = vi.fn();
    const onSearchQueryChange = vi.fn();
    const { result } = setup({ rows: [], manualFiltering: true, manualSearch: true, defaultFilter: 'open', defaultSearchQuery: 'x', onFilterChange, onSearchQueryChange });
    act(() => result.current.clearFilters());
    expect(onSearchQueryChange).toHaveBeenCalledExactlyOnceWith('');
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(result.current.query).toMatchObject({ filter: 'open', searchQuery: '' });
    expect(result.current.canClearFilters).toBe(true);
    act(() => result.current.clearFilters());
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('all');
    expect(onSearchQueryChange).toHaveBeenCalledTimes(1);
    expect(result.current.query).toMatchObject({ filter: 'all', searchQuery: '' });
  });

  it('client: on the default pill with no search, goes to the unfiltered pill too', () => {
    const onFilterChange = vi.fn();
    const { result } = setup({ filters: [OPEN, ALL], onFilterChange });
    expect(result.current.filter).toBe('open');
    expect(result.current.canClearFilters).toBe(true);
    act(() => result.current.clearFilters());
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('all');
    expect(result.current.resultCount).toBe(3);
  });

  it('canClearFilters follows the draft, the applied search and the pill', () => {
    const { result } = setup({ filters: [ALL, OPEN] });
    expect(result.current.canClearFilters).toBe(false);
    act(() => result.current.setSearchDraft('ro'));
    expect(result.current.canClearFilters).toBe(true);
    act(() => result.current.commitSearch());
    act(() => result.current.setSearchDraft(''));
    expect(result.current.searchQuery).toBe('ro');
    expect(result.current.canClearFilters).toBe(true);
    act(() => result.current.clearFilters());
    expect(result.current.canClearFilters).toBe(false);
    act(() => result.current.setFilter('open'));
    expect(result.current.canClearFilters).toBe(true);
  });
});

describe('"Clear filters" in the "no results" state', () => {
  it('server, on the default pill: shown; one click goes to "All", then "No data" and no button', async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    render(<Report manualFiltering defaultFilter="open" onFilterChange={onFilterChange} />);
    expect(screen.getByText(NO_RESULTS)).toBeInTheDocument();
    await user.click(clearButton()!);
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('all');
    expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByText(NO_RESULTS)).toBeNull();
    expect(clearButton()).toBeNull();
  });

  it('server, with a default search: the button stays after the first click, which clears the search', async () => {
    const user = userEvent.setup();
    render(<Report manualFiltering manualSearch defaultFilter="open" defaultSearchQuery="x" />);
    await user.click(clearButton()!);
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Open' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(NO_RESULTS)).toBeInTheDocument();
    await user.click(clearButton()!);
    expect(screen.getByRole('radio', { name: 'All' })).toHaveAttribute('aria-checked', 'true');
    expect(clearButton()).toBeNull();
  });

  it('not shown when the click would change nothing: server pills that all filter, the first chosen', () => {
    render(<Report manualFiltering filters={[OPEN, CLOSED]} defaultFilter="open" />);
    expect(screen.getByText(NO_RESULTS)).toBeInTheDocument();
    expect(clearButton()).toBeNull();
  });

  it('not shown when the click would change nothing: client pills that all filter, the first leaving nothing', () => {
    render(<Report rows={ROWS.filter((r) => !r.open)} filters={[OPEN, CLOSED]} />);
    expect(screen.getByText(NO_RESULTS)).toBeInTheDocument();
    expect(clearButton()).toBeNull();
  });

  it('shown again as soon as a search would be cleared', async () => {
    const user = userEvent.setup();
    render(<Report rows={ROWS.filter((r) => !r.open)} filters={[OPEN, CLOSED]} searchCommitDelay={null} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'v');
    expect(clearButton()).toBeInTheDocument();
  });
});

describe('"Clear filters" that goes away in the same "no results" state', () => {
  it('the focus it held goes to the table container', async () => {
    const user = userEvent.setup();
    function Table() {
      const table = useListReport<Invoice>({
        rows: ROWS.filter((r) => !r.open), columns: COLUMNS, getRowId, filters: [OPEN, CLOSED], defaultSearchQuery: 'v',
      });
      return <ListReportTable table={table} aria-label="Invoices" onClearFilters={table.clearFilters} />;
    }
    render(<Table />);
    await user.click(clearButton()!);
    // The search is gone, "Open" still leaves nothing and there is nothing left to clear.
    expect(screen.getByText(NO_RESULTS)).toBeInTheDocument();
    expect(clearButton()).toBeNull();
    expect(screen.getByRole('table', { name: 'Invoices' }).parentElement).toHaveFocus();
  });
});

describe('query.filter is the requested id, known or not', () => {
  it.each([
    ['no filters', []],
    ['an id that is not among the filters (yet)', SERVER_PILLS],
  ] as const)('%s', (_name, filters) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { result } = setup({ filters, filter: 'pending', manualFiltering: true });
    expect(result.current.query.filter).toBe('pending');
  });
});

describe('a pill without a predicate narrows only with manualFiltering', () => {
  function Host(options: Options) {
    const table = useListReport<Invoice>({ rows: ROWS, columns: COLUMNS, getRowId, filters: SERVER_PILLS, defaultFilter: 'open', ...options });
    return <ListReport title="Invoices" table={table} />;
  }
  const count = () => document.querySelector('[data-rop-count]');

  it('manualSearch alone: not counted on "Filters", no count under the table, every row kept', () => {
    render(<Host manualSearch />);
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
    expect(count()).toBeNull();
    expect(screen.getAllByRole('row')).toHaveLength(1 + ROWS.length);
  });

  it('manualSearch alone, no rows: "No data", not "No results"', () => {
    render(<Host manualSearch rows={[]} />);
    expect(screen.getByText('No data')).toBeInTheDocument();
    expect(screen.queryByText(NO_RESULTS)).toBeNull();
  });

  it('manualFiltering: counted', () => {
    render(<Host manualFiltering />);
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeInTheDocument();
  });
});
