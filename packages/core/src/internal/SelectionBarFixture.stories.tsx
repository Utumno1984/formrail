// Internal fixture of the selection bar with client-side pagination and actions of the consumer, which no story of the
// List Report has together: 10,000 records in pages of 25, driven by `e2e/list-report-server.spec.ts`. No play function.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import type { ActionBarAction } from '../action-bar/ActionBar';
import { Button } from '../button/Button';
import { ListReport } from '../list-report/ListReport';
import { COLUMNS, PAGE } from '../list-report/ListReport.stories-data';
import { useListReport } from '../list-report/use-list-report';
import { makeRecords, type DemoRecord } from './demo-data';

const RECORDS = makeRecords(10_000);
/** How long a parent that stores the selection late takes. */
const SAVE_MS = 300;

interface FixtureArgs {
  /** The actions of the consumer: none, one or two buttons (`bulkActions`), or two as data (`bulkActionItems`). */
  actions: 'none' | 'one' | 'two' | 'items';
  /** `bounded`: the report fills the screen and its table scrolls. `flow`: as tall as its rows, five per page. */
  layout: 'bounded' | 'flow';
  /** The parent stores the selection at once or later. */
  store: 'now' | 'later';
  onAction: (id: string) => void;
}

function SelectionBarFixture({ actions, layout, store, onAction }: FixtureArgs) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const table = useListReport<DemoRecord>({
    rows: RECORDS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    locale: 'en-US',
    paginated: true,
    pageSize: layout === 'flow' ? 5 : 25,
    selectable: true,
    selectedIds: ids,
    onSelectedIdsChange: (next) => {
      if (store === 'later') setTimeout(() => setIds(next), SAVE_MS);
      else setIds(next);
    },
  });
  const items: ActionBarAction[] = ['Approve', 'Export'].map((label) => ({ id: label, label, onSelect: () => onAction(label) }));
  const buttons = items.slice(0, actions === 'one' ? 1 : 2).map(({ id, label }) => (
    <Button key={id} size="sm" variant="secondary" onClick={() => onAction(id)}>
      {label}
    </Button>
  ));
  return (
    <main style={layout === 'flow' ? { padding: 16, fontFamily: 'var(--font-rop-sans)' } : PAGE}>
      <ListReport
        title="Records"
        table={table}
        bulkActions={actions === 'one' || actions === 'two' ? () => buttons : undefined}
        bulkActionItems={actions === 'items' ? () => items : undefined}
      />
    </main>
  );
}

const meta = {
  title: 'Internal/SelectionBarFixture',
  component: SelectionBarFixture,
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    actions: { control: 'select', options: ['none', 'one', 'two', 'items'] },
    layout: { control: 'radio', options: ['bounded', 'flow'] },
    store: { control: 'radio', options: ['now', 'later'] },
  },
  args: { actions: 'two', layout: 'bounded', store: 'now', onAction: fn() },
} satisfies Meta<FixtureArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Paginated: Story = {};
