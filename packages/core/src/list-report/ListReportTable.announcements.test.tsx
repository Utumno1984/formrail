import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ListReportTable } from './ListReportTable';
import type { ListReportTableStatus } from './ListReportTableShell';
import { Pagination } from '../pagination/Pagination';
import type { ListReportColumn, ListReportFilter, ListReportQuery } from './types';
import { useListReport } from './use-list-report';
import { ListReport } from './ListReport';

// The live region of a paginated table: one announcement per arrival of data, never one at the gesture.

afterEach(cleanup);

interface Item {
  id: string;
  name: string;
}
const ALL: Item[] = Array.from({ length: 60 }, (_, i) => ({ id: `r${i + 1}`, name: `Item ${i + 1}` }));
const PAGES = [ALL.slice(0, 25), ALL.slice(25, 50), ALL.slice(50, 60)];
const COLUMNS: ListReportColumn<Item>[] = [
  { id: 'name', header: 'Name', accessor: (r) => r.name },
  { id: 'code', header: 'Code', accessor: (r) => r.id },
];
const FILTERS: ListReportFilter<Item>[] = [
  { id: 'all', label: 'All' },
  { id: 'none', label: 'None' },
];

let lastQuery: ListReportQuery | null = null;

function ServerHost({ rows, rowCount, hasNextPage, status = 'ready', pageSize = 25 }: { rows: readonly Item[]; rowCount?: number | null; hasNextPage?: boolean; status?: ListReportTableStatus; pageSize?: number }) {
  const table = useListReport<Item>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: FILTERS,
    locale: 'en-US',
    manualPagination: true,
    pageSize,
    rowCount,
    hasNextPage,
    searchCommitDelay: null,
  });
  lastQuery = table.query;
  const p = table.pagination!;
  return (
    <>
      <button type="button" onClick={() => table.setSearchDraft(`${table.searchDraft}x`)}>
        Type
      </button>
      <button type="button" onClick={() => table.commitSearch()}>
        Search
      </button>
      <button type="button" onClick={() => table.setFilter(table.filter === 'all' ? 'none' : 'all')}>
        Toggle filter
      </button>
      <ListReportTable table={table} aria-label="Items" status={status} />
      <Pagination page={p.page} pageCount={p.pageCount} hasNextPage={p.hasNextPage} onPageChange={p.setPage} />
    </>
  );
}

function ClientHost({ rows = ALL, status = 'ready', tick = 0 }: { rows?: readonly Item[]; status?: ListReportTableStatus; tick?: number }) {
  const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', paginated: true, pageSize: 25 });
  const p = table.pagination!;
  return (
    <>
      {/* A render of the parent with nothing new for the table. */}
      <span hidden>{tick}</span>
      <ListReportTable table={table} aria-label="Items" status={status} />
      <Pagination page={p.page} pageCount={p.pageCount} hasNextPage={p.hasNextPage} onPageChange={p.setPage} />
    </>
  );
}

/** A server-side host that reads its rows as `data?.rows ?? []`: a new empty array on every render while there is no data. */
function InlineHost({ data, status }: { data?: { rows: Item[] }; status: ListReportTableStatus }) {
  const table = useListReport<Item>({
    rows: data?.rows ?? [],
    columns: COLUMNS,
    getRowId: (r) => r.id,
    locale: 'en-US',
    manualPagination: true,
    pageSize: 25,
    rowCount: 60,
    searchCommitDelay: null,
  });
  const p = table.pagination!;
  return (
    <>
      <input aria-label="Draft" value={table.searchDraft} onChange={(e) => table.setSearchDraft(e.target.value)} />
      <ListReportTable table={table} aria-label="Items" status={status} />
      <Pagination page={p.page} pageCount={p.pageCount} hasNextPage={p.hasNextPage} onPageChange={p.setPage} />
    </>
  );
}

const region = (): HTMLElement => screen.getByRole('table', { name: 'Items' }).parentElement!.nextElementSibling as HTMLElement;
/**
 * Every text the live region takes, in order: one entry per change, also for changes made in the same task (the
 * observer reports them together, once). The text after a change is the text before the next one; after the last
 * change, the text of now.
 */
function record(): string[] {
  const said: string[] = [];
  const before = (change: MutationRecord): string =>
    change.type === 'characterData'
      ? (change.oldValue ?? '')
      : Array.from(change.removedNodes, (node) => node.textContent ?? '').join('');
  const observer = new MutationObserver((changes) => {
    changes.forEach((_, i) => said.push(i + 1 < changes.length ? before(changes[i + 1]!) : (region().textContent ?? '')));
  });
  observer.observe(region(), { childList: true, characterData: true, characterDataOldValue: true, subtree: true });
  return said;
}
const click = (name: string) => act(() => screen.getByRole('button', { name }).click());
const search = () => {
  click('Type');
  click('Search');
};
/** The observer reports in a microtask. */
const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

describe('ListReportTable announcements with pagination', () => {
  it('page change announced once, server-side: nothing at the click nor while loading, "Page 2 of 3" when the rows arrive', async () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    expect(region().textContent).toBe('');
    const said = record();
    click('Next page');
    expect(lastQuery?.page).toBe(2);
    expect(region().textContent).toBe('');
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} status="loading" />);
    expect(region().textContent).toBe('');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    expect(region().textContent).toBe('Page 2 of 3');
    // A render with nothing new says nothing again.
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    await flush();
    expect(said).toEqual(['Page 2 of 3']);
  });

  it('an unknown total: "Page 2"', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={null} hasNextPage />);
    click('Next page');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={null} hasNextPage />);
    expect(region().textContent).toBe('Page 2');
  });

  it('page change announced once, client-side: the data follows the click', async () => {
    render(<ClientHost />);
    const said = record();
    click('Page 3');
    expect(region().textContent).toBe('Page 3 of 3');
    await flush();
    expect(said).toEqual(['Page 3 of 3']);
  });

  it('a sort gesture on another page announces the result count only, once, when the rows arrive', async () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    click('Next page');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    const said = record();
    await userEvent.click(screen.getByRole('button', { name: 'Name' }));
    expect(lastQuery?.page).toBe(1);
    expect(lastQuery?.sort).toEqual({ columnId: 'name', direction: 'asc' });
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} status="loading" />);
    rerender(<ServerHost rows={[...PAGES[0]!].reverse()} rowCount={60} />);
    await flush();
    expect(said).toEqual(['60 results']);
  });

  it('same result announced again: two searches with no result, each completed request is read', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    search();
    rerender(<ServerHost rows={[]} rowCount={0} />);
    const first = region().textContent;
    expect(first).toBe('No results for the current filters');
    search();
    rerender(<ServerHost rows={[]} rowCount={0} status="loading" />);
    expect(region().textContent).toBe(first);
    rerender(<ServerHost rows={[]} rowCount={0} />);
    expect(region().textContent).not.toBe(first);
    expect(region().textContent?.trim()).toBe(first);
  });

  it('same result announced again: two searches with the same count', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    search();
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    const first = region().textContent;
    expect(first).toBe('60 results');
    search();
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    expect(region().textContent).not.toBe(first);
    expect(region().textContent?.trim()).toBe('60 results');
    // A third time: the text changes again (back without the trailing space).
    search();
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    expect(region().textContent).toBe('60 results');
  });

  it('same result announced again: two pages with the same range length', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={75} />);
    click('Next page');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={75} />);
    expect(region().textContent).toBe('Page 2 of 3');
    click('Next page');
    rerender(<ServerHost rows={ALL.slice(50, 60).concat(ALL.slice(0, 15))} rowCount={75} />);
    expect(region().textContent).toBe('Page 3 of 3');
  });

  it('an empty `rows` built again for the same query (`data?.rows ?? []`) is not a new answer', async () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    click('Toggle filter');
    rerender(<ServerHost rows={[]} rowCount={0} />);
    const said = record();
    rerender(<ServerHost rows={[]} rowCount={0} />);
    rerender(<ServerHost rows={[]} rowCount={0} />);
    await flush();
    expect(said).toEqual([]);
  });

  it('loading and error are announced; the data after them too', () => {
    const { rerender } = render(<ServerHost rows={[]} status="loading" />);
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    expect(region().textContent).toBe('60 results');
    click('Next page');
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} status="error" />);
    expect(region().textContent).toBe('Unable to load data');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    expect(region().textContent).toBe('Page 2 of 3');
  });

  it('one live region only', () => {
    render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    expect(within(document.body).getAllByText((_, el) => el?.getAttribute('aria-live') === 'polite')).toHaveLength(1);
  });

  describe('a narrowing gesture on page 2 announces the result count, not the page', () => {
    async function onPage2() {
      const view = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
      click('Next page');
      view.rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
      expect(region().textContent).toBe('Page 2 of 3');
      return view;
    }

    it('a filter', async () => {
      const { rerender } = await onPage2();
      click('Toggle filter');
      expect(lastQuery?.page).toBe(1);
      rerender(<ServerHost rows={PAGES[2]!} rowCount={10} />);
      expect(region().textContent).toBe('10 results');
    });

    it('a search', async () => {
      const { rerender } = await onPage2();
      search();
      expect(lastQuery?.page).toBe(1);
      rerender(<ServerHost rows={PAGES[2]!} rowCount={10} />);
      expect(region().textContent).toBe('10 results');
    });

    it('the other direction of the same sort', async () => {
      const { rerender } = await onPage2();
      await userEvent.click(screen.getByRole('button', { name: 'Name' }));
      rerender(<ServerHost rows={PAGES[0]!} rowCount={60} />);
      click('Next page');
      rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
      expect(region().textContent).toBe('Page 2 of 3');
      await userEvent.click(screen.getByRole('button', { name: 'Name' }));
      expect(lastQuery?.sort).toEqual({ columnId: 'name', direction: 'desc' });
      rerender(<ServerHost rows={[...PAGES[0]!].reverse()} rowCount={60} />);
      expect(region().textContent).toBe('60 results');
    });

    it('another column in the same direction', async () => {
      const { rerender } = await onPage2();
      await userEvent.click(screen.getByRole('button', { name: 'Name' }));
      rerender(<ServerHost rows={PAGES[0]!} rowCount={60} />);
      click('Next page');
      rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
      expect(region().textContent).toBe('Page 2 of 3');
      await userEvent.click(screen.getByRole('button', { name: 'Code' }));
      expect(lastQuery?.sort).toEqual({ columnId: 'code', direction: 'asc' });
      rerender(<ServerHost rows={[...PAGES[0]!].reverse()} rowCount={60} />);
      expect(region().textContent).toBe('60 results');
    });

    it('a new page size', async () => {
      const { rerender } = await onPage2();
      rerender(<ServerHost rows={PAGES[1]!} rowCount={60} pageSize={50} />);
      rerender(<ServerHost rows={ALL.slice(0, 50)} rowCount={60} pageSize={50} />);
      expect(lastQuery?.page).toBe(1);
      expect(region().textContent).toBe('60 results');
    });

    it('a filter, an error, then Retry: still the result count', async () => {
      const { rerender } = await onPage2();
      click('Toggle filter');
      rerender(<ServerHost rows={PAGES[1]!} rowCount={60} status="error" />);
      expect(region().textContent).toBe('Unable to load data');
      rerender(<ServerHost rows={PAGES[2]!} rowCount={10} />);
      expect(region().textContent).toBe('10 results');
    });
  });

  it('the same query fetched again (a refresh) is announced again, with the count', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    click('Search');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} />);
    expect(region().textContent).toBe('60 results');
    rerender(<ServerHost rows={PAGES[1]!} rowCount={60} status="loading" />);
    rerender(<ServerHost rows={[...PAGES[1]!]} rowCount={60} />);
    expect(region().textContent).toBe('60 results\u00a0');
  });

  it('an unknown total on its last page announces the rows up to it', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={null} hasNextPage />);
    search();
    rerender(<ServerHost rows={PAGES[2]!} rowCount={null} hasNextPage={false} />);
    expect(region().textContent).toBe('10 results');
    search();
    rerender(<ServerHost rows={PAGES[0]!} rowCount={null} hasNextPage />);
    expect(region().textContent).toBe('Page 1');
  });

  it('an error rendered again with a new empty `rows` is announced once', async () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    const said = record();
    rerender(<ServerHost rows={[]} rowCount={60} status="error" />);
    rerender(<ServerHost rows={[]} rowCount={60} status="error" />);
    rerender(<ServerHost rows={[]} rowCount={60} status="error" />);
    await flush();
    expect(said).toEqual(['Unable to load data']);
  });

  it('Retry that fails again is announced again (the same rows kept on screen)', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} status="error" />);
    expect(region().textContent).toBe('Unable to load data');
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} status="loading" />);
    expect(region().textContent).toBe('Unable to load data');
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} status="error" />);
    expect(region().textContent).toBe('Unable to load data\u00a0');
  });

  it('a reload of the same rows (status back to ready) is announced again', () => {
    const { rerender } = render(<ServerHost rows={PAGES[0]!} rowCount={60} status="loading" />);
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    expect(region().textContent).toBe('60 results');
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} status="loading" />);
    rerender(<ServerHost rows={PAGES[0]!} rowCount={60} />);
    expect(region().textContent).toBe('60 results\u00a0');
  });

  describe('an error that stays on screen through other renders', () => {
    it('client-side, a page click in error: the error once, and the table stays mounted', async () => {
      const { rerender } = render(<ClientHost status="error" />);
      const said = record();
      click('Next page');
      expect(region().textContent).toBe('Unable to load data');
      for (const tick of [1, 2, 3]) rerender(<ClientHost status="error" tick={tick} />);
      await flush();
      expect(said).toEqual(['Unable to load data']);
    });

    it('client-side in a ListReport, a page click in error: no render loop', () => {
      function Report() {
        const table = useListReport<Item>({ rows: ALL, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', paginated: true, pageSize: 25 });
        return <ListReport title="Items" table={table} status="error" />;
      }
      render(<Report />);
      click('Next page');
      expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
      expect(region().textContent).toBe('Unable to load data');
    });

    it('client-side, a second gesture in error says the error again', () => {
      render(<ClientHost status="error" />);
      click('Next page');
      expect(region().textContent).toBe('Unable to load data');
      click('Next page');
      expect(region().textContent).toBe('Unable to load data\u00a0');
    });

    it('server-side, an error after a page change with `data?.rows ?? []`: once, also while the user types', async () => {
      const { rerender } = render(<InlineHost data={{ rows: PAGES[0]! }} status="ready" />);
      click('Next page');
      rerender(<InlineHost status="loading" />);
      const said = record();
      rerender(<InlineHost status="error" />);
      await userEvent.type(screen.getByLabelText('Draft'), 'abc');
      rerender(<InlineHost status="error" />);
      await flush();
      expect(said).toEqual(['Unable to load data']);
    });

    it('server-side, the data after that error: the page, from the data announced before the error', () => {
      const { rerender } = render(<InlineHost data={{ rows: PAGES[0]! }} status="ready" />);
      click('Next page');
      rerender(<InlineHost status="loading" />);
      rerender(<InlineHost status="error" />);
      rerender(<InlineHost data={{ rows: PAGES[1]! }} status="ready" />);
      expect(region().textContent).toBe('Page 2 of 3');
    });
  });

  it('client-side: rows removed with the same query announce the new count', () => {
    const { rerender } = render(<ClientHost />);
    rerender(<ClientHost rows={ALL.slice(1)} />);
    expect(region().textContent).toBe('59 results');
  });
});
