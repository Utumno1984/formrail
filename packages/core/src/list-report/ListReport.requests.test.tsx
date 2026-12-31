import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListReport, type ListReportProps } from './ListReport';
import { ListReportTable } from './ListReportTable';
import type { ListReportColumn } from './types';
import { useListReport } from './use-list-report';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Row {
  id: string;
  name: string;
  amount: number;
  note: string;
}

const COLUMNS: ListReportColumn<Row>[] = [
  { id: 'name', header: 'Name', accessor: (r) => r.name },
  { id: 'note', header: 'Note', accessor: (r) => r.note, align: 'center' },
  { id: 'amount', header: 'Amount', accessor: (r) => r.amount, align: 'end' },
];

const ROWS: Row[] = [
  { id: 'a', name: 'Alpha', amount: 1111.11, note: 'x' },
  { id: 'b', name: 'Beta', amount: 8888.88, note: 'y' },
];

function Host({ search, ...props }: Partial<Omit<ListReportProps<Row>, 'table'>> & { search?: string }) {
  const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, searchCommitDelay: null, defaultSearchQuery: search });
  return <ListReport table={table} title="Invoices" {...props} />;
}

const count = () => document.querySelector('[data-rop-count]');

describe('ListReport: showCount (#810)', () => {
  it('shows the count of a narrowed list by default and with showCount', () => {
    const { rerender } = render(<Host search="alp" />);
    expect(count()?.textContent).toBe('1 of 2');
    rerender(<Host search="alp" showCount />);
    expect(count()?.textContent).toBe('1 of 2');
  });

  it('showCount={false} renders no count element, even with a custom labels.count', () => {
    const custom = vi.fn(() => 'custom');
    render(<Host search="alp" showCount={false} labels={{ count: custom }} />);
    expect(count()).toBeNull();
    expect(screen.queryByText('custom')).toBeNull();
    expect(screen.queryByText('1 of 2')).toBeNull();
  });

  it('showCount={false} keeps the announcement of the number of results', async () => {
    render(<Host showCount={false} />);
    await userEvent.type(screen.getByRole('searchbox'), 'alp{Enter}');
    expect(screen.getByText('1 result')).toBeInTheDocument();
    expect(count()).toBeNull();
  });

  it('showCount does not reach the DOM', () => {
    const error = vi.spyOn(console, 'error');
    const { container } = render(<Host showCount={false} />);
    expect(container.querySelector('[showcount]')).toBeNull();
    expect(error).not.toHaveBeenCalled();
  });
});

describe('ListReport: labels.errorTone (#811)', () => {
  const tone = () => document.querySelector('[data-rop-state] .sr-only')?.textContent;

  it('is "Error" without it', () => {
    render(<Host status="error" />);
    expect(tone()).toBe('Error: ');
  });

  it('translates the hidden name of the tone', () => {
    render(<Host status="error" errorMessage="Caricamento fallito." labels={{ errorTone: 'Errore' }} />);
    expect(tone()).toBe('Errore: ');
    expect(screen.queryByText('Error:', { exact: false })).toBeNull();
  });
});

describe('ListReport: tabular figures in end-aligned columns (#1119)', () => {
  const cellsOf = (column: number) => [
    screen.getAllByRole('columnheader')[column]!,
    ...Array.from(document.querySelectorAll(`tbody > tr > td:nth-child(${column + 1})`)),
  ];

  it('header and cells of an end column have them, the others do not', () => {
    render(<Host />);
    expect(cellsOf(2)).toHaveLength(1 + ROWS.length);
    for (const cell of cellsOf(2)) expect(cell).toHaveClass('tabular-nums', 'text-end');
    for (const cell of [...cellsOf(0), ...cellsOf(1)]) expect(cell).not.toHaveClass('tabular-nums');
  });
});

describe('ListReport: the scroller reserves its scrollbar (#1120)', () => {
  const scroller = () => screen.getByRole('table').parentElement!;
  const heights = (clientHeight: number, tableHeight: number) => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(clientHeight);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(tableHeight);
  };

  it.each([
    ['room to spare', 600, 300, true],
    ['rows scrolled', 600, 900, true],
    ['as tall as its table (flow of the page)', 300, 300, false],
    ['a rounding pixel', 301, 300, false],
    ['two pixels of room', 302, 300, true],
  ])('%s: the room of the scrollbar is kept or not', (_name, clientHeight, tableHeight, bounded) => {
    heights(clientHeight, tableHeight);
    render(<Host />);
    expect(scroller().hasAttribute('data-rop-bounded')).toBe(bounded);
    expect(scroller()).toHaveClass('supports-[scrollbar-gutter:stable]:data-[rop-bounded]:[scrollbar-gutter:stable]');
  });
});

describe('ListReportTable with maxHeight (#1120)', () => {
  function Bounded({ maxHeight }: { maxHeight?: number }) {
    const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
    return <ListReportTable table={table} aria-label="Invoices" maxHeight={maxHeight} />;
  }

  it('keeps the room of the scrollbar from the start, and not without maxHeight', () => {
    const { rerender } = render(<Bounded maxHeight={400} />);
    const scroller = screen.getByRole('table').parentElement!;
    expect(scroller.style.scrollbarGutter).toBe('stable');
    rerender(<Bounded />);
    expect(scroller.style.scrollbarGutter).toBe('');
  });
});
