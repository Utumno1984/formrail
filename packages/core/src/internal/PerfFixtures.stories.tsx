// Internal fixtures of the `perf` CI gate (#1112, e2e/perf/): the gestures it measures and the calibration of its
// counters. Not exported, not documented (no Docs page), out of the visual tests, no `play` function and no action
// spy (a `fn()` call serialises its arguments on the main thread while a gesture is measured). Every row is built
// from its index: the same data on every run and every date.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ListReport } from '../list-report/ListReport';
import type { ListReportColumn, ListReportFilter, ListReportQuery, ListReportRowAction } from '../list-report/types';
import { useListReport } from '../list-report/use-list-report';
import { RecordApp, type RecordAppProps } from '../showcase/RecordApp';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { perfProbeBusy } from './perf-probe';

const meta = {
  title: 'Internal/Perf fixtures',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
} satisfies Meta;
export default meta;

interface Row {
  id: string;
  code: string;
  name: string;
  owner: string;
  amount: string;
}

// Every fourth name is far longer than its column at any font, the others far shorter: the truncated cells do not
// depend on the fonts of the machine (the harness checks the declared count).
const LONG = 'Quarterly reconciliation of the consolidated ledger accounts for every subsidiary and region';
const makeRows = (count: number): Row[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `r-${i}`,
    code: `R-${String(i + 1).padStart(4, '0')}`,
    name: i % 4 === 0 ? `${LONG} ${i}` : `Item ${i}`,
    owner: `Owner ${i % 7}`,
    amount: `${(i * 37) % 1000}.00`,
  }));

/** The probe of the gate's own test: one extra component around every cell, which must turn the counter red. */
function Probe({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

const COLUMNS: ListReportColumn<Row>[] = [
  { id: 'code', header: 'Code', accessor: (r) => r.code, width: 120 },
  { id: 'name', header: 'Name', accessor: (r) => r.name, width: 260 },
  { id: 'owner', header: 'Owner', accessor: (r) => r.owner, width: 160 },
  { id: 'amount', header: 'Amount', accessor: (r) => r.amount, align: 'end', width: 120 },
];
// The cell keeps its TruncatedText (a text cell renders one; a node cell would not): the probe only adds itself.
const PROBED: ListReportColumn<Row>[] = COLUMNS.map((c) => ({
  ...c,
  cell: (r: Row) => (
    <Probe>
      <TruncatedText>{String(c.accessor?.(r) ?? '')}</TruncatedText>
    </Probe>
  ),
}));

const editIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
    <path d="M4 20h4L20 8l-4-4L4 16z" />
  </svg>
);
const noop = () => undefined;
const ACTIONS: readonly ListReportRowAction[] = [
  { id: 'edit', label: 'Edit', icon: editIcon, onSelect: noop },
  { id: 'duplicate', label: 'Duplicate', onSelect: noop },
  { id: 'delete', label: 'Delete…', onSelect: noop },
];

interface ListArgs {
  rows: number;
  full: boolean;
  probe: boolean;
}

function Report({ rows, full, probe }: ListArgs) {
  const data = useMemo(() => makeRows(rows), [rows]);
  const table = useListReport({ rows: data, columns: probe ? PROBED : COLUMNS, getRowId: (r) => r.id, selectable: full });
  return (
    <ListReport title="Records" table={table} rowActions={full ? () => ACTIONS : undefined} rowActionsInline={full ? 1 : 0} />
  );
}

/** A List Report mounted by "Open": the gesture measures the whole first mount. */
function OpenList(args: ListArgs) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }} data-perf-truncated={Math.ceil(args.rows / 4)}>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <div style={{ flex: 1, minHeight: 0 }}>
          <Report {...args} />
        </div>
      )}
    </div>
  );
}

type ListStory = StoryObj<ListArgs>;
export const ListSimple: ListStory = { args: { rows: 200, full: false, probe: false }, render: (args) => <OpenList {...args} /> };
export const ListFull: ListStory = { args: { rows: 200, full: true, probe: false }, render: (args) => <OpenList {...args} /> };

/** The pills of the paged lists: one owner of seven (1,429 of 10,000 rows). */
const PAGED_FILTERS: ListReportFilter<Row>[] = [
  { id: 'all', label: 'All' },
  { id: 'owner-3', label: 'Owner 3', predicate: (r) => r.owner === 'Owner 3' },
];
const PAGE_SIZE = 50;

interface PagedArgs {
  rows: number;
}

/** Client-side pagination (#400, part 4): `rows` rows in the browser, filtered, searched and sorted by the hook, 50 a page. */
function ClientPaged({ rows }: PagedArgs) {
  const data = useMemo(() => makeRows(rows), [rows]);
  const table = useListReport({ rows: data, columns: COLUMNS, getRowId: (r) => r.id, filters: PAGED_FILTERS, locale: 'en-US', paginated: true, pageSize: PAGE_SIZE });
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <ListReport title="Records" table={table} searchLabel="Search" />
    </div>
  );
}

/**
 * Server-side pagination (#400, part 4): a server of `rows` rows that answers in a resolved promise (no timer, no
 * latency), so a gesture measures the report: the loading commit with the previous rows, then the new page.
 */
function ServerPaged({ rows }: PagedArgs) {
  const data = useMemo(() => makeRows(rows), [rows]);
  const [answer, setAnswer] = useState<{ query: ListReportQuery | null; rows: readonly Row[] }>({ query: null, rows: [] });
  const table = useListReport({
    rows: answer.rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    locale: 'en-US',
    manualPagination: true,
    pageSize: PAGE_SIZE,
    rowCount: answer.query ? data.length : undefined,
  });
  const { query } = table;
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(() => {
      if (live) setAnswer({ query, rows: data.slice(query.offset, query.offset + PAGE_SIZE) });
    });
    return () => {
      live = false;
    };
  }, [query, data]);
  return (
    <div style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <ListReport title="Records" table={table} status={answer.query === query ? 'ready' : 'loading'} />
    </div>
  );
}

export const ListPaged: StoryObj<PagedArgs> = { args: { rows: 10_000 }, render: (args) => <ClientPaged {...args} /> };
export const ListPagedServer: StoryObj<PagedArgs> = { args: { rows: 1_000 }, render: (args) => <ServerPaged {...args} /> };

function Leaf({ index }: { index: number }) {
  return (
    <tr data-perf-row="" className="r">
      <td className="cc">
        <svg className="sss" data-index={index} />
      </td>
    </tr>
  );
}

/** Five components rendered at mount and never again: the counter must not count them in a later commit. */
function Still({ depth }: { depth: number }) {
  return <span>{depth > 1 ? <Still depth={depth - 1} /> : null}</span>;
}
const STILL = <Still depth={5} />;

function Late() {
  return <span data-perf-late="" />;
}

/**
 * Re-renders itself `count` times, one commit every 200 ms from its mount, and renders nothing: commits that change
 * no DOM node, so only the commit count (not a MutationObserver) shows the page is still busy.
 */
function Silent({ count }: { count: number }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (n >= count) return;
    const timer = setTimeout(() => setN(n + 1), 200);
    return () => clearTimeout(timer);
  }, [n, count]);
  return null;
}

interface CalibrationArgs {
  /** Extra leaves committed this many ms after the gesture (0: none). */
  lateMs: number;
  /** Commits without any DOM change after the gesture, one every 200 ms (0: none). */
  silentCommits?: number;
  /** A console error when the story mounts (the console capture of the harness, part 0e). */
  consoleErrorOnLoad?: boolean;
  /** This many distinct console errors when "Open" is clicked (0: none). */
  consoleErrorOnOpen?: number;
  /** What a timer scheduled by "Open" does (the clock's delivery of a timer exception, part 0e); `none`: no timer. */
  timerOnOpen?: TimerOnOpen;
  /** Main-thread time "Open" burns in `perfProbeBusy` before it renders, in ms (the function list's self-test, part 0f). */
  busyMs?: number;
}

/**
 * `throw`: its callback throws an error; `log`: it logs an error it caught (not an exception of the page);
 * `throw-string`: it throws a string; `rethrow`: it throws an error created before it, outside any timer; `deep`: it
 * throws 12 calls below the callback.
 */
type TimerOnOpen = 'none' | 'throw' | 'log' | 'throw-string' | 'rethrow' | 'deep';

function throwDeep(depth: number): number {
  if (depth === 0) throw new Error('Perf fixture: thrown deep in a timer on open');
  return throwDeep(depth - 1) + 1;
}

const TIMERS: Record<Exclude<TimerOnOpen, 'none'>, () => void> = {
  throw: () =>
    setTimeout(() => {
      throw new Error('Perf fixture: thrown in a timer on open');
    }),
  log: () =>
    setTimeout(() => {
      try {
        throw new Error('Perf fixture: logged in a timer on open');
      } catch (error) {
        console.error(error);
      }
    }),
  'throw-string': () =>
    setTimeout(() => {
      // A value that is not an Error: the case under test.
      throw 'Perf fixture: a string thrown in a timer on open';
    }),
  rethrow: () => {
    const error = new Error('Perf fixture: rethrown in a timer on open');
    setTimeout(() => {
      throw error;
    });
  },
  deep: () => setTimeout(() => throwDeep(12)),
};

/**
 * Calibration of the counters: "Open" renders exactly 101 components (this one and 100 leaves) and mounts 100 rows
 * of 3 elements with 6 bytes of `class` each, one of them on an SVG element. The five `Still` components rendered at
 * mount are the same element on every render, so they bail out and are not counted. With `lateMs`, 10 more leaves
 * mount that long after the gesture, in a later commit. With `silentCommits`, one more component mounts with the rows
 * and then commits that many times, 200 ms apart, without changing the DOM. `consoleErrorOnLoad` and
 * `consoleErrorOnOpen` write console errors at mount and on "Open", `timerOnOpen` schedules a timer on "Open" that
 * throws or logs, `busyMs` burns that much time in `perfProbeBusy` on "Open"; they change nothing else.
 */
function Calibration({ lateMs, silentCommits = 0, consoleErrorOnLoad = false, consoleErrorOnOpen = 0, timerOnOpen = 'none', busyMs = 0 }: CalibrationArgs) {
  const [open, setOpen] = useState(false);
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (consoleErrorOnLoad) console.error('Perf fixture: an error on load');
  }, [consoleErrorOnLoad]);
  const onOpen = () => {
    for (let i = 1; i <= Number(consoleErrorOnOpen); i++) console.error(`Perf fixture: error ${i} on open`);
    if (timerOnOpen !== 'none') TIMERS[timerOnOpen]();
    if (busyMs > 0) perfProbeBusy(Number(busyMs));
    setOpen(true);
  };
  useEffect(() => {
    if (!open || lateMs <= 0) return;
    const timer = setTimeout(() => setLate(true), lateMs);
    return () => clearTimeout(timer);
  }, [open, lateMs]);
  return (
    <div>
      {STILL}
      <button type="button" onClick={onOpen}>
        Open
      </button>
      {open && (
        <table data-perf-end="">
          <tbody>
            {Array.from({ length: 100 }, (_, i) => (
              <Leaf key={i} index={i} />
            ))}
          </tbody>
        </table>
      )}
      {late && Array.from({ length: 10 }, (_, i) => <Late key={i} />)}
      {open && silentCommits > 0 && <Silent count={silentCommits} />}
    </div>
  );
}

export const CalibrationHundred: StoryObj<CalibrationArgs> = {
  args: { lateMs: 0, silentCommits: 0, consoleErrorOnLoad: false, consoleErrorOnOpen: 0, timerOnOpen: 'none', busyMs: 0 },
  render: (args) => <Calibration {...args} />,
};

/** The record-editing showcase with every simulated delay at 0 and no action spy; the props are on the wrapper. */
const SHOWCASE: RecordAppProps = {
  module: 'sales-orders',
  history: 'replace',
  listLoadDelayMs: 0,
  recordLoadDelayMs: 0,
  saveDelayMs: 0,
  saveOutcome: 'success',
  onNavigate: noop,
};

export const Showcase: StoryObj = {
  render: () => (
    <div data-perf-showcase={JSON.stringify({ list: SHOWCASE.listLoadDelayMs, record: SHOWCASE.recordLoadDelayMs, save: SHOWCASE.saveDelayMs })}>
      <RecordApp {...SHOWCASE} />
    </div>
  ),
};
