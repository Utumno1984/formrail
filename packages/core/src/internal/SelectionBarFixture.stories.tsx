// Internal fixture of the selection bar with actions of the consumer, with client-side pagination (which no story of the
// List Report has together) or without: 10,000 records in pages of 25, driven by `e2e/list-report-server.spec.ts` and
// `e2e/list-report-selection-bar.spec.ts`. No play function.
import { StrictMode, useState } from 'react';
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
const ITEMS = ['Item one', 'Item two', 'Item three'];
const FIXED = ['Print', 'Share', 'Archive'];
const LONG_ITEM = 'Request more information';
const LONG_COUNT = { selectionCount: () => '10,000 selected (9,975 on other pages)' };
const LONG_MORE = { more: 'Additional actions' };

interface FixtureArgs {
  /** The actions of the consumer: none, one, two, three or seven buttons (`bulkActions`), or two as data (`bulkActionItems`). */
  actions: 'none' | 'one' | 'two' | 'three' | 'seven' | 'items';
  /** How many more actions as data (`bulkActionItems`), next to the buttons. */
  items: number;
  /** How many more that never go into the menu (`overflow: 'never'`), before them. */
  never: number;
  /** One more action as data that is in the menu at every width (`tone: 'danger'`). */
  danger: boolean;
  /** One more that may go into the menu, with a long label: on its own there is no menu to go into. */
  longItem: boolean;
  /** Three more, two of them primary with the same priority. */
  twoPrimaries: boolean;
  /** A long text for the button of the menu (`labels.more`). */
  longMore: boolean;
  /** A text of the count wider than a phone leaves it, whatever is selected. */
  longCount: boolean;
  /** Client-side pagination; without it, the first 100 records. */
  paginated: boolean;
  /** The buttons that change the selection or the rows from outside the report, and a field, above it (in Strict Mode). */
  outside: boolean;
  /** `bounded`: the report fills the screen and its table scrolls. `flow`: as tall as its rows, five per page. */
  layout: 'bounded' | 'flow';
  /** The parent stores the selection at once or later. */
  store: 'now' | 'later';
  onAction: (id: string) => void;
}

function SelectionBarFixture({ actions, items: itemCount, never, danger, longItem, twoPrimaries, longMore, longCount, paginated, outside, layout, store, onAction }: FixtureArgs) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  /** Only the first action as data is left. */
  const [fewer, setFewer] = useState(false);
  const [rows, setRows] = useState(paginated ? RECORDS : RECORDS.slice(0, 100));
  const table = useListReport<DemoRecord>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    locale: 'en-US',
    paginated,
    pageSize: layout === 'flow' ? 5 : 25,
    selectable: true,
    selectedIds: ids,
    onSelectedIdsChange: (next) => {
      if (store === 'later') setTimeout(() => setIds(next), SAVE_MS);
      else setIds(next);
    },
  });
  const labels = actions === 'seven' ? ['Action 0', 'Action 1', 'Action 2', 'Action 3', 'Action 4', 'Action 5', 'Action 6'] : ['Approve', 'Export'];
  if (actions === 'three') labels.push('Assign');
  const action = (label: string): ActionBarAction => ({ id: label, label, onSelect: () => onAction(label) });
  const buttons = labels.map(action).slice(0, actions === 'one' ? 1 : undefined).map(({ id, label }) => (
    <Button key={id} size="sm" variant="secondary" onClick={() => onAction(id)}>
      {label}
    </Button>
  ));
  const fixed = FIXED.slice(0, never).map((label): ActionBarAction => ({ ...action(label), overflow: 'never' }));
  const items = [...fixed, ...[...(actions === 'items' ? labels : []), ...ITEMS.slice(0, itemCount)].map(action)];
  if (longItem) items.push(action(LONG_ITEM));
  if (twoPrimaries) items.push({ ...action('Item one'), emphasis: 'primary' }, action('Archive'), { ...action(LONG_ITEM), emphasis: 'primary' });
  if (danger) items.push({ ...action('Delete'), tone: 'danger' });
  if (fewer) items.splice(1);
  const report = (
    <main style={layout === 'flow' ? { padding: 16, fontFamily: 'var(--font-rop-sans)' } : PAGE}>
      <ListReport
        title="Records"
        table={table}
        bulkActions={actions === 'none' || actions === 'items' ? undefined : () => buttons}
        bulkActionItems={items.length > 0 ? () => items : undefined}
        labels={longCount || longMore ? { ...(longCount ? LONG_COUNT : {}), ...(longMore ? LONG_MORE : {}) } : undefined}
      />
    </main>
  );
  if (!outside) return report;
  return (
    <StrictMode>
      <div role="group" aria-label="Demo">
        <button type="button" onClick={() => setIds(new Set(RECORDS.map((r) => r.id)))}>
          Demo: select everything
        </button>
        <button type="button" onClick={() => setIds((current) => new Set([...current].slice(1)))}>
          Demo: deselect a row
        </button>
        <button type="button" onClick={() => setRows((current) => [...current.slice(5_000), ...current.slice(0, 5_000)])}>
          Demo: replace the rows
        </button>
        <button type="button" onClick={() => setIds(new Set())}>
          Demo: clear
        </button>
        <button type="button" onClick={() => setFewer(true)}>
          Demo: one action
        </button>
        <input aria-label="Demo field" />
      </div>
      {report}
    </StrictMode>
  );
}

const meta = {
  title: 'Internal/SelectionBarFixture',
  component: SelectionBarFixture,
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    actions: { control: 'select', options: ['none', 'one', 'two', 'three', 'seven', 'items'] },
    items: { control: { type: 'number', min: 0, max: 3 } },
    never: { control: { type: 'number', min: 0, max: 3 } },
    danger: { control: 'boolean' },
    longItem: { control: 'boolean' },
    twoPrimaries: { control: 'boolean' },
    longMore: { control: 'boolean' },
    longCount: { control: 'boolean' },
    paginated: { control: 'boolean' },
    outside: { control: 'boolean' },
    layout: { control: 'radio', options: ['bounded', 'flow'] },
    store: { control: 'radio', options: ['now', 'later'] },
  },
  args: { actions: 'two', items: 0, never: 0, danger: false, longItem: false, twoPrimaries: false, longMore: false, longCount: false, paginated: true, outside: false, layout: 'bounded', store: 'now', onAction: fn() },
} satisfies Meta<FixtureArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Paginated: Story = {};

export const NotPaginated: Story = { args: { paginated: false } };

/** With the buttons that change the selection and the rows from outside. */
export const ChangedFromOutside: Story = { args: { outside: true } };
