import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryUrlAdapter } from '../internal/memory-url-adapter';
import { ListReport, type ListReportProps } from './ListReport';
import type { ListReportColumn, ListReportFilter, ListReportSelection } from './types';
import { useListReport } from './use-list-report';
import { useListReportUrlState, type ListReportUrlAdapter } from './use-list-report-url-state';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

interface Row {
  id: string;
  number: string;
  open: boolean;
}

const ROWS: Row[] = [
  { id: 'a', number: 'INV-1', open: true },
  { id: 'b', number: 'INV-2', open: false },
  { id: 'c', number: 'INV-3', open: true },
  { id: 'd', number: 'INV-4', open: false },
];
const COLUMNS: ListReportColumn<Row>[] = [{ id: 'number', header: 'Number', accessor: (r) => r.number }];
const FILTERS: ListReportFilter<Row>[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open', predicate: (r) => r.open },
  { id: 'none', label: 'None', predicate: () => false },
];

type HostProps = Partial<Omit<ListReportProps<Row>, 'table'>> & {
  selectable?: boolean;
  rows?: Row[];
  defaultSelectedIds?: ReadonlySet<string>;
  onSelectedIdsChange?: (ids: ReadonlySet<string>) => void;
};

function Host({ selectable, rows = ROWS, defaultSelectedIds, onSelectedIdsChange, ...props }: HostProps) {
  const table = useListReport<Row>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: FILTERS,
    searchCommitDelay: null,
    selectable,
    defaultSelectedIds,
    onSelectedIdsChange,
  });
  return <ListReport table={table} title="Invoices" {...props} />;
}

const bar = () => screen.getByRole('group', { name: 'Selection Invoices' });
const noBar = () => expect(screen.queryByRole('group', { name: 'Selection Invoices' })).toBeNull();
const headerBox = () => screen.getByRole('checkbox', { name: 'Select all results' });
const rowBox = (n: number) => screen.getByRole('checkbox', { name: `Select INV-${n}` });
const pill = (name: string) => screen.getByRole('radio', { name });
// Found by its text: while hidden it has no accessible name.
const clearSelection = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Clear selection' });

describe('<ListReport> without selectable', () => {
  // Nothing of the selection is in the floorplan without `selectable`.
  it('renders the same DOM as before the selection existed', () => {
    const { container } = render(<Host actions={<button type="button">New</button>} />);
    expect(container.innerHTML).toMatchSnapshot();
  });

  it('has no selection bar and ignores bulkActions', () => {
    const bulkActions = vi.fn(() => <button type="button">Approve</button>);
    const { container } = render(<Host bulkActions={bulkActions} />);
    expect(screen.queryByRole('group', { name: /Selection/ })).toBeNull();
    expect(container.querySelector('[data-rop-selection-bar]')).toBeNull();
    expect(bulkActions).not.toHaveBeenCalled();
    expect(container.innerHTML).not.toMatch(/bulkactions/i);
  });
});

describe('<ListReport> selection bar', () => {
  it.each([
    ['bulkActions', { bulkActions: () => <button type="button">Approve</button> }, true],
    ['bulkActionItems', { bulkActionItems: () => [{ id: 'approve', label: 'Approve', onSelect: () => {} }] }, true],
    ['no action', {}, false],
    ['bulkActions that give nothing', { bulkActions: () => null }, false],
    // As the Pro passes it: its action is in the slot of the free ones, but not displayed below 640px.
    ['the "Select all" action of the Pro and bulkActionItems', { selectAllWhenPartial: {}, bulkActionItems: () => [{ id: 'approve', label: 'Approve', onSelect: () => {} }] }, true],
    ['bulkActionItems that give nothing', { bulkActionItems: () => [] }, false],
  ])('without pagination, below 640px, it wraps only with actions (%s)', (_, props, wraps) => {
    render(<Host selectable defaultSelectedIds={new Set(['a'])} {...props} />);
    expect(bar().classList.contains('max-sm:flex-wrap')).toBe(wraps);
    // The actions do not take a line of their own, as with pagination: they stay beside the count when they fit.
    expect(bar().innerHTML).not.toContain('max-sm:basis-full');
  });

  it('without pagination, below 640px, free actions and actions as data together: one group, and only together', () => {
    const free = { bulkActions: () => <button type="button">Approve</button> };
    const data = { bulkActionItems: () => [{ id: 'export', label: 'Export', onSelect: () => {} }] };
    const grouped = /max-sm:(justify-end|ps-2|-ms-2|me-auto|max-w-|not-has-|min-w-0|flex-none)/;
    const selected = new Set(['a']);
    const { rerender } = render(<Host selectable defaultSelectedIds={selected} {...free} {...data} />);
    expect(bar()).toHaveClass('max-sm:flex-wrap', 'max-sm:justify-end', 'max-sm:ps-2');
    for (const props of [free, { ...free, bulkActionItems: () => [] }]) {
      rerender(<Host selectable bulkActionItems={undefined} {...props} />);
      expect(bar().outerHTML).not.toMatch(grouped);
    }
  });

  it('without pagination, below 640px, actions as data only: their box counts for the least room they can do with', () => {
    const data = { bulkActionItems: () => [{ id: 'export', label: 'Export', onSelect: () => {} }] };
    const least = /--rop-overflow-least/;
    const box = () => within(bar()).getByRole('toolbar').parentElement!;
    const count = () => bar().querySelector('[data-rop-selection-count]')!;
    const { rerender } = render(<Host selectable defaultSelectedIds={new Set(['a'])} {...data} />);
    for (const props of [data, { ...data, bulkActions: () => null }]) {
      rerender(<Host selectable bulkActions={undefined} {...props} />);
      expect(bar()).toHaveClass('max-sm:flex-wrap', 'max-sm:justify-end', 'max-sm:ps-2');
      expect(box().className).toMatch(least);
      expect(box().style.getPropertyValue('--rop-overflow-least')).not.toBe('');
      expect(count()).toHaveClass('max-sm:max-w-max', 'max-sm:basis-[10ch]');
    }
    // The empty slot of the free actions counts for nothing when the lines are made.
    expect(box().previousElementSibling).toHaveClass('ms-auto', 'max-sm:-ms-2', 'max-sm:basis-0');
    // Next to free actions, and with pagination, the other rules hold.
    rerender(<Host selectable {...data} bulkActions={() => <button type="button">Approve</button>} />);
    expect(box().className).not.toMatch(least);
    expect(count()).not.toHaveClass('max-sm:max-w-max');
    expect(box().previousElementSibling).not.toHaveClass('max-sm:-ms-2');
  });

  it.each([
    ['a destructive action', [{ tone: 'danger' }], 'fixed'],
    ['an action said to be always there', [{ overflow: 'always' }], 'fixed'],
    ['an action that never leaves the line', [{ overflow: 'never' }], 'fixed'],
    ['a destructive action that never leaves the line', [{ tone: 'danger', overflow: 'never' }], 'fixed'],
    ['one that never leaves the line and a destructive one', [{ overflow: 'never' }, { tone: 'danger' }], 'fixed'],
    // On its own it has no menu to go into, so it does not come and go.
    ['a single action', [{}], 'fixed'],
    ['a single destructive action that may be on the line', [{ tone: 'danger', overflow: 'auto' }], 'fixed'],
    ['two that come and go', [{}, {}], 'own line'],
    ['a destructive one and one that comes and goes', [{ tone: 'danger' }, {}], 'own line'],
    ['two destructive ones, one of which may be on the line', [{ tone: 'danger' }, { tone: 'danger', overflow: 'auto' }], 'own line'],
    ['one that never leaves the line and one that comes and goes', [{ overflow: 'never' }, {}], 'own line'],
    ['the same, the other way round', [{}, { overflow: 'never' }], 'own line'],
    ['one of each', [{ overflow: 'never' }, {}, { tone: 'danger' }], 'own line'],
  ] as const)('next to free actions, below 640px, what the actions as data can do says how they share the lines (%s)', (_, given, layout) => {
    const items = given.map((rest, n) => ({ id: `${n}`, label: `Item ${n}`, onSelect: () => {}, ...rest }));
    const { rerender } = render(<Host selectable defaultSelectedIds={new Set(['a'])} bulkActions={() => <button type="button">Approve</button>} bulkActionItems={() => items} />);
    const box = () => within(bar()).getByRole('toolbar').parentElement!;
    // As wide as its buttons, or a line of its own while there is a menu: never counted for less than what is in it.
    expect(box().classList.contains('max-sm:flex-none')).toBe(layout === 'fixed');
    expect(box().classList.contains('max-sm:basis-full')).toBe(layout === 'own line');
    expect(box()).toHaveClass('max-sm:min-w-0');
    // On its own, the box has the room the count leaves.
    rerender(<Host selectable bulkActions={undefined} bulkActionItems={() => items} />);
    expect(box().className).not.toMatch(/max-sm:(flex-none|min-w-0|basis-full|\[)/);
  });

  // The order of the DOM is the one of the Tab key: shown below the table (see e2e), reached before its rows.
  it('sits between the filter bar and the table, named after the title, pointing at the table', () => {
    const { container } = render(<Host selectable defaultSelectedIds={new Set(['a'])} />);
    const group = bar();
    const filters = screen.getByRole('radiogroup');
    const scroller = screen.getByRole('table').parentElement as HTMLElement;
    expect(filters.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(group.getAttribute('aria-controls')).toBe(scroller.id);
    expect(group).not.toHaveAttribute('aria-live');
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1); // only the table's
  });

  it('is there only with a selection: "n selected" and "n selected (m hidden by filters)"', async () => {
    const user = userEvent.setup();
    render(<Host selectable />);
    noBar();
    await user.click(rowBox(1));
    await user.click(rowBox(2));
    await user.click(rowBox(3));
    expect(bar()).toHaveTextContent('3 selected');
    expect(clearSelection()).toBeVisible();
    await user.click(pill('Open'));
    expect(bar()).toHaveTextContent('2 selected (1 hidden by filters)');
    await user.click(pill('None'));
    expect(bar()).toHaveTextContent('0 selected (3 hidden by filters)');
    expect(clearSelection()).toBeVisible(); // a selection hidden by the filters can be cleared too
  });

  it('texts come from labels', async () => {
    const user = userEvent.setup();
    render(
      <Host
        selectable
        labels={{ selectionCount: (n, m) => `${n}/${m} chosen`, clearSelection: 'Deselect', selectionBar: 'Picked' }}
      />,
    );
    await user.click(rowBox(1));
    expect(screen.getByRole('group', { name: 'Picked Invoices' })).toHaveTextContent('1/0 chosen');
    expect(screen.getByRole('button', { name: 'Deselect' })).toBeVisible();
  });

  it('bulkActions receives the selection, and is rendered with only hidden rows selected too', async () => {
    const user = userEvent.setup();
    const onApprove = vi.fn();
    const seen: ListReportSelection<Row>[] = [];
    render(
      <Host
        selectable
        bulkActions={(selection) => {
          seen.push(selection);
          return (
            <button type="button" disabled={selection.selectedResultCount === 0} onClick={() => onApprove(selection.getSelectedRows().map((r) => r.id))}>
              Approve
            </button>
          );
        }}
      />,
    );
    expect(seen).toEqual([]);
    await user.click(rowBox(1));
    const approve = within(bar()).getByRole('button', { name: 'Approve' });
    expect(seen.at(-1)?.enabled).toBe(true);
    await user.click(rowBox(2));
    await user.click(pill('None'));
    expect(approve).toBeDisabled();
    await user.click(pill('Open'));
    expect(approve).toBeEnabled();
    await user.click(approve);
    // Only the selected rows the user can see.
    expect(onApprove).toHaveBeenCalledWith(['a']);
  });

  it('"Clear selection" empties the selection and moves the focus to the "select all results" checkbox', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Host selectable defaultSelectedIds={new Set(['a', 'b'])} onSelectedIdsChange={onChange} />);
    await user.click(clearSelection());
    expect(onChange).toHaveBeenCalledTimes(1);
    noBar();
    expect(rowBox(1)).not.toBeChecked();
    expect(headerBox()).toHaveFocus();
  });

  it('the tooltip of "Clear selection" repeats its name, so it does not describe the button', async () => {
    const user = userEvent.setup();
    render(<Host selectable defaultSelectedIds={new Set(['a'])} />);
    await user.hover(clearSelection());
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Clear selection');
    expect(clearSelection()).not.toHaveAttribute('aria-describedby');
  });

  it('with no results (disabled header checkbox) the focus goes to the table container, never the body', async () => {
    const user = userEvent.setup();
    render(<Host selectable defaultSelectedIds={new Set(['a'])} />);
    await user.click(pill('None'));
    await user.click(clearSelection());
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(screen.getByRole('table').parentElement);
  });

  it('"Clear selection" is distinct from "Clear filters" of the no-results state', async () => {
    const user = userEvent.setup();
    render(<Host selectable defaultSelectedIds={new Set(['a'])} />);
    await user.click(pill('None'));
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeInTheDocument();
  });
});

describe('<ListReport> two selectable instances on the same page', () => {
  function Pair() {
    return (
      <>
        <Host selectable title="Invoices" />
        <Host selectable title="Credit notes" />
      </>
    );
  }

  const barOf = (title: string) => screen.getByRole('group', { name: `Selection ${title}` });
  const noBarOf = (title: string) => expect(screen.queryByRole('group', { name: `Selection ${title}` })).toBeNull();
  const regionOf = (title: string) => screen.getByRole('table', { name: title });
  const headerOf = (title: string) => within(regionOf(title)).getByRole('checkbox', { name: 'Select all results' });
  const rowOf = (title: string, n: number) => within(regionOf(title)).getByRole('checkbox', { name: `Select INV-${n}` });
  const clearOf = (title: string) => within(barOf(title)).getByRole<HTMLButtonElement>('button', { name: 'Clear selection' });

  it('exposes distinct group names, each pointing at its own table', () => {
    render(<Pair />);
    fireEvent.click(rowOf('Invoices', 1));
    fireEvent.click(rowOf('Credit notes', 1));
    const first = barOf('Invoices');
    const second = barOf('Credit notes');
    expect(first).not.toBe(second);
    expect(first.getAttribute('aria-controls')).toBe(regionOf('Invoices').parentElement?.id);
    expect(second.getAttribute('aria-controls')).toBe(regionOf('Credit notes').parentElement?.id);
    expect(first.getAttribute('aria-controls')).not.toBe(second.getAttribute('aria-controls'));
  });

  it('keeps the selection state of each instance independent', async () => {
    const user = userEvent.setup();
    render(<Pair />);
    await user.click(rowOf('Invoices', 1));
    await user.click(rowOf('Invoices', 2));
    expect(barOf('Invoices')).toHaveTextContent('2 selected');
    noBarOf('Credit notes');
    expect(rowOf('Credit notes', 1)).not.toBeChecked();

    await user.click(headerOf('Credit notes'));
    expect(barOf('Credit notes')).toHaveTextContent('4 selected');
    await user.click(clearOf('Credit notes'));
    noBarOf('Credit notes');
    expect(barOf('Invoices')).toHaveTextContent('2 selected');
    expect(rowOf('Invoices', 1)).toBeChecked();
  });

  it('"Clear selection" moves the focus to the header checkbox of its own instance only', async () => {
    const user = userEvent.setup();
    render(<Pair />);
    await user.click(rowOf('Invoices', 1));
    await user.click(rowOf('Credit notes', 1));
    await user.click(clearOf('Invoices'));
    expect(headerOf('Invoices')).toHaveFocus();
    expect(headerOf('Credit notes')).not.toHaveFocus();

    await user.click(clearOf('Credit notes'));
    expect(headerOf('Credit notes')).toHaveFocus();
    expect(headerOf('Invoices')).not.toHaveFocus();
  });
});

describe('<ListReport> selection and URL state', () => {
  function UrlHost({ adapter }: { adapter: ListReportUrlAdapter }) {
    const url = useListReportUrlState({ filters: FILTERS, sortableColumnIds: ['number'], adapter });
    const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, searchCommitDelay: null, selectable: true, ...url });
    return <ListReport title="Invoices" table={table} />;
  }

  it('selecting writes nothing to the URL', async () => {
    const user = userEvent.setup();
    const write = vi.fn();
    const adapter = createMemoryUrlAdapter({ initial: '?filter=open', onWrite: write });
    render(<UrlHost adapter={adapter} />);
    await user.click(rowBox(1));
    await user.click(headerBox());
    await user.click(headerBox());
    await user.click(rowBox(3));
    await user.click(clearSelection());
    expect(write).not.toHaveBeenCalled();
    expect(adapter.read().toString()).toBe('filter=open');
  });
});
