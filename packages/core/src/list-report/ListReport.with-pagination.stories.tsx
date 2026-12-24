// The file name keeps these stories after those of ListReport.stories.tsx and before the use-case files of the same
// title (ListReportColumnExamples, ListReportShowcase): the index follows the file names, and the use cases go last
// on the Docs page (e2e/docs-use-cases.spec.ts).
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { makeRecords, type DemoRecord } from '../internal/demo-data';
import { pickFilter } from '../internal/story-filter';
import { ListReport } from './ListReport';
import { COLUMNS, FILTERS, PAGE, SEARCH_WORD } from './ListReport.stories-data';
import type { ListReportFilter, ListReportQuery, ListReportSort } from './types';
import { useListReport } from './use-list-report';

// --- Shared ------------------------------------------------------------------------------------

interface PaginationArgs {
  /** `useListReport({ pageSize })`. */
  pageSize: 10 | 25 | 50;
  onPageChange: (page: number) => void;
  onSortChange: (sort: ListReportSort) => void;
  /** Server-side only: the server sends its row count (`rowCount`), or `null` and "has next page". */
  rowCountKnown?: boolean;
  /** `useListReport({ selectable })`: the selection is kept by id across pages. */
  selectable?: boolean;
  onSelectedIdsChange?: (ids: ReadonlySet<string>) => void;
}

const pageSizeControl = { control: 'select', options: [10, 25, 50], description: 'An option of the hook: `useListReport({ pageSize })`.' } as const;
const hookCallback = (name: string) => ({ control: false, description: `An option of the hook: \`useListReport({ ${name} })\`.` }) as const;
const selectableControl = { control: 'boolean', description: 'An option of the hook: `useListReport({ selectable })`.' } as const;

/** The report fills what is left of the page under the Demo bar: one scroller, the pagination row at its foot. */
const FRAME: CSSProperties = { width: 1100, maxWidth: '100%', flex: '1 1 0', minHeight: 0 };
const DEMO_BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 8, border: '1px dashed #a7b4c2', fontSize: 14,
};

const rowsOf = (canvas: ReturnType<typeof within>) => within(canvas.getByRole('table', { name: 'Records' })).getAllByRole('row').slice(1);
const range = (canvasElement: HTMLElement) => canvasElement.querySelector('[data-rop-range]')?.textContent;
const pager = (canvas: ReturnType<typeof within>) => canvas.getByRole('navigation', { name: 'Pagination Records' });
const selectionText = (canvasElement: HTMLElement) => canvasElement.querySelector('[data-rop-selection-count]')?.textContent;
const code = (n: number) => `REC-${String(n).padStart(5, '0')}`;

/**
 * The selection across pages, from page 1 (`arrived` waits for the rows of a page): two rows on page 1, one on page 2,
 * the bar says the two on another page and the Actions panel has the three ids; back on page 1 the two are still checked.
 */
async function selectAcrossPages(canvasElement: HTMLElement, args: PaginationArgs, arrived: () => Promise<unknown>) {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole('checkbox', { name: `Select ${code(1)}` }));
  await userEvent.click(canvas.getByRole('checkbox', { name: `Select ${code(2)}` }));
  await expect(selectionText(canvasElement)).toBe('2 selected');
  await userEvent.click(within(pager(canvas)).getByRole('button', { name: 'Next page' }));
  await arrived();
  await expect(rowsOf(canvas)[0]).toHaveTextContent(code(args.pageSize + 1));
  await userEvent.click(canvas.getByRole('checkbox', { name: `Select ${code(args.pageSize + 1)}` }));
  await expect(selectionText(canvasElement)).toBe('3 selected (2 on other pages)');
  await expect(args.onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['rec-1', 'rec-2', `rec-${args.pageSize + 1}`]));
  // The header checkbox is the page's: one of its rows is selected.
  await expect(canvas.getByRole('checkbox', { name: 'Select all rows on this page' })).toBePartiallyChecked();
  await userEvent.click(within(pager(canvas)).getByRole('button', { name: 'Previous page' }));
  await arrived();
  await expect(canvas.getByRole('checkbox', { name: `Select ${code(1)}` })).toBeChecked();
  await expect(canvas.getByRole('checkbox', { name: `Select ${code(2)}` })).toBeChecked();
  await expect(selectionText(canvasElement)).toBe('3 selected (1 on other pages)');
}

// --- Client-side -------------------------------------------------------------------------------

const CLIENT_RECORDS = makeRecords(10_000);

function ClientDemo({ pageSize, onPageChange, onSortChange, selectable = false, onSelectedIdsChange, defaultPage }: PaginationArgs & { defaultPage?: number }) {
  const table = useListReport<DemoRecord>({
    rows: CLIENT_RECORDS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: FILTERS,
    locale: 'en-US',
    paginated: true,
    pageSize,
    defaultPage,
    onPageChange,
    onSortChange,
    selectable,
    onSelectedIdsChange,
  });
  return (
    <div style={PAGE}>
      <div style={FRAME}>
        <ListReport title="Records" table={table} filtersLabel="Filters" searchLabel="Search" />
      </div>
    </div>
  );
}

const clientMeta = {
  argTypes: {
    pageSize: pageSizeControl,
    onPageChange: hookCallback('onPageChange'),
    onSortChange: hookCallback('onSortChange'),
    selectable: selectableControl,
    onSelectedIdsChange: hookCallback('onSelectedIdsChange'),
    rowCountKnown: { control: false, table: { disable: true } },
  },
  args: { pageSize: 25, selectable: false, onPageChange: fn(), onSortChange: fn(), onSelectedIdsChange: fn() },
} satisfies Partial<StoryObj<PaginationArgs>>;

/**
 * Client-side pagination: 10,000 records already in the browser. `useListReport({ paginated: true })` filters,
 * searches and sorts every one of them, then shows one page: the table holds `pageSize` rows, and the row under it
 * gives the range ("51–75 of 10,000") and the `Pagination`. A sort, filter or search gesture goes back to page 1.
 * The selection is kept by id across pages: the header checkbox selects or clears the rows of the page, and the bar
 * says how many selected rows are on other pages. The play function selects two rows on page 1 and one on page 2 and
 * checks the bar and `onSelectedIdsChange`, then sorts by "Amount", goes to page 3 and checks that the rows are the
 * third page of the sorted records, then searches and checks page 1 and the range.
 */
export const ClientSidePagination: StoryObj<PaginationArgs> = {
  name: 'Client-side pagination',
  ...clientMeta,
  args: { ...clientMeta.args, selectable: true },
  render: (args) => <ClientDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const size = args.pageSize;
    if (args.selectable) await selectAcrossPages(canvasElement, args, async () => {});
    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(args.onSortChange).toHaveBeenLastCalledWith({ columnId: 'amount', direction: 'desc' });
    await userEvent.click(within(pager(canvas)).getByRole('button', { name: 'Page 3' }));
    await expect(args.onPageChange).toHaveBeenLastCalledWith(3);
    const sorted = [...CLIENT_RECORDS].sort((a, b) => b.amountMinor - a.amountMinor);
    const third = sorted.slice(2 * size, 3 * size);
    await expect(rowsOf(canvas)).toHaveLength(size);
    await expect(rowsOf(canvas)[0]).toHaveTextContent(third[0]!.code);
    await expect(rowsOf(canvas).at(-1)).toHaveTextContent(third.at(-1)!.code);
    await expect(range(canvasElement)).toBe(`${2 * size + 1}–${3 * size} of 10,000`);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page');

    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search' }), `${SEARCH_WORD}{Enter}`, { delay: null });
    await expect(args.onPageChange).toHaveBeenLastCalledWith(1);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    const found = sorted.filter((r) => `${r.code} ${r.name} ${r.ownerName}`.toLowerCase().includes(SEARCH_WORD.toLowerCase()));
    await expect(range(canvasElement)).toBe(`1–${Math.min(size, found.length)} of ${found.length.toLocaleString('en-US')}`);
    await expect(rowsOf(canvas)[0]).toHaveTextContent(found[0]!.code);
  },
};

/** Visual state: the first page, as it opens. */
export const ClientSidePaginationData: StoryObj<PaginationArgs> = {
  name: 'Client-side pagination: data',
  tags: ['internal'],
  ...clientMeta,
  render: (args) => <ClientDemo {...args} />,
};

/** Visual state: the last page, "9,976–10,000 of 10,000", Next disabled. */
export const ClientSidePaginationLastPage: StoryObj<PaginationArgs> = {
  name: 'Client-side pagination: last page',
  tags: ['internal'],
  ...clientMeta,
  render: (args) => <ClientDemo {...args} defaultPage={10_000 / args.pageSize} />,
  play: async ({ canvasElement }) => {
    await expect(within(pager(within(canvasElement))).getByRole('button', { name: 'Next page' })).toBeDisabled();
  },
};

// --- Server-side -------------------------------------------------------------------------------

/** Pills of a server-side list: no `predicate`, the server filters. */
const SERVER_FILTERS: ListReportFilter<DemoRecord>[] = FILTERS.map(({ id, label }) => ({ id, label }));
const SERVER_RECORDS = makeRecords(1_000);
const NO_RECORDS: readonly DemoRecord[] = [];

interface ServerPage {
  rows: readonly DemoRecord[];
  rowCount: number | null;
  hasNextPage: boolean;
}

/** The simulated server: filters, searches and sorts all its records (ties by id: a stable order), then one page. */
function servePage(query: ListReportQuery, records: readonly DemoRecord[], rowCountKnown: boolean): ServerPage {
  const status = FILTERS.find((f) => f.id === query.filter)?.predicate;
  const terms = query.searchQuery.toLowerCase().split(' ').filter(Boolean);
  const found = records.filter((r) => (!status || status(r)) && terms.every((t) => `${r.code} ${r.name} ${r.ownerName}`.toLowerCase().includes(t)));
  const column = COLUMNS.find((c) => c.id === query.sort?.columnId);
  if (column?.accessor) {
    const sign = query.sort?.direction === 'desc' ? -1 : 1;
    const value = (r: DemoRecord) => column.accessor?.(r) as string | number;
    found.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en')) * sign || a.id.localeCompare(b.id);
    });
  }
  const size = query.pageSize ?? found.length;
  const end = query.offset + size;
  return { rows: found.slice(query.offset, end), rowCount: rowCountKnown ? found.length : null, hasNextPage: end < found.length };
}

/** What only the fixtures change. */
interface ServerFixture {
  records?: readonly DemoRecord[];
  /** Latency of each request, in ms, from its query (`Infinity`: never answers); default the Demo bar's. */
  latencyOf?: (query: ListReportQuery) => number;
  /** Every request fails. */
  failing?: boolean;
  defaultPage?: number;
  defaultSearchQuery?: string;
  /** No Demo bar (the visual states). */
  bare?: boolean;
  /** No height: the report lives in the flow of the page, which scrolls. */
  flow?: boolean;
}

function ServerDemo({
  pageSize, onPageChange, onSortChange, rowCountKnown = true, selectable = false, onSelectedIdsChange,
  records = SERVER_RECORDS, latencyOf, failing = false, defaultPage, defaultSearchQuery, bare = false, flow = false,
}: PaginationArgs & ServerFixture) {
  const [latency, setLatency] = useState(500);
  const [fail, setFail] = useState(failing);
  const latest = useRef({ latency, fail, latencyOf });
  latest.current = { latency, fail, latencyOf };
  // The answer keeps the query it answers: until it is the current one the report is loading, with the previous rows.
  const [response, setResponse] = useState<{ query: ListReportQuery | null; page: ServerPage | null; failed: boolean }>({ query: null, page: null, failed: false });
  const [requests, setRequests] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const table = useListReport<DemoRecord>({
    rows: response.page?.rows ?? NO_RECORDS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: SERVER_FILTERS,
    locale: 'en-US',
    manualPagination: true,
    pageSize,
    defaultPage,
    defaultSearchQuery,
    rowCount: response.page?.rowCount,
    hasNextPage: response.page?.hasNextPage,
    onPageChange,
    onSortChange,
    selectable,
    onSelectedIdsChange,
  });
  const { query } = table;
  const current = useRef(query);
  current.current = query;
  useEffect(() => {
    setRequests((n) => n + 1);
    const { latency: wait, fail: fails, latencyOf: of } = latest.current;
    const ms = of ? of(query) : wait;
    if (ms === Infinity) return undefined;
    // The last request wins: an answer that comes back after a newer request was sent is dropped, whatever the order
    // the server answers in (with `fetch`, abort it in the cleanup instead).
    const timer = setTimeout(() => {
      if (current.current !== query) return;
      setResponse((prev) => (fails ? { query, page: prev.page, failed: true } : { query, page: servePage(query, records, rowCountKnown), failed: false }));
    }, ms);
    return () => {
      if (!of) clearTimeout(timer);
    };
  }, [query, records, rowCountKnown, attempt]);
  const status = response.query !== query ? 'loading' : response.failed ? 'error' : 'ready';
  return (
    <div style={flow ? { ...PAGE, height: 'auto' } : PAGE}>
      {bare ? null : (
        <div role="group" aria-label="Demo" style={DEMO_BAR}>
          <span>Demo</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            Server latency
            <select value={latency} onChange={(event) => setLatency(Number(event.target.value))}>
              <option value={100}>0.1 s</option>
              <option value={500}>0.5 s</option>
              <option value={2000}>2 s</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={fail} onChange={(event) => setFail(event.target.checked)} />
            Fail requests
          </label>
          <span data-testid="server-requests">Requests: {requests}</span>
          <code data-testid="server-query" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
            {JSON.stringify(query)}
          </code>
        </div>
      )}
      <div style={flow ? { width: 1100, maxWidth: '100%' } : FRAME}>
        <ListReport
          title="Records"
          table={table}
          status={status}
          onRetry={() => {
            setResponse((prev) => ({ ...prev, query: null }));
            setAttempt((n) => n + 1);
          }}
          filtersLabel="Filters"
          searchLabel="Search"
        />
      </div>
      {flow ? <div aria-hidden style={{ flex: 'none', height: 1200 }} /> : null}
    </div>
  );
}

const serverMeta = {
  argTypes: {
    pageSize: pageSizeControl,
    rowCountKnown: { control: 'boolean', description: 'Whether the simulated server sends its row count (`rowCount`), or `null` and `hasNextPage`.' },
    onPageChange: hookCallback('onPageChange'),
    onSortChange: hookCallback('onSortChange'),
    selectable: selectableControl,
    onSelectedIdsChange: hookCallback('onSelectedIdsChange'),
  },
  args: { pageSize: 25, rowCountKnown: true, selectable: false, onPageChange: fn(), onSortChange: fn(), onSelectedIdsChange: fn() },
} satisfies Partial<StoryObj<PaginationArgs>>;

const answered = (canvasElement: HTMLElement) =>
  waitFor(() => expect(within(canvasElement).getByRole('table', { name: 'Records' }).parentElement).not.toHaveAttribute('aria-busy'), { timeout: 5000 });

/**
 * Server-side pagination: a simulated server of 1,000 records answers one page at a time. The request is
 * `table.query` (`page`, `pageSize`, `offset`, sort, pill, search); the answer is the rows of the page and the row
 * count (`rowCount`; with `rowCountKnown` off, `null` and `hasNextPage`). While a page loads the previous rows stay,
 * marked busy, and the pagination row does not move; the live region says "Page 3 of 40" when the rows arrive. An
 * answer that comes back after a newer request was sent is dropped: the last request wins. The Demo bar sets the
 * latency, makes the requests fail (the error state, with Retry) and shows the requests. The selection is kept by id
 * across pages: `selectedIds` holds the ids of every page (what a server-side bulk action sends), the header checkbox
 * selects or clears the rows of the page, and the bar says how many selected rows are on other pages. The play
 * function selects two rows on page 1 and one on page 2 and checks the bar and `onSelectedIdsChange`, then sorts by
 * "Amount", goes to page 3 and checks the range, the rows and `aria-current`, then picks a pill and checks page 1.
 */
export const ServerSidePagination: StoryObj<PaginationArgs> = {
  name: 'Server-side pagination',
  ...serverMeta,
  args: { ...serverMeta.args, selectable: true },
  render: (args) => <ServerDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const size = args.pageSize;
    const known = args.rowCountKnown !== false;
    await userEvent.selectOptions(canvas.getByLabelText('Server latency'), '100');
    await answered(canvasElement);
    if (args.selectable) await selectAcrossPages(canvasElement, args, () => answered(canvasElement));
    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(args.onSortChange).toHaveBeenLastCalledWith({ columnId: 'amount', direction: 'desc' });
    await answered(canvasElement);
    await userEvent.click(within(pager(canvas)).getByRole('button', { name: known ? 'Page 3' : 'Next page' }));
    if (!known) {
      await answered(canvasElement);
      await userEvent.click(within(pager(canvas)).getByRole('button', { name: 'Next page' }));
    }
    await expect(args.onPageChange).toHaveBeenLastCalledWith(3);
    await answered(canvasElement);
    const sort: ListReportSort = { columnId: 'amount', direction: 'desc' };
    const third = servePage({ page: 3, pageSize: size, offset: 2 * size, sort, filter: 'all', searchQuery: '' }, SERVER_RECORDS, true);
    await expect(range(canvasElement)).toBe(`${2 * size + 1}–${3 * size} of ${known ? '1,000' : `more than ${3 * size}`}`);
    await expect(rowsOf(canvas)[0]).toHaveTextContent(third.rows[0]!.code);
    await expect(rowsOf(canvas)).toHaveLength(size);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page');

    await pickFilter(canvas, 'Pending');
    await expect(args.onPageChange).toHaveBeenLastCalledWith(1);
    await answered(canvasElement);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    const pending = servePage({ page: 1, pageSize: size, offset: 0, sort, filter: 'pending', searchQuery: '' }, SERVER_RECORDS, true);
    await expect(rowsOf(canvas)[0]).toHaveTextContent(pending.rows[0]!.code);
    await expect(range(canvasElement)).toMatch(/^1–\d+ of /);
  },
};

const fixture = (extra: ServerFixture, tags: string[] = ['internal']): StoryObj<PaginationArgs> => ({
  ...serverMeta,
  tags,
  render: (args) => <ServerDemo {...args} {...extra} />,
});
const instant = () => 0;
const never = () => Infinity;
const SHORT_RECORDS = makeRecords(60);

/** Fixture of the e2e suite: `ServerSidePagination` without the play function (and without the selection: `selectable` is an arg). */
export const ServerSidePaginationNoPlay = fixture({});
/** Fixture of the e2e suite: 60 records (pages of 25, 25 and 10), answered in 0.1 s. */
export const ServerSidePaginationShortNoPlay = fixture({ records: SHORT_RECORDS, latencyOf: () => 100 });
/** Fixture of the e2e suite: the same in the flow of a taller page (no height: the page scrolls). */
export const ServerSidePaginationFlowNoPlay = { ...fixture({ records: SHORT_RECORDS, latencyOf: () => 100, flow: true }), parameters: { docsLazyHeight: '2647px' } };
/** Fixture of the e2e suite: in the flow of a taller page, the first load fails. */
export const ServerSidePaginationFlowErrorNoPlay = { ...fixture({ latencyOf: instant, failing: true, flow: true }), parameters: { docsLazyHeight: '2647px' } };
/** Fixture of the e2e suite: the answer for page 2 takes 1.5 s, the others 0.1 s, and none is cancelled. */
export const ServerSidePaginationRacesNoPlay = fixture({ latencyOf: (q) => (q.page === 2 ? 1500 : 100) });
/** Fixture of the e2e suite: a search that the server finds nothing for. */
export const ServerSidePaginationNoResultsNoPlay = fixture({ latencyOf: instant, defaultSearchQuery: 'nothing-matches', bare: true });

/** Visual state: the first page. */
export const ServerSidePaginationData = { ...fixture({ latencyOf: instant, bare: true }, ['internal']), name: 'Server-side pagination: data' };
/** Visual state: the first load, before any answer (skeleton rows, controls disabled). */
export const ServerSidePaginationLoading = { ...fixture({ latencyOf: never, bare: true }, ['internal']), name: 'Server-side pagination: loading' };
/** Visual state: a server with no record ("No data", nothing to page). */
export const ServerSidePaginationEmpty = { ...fixture({ records: [], latencyOf: instant, bare: true }, ['internal']), name: 'Server-side pagination: empty' };
/** Visual state: the request failed (the error strip with Retry, the control still usable). */
export const ServerSidePaginationError = { ...fixture({ latencyOf: instant, failing: true, defaultPage: 2, bare: true }, ['internal']), name: 'Server-side pagination: error' };
/** Visual state: the last page, "976–1,000 of 1,000". */
export const ServerSidePaginationLastPage = {
  ...serverMeta,
  name: 'Server-side pagination: last page',
  tags: ['internal'],
  render: (args) => <ServerDemo {...args} latencyOf={instant} defaultPage={1_000 / args.pageSize} bare />,
} satisfies StoryObj<PaginationArgs>;

const meta: Meta<PaginationArgs> = {
  title: 'Floorplans/List Report',
  parameters: { layout: 'fullscreen', docsLazyMount: true, docsLazyHeight: '100dvh' },
};

export default meta;
