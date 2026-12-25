// Internal fixture of the selection bar of the VirtualListReport with actions of the consumer, with and without
// pagination: driven by `e2e/list-report-selection-bar.spec.ts`. No play function. In this folder because it is left out
// of the public Pro demo (`PRO_DEMO_NOT_PUBLIC`).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Button, useListReport, type ActionBarAction, type ListReportColumn } from '@formrail/core';
import { makeRecords, type DemoRecord } from '../../../core/src/internal/demo-data';
import { VirtualListReport } from '../list-report/VirtualListReport';

const ROWS = makeRecords(200);
const COLUMNS: ListReportColumn<DemoRecord>[] = [
  { id: 'code', header: 'Code', accessor: (r) => r.code, width: 150 },
  { id: 'name', header: 'Name', accessor: (r) => r.name, minWidth: 200 },
];
const ITEMS = ['Item one', 'Item two', 'Item three'];
const FIXED = ['Print', 'Share', 'Archive'];
const LONG_ITEM = 'Request more information';
const LONG_COUNT = { selectionCount: () => '10,000 selected (9,975 on other pages)' };
const LONG_MORE = { more: 'Additional actions' };

interface FixtureArgs {
  /** How many buttons the consumer passes (`bulkActions`). */
  actions: number;
  /** How many it passes as data (`bulkActionItems`), next to them. */
  items: number;
  /** How many that never go into the menu (`overflow: 'never'`), before them. */
  never: number;
  /** One more that is in the menu at every width (`tone: 'danger'`). */
  danger: boolean;
  /** One more that may go into the menu, with a long label: on its own there is no menu to go into. */
  longItem: boolean;
  /** A long text for the button of the menu (`labels.more`). */
  longMore: boolean;
  /** A text of the count wider than a phone leaves it, whatever is selected. */
  longCount: boolean;
  paginated: boolean;
  onAction: (n: number) => void;
}

function SelectionBarFixture({ actions, items, never, danger, longItem, longMore, longCount, paginated, onAction }: FixtureArgs) {
  const table = useListReport<DemoRecord>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true, paginated });
  const data = [...FIXED.slice(0, never), ...ITEMS.slice(0, items)].map(
    (label, n): ActionBarAction => ({ id: label, label, overflow: n < never ? 'never' : undefined, onSelect: () => onAction(actions + n) }),
  );
  if (longItem) data.push({ id: 'long', label: LONG_ITEM, onSelect: () => onAction(actions + data.length) });
  if (danger) data.push({ id: 'delete', label: 'Delete', tone: 'danger', onSelect: () => onAction(actions + data.length) });
  return (
    <main style={{ height: '100dvh', display: 'flex', flexDirection: 'column', fontFamily: 'var(--font-rop-sans)' }}>
      <VirtualListReport
        title="Records"
        table={table}
        bulkActions={() =>
          Array.from({ length: actions }, (_, n) => (
            <Button key={n} size="sm" variant="secondary" onClick={() => onAction(n)}>
              Action {n}
            </Button>
          ))
        }
        bulkActionItems={data.length > 0 ? () => data : undefined}
        labels={longCount || longMore ? { ...(longCount ? LONG_COUNT : {}), ...(longMore ? LONG_MORE : {}) } : undefined}
      />
    </main>
  );
}

const meta = {
  title: 'Internal/VirtualSelectionBarFixture',
  component: SelectionBarFixture,
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen' },
  argTypes: { actions: { control: { type: 'number', min: 0, max: 10 } }, items: { control: { type: 'number', min: 0, max: 3 } }, never: { control: { type: 'number', min: 0, max: 3 } }, danger: { control: 'boolean' }, longItem: { control: 'boolean' }, longMore: { control: 'boolean' }, longCount: { control: 'boolean' }, paginated: { control: 'boolean' } },
  args: { actions: 7, items: 0, never: 0, danger: false, longItem: false, longMore: false, longCount: false, paginated: false, onAction: fn() },
} satisfies Meta<FixtureArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NotPaginated: Story = {};
