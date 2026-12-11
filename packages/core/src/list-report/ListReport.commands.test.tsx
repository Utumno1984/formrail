import { useState } from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ActionBarAction } from '../action-bar/ActionBar';
import { Breadcrumb, BreadcrumbItem, BreadcrumbPage } from '../breadcrumb/Breadcrumb';
import { ListReport, type ListReportProps } from './ListReport';
import type { ListReportColumn, ListReportFilter } from './types';
import { useListReport } from './use-list-report';

// The rows above the table, the panel of the filters and the comings and goings of the selection bar. Sizes and
// positions are in e2e/list-report-bar.spec.ts: jsdom has no layout.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Row {
  id: string;
  open: boolean;
}

const ROWS: Row[] = [
  { id: 'INV-1', open: true },
  { id: 'INV-2', open: false },
];
const COLUMNS: ListReportColumn<Row>[] = [{ id: 'id', header: 'Number', accessor: (r) => r.id }];
const FILTERS: ListReportFilter<Row>[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open', predicate: (r) => r.open },
];

type HostProps = Partial<Omit<ListReportProps<Row>, 'table'>> & { filters?: ListReportFilter<Row>[]; rows?: Row[]; selected?: string[] };

function Host({ filters = FILTERS, rows = ROWS, selected = [], ...props }: HostProps) {
  const table = useListReport<Row>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters,
    searchCommitDelay: null,
    selectable: true,
    defaultSelectedIds: new Set(selected),
  });
  return <ListReport title="Invoices" table={table} {...props} />;
}

const action = (id: string, rest: Partial<ActionBarAction> = {}): ActionBarAction => ({ id, label: id, onSelect: () => {}, ...rest });
const bar = () => screen.queryByRole('group', { name: 'Selection Invoices' });
const headerBox = () => screen.getByRole('checkbox', { name: 'Select all results' });
const rowBox = (id: string) => screen.getByRole('checkbox', { name: `Select ${id}` });
const follows = (first: Element, then: Element) => expect(first.compareDocumentPosition(then) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

describe('the rows above the table', () => {
  it('the title, then the search, the pills and the actions, then the table: the same order for the Tab key', () => {
    render(<Host actions={<button type="button">New</button>} />);
    const order = [
      screen.getByRole('heading', { name: 'Invoices' }),
      screen.getByRole('searchbox'),
      screen.getByRole('radiogroup'),
      screen.getByRole('button', { name: 'New' }),
      screen.getByRole('table'),
    ];
    order.slice(1).forEach((el, i) => follows(order[i]!, el));
  });

  it('breadcrumbs take the place of the title, which stays a heading and the name of the table', () => {
    const path = (
      <Breadcrumb>
        <BreadcrumbItem>
          <BreadcrumbPage>Invoices</BreadcrumbPage>
        </BreadcrumbItem>
      </Breadcrumb>
    );
    const { rerender } = render(<Host titleLevel={3} breadcrumbs={path} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Invoices' })).toHaveClass('sr-only');
    expect(screen.getByRole('table', { name: 'Invoices' })).toBeInTheDocument();
    follows(screen.getByRole('navigation', { name: 'Breadcrumb' }), screen.getByRole('searchbox'));
    for (const none of [undefined, null, false, '']) {
      rerender(<Host titleLevel={3} breadcrumbs={none} />);
      expect(screen.getByRole('heading', { level: 3, name: 'Invoices' })).not.toHaveClass('sr-only');
    }
  });

  it('toolbarStart replaces the search and the pills, null leaves nothing; the actions stay', () => {
    const { container, rerender } = render(<Host toolbarStart={<span>Mine</span>} actions={<button type="button">New</button>} />);
    expect(screen.queryByRole('search')).toBeNull();
    follows(screen.getByText('Mine'), screen.getByRole('button', { name: 'New' }));
    rerender(<Host toolbarStart={null} actions={<button type="button">New</button>} />);
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.getByRole('button', { name: 'New' }).parentElement!.parentElement!.children).toHaveLength(1);
    // Nothing at all: no row, so no gap.
    rerender(<Host toolbarStart={null} />);
    expect(container.querySelector('h2')!.parentElement!.parentElement!.children).toHaveLength(1);
  });

  it('actionItems: a toolbar, with "Actions" for its name and for the button of its menu, instead of actions', async () => {
    const onSelect = vi.fn();
    const items = [action('New', { onSelect }), action('Wipe', { tone: 'danger', onSelect })];
    const { container, rerender } = render(<Host actionItems={items} actions={<button type="button">Free</button>} />);
    expect(screen.queryByRole('button', { name: 'Free' })).toBeNull();
    const toolbar = screen.getByRole('toolbar', { name: 'Actions' });
    await userEvent.click(within(toolbar).getByRole('button', { name: 'New' }));
    await userEvent.click(within(toolbar).getByRole('button', { name: 'Actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Wipe' }));
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(container.innerHTML).not.toMatch(/actionitems|bulkactionitems|toolbarstart|breadcrumbs=/i);
    rerender(<Host actionItems={items} labels={{ actions: 'Do' }} />);
    expect(within(screen.getByRole('toolbar', { name: 'Do' })).getByRole('button', { name: 'Do' })).toBeInTheDocument();
    rerender(<Host actionItems={[]} actions={<button type="button">Free</button>} />);
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Free' })).toBeNull();
  });
});

describe('the panel of the filters', () => {
  const button = (name: string | RegExp) => screen.queryByRole('button', { name });

  it('"Filters", with the number of the pills that narrow the list; not there without pills', async () => {
    const { rerender } = render(<Host />);
    expect(button('Filters')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'Open' }));
    expect(button('Filters (1)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('radio', { name: 'All' }));
    expect(button('Filters')).toBeInTheDocument();
    rerender(<Host filtersLabel="Status" />);
    expect(button('Status')).toBeInTheDocument();
    rerender(<Host filters={[]} />);
    expect(button(/Filters/)).toBeNull();
  });

  /** The CSS of a report of one width or of the other, which jsdom does not have. */
  const css = (text: string) => {
    const style = document.createElement('style');
    style.textContent = text;
    document.head.append(style);
    onTestFinished(() => style.remove());
  };
  const WIDE = '[aria-haspopup="dialog"] { display: none }';
  const NARROW = '[role="search"] > [role="radiogroup"] { display: none }';
  const ROW = '[class*="list-report:flex-row"] { flex-direction: row }';
  const COLUMN = '[class*="list-report:flex-row"] { flex-direction: column }';

  it('the button does nothing in a wide report, where it is not displayed', () => {
    css(WIDE);
    const { container } = render(<Host />);
    expect(container.querySelector('[aria-haspopup="dialog"]')).toBeDisabled();
  });

  it.each([ROW, COLUMN])('a narrow report, its commands on one row or not: the button opens the panel (%s)', async (direction) => {
    css(NARROW + direction);
    render(<Host />);
    expect(button('Filters')).toBeEnabled();
    await userEvent.click(button('Filters')!);
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
  });

  it('opens a dialog with the same pills: a choice applies at once, and the focus goes back to the button', async () => {
    const user = userEvent.setup();
    render(<Host labels={{ close: 'Done' }} />);
    await user.click(button('Filters')!);
    const dialog = screen.getByRole('dialog', { name: 'Filters' });
    const group = within(dialog).getByRole('radiogroup', { name: 'Filters' });
    expect(within(group).getByRole('radio', { name: 'All' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(within(group).getByRole('radio', { name: 'Open' })).toBeChecked();
    expect(within(group).getByRole('radio', { name: 'Open' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(button('Filters (1)')).toHaveFocus());
    expect(screen.queryByRole('checkbox', { name: 'Select INV-2' })).toBeNull();
  });
});

describe('the selection bar comes and goes', () => {
  it('bulkActionItems: a toolbar with "More" for the button of its menu, never the name of the one above', async () => {
    const onSelect = vi.fn();
    const bulk = vi.fn((selection: { selectedResultCount: number }) => [action('Approve', { onSelect: () => onSelect(selection.selectedResultCount) }), action('Delete', { tone: 'danger' })]);
    const { rerender } = render(<Host bulkActionItems={bulk} actionItems={[action('New'), action('Wipe', { tone: 'danger' })]} />);
    expect(bulk).not.toHaveBeenCalled();
    await userEvent.click(rowBox('INV-1'));
    expect(bar()).toHaveAttribute('data-rop-bulk-actions', 'true');
    await userEvent.click(within(bar()!).getByRole('button', { name: 'Approve' }));
    expect(onSelect).toHaveBeenCalledWith(1);
    expect(within(bar()!).getByRole('button', { name: 'More' })).toBeInTheDocument();
    expect(within(bar()!).queryByRole('button', { name: 'Actions' })).toBeNull();
    rerender(<Host bulkActionItems={bulk} labels={{ more: 'Others' }} />);
    expect(within(bar()!).getByRole('button', { name: 'Others' })).toBeInTheDocument();
    rerender(<Host bulkActionItems={() => []} />);
    expect(bar()).toHaveAttribute('data-rop-bulk-actions', 'false');
    expect(within(bar()!).queryByRole('toolbar')).toBeNull();
  });

  it('it takes the place of the count, and gives it back', async () => {
    const { container } = render(<Host />);
    const count = () => container.querySelector('[data-rop-count]');
    await userEvent.click(screen.getByRole('radio', { name: 'Open' }));
    expect(count()).toHaveTextContent('1 of 2');
    await userEvent.click(rowBox('INV-1'));
    expect(count()).toBeNull();
    await userEvent.click(rowBox('INV-1'));
    expect(bar()).toBeNull();
    expect(count()).toHaveTextContent('1 of 2');
  });

  it('it stays with only rows hidden by the filters selected, and goes when the rows selected are not in the data any more', async () => {
    const { rerender } = render(<Host selected={['INV-2']} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Open' }));
    expect(bar()).toHaveTextContent('0 selected (1 hidden by filters)');
    rerender(<Host rows={ROWS.slice(0, 1)} />);
    expect(bar()).toBeNull();
  });

  function Emptying({ onClear }: { onClear?: () => void }) {
    const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set(['INV-1']));
    const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, selectable: true, selectedIds, onSelectedIdsChange: setSelectedIds });
    const clear = () => {
      onClear?.();
      setSelectedIds(new Set());
    };
    return (
      <>
        <button type="button" onClick={clear}>
          Elsewhere
        </button>
        <ListReport
          title="Invoices"
          table={table}
          bulkActions={() => (
            <button type="button" onClick={clear}>
              Archive
            </button>
          )}
          bulkActionItems={() => [action('Keep'), action('Remove', { tone: 'danger', onSelect: clear })]}
        />
      </>
    );
  }

  it('an action that empties the selection: the focus goes to "Select all results", not to the body', async () => {
    const user = userEvent.setup();
    render(<Emptying />);
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(bar()).toBeNull();
    expect(headerBox()).toHaveFocus();
  });

  it('the same from the menu of the bar', async () => {
    const user = userEvent.setup();
    render(<Emptying />);
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(bar()).toBeNull();
    await waitFor(() => expect(headerBox()).toHaveFocus());
  });

  it('a focus that is not in the bar, or not any more, is left where it is', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Emptying />);
    act(() => screen.getByRole('button', { name: 'Archive' }).focus());
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(bar()).toBeNull();
    expect(screen.getByRole('button', { name: 'Elsewhere' })).toHaveFocus();
    unmount();
    // The focus left the bar for the body, and the selection is emptied later.
    render(<Emptying />);
    act(() => screen.getByRole('button', { name: 'Archive' }).focus());
    act(() => (document.activeElement as HTMLElement).blur());
    act(() => screen.getByRole('button', { name: 'Elsewhere' }).click());
    expect(bar()).toBeNull();
    expect(document.body).toHaveFocus();
  });

  it('an action that moves the focus itself keeps it there', async () => {
    const user = userEvent.setup();
    render(<Emptying onClear={() => screen.getByRole('searchbox').focus()} />);
    await user.click(screen.getByRole('button', { name: 'Archive' }));
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });
});
