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

  // jsdom does not lay out the style sheet: the rule is on the container, and the e2e test reads the computed style.
  it('one rule on the container reaches the header and the cells of an end column, and no other cell', () => {
    render(<Host />);
    const scroller = screen.getByRole('table').parentElement!;
    const variant = Array.from(scroller.classList).find((name) => name.endsWith(':tabular-nums'))!;
    const selector = /^\[:where\(&_(.+)\)\]:tabular-nums$/.exec(variant)![1]!;
    expect(Array.from(scroller.querySelectorAll(selector))).toEqual(cellsOf(2));
    expect(cellsOf(2)).toHaveLength(1 + ROWS.length);
  });

  it('adds no class to the cells', () => {
    render(<Host />);
    for (const cell of cellsOf(2)) expect(cell).not.toHaveClass('tabular-nums');
  });
});

describe('ListReport: scrollbarGutter (#1120)', () => {
  const CLASS = 'overflow-y-scroll';
  const scroller = () => screen.getByRole('table').parentElement!;

  function Bare({ gutter, className }: { gutter?: 'auto' | 'stable'; className?: string }) {
    const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
    return <ListReportTable table={table} aria-label="Invoices" scrollbarGutter={gutter} className={className} />;
  }

  it.each([
    ['not given', undefined, false],
    ['auto', 'auto' as const, false],
    ['stable', 'stable' as const, true],
  ])('%s: the scroller keeps the room of its scrollbar or not', (_name, gutter, kept) => {
    for (const element of [<Host key="report" scrollbarGutter={gutter} />, <Bare key="table" gutter={gutter} />]) {
      const view = render(element);
      expect(scroller().classList.contains(CLASS)).toBe(kept);
      // Nothing of the prop reaches the DOM.
      expect(view.container.querySelector('[scrollbargutter], [scrollbarGutter]')).toBeNull();
      view.unmount();
    }
  });

  it('stable: an overflow class of the consumer wins, on screen and on paper', () => {
    const { rerender } = render(<Bare gutter="stable" />);
    expect(scroller().classList.contains('print:overflow-y-auto')).toBe(true);
    rerender(<Bare gutter="stable" className="overflow-visible" />);
    expect(scroller().classList.contains(CLASS)).toBe(false);
    rerender(<Bare gutter="stable" className="print:overflow-visible" />);
    expect(scroller().classList.contains(CLASS)).toBe(true);
    expect(scroller().classList.contains('print:overflow-y-auto')).toBe(false);
  });
});
