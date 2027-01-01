import { createRef } from 'react';
import { act, cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FilterPills, type FilterPillsProps } from './FilterPills';
import type { ListReportColumn, ListReportFilter, UseListReportOptions } from './types';
import { useListReport } from './use-list-report';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Row {
  id: string;
  open: boolean;
}

const ROWS: Row[] = [
  { id: 'a', open: true },
  { id: 'b', open: false },
];
const COLUMNS: ListReportColumn<Row>[] = [{ id: 'id', header: 'Id', accessor: (r) => r.id }];
const FILTERS: ListReportFilter<Row>[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open', predicate: (r) => r.open },
  { id: 'closed', label: 'Closed', predicate: (r) => !r.open },
];

type Extra = Partial<UseListReportOptions<Row>>;
type PillsProps = Partial<Omit<FilterPillsProps, 'table'>> & { ref?: React.Ref<HTMLButtonElement> };

function Harness({ options, pills }: { options?: Extra; pills?: PillsProps }) {
  const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, ...options });
  return (
    <>
      <FilterPills table={table} {...pills} />
      <ul>
        {table.rows.map((r) => (
          <li key={r.id}>{r.id}</li>
        ))}
      </ul>
    </>
  );
}

const radios = () => screen.getAllByRole('radio');
const listed = () => within(screen.getByRole('list')).queryAllByRole('listitem').map((li) => li.textContent);
const checked = () => radios().map((r) => r.getAttribute('aria-checked') === 'true');
const stops = () => radios().map((r) => r.tabIndex);

describe('FilterPills', () => {
  it('is a radiogroup named "Filters" by default, or by label, with no search landmark', () => {
    const { unmount } = render(<Harness />);
    expect(within(screen.getByRole('radiogroup', { name: 'Filters' })).getAllByRole('radio')).toHaveLength(3);
    expect(screen.queryByRole('search')).toBeNull();
    unmount();
    render(<Harness pills={{ label: 'Status' }} />);
    expect(screen.getByRole('radiogroup', { name: 'Status' })).toBeInTheDocument();
  });

  it('renders nothing with no filters', () => {
    const { container } = render(<FilterPills table={{ filters: [], filter: null, setFilter: vi.fn() }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('a move that lands on the same pill does not call setFilter', async () => {
    const setFilter = vi.fn();
    render(<FilterPills table={{ filters: [FILTERS[0]!], filter: 'all', setFilter }} />);
    screen.getByRole('radio').focus();
    await userEvent.keyboard('{ArrowRight}{ArrowLeft}{Home}{End}');
    expect(setFilter).not.toHaveBeenCalled();
  });

  it('a click selects the pill and the rows follow', async () => {
    const onFilterChange = vi.fn();
    render(<Harness options={{ onFilterChange }} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Closed' }));
    expect(onFilterChange).toHaveBeenCalledExactlyOnceWith('closed');
    expect(checked()).toEqual([false, false, true]);
    expect(listed()).toEqual(['b']);
  });

  it('one tab stop, arrows move and select with wrap-around, Home and End jump', async () => {
    render(<Harness options={{ defaultFilter: 'open' }} />);
    expect(stops()).toEqual([-1, 0, -1]);
    const [all, open, closed] = radios();
    open!.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(closed).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(all).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(closed).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(open).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(closed).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(all).toHaveFocus();
    expect(checked()).toEqual([true, false, false]);
    expect(stops()).toEqual([0, -1, -1]);
  });

  it('arrows, Home and End with Ctrl, Alt or Meta are left to the browser; alone their default is prevented', () => {
    const setFilter = vi.fn();
    render(<FilterPills table={{ filters: FILTERS, filter: 'open', setFilter }} />);
    const open = radios()[1]!;
    open.focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']) {
      for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
        // `fireEvent` returns false when the default was prevented.
        expect(fireEvent.keyDown(open, { key, [modifier]: true })).toBe(true);
      }
    }
    expect(setFilter).not.toHaveBeenCalled();
    expect(open).toHaveFocus();
    // Alone, each arrow is consumed: the page does not scroll.
    for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']) expect(fireEvent.keyDown(open, { key })).toBe(false);
  });

  it('in dir="rtl" Right and Left are swapped', async () => {
    render(
      <div dir="rtl">
        <Harness options={{ defaultFilter: 'open' }} />
      </div>,
    );
    radios()[1]!.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(radios()[0]).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(radios()[1]).toHaveFocus();
  });

  it('a filter changed from outside moves the checked pill and the tab stop, with no echo', () => {
    const onFilterChange = vi.fn();
    const { rerender } = render(<Harness options={{ filter: 'all', onFilterChange }} />);
    rerender(<Harness options={{ filter: 'closed', onFilterChange }} />);
    expect(checked()).toEqual([false, false, true]);
    expect(stops()).toEqual([-1, -1, 0]);
    expect(onFilterChange).not.toHaveBeenCalled();
  });

  it('a filter that disappears from `filters` leaves the tab stop on the first pill', () => {
    const { rerender } = render(<Harness options={{ filter: 'closed' }} />);
    rerender(<Harness options={{ filter: 'closed', filters: FILTERS.slice(0, 2) }} />);
    expect(stops()).toEqual([0, -1]);
    expect(checked()).toEqual([false, false]);
  });

  it('ref points to the pill that holds the tab stop and follows it', async () => {
    const ref = createRef<HTMLButtonElement>();
    const { unmount } = render(<Harness pills={{ ref }} />);
    expect(ref.current).toBe(radios()[0]);
    await userEvent.click(radios()[2]!);
    expect(ref.current).toBe(radios()[2]);
    await userEvent.click(radios()[1]!);
    expect(ref.current).toBe(radios()[1]);
    act(() => document.body.focus());
    act(() => ref.current!.focus());
    expect(radios()[1]).toHaveFocus();
    unmount();
    expect(ref.current).toBeNull();
  });

  it('className is merged on the group; its own props do not reach the DOM', () => {
    render(<Harness pills={{ className: 'gap-0 custom', label: 'L' }} />);
    const group = screen.getByRole('radiogroup');
    expect(group.classList).toContain('custom');
    expect(group.classList).toContain('gap-0');
    expect(group.classList).not.toContain('gap-2');
    expect(group.outerHTML).not.toMatch(/\s(table|label|classname)=/i);
  });

  it('renders on the server and hydrates without a mismatch', async () => {
    const app = <Harness options={{ defaultFilter: 'open' }} />;
    const container = document.createElement('div');
    container.innerHTML = renderToString(app);
    expect(container.querySelectorAll('[role="radio"]')).toHaveLength(3);
    document.body.appendChild(container);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recovered = vi.fn();
    const root = await act(async () => hydrateRoot(container, app, { onRecoverableError: recovered }));
    expect(recovered).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
    container.remove();
  });
});
