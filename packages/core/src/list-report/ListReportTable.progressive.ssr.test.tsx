import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListReportTable } from './ListReportTable';
import type { ListReportColumn } from './types';
import { useListReport } from './use-list-report';

interface Item {
  id: string;
  name: string;
}
const ROWS: Item[] = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, name: `Item ${i}` }));
const COLUMNS: ListReportColumn<Item>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];

function Table() {
  const table = useListReport<Item>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, selectable: true });
  return <ListReportTable table={table} aria-label="Items" progressiveRows />;
}

// What @testing-library/react sets up: `act` from 'react' needs it.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const dataRows = (root: HTMLElement) => root.querySelectorAll('tbody tr:not([aria-hidden])');

afterEach(() => {
  vi.restoreAllMocks();
  delete (document as { visibilityState?: unknown }).visibilityState;
});

/** Hydrates the server HTML of `<Table />` in a fresh container; returns it with the errors React reported. */
async function hydrate() {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const recoverable = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  container.innerHTML = renderToString(<Table />);
  const server = { rows: dataRows(container).length, spacers: container.querySelectorAll('tr[data-rop-pending]').length };
  let root: ReturnType<typeof hydrateRoot> | undefined;
  await act(async () => {
    root = hydrateRoot(container, <Table />, { onRecoverableError: recoverable });
  });
  return { container, server, errors, recoverable, unmount: () => act(() => root!.unmount()) };
}

describe('ListReportTable progressiveRows on the server and at hydration', () => {
  it('server HTML, hydration without mismatch, completion after hydration', async () => {
    const queue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => queue.push(cb));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    const { container, server, errors, recoverable, unmount } = await hydrate();
    try {
      // The server HTML: the first 30 rows and the spacer.
      expect(server).toEqual({ rows: 30, spacers: 1 });
      expect(recoverable).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      // Hydrated: the same rows, then the frames mount the others.
      expect(dataRows(container)).toHaveLength(30);
      expect(container.querySelector('[data-rop-rows-pending]')).not.toBeNull();
      for (let frame = 0; frame < 6; frame += 1) {
        const batch = queue.splice(0);
        act(() => batch.forEach((cb) => cb(performance.now())));
      }
      expect(dataRows(container)).toHaveLength(200);
      expect(container.querySelector('[data-rop-rows-pending]')).toBeNull();
      expect(container.querySelector('tr[data-rop-pending]')).toBeNull();
    } finally {
      unmount();
      container.remove();
    }
  });

  it('hydrated in a hidden page: the server rows first, every row right after, without a mismatch', async () => {
    const raf = vi.spyOn(window, 'requestAnimationFrame');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    const { container, server, errors, recoverable, unmount } = await hydrate();
    try {
      expect(server).toEqual({ rows: 30, spacers: 1 });
      expect(recoverable).not.toHaveBeenCalled();
      expect(errors).not.toHaveBeenCalled();
      expect(dataRows(container)).toHaveLength(200);
      expect(container.querySelector('[data-rop-rows-pending]')).toBeNull();
      expect(raf).not.toHaveBeenCalled();
    } finally {
      unmount();
      container.remove();
    }
  });

  it('hydrated in a hidden page with the spacer in view: every row, the rows in view do not undo it', async () => {
    vi.spyOn(window, 'requestAnimationFrame');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    // The spacer in view at the hydration: the layout effect that adds the rows in view runs after the one that mounts
    // every row (no frame comes in a hidden page), and must not lower that count.
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(2400);
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('tr[data-rop-pending]')) return rect(1000, 170 * 47);
      if (this.matches('div[tabindex]')) return rect(0, 9400);
      return original.call(this);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(9400);
    const { container, server, recoverable, unmount } = await hydrate();
    try {
      expect(server).toEqual({ rows: 30, spacers: 1 });
      expect(recoverable).not.toHaveBeenCalled();
      expect(dataRows(container)).toHaveLength(200);
      expect(container.querySelector('tr[data-rop-pending]')).toBeNull();
    } finally {
      unmount();
      container.remove();
    }
  });
});
