import { useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import { DatePicker } from '../date-picker/DatePicker';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Field } from '../field/Field';
import { RECORD_STATUS_LABEL, makeRecords, type DemoRecord } from '../internal/demo-data';
import { exampleStory } from '../internal/example-story';
import { storyControl, withoutControls } from '../internal/story-docs';
import { Switch } from '../switch/Switch';
import type { IsoDate } from '../calendar/date-math';
import { ListReportTable } from './ListReportTable';
import { SearchField } from './SearchField';
import { ListReport } from './ListReport';
import type { ListReportColumn } from './types';
import { useListReport } from './use-list-report';
import { useListReportUrlState } from './use-list-report-url-state';

const RECORDS: DemoRecord[] = [...makeRecords(12)];

const COLUMNS: ListReportColumn<DemoRecord>[] = [
  { id: 'code', header: 'Code', accessor: (r) => r.code, width: 110 },
  { id: 'name', header: 'Name', accessor: (r) => r.name, minWidth: 120 },
  { id: 'status', header: 'Status', accessor: (r) => RECORD_STATUS_LABEL[r.status], width: 100 },
];

const PAGE: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, padding: 16, fontFamily: 'var(--font-rop-sans)' };
const NO_CONTROLS = { controls: { disable: true } };

interface DemoProps {
  label?: string;
  placeholder?: string;
  clearLabel?: string;
  searchCommitDelay?: number | null;
  defaultSearchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
}

/** The field driving a `ListReportTable` through the same `table`. */
function Demo({ label, placeholder = 'Search records', clearLabel, ...options }: DemoProps) {
  const table = useListReport<DemoRecord>({ rows: RECORDS, columns: COLUMNS, getRowId: (r) => r.id, ...options });
  return (
    <>
      <SearchField table={table} label={label} placeholder={placeholder} clearLabel={clearLabel} />
      <ListReportTable table={table} aria-label="Records" />
    </>
  );
}

type DelayChoice = 0 | 300 | 'Enter only';

interface PlaygroundArgs {
  label: string;
  placeholder: string;
  clearLabel: string;
  searchCommitDelay: DelayChoice;
  onSearchQueryChange: (query: string) => void;
}

const meta: Meta<PlaygroundArgs> = {
  title: 'Data/SearchField',
  component: SearchField as never,
  parameters: { layout: 'fullscreen' },
  argTypes: {
    label: { control: 'text' },
    placeholder: { control: 'text' },
    clearLabel: { control: 'text' },
    ...withoutControls('table', 'className', 'style'),
    searchCommitDelay: storyControl({
      control: 'select',
      options: [0, 300, 'Enter only'],
      mapping: { 0: 0, 300: 300, 'Enter only': null },
      description: 'An option of the hook, not a prop of the field: `useListReport({ searchCommitDelay })` (ms); "Enter only" = `null`.',
    }),
    onSearchQueryChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onSearchQueryChange })`.' }),
  },
  args: {
    label: 'Search',
    placeholder: 'Search records',
    clearLabel: 'Clear search',
    searchCommitDelay: 300,
    onSearchQueryChange: fn(),
  },
};

export default meta;
type Story = StoryObj<PlaygroundArgs>;

const dataRows = (canvas: ReturnType<typeof within>): HTMLElement[] =>
  within(canvas.getByRole('table', { name: 'Records' })).getAllByRole('row').slice(1);

const matching = (query: string): DemoRecord[] =>
  RECORDS.filter((r) => `${r.code} ${r.name} ${RECORD_STATUS_LABEL[r.status]}`.toLowerCase().includes(query.toLowerCase()));

/**
 * Copy-paste example: one `table` from `useListReport` drives the search field and the `ListReportTable` that shows the result.
 */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('SearchField.example.tsx'),
};

/**
 * Demo code: "Show code" prints this story's demo wrapper with the live Controls, not code to paste (see
 * the example at the top of the page).
 *
 * The play function types "indigo", waits for the commit (one `onSearchQueryChange('indigo')`), then
 * presses Escape: the rows come back and the focus stays in the box.
 */
export const Playground: Story = {
  tags: ['playground'],
  render: ({ searchCommitDelay, ...rest }) => (
    <div style={PAGE}>
      <Demo searchCommitDelay={searchCommitDelay as number | null} {...rest} />
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    // Written for the default name: with another one (Controls) there is nothing to look for.
    if (args.label !== 'Search') return;
    const canvas = within(canvasElement);
    const search = canvas.getByRole('searchbox', { name: 'Search' });
    await userEvent.type(search, 'indigo');
    // "Enter only" commits nothing by itself.
    if (args.searchCommitDelay === null || (args.searchCommitDelay as DelayChoice) === 'Enter only') await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(dataRows(canvas)).toHaveLength(matching('indigo').length));
    // With a delay of 0 each keystroke is committed.
    if ((args.searchCommitDelay as unknown) !== 0) await expect(args.onSearchQueryChange).toHaveBeenCalledTimes(1);
    await expect(args.onSearchQueryChange).toHaveBeenCalledWith('indigo');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(dataRows(canvas)).toHaveLength(RECORDS.length));
    await expect(search).toHaveValue('');
    await expect(search).toHaveFocus();
    await expect(args.onSearchQueryChange).toHaveBeenLastCalledWith('');
  },
};

/** A search with text: the clear button is there. */
export const SearchWithText: Story = {
  tags: ['visual'],
  parameters: NO_CONTROLS,
  render: () => (
    <div style={PAGE}>
      <Demo defaultSearchQuery="indigo" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Clear search' })).toBeVisible();
    await expect(dataRows(canvas)).toHaveLength(matching('indigo').length);
  },
};

const ACTIVE = (r: DemoRecord) => r.status === 'active';

function CustomControlDemo() {
  const [from, setFrom] = useState<IsoDate | null>(null);
  const [to, setTo] = useState<IsoDate | null>(null);
  const [activeOnly, setActiveOnly] = useState(false);
  const rows = RECORDS.filter(
    (r) => (from === null || r.createdOn >= from) && (to === null || r.createdOn <= to) && (!activeOnly || ACTIVE(r)),
  );
  const table = useListReport<DemoRecord>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
  const cell = (basis: string, children: ReactNode) => <div style={{ flex: `1 1 ${basis}`, minWidth: 0 }}>{children}</div>;
  return (
    <div style={PAGE}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
        {cell('14rem', <SearchField table={table} placeholder="Search records" />)}
        {/* The two dates wrap as a pair, so that on a phone they are equally wide. */}
        {/* The basis holds the two 11rem dates and the gap between them: with less they would stack mid-row. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', flex: '1 1 calc(22rem + 12px)', minWidth: 0, gap: 12 }}>
          {cell(
            '11rem',
            <Field label="Created from" reserveMessageSpace={false}>
              <DatePicker value={from} onValueChange={setFrom} locale="en-US" />
            </Field>,
          )}
          {cell(
            '11rem',
            <Field label="Created to" reserveMessageSpace={false}>
              <DatePicker value={to} onValueChange={setTo} locale="en-US" />
            </Field>,
          )}
        </div>
        {/* As tall as an input, so that its middle is on the line of the others. */}
        <div style={{ display: 'flex', alignItems: 'center', minHeight: 36 }}>
          <Switch checked={activeOnly} onCheckedChange={setActiveOnly}>
            Active only
          </Switch>
        </div>
      </div>
      <ListReportTable table={table} aria-label="Records" />
    </div>
  );
}

/** The search next to controls of the page's own (a date range and a switch), which filter the rows they pass to the hook. */
export const NextToCustomControl: Story = {
  name: 'Search next to a custom control',
  parameters: NO_CONTROLS,
  render: () => <CustomControlDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('switch', { name: 'Active only' }));
    await expect(dataRows(canvas)).toHaveLength(RECORDS.filter(ACTIVE).length);
    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search' }), 'indigo{Enter}');
    const left = matching('indigo').filter(ACTIVE).length;
    // No match leaves one row: the message of the empty table.
    await waitFor(() => expect(dataRows(canvas)).toHaveLength(Math.max(left, 1)));
  },
};

/**
 * A search source of your own instead of `useListReport`: `commitSearch` reads the text from a ref, so that the
 * clear button and Escape, which set and commit in one gesture, apply the empty text.
 */
export const OwnSource: Story = {
  name: 'Your own search source',
  tags: ['!visual'],
  ...exampleStory('SearchFieldOwnSource.example.tsx'),
};

function ToolbarDemo() {
  const table = useListReport<DemoRecord>({ rows: RECORDS, columns: COLUMNS, getRowId: (r) => r.id });
  return (
    <div style={PAGE}>
      <ListReport title="Records" table={table} toolbarStart={<SearchField table={table} className="demo-toolbar-search" style={{ width: 480 }} placeholder="Search records" />} />
    </div>
  );
}

/** Fixture of the e2e suite: the field, 480px wide, in the place of the bar of a `ListReport` (`toolbarStart`). */
export const InToolbarStart: Story = {
  parameters: NO_CONTROLS,
  render: () => <ToolbarDemo />,
};

function NarrowRowDemo() {
  const table = useListReport<DemoRecord>({ rows: RECORDS, columns: COLUMNS, getRowId: (r) => r.id });
  return (
    <div style={PAGE}>
      <div data-testid="narrow-row" style={{ display: 'flex', width: 120 }}>
        <SearchField table={table} />
      </div>
    </div>
  );
}

/** Fixture of the e2e suite: a flex row narrower than the input's own width. */
export const InNarrowRow: Story = {
  parameters: NO_CONTROLS,
  render: () => <NarrowRowDemo />,
};

/** Fixture of the e2e suite: the search box inside a form that Enter must not submit. */
export const InsideForm: Story = {
  parameters: NO_CONTROLS,
  render: () => {
    function FormDemo() {
      const [submits, setSubmits] = useState(0);
      return (
        <form
          style={PAGE}
          onSubmit={(event) => {
            event.preventDefault();
            setSubmits((n) => n + 1);
          }}
        >
          <Demo searchCommitDelay={null} />
          <output data-testid="submits">{submits}</output>
        </form>
      );
    }
    return <FormDemo />;
  },
};

/** Fixture of the e2e suite: the field in a Dialog; Escape on a non-empty search must not close it. */
export const InsideDialog: Story = {
  parameters: NO_CONTROLS,
  render: () => (
    <div style={PAGE}>
      <Dialog>
        <DialogTrigger asChild>
          <Button>Open search</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Find a record</DialogTitle>
            <DialogDescription>Search among the records.</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <Demo />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  ),
};

/** Fixture of the e2e suite: the search box at the bottom of a long page, to be covered by the keyboard. */
export const KeyboardSafe: Story = {
  parameters: NO_CONTROLS,
  render: () => (
    <div style={{ ...PAGE, paddingBottom: 'var(--rop-keyboard-inset, 0px)' }}>
      <div style={{ height: '120dvh' }}>Long content before the field.</div>
      <Demo />
      <div style={{ height: '100dvh' }} />
    </div>
  ),
};

const NO_FILTERS: { id: string }[] = [];

function UrlDemo() {
  const url = useListReportUrlState({ filters: NO_FILTERS, history: 'push' });
  const table = useListReport<DemoRecord>({ rows: RECORDS, columns: COLUMNS, getRowId: (r) => r.id, ...url });
  return (
    <div style={PAGE}>
      <SearchField table={table} placeholder="Search records" />
      <output data-testid="url-search">{typeof window === 'undefined' ? '' : window.location.search}</output>
      <ListReportTable table={table} aria-label="Records" />
    </div>
  );
}

/** Fixture of the e2e suite: the committed search lives in the URL (`useListReportUrlState`), Back restores it. */
export const UrlState: Story = {
  parameters: NO_CONTROLS,
  render: () => <UrlDemo />,
};

const PAGE_SIZE = 5;

function ServerDemo({ onSearchQueryChange }: { onSearchQueryChange: (query: string) => void }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [calls, setCalls] = useState<string[]>([]);
  // The "server": it alone decides which rows answer the query.
  const found = matching(query);
  const table = useListReport<DemoRecord>({
    rows: found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    columns: COLUMNS,
    getRowId: (r) => r.id,
    manualSearch: true,
    manualPagination: true,
    rowCount: found.length,
    pageSize: PAGE_SIZE,
    page,
    onPageChange: setPage,
    searchQuery: query,
    onSearchQueryChange: (next) => {
      setQuery(next);
      setCalls((all) => [...all, next]);
      onSearchQueryChange(next);
    },
  });
  return (
    <div style={PAGE}>
      <SearchField table={table} placeholder="Search records" />
      <ListReportTable table={table} aria-label="Records" />
      <div role="group" aria-label="Demo" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
        <span>Demo</span>
        <Button variant="secondary" onClick={() => setQuery('indigo')}>
          Set the query from outside
        </Button>
        <span>
          Calls: <output data-testid="calls">{calls.join(', ')}</output>
        </span>
      </div>
    </div>
  );
}

/** Server-side search and paging (`manualSearch`, `manualPagination`): the field reports the query, the caller picks the rows. */
export const ServerSearch: Story = {
  parameters: NO_CONTROLS,
  render: (args) => <ServerDemo onSearchQueryChange={args.onSearchQueryChange} />,
};
