import { StrictMode, act, version } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ListReport } from '../../packages/core/src/list-report/ListReport';
import type { ListReportTableStatus } from '../../packages/core/src/list-report/ListReportTableShell';
import { useListReport } from '../../packages/core/src/list-report/use-list-report';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Item {
  id: string;
}
const NONE: Item[] = [];
const ROWS: Item[] = [{ id: 'a' }, { id: 'b' }];
const COLUMNS = [{ id: 'id', header: 'Id', accessor: (r: Item) => r.id }];

function Host({ paginated, status }: { paginated: boolean; status: ListReportTableStatus }) {
  const base = { rows: status === 'ready' ? ROWS : NONE, columns: COLUMNS, getRowId: (r: Item) => r.id };
  const table = useListReport<Item>(paginated ? { ...base, paginated: true } : base);
  return <ListReport title="Items" table={table} status={status} />;
}

const text = () => document.querySelector('[aria-live]')!.textContent;
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
let unmount = () => {};
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  act(() => unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
});

it.each([
  { paginated: false, silent: 0, delay: 20 },
  { paginated: true, silent: 999, delay: 1 },
])('mounted loading, paginated $paginated: announced once, then the results', ({ paginated, silent, delay }) => {
  expect(version).toMatch(/^18\./);
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  unmount = () => root.unmount();
  const update = (status: ListReportTableStatus) =>
    act(() =>
      root.render(
        <StrictMode>
          <Host paginated={paginated} status={status} />
        </StrictMode>,
      ),
    );
  update('loading');
  advance(silent);
  expect(text()).toBe('');
  advance(delay);
  expect(text()).toBe('Loading…');
  expect(vi.getTimerCount()).toBe(0);
  update('ready');
  expect(text()).toBe('2 results');
});
