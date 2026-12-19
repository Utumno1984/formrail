import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListReportColumn } from '../list-report/types';
import type { RecordModuleList } from './record-module';
import { RecordListView } from './RecordListView';
import { createMemoryRouter, ShowcaseRouterContext, type ShowcaseRouter } from './showcase-router';

// #1112: the showcase list keeps ONE `columns` for its whole life: a filter, a search or a sort renders no row that did
// not change (a sort moves rows without rendering them), and every row link's `href` still carries the current list
// parameters. Two neutral modules, never the ones of a story.
vi.mock('./showcase-modules', () => ({ SHOWCASE_MODULES: ['alpha', 'beta'] }));

interface Item {
  id: string;
  name: string;
  amount: number;
  even: boolean;
}

// Distinct names (the search) and amounts in another order than the ids (the sort).
const ITEMS: Item[] = Array.from({ length: 12 }, (_, i) => ({
  id: `a-${i + 1}`,
  name: `${i % 3 === 0 ? 'Kiwi' : 'Pear'} ${i + 1}`,
  amount: ((i * 7) % 12) * 10,
  even: (i + 1) % 2 === 0,
}));

/** The rows that rendered, by id: a row's Amount cell runs exactly when the row renders. */
let rendered: string[] = [];

const COLUMNS: readonly ListReportColumn<Item>[] = [
  { id: 'name', header: 'Name', accessor: (r) => r.name, searchable: true },
  {
    id: 'amount',
    header: 'Amount',
    accessor: (r) => r.amount,
    cell: (r) => {
      rendered.push(r.id);
      return String(r.amount);
    },
  },
];
const LIST: RecordModuleList<Item> = {
  columns: COLUMNS,
  filters: [
    { id: 'all', label: 'All' },
    { id: 'even', label: 'Even', predicate: (r) => r.even },
  ],
  linkColumn: 'name',
  labels: {},
};
const MODULE = { name: 'alpha', noun: { one: 'item', many: 'items' }, recordName: (r: Item) => r.name, list: LIST };
const STORE = { list: () => Promise.resolve(ITEMS) };
const onOpen = () => undefined;

function renderList(router?: ShowcaseRouter) {
  const list = <RecordListView module={MODULE} store={STORE} history="replace" returning={false} returnedFrom={null} onOpen={onOpen} />;
  const wrap = (node: ReactNode) => (router ? <ShowcaseRouterContext.Provider value={router}>{node}</ShowcaseRouterContext.Provider> : node);
  return render(wrap(list));
}

const links = () => screen.queryAllByRole('link') as HTMLAnchorElement[];
const ids = () => links().map((a) => a.dataset.recordId);
/** The list parameters an `href` carries, and its route. */
const hrefParams = (a: HTMLAnchorElement) => {
  const params = new URL(a.getAttribute('href') ?? '', 'http://x/').searchParams;
  return [params.get('alpha.filter'), params.get('alpha.q'), params.get('alpha.sort'), params.get('module'), params.get('record')];
};

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe('RecordListView: stable columns (#1112)', () => {
  for (const kind of ['window', 'memory'] as const) {
    it(`filter, search and sort keep the columns and re-render no unchanged row (${kind} router)`, async () => {
      window.history.replaceState(null, '', '/');
      const router = kind === 'memory' ? createMemoryRouter() : undefined;
      renderList(router);
      await waitFor(() => expect(links()).toHaveLength(12));
      expect(rendered.length).toBeGreaterThanOrEqual(12);

      // A pill: the six even rows stay and none of them renders.
      rendered = [];
      await userEvent.click(screen.getByRole('radio', { name: 'Even' }));
      await waitFor(() => expect(links()).toHaveLength(6));
      expect(rendered).toEqual([]);

      // A search applied with Enter: the rows that still match do not render.
      await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'Pear{Enter}');
      await waitFor(() => expect(links()).toHaveLength(4));
      expect(rendered).toEqual([]);

      // A sort moves the rows: their order changes, none of them renders.
      const before = ids();
      await userEvent.click(screen.getByRole('button', { name: 'Amount' }));
      await waitFor(() => expect(ids()).not.toEqual(before));
      expect([...ids()].sort()).toEqual([...before].sort());
      expect(rendered).toEqual([]);

      // Every href carries the current parameters (written in place, the rows did not render).
      const sort = new URLSearchParams(router ? router.search() : window.location.search).get('alpha.sort');
      expect(sort).toMatch(/^amount\.(asc|desc)$/);
      for (const a of links()) expect(hrefParams(a)).toEqual(['even', 'Pear', sort, 'alpha', a.dataset.recordId]);
    });
  }

  // One gesture at a time, from a fresh list: the rows that stay do not render, so only the in-place rewrite can put the
  // new parameter in their href (each parameter must trigger it on its own, not only after a later sort).
  const GESTURES = [
    {
      name: 'a search alone',
      run: () => userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'Pear{Enter}'),
      rows: 8,
      sorts: false,
      expected: (sort: string | null) => [null, 'Pear', sort],
    },
    {
      name: 'a pill alone',
      run: () => userEvent.click(screen.getByRole('radio', { name: 'Even' })),
      rows: 6,
      sorts: false,
      expected: (sort: string | null) => ['even', null, sort],
    },
    {
      name: 'a sort alone',
      run: () => userEvent.click(screen.getByRole('button', { name: 'Amount' })),
      rows: 12,
      sorts: true,
      expected: (sort: string | null) => [null, null, sort],
    },
  ] as const;
  for (const kind of ['window', 'memory'] as const) {
    for (const gesture of GESTURES) {
      it(`${gesture.name} writes the new parameters into every row's href, no row rendered (${kind} router)`, async () => {
        window.history.replaceState(null, '', '/');
        const router = kind === 'memory' ? createMemoryRouter() : undefined;
        renderList(router);
        await waitFor(() => expect(links()).toHaveLength(12));
        for (const a of links()) expect(hrefParams(a)).toEqual([null, null, null, 'alpha', a.dataset.recordId]);
        const before = ids();
        rendered = [];
        await gesture.run();
        await waitFor(() => expect(links()).toHaveLength(gesture.rows));
        // A sort moves the rows: wait for the new order.
        if (gesture.sorts) await waitFor(() => expect(ids()).not.toEqual(before));
        expect(rendered).toEqual([]);
        const sort = new URLSearchParams(router ? router.search() : window.location.search).get('alpha.sort');
        if (gesture.sorts) expect(sort).toMatch(/^amount\.(asc|desc)$/);
        else expect(sort).toBeNull();
        for (const a of links()) expect(hrefParams(a)).toEqual([...gesture.expected(sort), 'alpha', a.dataset.recordId]);
      });
    }
  }

  it('a row that comes back after a filter is rendered with the current parameters in its href', async () => {
    window.history.replaceState(null, '', '/');
    renderList();
    await waitFor(() => expect(links()).toHaveLength(12));
    await userEvent.click(screen.getByRole('button', { name: 'Amount' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Even' }));
    await waitFor(() => expect(links()).toHaveLength(6));
    rendered = [];
    await userEvent.click(screen.getByRole('radio', { name: 'All' }));
    await waitFor(() => expect(links()).toHaveLength(12));
    // Only the six rows that were not on screen render (mounted again).
    expect([...rendered].sort()).toEqual(ITEMS.filter((r) => !r.even).map((r) => r.id).sort());
    const sort = new URLSearchParams(window.location.search).get('alpha.sort');
    expect(sort).toMatch(/^amount\.(asc|desc)$/);
    for (const a of links()) expect(hrefParams(a)).toEqual([null, null, sort, 'alpha', a.dataset.recordId]);
  });

  it('a focused link gets the new href in place when the parameters change (Back)', async () => {
    const router = createMemoryRouter({ initial: '?alpha.q=Pear' });
    renderList(router);
    await waitFor(() => expect(links()).toHaveLength(8));
    // A sort written with `push`, then Back while a link has the focus: the parameters change under the link.
    act(() => router.listAdapter!.write(new URLSearchParams('alpha.q=Pear&alpha.sort=amount.desc'), 'push'));
    await waitFor(() => expect(hrefParams(links()[0]!)[2]).toBe('amount.desc'));
    const link = links().find((a) => a.dataset.recordId === 'a-2')!;
    link.focus();
    rendered = [];
    act(() => router.go(-1));
    await waitFor(() => expect(hrefParams(link)[2]).toBeNull());
    expect(hrefParams(link)).toEqual([null, 'Pear', null, 'alpha', 'a-2']);
    expect(link).toHaveFocus();
    expect(link.isConnected).toBe(true);
    expect(rendered).toEqual([]);
  });
});
