import { NO_REASONS } from '../../test/helpers/no-reason';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { resetDesignWarnings } from '../internal/design-warn';
import { TooltipProvider } from '../tooltip/Tooltip';
import { ListReport } from './ListReport';
import { ListReportTable } from './ListReportTable';
import { rowActionsButtonClass } from './list-report-table-styles';
import type { ListReportColumn, ListReportRowAction, ListReportRowActionContext, ListReportRowActions } from './types';
import { useListReport } from './use-list-report';

// jsdom lacks what Radix measures and scrolls with. The ResizeObserver records its callbacks: the
// change of form under an open menu is driven from the tests (jsdom has no layout, so no container query).
const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver = class {
    private entry: { callback: ResizeObserverCallback; targets: Element[] };
    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, targets: [] };
      observers.push(this.entry);
    }
    observe(target: Element) {
      this.entry.targets.push(target);
    }
    unobserve() {}
    disconnect() {
      this.entry.targets = [];
    }
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  observers.length = 0;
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

const trash = <svg data-testid="trash" />;
const pencil = <svg data-testid="pencil" />;

type Spy = ListReportRowAction['onSelect'];

/** Duplicate (no icon), Delete (icon, danger, disabled when locked). */
function actionsFor(spies: { duplicate?: Spy; remove?: Spy } = {}): ListReportRowActions<Row> {
  return (row) => [
    { id: 'duplicate', label: 'Duplicate', onSelect: spies.duplicate ?? (() => {}) },
    { id: 'delete', label: 'Delete', icon: trash, tone: 'danger', disabled: row.locked, onSelect: spies.remove ?? (() => {}) },
  ];
}

interface HostProps {
  rows?: Row[];
  rowActions?: ListReportRowActions<Row>;
  rowActionsInline?: number;
  labels?: Parameters<typeof ListReportTable>[0]['labels'];
  status?: 'ready' | 'loading';
}

function Host({ rows = ROWS, rowActions = actionsFor(), rowActionsInline, labels, status }: HostProps) {
  const table = useListReport<Row>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
  return (
    <ListReportTable table={table} aria-label="Records" rowActions={rowActions} rowActionsInline={rowActionsInline} labels={labels} status={status} />
  );
}

const rowOf = (number: string) => screen.getByRole('cell', { name: number }).closest('tr') as HTMLTableRowElement;
const cellOf = (number: string) => rowOf(number).lastElementChild as HTMLTableCellElement;
const form = (number: string, which: 'wide' | 'narrow') =>
  cellOf(number).querySelector(`[data-rop-row-actions-form="${which}"]`) as HTMLElement;
const inlineButton = (number: string, label = 'Delete') => within(form(number, 'wide')).getByRole('button', { name: `${label} ${number}` });
const wideTrigger = (number: string) => within(form(number, 'wide')).queryByRole('button', { name: `Actions for ${number}` });
const narrowTrigger = (number: string) => within(form(number, 'narrow')).getByRole('button', { name: `Actions for ${number}` });

describe('ListReportTable rowActionsInline — default and invalid values', () => {
  it('absent or 0: the DOM of the menu-only cell, unchanged (no forms, no container, no width variable)', () => {
    const { container, rerender } = render(<Host />);
    const before = container.innerHTML;
    rerender(<Host rowActionsInline={0} />);
    expect(container.innerHTML).toBe(before);
    expect(container.querySelector('[data-rop-row-actions-form]')).toBeNull();
    expect(container.innerHTML).not.toMatch(/@container|row-actions-width|row-actions-inline/);
    expect((container.querySelector('colgroup > col:last-child') as HTMLElement).style.width).toBe('var(--rop-list-report-row-height)');
  });

  it('without rowActions it does nothing (no container, no column)', () => {
    function NoActions() {
      const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
      return <ListReportTable table={table} aria-label="Records" rowActionsInline={2} />;
    }
    const { container } = render(<NoActions />);
    expect(container.querySelectorAll('colgroup > col')).toHaveLength(COLUMNS.length);
    expect(container.innerHTML).not.toMatch(/@container|row-actions/);
  });

  it.each([
    [-1, 0],
    [1.7, 1],
    [Number.NaN, 0],
  ])('%s: reported in development, used as %s', (value, used) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<Host rowActionsInline={value} />);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('rowActionsInline must be a whole number'));
    expect(container.querySelectorAll('[data-rop-row-actions-form="wide"]').length).toBe(used > 0 ? ROWS.length : 0);
    if (used > 0) expect(screen.getByRole('table').style.getPropertyValue('--rop-list-report-row-actions-inline')).toBe(String(used));
  });

  it('menu only: a press on a trigger takes the focus, so the menu gives it back to that trigger, not to the control focused before', async () => {
    const user = userEvent.setup();
    render(<Host />);
    const first = screen.getByRole('button', { name: 'Actions for REC-0001' });
    const third = screen.getByRole('button', { name: 'Actions for REC-0003' });
    first.focus();
    await user.click(third);
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(third).toHaveFocus());
  });

  it.each([0, 1, 3])('a valid value (%s) reports nothing', (value) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Host rowActionsInline={value} />);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('ListReportTable rowActionsInline — two forms from the same descriptors', () => {
  it('wide form: the first action with an icon inline, the rest in a menu; narrow form: every action in the menu', async () => {
    const user = userEvent.setup();
    render(<Host rowActionsInline={1} />);
    for (const row of ROWS) {
      const wide = form(row.code, 'wide');
      const narrow = form(row.code, 'narrow');
      // Wide: Delete inline (before the trigger's slot), Duplicate (no icon) in the menu.
      const buttons = within(wide).getAllByRole('button');
      expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([`Delete ${row.code}`, `Actions for ${row.code}`]);
      expect(within(narrow).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([`Actions for ${row.code}`]);
    }
    await user.click(wideTrigger('REC-0001')!);
    const wideMenu = await screen.findByRole('menu');
    expect(within(wideMenu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Duplicate']);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await user.click(narrowTrigger('REC-0001'));
    const narrowMenu = await screen.findByRole('menu');
    expect(within(narrowMenu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Duplicate', 'Delete']);
  });

  it('the inline button: ghost icon-sm, danger tone, the icon decorative, named by labels.rowAction', () => {
    render(<Host rowActionsInline={1} labels={{ rowAction: (action, row) => `${action} record ${row}` }} />);
    const button = within(form('REC-0001', 'wide')).getByRole('button', { name: 'Delete record REC-0001' });
    expect(button).toHaveClass(rowActionsButtonClass);
    expect(button.className).toContain('text-rop-error');
    const icon = within(button).getByTestId('trash');
    expect(icon.parentElement).toHaveAttribute('aria-hidden', 'true');
    // No tooltip at mount.
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(button).not.toHaveAttribute('aria-describedby');
  });

  it('a default-tone action inline has no danger colour', () => {
    const rowActions: ListReportRowActions<Row> = () => [{ id: 'edit', label: 'Edit', icon: pencil, onSelect: () => {} }];
    render(<Host rowActions={rowActions} rowActionsInline={1} />);
    expect(inlineButton('REC-0001', 'Edit').className).not.toContain('text-rop-error');
  });

  it('inline click and menu item: onSelect once each, for the same row, with the control used as returnFocusRef', async () => {
    const user = userEvent.setup();
    const remove = vi.fn<(ctx: ListReportRowActionContext) => void>();
    render(<Host rowActions={actionsFor({ remove })} rowActionsInline={1} />);
    await user.click(inlineButton('REC-0003'));
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0]![0].returnFocusRef.current).toBe(inlineButton('REC-0003'));

    await user.click(narrowTrigger('REC-0003'));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove.mock.calls[1]![0].returnFocusRef.current).toBe(narrowTrigger('REC-0003'));
    // The inline button had the focus before the press on the trigger: it is the trigger that gets it back.
    await waitFor(() => expect(narrowTrigger('REC-0003')).toHaveFocus());
  });

  it('Enter and Space on the inline button call onSelect once each', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    render(<Host rowActions={actionsFor({ remove })} rowActionsInline={1} />);
    inlineButton('REC-0001').focus();
    await user.keyboard('{Enter}');
    expect(remove).toHaveBeenCalledTimes(1);
    await user.keyboard(' ');
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it('the wide menu passes its own trigger as returnFocusRef', async () => {
    const user = userEvent.setup();
    const duplicate = vi.fn<(ctx: ListReportRowActionContext) => void>();
    render(<Host rowActions={actionsFor({ duplicate })} rowActionsInline={1} />);
    await user.click(wideTrigger('REC-0001')!);
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(duplicate).toHaveBeenCalledTimes(1);
    expect(duplicate.mock.calls[0]![0].returnFocusRef.current).toBe(wideTrigger('REC-0001'));
  });

  it('disabled: the inline button is aria-disabled (still focusable), click/Enter/Space do nothing; the menu item is disabled', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    render(<Host rowActions={actionsFor({ remove })} rowActionsInline={1} />);
    const button = inlineButton('REC-0002');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    await user.click(button);
    button.focus();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(remove).not.toHaveBeenCalled();

    await user.click(narrowTrigger('REC-0002'));
    const item = await screen.findByRole('menuitem', { name: 'Delete' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAttribute('data-disabled');
    await user.click(item);
    item.focus();
    await user.keyboard('{Enter}');
    expect(remove).not.toHaveBeenCalled();
  });

  it('a new rowActions (disabled, label, onSelect) is reflected in both forms at the next render', async () => {
    const user = userEvent.setup();
    const first = vi.fn();
    const second = vi.fn();
    const make =
      (label: string, disabled: boolean, onSelect: Spy): ListReportRowActions<Row> =>
      () => [{ id: 'delete', label, icon: trash, disabled, onSelect }];
    const { rerender } = render(<Host rowActions={make('Delete', true, first)} rowActionsInline={1} />);
    expect(inlineButton('REC-0001')).toHaveAttribute('aria-disabled', 'true');

    rerender(<Host rowActions={make('Remove', false, second)} rowActionsInline={1} />);
    const button = inlineButton('REC-0001', 'Remove');
    expect(button).not.toHaveAttribute('aria-disabled');
    await user.click(button);
    expect(second).toHaveBeenCalledTimes(1);
    await user.click(narrowTrigger('REC-0001'));
    const item = await screen.findByRole('menuitem', { name: 'Remove' });
    expect(item).not.toHaveAttribute('aria-disabled');
    await user.click(item);
    expect(second).toHaveBeenCalledTimes(2);
    expect(first).not.toHaveBeenCalled();
  });

  it('an inline action enabled while it has the focus stays focused (same node) and becomes activatable', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    const make =
      (disabled: boolean): ListReportRowActions<Row> =>
      () => [{ id: 'delete', label: 'Delete', icon: trash, disabled, onSelect: remove }];
    const { rerender } = render(<Host rowActions={make(true)} rowActionsInline={1} />);
    const button = inlineButton('REC-0001');
    button.focus();
    rerender(<Host rowActions={make(false)} rowActionsInline={1} />);
    expect(inlineButton('REC-0001')).toBe(button);
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('actions without an icon stay in the menu even with room for them', () => {
    const rowActions: ListReportRowActions<Row> = () => [
      { id: 'a', label: 'Approve', onSelect: () => {} },
      { id: 'b', label: 'Reject', onSelect: () => {} },
    ];
    render(<Host rowActions={rowActions} rowActionsInline={2} />);
    expect(within(form('REC-0001', 'wide')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Actions for REC-0001',
    ]);
  });

  it('every action inline: no trigger in the wide form (its slot stays), the narrow form keeps its trigger', () => {
    const rowActions: ListReportRowActions<Row> = () => [
      { id: 'edit', label: 'Edit', icon: pencil, onSelect: () => {} },
      { id: 'delete', label: 'Delete', icon: trash, onSelect: () => {} },
    ];
    render(<Host rowActions={rowActions} rowActionsInline={2} />);
    const wide = form('REC-0001', 'wide');
    expect(within(wide).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Edit REC-0001', 'Delete REC-0001']);
    expect(wideTrigger('REC-0001')).toBeNull();
    // The last child is the trigger's slot, empty.
    expect(wide.lastElementChild).toBeEmptyDOMElement();
    expect(narrowTrigger('REC-0001')).toBeInTheDocument();
  });

  it('more slots than actions with an icon: the extra ones stay empty, no error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Host rowActionsInline={3} />);
    expect(within(form('REC-0001', 'wide')).getAllByRole('button')).toHaveLength(2);
    expect(error).not.toHaveBeenCalled();
  });

  it('the inline actions are the first n with an icon, in their order; the others keep theirs in the menu', async () => {
    const user = userEvent.setup();
    const rowActions: ListReportRowActions<Row> = () => [
      { id: 'dup', label: 'Duplicate', onSelect: () => {} },
      { id: 'edit', label: 'Edit', icon: pencil, onSelect: () => {} },
      { id: 'archive', label: 'Archive', onSelect: () => {} },
      { id: 'delete', label: 'Delete', icon: trash, onSelect: () => {} },
    ];
    render(<Host rowActions={rowActions} rowActionsInline={1} />);
    expect(within(form('REC-0001', 'wide')).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Edit REC-0001',
      'Actions for REC-0001',
    ]);
    await user.click(wideTrigger('REC-0001')!);
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Duplicate', 'Archive', 'Delete']);
  });

  it('a row with no actions: both forms empty, the cell keeps its place', () => {
    render(<Host rowActions={(r) => (r.id === 'b' ? [] : actionsFor()(r))} rowActionsInline={1} />);
    expect(within(cellOf('REC-0002')).queryAllByRole('button')).toHaveLength(0);
    expect(form('REC-0002', 'wide')).toBeInTheDocument();
    expect(form('REC-0002', 'narrow')).toBeEmptyDOMElement();
  });
});

describe('ListReportTable rowActionsInline — width of the column', () => {
  it('the <col> and the minimum width read the width variable; the table sets the count, the container is a size container', () => {
    const { container } = render(<Host rowActionsInline={2} />);
    const table = screen.getByRole('table');
    expect((container.querySelector('colgroup > col:last-child') as HTMLElement).style.width).toBe('var(--rop-list-report-row-actions-width)');
    expect(table.style.minWidth).toBe('calc(240px + var(--rop-list-report-row-actions-width))');
    expect(table.style.getPropertyValue('--rop-list-report-row-actions-inline')).toBe('2');
    expect(table.className).toContain('[--rop-list-report-row-actions-width:var(--rop-list-report-row-height)]');
    expect(table.className).toContain('@min-[40rem]:[--rop-list-report-row-actions-width:');
    expect(table.parentElement!.className.split(' ')).toContain('@container');
  });

  // The same `rowActions` function across renders: only the prop under test can re-render the rows.
  const stable = actionsFor();

  it('a change of rowActionsInline re-renders the memoized rows', () => {
    const { rerender } = render(<Host rowActions={stable} rowActionsInline={1} />);
    expect(within(form('REC-0001', 'wide')).getAllByRole('button')).toHaveLength(2);
    rerender(<Host rowActions={stable} rowActionsInline={0} />);
    expect(cellOf('REC-0001').querySelector('[data-rop-row-actions-form]')).toBeNull();
    rerender(<Host rowActions={stable} rowActionsInline={1} />);
    expect(form('REC-0001', 'wide')).toBeInTheDocument();
  });

  it('a change of labels.rowAction re-renders the memoized rows', () => {
    const { rerender } = render(<Host rowActions={stable} rowActionsInline={1} labels={{ rowAction: (a, r) => `${a} ${r}` }} />);
    rerender(<Host rowActions={stable} rowActionsInline={1} labels={{ rowAction: (a, r) => `${a} record ${r}` }} />);
    expect(within(form('REC-0001', 'wide')).getByRole('button', { name: 'Delete record REC-0001' })).toBeInTheDocument();
  });

  it('loading without rows: the skeleton keeps the column (no fake controls)', () => {
    const { container } = render(<Host rows={[]} status="loading" rowActionsInline={1} />);
    const skeleton = container.querySelector('tbody tr[data-rop-skeleton]') as HTMLTableRowElement;
    expect(skeleton.cells).toHaveLength(COLUMNS.length + 1);
    expect(within(container.querySelector('tbody') as HTMLElement).queryAllByRole('button')).toHaveLength(0);
  });
});

describe('ListReportTable rowActionsInline — the form changes under an open menu', () => {
  // jsdom has no layout: "displayed" is what `checkVisibility` says, stubbed per element.
  function setDisplayed(displayed: (el: Element) => boolean) {
    vi.spyOn(Element.prototype, 'checkVisibility').mockImplementation(function (this: Element) {
      return displayed(this);
    });
  }
  const observerOf = (el: Element) => observers.find((o) => o.targets.includes(el));
  const fire = (el: Element) => act(() => observerOf(el)!.callback([], {} as ResizeObserver));

  it('narrow → wide: the menu closes without running anything, the focus goes to the first inline button of the row', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    const duplicate = vi.fn();
    Element.prototype.checkVisibility ??= () => true;
    render(<Host rowActions={actionsFor({ remove, duplicate })} rowActionsInline={1} />);
    const narrow = narrowTrigger('REC-0001');
    // No observer while every menu is closed.
    expect(observerOf(narrow)).toBeUndefined();
    await user.click(narrow);
    await screen.findByRole('menu');
    expect(observerOf(narrow)).toBeDefined();
    // The container becomes wide: the narrow form is hidden.
    setDisplayed((el) => !el.closest('[data-rop-row-actions-form="narrow"]'));
    fire(narrow);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(inlineButton('REC-0001')).toHaveFocus();
    // Still there a frame later (the menu's own return of the focus left it alone).
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    expect(inlineButton('REC-0001')).toHaveFocus();
    expect(remove).not.toHaveBeenCalled();
    expect(duplicate).not.toHaveBeenCalled();
    // Closed: no observer left.
    expect(observerOf(narrow)).toBeUndefined();
  });

  it('wide → narrow: the focus goes to the narrow trigger of the row', async () => {
    const user = userEvent.setup();
    Element.prototype.checkVisibility ??= () => true;
    render(<Host rowActionsInline={1} />);
    const wide = wideTrigger('REC-0003')!;
    await user.click(wide);
    await screen.findByRole('menu');
    setDisplayed((el) => !el.closest('[data-rop-row-actions-form="wide"]'));
    fire(wide);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(narrowTrigger('REC-0003')).toHaveFocus();
  });

  it('wide → narrow with the focus on an inline button (no menu open): the focus goes to the "…" of the row, not body', async () => {
    Element.prototype.checkVisibility ??= () => true;
    render(<Host rowActionsInline={1} />);
    const button = inlineButton('REC-0002');
    // No observer while nothing of the row has the focus.
    expect(observerOf(button)).toBeUndefined();
    act(() => button.focus());
    expect(observerOf(button)).toBeDefined();
    // The container becomes narrow: the wide form is hidden, the browser drops the focus.
    setDisplayed((el) => !el.closest('[data-rop-row-actions-form="wide"]'));
    act(() => button.blur());
    fire(button);
    expect(narrowTrigger('REC-0002')).toHaveFocus();
  });

  it('an inline button that loses the focus normally stops being observed', async () => {
    Element.prototype.checkVisibility ??= () => true;
    render(<Host rowActionsInline={1} />);
    const button = inlineButton('REC-0002');
    act(() => button.focus());
    expect(observerOf(button)).toBeDefined();
    act(() => button.blur());
    expect(observerOf(button)).toBeUndefined();
  });

  it('without layout (nothing is laid out when the menu opens) a resize never closes the menu', async () => {
    const user = userEvent.setup();
    render(<Host rowActionsInline={1} />);
    const narrow = narrowTrigger('REC-0001');
    await user.click(narrow);
    await screen.findByRole('menu');
    // Still nothing laid out (as at the opening): the observer has nothing to act on.
    fire(narrow);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('a resize that keeps the form changes nothing', async () => {
    const user = userEvent.setup();
    Element.prototype.checkVisibility ??= () => true;
    render(<Host rowActionsInline={1} />);
    const narrow = narrowTrigger('REC-0001');
    await user.click(narrow);
    await screen.findByRole('menu');
    setDisplayed(() => true);
    fire(narrow);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('returnFocusRef follows the visible form when the used control is hidden by then', async () => {
    const user = userEvent.setup();
    Element.prototype.checkVisibility ??= () => true;
    const remove = vi.fn<(ctx: ListReportRowActionContext) => void>();
    render(<Host rowActions={actionsFor({ remove })} rowActionsInline={1} />);
    await user.click(inlineButton('REC-0001'));
    const ref = remove.mock.calls[0]![0].returnFocusRef;
    expect(ref.current).toBe(inlineButton('REC-0001'));
    setDisplayed((el) => !el.closest('[data-rop-row-actions-form="wide"]'));
    expect(ref.current).toBe(narrowTrigger('REC-0001'));
  });

  it('the row deleted by its inline action: returnFocusRef is the table container', async () => {
    const user = userEvent.setup();
    let ctx: ListReportRowActionContext | undefined;
    function Deleting() {
      const [rows, setRows] = useStateRows();
      const table = useListReport<Row>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
      return (
        <ListReportTable
          table={table}
          aria-label="Records"
          rowActionsInline={1}
          rowActions={(row) => [
            {
              id: 'delete',
              label: 'Delete',
              icon: trash,
              onSelect: (c) => {
                ctx = c;
                setRows((current) => current.filter((r) => r.id !== row.id));
              },
            },
          ]}
        />
      );
    }
    render(<Deleting />);
    await user.click(inlineButton('REC-0002'));
    expect(screen.queryByRole('cell', { name: 'REC-0002' })).toBeNull();
    expect(ctx!.returnFocusRef.current).toBe(screen.getByRole('table').parentElement);
    // The focus, lost with the button, goes to the container.
    await waitFor(() => expect(screen.getByRole('table').parentElement).toHaveFocus());
  });
});

function useStateRows(): [Row[], Dispatch<SetStateAction<Row[]>>] {
  return useState<Row[]>(ROWS);
}

describe('ListReportTable rowActionsInline — SSR and floorplan', () => {
  it('renderToString renders both forms; hydration reports nothing', async () => {
    const html = renderToString(<Host rowActionsInline={1} />);
    expect(html).toContain('data-rop-row-actions-form="wide"');
    expect(html).toContain('data-rop-row-actions-form="narrow"');
    expect(html).toContain('aria-label="Delete REC-0001"');
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.appendChild(el);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(el, <Host rowActionsInline={1} />, { onRecoverableError: (e) => console.error(e) });
    });
    expect(error).not.toHaveBeenCalled();
    act(() => root!.unmount());
    el.remove();
  });

  it('ListReport passes rowActionsInline to its table', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    function Report() {
      const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id });
      return <ListReport title="Records" table={table} rowActions={actionsFor({ remove })} rowActionsInline={1} />;
    }
    render(<Report />);
    await user.click(inlineButton('REC-0001'));
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

// #775: `disabledReason` on a row action, through both surfaces of the same descriptor.
describe('ListReportTable rowActions - disabledReason', () => {
  const REASON = 'Locked records cannot be deleted';
  const withReason = (remove: Spy = () => {}): ListReportRowActions<Row> => (row) => [
    { id: 'duplicate', label: 'Duplicate', onSelect: () => {} },
    { id: 'delete', label: 'Delete', icon: trash, tone: 'danger', disabled: row.locked, disabledReason: row.locked ? REASON : undefined, onSelect: remove },
  ];

  afterEach(() => resetDesignWarnings());

  it('the same reason inline and in the menu: described, aria-disabled, never called; the menu item is reachable', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    render(<Host rowActions={withReason(remove)} rowActionsInline={1} />);
    const button = inlineButton('REC-0002');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleName('Delete REC-0002');
    expect(button).toHaveAccessibleDescription(REASON);
    await user.click(button);
    button.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(remove).not.toHaveBeenCalled();

    narrowTrigger('REC-0002').focus();
    await user.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Delete' });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveAccessibleDescription(REASON);
    expect(item).toHaveTextContent(REASON);
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    await user.keyboard('{ArrowDown}');
    expect(item).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(remove).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('the inline tooltip reads "<label>: <reason>" on keyboard focus; an enabled one still reads the label', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <Host rowActions={withReason()} rowActionsInline={1} />
      </TooltipProvider>,
    );
    // Reached with Tab (a keyboard focus), as a user would.
    const tabTo = async (target: HTMLElement) => {
      for (let i = 0; i < 40 && document.activeElement !== target; i += 1) await user.tab();
      expect(target).toHaveFocus();
    };
    await tabTo(inlineButton('REC-0001'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(/^Delete$/);
    await tabTo(inlineButton('REC-0002'));
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(`Delete: ${REASON}`));
    expect(inlineButton('REC-0002')).toHaveAccessibleDescription(REASON);
  });

  it('a label ending with an ellipsis: the hint drops it before the reason; name and description unchanged', async () => {
    const user = userEvent.setup();
    const actions: ListReportRowActions<Row> = () => [
      { id: 'delete', label: 'Delete…', icon: trash, disabledReason: REASON, onSelect: () => {} },
      { id: 'export', label: 'Export...', icon: pencil, disabledReason: REASON, onSelect: () => {} },
    ];
    render(<Host rowActions={actions} rowActionsInline={2} />);
    const tabTo = async (target: HTMLElement) => {
      for (let i = 0; i < 40 && document.activeElement !== target; i += 1) await user.tab();
      expect(target).toHaveFocus();
    };
    const remove = inlineButton('REC-0001', 'Delete…');
    await tabTo(remove);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(new RegExp(`^Delete: ${REASON}$`));
    expect(remove).toHaveAccessibleName('Delete… REC-0001');
    expect(remove).toHaveAccessibleDescription(REASON);
    const exportButton = inlineButton('REC-0001', 'Export...');
    await tabTo(exportButton);
    await waitFor(() => expect(screen.getByRole('tooltip')).toHaveTextContent(new RegExp(`^Export: ${REASON}$`)));
    expect(exportButton).toHaveAccessibleName('Export... REC-0001');
    expect(exportButton).toHaveAccessibleDescription(REASON);
  });

  it('a reason alone (no disabled) disables the action in both forms', async () => {
    const user = userEvent.setup();
    const remove = vi.fn();
    const actions: ListReportRowActions<Row> = () => [{ id: 'delete', label: 'Delete', icon: trash, disabledReason: REASON, onSelect: remove }];
    render(<Host rowActions={actions} rowActionsInline={1} />);
    await user.click(inlineButton('REC-0001'));
    await user.click(narrowTrigger('REC-0001'));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(remove).not.toHaveBeenCalled();
  });

  it('disabled with no reason: one design warning per action for the whole table (not per row nor per surface)', async () => {
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const rows = ROWS.map((r) => ({ ...r, locked: true }));
    render(<Host rows={rows} rowActions={actionsFor()} rowActionsInline={1} />);
    await user.click(narrowTrigger('REC-0002'));
    await screen.findByRole('menu');
    const warnings = warn.mock.calls.map((c) => String(c[0])).filter((t) => t.startsWith('[formrail] design: disabled-reason'));
    expect(warnings).toEqual([
      '[formrail] design: disabled-reason: rowActions: the action "Delete" (id "delete") is disabled with no disabledReason. ' +
        'Say why it is unavailable for the row (disabledReason), or leave it out of the row actions.',
    ]);
  });

  it('no leak of the prop in either form', async () => {
    const user = userEvent.setup();
    const { container } = render(<Host rowActions={withReason()} rowActionsInline={1} />);
    await user.click(narrowTrigger('REC-0002'));
    const menu = await screen.findByRole('menu');
    for (const root of [container, menu]) {
      const names = [root, ...root.querySelectorAll('*')].flatMap((n) => n.getAttributeNames().map((a) => a.toLowerCase()));
      expect(names).not.toContain('disabledreason');
    }
  });
});

describe('inline row actions: a disabledReason that counts as none', () => {
  it.each(NO_REASONS)('$name leaves the button available, and it works', async ({ value }) => {
    const onSelect = vi.fn();
    render(
      <Host rows={ROWS.slice(0, 1)} rowActionsInline={1} rowActions={() => [{ id: 'edit', label: 'Edit', icon: pencil, onSelect, disabledReason: value }]} />,
    );
    const button = inlineButton('REC-0001', 'Edit');
    expect(button).not.toHaveAttribute('aria-disabled');
    expect(button).not.toHaveAttribute('aria-describedby');
    await userEvent.click(button);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
