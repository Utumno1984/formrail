// Internal fixture for the List Report row actions whose machinery (menus, label tooltips, reason hints) mounts when a
// row is first used (#1112): five rows nobody has touched yet (no play function), driven by the random gesture sequences
// of `e2e/list-report-row-actions-random.spec.ts`.
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ListReportTable } from '../list-report/ListReportTable';
import type { ListReportColumn, ListReportRowAction } from '../list-report/types';
import { useListReport } from '../list-report/use-list-report';
import { TooltipProvider } from '../tooltip/Tooltip';
import { trashIcon } from './icons';

interface Order {
  id: string;
  code: string;
  customer: string;
}

const ORDERS: readonly Order[] = [
  { id: 'o1', code: 'ORD-101', customer: 'Harbourline Traders' },
  { id: 'o2', code: 'ORD-102', customer: 'Contoso Pharmaceuticals' },
  { id: 'o3', code: 'ORD-103', customer: 'Fabrikam Logistics' },
  { id: 'o4', code: 'ORD-104', customer: 'Bluewater Grocers' },
  { id: 'o5', code: 'ORD-105', customer: 'Tailspin Toys' },
];

const COLUMNS: ListReportColumn<Order>[] = [
  { id: 'code', header: 'Order', width: 120, accessor: (r) => r.code },
  { id: 'customer', header: 'Customer', accessor: (r) => r.customer },
];

const pencilIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M4 20h4L19 9l-4-4L4 16v4z" />
  </svg>
);

/** Wide: the inline form (its container above 40rem); narrow: the "…" alone. */
const WIDTH = { wide: 900, narrow: 480 } as const;
const PAGE: CSSProperties = { padding: 24, fontFamily: 'var(--font-rop-sans)', fontSize: 14 };

type Variant = 'a' | 'b';

interface FixtureWindow {
  __rowActionsFixture?: {
    /** Calls of each action, by `<row id>:<action id>`. */
    calls: Record<string, number>;
    setVariant: (variant: Variant) => void;
    setWide: (wide: boolean) => void;
    removeRow: (id: string) => void;
  };
}

/**
 * Five orders with two inline actions and one in the menu (`rowActionsInline={2}`), between two buttons.
 * - Variant `a`: "Edit" (inline), "Remove" (inline, danger; unavailable with a reason on ORD-103; removes its row),
 *   "Duplicate" (menu only).
 * - Variant `b` (a re-render with other and unavailable actions, same ids): "Rename" unavailable with a reason, "Remove"
 *   available on every row, "Duplicate" unavailable with a reason.
 * `window.__rowActionsFixture` counts the calls and drives the variant, the width and the removal of a row from outside.
 */
function RandomRowActions() {
  const [rows, setRows] = useState<readonly Order[]>(ORDERS);
  const [variant, setVariant] = useState<Variant>('a');
  const [wide, setWide] = useState(true);
  const table = useListReport<Order>({ rows, columns: COLUMNS, getRowId: (r) => r.id });

  useEffect(() => {
    const fixture: NonNullable<FixtureWindow['__rowActionsFixture']> = {
      calls: {},
      setVariant,
      setWide,
      removeRow: (id) => setRows((current) => current.filter((r) => r.id !== id)),
    };
    (window as FixtureWindow).__rowActionsFixture = fixture;
    return () => {
      delete (window as FixtureWindow).__rowActionsFixture;
    };
  }, []);

  const rowActions = useCallback(
    (row: Order): readonly ListReportRowAction[] => {
      const record = (action: string) => {
        const calls = (window as FixtureWindow).__rowActionsFixture?.calls;
        if (calls) calls[`${row.id}:${action}`] = (calls[`${row.id}:${action}`] ?? 0) + 1;
      };
      const remove: ListReportRowAction = {
        id: 'remove',
        label: 'Remove',
        icon: trashIcon,
        tone: 'danger',
        disabledReason: variant === 'a' && row.id === 'o3' ? 'Shipped orders stay in the list' : undefined,
        onSelect: () => {
          record('remove');
          setRows((current) => current.filter((r) => r.id !== row.id));
        },
      };
      return variant === 'a'
        ? [
            { id: 'edit', label: 'Edit', icon: pencilIcon, onSelect: () => record('edit') },
            remove,
            { id: 'duplicate', label: 'Duplicate', onSelect: () => record('duplicate') },
          ]
        : [
            { id: 'edit', label: 'Rename', icon: pencilIcon, disabledReason: 'Locked for review', onSelect: () => record('edit') },
            remove,
            { id: 'duplicate', label: 'Duplicate', disabledReason: 'The daily quota is reached', onSelect: () => record('duplicate') },
          ];
    },
    [variant],
  );

  return (
    <TooltipProvider delayDuration={100}>
      <main style={PAGE}>
        <button type="button">Start</button>
        <div data-testid="box" style={{ width: wide ? WIDTH.wide : WIDTH.narrow, marginBlock: 24 }}>
          <ListReportTable table={table} aria-label="Orders" rowActions={rowActions} rowActionsInline={2} />
        </div>
        <button type="button">End</button>
      </main>
    </TooltipProvider>
  );
}

const meta: Meta = {
  title: 'Internal/RowActionsGestureFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
};

export default meta;
type Story = StoryObj;

export const Random: Story = { render: () => <RandomRowActions /> };
