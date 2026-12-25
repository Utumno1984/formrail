import { Activity, StrictMode, type ReactNode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListReport } from './ListReport';
import { LOADING_ANNOUNCEMENT_DELAY_MS } from './ListReportTableLive';
import type { ListReportTableLabels } from './ListReportTableStates';
import type { ListReportTableStatus } from './ListReportTableShell';
import type { ListReportColumn, ListReportFilter } from './types';
import { useListReport } from './use-list-report';

// What the live region says about a wait: a table mounted while it loads, and a load of a paginated table that lasts.

interface Item {
  id: string;
  name: string;
}
const ALL: Item[] = Array.from({ length: 60 }, (_, i) => ({ id: `r${i + 1}`, name: `Item ${i + 1}` }));
const PAGE_1 = ALL.slice(0, 25);
const PAGE_2 = ALL.slice(25, 50);
const NONE: Item[] = [];
const FILTERS: ListReportFilter<Item>[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
];
let cellRenders = 0;
let tableRenders = 0;
const COLUMNS: ListReportColumn<Item>[] = [
  {
    id: 'name',
    header: 'Name',
    accessor: (r) => r.name,
    cell: (r) => {
      cellRenders += 1;
      return r.name;
    },
  },
];

type Mode = 'plain' | 'client' | 'server';
interface HostProps {
  mode?: Mode;
  rows?: readonly Item[];
  status?: ListReportTableStatus;
  labels?: Partial<ListReportTableLabels>;
}

/** The three kinds of table: no pagination, `paginated`, `manualPagination`. */
function Host({ mode = 'plain', rows = NONE, status = 'loading', labels }: HostProps) {
  const base = { rows, columns: COLUMNS, getRowId: (r: Item) => r.id, locale: 'en-US', selectable: true, searchCommitDelay: null };
  const table = useListReport<Item>(
    mode === 'plain'
      ? base
      : mode === 'client'
        ? { ...base, paginated: true, pageSize: 25 }
        : { ...base, filters: FILTERS, manualPagination: true, pageSize: 25, rowCount: rows.length > 0 ? 60 : undefined },
  );
  const counted = {
    ...table,
    getHeaderProps: (id: string) => {
      tableRenders += 1;
      return table.getHeaderProps(id);
    },
  };
  return (
    <>
      <button type="button" onClick={() => table.setSearchDraft('x')}>
        Type
      </button>
      <button type="button" onClick={() => table.commitSearch()}>
        Commit
      </button>
      <ListReport title="Items" table={counted} status={status} labels={labels} />
    </>
  );
}

const regions = () => document.querySelectorAll<HTMLElement>('[aria-live]');
const region = () => regions()[0]!;
const text = () => region().textContent;
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** More than the next frame, well under the delay of a paginated table. */
const FRAME = 20;
const DELAY = 1000;
const click = (name: string) => act(() => screen.getByRole('button', { name }).click());

let observer: MutationObserver | undefined;
/** Every text the region takes from now on, one entry per change (read after `settle`). */
function record(): string[] {
  const said: string[] = [];
  observer = new MutationObserver(() => said.push(region().textContent ?? ''));
  observer.observe(region(), { childList: true, characterData: true, subtree: true });
  return said;
}
/** Without the no-break space that makes the same text twice in a row a change of the region. */
const unmarked = (said: string | null) => (said ?? '').replace(/\u00a0$/, '');
/** The observer reports in a microtask: after each step, so that two steps are two entries. */
const settle = () => act(async () => {});

beforeEach(() => {
  vi.useFakeTimers();
  cellRenders = 0;
  tableRenders = 0;
});
afterEach(() => {
  observer?.disconnect();
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('the delay of a paginated table is 1 second', () => {
  expect(LOADING_ANNOUNCEMENT_DELAY_MS).toBe(DELAY);
});

describe('without pagination, mounted loading', () => {
  it.each([
    ['no rows', NONE],
    ['rows already there', PAGE_1],
  ])('%s: the region is mounted empty, the text comes on the next frame, once', async (_name, rows) => {
    const { rerender } = render(<Host rows={rows} />);
    expect(text()).toBe('');
    const mounted = region();
    const said = record();
    advance(FRAME);
    await settle();
    expect(said).toEqual(['Loading…']);
    rerender(<Host rows={rows} />);
    advance(5000);
    await settle();
    expect(said).toEqual(['Loading…']);
    expect(region()).toBe(mounted);
    expect(regions()).toHaveLength(1);
  });

  it.each<[string, HostProps, string]>([
    ['data', { status: 'ready', rows: PAGE_1 }, '25 results'],
    ['empty', { status: 'ready' }, 'No data'],
    ['error', { status: 'error' }, 'Unable to load data'],
  ])('%s after the text, and before it: the outcome is announced, the load only when its text was written', async (_name, next, outcome) => {
    const after = render(<Host />);
    const saidAfter = record();
    advance(FRAME);
    await settle();
    after.rerender(<Host {...next} />);
    advance(5000);
    await settle();
    expect(saidAfter).toEqual(['Loading…', outcome]);
    observer!.disconnect();
    after.unmount();

    const before = render(<Host />);
    const saidBefore = record();
    before.rerender(<Host {...next} />);
    advance(5000);
    await settle();
    expect(saidBefore).toEqual([outcome]);
  });

  it('a later load is announced at once, as before, and once: the retry of a first load that failed', async () => {
    const { rerender } = render(<Host />);
    const said = record();
    advance(FRAME);
    await settle();
    for (const status of ['error', 'loading'] as const) {
      rerender(<Host status={status} />);
      await settle();
    }
    expect(said).toEqual(['Loading…', 'Unable to load data', 'Loading…']);
    advance(5000);
    rerender(<Host status="ready" rows={PAGE_1} />);
    await settle();
    expect(said).toEqual(['Loading…', 'Unable to load data', 'Loading…', '25 results']);
  });
});

describe.each(['client', 'server'] as const)('%s-side pagination', (mode) => {
  it('mounted loading: nothing before 1 second, then once', async () => {
    const { rerender } = render(<Host mode={mode} />);
    const said = record();
    advance(DELAY - 1);
    await settle();
    expect(said).toEqual([]);
    expect(text()).toBe('');
    advance(1);
    await settle();
    expect(said).toEqual(['Loading…']);
    rerender(<Host mode={mode} />);
    advance(5000);
    await settle();
    expect(said).toEqual(['Loading…']);
    expect(regions()).toHaveLength(1);
  });

  it.each<[string, HostProps, string]>([
    ['data', { status: 'ready', rows: PAGE_1 }, mode === 'client' ? '25 results' : '60 results'],
    ['empty', { status: 'ready' }, 'No data'],
    ['error', { status: 'error' }, 'Unable to load data'],
  ])('%s after the text, and just before it', async (_name, next, outcome) => {
    const after = render(<Host mode={mode} />);
    const saidAfter = record();
    advance(DELAY);
    await settle();
    after.rerender(<Host mode={mode} {...next} />);
    advance(5000);
    await settle();
    expect(saidAfter).toEqual(['Loading…', outcome]);
    observer!.disconnect();
    after.unmount();

    const before = render(<Host mode={mode} />);
    const saidBefore = record();
    advance(DELAY - 1);
    before.rerender(<Host mode={mode} {...next} />);
    advance(5000);
    await settle();
    expect(saidBefore).toEqual([outcome]);
  });

  it('two waits in a row are two announcements, a retry after an error included; each has its own second', async () => {
    const { rerender } = render(<Host mode={mode} />);
    const said = record();
    for (const next of [{ status: 'error' as const }, { status: 'ready' as const, rows: PAGE_1 }]) {
      advance(DELAY);
      await settle();
      rerender(<Host mode={mode} {...next} />);
      await settle();
      rerender(<Host mode={mode} rows={next.rows ?? NONE} />);
      advance(DELAY - 1);
      await settle();
      expect(said.at(-1)).not.toBe('Loading…');
      advance(1);
      await settle();
      expect(said.at(-1)).toBe('Loading…');
    }
    expect(said).toEqual(['Loading…', 'Unable to load data', 'Loading…', mode === 'client' ? '25 results' : '60 results', 'Loading…']);
  });

  it('short waits one after the other never add up to an announcement', async () => {
    const { rerender } = render(<Host mode={mode} status="ready" rows={PAGE_1} />);
    const said = record();
    for (let i = 0; i < 4; i += 1) {
      rerender(<Host mode={mode} rows={PAGE_1} />);
      advance(600);
      await settle();
      rerender(<Host mode={mode} status="ready" rows={PAGE_1} />);
      advance(600);
      await settle();
    }
    expect(said).toHaveLength(4);
    expect(said.join()).not.toContain('Loading');
  });
});

describe('a gesture that starts a load, server-side', () => {
  const gestures: [string, () => void, string][] = [
    ['page', () => click('Next page'), 'Page 2 of 3'],
    ['sort', () => click('Name'), '60 results'],
    ['filter', () => act(() => screen.getByRole('radio', { name: 'Open' }).click()), '60 results'],
    [
      'search',
      () => {
        click('Type');
        click('Commit');
      },
      '60 results',
    ],
  ];

  it.each(gestures)('%s: a quick answer announces the arrival only, a slow one the load once, then the arrival', async (_name, gesture, arrival) => {
    for (const [ms, expected] of [
      [DELAY - 1, [arrival]],
      [DELAY, ['Loading…', arrival]],
    ] as const) {
      const view = render(<Host mode="server" status="ready" rows={PAGE_1} />);
      const said = record();
      gesture();
      view.rerender(<Host mode="server" rows={PAGE_1} />);
      advance(ms);
      await settle();
      view.rerender(<Host mode="server" status="ready" rows={PAGE_2} />);
      advance(5000);
      await settle();
      expect(said).toEqual(expected);
      observer!.disconnect();
      view.unmount();
    }
  });

  it('a second request during the same wait neither restarts the second nor repeats the text', async () => {
    const { rerender } = render(<Host mode="server" status="ready" rows={PAGE_1} />);
    const said = record();
    click('Next page');
    rerender(<Host mode="server" rows={PAGE_1} />);
    advance(700);
    click('Next page');
    rerender(<Host mode="server" rows={PAGE_1} />);
    advance(300);
    await settle();
    expect(said).toEqual(['Loading…']);
    click('Previous page');
    rerender(<Host mode="server" rows={PAGE_1} />);
    advance(5000);
    await settle();
    expect(said).toEqual(['Loading…']);
  });

  it('the focus does not move when the load is announced', () => {
    const { rerender } = render(<Host mode="server" status="ready" rows={PAGE_1} />);
    const next = screen.getByRole('button', { name: 'Next page' });
    act(() => next.focus());
    click('Next page');
    rerender(<Host mode="server" rows={PAGE_1} />);
    advance(DELAY);
    expect(text()).toBe('Loading…');
    expect(next).toHaveFocus();
  });
});

describe('the selection announced during a wait', () => {
  const selectAll = () => {
    act(() => screen.getByRole('checkbox', { name: 'Select all rows on this page' }).click());
    click('Select all 60 results');
  };
  const COUNT = '60 selected (35 on other pages)';

  it('before the text of the load: both are said, once each, then the arrival', async () => {
    const { rerender } = render(<Host mode="client" rows={ALL} />);
    const said = record();
    advance(400);
    selectAll();
    await settle();
    expect(said).toEqual([COUNT]);
    advance(599);
    await settle();
    expect(said).toEqual([COUNT]);
    advance(1);
    await settle();
    // 1 second from the start of the wait: the selection did not restart it.
    expect(said).toEqual([COUNT, 'Loading…']);
    rerender(<Host mode="client" rows={ALL} />);
    advance(5000);
    await settle();
    expect(said).toEqual([COUNT, 'Loading…']);
    rerender(<Host mode="client" rows={ALL} status="ready" />);
    await settle();
    expect(said).toEqual([COUNT, 'Loading…', '60 results']);
  });

  it('after the text of the load: it replaces it, and the load is not said again', async () => {
    const { rerender } = render(<Host mode="client" rows={ALL} />);
    const said = record();
    advance(DELAY);
    await settle();
    selectAll();
    await settle();
    rerender(<Host mode="client" rows={ALL} />);
    advance(5000);
    await settle();
    expect(said).toEqual(['Loading…', COUNT]);
    rerender(<Host mode="client" rows={ALL} status="ready" />);
    await settle();
    expect(said).toEqual(['Loading…', COUNT, '60 results']);
  });
});

describe('labels', () => {
  it.each(['plain', 'server'] as const)('%s: the label of the moment is said; a new one during the wait is not', async (mode) => {
    const { rerender } = render(<Host mode={mode} labels={{ loading: 'First' }} />);
    const said = record();
    rerender(<Host mode={mode} labels={{ loading: 'Second' }} />);
    advance(DELAY);
    await settle();
    expect(said).toEqual(['Second']);
    rerender(<Host mode={mode} labels={{ loading: 'Third' }} />);
    advance(5000);
    await settle();
    expect(said).toEqual(['Second']);
  });

  it('a new label neither restarts the second of a paginated table nor repeats a load said at once', async () => {
    const paginated = render(<Host mode="server" labels={{ loading: 'First' }} />);
    advance(500);
    paginated.rerender(<Host mode="server" labels={{ loading: 'Second' }} />);
    advance(500);
    expect(text()).toBe('Second');
    paginated.unmount();

    const { rerender } = render(<Host status="ready" labels={{ loading: 'First' }} />);
    const said = record();
    rerender(<Host labels={{ loading: 'First' }} />);
    await settle();
    rerender(<Host labels={{ loading: 'Second' }} />);
    advance(5000);
    await settle();
    expect(said).toEqual(['First']);
  });

  it.each(['', '  '])('an empty label (%j) says nothing and leaves the text of before', async (loading) => {
    const { rerender } = render(<Host mode="server" status="ready" rows={PAGE_1} labels={{ loading }} />);
    click('Next page');
    rerender(<Host mode="server" status="ready" rows={PAGE_2} labels={{ loading }} />);
    expect(text()).toBe('Page 2 of 3');
    const said = record();
    rerender(<Host mode="server" rows={PAGE_2} labels={{ loading }} />);
    advance(5000);
    await settle();
    expect(said).toEqual([]);
    expect(text()).toBe('Page 2 of 3');
  });
});

describe('a label that is absent', () => {
  // The type accepts `undefined`; `null` comes from JavaScript (texts still on their way).
  const absent = [undefined, null].map((loading) => ({ loading }) as Partial<ListReportTableLabels>);

  it.each((['plain', 'client', 'server'] as const).flatMap((mode) => absent.map((labels) => [mode, labels] as const)))(
    '%s, %j: the table stays, the region says nothing about the load, then the outcome',
    async (mode, labels) => {
      const { rerender } = render(<Host mode={mode} rows={PAGE_1} labels={labels} />);
      const said = record();
      advance(5000);
      await settle();
      expect(screen.getByRole('table')).toBeInTheDocument();
      expect(text()).toBe('');
      const count = mode === 'server' ? '60 results' : '25 results';
      for (let i = 0; i < 2; i += 1) {
        rerender(<Host mode={mode} status="ready" rows={PAGE_1} labels={labels} />);
        await settle();
        expect(unmarked(text())).toBe(count);
        rerender(<Host mode={mode} rows={PAGE_1} labels={labels} />);
        advance(5000);
        await settle();
        expect(screen.getByRole('table')).toBeInTheDocument();
      }
      expect(said.filter((s) => s !== '' && unmarked(s) !== count)).toEqual([]);
    },
  );

  it.each(absent.flatMap((labels) => (['plain', 'client', 'server'] as const).map((mode) => [mode, labels] as const)))(
    'arriving during a wait that stays without pagination or turns into %s, after %j: that wait stays silent, the next one is said',
    async (mode, labels) => {
      const late = { loading: 'Late' };
      const { rerender } = render(<Host status="ready" rows={PAGE_1} labels={labels} />);
      const said = record();
      rerender(<Host rows={PAGE_1} labels={labels} />);
      rerender(<Host mode={mode} rows={PAGE_1} labels={late} />);
      advance(5000);
      await settle();
      expect(said.filter((s) => s !== '')).toEqual([]);
      rerender(<Host mode={mode} status="ready" rows={PAGE_1} labels={late} />);
      await settle();
      rerender(<Host mode={mode} rows={PAGE_1} labels={late} />);
      advance(5000);
      await settle();
      expect(said.at(-1)).toBe('Late');
      expect(said.filter((s) => s === 'Late')).toHaveLength(1);
    },
  );
});

it('the second runs out in the very update that ends the wait: the next wait has its own second', () => {
  const { rerender } = render(<Host mode="server" rows={PAGE_1} />);
  act(() => {
    vi.advanceTimersByTime(DELAY);
    rerender(<Host mode="server" status="ready" rows={PAGE_1} />);
  });
  rerender(<Host mode="server" rows={PAGE_1} />);
  advance(DELAY - 1);
  expect(text()).toBe('60 results');
  advance(1);
  expect(text()).toBe('Loading…');
});

describe.each(['client', 'server'] as const)('pagination turned on or off (%s-side)', (mode) => {
  const count = mode === 'client' ? '25 results' : '60 results';
  /** The texts said: an emptied region is not read. */
  const spoken = (said: string[]) => said.filter((s) => s !== '').map(unmarked);
  /** A table, and a step: another render, `ms`, the texts recorded. The region must stay the same node. */
  function start(first: HostProps) {
    const { rerender } = render(<Host rows={PAGE_1} {...first} />);
    const mounted = region();
    const said = record();
    const step = async (next: HostProps, ms = 0) => {
      rerender(<Host rows={PAGE_1} {...next} />);
      await settle();
      if (ms > 0) advance(ms);
      await settle();
      expect(region()).toBe(mounted);
      expect(regions()).toHaveLength(1);
    };
    return { said, step };
  }

  it('on at rest, after a load said without pagination: every later wait that lasts is said', async () => {
    const { said, step } = start({ status: 'ready' });
    await step({});
    await step({ status: 'ready' });
    expect(said).toEqual(['Loading…', '25 results']);
    await step({ mode, status: 'ready' });
    said.length = 0;
    for (const rows of [PAGE_2, PAGE_1]) {
      await step({ mode }, DELAY - 1);
      expect(spoken(said)).toEqual([]);
      await step({ mode }, 1);
      expect(spoken(said)).toEqual(['Loading…']);
      await step({ mode, status: 'ready', rows });
      expect(spoken(said)).toEqual(['Loading…', count]);
      said.length = 0;
    }
  });

  it('on in the update that starts a load: it has its second, then it is said', async () => {
    const { said, step } = start({ status: 'ready' });
    await step({});
    await step({ status: 'ready' });
    said.length = 0;
    await step({ mode }, DELAY - 1);
    expect(spoken(said)).toEqual([]);
    await step({ mode }, 1);
    expect(spoken(said)).toEqual(['Loading…']);
  });

  it('on during a wait already said: not said again, also when turned off and on once more, then the outcome', async () => {
    const { said, step } = start({ status: 'ready' });
    await step({});
    // A new label would show a second announcement of the same wait.
    const labels = { loading: 'Second' };
    await step({ mode, labels }, 5000);
    await step({ labels }, 5000);
    await step({ mode, labels }, 5000);
    expect(said).toEqual(['Loading…']);
    await step({ mode, status: 'ready' });
    expect(said).toEqual(['Loading…', count]);
  });

  it('on in the update that ends a wait said without pagination: the outcome is said', async () => {
    const { said, step } = start({ status: 'ready' });
    await step({});
    await step({ mode, status: 'ready' });
    expect(said).toEqual(['Loading…', count]);
  });

  it('on before the frame of a table mounted loading: said after a second, once', async () => {
    const { said, step } = start({});
    await step({ mode }, DELAY - 1);
    expect(said).toEqual([]);
    await step({ mode }, 1);
    expect(said).toEqual(['Loading…']);
    await step({}, 5000);
    await step({ mode }, 5000);
    expect(said).toEqual(['Loading…']);
  });

  it('off during a wait not said yet: said on the next frame, once, then the outcome', async () => {
    const { said, step } = start({ mode });
    advance(400);
    await step({}, FRAME);
    expect(said).toEqual(['Loading…']);
    await step({}, 5000);
    expect(said).toEqual(['Loading…']);
    await step({ status: 'ready' });
    expect(said).toEqual(['Loading…', '25 results']);
  });

  it('off during a wait already said, and on again: neither the load nor the text before it is said again', async () => {
    const { said, step } = start({ mode });
    await step({ mode, status: 'ready' });
    await step({ mode }, DELAY);
    expect(said).toEqual([count, 'Loading…']);
    await step({}, 5000);
    await step({ mode }, 5000);
    expect(spoken(said)).toEqual([count, 'Loading…']);
    await step({ mode, status: 'ready' });
    expect(spoken(said)).toEqual([count, 'Loading…', count]);
  });

  it('on and off at rest: the text said without pagination is not said again', async () => {
    const { said, step } = start({ status: 'ready' });
    await step({});
    await step({ status: 'ready' });
    expect(said).toEqual(['Loading…', '25 results']);
    said.length = 0;
    await step({ mode, status: 'ready' }, 5000);
    await step({ status: 'ready' }, 5000);
    expect(spoken(said)).toEqual([]);
  });

  it('off at rest, after the rows changed in number while paginated: nothing is said', async () => {
    const { said, step } = start({ mode, status: 'ready', rows: ALL });
    const rows = ALL.slice(0, 50);
    await step({ mode, status: 'ready', rows });
    // A page change: the text of the region is no longer the number of results.
    click('Next page');
    await settle();
    said.length = 0;
    await step({ status: 'ready', rows }, 5000);
    expect(spoken(said)).toEqual([]);
  });

  it('off at rest: nothing is said, and a later load is said at once', async () => {
    const { said, step } = start({ mode, status: 'ready' });
    await step({ mode });
    await step({ mode, status: 'ready' });
    said.length = 0;
    await step({ mode: 'plain', status: 'ready' }, 5000);
    expect(spoken(said)).toEqual([]);
    said.length = 0;
    await step({});
    expect(said).toEqual(['Loading…']);
  });
});

it('client-side pagination turned on at rest, after a load said without it: a change of page is said', () => {
  const { rerender } = render(<Host status="ready" rows={ALL} />);
  rerender(<Host rows={ALL} />);
  rerender(<Host status="ready" rows={ALL} />);
  expect(text()).toBe('60 results');
  rerender(<Host mode="client" status="ready" rows={ALL} />);
  click('Next page');
  expect(text()).toBe('Page 2 of 3');
});

it('server-side pagination turned off and on at rest: the page said before is not said again', async () => {
  const { rerender } = render(<Host mode="server" status="ready" rows={PAGE_1} />);
  click('Next page');
  rerender(<Host mode="server" status="ready" rows={PAGE_2} />);
  expect(text()).toBe('Page 2 of 3');
  rerender(<Host status="ready" rows={PAGE_2} />);
  const said = record();
  rerender(<Host mode="server" status="ready" rows={PAGE_2} />);
  advance(5000);
  await settle();
  expect(said).not.toContain('Page 2 of 3');
});

describe('lifecycle', () => {
  it.each(['plain', 'client', 'server'] as const)('%s, StrictMode: once', async (mode) => {
    render(<Host mode={mode} />, { wrapper: StrictMode });
    expect(text()).toBe('');
    const said = record();
    expect(vi.getTimerCount()).toBe(1);
    advance(5000);
    await settle();
    expect(said).toEqual(['Loading…']);
  });

  it.each(['plain', 'client', 'server'] as const)('%s, unmounted before the text: no timer or frame left', (mode) => {
    const { unmount } = render(<Host mode={mode} />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['plain', 'client', 'server'] as const)('%s, a wait that ends before the text leaves no timer or frame', (mode) => {
    const { rerender } = render(<Host mode={mode} />);
    rerender(<Host mode={mode} status="ready" />);
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('<Activity>', () => {
    const shown = (on: boolean, host: ReactNode) => <Activity mode={on ? 'visible' : 'hidden'}>{host}</Activity>;

    it.each(['plain', 'server'] as const)('%s, hidden before the text: nothing while hidden, once when shown again', async (mode) => {
      const { rerender } = render(shown(true, <Host mode={mode} />));
      const said = record();
      rerender(shown(false, <Host mode={mode} />));
      expect(vi.getTimerCount()).toBe(0);
      advance(5000);
      await settle();
      expect(said).toEqual([]);
      rerender(shown(true, <Host mode={mode} />));
      await settle();
      expect(said).toEqual([]);
      advance(DELAY);
      await settle();
      expect(said).toEqual(['Loading…']);
    });

    it('hidden and shown after the text: not said again, also with the selection said in between', async () => {
      const { rerender } = render(shown(true, <Host mode="client" rows={ALL} />));
      const said = record();
      advance(DELAY);
      await settle();
      act(() => screen.getByRole('checkbox', { name: 'Select all rows on this page' }).click());
      click('Select all 60 results');
      await settle();
      rerender(shown(false, <Host mode="client" rows={ALL} />));
      rerender(shown(true, <Host mode="client" rows={ALL} />));
      advance(5000);
      await settle();
      expect(said).toEqual(['Loading…', '60 selected (35 on other pages)']);
    });

    it('another wait that starts while hidden is a new one', async () => {
      const { rerender } = render(shown(true, <Host mode="server" rows={PAGE_1} />));
      advance(DELAY);
      expect(text()).toBe('Loading…');
      rerender(shown(false, <Host mode="server" rows={PAGE_1} />));
      await act(async () => rerender(shown(false, <Host mode="server" rows={PAGE_1} status="ready" />)));
      await act(async () => rerender(shown(false, <Host mode="server" rows={PAGE_1} />)));
      rerender(shown(true, <Host mode="server" rows={PAGE_1} />));
      const said = record();
      expect(text()).toBe('60 results');
      advance(DELAY);
      await settle();
      expect(said).toEqual(['Loading…']);
    });
  });

  it('server rendering: the region is empty in the markup, and the load is announced after hydration', async () => {
    const el = document.createElement('div');
    el.innerHTML = renderToString(<Host />);
    document.body.append(el);
    expect(text()).toBe('');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const root = await act(async () => hydrateRoot(el, <Host />));
    expect(text()).toBe('');
    advance(FRAME);
    expect(text()).toBe('Loading…');
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
    el.remove();
  });

  it.each(['plain', 'client', 'server'] as const)('%s: saying the load renders neither the table nor its rows', (mode) => {
    render(<Host mode={mode} rows={PAGE_1} />);
    const before = [tableRenders, cellRenders];
    expect(before[0]).toBeGreaterThan(0);
    expect(before[1]).toBeGreaterThan(0);
    advance(DELAY);
    expect(text()).toBe('Loading…');
    expect([tableRenders, cellRenders]).toEqual(before);
  });
});
