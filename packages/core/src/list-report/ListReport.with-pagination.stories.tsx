// The file name keeps these stories after those of ListReport.stories.tsx and before the use-case files of the same
// title (ListReportColumnExamples, ListReportShowcase): the index follows the file names, and the use cases go last
// on the Docs page (e2e/docs-use-cases.spec.ts).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import { DescriptionList, DescriptionListItem } from '../description-list/DescriptionList';
import { RECORD_CATEGORY_LABEL, RECORD_STATUS_LABEL, RECORD_STATUS_TONE, formatDate, formatMoney, makeRecords, type DemoRecord } from '../internal/demo-data';
import { pickFilter } from '../internal/story-filter';
import { ListReport } from './ListReport';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { StatusBadge } from '../status-badge/StatusBadge';
import { COLUMNS, FILTERS, PAGE, SEARCH_WORD, SORTABLE } from './ListReport.stories-data';
import type { ListReportColumn, ListReportFilter, ListReportQuery, ListReportSort } from './types';
import { useListReport } from './use-list-report';
import { useListReportScrollRestoration } from './use-list-report-scroll-restoration';
import { useListReportUrlState } from './use-list-report-url-state';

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
  tags: ['internal', 'visual'],
  ...clientMeta,
  render: (args) => <ClientDemo {...args} />,
};

/** Visual state: the last page, "9,976–10,000 of 10,000", Next disabled. */
export const ClientSidePaginationLastPage: StoryObj<PaginationArgs> = {
  name: 'Client-side pagination: last page',
  tags: ['internal', 'visual'],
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
  const found = results(query, records);
  const size = query.pageSize ?? found.length;
  const end = query.offset + size;
  return { rows: found.slice(query.offset, end), rowCount: rowCountKnown ? found.length : null, hasNextPage: end < found.length };
}

/** Every record of the query (pill, search, sort), in the server's stable order: the page is not applied. */
function results(query: ListReportQuery, records: readonly DemoRecord[]): DemoRecord[] {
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
  return found;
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
 * marked busy, and the pagination row does not move; the live region says "Page 3 of 40" when the rows arrive
 * (and, before it, "Loading…" when the answer takes more than 1 second). An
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

// Storybook reads the tags from the source, without running it: they are written on each story, never set in here.
const fixture = (extra: ServerFixture): StoryObj<PaginationArgs> => ({
  ...serverMeta,
  render: (args) => <ServerDemo {...args} {...extra} />,
});
const instant = () => 0;
const never = () => Infinity;
const SHORT_RECORDS = makeRecords(60);

/** Fixture of the e2e suite: `ServerSidePagination` without the play function (and without the selection: `selectable` is an arg). */
export const ServerSidePaginationNoPlay = { ...fixture({}), tags: ['internal'] };
/** Fixture of the e2e suite: 60 records (pages of 25, 25 and 10), answered in 0.1 s. */
export const ServerSidePaginationShortNoPlay = { ...fixture({ records: SHORT_RECORDS, latencyOf: () => 100 }), tags: ['internal'] };
/** Fixture of the e2e suite: the same in the flow of a taller page (no height: the page scrolls). */
export const ServerSidePaginationFlowNoPlay = { ...fixture({ records: SHORT_RECORDS, latencyOf: () => 100, flow: true }), tags: ['internal'], parameters: { docsLazyHeight: '2647px' } };
/** Fixture of the e2e suite: in the flow of a taller page, the first load fails. */
export const ServerSidePaginationFlowErrorNoPlay = { ...fixture({ latencyOf: instant, failing: true, flow: true }), tags: ['internal'], parameters: { docsLazyHeight: '2647px' } };
/** Fixture of the e2e suite: the answer for page 2 takes 1.5 s, the others 0.1 s, and none is cancelled. */
export const ServerSidePaginationRacesNoPlay = { ...fixture({ latencyOf: (q) => (q.page === 2 ? 1500 : 100) }), tags: ['internal'] };
/** Fixture of the e2e suite: a search that the server finds nothing for. */
export const ServerSidePaginationNoResultsNoPlay = { ...fixture({ latencyOf: instant, defaultSearchQuery: 'nothing-matches', bare: true }), tags: ['internal'] };

/** The visual states have no Demo bar, and are photographed once the simulated server has answered. */
const settled: StoryObj<PaginationArgs>['play'] = ({ canvasElement }) => answered(canvasElement);

/** Visual state: the first page. */
export const ServerSidePaginationData = { ...fixture({ latencyOf: instant, bare: true }), tags: ['internal', 'visual'], name: 'Server-side pagination: data', play: settled };
/** Visual state: the first load, before any answer (skeleton rows, controls disabled). */
export const ServerSidePaginationLoading = { ...fixture({ latencyOf: never, bare: true }), tags: ['internal', 'visual'], name: 'Server-side pagination: loading' };
/** Visual state: a server with no record ("No data", nothing to page). */
export const ServerSidePaginationEmpty = { ...fixture({ records: [], latencyOf: instant, bare: true }), tags: ['internal', 'visual'], name: 'Server-side pagination: empty', play: settled };
/** Visual state: the request failed (the error strip with Retry, the control still usable). */
export const ServerSidePaginationError = { ...fixture({ latencyOf: instant, failing: true, defaultPage: 2, bare: true }), tags: ['internal', 'visual'], name: 'Server-side pagination: error', play: settled };
/** Visual state: the last page, "976–1,000 of 1,000". */
export const ServerSidePaginationLastPage = {
  ...serverMeta,
  name: 'Server-side pagination: last page',
  tags: ['internal', 'visual'],
  render: (args) => <ServerDemo {...args} latencyOf={instant} defaultPage={1_000 / args.pageSize} bare />,
  play: settled,
} satisfies StoryObj<PaginationArgs>;

// --- Server-side, unknown total: cursor (keyset) paging -------------------------------------------

/**
 * The simulated cursor (keyset) server: no offset and no total. `after` is the key of the last row the client has
 * (`null`: the first page), `limit` the page size. It sends the rows after that key in its stable order (the sort
 * value, then the id), one more than asked: the extra row only says that a next page exists. An unknown key is an
 * error, as on a real API.
 */
function serveAfter(query: ListReportQuery, after: string | null, limit: number, records: readonly DemoRecord[]): readonly DemoRecord[] {
  const found = results(query, records);
  const start = after === null ? 0 : found.findIndex((r) => r.id === after) + 1;
  if (start === 0 && after !== null) throw new Error(`Unknown cursor ${after}`);
  return found.slice(start, start + limit + 1);
}

/** An answer as the report takes it: the page's rows, and the cursor the next page starts after (`null`: none). */
interface CursorPage {
  rows: readonly DemoRecord[];
  nextCursor: string | null;
}

/** The answer of `limit + 1` rows as a page: `limit` rows, and a next cursor only when the extra row came. */
function cursorPage(answer: readonly DemoRecord[], limit: number): CursorPage {
  const rows = answer.slice(0, limit);
  return { rows, nextCursor: answer.length > limit ? (rows.at(-1)?.id ?? null) : null };
}

/** The page → cursor map of a cursor API: page 1 starts at `null`, and each answer gives the cursor of the page after it. */
type Cursors = ReadonlyMap<number, string | null>;
const FIRST_PAGE: Cursors = new Map([[1, null]]);
/** What a map holds: `1 → start, 2 → rec-25, …` (the Demo bar, and what the play function reads). */
const cursorsText = (cursors: Cursors) => [...cursors].map(([page, after]) => `${page} → ${after ?? 'start'}`).join(', ');
/** The cursors belong to one result: the sort, the pill, the search and the page size (not the page). */
const scopeOf = (query: ListReportQuery) => JSON.stringify([query.sort, query.filter, query.searchQuery, query.pageSize]);

type CursorFixture = Pick<ServerFixture, 'records' | 'latencyOf' | 'failing' | 'bare'>;

function CursorDemo({ pageSize, onPageChange, onSortChange, records = SERVER_RECORDS, latencyOf, failing = false, bare = false }: PaginationArgs & CursorFixture) {
  const [latency, setLatency] = useState(500);
  const [fail, setFail] = useState(failing);
  const latest = useRef({ latency, fail, latencyOf });
  latest.current = { latency, fail, latencyOf };
  const [response, setResponse] = useState<{ query: ListReportQuery | null; page: CursorPage | null; failed: boolean }>({ query: null, page: null, failed: false });
  const [requests, setRequests] = useState(0);
  const [request, setRequest] = useState('');
  const [attempt, setAttempt] = useState(0);
  // The page is controlled: a page is asked for only once its cursor is in the map.
  const [page, setPage] = useState(1);
  const known = useRef(FIRST_PAGE);
  const table = useListReport<DemoRecord>({
    rows: response.page?.rows ?? NO_RECORDS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: SERVER_FILTERS,
    locale: 'en-US',
    manualPagination: true,
    pageSize,
    page,
    // A cursor API sends no total: `null` once it has answered (`undefined` before: not known yet), and whether the page
    // has a next one. While a page loads, the previous answer's values stay.
    rowCount: response.page ? null : undefined,
    hasNextPage: response.page ? response.page.nextCursor !== null : undefined,
    // Next can be pressed before the answer that brings the next cursor: that change is refused.
    onPageChange: (next) => {
      if (known.current.has(next)) setPage(next);
      onPageChange(next);
    },
    onSortChange,
  });
  const { query } = table;
  const current = useRef(query);
  current.current = query;
  // A sort, pill or search gesture (or a new page size) starts a new result: the old cursors point into the old order,
  // so the map and the page start again from page 1, in the same render (the hook does not move a controlled page on a
  // new page size).
  const scope = scopeOf(query);
  const [cursors, setCursors] = useState({ scope, byPage: FIRST_PAGE });
  if (cursors.scope !== scope) {
    setCursors({ scope, byPage: FIRST_PAGE });
    setPage(1);
  }
  const byPage = cursors.scope === scope ? cursors.byPage : FIRST_PAGE;
  known.current = byPage;
  useEffect(() => {
    setRequests((n) => n + 1);
    const limit = query.pageSize ?? pageSize;
    // The page is controlled and moves only to a page of the map (page 1: no cursor).
    const after = known.current.get(query.page) ?? null;
    setRequest(`after=${after ?? ''}&limit=${limit}`);
    const { latency: wait, fail: fails, latencyOf: of } = latest.current;
    const ms = of ? of(query) : wait;
    if (ms === Infinity) return undefined;
    const timer = setTimeout(() => {
      // The last request wins, as in "Server-side pagination".
      if (current.current !== query) return;
      let page: CursorPage | null = null;
      try {
        page = fails ? null : cursorPage(serveAfter(query, after, limit, records), limit);
      } catch {
        page = null;
      }
      if (page === null) {
        setResponse((prev) => ({ query, page: prev.page, failed: true }));
        return;
      }
      const next = page.nextCursor;
      setResponse({ query, page, failed: false });
      if (next !== null) {
        setCursors((prev) => (prev.scope === scopeOf(query) ? { scope: prev.scope, byPage: new Map(prev.byPage).set(query.page + 1, next) } : prev));
      }
    }, ms);
    return () => {
      if (!of) clearTimeout(timer);
    };
  }, [query, records, pageSize, attempt]);
  const status = response.query !== query ? 'loading' : response.failed ? 'error' : 'ready';
  return (
    <div style={PAGE}>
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
            {request}
          </code>
          <span style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
            Cursors: <code data-testid="cursor-map">{cursorsText(byPage)}</code>
          </span>
        </div>
      )}
      <div style={FRAME}>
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
    </div>
  );
}

const cursorMeta = {
  argTypes: {
    pageSize: pageSizeControl,
    onPageChange: hookCallback('onPageChange'),
    onSortChange: hookCallback('onSortChange'),
    rowCountKnown: { control: false, table: { disable: true } },
  },
  args: { pageSize: 25, onPageChange: fn(), onSortChange: fn() },
} satisfies Partial<StoryObj<PaginationArgs>>;

/**
 * Server-side pagination with an unknown total, on a cursor (keyset) API: the simulated server of 1,000 records takes
 * `after` (the cursor of the previous page, none for the first) and `limit`, sends no total, and reads one row more
 * than asked to tell whether a next page exists. The report gets `rowCount: null` and `hasNextPage`; the range reads
 * "26–50 of more than 50". The story keeps a page → cursor map (page 1 starts at no cursor, each answer gives the
 * cursor of the page after it), so Previous and Next ask for the right rows; a sort, pill or search
 * gesture starts a new map, as the hook goes back to page 1. A cursor API cannot jump to a page it has not reached, so
 * the page is controlled (`page`) and a change to a page with no cursor yet (Next pressed before the answer) is refused.
 * The Demo bar shows the last request and the map. The play function pages forward three times and back once, checks
 * the rows, the range and the map, then searches and checks page 1 and that the map started again.
 */
export const ServerSidePaginationUnknownTotal: StoryObj<PaginationArgs> = {
  name: 'Server-side pagination, unknown total',
  ...cursorMeta,
  render: (args) => <CursorDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const size = args.pageSize;
    const map = () => canvas.getByTestId('cursor-map').textContent;
    const go = async (name: 'Next page' | 'Previous page') => {
      await userEvent.click(within(pager(canvas)).getByRole('button', { name }));
      await answered(canvasElement);
    };
    await userEvent.selectOptions(canvas.getByLabelText('Server latency'), '100');
    await answered(canvasElement);
    await go('Next page');
    await go('Next page');
    await go('Next page');
    await expect(args.onPageChange).toHaveBeenLastCalledWith(4);
    await go('Previous page');
    await expect(args.onPageChange).toHaveBeenLastCalledWith(3);
    const all = results({ page: 1, pageSize: size, offset: 0, sort: null, filter: 'all', searchQuery: '' }, SERVER_RECORDS);
    const third = all.slice(2 * size, 3 * size);
    await expect(rowsOf(canvas)).toHaveLength(size);
    await expect(rowsOf(canvas)[0]).toHaveTextContent(third[0]!.code);
    await expect(rowsOf(canvas).at(-1)).toHaveTextContent(third.at(-1)!.code);
    await expect(range(canvasElement)).toBe(`${2 * size + 1}–${3 * size} of more than ${3 * size}`);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page');
    // Page 3 was asked for after the last row of page 2; the map holds a cursor for every page reached and the next one.
    await expect(canvas.getByTestId('server-query')).toHaveTextContent(`after=${all[2 * size - 1]!.id}&limit=${size}`);
    await expect(map()).toBe(cursorsText(new Map([1, 2, 3, 4, 5].map((p) => [p, p === 1 ? null : all[(p - 1) * size - 1]!.id]))));

    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search' }), `${SEARCH_WORD}{Enter}`, { delay: null });
    await expect(args.onPageChange).toHaveBeenLastCalledWith(1);
    await answered(canvasElement);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    const found = results({ page: 1, pageSize: size, offset: 0, sort: null, filter: 'all', searchQuery: SEARCH_WORD }, SERVER_RECORDS);
    await expect(rowsOf(canvas)[0]).toHaveTextContent(found[0]!.code);
    await expect(canvas.getByTestId('server-query')).toHaveTextContent(`after=&limit=${size}`);
    // The map started again: page 1, and the cursor of page 2 from the new answer; none of the old pages.
    await expect(map()).toBe(cursorsText(new Map(found.length > size ? [[1, null], [2, found[size - 1]!.id]] : [[1, null]])));
  },
};

const cursorFixture = (extra: CursorFixture): StoryObj<PaginationArgs> => ({
  ...cursorMeta,
  render: (args) => <CursorDemo {...args} {...extra} bare />,
});

/** Fixture of the e2e suite: `ServerSidePaginationUnknownTotal` without the play function, answered in 0.1 s. */
export const ServerSidePaginationUnknownTotalNoPlay: StoryObj<PaginationArgs> = {
  ...cursorMeta,
  tags: ['internal'],
  render: (args) => <CursorDemo {...args} latencyOf={() => 100} />,
};
/**
 * Fixture of the tests: page 2 and a sorted result are slow (1.5 s), the rest answers in 0.1 s, so Next can be pressed
 * before a cursor has arrived and a late answer can be overtaken.
 */
export const ServerSidePaginationUnknownTotalSlowPage: StoryObj<PaginationArgs> = {
  ...cursorMeta,
  tags: ['internal'],
  render: (args) => <CursorDemo {...args} latencyOf={(query) => (query.page === 2 || query.sort ? 1_500 : 100)} />,
};
/** Visual state: the first page, "1–25 of more than 25". */
export const ServerSidePaginationUnknownTotalData = { ...cursorFixture({ latencyOf: instant }), tags: ['internal', 'visual'], name: 'Server-side pagination, unknown total: data', play: settled };
/** Visual state: the first load, before any answer (skeleton rows, controls disabled). */
export const ServerSidePaginationUnknownTotalLoading = { ...cursorFixture({ latencyOf: never }), tags: ['internal', 'visual'], name: 'Server-side pagination, unknown total: loading' };
/** Visual state: a server with no record. */
export const ServerSidePaginationUnknownTotalEmpty = { ...cursorFixture({ records: [], latencyOf: instant }), tags: ['internal', 'visual'], name: 'Server-side pagination, unknown total: empty', play: settled };
/** Visual state: the first request failed (the error state, with Retry). */
export const ServerSidePaginationUnknownTotalError = { ...cursorFixture({ latencyOf: instant, failing: true }), tags: ['internal', 'visual'], name: 'Server-side pagination, unknown total: error', play: settled };
/** Visual state: the last page of 60 records, reached with Next (a cursor API cannot jump to it); Next disabled. */
export const ServerSidePaginationUnknownTotalLastPage: StoryObj<PaginationArgs> = {
  ...cursorFixture({ records: SHORT_RECORDS, latencyOf: instant }),
  tags: ['internal', 'visual'],
  name: 'Server-side pagination, unknown total: last page',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const next = () => within(pager(canvas)).getByRole('button', { name: 'Next page' });
    await answered(canvasElement);
    // At most 60 pages (a page size of 1): the loop cannot run away.
    for (let i = 0; i < 60 && !(next() as HTMLButtonElement).disabled; i++) {
      await userEvent.click(next());
      await answered(canvasElement);
    }
    await expect(range(canvasElement)).toMatch(/ of 60$/);
  },
};

// --- Server-side, a public REST API (Docs only) -------------------------------------------------

/** A person of the public API (the fields the request selects). */
interface Person {
  id: number;
  firstName: string;
  lastName: string;
  email: string;
  age: number;
}

/** The public API the story calls, and only after "Connect": DummyJSON, a free REST API with made-up people. */
const PEOPLE_API = 'https://dummyjson.com/users';
/** The column ids are the API's field names: the sort goes to `sortBy` as it is. */
const PEOPLE_COLUMNS: ListReportColumn<Person>[] = [
  { id: 'firstName', header: 'First name', accessor: (p) => p.firstName, minWidth: 160 },
  { id: 'lastName', header: 'Last name', accessor: (p) => p.lastName, minWidth: 160 },
  { id: 'email', header: 'Email', accessor: (p) => p.email, minWidth: 260 },
  { id: 'age', header: 'Age', accessor: (p) => p.age, align: 'end', firstSortDirection: 'desc', width: 100 },
];
const NO_PEOPLE: readonly Person[] = [];
const NOT_CONNECTED = 'Not connected: press Connect to load the people';

/**
 * `table.query` as a request of the API: offset paging (`limit`, `skip`), the sort (`sortBy`, `order`) and the search
 * (`/search?q=`); the answer carries the `total` of the matching people.
 */
function peopleUrl(query: ListReportQuery): string {
  const q = query.searchQuery.trim();
  const params = new URLSearchParams({ limit: String(query.pageSize), skip: String(query.offset), select: 'firstName,lastName,email,age' });
  if (q) params.set('q', q);
  if (query.sort) {
    params.set('sortBy', query.sort.columnId);
    params.set('order', query.sort.direction);
  }
  return `${PEOPLE_API}${q ? '/search' : ''}?${params.toString()}`;
}

/** The answer, checked: a missing or mistyped field is an error of the request, never `undefined` in the table. */
function parsePeople(body: unknown): { users: Person[]; total: number } {
  const { users, total } = (body ?? {}) as { users?: unknown; total?: unknown };
  const valid = (p: unknown): p is Person => {
    const r = p as Record<string, unknown>;
    return typeof r?.id === 'number' && typeof r.firstName === 'string' && typeof r.lastName === 'string' && typeof r.email === 'string' && typeof r.age === 'number';
  };
  if (!Array.isArray(users) || !users.every(valid) || typeof total !== 'number') throw new Error('Unexpected answer of the people API');
  return { users, total };
}

function PublicApiDemo({ pageSize, onPageChange, onSortChange }: PaginationArgs) {
  const [connected, setConnected] = useState(false);
  const [response, setResponse] = useState<{ query: ListReportQuery | null; rows: readonly Person[]; total: number | undefined; failed: boolean }>({
    query: null, rows: NO_PEOPLE, total: undefined, failed: false,
  });
  const [attempt, setAttempt] = useState(0);
  const table = useListReport<Person>({
    rows: response.rows,
    columns: PEOPLE_COLUMNS,
    getRowId: (p) => String(p.id),
    locale: 'en-US',
    manualPagination: true,
    pageSize,
    rowCount: response.total,
    onPageChange,
    onSortChange,
  });
  const { query } = table;
  useEffect(() => {
    if (!connected) return undefined;
    // The last request wins: a newer query aborts the request of the previous one.
    const abort = new AbortController();
    fetch(peopleUrl(query), { signal: abort.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(parsePeople)
      .then(
        ({ users, total }) => setResponse({ query, rows: users, total, failed: false }),
        () => {
          if (!abort.signal.aborted) setResponse((prev) => ({ ...prev, query, failed: true }));
        },
      );
    return () => abort.abort();
  }, [connected, query, attempt]);
  const status = !connected ? 'ready' : response.query !== query ? 'loading' : response.failed ? 'error' : 'ready';
  return (
    <div style={PAGE}>
      <div role="group" aria-label="Demo" style={DEMO_BAR}>
        <span>Demo</span>
        <button type="button" disabled={connected} onClick={() => setConnected(true)}>
          Connect
        </button>
        <span id="public-api-note">
          Calls the public DummyJSON API (<code>{PEOPLE_API}</code>) from your browser. Nothing is sent before Connect.
        </span>
      </div>
      <div style={FRAME}>
        <ListReport
          title="People"
          table={table}
          status={status}
          labels={connected ? undefined : { empty: NOT_CONNECTED, noResults: NOT_CONNECTED }}
          onRetry={() => {
            setResponse((prev) => ({ ...prev, query: null }));
            setAttempt((n) => n + 1);
          }}
          searchLabel="Search"
        />
      </div>
    </div>
  );
}

/**
 * Server-side pagination against a real public REST API, DummyJSON (`dummyjson.com/users`): offset paging
 * (`limit` = `query.pageSize`, `skip` = `query.offset`), the `total` of the answer as `rowCount`, the sort as `sortBy`
 * and `order`, the search as `/users/search?q=`. Nothing is sent until "Connect" is pressed; a newer query aborts
 * the request of the previous one, and a network error or an unexpected answer shows the error state, with Retry.
 * A Docs example only: the tests and the visual baselines never call the public API (they use the simulated server
 * of "Server-side pagination").
 */
export const ServerSidePaginationPublicApi: StoryObj<PaginationArgs> = {
  name: 'Server-side pagination, public API',
  tags: ['!test', '!visual'],
  ...cursorMeta,
  render: (args) => <PublicApiDemo {...args} />,
};

// --- Server-side, with a record page --------------------------------------------------------------

interface RecordPageArgs {
  latencyMs: number;
  onOpenRecord: (recordId: string) => void;
  onBack: () => void;
  onPageChange: (page: number) => void;
}

/** Fixtures of the visual baselines. */
interface RecordPageFixture {
  defaultRecord?: string;
}

const PREFIX = 'paged';
const RECORD_PARAM = `${PREFIX}.record`;
/** `history.state` key of an entry the list pushed: "Back to list" can then go back in the history. */
const FROM_LIST = 'ropRecordFromList';
const LINK = 'a[data-record-id]';

const openRecordId = () => new URLSearchParams(window.location.search).get(RECORD_PARAM);
const cameFromList = () => Boolean((window.history.state as Record<string, unknown> | null)?.[FROM_LIST]);

/** The current URL with the record page of `id` (`null`: the list), the list's own parameters kept. */
function recordUrl(id: string | null): string {
  const params = new URLSearchParams(window.location.search);
  if (id) params.set(RECORD_PARAM, id);
  else params.delete(RECORD_PARAM);
  const search = params.toString();
  return `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
}

/** The list page: unmounted while a record is open, and mounted again with no data. */
function PagedList({ latencyMs, records, returnedFrom, onOpen, onPageChange }: {
  latencyMs: number;
  records: readonly DemoRecord[];
  returnedFrom: string | null;
  onOpen: (recordId: string) => void;
  onPageChange: (page: number) => void;
}) {
  // A focus move or a scroll made while the data is on its way wins: then nothing is restored.
  const gesture = useRef(false);
  const storage = useMemo(
    () => ({
      getItem: (key: string) => (gesture.current ? null : window.sessionStorage.getItem(key)),
      setItem: (key: string, value: string) => window.sessionStorage.setItem(key, value),
      removeItem: (key: string) => window.sessionStorage.removeItem(key),
    }),
    [],
  );
  // 1. Pill, search, sort and page live in the URL.
  const url = useListReportUrlState({ filters: SERVER_FILTERS, sortableColumnIds: SORTABLE, prefix: PREFIX, paginated: true });
  const [response, setResponse] = useState<{ query: ListReportQuery; page: ServerPage } | null>(null);
  const columns = useMemo(
    () =>
      COLUMNS.map((column) =>
        column.id !== 'code'
          ? column
          : {
              ...column,
              cell: (r: DemoRecord) => (
                <a
                  href={recordUrl(r.id)}
                  data-record-id={r.id}
                  style={{ color: 'inherit', outlineOffset: -2 }}
                  onClick={(event: MouseEvent) => {
                    // A modified click opens the real href in a new tab.
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    onOpen(r.id);
                  }}
                >
                  {r.code}
                </a>
              ),
            },
      ),
    // The `href` keeps the list parameters (read from the URL), so the links are written again when one changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onOpen, url.filter, url.searchQuery, url.sort, url.page],
  );
  const table = useListReport<DemoRecord>({
    rows: response?.page.rows ?? NO_RECORDS,
    columns,
    getRowId: (r) => r.id,
    filters: SERVER_FILTERS,
    locale: 'en-US',
    ...url,
    manualPagination: true,
    pageSize: 25,
    rowCount: response?.page.rowCount,
    onPageChange: (page) => {
      url.onPageChange?.(page);
      onPageChange(page);
    },
  });
  const { query } = table;
  useEffect(() => {
    const timer = setTimeout(() => setResponse({ query, page: servePage(query, records, true) }), latencyMs);
    return () => clearTimeout(timer);
  }, [query, records, latencyMs]);
  const ready = response?.query === query;
  // 2. The scroll of the table comes back with the rows of the page.
  const scroll = useListReportScrollRestoration({ ready, prefix: PREFIX, storage });

  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (ready || !node) return undefined;
    const mark = () => {
      gesture.current = true;
    };
    document.addEventListener('focusin', mark);
    node.addEventListener('scroll', mark, true);
    return () => {
      document.removeEventListener('focusin', mark);
      node.removeEventListener('scroll', mark, true);
    };
  }, [ready]);

  // 3. The focus goes back to the link of the record that was open if any part of it is in view, otherwise to the
  // title (the record is not on the page any more, or the list comes back with no scroll position to restore).
  const returning = useRef(returnedFrom);
  useEffect(() => {
    if (!ready || !returning.current) return undefined;
    let second = 0;
    // After the scroll restoration and the first paint of the rows.
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const id = returning.current;
        returning.current = null;
        const active = document.activeElement;
        const container = root.current;
        if (!id || !container || gesture.current || (active && active !== document.body)) return;
        const link = container.querySelector<HTMLElement>(`${LINK}[data-record-id="${CSS.escape(id)}"]`);
        const table = container.querySelector('table');
        const scroller = table?.parentElement;
        if (link && scroller) {
          const box = link.getBoundingClientRect();
          const area = scroller.getBoundingClientRect();
          // The header cells stick to the top of the table's container.
          const top = Math.max(area.top, table?.querySelector('th')?.getBoundingClientRect().bottom ?? 0);
          if (box.bottom > top && box.top < area.bottom) {
            link.focus({ preventScroll: true });
            return;
          }
        }
        const title = container.querySelector<HTMLElement>('h2');
        if (title) {
          title.tabIndex = -1;
          title.focus({ preventScroll: true });
        }
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [ready]);

  return (
    <div ref={root} style={FRAME}>
      <ListReport
        title="Records"
        table={table}
        status={ready ? 'ready' : 'loading'}
        filtersLabel="Filters"
        searchLabel="Search"
        scrollerRef={scroll.ref}
      />
    </div>
  );
}

/** The record page: the values of the record that was opened, in an Object Page. */
function RecordDetails({ record, onBack }: { record: DemoRecord; onBack: () => void }) {
  const frame = useRef<HTMLDivElement>(null);
  // Opened from the list, the title takes the focus the link had.
  useEffect(() => {
    if (cameFromList()) frame.current?.querySelector('h1')?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={frame} style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={`Record ${record.code}`}
          subtitle={record.name}
          status={<StatusBadge tone={RECORD_STATUS_TONE[record.status]}>{RECORD_STATUS_LABEL[record.status]}</StatusBadge>}
          actions={
            <Button variant="secondary" onClick={onBack}>
              Back to list
            </Button>
          }
        />
        <ObjectPageSection id="general" title="General">
          <DescriptionList>
            <DescriptionListItem label="Owner">{record.ownerName}</DescriptionListItem>
            <DescriptionListItem label="Category">{RECORD_CATEGORY_LABEL[record.category]}</DescriptionListItem>
            <DescriptionListItem label="Created">{formatDate(record.createdOn)}</DescriptionListItem>
            <DescriptionListItem label="Due date">{record.dueOn ? formatDate(record.dueOn) : '—'}</DescriptionListItem>
          </DescriptionList>
        </ObjectPageSection>
        <ObjectPageSection id="details" title="Details">
          <DescriptionList>
            <DescriptionListItem label="Description">{record.description}</DescriptionListItem>
            <DescriptionListItem label="Quantity">{record.quantity}</DescriptionListItem>
            <DescriptionListItem label="Amount">{formatMoney(record.amountMinor, record.currency)}</DescriptionListItem>
          </DescriptionList>
        </ObjectPageSection>
      </ObjectPage>
    </div>
  );
}

/** A two-page router: `paged.record` in the URL shows the record page in place of the list. */
function RecordPageDemo({ latencyMs, onOpenRecord, onBack, onPageChange, defaultRecord }: RecordPageArgs & RecordPageFixture) {
  const [recordId, setRecordId] = useState(() => defaultRecord ?? openRecordId());
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const records = useMemo(() => SERVER_RECORDS.filter((r) => !deleted.has(r.id)), [deleted]);
  const record = SERVER_RECORDS.find((r) => r.id === recordId);
  // Only a record that exists: the address may name any id.
  const lastOpened = useRef<string | null>(null);
  if (record) lastOpened.current = record.id;
  // `history.back()` is asynchronous: until its `popstate` a second click would go back two entries.
  const leaving = useRef(false);
  useEffect(() => {
    const onPop = () => {
      leaving.current = false;
      setRecordId(openRecordId());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const open = useCallback(
    (id: string) => {
      window.history.pushState({ ...window.history.state, [FROM_LIST]: true }, '', recordUrl(id));
      setRecordId(id);
      onOpenRecord(id);
    },
    [onOpenRecord],
  );
  const back = () => {
    if (leaving.current) return;
    onBack();
    if (cameFromList()) {
      leaving.current = true;
      window.history.back();
    } else {
      // The record page was the first one: there is no list to go back to in the history.
      window.history.replaceState(window.history.state, '', recordUrl(null));
      setRecordId(null);
    }
  };
  return (
    <div style={PAGE}>
      {record && !defaultRecord ? (
        <div role="group" aria-label="Demo" style={DEMO_BAR}>
          <span>Demo</span>
          <button type="button" disabled={deleted.has(record.id)} onClick={() => setDeleted((ids) => new Set(ids).add(record.id))}>
            Delete this record on the server
          </button>
        </div>
      ) : null}
      {record ? (
        <RecordDetails key={record.id} record={record} onBack={back} />
      ) : (
        <PagedList
          latencyMs={latencyMs}
          records={records}
          returnedFrom={lastOpened.current}
          onOpen={open}
          onPageChange={onPageChange}
        />
      )}
    </div>
  );
}

const recordPageMeta = {
  argTypes: {
    latencyMs: { control: { type: 'range', min: 0, max: 3000, step: 100 }, description: 'Time the simulated server takes to answer, in ms.' },
    onOpenRecord: { control: false, description: 'Demo: a record was opened.' },
    onBack: { control: false, description: 'Demo: "Back to list" was pressed.' },
    onPageChange: hookCallback('onPageChange'),
  },
  args: { latencyMs: 500, onOpenRecord: fn(), onBack: fn(), onPageChange: fn() },
  parameters: { controls: { include: ['latencyMs', 'onOpenRecord', 'onBack', 'onPageChange'] } },
} satisfies Partial<StoryObj<RecordPageArgs>>;

/**
 * Open a record of page 5, come back, and the list is where you left it: same page, same scroll position, the focus
 * on the link of that record. The record opens as a page of its own (the list is unmounted), and you come back with
 * "Back to list" or with the browser's Back. Two hooks do it, and **both are opt-in**:
 *
 * - `useListReportUrlState({ paginated: true })` keeps the pill, the search, the sort and the page in the URL.
 * - `useListReportScrollRestoration({ ready })` keeps the scroll position of the table.
 *
 * ```tsx
 * const url = useListReportUrlState({ filters, sortableColumnIds, paginated: true });
 * const table = useListReport({ rows, columns, getRowId, filters, ...url, manualPagination: true, pageSize: 25, rowCount });
 * const scroll = useListReportScrollRestoration({ ready }); // true once the rows of `table.query` are on screen
 * return <ListReport title="Records" table={table} status={ready ? 'ready' : 'loading'} scrollerRef={scroll.ref} />;
 * ```
 *
 * Without them a list that is unmounted starts again: from page 1 with no `paginated`, at the top with no scroll
 * restoration. Giving the focus back to the link is the application's part (the library does not know which record
 * was open): the story does it once the rows are there, never if you have moved the focus or scrolled meanwhile, and
 * to the title when no part of the link is in view: the record is not on the page any more (try "Delete this record
 * on the server" in the Demo bar), or the list comes back with no scroll position (a record page opened by its
 * address).
 * The play function goes to page 5, opens record 120, presses "Back to list" and checks page, scroll and focus.
 */
export const ServerSidePaginationWithRecordPage: StoryObj<RecordPageArgs> = {
  name: 'Server-side pagination with a record page',
  ...recordPageMeta,
  render: (args) => <RecordPageDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const win = canvasElement.ownerDocument.defaultView;
    if (!win) throw new Error('No window');
    // Start clean: the first page of the list, nothing stored by an earlier run.
    for (const key of Object.keys(win.sessionStorage)) {
      if (key.startsWith(`rop:list-report-scroll:${PREFIX}#`)) win.sessionStorage.removeItem(key);
    }
    const clean = new URL(win.location.href);
    for (const key of [...clean.searchParams.keys()]) if (key.startsWith(`${PREFIX}.`)) clean.searchParams.delete(key);
    win.history.replaceState(null, '', clean);
    win.dispatchEvent(new PopStateEvent('popstate'));

    const scroller = () => canvas.getByRole('table', { name: 'Records' }).parentElement as HTMLElement;
    await answered(canvasElement);
    await userEvent.click(within(pager(canvas)).getByRole('button', { name: 'Page 5' }));
    await expect(args.onPageChange).toHaveBeenLastCalledWith(5);
    await answered(canvasElement);
    const link = canvas.getByRole('link', { name: code(120) });
    link.scrollIntoView({ block: 'center' });
    const top = scroller().scrollTop;
    await expect(top).toBeGreaterThan(0);
    // The position is stored (throttled) before the list unmounts.
    await waitFor(() => expect(Object.keys(win.sessionStorage).some((k) => k.includes(`${PREFIX}.page=5`))).toBe(true), { timeout: 5000 });
    await userEvent.click(link);
    await expect(args.onOpenRecord).toHaveBeenLastCalledWith('rec-120');
    await expect(canvas.getByRole('heading', { name: `Record ${code(120)}` })).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Back to list' }));
    await expect(args.onBack).toHaveBeenCalledOnce();
    // The focus line on the link is what the story shows: it is left there on purpose.
    await waitFor(() => expect(canvas.getByRole('link', { name: code(120) })).toHaveFocus(), { timeout: 5000 });
    await expect(Math.abs(scroller().scrollTop - top)).toBeLessThanOrEqual(1);
    await expect(within(pager(canvas)).getByRole('button', { name: 'Page 5' })).toHaveAttribute('aria-current', 'page');
  },
};

/** Fixture of the e2e suite: the same without the play function. */
export const ServerSidePaginationWithRecordPageNoPlay: StoryObj<RecordPageArgs> = {
  ...recordPageMeta,
  tags: ['internal'],
  render: (args) => <RecordPageDemo {...args} />,
};

/** Visual state: the record page of record 120. */
export const ServerSidePaginationRecordPage: StoryObj<RecordPageArgs> = {
  ...recordPageMeta,
  name: 'Server-side pagination with a record page: record',
  tags: ['internal', 'visual'],
  render: (args) => <RecordPageDemo {...args} defaultRecord="rec-120" />,
};

const meta: Meta<PaginationArgs> = {
  title: 'Floorplans/List Report',
  parameters: { layout: 'fullscreen', docsLazyMount: true, docsLazyHeight: '100dvh' },
};

export default meta;
