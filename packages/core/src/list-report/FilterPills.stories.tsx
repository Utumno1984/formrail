import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { RECORD_STATUS_LABEL, makeRecords, type DemoRecord, type DemoRecordStatus } from '../internal/demo-data';
import { exampleStory } from '../internal/example-story';
import { storyControl, withoutControls } from '../internal/story-docs';
import { FilterPills } from './FilterPills';
import { ListReportTable } from './ListReportTable';
import type { ListReportColumn, ListReportFilter } from './types';
import { useListReport } from './use-list-report';

const RECORDS: DemoRecord[] = [...makeRecords(12)];

const COLUMNS: ListReportColumn<DemoRecord>[] = [
  { id: 'code', header: 'Code', accessor: (r) => r.code, width: 110 },
  { id: 'name', header: 'Name', accessor: (r) => r.name, minWidth: 120 },
  { id: 'status', header: 'Status', accessor: (r) => RECORD_STATUS_LABEL[r.status], width: 100 },
];

const status = (id: DemoRecordStatus): ListReportFilter<DemoRecord> => ({
  id,
  label: RECORD_STATUS_LABEL[id],
  predicate: (r) => r.status === id,
});

const FILTERS: ListReportFilter<DemoRecord>[] = [{ id: 'all', label: 'All' }, status('pending'), status('active'), status('on-hold'), status('archived')];

const PAGE: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, padding: 16, fontFamily: 'var(--font-rop-sans)' };

interface DemoProps {
  filterCount?: number;
  label?: string;
  dir?: 'ltr' | 'rtl';
  onFilterChange?: (filter: string) => void;
}

/** The pills driving a `ListReportTable` through the same `table`. */
function Demo({ filterCount = 4, label = 'Status', dir, onFilterChange }: DemoProps) {
  const table = useListReport<DemoRecord>({
    rows: RECORDS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: FILTERS.slice(0, filterCount),
    onFilterChange,
  });
  return (
    <div dir={dir} style={PAGE}>
      <FilterPills table={table} label={label} />
      <ListReportTable table={table} aria-label="Records" />
    </div>
  );
}

interface PlaygroundArgs {
  label: string;
  filterCount: number;
  dir: 'ltr' | 'rtl';
  onFilterChange: (filter: string) => void;
}

const meta: Meta<PlaygroundArgs> = {
  title: 'Data/FilterPills',
  component: FilterPills as never,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    label: { control: 'text' },
    ...withoutControls('table', 'className', 'style'),
    filterCount: storyControl({ control: { type: 'range', min: 0, max: 5, step: 1 }, description: 'How many filters the hook gets; with none, nothing is rendered.' }),
    dir: storyControl({ control: 'radio', options: ['ltr', 'rtl'], description: '`dir` of the demo wrapper (RTL layout).' }),
    onFilterChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onFilterChange })`.' }),
  },
  args: { label: 'Status', filterCount: 4, dir: 'ltr', onFilterChange: fn() },
};

export default meta;
type Story = StoryObj<PlaygroundArgs>;

const dataRows = (canvas: ReturnType<typeof within>): HTMLElement[] =>
  within(canvas.getByRole('table', { name: 'Records' })).getAllByRole('row').slice(1);

/**
 * Copy-paste example: one `table` from `useListReport({ filters })` drives the pills and the `ListReportTable` that shows the result.
 */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('FilterPills.example.tsx'),
};

/**
 * Demo code: "Show code" prints this story's demo wrapper with the live Controls, not code to paste (see
 * the example at the top of the page).
 *
 * The play function moves from "All" to the next pill with the arrow key: the pill is checked, one
 * `onFilterChange`, the table shows the pending records.
 */
export const Playground: Story = {
  tags: ['playground'],
  render: (args) => <Demo {...args} />,
  play: async ({ args, canvasElement }) => {
    // Written for at least two filters, left to right (Controls).
    if (args.filterCount < 2 || args.dir !== 'ltr') return;
    const canvas = within(canvasElement);
    canvas.getByRole('radio', { name: 'All' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('radio', { name: 'Pending' })).toHaveAttribute('aria-checked', 'true');
    await expect(args.onFilterChange).toHaveBeenCalledTimes(1);
    await expect(args.onFilterChange).toHaveBeenCalledWith('pending');
    await expect(dataRows(canvas)).toHaveLength(RECORDS.filter((r) => r.status === 'pending').length);
  },
};

/** The pills on their own, above the table they filter. */
export const Default: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => <Demo />,
};

const LONG_FILTER: ListReportFilter<DemoRecord>[] = [
  { id: 'long', label: 'Records waiting for the second approval of the regional purchasing office before the end of the month' },
];

function LongLabelDemo() {
  const table = useListReport<DemoRecord>({ rows: RECORDS, columns: COLUMNS, getRowId: (r) => r.id, filters: LONG_FILTER });
  return (
    <div style={PAGE}>
      <FilterPills table={table} label="Status" />
    </div>
  );
}

/** Fixture of the e2e suite: one pill whose label is longer than a phone is wide. */
export const LongLabel: Story = {
  parameters: { controls: { disable: true } },
  render: () => <LongLabelDemo />,
};
