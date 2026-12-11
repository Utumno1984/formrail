import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useConfirmDialog } from '../confirm-dialog/use-confirm-dialog';
import { ListReport, type ListReportProps } from './ListReport';
import { useListReport } from './use-list-report';

afterEach(cleanup);

interface Row {
  id: string;
}

function Host(props: Partial<Omit<ListReportProps<Row>, 'table'>>) {
  const table = useListReport<Row>({
    rows: [{ id: 'a' }],
    columns: [{ id: 'id', header: 'Id', accessor: (r) => r.id }],
    getRowId: (r) => r.id,
    selectable: true,
    defaultSelectedIds: new Set(['a']),
  });
  return <ListReport title="Invoices" table={table} {...props} />;
}

const bar = (): HTMLElement => screen.getByRole('group', { name: /Selection/ });

// #499: the layout variant of the selection bar is decided at render by the PRESENCE of `bulkActions`.
describe('selection bar layout variant (#499)', () => {
  it('without bulkActions the bar says so (one line below 640px)', () => {
    render(<Host />);
    expect(bar().getAttribute('data-rop-bulk-actions')).toBe('false');
  });

  it('with bulkActions the bar keeps the two-line variant', () => {
    render(<Host bulkActions={() => <button type="button">Approve</button>} />);
    expect(bar().getAttribute('data-rop-bulk-actions')).toBe('true');
  });

  it('a bulkActions that renders nothing still counts as "with actions": the prop decides, not the output', () => {
    render(<Host bulkActions={() => null} />);
    expect(bar().getAttribute('data-rop-bulk-actions')).toBe('true');
  });

  it('switching bulkActions on after mount flips the variant without remounting the bar', () => {
    const { rerender } = render(<Host />);
    const node = bar();
    rerender(<Host bulkActions={() => <button type="button">Approve</button>} />);
    expect(bar()).toBe(node);
    expect(node.getAttribute('data-rop-bulk-actions')).toBe('true');
  });

  it('DOM order = visual order: "Clear selection", then count, then actions', () => {
    render(<Host bulkActions={() => <button type="button">Approve</button>} />);
    const buttons = within(bar()).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['Clear selection', 'Approve']);
    const count = bar().querySelector('[data-rop-selection-count]')!;
    expect(buttons[0]!.compareDocumentPosition(count)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(count.compareDocumentPosition(buttons[1]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('`labels.clearSelection` names the button that clears', () => {
    render(<Host labels={{ clearSelection: 'Deselect' }} />);
    expect(within(bar()).getByRole('button', { name: 'Deselect' })).toBeInTheDocument();
  });
});

// Every way an action of the bar can lose its bar: the focus ends where "Clear selection" puts it.
describe('a dialog opened from the bar that clears the selection', () => {
  function Report({ title, after = 'clear', overflow = 'never' }: { title: string; after?: 'clear' | 'cancel'; overflow?: 'always' | 'never' }) {
    const [confirm, dialog] = useConfirmDialog();
    const table = useListReport<Row>({
      rows: [{ id: 'a' }],
      columns: [{ id: 'id', header: 'Id', accessor: (r) => r.id }],
      getRowId: (r) => r.id,
      selectable: true,
      defaultSelectedIds: new Set(['a']),
    });
    const onSelect = async () => {
      await confirm({ title: 'Sure?', confirmLabel: 'Yes' });
      if (after === 'clear') table.selection.clearSelection();
    };
    return (
      <>
        <ListReport title={title} table={table} bulkActionItems={() => [{ id: 'go', label: `Go ${title}`, overflow, onSelect }, { id: 'x', label: 'Other', onSelect: () => {} }]} />
        {dialog}
      </>
    );
  }
  const header = () => screen.getByRole('checkbox', { name: 'Select all results' });

  it('gives the focus to the header checkbox, as "Clear selection" does', async () => {
    render(<Report title="One" />);
    const button = screen.getByRole('button', { name: 'Go One' });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(header()).toHaveFocus());
  });

  it('with the selection still there the focus goes back to the button', async () => {
    render(<Report title="One" after="cancel" />);
    const button = screen.getByRole('button', { name: 'Go One' });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(button).toHaveFocus());
  });

  for (const after of ['clear', 'cancel'] as const) {
    it(`from the menu of the bar, ${after}: ${after === 'clear' ? 'the header checkbox' : 'the button of the menu'}`, async () => {
      render(<Report title="One" after={after} overflow="always" />);
      const more = screen.getByRole('button', { name: 'More' });
      more.focus();
      fireEvent.keyDown(more, { key: 'Enter' });
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Go One' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Yes' }));
      await waitFor(() => expect(after === 'clear' ? header() : screen.getByRole('button', { name: 'More' })).toHaveFocus());
    });
  }
});
