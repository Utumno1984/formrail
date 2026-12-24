import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import type { ListReportColumn, ListReportFilter } from './types';
import { useListReport } from './use-list-report';

// #400, part 4: with client-side pagination a page change only takes another slice of the results.
interface Item {
  id: string;
  name: string;
}
const ROWS: Item[] = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, name: `Item ${(i * 37) % 200}` }));

it('a page change does not filter, search or sort the rows again', () => {
  const accessor = vi.fn((r: Item) => r.name);
  const predicate = vi.fn(() => true);
  const columns: ListReportColumn<Item>[] = [{ id: 'name', header: 'Name', accessor }];
  const filters: ListReportFilter<Item>[] = [{ id: 'some', label: 'Some', predicate }];
  const { result } = renderHook(() =>
    useListReport({
      rows: ROWS, columns, filters, getRowId: (r) => r.id, paginated: true, pageSize: 25,
      defaultSort: { columnId: 'name', direction: 'asc' }, defaultSearchQuery: 'item',
    }),
  );
  // The three stages did run at mount: the row values are read by the search and by the sort.
  expect(predicate.mock.calls.length).toBeGreaterThanOrEqual(200);
  expect(accessor.mock.calls.length).toBeGreaterThanOrEqual(400);
  accessor.mockClear();
  predicate.mockClear();
  act(() => result.current.pagination?.setPage(2));
  expect(result.current.rows.map((r) => r.name)).toEqual(Array.from({ length: 25 }, (_, i) => `Item ${25 + i}`));
  expect(predicate).not.toHaveBeenCalled();
  expect(accessor).not.toHaveBeenCalled();
});
