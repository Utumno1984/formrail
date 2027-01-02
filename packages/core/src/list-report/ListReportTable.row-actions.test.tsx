import { NO_REASONS, withStableIds } from '../../test/helpers/no-reason';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { useConfirmDialog } from '../confirm-dialog/use-confirm-dialog';
import { TooltipProvider } from '../tooltip/Tooltip';
import { ListReport } from './ListReport';
import { ListReportTable, type ListReportTableStatus } from './ListReportTable';
import type { ListReportColumn, ListReportFilter, ListReportRowAction, ListReportRowActionContext, ListReportRowActions } from './types';
import { useListReport } from './use-list-report';

// jsdom lacks what Radix measures and scrolls with.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Row {
  id: string;
  code: string;
  name: string;
  locked: boolean;
}

const ROWS: Row[] = [
  { id: 'a', code: 'REC-0001', name: 'Amber', locked: false },
  { id: 'b', code: 'REC-0002', name: 'Birch', locked: true },
  { id: 'c', code: 'REC-0003', name: 'Cedar', locked: false },
];

const COLUMNS: ListReportColumn<Row>[] = [
  { id: 'code', header: 'Code', width: 120, accessor: (r) => r.code },
  { id: 'name', header: 'Name', accessor: (r) => r.name },
];

const FILTERS: ListReportFilter<Row>[] = [
  { id: 'all', label: 'All' },
  { id: 'none', label: 'None', predicate: () => false },
];

interface HostProps {
  rows?: Row[];
  rowActions?: ListReportRowActions<Row>;
  selectable?: boolean;
  getRowLabel?: (row: Row) => string;
  status?: ListReportTableStatus;
  filter?: string;
  labels?: Parameters<typeof ListReportTable>[0]['labels'];
}

function Host({ rows = ROWS, rowActions, selectable, getRowLabel, status, filter, labels }: HostProps) {
  const table = useListReport<Row>({ rows, columns: COLUMNS, getRowId: (r) => r.id, selectable, getRowLabel, filters: FILTERS, filter });
  return <ListReportTable table={table} aria-label="Records" rowActions={rowActions} status={status} labels={labels} />;
}

const trigger = (label: string) => screen.getByRole('button', { name: `Actions for ${label}`, hidden: true });
const rowOf = (label: string) => screen.getByRole('cell', { name: label }).closest('tr') as HTMLTableRowElement;

function actionsFor(spies: { duplicate?: ListReportRowAction['onSelect']; remove?: ListReportRowAction['onSelect'] } = {}) {
  return (row: Row): readonly ListReportRowAction[] => [
    { id: 'duplicate', label: 'Duplicate', onSelect: spies.duplicate ?? (() => {}) },
    { id: 'delete', label: 'Delete', tone: 'danger', disabled: row.locked, onSelect: spies.remove ?? (() => {}) },
  ];
}

describe('ListReportTable rowActions — structure', () => {
  it('adds one trailing column: <col>, a named <th>, one cell per row', () => {
    const { container } = render(<Host rowActions={actionsFor()} />);
    const table = screen.getByRole('table');
    expect(table.querySelectorAll('colgroup > col')).toHaveLength(COLUMNS.length + 1);
    const headers = within(table).getAllByRole('columnheader');
    expect(headers).toHaveLength(COLUMNS.length + 1);
    expect(headers.at(-1)).toHaveAccessibleName('Actions');
    const dataRows = container.querySelectorAll('tbody tr:not([data-rop-filler])');
    expect(dataRows).toHaveLength(ROWS.length);
    for (const tr of dataRows) expect(tr.children).toHaveLength(COLUMNS.length + 1);
    // The filler under the rows spans the column too.
    expect((container.querySelector('tbody tr[data-rop-filler] td') as HTMLTableCellElement).colSpan).toBe(COLUMNS.length + 1);
  });

  it('names the header column through labels.rowActionsColumn and the trigger through labels.rowActions', () => {
    render(<Host rowActions={actionsFor()} labels={{ rowActionsColumn: 'Azioni', rowActions: (l) => `Azioni per ${l}` }} />);
    expect(screen.getAllByRole('columnheader').at(-1)).toHaveAccessibleName('Azioni');
    expect(screen.getByRole('button', { name: 'Azioni per REC-0001' })).toBeInTheDocument();
  });

  it('every row with actions has a trigger named from the resolved row label, without selectable', () => {
    render(<Host rowActions={actionsFor()} />);
    for (const row of ROWS) expect(trigger(row.code)).toBeInTheDocument();
    expect(new Set(screen.getAllByRole('button', { name: /^Actions for / }).map((b) => b.getAttribute('aria-label'))).size).toBe(ROWS.length);
  });

  it('rows with the same name and different codes keep distinct action triggers (named by the code, the first column)', () => {
    const twins: Row[] = [
      { id: 'a', code: 'REC-0001', name: 'Indigo Plan', locked: false },
      { id: 'b', code: 'REC-0002', name: 'Indigo Plan', locked: false },
    ];
    render(<Host rows={twins} rowActions={actionsFor()} />);
    const names = screen.getAllByRole('button', { name: /^Actions for / }).map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['Actions for REC-0001', 'Actions for REC-0002']);
    expect(trigger('REC-0002')).toBeInTheDocument();
  });

  it('uses a custom getRowLabel', () => {
    render(<Host rowActions={actionsFor()} getRowLabel={(r) => `record ${r.name}`} />);
    expect(trigger('record Amber')).toBeInTheDocument();
  });

  it('works next to the selection column (leading checkbox, trailing actions)', () => {
    render(<Host selectable rowActions={actionsFor()} />);
    const cells = rowOf('REC-0001').children;
    expect(cells).toHaveLength(COLUMNS.length + 2);
    expect(within(cells[0] as HTMLElement).getByRole('checkbox')).toBeInTheDocument();
    expect(within(cells[cells.length - 1] as HTMLElement).getByRole('button', { name: 'Actions for REC-0001' })).toBeInTheDocument();
  });

  it('a row whose actions are [] has an empty cell; with every row empty the column stays', () => {
    const { container, rerender } = render(<Host rowActions={(r) => (r.id === 'b' ? [] : actionsFor()(r))} />);
    const cell = rowOf('REC-0002').lastElementChild as HTMLElement;
    expect(cell.tagName).toBe('TD');
    expect(cell).toBeEmptyDOMElement();
    expect(cell.className).toBe((rowOf('REC-0001').lastElementChild as HTMLElement).className);
    rerender(<Host rowActions={() => []} />);
    expect(screen.queryAllByRole('button', { name: /^Actions for / })).toHaveLength(0);
    expect(container.querySelectorAll('colgroup > col')).toHaveLength(COLUMNS.length + 1);
    expect(screen.getAllByRole('columnheader')).toHaveLength(COLUMNS.length + 1);
  });

  it.each([
    ['loading (skeleton)', { rows: [], status: 'loading' as const }, '[data-rop-skeleton]'],
    ['empty', { rows: [] }, '[data-rop-state]'],
    ['no results', { filter: 'none' }, '[data-rop-state]'],
    ['error', { status: 'error' as const }, '[data-rop-state]'],
  ])('%s: the body spans the actions column too', (_name, props, selector) => {
    const { container } = render(<Host rowActions={actionsFor()} {...props} />);
    const row = container.querySelector(`tbody tr${selector}`) as HTMLTableRowElement;
    const span = [...row.cells].reduce((sum, cell) => sum + cell.colSpan, 0);
    expect(span).toBe(COLUMNS.length + 1);
    expect(screen.queryAllByRole('button', { name: /^Actions for / })).toHaveLength(0);
  });

  it('status="loading" with rows (a refetch): the triggers stay usable, like the rest of the row', async () => {
    const user = userEvent.setup();
    const duplicate = vi.fn();
    render(<Host status="loading" rowActions={actionsFor({ duplicate })} />);
    await user.click(trigger('REC-0001'));
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(duplicate).toHaveBeenCalledTimes(1);
  });

  it('counts the column in the minimum width of the table', () => {
    const { rerender } = render(<Host />);
    const before = screen.getByRole('table').style.minWidth;
    rerender(<Host rowActions={actionsFor()} />);
    expect(before).toBe('240px');
    expect(screen.getByRole('table').style.minWidth).toBe('calc(240px + var(--rop-list-report-row-height))');
  });

  it('leaks no non-DOM prop (rowActions, labels) as an attribute', () => {
    const { container } = render(<Host selectable rowActions={actionsFor()} />);
    expect(container.innerHTML).not.toMatch(/rowactions|returnfocusref|onselect/i);
  });
});

describe('ListReportTable rowActions — menu', () => {
  it('click on the trigger, then on an item: onSelect once with the row trigger as returnFocusRef; the focus returns to it', async () => {
    const user = userEvent.setup();
    const duplicate = vi.fn<(ctx: ListReportRowActionContext) => void>();
    render(<Host rowActions={actionsFor({ duplicate })} />);
    await user.click(trigger('REC-0003'));
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(duplicate).toHaveBeenCalledTimes(1);
    expect(duplicate.mock.calls[0]![0].returnFocusRef.current).toBe(trigger('REC-0003'));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger('REC-0003')).toHaveFocus());
  });

  it('a sort that changes with the menu open: the menu stays with the trigger of the same row', async () => {
    const user = userEvent.setup();
    const duplicate = vi.fn<(ctx: ListReportRowActionContext) => void>();
    let sortDesc: () => void = () => {};
    function Sorted() {
      const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
      sortDesc = () => table.setSort({ columnId: 'code', direction: 'desc' });
      return <ListReportTable table={table} aria-label="Records" rowActions={actionsFor({ duplicate })} />;
    }
    render(<Sorted />);
    await user.click(trigger('REC-0001'));
    await screen.findByRole('menu');
    act(() => sortDesc());
    // REC-0001 is now the last row; its trigger is the one that owns the open menu.
    const rows = screen.getAllByRole('row', { hidden: true });
    expect(within(rows.at(-2)!).getByRole('button', { hidden: true })).toBe(trigger('REC-0001'));
    expect(trigger('REC-0001')).toHaveAttribute('aria-expanded', 'true');
    expect(trigger('REC-0003')).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(duplicate.mock.calls[0]![0].returnFocusRef.current).toBe(trigger('REC-0001'));
  });

  it('a fast double click on an item calls onSelect once', async () => {
    const user = userEvent.setup();
    const duplicate = vi.fn();
    render(<Host rowActions={actionsFor({ duplicate })} />);
    await user.click(trigger('REC-0001'));
    await user.dblClick(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(duplicate).toHaveBeenCalledTimes(1);
  });

  it('a disabled action: aria-disabled, never selectable by pointer or keyboard', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    render(<Host rowActions={actionsFor({ remove })} />);
    trigger('REC-0002').focus();
    await user.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Delete' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    // The arrows skip it (the menu wraps back to the only enabled item).
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
    await user.click(item);
    item.focus();
    await user.keyboard('{Enter}');
    expect(remove).not.toHaveBeenCalled();
  });

  it('tone and icon come from the descriptor', async () => {
    const user = userEvent.setup();
    const rowActions = (): readonly ListReportRowAction[] => [
      { id: 'dup', label: 'Duplicate', icon: <svg data-testid="dup-icon" />, onSelect: () => {} },
      { id: 'del', label: 'Delete', tone: 'danger', onSelect: () => {} },
    ];
    render(<Host rowActions={rowActions} />);
    await user.click(trigger('REC-0001'));
    const dup = await screen.findByRole('menuitem', { name: 'Duplicate' });
    const del = screen.getByRole('menuitem', { name: 'Delete' });
    expect(del).toHaveAttribute('data-tone', 'danger');
    expect(dup).not.toHaveAttribute('data-tone');
    expect(within(dup).getByTestId('dup-icon').parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(dup.firstElementChild).toBe(within(dup).getByTestId('dup-icon').parentElement);
  });

  it('Escape closes the menu and returns the focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<Host rowActions={actionsFor()} />);
    trigger('REC-0001').focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger('REC-0001')).toHaveFocus());
  });

  it('a duplicate action id is reported with console.error, without crashing', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <Host
        rowActions={() => [
          { id: 'x', label: 'One', onSelect: () => {} },
          { id: 'x', label: 'Two', onSelect: () => {} },
        ]}
      />,
    );
    expect(trigger('REC-0001')).toBeInTheDocument();
    expect(error.mock.calls.some((args) => String(args[0]).includes('duplicate action id "x"'))).toBe(true);
  });

  it('the row removed while its menu is open: the menu closes, the focus goes to the table container', async () => {
    const user = userEvent.setup();
    let setRows: (rows: Row[]) => void = () => {};
    function Removable() {
      const [rows, set] = useState(ROWS);
      setRows = set;
      return <Host rows={rows} rowActions={actionsFor()} />;
    }
    const { container } = render(<Removable />);
    await user.click(trigger('REC-0002'));
    await screen.findByRole('menu');
    act(() => setRows(ROWS.filter((r) => r.id !== 'b')));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    const scroller = container.querySelector('table')!.parentElement!;
    await waitFor(() => expect(scroller).toHaveFocus());
  });
});

describe('ListReportTable rowActions — focus when the trigger goes away', () => {
  function Removable({ removeOnSelect, emptyOnSelect }: { removeOnSelect?: boolean; emptyOnSelect?: boolean }) {
    const [rows, setRows] = useState(ROWS);
    const [emptied, setEmptied] = useState(false);
    const rowActions = useCallback(
      (row: Row): readonly ListReportRowAction[] =>
        emptied
          ? []
          : [
              {
                id: 'archive',
                label: 'Archive',
                onSelect: () => {
                  if (removeOnSelect) setRows((current) => current.filter((r) => r.id !== row.id));
                  if (emptyOnSelect) setEmptied(true);
                },
              },
            ],
      [emptied, removeOnSelect, emptyOnSelect],
    );
    return (
      <>
        <button type="button" onClick={() => setRows((current) => current.filter((r) => r.id !== 'a'))}>
          Remove first
        </button>
        <Host rows={rows} rowActions={rowActions} />
      </>
    );
  }
  const scrollerOf = (container: HTMLElement) => container.querySelector('table')!.parentElement!;

  it('an action that removes its own row at once: the focus goes to the table container, never body', async () => {
    const user = userEvent.setup();
    const { container } = render(<Removable removeOnSelect />);
    await user.click(trigger('REC-0002'));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    expect(screen.queryByRole('cell', { name: 'REC-0002' })).toBeNull();
    await waitFor(() => expect(scrollerOf(container)).toHaveFocus());
  });

  it('an action after which the row has no actions ([]): the focus goes to the table container', async () => {
    const user = userEvent.setup();
    const { container } = render(<Removable emptyOnSelect />);
    trigger('REC-0002').focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menuitem', { name: 'Archive' });
    await user.keyboard('{Enter}');
    expect(screen.queryAllByRole('button', { name: /^Actions for / })).toHaveLength(0);
    await waitFor(() => expect(scrollerOf(container)).toHaveFocus());
  });

  it('a focused trigger whose row is removed from outside (menu closed): the focus goes to the table container', async () => {
    const { container } = render(<Removable />);
    trigger('REC-0001').focus();
    // A removal that does not move the focus (e.g. a poll that drops the row): `click()` without focusing.
    act(() => screen.getByRole('button', { name: 'Remove first' }).click());
    expect(screen.queryByRole('cell', { name: 'REC-0001' })).toBeNull();
    await waitFor(() => expect(scrollerOf(container)).toHaveFocus());
  });

  it('a removal of a row that does not hold the focus leaves the focus where it is', async () => {
    const user = userEvent.setup();
    render(<Removable />);
    const remove = screen.getByRole('button', { name: 'Remove first' });
    await user.click(remove);
    expect(screen.queryByRole('cell', { name: 'REC-0001' })).toBeNull();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(remove).toHaveFocus();
  });
});

describe('ListReportTable rowActions — an action that awaits useConfirmDialog, then deletes its row (code review of #370)', () => {
  function ConfirmThenDelete({ onDeleted }: { onDeleted: (id: string) => void }) {
    const [rows, setRows] = useState(ROWS);
    const [confirm, confirmDialog] = useConfirmDialog();
    const rowActions = useCallback(
      (row: Row): readonly ListReportRowAction[] => [
        {
          id: 'delete',
          label: 'Delete…',
          tone: 'danger',
          // The continuation runs as soon as `confirm()` resolves, while the dialog is still closing.
          onSelect: async ({ returnFocusRef }) => {
            if (await confirm({ title: `Delete ${row.code}?`, confirmLabel: 'Delete record', returnFocusRef })) {
              setRows((current) => current.filter((r) => r.id !== row.id));
              onDeleted(row.id);
            }
          },
        },
      ],
      [confirm, onDeleted],
    );
    return (
      <>
        <Host rows={rows} rowActions={rowActions} />
        {confirmDialog}
      </>
    );
  }

  it('confirm: the row is deleted and the focus goes to the table container, never body', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    const { container } = render(<ConfirmThenDelete onDeleted={onDeleted} />);
    await user.click(trigger('REC-0002'));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete REC-0002?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete record' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith('b'));
    expect(screen.queryByRole('cell', { name: 'REC-0002', hidden: true })).toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const scroller = container.querySelector('table')!.parentElement!;
    await waitFor(() => expect(scroller).toHaveFocus());
    // Still there a few frames later: nothing moves it to body afterwards.
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scroller).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('cancel: the row stays and the focus is back on its trigger', async () => {
    const user = userEvent.setup();
    const onDeleted = vi.fn();
    render(<ConfirmThenDelete onDeleted={onDeleted} />);
    await user.click(trigger('REC-0002'));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(trigger('REC-0002')).toHaveFocus());
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it('returnFocusRef.current is the trigger while it exists, the table container once the row is gone', async () => {
    const user = userEvent.setup();
    let ref: ListReportRowActionContext['returnFocusRef'] | null = null;
    let setRows: (rows: Row[]) => void = () => {};
    function Capture() {
      const [rows, set] = useState(ROWS);
      setRows = set;
      return <Host rows={rows} rowActions={() => [{ id: 'x', label: 'Capture', onSelect: (ctx) => (ref = ctx.returnFocusRef) }]} />;
    }
    const { container } = render(<Capture />);
    await user.click(trigger('REC-0001'));
    await user.click(await screen.findByRole('menuitem', { name: 'Capture' }));
    expect(ref!.current).toBe(trigger('REC-0001'));
    act(() => setRows(ROWS.slice(1)));
    expect(ref!.current).toBe(container.querySelector('table')!.parentElement);
  });
});

describe('ListReportTable — a removed row that held the focus (any control of the row)', () => {
  it('a focused row checkbox whose row is removed: the focus goes to the table container', async () => {
    let setRows: (rows: Row[]) => void = () => {};
    function Selectable() {
      const [rows, set] = useState(ROWS);
      setRows = set;
      return <Host rows={rows} selectable />;
    }
    const { container } = render(<Selectable />);
    screen.getByRole('checkbox', { name: 'Select REC-0001' }).focus();
    act(() => setRows(ROWS.slice(1)));
    await waitFor(() => expect(container.querySelector('table')!.parentElement).toHaveFocus());
  });
});

describe('ListReportTable rowActions — memoization', () => {
  it('a stable rowActions is not called again on a parent render; a new one updates every row', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    let rerender: () => void = () => {};
    let lockAll: (lock: boolean) => void = () => {};
    function Memo() {
      const [, setTick] = useState(0);
      const [locked, setLocked] = useState(false);
      rerender = () => setTick((t) => t + 1);
      lockAll = setLocked;
      const rowActions = useCallback(
        (row: Row): readonly ListReportRowAction[] => {
          calls.push(row.id);
          return [{ id: 'dup', label: 'Duplicate', disabled: locked, onSelect: () => {} }];
        },
        [locked],
      );
      return <Host rowActions={rowActions} />;
    }
    render(<Memo />);
    calls.length = 0;
    act(() => rerender());
    expect(calls).toEqual([]);
    act(() => lockAll(true));
    expect([...calls].sort()).toEqual(['a', 'b', 'c']);
    await user.click(trigger('REC-0003'));
    expect(await screen.findByRole('menuitem', { name: 'Duplicate' })).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('ListReport rowActions', () => {
  function Report({ rowActions }: { rowActions?: ListReportRowActions<Row> }) {
    const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
    return <ListReport title="Records" table={table} rowActions={rowActions} />;
  }

  it('passes rowActions to its table and never to the DOM', async () => {
    const user = userEvent.setup();
    const duplicate = vi.fn();
    const { container } = render(<Report rowActions={actionsFor({ duplicate })} />);
    expect(screen.getAllByRole('columnheader').at(-1)).toHaveAccessibleName('Actions');
    await user.click(trigger('REC-0001'));
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(duplicate).toHaveBeenCalledTimes(1);
    expect((container.firstElementChild as HTMLElement).getAttributeNames()).toEqual(['class']);
    expect(container.innerHTML).not.toMatch(/rowactions/i);
  });
});

// --- The machinery of the actions cell mounted when the row is first used (#1112, part 3) ---

interface Fiber {
  tag: number;
  type: unknown;
  child: Fiber | null;
  sibling: Fiber | null;
}

// React's fiber tags of the components the perf harness counts: function, class, forwardRef, memo, simple memo.
const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]);

function nameOf(type: unknown): string {
  if (typeof type === 'function') return (type as { displayName?: string; name?: string }).displayName ?? type.name;
  if (type && typeof type === 'object') {
    const t = type as { displayName?: string; render?: { displayName?: string; name?: string }; type?: unknown };
    return t.displayName ?? t.render?.displayName ?? t.render?.name ?? nameOf(t.type);
  }
  return String(type);
}

/** The components React rendered inside a DOM element (its subtree only), by name. */
function componentsIn(element: Element): string[] {
  const key = Object.keys(element).find((k) => k.startsWith('__reactFiber$'))!;
  const fiber = (element as unknown as Record<string, Fiber>)[key]!;
  const names: string[] = [];
  const walk = (start: Fiber | null) => {
    for (let f = start; f; f = f.sibling) {
      if (COMPONENT_TAGS.has(f.tag)) names.push(nameOf(f.type));
      walk(f.child);
    }
  };
  walk(fiber.child);
  return names;
}

/** The menu, tooltip, presence and hint components (the row's own `RowActionsMenu` is the plain trigger's wrapper). */
const machineryIn = (element: Element): string[] =>
  componentsIn(element).filter((n) => n !== 'RowActionsMenu' && /Menu|Tooltip|Presence|Popper|Portal|Hint|Dismissable|StandIn/.test(n));

const pencil = <svg data-testid="pencil" />;
const trash = <svg data-testid="trash" />;

/** Two inline actions with distinct labels and spies, one with a reason on the locked row, and one in the menu only. */
function lightActions(spies: { edit?: ListReportRowAction['onSelect']; remove?: ListReportRowAction['onSelect']; duplicate?: ListReportRowAction['onSelect'] } = {}) {
  return (row: Row): readonly ListReportRowAction[] => [
    { id: 'edit', label: 'Edit', icon: pencil, onSelect: spies.edit ?? (() => {}) },
    {
      id: 'delete',
      label: 'Delete',
      icon: trash,
      tone: 'danger',
      disabledReason: row.locked ? `Record ${row.code} is archived` : undefined,
      onSelect: spies.remove ?? (() => {}),
    },
    { id: 'duplicate', label: 'Duplicate', onSelect: spies.duplicate ?? (() => {}) },
  ];
}

function InlineHost({ rowActions = lightActions(), rows = ROWS }: { rowActions?: ListReportRowActions<Row>; rows?: Row[] }) {
  const table = useListReport<Row>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
  return <ListReportTable table={table} aria-label="Records" rowActions={rowActions} rowActionsInline={2} />;
}

/** The actions cell of a row (its last cell). */
const actionsCell = (code: string) => rowOf(code).lastElementChild as HTMLElement;
const formOf = (code: string, which: 'wide' | 'narrow') =>
  actionsCell(code).querySelector(`[data-rop-row-actions-form="${which}"]`) as HTMLElement;
const inlineOf = (code: string, label: string) => within(formOf(code, 'wide')).getByRole('button', { name: `${label} ${code}` });
const wideTriggerOf = (code: string) => within(formOf(code, 'wide')).getByRole('button', { name: `Actions for ${code}` });
const narrowTriggerOf = (code: string) => within(formOf(code, 'narrow')).getByRole('button', { name: `Actions for ${code}` });
const controlsOf = (code: string) => [inlineOf(code, 'Edit'), inlineOf(code, 'Delete'), wideTriggerOf(code), narrowTriggerOf(code)];

/** Runs `script` with React's act environment off: its events reach React as a browser hands them over, before a render. */
async function outsideAct(script: () => void) {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = env.IS_REACT_ACT_ENVIRONMENT;
  env.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    script();
    await new Promise((resolve) => setTimeout(resolve, 30));
  } finally {
    env.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

const pointer = (type: string, init: MouseEventInit & { pointerType?: string } = {}) => {
  const { pointerType = 'mouse', ...rest } = init;
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...rest });
  Object.defineProperty(event, 'pointerType', { value: pointerType });
  return event;
};

describe('ListReportTable rowActions — machinery mounted when the row is first used', () => {
  it('an untouched row mounts no menu, tooltip or hint machinery', async () => {
    const user = userEvent.setup();
    render(<InlineHost />);
    for (const code of ['REC-0001', 'REC-0002', 'REC-0003']) expect(machineryIn(rowOf(code))).toEqual([]);
    // Plain buttons, all of them.
    expect(controlsOf('REC-0002')).toHaveLength(4);
    // The pointer entering a row's actions cell mounts that row's machinery, and only that row's.
    await user.hover(actionsCell('REC-0002'));
    const mounted = machineryIn(rowOf('REC-0002'));
    const count = (name: string) => mounted.filter((n) => n === name).length;
    // Two menus (wide and narrow form), two label tooltips and two hints (the inline actions), a stand-in per control.
    expect([count('DropdownMenu'), count('TooltipInternal'), count('ReasonHint'), count('TriggerStandIn')]).toEqual([2, 2, 2, 4]);
    expect(machineryIn(rowOf('REC-0001'))).toEqual([]);
    expect(machineryIn(rowOf('REC-0003'))).toEqual([]);
    // Kept once mounted.
    await user.unhover(actionsCell('REC-0002'));
    expect(machineryIn(rowOf('REC-0002')).filter((n) => n === 'DropdownMenu')).toHaveLength(2);
  });

  it("a pointer crossing a row's other cells, or a click or focus there, mounts nothing", async () => {
    const user = userEvent.setup();
    const open = vi.fn();
    const columns: ListReportColumn<Row>[] = [
      ...COLUMNS,
      { id: 'open', header: 'Open', accessor: (r) => r.code, cell: (r) => <button onClick={open}>{`Open ${r.code}`}</button> },
    ];
    function Linked() {
      const table = useListReport<Row>({ rows: ROWS, columns, getRowId: (r) => r.id, selectable: true });
      return <ListReportTable table={table} aria-label="Records" rowActions={lightActions()} rowActionsInline={2} />;
    }
    render(<Linked />);
    // Opening the record from the row (the pointer crosses the row and clicks one of its cells) mounts no machinery.
    await user.hover(screen.getByRole('cell', { name: 'Birch' }));
    await user.click(screen.getByRole('button', { name: 'Open REC-0002' }));
    expect(open).toHaveBeenCalledTimes(1);
    // The keyboard in the row's other cells (the selection box, the open button) does not either.
    act(() => within(rowOf('REC-0003')).getByRole('checkbox').focus());
    await user.tab();
    expect(screen.getByRole('button', { name: 'Open REC-0003' })).toHaveFocus();
    for (const code of ['REC-0001', 'REC-0002', 'REC-0003']) expect(machineryIn(rowOf(code))).toEqual([]);
    // The next Tab enters the actions cell: that row, and only that one, mounts its machinery.
    await user.tab();
    expect(inlineOf('REC-0003', 'Edit')).toHaveFocus();
    expect(machineryIn(rowOf('REC-0003'))).not.toEqual([]);
    expect(machineryIn(rowOf('REC-0002'))).toEqual([]);
  });

  it('the trigger and inline buttons keep their nodes when the machinery mounts', async () => {
    const user = userEvent.setup();
    render(<InlineHost />);
    const before = controlsOf('REC-0003');
    const attributes = before.map((el) => el.getAttributeNames().filter((n) => n !== 'id').sort());
    await user.hover(actionsCell('REC-0003'));
    expect(machineryIn(rowOf('REC-0003'))).not.toEqual([]);
    const after = controlsOf('REC-0003');
    after.forEach((el, i) => expect(el).toBe(before[i]));
    expect(after.map((el) => el.getAttributeNames().filter((n) => n !== 'id').sort())).toEqual(attributes);
    // The focus mounts it too, with the same nodes: on an inline button, and on a "…" (whose own handlers hear no focus).
    const focusBefore = controlsOf('REC-0001');
    act(() => focusBefore[0]!.focus());
    expect(machineryIn(rowOf('REC-0001'))).not.toEqual([]);
    controlsOf('REC-0001').forEach((el, i) => expect(el).toBe(focusBefore[i]));
    const triggerBefore = controlsOf('REC-0002');
    act(() => triggerBefore[3]!.focus());
    expect(machineryIn(rowOf('REC-0002'))).not.toEqual([]);
    controlsOf('REC-0002').forEach((el, i) => expect(el).toBe(triggerBefore[i]));
  });

  it("the trigger's ARIA is the same before and after the menu mounts", async () => {
    const user = userEvent.setup();
    render(<InlineHost />);
    const triggers = [wideTriggerOf('REC-0001'), narrowTriggerOf('REC-0001')];
    const aria = (el: HTMLElement) => ({
      role: el.tagName === 'BUTTON' && !el.getAttribute('role') ? 'button' : el.getAttribute('role'),
      name: el.getAttribute('aria-label'),
      haspopup: el.getAttribute('aria-haspopup'),
      expanded: el.getAttribute('aria-expanded'),
      state: el.getAttribute('data-state'),
    });
    const expected = { role: 'button', name: 'Actions for REC-0001', haspopup: 'menu', expanded: 'false', state: 'closed' };
    for (const el of triggers) expect(aria(el)).toEqual(expected);
    await user.hover(actionsCell('REC-0001'));
    expect(machineryIn(rowOf('REC-0001'))).not.toEqual([]);
    for (const el of triggers) {
      expect(aria(el)).toEqual(expected);
      expect(el).toHaveAccessibleName('Actions for REC-0001');
    }
    // Open: the trigger controls the menu, which takes its name from the trigger.
    await user.click(narrowTriggerOf('REC-0001'));
    const menu = await screen.findByRole('menu');
    const narrow = narrowTriggerOf('REC-0001');
    expect(narrow).toHaveAttribute('aria-expanded', 'true');
    expect(narrow).toHaveAttribute('data-state', 'open');
    expect(narrow).toHaveAttribute('aria-controls', menu.id);
    expect(menu).toHaveAccessibleName('Actions for REC-0001');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(narrow).toHaveAttribute('aria-expanded', 'false');
    expect(narrow).not.toHaveAttribute('aria-controls');
    await waitFor(() => expect(narrow).toHaveFocus());
  });

  it('a disabled inline action is described by its reason before any gesture', () => {
    render(<InlineHost />);
    expect(machineryIn(rowOf('REC-0002'))).toEqual([]);
    const remove = inlineOf('REC-0002', 'Delete');
    expect(remove).toHaveAttribute('aria-disabled', 'true');
    expect(remove).toHaveAccessibleDescription('Record REC-0002 is archived');
    // The enabled ones have no description; the same action on another row is enabled.
    expect(inlineOf('REC-0002', 'Edit')).not.toHaveAttribute('aria-describedby');
    expect(inlineOf('REC-0001', 'Delete')).not.toHaveAttribute('aria-describedby');
    expect(inlineOf('REC-0001', 'Delete')).not.toHaveAttribute('aria-disabled');
  });

  it('the pointer entering a row mounts its machinery within that event: a tap dispatched at once opens the menu', async () => {
    render(<InlineHost />);
    const narrow = narrowTriggerOf('REC-0003');
    let idAfterEntry: string | null = null;
    await outsideAct(() => {
      // A tap: the entry, the press, the release and the click, handed over together before React renders.
      narrow.dispatchEvent(pointer('pointerover', { relatedTarget: document.body, pointerType: 'touch' }));
      idAfterEntry = narrow.getAttribute('id');
      narrow.dispatchEvent(pointer('pointerdown', { pointerType: 'touch' }));
      narrow.dispatchEvent(pointer('pointerup', { pointerType: 'touch' }));
      narrow.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(idAfterEntry).not.toBeNull();
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveAccessibleName('Actions for REC-0003');
    expect(narrow).toHaveAttribute('aria-expanded', 'true');
  });

  it('a press on an untouched trigger released elsewhere before the mount opens nothing; the next click opens the menu', async () => {
    const user = userEvent.setup();
    render(<InlineHost />);
    const narrow = narrowTriggerOf('REC-0001');
    await outsideAct(() => {
      // No entry first (a script): the press waits for the mount, and is released on another row before it.
      narrow.dispatchEvent(pointer('pointerdown'));
      inlineOf('REC-0003', 'Edit').dispatchEvent(pointer('pointerup'));
    });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(narrow).toHaveAttribute('aria-expanded', 'false');
    await user.click(narrow);
    expect(await screen.findByRole('menu')).toHaveAccessibleName('Actions for REC-0001');
  });

  it('a key pressed on an untouched trigger before the mount (focus and Enter at once) opens the menu on its first item', async () => {
    render(<InlineHost />);
    const narrow = narrowTriggerOf('REC-0002');
    await outsideAct(() => {
      narrow.focus();
      narrow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Edit' })).toHaveFocus());
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(narrow).toHaveFocus());
  });

  it("ArrowUp on an untouched '…' with focus and key in the same task opens the menu on the last item, with no error", async () => {
    // The trigger's ArrowUp reads the event's `currentTarget`, which React clears once its own dispatch is over: the
    // replayed key must still see the trigger there. A thrown handler would unmount the whole tree.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<InlineHost />);
    const narrow = narrowTriggerOf('REC-0001');
    // As a consumer's test usually writes it: both in the same task, before the machinery mounts.
    act(() => {
      narrow.focus();
      fireEvent.keyDown(narrow, { key: 'ArrowUp' });
    });
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    expect(screen.getByRole('menu')).toHaveAccessibleName('Actions for REC-0001');
    expect(container).toContainElement(narrow);
    expect(errors).not.toHaveBeenCalled();
    // The same in the browser's way: the events reach React before any render.
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(narrow).toHaveFocus());
    const other = narrowTriggerOf('REC-0003');
    await outsideAct(() => {
      other.focus();
      other.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    expect(screen.getByRole('menu')).toHaveAccessibleName('Actions for REC-0003');
    expect(errors).not.toHaveBeenCalled();
  });

  it('a focus moved by a script into an untouched row (returnFocusRef, keep-focus) mounts its menu: Enter opens it, no tooltip opens', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost />
      </TooltipProvider>,
    );
    const edit = inlineOf('REC-0003', 'Edit');
    act(() => edit.focus());
    expect(machineryIn(rowOf('REC-0003'))).not.toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByRole('tooltip')).toBeNull();
    // Nor the reason's hint of an unavailable one, focused by a script in another untouched row.
    act(() => inlineOf('REC-0002', 'Delete').focus());
    expect(machineryIn(rowOf('REC-0002'))).not.toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByRole('tooltip')).toBeNull();
    const wide = wideTriggerOf('REC-0003');
    act(() => wide.focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
  });

  it('the first Tab onto an untouched inline action opens its label, or its reason when it has one', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost />
      </TooltipProvider>,
    );
    // From the last control of the first row: the next Tab enters the second row, untouched.
    act(() => narrowTriggerOf('REC-0001').focus());
    expect(machineryIn(rowOf('REC-0002'))).toEqual([]);
    await user.tab();
    expect(inlineOf('REC-0002', 'Edit')).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Edit$/);
    expect(inlineOf('REC-0002', 'Edit')).toHaveAttribute('data-state', 'instant-open');
    await user.tab();
    expect(inlineOf('REC-0002', 'Delete')).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(/^Delete: Record REC-0002 is archived$/));
    expect(inlineOf('REC-0002', 'Edit')).toHaveAttribute('data-state', 'closed');
  });

  it('the first Tab straight onto an untouched unavailable inline action opens its reason', async () => {
    const user = userEvent.setup();
    // The unavailable action first: the Tab that enters the row lands on it.
    const reasonFirst: ListReportRowActions<Row> = (row) => [...lightActions()(row)].reverse();
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost rowActions={reasonFirst} />
      </TooltipProvider>,
    );
    act(() => narrowTriggerOf('REC-0001').focus());
    expect(machineryIn(rowOf('REC-0002'))).toEqual([]);
    await user.tab();
    expect(inlineOf('REC-0002', 'Delete')).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(/^Delete: Record REC-0002 is archived$/));
  });

  it("a page that renders the rows in its own keydown handler (flushSync): the first Tab onto an untouched inline action opens its label", async () => {
    const user = userEvent.setup();
    function Rerendering() {
      const [tick, setTick] = useState(0);
      useEffect(() => {
        const onKey = () => flushSync(() => setTick((t) => t + 1));
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
      }, []);
      // New action objects at every tick: the rows and their actions render again in the keydown, before the focus moves.
      const rowActions = useCallback<ListReportRowActions<Row>>((row) => lightActions()(row).map((a) => ({ ...a, tick })), [tick]);
      return <InlineHost rowActions={rowActions} />;
    }
    render(
      <TooltipProvider delayDuration={0}>
        <Rerendering />
      </TooltipProvider>,
    );
    act(() => narrowTriggerOf('REC-0002').focus());
    expect(machineryIn(rowOf('REC-0003'))).toEqual([]);
    await user.tab();
    expect(inlineOf('REC-0003', 'Edit')).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Edit$/);
  });

  it('a press with no pointer entry before it (a script) on an untouched trigger opens its menu', async () => {
    render(<InlineHost />);
    const narrow = narrowTriggerOf('REC-0002');
    await outsideAct(() => {
      narrow.dispatchEvent(pointer('pointerdown'));
    });
    expect(await screen.findByRole('menu')).toHaveAccessibleName('Actions for REC-0002');
    expect(narrow).toHaveAttribute('aria-expanded', 'true');
    await outsideAct(() => {
      narrow.dispatchEvent(pointer('pointerup'));
    });
  });

  it('a pointer move that reaches an untouched inline action with no entry before it (a script) opens its label', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost />
      </TooltipProvider>,
    );
    const edit = inlineOf('REC-0003', 'Edit');
    await outsideAct(() => {
      edit.dispatchEvent(pointer('pointermove'));
    });
    expect(machineryIn(rowOf('REC-0003'))).not.toEqual([]);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Edit$/);
  });

  it('a press and its release on a used inline action are delivered once: a later render does not replay the press', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost />
      </TooltipProvider>,
    );
    await user.hover(actionsCell('REC-0001'));
    await user.unhover(actionsCell('REC-0001'));
    const edit = inlineOf('REC-0001', 'Edit');
    act(() => edit.focus());
    // A press and its release on the focused button (no focus change, no render in between).
    await outsideAct(() => {
      edit.dispatchEvent(pointer('pointerdown'));
      edit.dispatchEvent(pointer('pointerup'));
    });
    // The focus leaves (the button renders again), then comes back from the keyboard: its label opens.
    act(() => inlineOf('REC-0001', 'Delete').focus());
    await user.tab({ shift: true });
    expect(edit).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Edit$/);
  });

  it('events after the mount reach the menu once: it stays open, then closed, across later renders', async () => {
    const user = userEvent.setup();
    let bump: () => void = () => {};
    function Bumping() {
      const [, setN] = useState(0);
      bump = () => setN((n) => n + 1);
      return <InlineHost />;
    }
    render(<Bumping />);
    await user.hover(actionsCell('REC-0001'));
    await user.click(narrowTriggerOf('REC-0001'));
    expect(await screen.findByRole('menu')).toHaveAccessibleName('Actions for REC-0001');
    act(() => bump());
    act(() => bump());
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(narrowTriggerOf('REC-0001')).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    act(() => bump());
    act(() => bump());
    expect(screen.queryByRole('menu')).toBeNull();
    expect(narrowTriggerOf('REC-0001')).toHaveAttribute('aria-expanded', 'false');
  });

  it('a press queued on an untouched trigger whose row goes away before the mount leaves no release watch', async () => {
    const added: EventListenerOrEventListenerObject[] = [];
    const removed: EventListenerOrEventListenerObject[] = [];
    const add = document.addEventListener.bind(document);
    const remove = document.removeEventListener.bind(document);
    vi.spyOn(document, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'pointerup' && listener) added.push(listener);
      add(type, listener, options);
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (type === 'pointerup' && listener) removed.push(listener);
      remove(type, listener, options);
    });
    let drop: () => void = () => {};
    function Dropping() {
      const [rows, setRows] = useState(ROWS);
      drop = () => setRows((current) => current.filter((r) => r.id !== 'b'));
      return <InlineHost rows={rows} />;
    }
    render(<Dropping />);
    const narrow = narrowTriggerOf('REC-0002');
    await outsideAct(() => {
      // The press waits for the mount; its row goes in the same batch, so the machinery never mounts.
      narrow.dispatchEvent(pointer('pointerdown'));
      drop();
    });
    expect(screen.queryByRole('cell', { name: 'REC-0002' })).toBeNull();
    expect(added.length).toBeGreaterThan(0);
    for (const listener of added) expect(removed).toContain(listener);
  });

  it('a row with no actions, used, then given actions: the new actions are still untouched', async () => {
    const user = userEvent.setup();
    let give: () => void = () => {};
    function Giving() {
      const [withActions, setWithActions] = useState(false);
      give = () => setWithActions(true);
      const rowActions = useCallback<ListReportRowActions<Row>>(
        (row) => (withActions || row.id !== 'a' ? lightActions()(row) : []),
        [withActions],
      );
      return <InlineHost rowActions={rowActions} />;
    }
    render(<Giving />);
    const cell = actionsCell('REC-0001');
    expect(within(cell).queryAllByRole('button')).toEqual([]);
    await user.hover(cell);
    act(() => cell.dispatchEvent(new FocusEvent('focusin', { bubbles: true })));
    await user.unhover(cell);
    act(() => give());
    expect(controlsOf('REC-0001')).toHaveLength(4);
    expect(machineryIn(rowOf('REC-0001'))).toEqual([]);
  });

  it('the first hover on an untouched inline action opens its label', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost />
      </TooltipProvider>,
    );
    await user.hover(inlineOf('REC-0001', 'Edit'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Edit$/);
    await user.hover(inlineOf('REC-0002', 'Delete'));
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(/^Delete: Record REC-0002 is archived$/), { timeout: 1500 });
  });

  it("only a plain primary press gives the '…' the focus (the menu returns it there); a secondary or Ctrl press leaves it", async () => {
    render(<InlineHost />);
    const edit = inlineOf('REC-0003', 'Edit');
    act(() => edit.focus());
    const wide = wideTriggerOf('REC-0001');
    // The press itself focuses the "…" (the menu then moves the focus into itself): counted on the "…" as it happens.
    let focused = 0;
    wide.addEventListener('focus', () => (focused += 1));
    await outsideAct(() => {
      wide.dispatchEvent(pointer('pointerdown', { button: 2, buttons: 2 }));
      wide.dispatchEvent(pointer('pointerup', { button: 2 }));
    });
    expect(edit).toHaveFocus();
    await outsideAct(() => {
      wide.dispatchEvent(pointer('pointerdown', { button: 0, buttons: 1, ctrlKey: true }));
      wide.dispatchEvent(pointer('pointerup', { button: 0, ctrlKey: true }));
    });
    expect(edit).toHaveFocus();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(focused).toBe(0);
    await outsideAct(() => {
      wide.dispatchEvent(pointer('pointerdown', { button: 0, buttons: 1 }));
      wide.dispatchEvent(pointer('pointerup', { button: 0 }));
    });
    expect(await screen.findByRole('menu')).toHaveAccessibleName('Actions for REC-0001');
    expect(focused).toBe(1);
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await waitFor(() => expect(wide).toHaveFocus());
  });

  it('a focus just after a released Tab opens the reason of an untouched unavailable action, never the label of an available one', async () => {
    // The two rules of `Tooltip` and `ReasonHint`, kept per control: the label only while the key is down, the reason
    // also within a moment after its release (a focus moved in a timeout after the key, as a roving-focus group does).
    render(
      <TooltipProvider delayDuration={0}>
        <InlineHost />
      </TooltipProvider>,
    );
    const releasedTab = () => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true, cancelable: true }));
    };
    // Found first: the focus follows the key's release at once (a query can take longer than the moment it is given).
    const edit = inlineOf('REC-0003', 'Edit');
    const remove = inlineOf('REC-0002', 'Delete');
    releasedTab();
    act(() => edit.focus());
    expect(machineryIn(rowOf('REC-0003'))).not.toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByRole('tooltip')).toBeNull();
    releasedTab();
    act(() => remove.focus());
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(/^Delete: Record REC-0002 is archived$/));
  });

  it('an inline click before the mount calls the action once; a disabled one never', async () => {
    const edit = vi.fn();
    const remove = vi.fn();
    render(<InlineHost rowActions={lightActions({ edit, remove })} />);
    await outsideAct(() => {
      inlineOf('REC-0001', 'Edit').click();
      inlineOf('REC-0002', 'Delete').click();
    });
    expect(edit).toHaveBeenCalledTimes(1);
    expect(edit.mock.calls[0]![0].returnFocusRef.current).toBe(inlineOf('REC-0001', 'Edit'));
    expect(remove).not.toHaveBeenCalled();
  });

  it('mounting a row renders none of the cells of any row, and no other actions cell', async () => {
    const user = userEvent.setup();
    const cells: string[] = [];
    const columns: ListReportColumn<Row>[] = [
      { id: 'code', header: 'Code', accessor: (r) => r.code },
      {
        id: 'name',
        header: 'Name',
        accessor: (r) => r.name,
        cell: (r) => {
          cells.push(r.id);
          return r.name;
        },
      },
    ];
    const labels: string[] = [];
    const rowActions: ListReportRowActions<Row> = (row) => {
      labels.push(row.id);
      return lightActions()(row);
    };
    function Counted() {
      const table = useListReport<Row>({ rows: ROWS, columns, getRowId: (r) => r.id });
      return <ListReportTable table={table} aria-label="Records" rowActions={rowActions} rowActionsInline={2} />;
    }
    render(<Counted />);
    cells.length = 0;
    labels.length = 0;
    await user.hover(actionsCell('REC-0001'));
    expect(machineryIn(rowOf('REC-0001'))).not.toEqual([]);
    expect(cells).toEqual([]);
    expect(labels).toEqual([]);
  });

  it('a row whose actions are all disabled with reasons: described before any gesture, the first click opens the menu, nothing runs', async () => {
    const user = userEvent.setup();
    const edit = vi.fn();
    const remove = vi.fn();
    const duplicate = vi.fn();
    const allDisabled: ListReportRowActions<Row> = (row) => [
      { id: 'edit', label: 'Edit', icon: pencil, disabledReason: `${row.code} is being reviewed`, onSelect: edit },
      { id: 'delete', label: 'Delete', icon: trash, tone: 'danger', disabledReason: `${row.code} has open invoices`, onSelect: remove },
      { id: 'duplicate', label: 'Duplicate', disabledReason: 'The daily quota is reached', onSelect: duplicate },
    ];
    render(<InlineHost rowActions={allDisabled} />);
    expect(machineryIn(rowOf('REC-0003'))).toEqual([]);
    expect(inlineOf('REC-0003', 'Edit')).toHaveAccessibleDescription('REC-0003 is being reviewed');
    expect(inlineOf('REC-0003', 'Delete')).toHaveAccessibleDescription('REC-0003 has open invoices');
    for (const label of ['Edit', 'Delete']) expect(inlineOf('REC-0003', label)).toHaveAttribute('aria-disabled', 'true');
    await user.click(inlineOf('REC-0003', 'Edit'));
    await user.click(inlineOf('REC-0003', 'Delete'));
    await user.click(narrowTriggerOf('REC-0003'));
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveAccessibleName('Actions for REC-0003');
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map((i) => i.getAttribute('aria-disabled'))).toEqual(['true', 'true', 'true']);
    await user.click(within(menu).getByRole('menuitem', { name: /Duplicate/ }));
    expect([edit, remove, duplicate].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('a row re-rendered with other actions while mounted keeps the menu working with the new ones', async () => {
    const user = userEvent.setup();
    const archive = vi.fn();
    let setActions: (next: ListReportRowActions<Row>) => void = () => {};
    function Switching() {
      const [rowActions, set] = useState<ListReportRowActions<Row>>(() => lightActions());
      setActions = (next) => set(() => next);
      return <InlineHost rowActions={rowActions} />;
    }
    render(<Switching />);
    await user.hover(actionsCell('REC-0001'));
    act(() => setActions(() => [{ id: 'archive', label: 'Archive', onSelect: archive }]));
    await user.click(narrowTriggerOf('REC-0001'));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));
    expect(archive).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Edit REC-0001' })).toBeNull();
  });
});

describe('row actions: a disabledReason that counts as none', () => {
  it.each(NO_REASONS)('$name gives the markup of no reason, and the action works', async ({ value }) => {
    const onSelect = vi.fn();
    const table = (extra: { disabledReason?: string | false | null | undefined }) => (
      <Host rows={ROWS.slice(0, 1)} rowActions={() => [{ id: 'duplicate', label: 'Duplicate', onSelect, ...extra }]} />
    );
    render(table({}));
    await userEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    const expected = withStableIds(document.body.innerHTML);
    cleanup();
    render(table({ disabledReason: value }));
    await userEvent.click(screen.getByRole('button', { name: /^Actions for / }));
    expect(withStableIds(document.body.innerHTML)).toBe(expected);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
