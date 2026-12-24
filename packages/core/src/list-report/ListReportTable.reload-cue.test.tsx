import { StrictMode, type ComponentProps } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListReportTable } from './ListReportTable';
import type { ListReportColumn } from './types';
import { useListReport } from './use-list-report';

interface Item {
  id: string;
}

const ROWS: Item[] = [{ id: 'a' }, { id: 'b' }];
let cellRenders = 0;
let tableRenders = 0;
const COLUMNS: ListReportColumn<Item>[] = [
  {
    id: 'id',
    header: 'Code',
    accessor: (r) => r.id,
    cell: (r) => {
      cellRenders += 1;
      return r.id;
    },
  },
];

type Props = Partial<Omit<ComponentProps<typeof ListReportTable<Item>>, 'table'>> & { rows?: Item[] };

function Host({ rows = ROWS, ...props }: Props) {
  const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
  // The header asks for these at every render of the table's shell.
  const counted = {
    ...table,
    getHeaderProps: (id: string) => {
      tableRenders += 1;
      return table.getHeaderProps(id);
    },
  };
  return <ListReportTable table={counted} aria-label="Records" {...props} />;
}

const line = () => document.querySelector('[data-rop-reload]');
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  cellRenders = 0;
  tableRenders = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Loading with rows until the line is on screen. */
function shownLine(props: Props = {}) {
  const view = render(<Host status="loading" {...props} />);
  advance(300);
  expect(line()).not.toBeNull();
  return view;
}

describe('ListReportTable reload cue', () => {
  it('appears after 300 ms of loading with rows, not before', () => {
    render(<Host status="loading" />);
    advance(299);
    expect(line()).toBeNull();
    advance(1);
    expect(line()).not.toBeNull();
  });

  it('an answer before the delay shows nothing, also when loading repeats', () => {
    const { rerender } = render(<Host status="loading" />);
    for (let i = 0; i < 3; i += 1) {
      advance(200);
      rerender(<Host status="ready" />);
      advance(200);
      expect(line()).toBeNull();
      rerender(<Host status="loading" />);
    }
    advance(299);
    expect(line()).toBeNull();
  });

  it('stays at least 500 ms once shown', () => {
    const { rerender } = shownLine();
    rerender(<Host status="ready" />);
    advance(499);
    expect(line()).not.toBeNull();
    advance(1);
    expect(line()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a long load ends with the line: no extra stay', () => {
    const { rerender } = shownLine();
    advance(5000);
    expect(line()).not.toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    rerender(<Host status="ready" />);
    expect(line()).toBeNull();
  });

  it('loading again within the minimum stay keeps the same line, with no new delay or stay', () => {
    const { rerender } = shownLine();
    const first = line();
    advance(100);
    rerender(<Host status="ready" />);
    advance(100);
    rerender(<Host status="loading" />);
    expect(line()).toBe(first);
    advance(300);
    expect(line()).toBe(first);
    rerender(<Host status="ready" />);
    expect(line()).toBeNull();
  });

  it.each<[string, Props]>([
    ['an error', { status: 'error' }],
    ['a table left without rows', { status: 'ready', rows: [] }],
    ['a load left without rows (skeletons)', { status: 'loading', rows: [] }],
  ])('%s removes it at once, and the next load waits the delay again', (_name, next) => {
    const { rerender } = shownLine();
    rerender(<Host {...next} />);
    expect(line()).toBeNull();
    rerender(<Host status="loading" />);
    expect(line()).toBeNull();
    advance(299);
    expect(line()).toBeNull();
    advance(1);
    expect(line()).not.toBeNull();
  });

  it('rows that arrive while still loading wait the delay from then', () => {
    const { rerender } = render(<Host rows={[]} status="loading" />);
    advance(1000);
    rerender(<Host status="loading" />);
    advance(299);
    expect(line()).toBeNull();
    advance(1);
    expect(line()).not.toBeNull();
  });

  it('a load without rows never shows it', () => {
    render(<Host rows={[]} status="loading" />);
    advance(2000);
    expect(line()).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('works in StrictMode', () => {
    const { rerender } = render(<Host status="loading" />, { wrapper: StrictMode });
    advance(300);
    expect(line()).not.toBeNull();
    rerender(<Host status="ready" />);
    advance(500);
    expect(line()).toBeNull();
  });

  it.each([100, 400])('unmounting after %i ms leaves no timer', (ms) => {
    const { unmount } = render(<Host status="loading" />);
    advance(ms);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('its timers render neither the table nor the rows', () => {
    const { rerender } = render(<Host status="loading" />);
    const before = [tableRenders, cellRenders];
    advance(300);
    expect(line()).not.toBeNull();
    advance(1000);
    expect([tableRenders, cellRenders]).toEqual(before);
    rerender(<Host status="ready" />);
    expect(line()).toBeNull();
  });

  it('is a hidden indeterminate progress bar; aria-busy and the announcement are as before', () => {
    const { rerender, container } = render(<Host status="ready" />);
    rerender(<Host status="loading" labels={{ loading: 'Fetching' }} />);
    advance(300);
    expect(line()).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('progressbar')).toBeNull();
    const bar = screen.getByRole('progressbar', { hidden: true });
    expect(bar).toHaveAttribute('aria-label', 'Fetching');
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(bar).toHaveAttribute('dir', 'ltr');
    expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelector('[aria-live]')).toHaveTextContent('Fetching');
  });

  it('hangs at the measured height of the header, and follows it', () => {
    let height = 45;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'THEAD' ? height : 0;
    });
    const callbacks: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          callbacks.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    shownLine();
    const variable = () => (line() as HTMLElement).style.getPropertyValue('--rop-list-report-head-height');
    expect(variable()).toBe('45px');
    height = 70;
    act(() => callbacks.forEach((callback) => callback()));
    expect(variable()).toBe('70px');
    vi.unstubAllGlobals();
  });

  it('its layer is not taken for the table by the shades of the hidden columns', () => {
    const callbacks: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          callbacks.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { height: this.tagName === 'TABLE' ? 120 : 0 } as DOMRect;
    });
    shownLine();
    act(() => callbacks.forEach((callback) => callback()));
    const shades = document.querySelector('[data-rop-overflow-edges]') as HTMLElement;
    expect(shades.style.getPropertyValue('--rop-list-report-edge-height')).toBe('120px');
    vi.unstubAllGlobals();
  });

  it('renders nothing on the server', () => {
    const html = renderToString(<Host status="loading" />);
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('data-rop-reload');
  });
});
