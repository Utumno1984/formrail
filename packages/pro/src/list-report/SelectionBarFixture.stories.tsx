// Internal fixture of the selection bar of the VirtualListReport with seven actions of the consumer, with and without
// pagination: driven by `e2e/list-report-selection-bar.spec.ts`. No play function.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { fn } from 'storybook/test';
import { Button, useListReport, type ListReportColumn } from '@formrail/core';
import { makeRecords, type DemoRecord } from '../../../core/src/internal/demo-data';
import { VirtualListReport } from './VirtualListReport';

const ROWS = makeRecords(200);
const COLUMNS: ListReportColumn<DemoRecord>[] = [
  { id: 'code', header: 'Code', accessor: (r) => r.code, width: 150 },
  { id: 'name', header: 'Name', accessor: (r) => r.name, minWidth: 200 },
];

interface FixtureArgs {
  /** How many buttons the consumer passes (`bulkActions`). */
  actions: number;
  paginated: boolean;
  onAction: (n: number) => void;
}

function SelectionBarFixture({ actions, paginated, onAction }: FixtureArgs) {
  const table = useListReport<DemoRecord>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true, paginated });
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
      />
    </main>
  );
}

const meta = {
  title: 'Internal/VirtualSelectionBarFixture',
  component: SelectionBarFixture,
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen' },
  argTypes: { actions: { control: { type: 'number', min: 0, max: 10 } }, paginated: { control: 'boolean' } },
  args: { actions: 7, paginated: false, onAction: fn() },
} satisfies Meta<FixtureArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NotPaginated: Story = {};
