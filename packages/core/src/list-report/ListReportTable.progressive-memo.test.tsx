import { useState } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListReportTable, type ListReportTableLabels } from './ListReportTable';
import { useProgressiveRows } from './list-report-progressive-rows';
import type { ListReportColumn, UseListReportReturn } from './types';
import { useListReport } from './use-list-report';

// One call of the hook is one render of the progressive body (#1112 part 5c): the spy is the real hook.
vi.mock('./list-report-progressive-rows', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./list-report-progressive-rows')>();
  return { ...actual, useProgressiveRows: vi.fn(actual.useProgressiveRows) };
});

interface Item {
  id: string;
  name: string;
}

const COLUMNS: ListReportColumn<Item>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];
const ROWS: Item[] = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, name: `Item ${i}` }));

function holdFrames() {
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    queue.set(nextId, cb);
    nextId += 1;
    return nextId - 1;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    queue.delete(id);
  });
  return {
    release() {
      const batch = [...queue.values()];
      queue.clear();
      act(() => {
        for (const cb of batch) cb(performance.now());
      });
    },
  };
}

const bodyRenders = () => vi.mocked(useProgressiveRows).mock.calls.length;
const dataRows = () => [...screen.getByRole('table', { name: 'Items' }).querySelectorAll('tbody tr:not([aria-hidden])')];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(useProgressiveRows).mockClear();
});

describe('ListReportTable progressive body', () => {
  it('a render of the table that changes nothing of its body renders neither the body nor its spacer', () => {
    const frames = holdFrames();
    let setLabels: (labels: Partial<ListReportTableLabels>) => void = () => {};
    // The table's owner renders once: its child renders the table again with the same table object.
    function Child({ table }: { table: UseListReportReturn<Item> }) {
      const [labels, set] = useState<Partial<ListReportTableLabels>>({});
      setLabels = set;
      return <ListReportTable table={table} aria-label="Items" labels={labels} />;
    }
    function Owner() {
      const table = useListReport<Item>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
      return <Child table={table} />;
    }
    render(<Owner />);
    expect(dataRows()).toHaveLength(30);
    const atMount = bodyRenders();
    expect(atMount).toBeGreaterThan(0);
    // A new labels object with the same values, then a new `resultCount` (read by the Shell only): the body is skipped.
    act(() => setLabels({}));
    expect(bodyRenders()).toBe(atMount);
    act(() => setLabels({ resultCount: (n) => `${n} items` }));
    expect(bodyRenders()).toBe(atMount);
    // A frame renders the body (it holds the count).
    frames.release();
    expect(dataRows()).toHaveLength(60);
    const afterFrame = bodyRenders();
    expect(afterFrame).toBeGreaterThan(atMount);
    // A label the rows read is a change of the body.
    act(() => setLabels({ resultCount: (n) => `${n} items`, selectRow: (label) => `Pick ${label}` }));
    expect(bodyRenders()).toBeGreaterThan(afterFrame);
  });
});
