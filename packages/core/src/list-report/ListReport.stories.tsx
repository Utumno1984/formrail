import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { filterPill, pickFilter } from '../internal/story-filter';
import type { ActionBarAction } from '../action-bar/ActionBar';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage } from '../breadcrumb/Breadcrumb';
import { Button } from '../button/Button';
import { useConfirmDialog } from '../confirm-dialog/use-confirm-dialog';
import { formatMoney, makeRecords, type DemoRecord } from '../internal/demo-data';
import { ListReport } from './ListReport';
import { FILTERS, PLAIN_TABLE_ROW_LIMIT, SEARCH_WORD, recordColumns } from './ListReport.stories-data';
import { LargeDatasetDemoBar, describeWithLargeDatasets } from './ListReport.large-datasets';
import type {
  ListReportColumn,
  ListReportFilter,
  ListReportQuery,
  ListReportRowAction,
  ListReportSort,
  ListReportSortDirection,
} from './types';
import { useListReport } from './use-list-report';
import { createMemoryUrlAdapter } from '../internal/memory-url-adapter';
import { storyControl, withoutControls } from '../internal/story-docs';
import { useListReportScrollRestoration } from './use-list-report-scroll-restoration';
import { useListReportUrlState } from './use-list-report-url-state';

/** How long "Simulate loading" keeps the report in `loading`. */
const LOADING_MS = 800;

const URL_FILTERS = FILTERS;

type DelayChoice = 0 | 300 | 800 | 'Enter only';
type Dataset = 0 | 3 | 200 | 1200 | 5000 | 10000;
type LocaleChoice = 'en-US' | 'de-DE' | 'fr-FR';

interface ShowcaseArgs {
  status: 'ready' | 'loading' | 'error';
  dataset: Dataset;
  locale: LocaleChoice;
  searchCommitDelay: DelayChoice;
  firstSortDirection: ListReportSortDirection;
  containerWidth: number;
  onSortChange: (sort: ListReportSort) => void;
  onFilterChange: (filter: string) => void;
  onSearchQueryChange: (query: string) => void;
  onRetry: () => void;
  /** Fixtures: not in Controls. */
  defaultFilter?: string;
  defaultSearchQuery?: string;
  selectable?: boolean;
  /** Fixture: a long custom `labels.count` (it must wrap, not overflow the page at 320px). */
  longCountLabel?: boolean;
  /** No parent height: the report lives in the normal flow of the page. */
  flow?: boolean;
  /** Props of `ListReport` that reach `ListReportFilterBar` (undefined = the component's default). */
  searchLabel?: string;
  clearSearchLabel?: string;
  searchPlaceholder?: string;
  filterBarLabel?: string;
  filterBarLabelledBy?: string;
  showCount?: boolean;
  scrollbarGutter?: 'auto' | 'stable';
  /** Fixture: the name of the tone of the error strip (`labels.errorTone`). */
  errorTone?: string;
  /** Fixture: a visible heading beside the button, for `filterBarLabelledBy` to name (id `localized-bar-name`). */
  barHeading?: boolean;
  /** Playground: the demo controls in a bar labelled "Demo", with the large-dataset advice (never in a baseline). */
  demoBar?: boolean;
}

const PAGE: CSSProperties = {
  boxSizing: 'border-box',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  fontFamily: 'var(--font-rop-sans)',
};

function Showcase({
  status,
  dataset,
  locale,
  selectable,
  searchCommitDelay,
  firstSortDirection,
  containerWidth,
  onSortChange,
  onFilterChange,
  onSearchQueryChange,
  onRetry,
  defaultFilter,
  defaultSearchQuery,
  longCountLabel,
  flow,
  searchLabel,
  clearSearchLabel,
  searchPlaceholder,
  filterBarLabel,
  filterBarLabelledBy,
  demoBar,
  showCount,
  scrollbarGutter,
  errorTone,
  barHeading,
}: ShowcaseArgs) {
  const all = useMemo(() => makeRecords(dataset), [dataset]);
  const [simulating, setSimulating] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const cols = useMemo(() => recordColumns({ dueFirstDirection: firstSortDirection, amountFirstDirection: 'desc' }), [firstSortDirection]);

  const table = useListReport<DemoRecord>({
    // While "loading" there are no rows yet: the skeleton shows, and filter and search survive.
    rows: simulating ? [] : all,
    columns: cols,
    getRowId: (r) => r.id,
    filters: FILTERS,
    defaultFilter,
    defaultSearchQuery,
    locale,
    selectable,
    searchCommitDelay: searchCommitDelay === 'Enter only' ? null : searchCommitDelay,
    onSortChange,
    onFilterChange,
    onSearchQueryChange,
  });

  const simulate = () => {
    clearTimeout(timer.current);
    setSimulating(true);
    timer.current = setTimeout(() => setSimulating(false), LOADING_MS);
  };

  const simulateButton = (
    <Button variant="secondary" onClick={simulate}>
      Simulate loading
    </Button>
  );
  // With the Demo bar the report takes what is left under it: the advice may take several lines.
  const height = flow || demoBar ? undefined : 'min(600px, calc(100dvh - 104px))';

  return (
    <div style={demoBar && !flow ? { ...PAGE, height: 'min(700px, 100dvh)' } : PAGE}>
      {demoBar ? (
        <LargeDatasetDemoBar dataset={dataset}>{simulateButton}</LargeDatasetDemoBar>
      ) : (
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {simulateButton}
          {barHeading ? (
            <h2 id="localized-bar-name" style={{ margin: 0, fontSize: 'inherit' }}>
              Find a record
            </h2>
          ) : null}
        </div>
      )}
      <div style={{ width: containerWidth, maxWidth: '100%', height, ...(demoBar && !flow ? { flex: '1 1 0', minHeight: 320, maxHeight: 600 } : null) }}>
        <ListReport
          title="Records"
          table={table}
          actions={<Button>New record</Button>}
          status={simulating ? 'loading' : status}
          onRetry={onRetry}
          showCount={showCount}
          scrollbarGutter={scrollbarGutter}
          searchLabel={searchLabel}
          clearSearchLabel={clearSearchLabel}
          searchPlaceholder={searchPlaceholder}
          filterBarLabel={filterBarLabel || undefined}
          // An emptied text Control means the default name, not `aria-label=""` or `aria-labelledby=""`.
          filterBarLabelledBy={filterBarLabelledBy || undefined}
          labels={{
            ...(longCountLabel ? { count: (shown: number, total: number) => `Showing ${shown} of ${total} records matching the filters` } : null),
            ...(errorTone ? { errorTone } : null),
          }}
        />
      </div>
    </div>
  );
}

const meta: Meta<ShowcaseArgs> = {
  title: 'Floorplans/List Report',
  // The stories drive the component through a demo wrapper (`Meta<...Args>`): `never` keeps the docs
  // props table of the real component without forcing the wrapper's args to match its props.
  component: ListReport as never,
  parameters: {
    layout: 'fullscreen',
    // About eighty live reports on one Docs page: each but the example mounts when it comes near the viewport (#1112).
    // Every file of this title asks for it (docs-lazy-mount.test.tsx). `docsLazyHeight` is the height of the story's own
    // root, the common one here; a story of another height declares its own.
    docsLazyMount: true,
    docsLazyHeight: 'min(632px, 100dvh - 72px)',
    // The component's TSDoc, then the note on large datasets.
    docs: { extractComponentDescription: describeWithLargeDatasets },
  },
  argTypes: {
    status: { control: 'radio', options: ['ready', 'loading', 'error'] },
    onRetry: { control: false },
    // Set by the demo (`table` from useListReport, the title and actions, default texts and layout).
    ...withoutControls(
      'title',
      'table',
      'labels',
      'titleLevel',
      'breadcrumbs',
      'toolbarStart',
      'actions',
      'actionItems',
      'errorMessage',
      'onClearFilters',
      'loadingRowCount',
      'filtersLabel',
      'showSearch',
      'scrollerRef',
      'bulkActions',
      'bulkActionItems',
      'rowActions',
      'rowActionsInline',
      'ref',
    ),
    // Real props of `ListReport` (their row and TSDoc stay in the props table): a Control each, no description.
    searchLabel: { control: 'text' },
    clearSearchLabel: { control: 'text' },
    searchPlaceholder: { control: 'text' },
    filterBarLabel: { control: 'text' },
    filterBarLabelledBy: { control: 'text' },
    showCount: { control: 'boolean' },
    scrollbarGutter: { control: 'radio', options: ['auto', 'stable'] },
    dataset: storyControl({
      control: 'select',
      options: [0, 3, 200, 1200, 5000, 10000],
      description: 'Rows given to `useListReport({ rows })`: none, 3, 200, 1,200, 5,000 or 10,000 records.',
    }),
    locale: storyControl({
      control: 'select',
      options: ['en-US', 'de-DE', 'fr-FR'],
      description: 'An option of the hook, not a prop: `useListReport({ locale })`. Formats the numbers of the default count and selection text with `Intl.NumberFormat`.',
    }),
    searchCommitDelay: storyControl({
      control: 'select',
      options: [0, 300, 800, 'Enter only'],
      description: 'An option of the hook, not a prop: `useListReport({ searchCommitDelay })` (ms); "Enter only" = `null`, commits only on Enter.',
    }),
    firstSortDirection: storyControl({
      control: 'radio',
      options: ['asc', 'desc'],
      description: 'The `firstSortDirection` of the "Due date" column (a column option of `useListReport({ columns })`): direction of the first click.',
    }),
    containerWidth: storyControl({ control: { type: 'range', min: 320, max: 1280, step: 10 }, description: 'Width of the demo container (px).' }),
    onSortChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onSortChange })`.' }),
    onFilterChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onFilterChange })`.' }),
    onSearchQueryChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onSearchQueryChange })`.' }),
    defaultFilter: { control: false, table: { disable: true } },
    defaultSearchQuery: { control: false, table: { disable: true } },
    flow: { control: false, table: { disable: true } },
    longCountLabel: { control: false, table: { disable: true } },
    selectable: { control: false, table: { disable: true } },
    demoBar: { control: false, table: { disable: true } },
    errorTone: { control: false, table: { disable: true } },
    barHeading: { control: false, table: { disable: true } },
  },
  args: {
    status: 'ready',
    showCount: true,
    scrollbarGutter: 'auto',
    dataset: 200,
    locale: 'en-US',
    searchCommitDelay: 300,
    firstSortDirection: 'desc',
    containerWidth: 1100,
    onSortChange: fn(),
    onFilterChange: fn(),
    onSearchQueryChange: fn(),
    onRetry: fn(),
  },
  render: (args) => <Showcase {...args} />,
};

export default meta;
type Story = StoryObj<ShowcaseArgs>;

const NO_CONTROLS = { controls: { disable: true } };
/** The Docs height of `Showcase` without the Demo bar: the button, then the report. */
const SHOWCASE_HEIGHT = { docsLazyHeight: 'min(680px, 100dvh - 24px)' };
/** The same with the Demo bar. */
const DEMO_BAR_HEIGHT = { docsLazyHeight: 'min(700px, 100dvh)' };

const heading = (canvas: ReturnType<typeof within>) => canvas.getByRole('heading', { name: 'Records' });
/** The count under the table (null: not there). */
const countText = (el: HTMLElement) => el.querySelector('[data-rop-count]')?.textContent ?? null;
const bodyRows = (canvas: ReturnType<typeof within>) => canvas.getAllByRole('row').slice(1);

/**
 * Copy-paste example: the whole floorplan (title, search, filter pills, actions and table) from one `useListReport` call, in a parent with a bounded height.
 */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('ListReport.example.tsx', {}, { layout: 'padded' }),
};

/**
 * Demo code: "Show code" prints this story's demo wrapper with the live Controls, not code to paste (see
 * the example at the top of the page).
 *
 * A record list example: the title, one row with the search, the filters and the actions, and a table that
 * fills the space with a single scroller. The count is below the table, only while the list is narrowed. Controls: `status`, `dataset`, `searchCommitDelay`,
 * `firstSortDirection` of the "Due date" column and container width; the callbacks show up in Actions.
 * The play function picks "Pending", searches for a name, sorts by amount descending (the raw amount, in the currency of each record), checks
 * the first rows and the "n of 200" count under the table, then searches for a non-existent text, clicks "Clear filters"
 * and checks that 200 rows are back, that the count is gone and that the focus is on the search field.
 */
export const Playground: Story = {
  tags: ['playground'],
  parameters: DEMO_BAR_HEIGHT,
  args: { demoBar: true },
  play: async ({ args, canvasElement }) => {
    // The advice on large datasets is there above the limit only.
    if (args.dataset <= PLAIN_TABLE_ROW_LIMIT) await expect(within(canvasElement).queryByTestId('large-dataset-advice')).toBeNull();
    // Written for the default configuration: with another dataset or status (picked in Controls)
    // the scenario has nothing to check.
    if (args.dataset !== 200 || args.status !== 'ready') return;
    const canvas = within(canvasElement);
    const all = makeRecords(200);
    const pending = all.filter((r) => r.status === 'pending');

    await pickFilter(canvas, 'Pending');
    await expect(args.onFilterChange).toHaveBeenLastCalledWith('pending');
    await expect(countText(canvasElement)).toBe(`${pending.length} of 200`);

    const search = canvas.getByRole('searchbox', { name: 'Search' });
    await userEvent.type(search, `${SEARCH_WORD}{Enter}`);
    await expect(args.onSearchQueryChange).toHaveBeenLastCalledWith(SEARCH_WORD);
    const found = pending.filter((r) => r.name.includes(SEARCH_WORD));
    await expect(found.length).toBeGreaterThan(2);
    await expect(countText(canvasElement)).toBe(`${found.length} of 200`);

    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(args.onSortChange).toHaveBeenLastCalledWith({ columnId: 'amount', direction: 'desc' });
    const sorted = [...found].sort((a, b) => b.amountMinor - a.amountMinor);
    const rows = bodyRows(canvas);
    await expect(rows).toHaveLength(found.length);
    await expect(rows[0]).toHaveTextContent(sorted[0]!.code);
    await expect(rows[0]).toHaveTextContent(formatMoney(sorted[0]!.amountMinor, sorted[0]!.currency));
    await expect(rows[1]).toHaveTextContent(sorted[1]!.code);

    await userEvent.clear(search);
    await userEvent.type(search, 'zzz{Enter}');
    await expect(canvas.getByText('No results for the current filters', { selector: 'p' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(bodyRows(canvas)).toHaveLength(200));
    await expect(countText(canvasElement)).toBeNull();
    await expect(filterPill(canvas, 'All')).toBeChecked();
    await expect(search).toHaveValue('');
    await expect(search).toHaveFocus();
  },
};

/**
 * Above 200 rows (here 1,200) the Demo bar warns that the plain table renders every row, and links to the two
 * pagination stories and to the virtualized table of Formrail Pro; at 200 rows or fewer the warning is not there (the
 * Playground, Control `dataset`). The play function checks the text and that every link points to an existing page.
 */
export const LargeDataset: Story = {
  tags: ['edge-case'],
  parameters: DEMO_BAR_HEIGHT,
  args: { dataset: 1200, demoBar: true },
  argTypes: { dataset: { control: false } },
  play: async ({ canvasElement }) => {
    const demo = within(within(canvasElement).getByRole('group', { name: 'Demo' }));
    const advice = demo.getByTestId('large-dataset-advice');
    await expect(advice).toHaveTextContent(
      'Above 200 rows the plain table renders every row, and every gesture gets slower. Show one page at a time with ' +
        'pagination (client-side when the data is already in the browser, server-side for large datasets), or use the ' +
        'virtualized table of Formrail Pro.',
    );
    const links = within(advice).getAllByRole<HTMLAnchorElement>('link');
    await expect(links).toHaveLength(3);
    for (const link of links) {
      await expect(link).toHaveAttribute('target', '_top');
      const url = new URL(link.href);
      const [, type, id] = url.searchParams.get('path')!.split('/');
      // The index of the Storybook the link opens (the Pro demo has its own).
      const index = (await (await fetch(new URL('index.json', url))).json()) as { entries: Record<string, { type: string }> };
      await expect(index.entries[id!]?.type).toBe(type);
    }
  },
};

/**
 * Numbers in the locale of `useListReport({ locale })` (Control `locale`): 1,200 records. The play function
 * selects all the rows from the header and checks the selection text in the chosen locale, also with most of the
 * selection hidden by a search, then clears the selection and checks the "n of 1,200" count that takes its place. Stories and baselines always use a fixed locale.
 */
export const LocaleCount: Story = {
  tags: ['edge-case'],
  parameters: SHOWCASE_HEIGHT,
  args: { dataset: 1200, selectable: true },
  argTypes: { dataset: { control: false } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const fmt = new Intl.NumberFormat(args.locale);
    const selectionText = () => canvasElement.querySelector('[data-rop-selection-count]')?.textContent;
    // Select every row from the header, then narrow the list: most of the selection ends up hidden by the filter.
    await userEvent.click(canvas.getAllByRole('checkbox')[0]!);
    await expect(selectionText()).toBe(`${fmt.format(1200)} selected`);
    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search' }), `${SEARCH_WORD}{Enter}`);
    await expect(args.onSearchQueryChange).toHaveBeenLastCalledWith(SEARCH_WORD);
    const found = makeRecords(1200).filter((r) => r.name.includes(SEARCH_WORD)).length;
    await expect(1200 - found).toBeGreaterThanOrEqual(1000);
    await waitFor(() => expect(selectionText()).toBe(`${fmt.format(found)} selected (${fmt.format(1200 - found)} hidden by filters)`));
    await userEvent.click(canvas.getByRole('button', { name: 'Clear selection' }));
    await expect(countText(canvasElement)).toBe(`${fmt.format(found)} of ${fmt.format(1200)}`);
  },
};

/**
 * Every text of the bar given from `ListReport` (here in Italian, fixed): `searchLabel`, `searchPlaceholder`,
 * `clearSearchLabel` and `filterBarLabel` (the name of the `search` landmark). Set `filterBarLabelledBy` to
 * `localized-bar-name` in Controls to name the landmark from the heading beside the button. The play function types in the
 * search box, checks the name of the landmark, the name and the placeholder of the box and the name of the clear
 * button, then presses it and checks that the search is empty again and the focus is back on the box.
 */
export const LocalizedBar: Story = {
  parameters: SHOWCASE_HEIGHT,
  args: {
    searchLabel: 'Cerca',
    searchPlaceholder: 'Cerca per numero o fornitore',
    clearSearchLabel: 'Cancella ricerca',
    filterBarLabel: 'Filtri e ricerca',
    barHeading: true,
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('search', { name: 'Filtri e ricerca' })).toBeVisible();
    await expect(canvas.queryByRole('search', { name: 'Filters and search' })).toBeNull();
    const box = canvas.getByRole('searchbox', { name: 'Cerca' });
    await expect(box).toHaveAttribute('placeholder', 'Cerca per numero o fornitore');
    // The search is committed on Enter (or after the debounce): only then `onSearchQueryChange` is called.
    await userEvent.type(box, 'abc{Enter}');
    await expect(box).toHaveValue('abc');
    await waitFor(() => expect(args.onSearchQueryChange).toHaveBeenLastCalledWith('abc'));
    await expect(canvas.queryByRole('button', { name: 'Clear search' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Cancella ricerca' }));
    await expect(box).toHaveValue('');
    await expect(box).toHaveFocus();
    await waitFor(() => expect(args.onSearchQueryChange).toHaveBeenLastCalledWith(''));
  },
};

/** Fixture of the e2e suite: `LocalizedBar` without the play function. */
export const LocalizedBarNoPlay: Story = { ...LocalizedBar, tags: ['internal'], play: undefined };

/** Fixture of the e2e suite: `LocaleCount` without the play function (`tags: ['internal']`: hidden from the public sidebar, #296; it still inherits `autodocs`). */
export const LocaleCountNoPlay: Story = { ...LocaleCount, tags: ['internal', 'edge-case'], play: undefined };

/** Fixture of the e2e suite: `LocaleCountNoPlay` with a long custom `labels.count` (no `whitespace-nowrap`: it wraps). */
export const LocaleCountLongLabel: Story = { ...LocaleCountNoPlay, tags: ['internal', 'edge-case'], args: { ...LocaleCountNoPlay.args, longCountLabel: true } };

/** Active filter ("Pending"): the count, under the table, says "n of 200". */
export const WithActiveFilter: Story = {
  tags: ['visual'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
  args: { defaultFilter: 'pending' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pending = makeRecords(200).filter((r) => r.status === 'pending').length;
    await expect(filterPill(canvas, 'Pending')).toBeChecked();
    await expect(countText(canvasElement)).toBe(`${pending} of 200`);
    await expect(bodyRows(canvas)).toHaveLength(pending);
  },
};

/** Loading with no rows: skeletons in the same footprint. */
export const Loading: Story = {
  tags: ['visual'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
  args: { status: 'loading', dataset: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('table', { name: 'Records' })).toBeVisible();
    await expect(canvasElement.querySelectorAll('[data-rop-skeleton]').length).toBeGreaterThan(0);
  },
};

/** No data. */
export const Empty: Story = {
  tags: ['visual'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
  args: { dataset: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No data', { selector: 'p' })).toBeVisible();
    await expect(heading(canvas)).toBeVisible();
    await expect(countText(canvasElement)).toBeNull();
  },
};

/** A search that finds nothing: "Clear filters" works with no extra wiring. */
export const NoResults: Story = {
  tags: ['visual'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
  args: { defaultSearchQuery: 'zzz' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No results for the current filters', { selector: 'p' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Clear filters' })).toBeVisible();
    await expect(countText(canvasElement)).toBe('0 of 200');
  },
};

/**
 * Error: the body becomes a strip with "Retry" (the callback shows up in Actions). The status stays `error`
 * after the click, so the button stays and keeps the focus: no focus indicator around the whole table.
 */
export const ErrorState: Story = {
  tags: ['visual'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
  args: { status: 'error' },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Unable to load data')).toBeVisible();
    const retry = canvas.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    await expect(args.onRetry).toHaveBeenCalledTimes(1);
    await expect(retry).toHaveFocus();
  },
};

/**
 * The count under the table is there while a filter or the search narrows the list, and briefly takes a stronger
 * tone when its numbers change (not on mount).
 * No Controls (the callbacks and Controls are in the Playground). The play function searches a name, picks "Pending"
 * and checks that the count marks the change (`data-changed`) and then returns to rest, then goes back to "All" and
 * checks the same cycle. With `prefers-reduced-motion` the tone does not change (see e2e): the number just appears.
 */
export const CountPill: Story = {
  tags: ['edge-case'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
  args: { defaultSearchQuery: SEARCH_WORD },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pill = canvasElement.querySelector('[data-rop-count]');
    if (!(pill instanceof HTMLElement)) throw new Error('count not found');
    await expect(pill).not.toHaveAttribute('data-changed');
    const found = makeRecords(200).filter((r) => r.name.includes(SEARCH_WORD));
    const pending = found.filter((r) => r.status === 'pending').length;

    await pickFilter(canvas, 'Pending');
    await expect(pill).toHaveTextContent(`${pending} of 200`);
    await expect(pill).toHaveAttribute('data-changed');
    await waitFor(() => expect(pill).not.toHaveAttribute('data-changed'));

    await pickFilter(canvas, 'All');
    await expect(pill).toHaveTextContent(`${found.length} of 200`);
    await expect(pill).toHaveAttribute('data-changed');
    await waitFor(() => expect(pill).not.toHaveAttribute('data-changed'));
  },
};

/** Fixture of the e2e suite: the showcase as it opens, without the play function (the e2e interacts on its own). */
export const NoPlay: Story = {
  tags: ['internal'],
  parameters: { ...NO_CONTROLS, ...SHOWCASE_HEIGHT },
};

/** Fixture of the e2e suite: no parent height, the report is in the normal flow and the page scrolls. */
export const FlowLayout: Story = {
  tags: ['edge-case'],
  parameters: { ...NO_CONTROLS, docsLazyHeight: '9619px' },
  args: { flow: true },
};

// --- URL state ---------------------------------------------------------------------------------

const URL_COLUMNS = recordColumns();
const URL_SORTABLE = URL_COLUMNS.map((c) => c.id);
const URL_ROWS = makeRecords(200);

const URL_LABELS = {
  loading: 'Loading…',
  empty: 'No data',
  noResults: 'No results for the current filters',
  error: 'Could not load the data',
  retry: 'Retry',
  clearFilters: 'Clear filters',
  resultCount: (count: number) => (count === 1 ? '1 result' : `${count} results`),
  count: (resultCount: number, totalCount: number) => `${resultCount} of ${totalCount}`,
};

/** Strings, so that the e2e can pick one through the URL args of Storybook (`searchCommitDelay:800`). */
type UrlDelayChoice = '0' | '300' | '800' | 'Enter only';

interface UrlStateArgs {
  history: 'replace' | 'push';
  prefix: string;
  searchCommitDelay: UrlDelayChoice;
  onFilterChange: (filter: string) => void;
  onSearchQueryChange: (query: string) => void;
  onSortChange: (sort: ListReportSort) => void;
}

function UrlStateDemo({ history, prefix, searchCommitDelay, onFilterChange, onSearchQueryChange, onSortChange }: UrlStateArgs) {
  const url = useListReportUrlState({
    filters: URL_FILTERS,
    sortableColumnIds: URL_SORTABLE,
    prefix: prefix || undefined,
    history,
  });
  const table = useListReport<DemoRecord>({
    rows: URL_ROWS,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: URL_FILTERS,
    searchCommitDelay: searchCommitDelay === 'Enter only' ? null : Number(searchCommitDelay),
    ...url,
    // The URL is written first, then the story's callbacks are told (they show up in Actions).
    onFilterChange: (id) => {
      url.onFilterChange(id);
      onFilterChange(id);
    },
    onSearchQueryChange: (query) => {
      url.onSearchQueryChange(query);
      onSearchQueryChange(query);
    },
    onSortChange: (sort) => {
      url.onSortChange(sort);
      onSortChange(sort);
    },
  });
  // Read at render: the story re-renders whenever the hook's values change.
  const search = typeof window === 'undefined' ? '' : window.location.search;
  return (
    <div style={PAGE}>
      <p style={{ margin: 0, fontSize: 14, overflowWrap: 'anywhere' }}>
        Query string of this frame: <code data-testid="url-search">{search || '(empty)'}</code>
      </p>
      <div style={{ width: 1100, maxWidth: '100%', height: 'min(600px, calc(100dvh - 104px))' }}>
        <ListReport title="Records" table={table} labels={URL_LABELS} filtersLabel="Filters" searchLabel="Search" />
      </div>
    </div>
  );
}

const HIDDEN = { control: false, table: { disable: true } } as const;

/**
 * `useListReportUrlState` wired into `useListReport`: the active pill, the committed search and the sort
 * live in the query string of the frame (shown above the report; open the story in its own tab to see
 * the address bar, then reload or use Back/Forward). The text being typed never goes in the URL.
 * Controls: `history` (`replace` keeps the history as it is, `push` adds one entry per gesture), `prefix`
 * (parameters become `<prefix>.filter`, `<prefix>.q`, `<prefix>.sort`) and the search commit delay; the
 * callbacks show up in Actions only for gestures, never for Back/Forward.
 * The play function starts from a URL without the report's parameters (as Back would: no callback),
 * picks "Pending", searches "plan" with Enter, clicks "Amount" twice and checks the query string, the
 * selected pill, the sorted rows and the history length.
 */
export const UrlState: StoryObj<UrlStateArgs> = {
  parameters: { docsLazyHeight: 'min(660px, 100dvh - 12px)' },
  argTypes: {
    history: {
      control: 'radio',
      options: ['replace', 'push'],
      description: '`history` of `useListReportUrlState`: how a gesture writes the URL',
    },
    prefix: { control: 'text', description: '`prefix` of `useListReportUrlState` (empty = none)' },
    searchCommitDelay: {
      control: 'select',
      options: ['0', '300', '800', 'Enter only'],
      description: '`searchCommitDelay` of `useListReport` (ms); "Enter only" commits on Enter only',
    },
    onFilterChange: { control: false },
    onSearchQueryChange: { control: false },
    onSortChange: { control: false },
    // The showcase's other controls do not apply here.
    ...{ status: HIDDEN, dataset: HIDDEN, firstSortDirection: HIDDEN, containerWidth: HIDDEN, onRetry: HIDDEN },
  },
  args: {
    history: 'replace',
    prefix: '',
    searchCommitDelay: '300',
    onFilterChange: fn(),
    onSearchQueryChange: fn(),
    onSortChange: fn(),
  },
  render: (args) => <UrlStateDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const win = canvasElement.ownerDocument.defaultView;
    if (!win) throw new Error('UrlState: no window');
    const keys = ['filter', 'q', 'sort'].map((name) => (args.prefix ? `${args.prefix}.${name}` : name));
    const [filterKey, searchKey, sortKey] = keys as [string, string, string];
    /** The report's own parameters, as `filter=..&q=..&sort=..` (empty when missing). */
    const own = () => {
      const params = new URLSearchParams(win.location.search);
      return keys.map((k) => `${k}=${params.get(k) ?? ''}`).join('&');
    };

    // Start from a URL without the report's parameters, the way Back would: no callback is called.
    const start = new URLSearchParams(win.location.search);
    for (const k of keys) start.delete(k);
    const clean = start.toString();
    win.history.replaceState(win.history.state, '', `${win.location.pathname}${clean ? `?${clean}` : ''}${win.location.hash}`);
    win.dispatchEvent(new PopStateEvent('popstate', { state: win.history.state }));
    const search = canvas.getByRole('searchbox', { name: 'Search' });
    await waitFor(() => expect(filterPill(canvas, 'All')).toBeChecked());
    await waitFor(() => expect(search).toHaveValue(''));
    await expect(args.onFilterChange).not.toHaveBeenCalled();
    await expect(args.onSearchQueryChange).not.toHaveBeenCalled();
    await expect(args.onSortChange).not.toHaveBeenCalled();
    const length = win.history.length;
    const step = args.history === 'push' ? 1 : 0;

    await pickFilter(canvas, 'Pending');
    await expect(args.onFilterChange).toHaveBeenLastCalledWith('pending');
    await expect(own()).toBe(`${filterKey}=pending&${searchKey}=&${sortKey}=`);
    await expect(win.history.length).toBe(length + step);

    // No pause between keystrokes (`delay: null`): the five characters land within any commit delay, even
    // on a slow machine, so the search is committed once (by Enter) and not halfway through the word.
    await userEvent.type(search, 'plan{Enter}', { delay: null });
    await expect(args.onSearchQueryChange).toHaveBeenCalledOnce();
    await expect(args.onSearchQueryChange).toHaveBeenLastCalledWith('plan');
    await expect(own()).toBe(`${filterKey}=pending&${searchKey}=plan&${sortKey}=`);
    await expect(win.history.length).toBe(length + 2 * step);

    const amount = canvas.getByRole('button', { name: 'Amount' });
    await userEvent.click(amount);
    await userEvent.click(amount);
    await expect(args.onSortChange).toHaveBeenLastCalledWith({ columnId: 'amount', direction: 'desc' });
    await expect(win.location.search).toContain(`${filterKey}=pending&${searchKey}=plan&${sortKey}=amount.desc`);
    await expect(win.history.length).toBe(length + 4 * step);

    // The report shows what the URL says.
    await expect(filterPill(canvas, 'Pending')).toBeChecked();
    await expect(canvas.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'descending');
    const expected = URL_ROWS.filter((r) => r.status === 'pending' && r.name.includes('Plan')).sort(
      (a, b) => b.amountMinor - a.amountMinor,
    );
    await expect(expected.length).toBeGreaterThan(2);
    const rows = canvas.getAllByRole('row').slice(1);
    await expect(rows).toHaveLength(expected.length);
    await expect(rows[0]).toHaveTextContent(expected[0]!.code);
    await expect(rows[1]).toHaveTextContent(expected[1]!.code);
    await expect(canvas.getByTestId('url-search')).toHaveTextContent(`${sortKey}=amount.desc`);
  },
};

/** Fixture of the e2e suite: `UrlState` without the play function (the e2e drives the URL on its own). */
export const UrlStateNoPlay: StoryObj<UrlStateArgs> = {
  ...UrlState,
  tags: ['internal'],
  play: undefined,
};

interface UrlStateRouterRecipeArgs {
  history: 'replace' | 'push';
  onFilterChange: (filter: string) => void;
  onSearchQueryChange: (query: string) => void;
  onSortChange: (sort: ListReportSort) => void;
  /** Tracks the calls `useListReportUrlState` makes to `adapter.write`. */
  onWrite: (search: string, mode: 'replace' | 'push') => void;
}

function UrlStateRouterRecipeDemo({ history, onFilterChange, onSearchQueryChange, onSortChange, onWrite }: UrlStateRouterRecipeArgs) {
  const latestOnWrite = useRef(onWrite);
  latestOnWrite.current = onWrite;
  // One simulated router per story: the real URL of the frame is never touched.
  const [adapter] = useState(() => createMemoryUrlAdapter({ onWrite: (s, m) => latestOnWrite.current(s, m) }));
  const [, setVersion] = useState(0);
  useEffect(() => adapter.subscribe(() => setVersion((v) => v + 1)), [adapter]);
  const url = useListReportUrlState({ filters: URL_FILTERS, sortableColumnIds: URL_SORTABLE, history, adapter });
  const table = useListReport<DemoRecord>({
    rows: URL_ROWS,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: URL_FILTERS,
    ...url,
    onFilterChange: (id) => {
      url.onFilterChange(id);
      onFilterChange(id);
    },
    onSearchQueryChange: (query) => {
      url.onSearchQueryChange(query);
      onSearchQueryChange(query);
    },
    onSortChange: (sort) => {
      url.onSortChange(sort);
      onSortChange(sort);
    },
  });
  const query = adapter.read().toString();
  return (
    <div style={PAGE}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Button variant="secondary" disabled={adapter.index === 0} onClick={() => adapter.go(-1)}>
          Back
        </Button>
        <Button variant="secondary" disabled={adapter.index >= adapter.entries.length - 1} onClick={() => adapter.go(1)}>
          Forward
        </Button>
        <p style={{ margin: 0, fontSize: 14, overflowWrap: 'anywhere' }}>
          Current query: <code data-testid="router-query">{query || '(empty)'}</code>
        </p>
      </div>
      <div style={{ width: 1100, maxWidth: '100%', height: 'min(600px, calc(100dvh - 140px))' }}>
        <ListReport title="Records" table={table} labels={URL_LABELS} filtersLabel="Filters" searchLabel="Search" />
      </div>
    </div>
  );
}

/**
 * Recipe for a client-side router: `useListReportUrlState` with an `adapter` (`{ read, write, subscribe }`)
 * instead of `window.location`. Here the "router" is an in-memory query string with a simulated history
 * (the Back/Forward buttons): the real URL of the frame never changes. Copy the adapter below, swapping
 * the memory for your router.
 *
 * ### React Router (v6.4+/v7), covered by a unit test
 *
 * ```tsx
 * import { useMemo } from 'react';
 * import { useLocation, useNavigate, useSearchParams } from 'react-router';
 * import type { ListReportUrlAdapter } from '@formrail/core';
 *
 * function useReactRouterAdapter(): ListReportUrlAdapter {
 *   const [searchParams] = useSearchParams();
 *   const { hash, state } = useLocation();
 *   const navigate = useNavigate();
 *   // Rebuilt on every navigation; the re-render is the notification, so `subscribe` does nothing.
 *   // The hash and the location `state` are carried over (`navigate({ search })` alone drops them).
 *   return useMemo(
 *     () => ({
 *       read: () => new URLSearchParams(searchParams),
 *       write: (next, mode) => {
 *         void navigate({ search: next.toString(), hash }, { replace: mode === 'replace', state });
 *       },
 *       subscribe: () => () => undefined,
 *     }),
 *     [searchParams, hash, state, navigate],
 *   );
 * }
 *
 * const adapter = useReactRouterAdapter();
 * const url = useListReportUrlState({ filters: FILTERS, adapter, history: 'push' });
 * ```
 *
 * ### TanStack Router (not covered by an automated test)
 *
 * ```tsx
 * import { useMemo } from 'react';
 * import { useRouter } from '@tanstack/react-router';
 * import type { ListReportUrlAdapter } from '@formrail/core';
 *
 * function useTanStackAdapter(): ListReportUrlAdapter {
 *   const router = useRouter();
 *   return useMemo(
 *     () => ({
 *       read: () => new URLSearchParams(router.state.location.searchStr),
 *       write: (next, mode) => {
 *         // Untyped search: the router keeps the query as the object it parses from the string.
 *         void router.navigate({
 *           to: '.',
 *           search: Object.fromEntries(next) as never,
 *           hash: true, // keep the current hash
 *           replace: mode === 'replace',
 *         });
 *       },
 *       subscribe: (listener) => router.subscribe('onResolved', listener),
 *     }),
 *     [router],
 *   );
 * }
 *
 * // TanStack's default search serializer JSON-encodes values: a search "2024" would land in the URL as
 * // `q="2024"`. Give the router plain-string (de)serialization for the query:
 * const router = createRouter({
 *   routeTree,
 *   parseSearch: (searchStr) => Object.fromEntries(new URLSearchParams(searchStr)),
 *   stringifySearch: (search) => {
 *     const query = new URLSearchParams(Object.entries(search).map(([k, v]) => [k, String(v)])).toString();
 *     return query ? `?${query}` : '';
 *   },
 * });
 * ```
 *
 * Limits of the TanStack snippet: a parameter repeated in the query (`tag=a&tag=b`) keeps only its last
 * value through `Object.fromEntries`; keep the page's other parameters single-valued.
 *
 * Notes: `write` receives every parameter of the page (not only the report's) and replaces the query string.
 * Keep the adapter stable (`useMemo`, as above): a new object re-subscribes and re-reads, with no write and
 * no callback. `subscribe` may notify synchronously or later, and for the hook's own writes too: the
 * values update with no callback and no response write. `read()` may lag behind `write()` until the router
 * renders (two writes of one gesture, as in "Clear filters", still add up). If `write` throws, the error
 * reaches the caller. With server rendering the hook returns the defaults and reads the adapter after hydration.
 * With TanStack Router, a route with typed `validateSearch` may parse values (numbers, JSON) that the
 * hook then reads back as strings: keep this report's parameters as plain strings.
 *
 * The play function picks "Pending", sorts by "Amount", picks "Active", presses "Back" and checks that the
 * pill returns to "Pending" while `onFilterChange` was called only for the two clicks.
 */
export const UrlStateRouterRecipe: StoryObj<UrlStateRouterRecipeArgs> = {
  parameters: { docsLazyHeight: 'min(680px, 100dvh - 36px)' },
  argTypes: {
    history: {
      control: 'radio',
      options: ['replace', 'push'],
      description: '`history` of `useListReportUrlState`: `replace` leaves Back with nothing to go back to',
    },
    onFilterChange: { control: false },
    onSearchQueryChange: { control: false },
    onSortChange: { control: false },
    onWrite: { control: false, description: 'Calls the hook makes to `adapter.write` (search, mode)' },
    ...{ status: HIDDEN, dataset: HIDDEN, firstSortDirection: HIDDEN, containerWidth: HIDDEN, onRetry: HIDDEN },
  },
  args: {
    history: 'push',
    onFilterChange: fn(),
    onSearchQueryChange: fn(),
    onSortChange: fn(),
    onWrite: fn(),
  },
  render: (args) => <UrlStateRouterRecipeDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const win = canvasElement.ownerDocument.defaultView;
    if (!win) throw new Error('UrlStateRouterRecipe: no window');
    const frameSearch = win.location.search;
    const query = () => canvas.getByTestId('router-query');

    await pickFilter(canvas, 'Pending');
    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(query()).toHaveTextContent('filter=pending&sort=amount.asc');
    await pickFilter(canvas, 'Active');
    await expect(query()).toHaveTextContent('filter=active&sort=amount.asc');
    await expect(args.onFilterChange).toHaveBeenCalledTimes(2);
    await expect(args.onWrite).toHaveBeenCalledTimes(3);
    await expect(args.onWrite).toHaveBeenLastCalledWith('filter=active&sort=amount.asc', args.history);

    if (args.history === 'push') {
      await userEvent.click(canvas.getByRole('button', { name: 'Back' }));
      await expect(filterPill(canvas, 'Pending')).toBeChecked();
      await expect(query()).toHaveTextContent('filter=pending&sort=amount.asc');
      // Navigation is not a gesture: no callback, no write.
      await expect(args.onFilterChange).toHaveBeenCalledTimes(2);
      await expect(args.onWrite).toHaveBeenCalledTimes(3);
      await userEvent.click(canvas.getByRole('button', { name: 'Forward' }));
      await expect(filterPill(canvas, 'Active')).toBeChecked();
    } else {
      await expect(canvas.getByRole('button', { name: 'Back' })).toBeDisabled();
    }
    // The simulated router never touches the real URL.
    await expect(win.location.search).toBe(frameSearch);
  },
};

/** Fixture of the e2e suite: `UrlStateRouterRecipe` without the play function. */
export const UrlStateRouterRecipeNoPlay: StoryObj<UrlStateRouterRecipeArgs> = {
  ...UrlStateRouterRecipe,
  tags: ['internal'],
  play: undefined,
};

// --- Server-side data --------------------------------------------------------------------------

/** Pills of a server-side list: no `predicate`, the unfiltered one first. */
const SERVER_FILTERS: ListReportFilter<DemoRecord>[] = FILTERS.map(({ id, label }) => ({ id, label }));
const SERVER_RECORDS = makeRecords(60);
const NO_RECORDS: readonly DemoRecord[] = [];
// No custom `count`: under a list the server has narrowed, the default one reads "n results".
const SERVER_LABELS = { ...URL_LABELS, count: undefined };

/** The simulated server: filters, searches and sorts all its records; ties are broken by id (a stable order). */
function serveRecords(query: ListReportQuery, records: readonly DemoRecord[] = SERVER_RECORDS): DemoRecord[] {
  const status = FILTERS.find((f) => f.id === query.filter)?.predicate;
  const terms = query.searchQuery.toLowerCase().split(' ').filter(Boolean);
  const found = records.filter((record) => {
    const text = `${record.code} ${record.name} ${record.ownerName}`.toLowerCase();
    return (!status || status(record)) && terms.every((term) => text.includes(term));
  });
  const column = URL_COLUMNS.find((c) => c.id === query.sort?.columnId);
  if (!column?.accessor) return found;
  const sign = query.sort?.direction === 'desc' ? -1 : 1;
  const value = (record: DemoRecord) => column.accessor?.(record) as string | number;
  return found.sort((a, b) => {
    const x = value(a);
    const y = value(b);
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en');
    return order * sign || a.id.localeCompare(b.id);
  });
}

/** One page of the answer: `rowCount` is `null` when the server does not count (`hasNextPage` tells the rest). */
interface ServerPage {
  rows: readonly DemoRecord[];
  rowCount: number | null;
  hasNextPage: boolean;
}

function servePage(query: ListReportQuery, records: readonly DemoRecord[], rowCountKnown: boolean): ServerPage {
  const found = serveRecords(query, records);
  if (query.pageSize === null) return { rows: found, rowCount: found.length, hasNextPage: false };
  const end = query.offset + query.pageSize;
  return { rows: found.slice(query.offset, end), rowCount: rowCountKnown ? found.length : null, hasNextPage: end < found.length };
}

interface ServerDataArgs {
  onSortChange: (sort: ListReportSort) => void;
  onFilterChange: (filter: string) => void;
  onSearchQueryChange: (query: string) => void;
  /** `useListReport`'s `manualPagination`: the server answers one page of 25 rows. */
  manualPagination?: boolean;
  /** With `manualPagination`: the server sends the row count (`rowCount`), or `null` and "has next page". */
  rowCountKnown?: boolean;
  onPageChange?: (page: number) => void;
}

/** What only the e2e fixtures change: the default pill and the records of the server. */
interface ServerDataFixture {
  defaultFilter?: string;
  records?: readonly DemoRecord[];
}

// Turning `manualPagination` on or off starts the demo again (a page answer is not a whole-list answer).
const ServerDataDemo = (props: ServerDataArgs & ServerDataFixture) => <ServerDataReport key={String(props.manualPagination === true)} {...props} />;

function ServerDataReport({
  onSortChange, onFilterChange, onSearchQueryChange, manualPagination = false, rowCountKnown = true, onPageChange,
  defaultFilter, records = SERVER_RECORDS,
}: ServerDataArgs & ServerDataFixture) {
  const [latency, setLatency] = useState(1000);
  const latestLatency = useRef(latency);
  latestLatency.current = latency;
  // The answer keeps the query it answers: until it is the current one, the report is loading. Until then the
  // previous page, its row count and its "has next page" stay (`undefined` before the first answer).
  const [response, setResponse] = useState<{ query: ListReportQuery | null; page: ServerPage | null }>({ query: null, page: null });
  const [requests, setRequests] = useState(0);
  const sent = useRef<ListReportQuery | null>(null);
  const table = useListReport<DemoRecord>({
    rows: response.page?.rows ?? NO_RECORDS,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: SERVER_FILTERS,
    defaultFilter,
    manualFiltering: true,
    manualSearch: true,
    manualSorting: true,
    onSortChange,
    onFilterChange,
    onSearchQueryChange,
    ...(manualPagination
      ? { manualPagination, pageSize: 25, rowCount: response.page?.rowCount, hasNextPage: response.page?.hasNextPage, onPageChange }
      : {}),
  });
  const { query } = table;
  useEffect(() => {
    if (sent.current !== query) {
      sent.current = query;
      setRequests((n) => n + 1);
    }
    // A newer query cancels the pending answer: the last request wins.
    const timer = setTimeout(() => setResponse({ query, page: servePage(query, records, rowCountKnown) }), latestLatency.current);
    return () => clearTimeout(timer);
  }, [query, records, rowCountKnown]);
  return (
    <div style={PAGE}>
      <div
        role="group"
        aria-label="Demo"
        style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 8, border: '1px dashed #a7b4c2', fontSize: 14 }}
      >
        <span>Demo</span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          Server latency
          <select value={latency} onChange={(event) => setLatency(Number(event.target.value))}>
            <option value={200}>0.2 s</option>
            <option value={1000}>1 s</option>
            <option value={3000}>3 s</option>
          </select>
        </label>
        <span data-testid="server-requests">Requests: {requests}</span>
        <code data-testid="server-query" style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
          {JSON.stringify(query)}
        </code>
      </div>
      <div style={{ width: 1100, maxWidth: '100%', height: 'min(600px, calc(100dvh - 140px))' }}>
        <ListReport
          title="Records"
          table={table}
          status={response.query === query ? 'ready' : 'loading'}
          labels={SERVER_LABELS}
          filtersLabel="Filters"
          searchLabel="Search"
        />
      </div>
    </div>
  );
}

/**
 * Server-side data: with `manualFiltering`, `manualSearch` and `manualSorting` the hook keeps the state (pill,
 * search, sort) and the gestures, and shows the rows as they come. The request is derived from `table.query`,
 * the same object until one of its fields changes, so one gesture is one request. The server here is
 * simulated; the Demo bar sets its latency and shows the number of requests and the current query.
 * The pills have no `predicate` (the server filters) and "All" is first.
 * The play function clicks "Amount", checks that the header shows the sort while the rows are still the
 * previous ones, waits for the answer, then picks "Pending" and searches, one request each.
 *
 * With `manualPagination` the server answers one page of 25 rows and the request carries `page`, `pageSize` and
 * `offset`; the report shows its pagination row under the table. A sort, filter or search gesture on
 * another page asks for page 1 in the same request. `rowCountKnown` off: the server sends no total, only whether a
 * next page exists.
 */
export const ServerSideData: StoryObj<ServerDataArgs> = {
  name: 'Server-side sorting and filtering',
  // The query in the Demo bar may take one more line, with the font: the smaller height, so there is never a gap.
  parameters: { docsLazyHeight: '681px' },
  argTypes: {
    onSortChange: { control: false },
    onFilterChange: { control: false },
    onSearchQueryChange: { control: false },
    onPageChange: { control: false },
    manualPagination: { control: 'boolean' },
    rowCountKnown: { control: 'boolean', if: { arg: 'manualPagination' } },
    // The showcase's other controls do not apply here.
    ...{ status: HIDDEN, dataset: HIDDEN, locale: HIDDEN, searchCommitDelay: HIDDEN, firstSortDirection: HIDDEN, containerWidth: HIDDEN, onRetry: HIDDEN },
    ...withoutControls('searchLabel', 'clearSearchLabel', 'searchPlaceholder', 'filterBarLabel', 'filterBarLabelledBy'),
  },
  args: { onSortChange: fn(), onFilterChange: fn(), onSearchQueryChange: fn(), onPageChange: fn(), manualPagination: false, rowCountKnown: true },
  render: (args) => <ServerDataDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const table = () => canvas.getByRole('table', { name: 'Records' });
    const firstRow = () => bodyRows(canvas)[0]!;
    const requests = () => canvas.getByTestId('server-requests').textContent;
    const answered = () => waitFor(() => expect(table().parentElement).not.toHaveAttribute('aria-busy'), { timeout: 5000 });
    await answered();
    await expect(firstRow()).toHaveTextContent(SERVER_RECORDS[0]!.code);
    await expect(requests()).toBe('Requests: 1');

    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(canvas.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'ascending');
    await expect(firstRow()).toHaveTextContent(SERVER_RECORDS[0]!.code);
    await expect(args.onSortChange).toHaveBeenLastCalledWith({ columnId: 'amount', direction: 'asc' });
    await answered();
    const byAmount = serveRecords({ page: 1, pageSize: null, offset: 0, sort: { columnId: 'amount', direction: 'asc' }, filter: 'all', searchQuery: '' });
    await expect(firstRow()).toHaveTextContent(byAmount[0]!.code);
    await expect(requests()).toBe('Requests: 2');

    await pickFilter(canvas, 'Pending');
    await expect(args.onFilterChange).toHaveBeenLastCalledWith('pending');
    await answered();
    await expect(requests()).toBe('Requests: 3');

    await userEvent.type(canvas.getByRole('searchbox', { name: 'Search' }), `${SEARCH_WORD}{Enter}`, { delay: null });
    await expect(args.onSearchQueryChange).toHaveBeenLastCalledWith(SEARCH_WORD);
    await answered();
    await expect(requests()).toBe('Requests: 4');
    const expected = serveRecords({ page: 1, pageSize: null, offset: 0, sort: { columnId: 'amount', direction: 'asc' }, filter: 'pending', searchQuery: SEARCH_WORD });
    await expect(bodyRows(canvas)).toHaveLength(expected.length);
    await expect(firstRow()).toHaveTextContent(expected[0]!.code);
  },
};

/** Fixture of the e2e suite: `ServerSideData` without the play function (the e2e drives the server on its own). */
export const ServerSideDataNoPlay: StoryObj<ServerDataArgs> = {
  ...ServerSideData,
  tags: ['internal'],
  play: undefined,
};

const NOT_ON_HOLD = SERVER_RECORDS.filter((record) => record.status !== 'on-hold');

/**
 * Fixture of the e2e suite: the default pill is "On hold" and the server has no such record, so the report opens on
 * "No results"; "Clear filters" goes to "All".
 */
export const ServerSideDataEmptyDefaultNoPlay: StoryObj<ServerDataArgs> = {
  ...ServerSideDataNoPlay,
  render: (args) => <ServerDataDemo {...args} defaultFilter="on-hold" records={NOT_ON_HOLD} />,
};

// --- Scroll restoration ------------------------------------------------------------------------

interface ScrollRestorationArgs {
  loadDelayMs: number;
  history: 'replace' | 'push';
  paginated: boolean;
  onOpenDetail: (recordId: string) => void;
  onCancel: () => void;
  onPageChange: (page: number) => void;
}

const SCROLL_PAGE_SIZE = 25;

const scrollColumns = (open: (id: string) => void): ListReportColumn<DemoRecord>[] =>
  URL_COLUMNS.map((c) =>
    c.id === 'code'
      ? {
          ...c,
          cell: (r: DemoRecord) => (
            <button
              type="button"
              onClick={() => open(r.id)}
              style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline', color: 'inherit' }}
            >
              {r.code}
            </button>
          ),
        }
      : c,
  );

/** The "list page": mounts with no data and gets it after `loadDelayMs`, like a route that fetches on entry. */
function ScrollRestorationList({
  loadDelayMs,
  history,
  paginated,
  onOpen,
  onPageChange,
}: {
  loadDelayMs: number;
  history: 'replace' | 'push';
  paginated: boolean;
  onOpen: (recordId: string) => void;
  onPageChange: (page: number) => void;
}) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLoaded(true), loadDelayMs);
    return () => clearTimeout(timer);
  }, [loadDelayMs]);
  const url = useListReportUrlState({ filters: URL_FILTERS, sortableColumnIds: URL_SORTABLE, history, paginated });
  const columns = useMemo(() => scrollColumns(onOpen), [onOpen]);
  // Paginated, the list is a server's: one page of the filtered, searched and sorted records (`servePage`).
  const [result, setResult] = useState<{ query: ListReportQuery; page: ServerPage } | null>(null);
  const table = useListReport<DemoRecord>({
    rows: !loaded ? NO_RECORDS : paginated ? (result?.page.rows ?? NO_RECORDS) : URL_ROWS,
    columns,
    getRowId: (r) => r.id,
    filters: URL_FILTERS,
    ...url,
    manualPagination: paginated,
    pageSize: paginated ? SCROLL_PAGE_SIZE : undefined,
    rowCount: paginated ? result?.page.rowCount : undefined,
    onPageChange: paginated
      ? (page) => {
          url.onPageChange?.(page);
          onPageChange(page);
        }
      : undefined,
  });
  const { query } = table;
  useEffect(() => {
    if (paginated && loaded) setResult({ query, page: servePage(query, URL_ROWS, true) });
  }, [paginated, loaded, query]);
  const ready = loaded && (!paginated || result?.query === query);
  // Restored once the rows of the page are on screen, not on the empty table before the first answer.
  const scroll = useListReportScrollRestoration({ ready });
  // Paginated, the report renders its own pagination row under the table.
  return (
    <ListReport
      title="Records"
      table={table}
      status={ready ? 'ready' : 'loading'}
      labels={URL_LABELS}
      filtersLabel="Filters"
      searchLabel="Search"
      scrollerRef={scroll.ref}
    />
  );
}

const readView = (): string | null =>
  typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('view');

function ScrollRestorationDemo({ loadDelayMs, history, paginated, onOpenDetail, onCancel, onPageChange }: ScrollRestorationArgs) {
  const [detail, setDetail] = useState(() => readView() === 'detail');
  useEffect(() => {
    const onPop = () => setDetail(readView() === 'detail');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const open = useMemo(
    () => (recordId: string) => {
      const params = new URLSearchParams(window.location.search);
      params.set('view', 'detail');
      const url = `${window.location.pathname}?${params.toString()}${window.location.hash}`;
      window.history.pushState(window.history.state, '', url);
      setDetail(true);
      onOpenDetail(recordId);
    },
    [onOpenDetail],
  );
  return (
    <div style={PAGE}>
      {detail ? (
        <div>
          <p style={{ marginTop: 0 }}>Record detail (a page of its own: the list is unmounted).</p>
          <Button
            variant="secondary"
            onClick={() => {
              onCancel();
              window.history.back();
            }}
          >
            Cancel
          </Button>
        </div>
      ) : (
        <div style={{ width: 1100, maxWidth: '100%', height: 'min(400px, calc(100dvh - 104px))' }}>
          <ScrollRestorationList
            loadDelayMs={loadDelayMs}
            history={history}
            paginated={paginated}
            onOpen={open}
            onPageChange={onPageChange}
          />
        </div>
      )}
    </div>
  );
}

/**
 * `useListReportScrollRestoration` with `useListReportUrlState`: the list and a record "detail" are two
 * pages of a mini-router (the detail is pushed to the history, so Cancel and the browser's Back both
 * return). Going to the detail unmounts the list; coming back mounts it with no data and, `loadDelayMs`
 * later, with the data: only then is the table's container scrolled where it was, with the same pill
 * selected. Another pill (another URL) starts at the top. The position lives in `sessionStorage`, never in the URL.
 * With `paginated` the list is server-side (`manualPagination`, 25 records per page) and the page is in the URL too
 * (`paginated` of `useListReportUrlState`): open a record of page 3, come back, and page 3 is shown at the same
 * position (the page is part of the scroll key); a pill, search or sort gesture writes the URL once, page reset included.
 * Controls: the load delay (a range), how the gestures write the URL (`history`) and the server-side pages (`paginated`).
 * The play function picks "Pending", scrolls the table, opens a record, presses Cancel, waits for the data
 * and checks the scroll position and the pill.
 */
export const ScrollRestoration: StoryObj<ScrollRestorationArgs> = {
  parameters: { docsLazyHeight: 'min(432px, 100dvh - 72px)' },
  argTypes: {
    loadDelayMs: {
      control: { type: 'range', min: 0, max: 2000, step: 100 },
      description: 'Time the list takes to get its data after (re)mounting, in ms',
    },
    history: {
      control: 'radio',
      options: ['replace', 'push'],
      description: '`history` of `useListReportUrlState`: how a pill writes the URL',
    },
    paginated: {
      control: 'boolean',
      description: 'Server-side pages (`manualPagination`) with the page in the URL (`paginated` of `useListReportUrlState`)',
    },
    onOpenDetail: { control: false },
    onCancel: { control: false },
    onPageChange: { control: false },
    ...{ status: HIDDEN, dataset: HIDDEN, searchCommitDelay: HIDDEN, firstSortDirection: HIDDEN, containerWidth: HIDDEN, onRetry: HIDDEN },
  },
  args: { loadDelayMs: 400, history: 'replace', paginated: false, onOpenDetail: fn(), onCancel: fn(), onPageChange: fn() },
  render: (args) => <ScrollRestorationDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const win = canvasElement.ownerDocument.defaultView;
    if (!win) throw new Error('ScrollRestoration: no window');
    // Start clean: no report parameters, the list page, nothing stored by an earlier run.
    for (const key of Object.keys(win.sessionStorage)) {
      if (key.startsWith('rop:list-report-scroll:')) win.sessionStorage.removeItem(key);
    }
    win.history.replaceState(win.history.state, '', win.location.pathname);
    win.dispatchEvent(new PopStateEvent('popstate', { state: win.history.state }));

    const scroller = () => canvas.getByRole('table', { name: 'Records' }).parentElement as HTMLElement;
    await waitFor(() => expect(canvas.getAllByRole('row').length).toBeGreaterThan(10));
    await pickFilter(canvas, 'Pending');
    await waitFor(() => expect(filterPill(canvas, 'Pending')).toBeChecked());

    scroller().scrollTop = 600;
    await waitFor(() => expect(scroller().scrollTop).toBe(600));
    // The position is stored (throttled); then the user opens a record and the list unmounts.
    const storedKey = `rop:list-report-scroll:#${win.location.pathname}?filter=pending`;
    await waitFor(() => expect(win.sessionStorage.getItem(storedKey)).not.toBeNull(), { timeout: 3000 });
    const windowScroll = win.scrollY;
    await userEvent.click(canvas.getAllByRole('button', { name: /^REC-/ })[0]!);
    await expect(args.onOpenDetail).toHaveBeenCalledOnce();
    await expect(canvas.queryByRole('table')).toBeNull();

    await userEvent.click(canvas.getByRole('button', { name: 'Cancel' }));
    await expect(args.onCancel).toHaveBeenCalledOnce();
    // First the loading state (the skeleton is not scrolled), then the data and the saved position, with the same pill.
    await waitFor(() => expect(filterPill(canvas, 'Pending')).toBeChecked());
    await waitFor(() => expect(scroller()).toHaveAttribute('aria-busy', 'true'));
    await expect(scroller().scrollTop).toBe(0);
    await waitFor(() => expect(Math.abs(scroller().scrollTop - 600)).toBeLessThanOrEqual(1), { timeout: 5000 });
    await expect(filterPill(canvas, 'Pending')).toBeChecked();
    await expect(win.scrollY).toBe(windowScroll);
  },
};

/** Fixture of the e2e suite: `ScrollRestoration` without the play function. */
export const ScrollRestorationNoPlay: StoryObj<ScrollRestorationArgs> = {
  ...ScrollRestoration,
  tags: ['internal'],
  play: undefined,
};

// --- Selection -----------------------------------------------------------------------------------

const SELECTION_ROWS = makeRecords(200);
// The scenario of the play function and of the "some" preset: the first pending record and the first two
// that are not pending, in the input order. On the "Pending" pill two of the three are hidden.
const FIRST_OPEN = SELECTION_ROWS.find((r) => r.status === 'pending')!;
const FIRST_TWO_OTHERS = SELECTION_ROWS.filter((r) => r.status !== 'pending').slice(0, 2);
const SCENARIO = [FIRST_OPEN, ...FIRST_TWO_OTHERS];
const OPEN_COUNT = SELECTION_ROWS.filter((r) => r.status === 'pending').length;

type Preselected = 'none' | 'some' | 'all';
const PRESELECTED: Record<Preselected, ReadonlySet<string>> = {
  none: new Set(),
  some: new Set(SCENARIO.map((r) => r.id)),
  all: new Set(SELECTION_ROWS.map((r) => r.id)),
};

interface SelectionArgs {
  selectable: boolean;
  controlled: boolean;
  preselected: Preselected;
  onSelectedIdsChange: (ids: ReadonlySet<string>) => void;
  onApprove: (numbers: string[]) => void;
  onExport: (numbers: string[]) => void;
  /** Fixture: not in Controls. */
  defaultFilter?: string;
  /** Whether the selection bar gets bulk actions. Default true. */
  withBulkActions?: boolean;
  /** Replaces `labels.clearSelection` with a long text (a localized label can be much longer than the default). */
  longClearLabel?: boolean;
  /** Width of the demo container (px). Default 1100. */
  containerWidth?: number;
}

function SelectionReport({
  selectable,
  controlled,
  preselected,
  onSelectedIdsChange,
  onApprove,
  onExport,
  defaultFilter,
  withBulkActions = true,
  longClearLabel = false,
  containerWidth = 1100,
}: SelectionArgs) {
  // Controlled: the parent owns the set and applies what the hook reports (a new Set every time).
  const [parentIds, setParentIds] = useState<ReadonlySet<string>>(PRESELECTED[preselected]);
  const table = useListReport<DemoRecord>({
    rows: SELECTION_ROWS,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: URL_FILTERS,
    defaultFilter,
    selectable,
    defaultSelectedIds: controlled ? undefined : PRESELECTED[preselected],
    selectedIds: controlled ? parentIds : undefined,
    onSelectedIdsChange: (ids) => {
      if (controlled) setParentIds(ids);
      onSelectedIdsChange(ids);
    },
  });
  const numbers = () => table.selection.getSelectedRows().map((r) => r.code);
  return (
    <div style={PAGE}>
      {controlled ? (
        <p style={{ margin: 0, fontSize: 14 }}>
          Parent state: <output data-testid="parent-state">{parentIds.size} ids</output>
        </p>
      ) : null}
      <div style={{ width: containerWidth, maxWidth: '100%', height: 'min(600px, calc(100dvh - 104px))' }}>
        <ListReport
          title="Records"
          table={table}
          filtersLabel="Filters"
          searchLabel="Search"
          labels={longClearLabel ? { clearSelection: 'Remove every record from the selection' } : undefined}
          bulkActions={
            withBulkActions
              ? (selection) => (
            <>
              <Button size="sm" disabled={selection.selectedResultCount === 0} onClick={() => onExport(numbers())}>
                Export
              </Button>
              <Button size="sm" variant="primary" disabled={selection.selectedResultCount === 0} onClick={() => onApprove(numbers())}>
                Approve
              </Button>
            </>
              )
              : undefined
          }
        />
      </div>
    </div>
  );
}

const SELECTION_ARG_TYPES = {
  selectable: { control: 'boolean', description: '`selectable` of `useListReport`: without it there is no checkbox column and never a selection bar' },
  controlled: { control: 'boolean', description: 'Controlled `selectedIds` (the parent state is shown above the report) or uncontrolled `defaultSelectedIds`' },
  preselected: {
    control: 'select',
    options: ['none', 'some', 'all'],
    description: 'Initial selection: none, three records (one pending, two not) or all 200',
  },
  onSelectedIdsChange: { control: false },
  onApprove: { control: false },
  onExport: { control: false },
  defaultFilter: HIDDEN,
  longClearLabel: HIDDEN,
  ...{ status: HIDDEN, dataset: HIDDEN, searchCommitDelay: HIDDEN, firstSortDirection: HIDDEN, containerWidth: HIDDEN, onRetry: HIDDEN },
  ...{ onSortChange: HIDDEN, onFilterChange: HIDDEN, onSearchQueryChange: HIDDEN },
} as const;

const SELECTION_ARGS: SelectionArgs = {
  selectable: true,
  controlled: false,
  preselected: 'none',
  onSelectedIdsChange: fn(),
  onApprove: fn(),
  onExport: fn(),
};

const selectionBar = (canvas: ReturnType<typeof within>) => canvas.getByRole('group', { name: 'Selection Records' });
const noSelectionBar = async (canvas: ReturnType<typeof within>) => expect(canvas.queryByRole('group', { name: 'Selection Records' })).toBeNull();
const rowBox = (canvas: ReturnType<typeof within>, number: string) => canvas.getByRole('checkbox', { name: `Select ${number}` });
const allBox = (canvas: ReturnType<typeof within>) => canvas.getByRole('checkbox', { name: 'Select all results' }) as HTMLInputElement;

// --- Commands: the path, the row above the table, the selection below it -------------------------

interface CommandsArgs {
  breadcrumbs: boolean;
  search: boolean;
  filters: boolean;
  toolbarStart: boolean;
  actions: 'data' | 'free' | 'none';
  bulk: 'data' | 'free' | 'none';
  status: ShowcaseArgs['status'];
  /** Width of the demo container (px). */
  containerWidth: number;
  /** No parent height: the page scrolls. */
  flow: boolean;
  rowCount: number;
  onAction: (id: string) => void;
  onBulkAction: (id: string, codes: string[]) => void;
}

const COMMANDS_FILTERS = FILTERS.slice(0, 3);
const COMMANDS_ROWS = makeRecords(200);

const PATH = (
  <Breadcrumb>
    {['Home', 'Workspace', 'Inventory'].map((name) => (
      <BreadcrumbItem key={name}>
        <BreadcrumbLink href={`#${name.toLowerCase()}`} onClick={(event) => event.preventDefault()}>
          {name}
        </BreadcrumbLink>
      </BreadcrumbItem>
    ))}
    <BreadcrumbItem>
      <BreadcrumbPage>Records</BreadcrumbPage>
    </BreadcrumbItem>
  </Breadcrumb>
);

function CommandsReport({ breadcrumbs, search, filters, toolbarStart, actions, bulk, status, containerWidth, flow, rowCount, onAction, onBulkAction }: CommandsArgs) {
  const rows = useMemo(() => COMMANDS_ROWS.slice(0, rowCount), [rowCount]);
  const table = useListReport<DemoRecord>({
    rows: status === 'loading' ? [] : rows,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: filters ? COMMANDS_FILTERS : undefined,
    selectable: true,
    searchCommitDelay: 0,
  });
  const [confirm, confirmDialog] = useConfirmDialog();
  const action = (id: string, label: string, rest?: Partial<ActionBarAction>): ActionBarAction => ({ id, label, onSelect: () => onAction(id), ...rest });
  return (
    <div style={{ boxSizing: 'border-box', padding: 16, fontFamily: 'var(--font-rop-sans)' }}>
      <div style={{ width: containerWidth, maxWidth: '100%', height: flow ? undefined : 'calc(100dvh - 32px)' }}>
        <ListReport
          title="Records"
          breadcrumbs={breadcrumbs ? PATH : undefined}
          table={table}
          status={status}
          showSearch={search}
          toolbarStart={toolbarStart ? <Button>View: due this month</Button> : undefined}
          actions={actions === 'free' ? [<Button key="export">Export</Button>, <Button key="new" variant="primary">New record</Button>] : undefined}
          actionItems={
            actions === 'data'
              ? [
                  action('new', 'New record', { emphasis: 'primary' }),
                  action('import', 'Import'),
                  action('export', 'Export'),
                  action('print', 'Print'),
                  action('delete-all', 'Delete all…', { tone: 'danger' }),
                ]
              : undefined
          }
          bulkActions={
            bulk === 'free'
              ? (selection) => [
                  <Button key="archive" onClick={selection.clearSelection}>
                    Archive
                  </Button>,
                  <Button key="approve" variant="primary">
                    Approve
                  </Button>,
                ]
              : undefined
          }
          bulkActionItems={(selection) => {
            if (bulk !== 'data') return [];
            const item = (id: string, label: string, rest?: Partial<ActionBarAction>): ActionBarAction => ({
              id,
              label,
              disabledReason: selection.selectedResultCount === 0 ? 'Every selected record is hidden by the filters' : undefined,
              onSelect: () => onBulkAction(id, selection.getSelectedRows().map((r) => r.code)),
              ...rest,
            });
            return [
              item('approve', 'Approve', { emphasis: 'primary' }),
              item('assign', 'Assign'),
              item('archive', 'Archive', {
                onSelect: () => {
                  onBulkAction('archive', selection.getSelectedRows().map((r) => r.code));
                  selection.clearSelection();
                },
              }),
              item('delete', 'Delete…', {
                tone: 'danger',
                onSelect: async () => {
                  const codes = selection.getSelectedRows().map((r) => r.code);
                  if (!(await confirm({ title: 'Delete the selected records?', confirmLabel: 'Delete', tone: 'danger' }))) return;
                  onBulkAction('delete', codes);
                  selection.clearSelection();
                },
              }),
            ];
          }}
        />
        {confirmDialog}
      </div>
    </div>
  );
}

/**
 * Everything at once: a path (`breadcrumbs`), the row of commands (the search, then the pills, and the actions at the
 * end) right above the table, the selection below it. The actions are data (`actionItems`, `bulkActionItems`): the ones
 * that do not fit go into "Actions", above the table, and "More", below it. With less than 768px for the report
 * (Control `containerWidth`) the pills are in a panel, opened from the bottom by the "Filters" button; with less than
 * 640px there are three rows: the path, the search with that button, the actions.
 *
 * The play function narrows the list ("n of 200" comes below the table), selects a record (the bar takes its place, the
 * row of commands does not move), approves it, then clears the selection (the focus goes to "Select all results").
 */
export const Commands: StoryObj<CommandsArgs> = {
  tags: ['visual'],
  parameters: { docsLazyHeight: '100dvh' },
  argTypes: {
    breadcrumbs: { control: 'boolean', description: 'A path in the place of the title.' },
    search: { control: 'boolean', description: '`showSearch`.' },
    filters: { control: 'boolean', description: 'Three pills (`filters` of `useListReport`).' },
    toolbarStart: { control: 'boolean', description: 'A button of your own in the place of the search and of the pills.' },
    actions: { control: 'radio', options: ['data', 'free', 'none'], description: 'Five actions as data (`actionItems`), two free buttons (`actions`), or none.' },
    bulk: { control: 'radio', options: ['data', 'free', 'none'], description: 'The actions on the selection: four as data (`bulkActionItems`), two free buttons (`bulkActions`), or none.' },
    containerWidth: { control: { type: 'range', min: 320, max: 1280, step: 10 }, description: 'Width of the demo container (px).' },
    flow: { control: 'boolean', description: 'The report has no height of its own: the page scrolls, and the selection bar sticks to the bottom of the screen.' },
    rowCount: { control: 'select', options: [0, 3, 200], description: 'How many records there are.' },
    onAction: { control: false },
    onBulkAction: { control: false },
    ...{ dataset: HIDDEN, searchCommitDelay: HIDDEN, firstSortDirection: HIDDEN, onRetry: HIDDEN, locale: HIDDEN },
    ...{ onSortChange: HIDDEN, onFilterChange: HIDDEN, onSearchQueryChange: HIDDEN },
  },
  args: {
    breadcrumbs: true,
    search: true,
    filters: true,
    toolbarStart: false,
    actions: 'data',
    bulk: 'data',
    status: 'ready',
    containerWidth: 1280,
    flow: false,
    rowCount: 200,
    onAction: fn(),
    onBulkAction: fn(),
  },
  render: (args) => <CommandsReport {...args} />,
  play: async ({ args, canvasElement }) => {
    // Written for the default configuration.
    if (!args.search || args.toolbarStart || args.bulk !== 'data' || args.rowCount !== 200 || args.status !== 'ready') return;
    const canvas = within(canvasElement);
    const found = COMMANDS_ROWS.filter((r) => r.name.includes(SEARCH_WORD));
    const count = () => canvasElement.querySelector('[data-rop-count]');
    const bar = () => canvas.queryByRole('group', { name: 'Selection Records' });
    const box = canvas.getByRole('searchbox', { name: 'Search' });
    const table = canvas.getByRole('table', { name: 'Records' });
    await expect(canvas.getByRole('heading', { name: 'Records' })).toBeInTheDocument();
    await expect(count()).toBeNull();
    await expect(bar()).toBeNull();

    await userEvent.type(box, `${SEARCH_WORD}{Enter}`);
    await waitFor(() => expect(count()).toHaveTextContent(`${found.length} of 200`));
    const top = table.parentElement!.getBoundingClientRect().top;
    await userEvent.click(rowBox(canvas, found[0]!.code));
    await expect(bar()).toHaveTextContent('1 selected');
    await expect(count()).toBeNull();
    await expect(table.parentElement!.getBoundingClientRect().top).toBe(top);
    await userEvent.click(within(bar()!).getByRole('button', { name: 'Approve' }));
    await expect(args.onBulkAction).toHaveBeenLastCalledWith('approve', [found[0]!.code]);

    await userEvent.click(canvas.getByRole('button', { name: 'Clear selection' }));
    await expect(bar()).toBeNull();
    await expect(allBox(canvas)).toHaveFocus();
    await userEvent.clear(box);
    await userEvent.type(box, '{Enter}');
    await waitFor(() => expect(count()).toBeNull());
  },
};

/** Fixture of the e2e suite: `Commands` without the play function. */
export const CommandsNoPlay: StoryObj<CommandsArgs> = { ...Commands, tags: ['internal'], play: undefined };

/**
 * Multiple selection on the data (`useListReport({ selectable: true })`): a checkbox column with a tri-state
 * "Select all results" header and, with a selection, a bar below the table (which gives it its room from the bottom:
 * nothing above moves), with the count, "Clear selection" and the bulk actions ("Approve", "Export", disabled when
 * every selected row is hidden; they receive only the selected rows the user can see). Ids hidden by a pill stay selected:
 * the bar says how many. Controls: `selectable`, `controlled` (the parent's set is shown above) and the
 * initial selection; `onSelectedIdsChange` and the bulk actions show up in Actions.
 * The play function selects three records, picks "Pending" (one left visible, two hidden; the header is
 * indeterminate), approves (Actions gets only the visible record), goes back to "All" (the three are
 * still selected), selects all, then clears the selection and checks that the bar is gone and the focus is on the header checkbox.
 */
export const Selection: StoryObj<SelectionArgs> = {
  // The first story of the page after the example and the Playground (#723): data, a selection, a bulk action.
  tags: ['happy-path'],
  argTypes: SELECTION_ARG_TYPES,
  args: SELECTION_ARGS,
  render: (args) => <SelectionReport key={`${String(args.controlled)}-${args.preselected}`} {...args} />,
  play: async ({ args, canvasElement }) => {
    // Written for the default configuration (selectable, nothing preselected).
    if (!args.selectable || args.preselected !== 'none') return;
    const canvas = within(canvasElement);
    await noSelectionBar(canvas);
    for (const row of SCENARIO) await userEvent.click(rowBox(canvas, row.code));
    await expect(selectionBar(canvas)).toHaveTextContent('3 selected');
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(3);
    await expect(allBox(canvas).indeterminate).toBe(true);

    await pickFilter(canvas, 'Pending');
    await expect(selectionBar(canvas)).toHaveTextContent('1 selected (2 hidden by filters)');
    await expect(allBox(canvas).indeterminate).toBe(OPEN_COUNT > 1);
    await userEvent.click(canvas.getByRole('button', { name: 'Approve' }));
    await expect(args.onApprove).toHaveBeenLastCalledWith([FIRST_OPEN.code]);

    await pickFilter(canvas, 'All');
    for (const row of SCENARIO) await expect(rowBox(canvas, row.code)).toBeChecked();
    await userEvent.click(allBox(canvas));
    await expect(allBox(canvas)).toBeChecked();
    await expect(selectionBar(canvas)).toHaveTextContent('200 selected');

    await userEvent.click(canvas.getByRole('button', { name: 'Clear selection' }));
    await noSelectionBar(canvas);
    await expect(allBox(canvas)).not.toBeChecked();
    await expect(allBox(canvas)).toHaveFocus();
    await expect(canvas.queryByRole('button', { name: 'Approve' })).toBeNull();
  },
};

/**
 * `Selection` without bulk actions: below 640px the count and "Clear selection" share one line, and the
 * bar keeps the same box while the number changes. The `withBulkActions` Control adds the bulk actions back (two
 * lines below 640px, as before); `containerWidth` narrows the demo container. The play function selects
 * three records, checks the count and that the bar did not move nor move the first row, then clears and checks that the focus is on the header checkbox.
 */
export const SelectionWithoutBulkActions: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['visual', 'edge-case'],
  argTypes: {
    ...SELECTION_ARG_TYPES,
    withBulkActions: { control: 'boolean', description: 'Pass `bulkActions` to the frame (Approve, Export)' },
    longClearLabel: { control: 'boolean', description: 'A long `labels.clearSelection`: the bar wraps to two lines instead of squeezing the count' },
    containerWidth: { control: { type: 'range', min: 320, max: 1280, step: 10 }, description: 'Width of the demo container (px)' },
  },
  args: { ...SELECTION_ARGS, withBulkActions: false, longClearLabel: false, containerWidth: 1100 },
  play: async ({ args, canvasElement }) => {
    if (!args.selectable || args.preselected !== 'none') return;
    const canvas = within(canvasElement);
    await noSelectionBar(canvas);
    const top = () => allBox(canvas).getBoundingClientRect().y;
    const topBefore = top();
    await userEvent.click(rowBox(canvas, SCENARIO[0]!.code));
    await expect(selectionBar(canvas)).toHaveTextContent('1 selected');
    const before = selectionBar(canvas).getBoundingClientRect();
    for (const row of SCENARIO.slice(1)) await userEvent.click(rowBox(canvas, row.code));
    await expect(Math.abs(top() - topBefore)).toBeLessThanOrEqual(0.5);
    await expect(selectionBar(canvas)).toHaveTextContent('3 selected');
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(3);
    const clear = canvas.getByRole('button', { name: 'Clear selection' });
    await expect(clear).toBeVisible();
    const after = selectionBar(canvas).getBoundingClientRect();
    await expect(Math.abs(after.height - before.height)).toBeLessThanOrEqual(0.5);
    await expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.5);
    await expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(0.5);
    await expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(0.5);
    // The count is never squeezed under its minimum, whatever the width or the text size.
    const countEl = canvasElement.querySelector<HTMLElement>('[data-rop-selection-count]')!;
    const minWidth = parseFloat(getComputedStyle(countEl).minWidth);
    await expect(minWidth).toBeGreaterThan(0);
    await expect(countEl.getBoundingClientRect().width).toBeGreaterThanOrEqual(minWidth - 0.5);
    await userEvent.click(clear);
    await noSelectionBar(canvas);
    await expect(allBox(canvas)).toHaveFocus();
  },
};

/** Fixture of the e2e suite: `SelectionWithoutBulkActions` without the play function. */
export const SelectionWithoutBulkActionsNoPlay: StoryObj<SelectionArgs> = {
  ...SelectionWithoutBulkActions,
  tags: ['internal', 'edge-case'],
  play: undefined,
};

/** Fixture of the e2e suite: `Selection` without the play function. */
export const SelectionNoPlay: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['internal'],
  play: undefined,
};

/** Selectable, nothing selected: no bar. */
export const SelectionNone: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['visual', 'edge-case'],
  parameters: NO_CONTROLS,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await noSelectionBar(canvas);
    await expect(allBox(canvas)).not.toBeChecked();
  },
};

/** Three records selected: the header checkbox is indeterminate, the rows are tinted. */
export const SelectionSome: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['visual', 'edge-case'],
  parameters: NO_CONTROLS,
  args: { ...SELECTION_ARGS, preselected: 'some' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(selectionBar(canvas)).toHaveTextContent('3 selected');
    await expect(allBox(canvas).indeterminate).toBe(true);
  },
};

/** Every record selected. */
export const SelectionAll: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['visual', 'edge-case'],
  parameters: NO_CONTROLS,
  args: { ...SELECTION_ARGS, preselected: 'all' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(selectionBar(canvas)).toHaveTextContent('200 selected');
    await expect(allBox(canvas)).toBeChecked();
  },
};

/** `color-mix(in srgb, <base> <percent>%, white)` in 8-bit channels (what the primary tints are). */
function tint(base: [number, number, number], percent: number): number[] {
  return base.map((c) => Math.round((c * percent) / 100 + (255 * (100 - percent)) / 100));
}

/** A computed colour as 8-bit channels, whatever serialization the browser uses (rgb() or color(srgb ...)). */
function channels(el: Element): number[] {
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.fillStyle = getComputedStyle(el).backgroundColor;
  ctx.fillRect(0, 0, 1, 1);
  return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
}

const near = (actual: number[], expected: number[]) => actual.every((c, i) => Math.abs(c - expected[i]!) <= 1);
const SCOPED_VIOLET: [number, number, number] = [107, 63, 160]; // #6b3fa0
const DEFAULT_BLUE: [number, number, number] = [10, 110, 209]; // #0a6ed1

/**
 * Only `--color-rop-primary` is redeclared on a wrapper (Violet, `#6b3fa0`) and the selection follows it:
 * the selected rows are tinted with 8% of the violet (16% when hovered or pressed), not with the default blue. The tint tokens are computed where they are used, so they stay unset on
 * the wrapper. Same three preselected records as "Selection some".
 * The play function checks that the tinted rows are violet (and not the default blue family), that an
 * unselected row is not tinted and that a row follows its checkbox off and on. A script cannot trigger the CSS
 * `:hover`/`:active`: the hover and pressed colours are proved with a real mouse in
 * `e2e/list-report-scoped-primary.spec.ts`.
 */
export const SelectionScopedPrimary: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['edge-case'],
  parameters: NO_CONTROLS,
  args: { ...SELECTION_ARGS, preselected: 'some' },
  decorators: [
    // Called, not rendered as `<Story />`: on the Docs page this div waits for `docsLazyMount`, and "Show code" needs the
    // story function called at once.
    (Story) => (
      <div data-testid="violet-scope" style={{ '--color-rop-primary': '#6b3fa0' } as CSSProperties}>
        {Story()}
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const scope = getComputedStyle(canvas.getByTestId('violet-scope'));
    await expect(scope.getPropertyValue('--color-rop-primary')).toBe('#6b3fa0');
    for (const token of ['primary-subtle', 'primary-subtle-hover', 'primary-muted']) {
      await expect(scope.getPropertyValue(`--color-rop-${token}`)).toBe('');
    }

    const row = (number: string) => rowBox(canvas, number).closest('tr')!;
    const selected = row(FIRST_OPEN.code);
    await expect(selected).toHaveAttribute('data-selected');
    await expect(near(channels(selected), tint(SCOPED_VIOLET, 8))).toBe(true);
    await expect(near(channels(selected), tint(DEFAULT_BLUE, 8))).toBe(false);

    const other = SELECTION_ROWS.find((r) => !SCENARIO.includes(r))!;
    await expect(row(other.code)).not.toHaveAttribute('data-selected');
    await expect(near(channels(row(other.code)), tint(SCOPED_VIOLET, 8))).toBe(false);

    await userEvent.click(rowBox(canvas, FIRST_OPEN.code));
    await expect(selected).not.toHaveAttribute('data-selected');
    await expect(near(channels(selected), tint(SCOPED_VIOLET, 8))).toBe(false);
    await userEvent.click(rowBox(canvas, FIRST_OPEN.code));
    await expect(near(channels(selected), tint(SCOPED_VIOLET, 8))).toBe(true);
  },
};

/** Fixture of the e2e suite: `SelectionScopedPrimary` without the play function. */
export const SelectionScopedPrimaryNoPlay: StoryObj<SelectionArgs> = {
  ...SelectionScopedPrimary,
  tags: ['internal', 'edge-case'],
  play: undefined,
};

/** The same three records on the "Pending" pill: one visible, two hidden by the filter. */
export const SelectionHiddenByFilter: StoryObj<SelectionArgs> = {
  ...Selection,
  tags: ['visual', 'edge-case'],
  parameters: NO_CONTROLS,
  args: { ...SELECTION_ARGS, preselected: 'some', defaultFilter: 'pending' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(selectionBar(canvas)).toHaveTextContent('1 selected (2 hidden by filters)');
  },
};

// --- Selection recipe: delete the selected rows ---

interface DeleteRecipeArgs {
  onDelete: (numbers: string[]) => void;
  onSelectedIdsChange: (ids: ReadonlySet<string>) => void;
}

function DeleteRecipe({ onDelete, onSelectedIdsChange }: DeleteRecipeArgs) {
  const [rows, setRows] = useState<readonly DemoRecord[]>(() => makeRecords(20));
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const table = useListReport<DemoRecord>({
    rows,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: URL_FILTERS,
    selectable: true,
    selectedIds,
    onSelectedIdsChange: (ids) => {
      setSelectedIds(ids);
      onSelectedIdsChange(ids);
    },
  });
  // Delete only what the user sees selected; then drop those ids from the selection: the hook never
  // prunes ids that left the data (that would be a change nobody asked for), the consumer does.
  const remove = () => {
    const gone = table.selection.getSelectedRows();
    const goneIds = new Set(gone.map((r) => r.id));
    setRows((current) => current.filter((r) => !goneIds.has(r.id)));
    setSelectedIds((current) => new Set([...current].filter((id) => !goneIds.has(id))));
    onDelete(gone.map((r) => r.code));
  };
  return (
    <div style={PAGE}>
      <div style={{ width: 1100, maxWidth: '100%', height: 'min(600px, calc(100dvh - 104px))' }}>
        <ListReport
          title="Records"
          table={table}
          filtersLabel="Filters"
          searchLabel="Search"
          bulkActions={(selection) => (
            <Button size="sm" variant="danger" disabled={selection.selectedResultCount === 0} onClick={remove}>
              Delete
            </Button>
          )}
        />
      </div>
    </div>
  );
}

/**
 * Recipe: a "Delete" bulk action. It deletes `selection.getSelectedRows()` (only the selected rows that are
 * visible) and removes those ids from its own controlled `selectedIds`: the hook keeps ids that left the
 * data, so the consumer that deletes rows updates the selection itself. Ids hidden by a pill stay selected.
 * The play function selects two records, deletes them and checks that 18 are left, that nothing is selected and
 * that the focus is on the header checkbox (the button that had it left with the bar).
 */
export const SelectionDeleteRecipe: StoryObj<DeleteRecipeArgs> = {
  argTypes: {
    onDelete: { control: false },
    onSelectedIdsChange: { control: false },
    ...{ status: HIDDEN, dataset: HIDDEN, searchCommitDelay: HIDDEN, firstSortDirection: HIDDEN, containerWidth: HIDDEN, onRetry: HIDDEN },
    ...{ onSortChange: HIDDEN, onFilterChange: HIDDEN, onSearchQueryChange: HIDDEN },
  },
  args: { onDelete: fn(), onSelectedIdsChange: fn() },
  render: (args) => <DeleteRecipe {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const [first, second] = makeRecords(20);
    await userEvent.click(rowBox(canvas, first!.code));
    await userEvent.click(rowBox(canvas, second!.code));
    await expect(selectionBar(canvas)).toHaveTextContent('2 selected');
    await userEvent.click(canvas.getByRole('button', { name: 'Delete' }));
    await expect(args.onDelete).toHaveBeenCalledWith([first!.code, second!.code]);
    await expect(bodyRows(canvas)).toHaveLength(18);
    await expect(canvas.queryByRole('checkbox', { name: `Select ${first!.code}` })).toBeNull();
    await noSelectionBar(canvas);
    await expect(canvas.queryByRole('button', { name: 'Delete' })).toBeNull();
    await expect(allBox(canvas)).toHaveFocus();
  },
};

// --- Row actions ---

const ROW_ACTION_ROWS = makeRecords(20);
const THIRD_ROW = ROW_ACTION_ROWS[2]!;
const FIRST_ARCHIVED = ROW_ACTION_ROWS.find((r) => r.status === 'archived')!;

type DisabledFor = DemoRecord['status'] | 'none';

// A trash can on the 24x24 grid of the library's icons (stroke, current colour).
const trashIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
  </svg>
);

// Width of the box around the report: `wide` is well above the 40rem of the inline actions (on a
// viewport narrower than that the box is capped to it), `narrow` is a 30rem panel, below them.
const ROW_ACTIONS_CONTAINER_WIDTH = { wide: 1100, narrow: 480 } as const;
// Height of the box around the report: the page, less its frame, up to 600px.
const ROW_ACTIONS_HEIGHT = 'min(600px, calc(100dvh - 104px))';

interface RowActionsArgs {
  /** Status of the records whose "Delete" is disabled. */
  disabledFor: DisabledFor;
  /** The `disabledReason` of that "Delete" (blank: plainly `disabled`). */
  disabledReason: string;
  /** Tone of the "Delete" action. */
  deleteTone: 'danger' | 'default';
  /** Whether "Delete" has an `icon` (only actions with one can be inline). */
  deleteIcon: boolean;
  /** Label of the "Duplicate" action. */
  duplicateLabel: string;
  selectable: boolean;
  /** `rowActionsInline` of the report. */
  rowActionsInline: number;
  containerWidth: keyof typeof ROW_ACTIONS_CONTAINER_WIDTH;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
  /** Fixture: ids selected at mount. Not in Controls. */
  preselectedIds?: readonly string[];
  /** `useListReport({ onSelectedIdsChange })`: wired by the stories that check a selection gesture. */
  onSelectedIdsChange?: (ids: ReadonlySet<string>) => void;
  /** Fixture: the records of this status have no "Delete" at all (fewer actions than the others). Not in Controls. */
  withoutDeleteFor?: DisabledFor;
  /** Fixture: `status` of the report. Not in Controls. */
  status?: 'ready' | 'loading';
}

/** How a story places the report: not args, so never in Controls. */
interface RowActionsLayout {
  /** Places the report on the page (default: a box of `containerWidth`). */
  layout?: (report: ReactNode) => ReactNode;
}

function RowActionsReport({
  disabledFor,
  disabledReason,
  deleteTone,
  deleteIcon,
  duplicateLabel,
  selectable,
  rowActionsInline,
  containerWidth,
  onDuplicate,
  onDelete,
  preselectedIds,
  withoutDeleteFor = 'none',
  status,
  onSelectedIdsChange,
  layout,
}: RowActionsArgs & RowActionsLayout) {
  const [rows, setRows] = useState<readonly DemoRecord[]>(ROW_ACTION_ROWS);
  const table = useListReport<DemoRecord>({
    rows,
    columns: URL_COLUMNS,
    getRowId: (r) => r.id,
    filters: URL_FILTERS,
    selectable,
    defaultSelectedIds: preselectedIds ? new Set(preselectedIds) : undefined,
    onSelectedIdsChange,
  });
  const [confirm, confirmDialog] = useConfirmDialog();
  // Memoized with what it reads: the rows are memoized, a stable function that read other values
  // would leave them as they were.
  const rowActions = useCallback(
    (row: DemoRecord): readonly ListReportRowAction[] => {
      const duplicate: ListReportRowAction = { id: 'duplicate', label: duplicateLabel, onSelect: () => onDuplicate(row.id) };
      if (row.status === withoutDeleteFor) return [duplicate];
      return [
        duplicate,
        {
          id: 'delete',
          label: 'Delete…',
          icon: deleteIcon ? trashIcon : undefined,
          tone: deleteTone,
          disabled: row.status === disabledFor,
          disabledReason: row.status === disabledFor && disabledReason.trim() ? disabledReason : undefined,
          // The confirmation gives the focus back to the control that was used (this row's inline button
          // or "…" button) when it closes (Cancel), or to the table once the row is deleted (Delete record).
          onSelect: async ({ returnFocusRef }) => {
            const confirmed = await confirm({
              title: `Delete record ${row.code}?`,
              description: 'The record is removed from the list. This cannot be undone.',
              confirmLabel: 'Delete record',
              returnFocusRef,
            });
            if (!confirmed) return;
            setRows((current) => current.filter((r) => r.id !== row.id));
            onDelete(row.id);
          },
        },
      ];
    },
    [confirm, deleteIcon, deleteTone, disabledFor, disabledReason, duplicateLabel, onDelete, onDuplicate, withoutDeleteFor],
  );
  const report = (
    <ListReport
      title="Records"
      table={table}
      filtersLabel="Filters"
      searchLabel="Search"
      rowActions={rowActions}
      rowActionsInline={rowActionsInline}
      status={status}
    />
  );
  return (
    <div style={PAGE}>
      {layout ? (
        layout(report)
      ) : (
        <div style={{ width: ROW_ACTIONS_CONTAINER_WIDTH[containerWidth], maxWidth: '100%', height: ROW_ACTIONS_HEIGHT }}>
          {report}
        </div>
      )}
      {confirmDialog}
    </div>
  );
}

const ROW_ACTIONS_ARG_TYPES = {
  disabledFor: {
    control: 'select',
    options: ['archived', 'pending', 'active', 'on-hold', 'none'],
    description: 'Records whose "Delete" is `disabled` (by status): shown in the menu, skipped by the arrows, never selected',
  },
  disabledReason: {
    control: 'text',
    description:
      '`disabledReason` of that "Delete": the inline tooltip reads "Delete: <reason>", the menu item shows it under its label and stays reachable with the arrows; both are described by it. Blank: plainly `disabled`',
  },
  deleteTone: { control: 'radio', options: ['danger', 'default'], description: '`tone` of the "Delete" action' },
  deleteIcon: {
    control: 'boolean',
    description: '`icon` of the "Delete" action: only actions with an icon can be inline (without one it stays in the "…" menu)',
  },
  duplicateLabel: { control: 'text', description: '`label` of the first action: a long one wraps inside the menu' },
  selectable: { control: 'boolean', description: '`selectable` of `useListReport`: a checkbox column before, the actions column after' },
  rowActionsInline: {
    control: { type: 'number', min: 0, max: 3, step: 1 },
    description:
      '`rowActionsInline`: how many actions with an icon are inline buttons when the table is at least 40rem wide (0: the "…" menu alone)',
  },
  containerWidth: {
    control: 'select',
    options: ['wide', 'narrow'],
    description:
      'Width of the box around the report: `wide` (1100px, capped to the viewport) or `narrow` (a 30rem panel). The inline actions follow the width of the table, not of the viewport: below 40rem they are in the "…" menu. Narrower than its columns, the table scrolls sideways and the actions column stays in view',
  },
  onDuplicate: { control: false },
  onDelete: { control: false },
  preselectedIds: HIDDEN,
  withoutDeleteFor: HIDDEN,
  ...{ status: HIDDEN, dataset: HIDDEN, searchCommitDelay: HIDDEN, firstSortDirection: HIDDEN, onRetry: HIDDEN },
  ...{ onSortChange: HIDDEN, onFilterChange: HIDDEN, onSearchQueryChange: HIDDEN },
} as const;

// The menu-only configuration (no inline action, no icon): the fixtures of the menu alone.
const ROW_ACTIONS_ARGS: RowActionsArgs = {
  disabledFor: 'archived',
  disabledReason: '',
  deleteTone: 'danger',
  deleteIcon: false,
  duplicateLabel: 'Duplicate',
  selectable: false,
  rowActionsInline: 0,
  containerWidth: 'wide',
  onDuplicate: fn(),
  onDelete: fn(),
};

// "Delete…" (with an icon) inline on a wide table, "Duplicate" (without one) in the "…" menu.
const ROW_ACTIONS_INLINE_ARGS: RowActionsArgs = { ...ROW_ACTIONS_ARGS, deleteIcon: true, rowActionsInline: 1 };

// Why "Delete…" is unavailable for an archived record, in the public stories.
const ARCHIVED_REASON = 'Archived records cannot be deleted';

// The first record that "Delete…" can delete (not archived), at the top of the table.
const FIRST_DELETABLE = ROW_ACTION_ROWS.find((r) => r.status !== 'archived')!;

/**
 * Per-row actions (`rowActions`): a trailing column, sticky at the end of the table. "Delete…" (danger,
 * with a trash icon, disabled for the archived records; it asks for a confirmation, then deletes the
 * row) is an inline icon button named "Delete… <number>" (`rowActionsInline={1}`) while the table is at
 * least 40rem wide, with its label as a tooltip on hover or keyboard focus; "Duplicate" (no icon) is in
 * the "…" menu named "Actions for <number>". With `containerWidth: narrow` (a 30rem panel, whatever the
 * viewport) both are in the "…" menu: the same descriptors, the same calls. Cancel on the confirmation
 * returns the focus to the control that was used, a confirmed deletion to the table. Controls: the
 * number of inline actions, the icon of "Delete" (without one it never goes inline), the status whose
 * "Delete" is disabled, its tone, `selectable` and the width of the box. `onDuplicate`/`onDelete` show
 * up in Actions with the id of the row. The play function (wide box) deletes an record from its inline
 * button, checks that click and Enter on the disabled inline button of an archived record call nothing,
 * then chooses "Duplicate" in that row's "…" menu from the keyboard and checks the focus back on it.
 */
export const RowActions: StoryObj<RowActionsArgs> = {
  name: 'Row actions',
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: { ...ROW_ACTIONS_INLINE_ARGS, disabledReason: ARCHIVED_REASON },
  render: (args) => <RowActionsReport {...args} />,
  play: async ({ args, canvasElement }) => {
    // Written for the default configuration, on a viewport where the wide box is at least 40rem.
    if (
      args.disabledFor !== 'archived' ||
      args.duplicateLabel !== 'Duplicate' ||
      args.rowActionsInline !== 1 ||
      !args.deleteIcon ||
      args.containerWidth !== 'wide' ||
      rowActionsScroller(canvasElement).clientWidth < 640
    ) {
      return;
    }
    // The menu and the dialog are in portals: query the whole document. The hidden form of each cell
    // (`display: none`) is out of the accessibility tree: one control per action and row.
    const page = within(canvasElement.ownerDocument.body);
    const inline = (number: string) => page.getByRole('button', { name: `Delete… ${number}` });
    const trigger = (number: string) => page.getByRole('button', { name: `Actions for ${number}` });

    // Inline "Delete…": the confirmation, then the call with the row's id.
    await userEvent.click(inline(FIRST_DELETABLE.code));
    const dialog = await page.findByRole('dialog', { name: `Delete record ${FIRST_DELETABLE.code}?` });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete record' }));
    await expect(args.onDelete).toHaveBeenCalledTimes(1);
    await expect(args.onDelete).toHaveBeenCalledWith(FIRST_DELETABLE.id);
    await waitFor(() => expect(page.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(page.queryByRole('button', { name: `Delete… ${FIRST_DELETABLE.code}` })).toBeNull());

    // An archived record: its inline "Delete…" is aria-disabled; click and Enter open nothing, call nothing.
    const disabled = inline(FIRST_ARCHIVED.code);
    await expect(disabled).toHaveAttribute('aria-disabled', 'true');
    if (args.disabledReason.trim()) await expect(disabled).toHaveAccessibleDescription(args.disabledReason);
    await userEvent.click(disabled);
    disabled.focus();
    await userEvent.keyboard('{Enter}');
    await expect(page.queryByRole('dialog')).toBeNull();
    await expect(args.onDelete).toHaveBeenCalledTimes(1);

    // Its "…" menu holds what is not inline: "Duplicate", chosen from the keyboard.
    trigger(FIRST_ARCHIVED.code).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(page.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    await expect(page.queryByRole('menuitem', { name: 'Delete…' })).toBeNull();
    await userEvent.keyboard('{Enter}');
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await expect(args.onDuplicate).toHaveBeenCalledWith(FIRST_ARCHIVED.id);
    await waitFor(() => expect(page.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger(FIRST_ARCHIVED.code)).toHaveFocus());
  },
};

/**
 * A row action unavailable with a reason (`disabledReason`): "Delete…" of an archived record. Where the table is at
 * least 40rem wide (desktop, tablet) it is an inline icon button, `aria-disabled`, described by the reason, that does
 * nothing; its tooltip reads "Delete: Archived records cannot be deleted" (the label's ellipsis left out) on keyboard
 * focus and on a real hover. Below that width (a phone) the same descriptor is an item of the "…" menu, with the reason under its label. The
 * play function focuses the button from the keyboard and checks its description, its tooltip and that Enter calls
 * nothing; on a narrow table it opens the menu instead and does the same on the item.
 */
export const RowActionsDisabledReason: StoryObj<RowActionsArgs> = {
  name: 'Row actions: disabled with a reason',
  tags: ['visual'],
  // The width is the page's frame, not a control.
  argTypes: { ...ROW_ACTIONS_ARG_TYPES, containerWidth: HIDDEN },
  args: { ...ROW_ACTIONS_INLINE_ARGS, disabledReason: ARCHIVED_REASON },
  // The whole width of the page's frame, not the 1100px box of the other row-action stories.
  render: (args) => <RowActionsReport {...args} layout={(report) => <div style={{ height: ROW_ACTIONS_HEIGHT }}>{report}</div>} />,
  play: async ({ args, canvasElement }) => {
    if (args.disabledFor !== 'archived' || !args.disabledReason.trim() || !args.deleteIcon || args.rowActionsInline !== 1) return;
    const page = within(canvasElement.ownerDocument.body);
    scrollRowsUnderHeader(canvasElement, FIRST_ARCHIVED.code, 4);
    if (rowActionsScroller(canvasElement).clientWidth < 640) {
      await openMenuAndCheckReason(args, page);
      return;
    }
    const inline = page.getByRole('button', { name: `Delete… ${FIRST_ARCHIVED.code}` });
    await expect(inline).toHaveAttribute('aria-disabled', 'true');
    await expect(inline).toHaveAccessibleDescription(args.disabledReason);
    // Reached from the keyboard (a key press first, so the focus is a keyboard one): its tooltip opens.
    inline.focus();
    await userEvent.tab({ shift: true });
    await userEvent.tab();
    await expect(inline).toHaveFocus();
    await expect(await page.findByRole('tooltip')).toHaveTextContent(`Delete: ${args.disabledReason}`);
    await userEvent.keyboard('{Enter}');
    await expect(page.queryByRole('dialog')).toBeNull();
    await expect(args.onDelete).not.toHaveBeenCalled();
  },
};

async function openMenuAndCheckReason(args: RowActionsArgs, page: ReturnType<typeof within>) {
  page.getByRole('button', { name: `Actions for ${FIRST_ARCHIVED.code}` }).focus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(page.getByRole('menuitem', { name: args.duplicateLabel })).toHaveFocus());
  await userEvent.keyboard('{ArrowDown}');
  const remove = page.getByRole('menuitem', { name: 'Delete…' });
  await expect(remove).toHaveFocus();
  await expect(remove).toHaveAttribute('aria-disabled', 'true');
  await expect(remove).toHaveAccessibleDescription(args.disabledReason);
  await userEvent.keyboard('{Enter}');
  await expect(page.queryByRole('dialog')).toBeNull();
  await expect(args.onDelete).not.toHaveBeenCalled();
  await expect(page.getByRole('menu')).toBeVisible();
}

/**
 * Fixture of the e2e suite: the menu alone (`rowActionsInline` 0, "Delete…" without an icon), the
 * play function of that configuration.
 */
export const RowActionsMenuOnly: StoryObj<RowActionsArgs> = {
  name: 'Row actions: menu only',
  tags: ['internal'],
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: ROW_ACTIONS_ARGS,
  render: (args) => <RowActionsReport {...args} />,
  play: async ({ args, canvasElement }) => {
    // Written for the default configuration ("Delete…" disabled for the archived records, "Duplicate").
    if (args.disabledFor !== 'archived' || args.duplicateLabel !== 'Duplicate') return;
    // The menu is in a portal: query the whole document.
    const page = within(canvasElement.ownerDocument.body);
    const trigger = (number: string) => page.getByRole('button', { name: `Actions for ${number}`, hidden: true });

    // An archived record: "Delete…" is there, disabled, and the arrows skip it.
    trigger(FIRST_ARCHIVED.code).focus();
    await userEvent.keyboard('{Enter}');
    const remove = await page.findByRole('menuitem', { name: 'Delete…' });
    await expect(remove).toHaveAttribute('aria-disabled', 'true');
    await waitFor(() => expect(page.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger(FIRST_ARCHIVED.code)).toHaveFocus());
    await expect(args.onDelete).not.toHaveBeenCalled();

    // The third row, from the keyboard: Enter opens on "Duplicate", Enter chooses it.
    trigger(THIRD_ROW.code).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(page.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    await userEvent.keyboard('{Enter}');
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await expect(args.onDuplicate).toHaveBeenCalledWith(THIRD_ROW.id);
    await waitFor(() => expect(page.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger(THIRD_ROW.code)).toHaveFocus());
  },
};

/** Fixture of the e2e suite: the menu alone (`rowActionsInline` 0, no icon), without a play function. */
export const RowActionsNoPlay: StoryObj<RowActionsArgs> = {
  ...RowActionsMenuOnly,
  name: 'Row actions (no play)',
  tags: ['internal'],
  play: undefined,
};

/** Fixture of the e2e suite: `RowActions` (one inline action) without the play function. */
export const RowActionsInlineNoPlay: StoryObj<RowActionsArgs> = {
  ...RowActions,
  name: 'Row actions: inline (no play)',
  tags: ['internal'],
  // The fixture of the `disabled`-alone behaviour: no reason (the public story has one).
  args: ROW_ACTIONS_INLINE_ARGS,
  play: undefined,
};

/**
 * Visual fixture: one inline action, wide box, `selectable` with the second record selected. The
 * inline "Delete…" of the archived records is disabled; on a mobile viewport the box is below 40rem
 * and the narrow form (the "…" alone) shows instead.
 */
export const RowActionsInlineWide: StoryObj<RowActionsArgs> = {
  name: 'Row actions: inline, wide',
  tags: ['internal', 'visual'],
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: { ...ROW_ACTIONS_INLINE_ARGS, selectable: true, preselectedIds: [ROW_ACTION_ROWS[1]!.id] },
  render: (args) => <RowActionsReport {...args} />,
};

/** Visual fixture: a selected row, the keyboard focus on one of its inline actions: its own line, none on the cell. */
export const RowActionsFocused: StoryObj<RowActionsArgs> = {
  name: 'Row actions: focus on an action',
  tags: ['internal', 'visual', 'visual-focus'],
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: { ...ROW_ACTIONS_INLINE_ARGS, selectable: true, preselectedIds: [ROW_ACTION_ROWS[1]!.id] },
  render: (args) => <RowActionsReport {...args} />,
  play: async ({ canvasElement }) => {
    const buttons = [...canvasElement.querySelectorAll<HTMLElement>('tr[data-selected] td:last-child button')];
    buttons.find((button) => button.checkVisibility())!.dataset.visualFocus = '';
  },
};

/** Visual fixture: one inline action in a 30rem box: the narrow form on every viewport. */
export const RowActionsInlineNarrow: StoryObj<RowActionsArgs> = {
  name: 'Row actions: inline, narrow',
  tags: ['internal', 'visual'],
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: { ...ROW_ACTIONS_INLINE_ARGS, containerWidth: 'narrow' },
  render: (args) => <RowActionsReport {...args} />,
};

const SECOND_ROW = ROW_ACTION_ROWS[1]!;
const rowActionsScroller = (canvasElement: HTMLElement) =>
  within(canvasElement).getByRole('table', { name: /Records/, hidden: true }).parentElement as HTMLElement;

/**
 * Visual fixture: scrolls the table so that the row `rowsAbove` rows above the one of `code` starts right under the
 * sticky header. The captured state then never has a row cut in half under the header, and the row of `code`, with
 * what opens from it, is well inside the table.
 */
function scrollRowsUnderHeader(canvasElement: HTMLElement, code: string, rowsAbove: number) {
  const scroller = rowActionsScroller(canvasElement);
  const rows = [...scroller.querySelectorAll('tbody tr')];
  const index = rows.findIndex((row) => row.textContent?.includes(code));
  const first = rows[Math.max(0, index - rowsAbove)];
  // A header cell: the cells are the sticky part (the `thead` box itself scrolls away with the rows).
  const header = scroller.querySelector('thead th');
  if (!first || !header) return;
  scroller.scrollTop += first.getBoundingClientRect().top - header.getBoundingClientRect().bottom;
}

/**
 * Visual fixture: with `selectable`, the second record selected (its sticky actions cell has the tint
 * of the row) and the table scrolled sideways by half of what it can scroll (on a narrow viewport the
 * columns pass under the sticky actions column; on a wide one there is nothing to scroll).
 */
export const RowActionsSelectedScrolled: StoryObj<RowActionsArgs> = {
  name: 'Row actions: selected row, scrolled',
  tags: ['internal', 'visual'],
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: { ...ROW_ACTIONS_ARGS, selectable: true, preselectedIds: [SECOND_ROW.id] },
  render: (args) => <RowActionsReport {...args} />,
  play: async ({ canvasElement }) => {
    const scroller = rowActionsScroller(canvasElement);
    scroller.scrollLeft = Math.round((scroller.scrollWidth - scroller.clientWidth) / 2);
    await waitFor(() => expect(scroller.scrollLeft).toBe(Math.round((scroller.scrollWidth - scroller.clientWidth) / 2)));
  },
};

/** Visual fixture: the menu of the third record open (opened from the keyboard, "Duplicate" focused). */
export const RowActionsMenuOpen: StoryObj<RowActionsArgs> = {
  name: 'Row actions: menu open',
  tags: ['internal', 'visual'],
  argTypes: ROW_ACTIONS_ARG_TYPES,
  args: ROW_ACTIONS_ARGS,
  render: (args) => <RowActionsReport {...args} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    page.getByRole('button', { name: `Actions for ${THIRD_ROW.code}` }).focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(page.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
  },
};

/**
 * Columns hidden sideways: the 30rem box is narrower than the columns, so the table scrolls inside it
 * and a shade marks each inline edge past which columns are hidden (the end one stops before the sticky
 * actions column). The play function checks the end shade alone at the start, then scrolls the table
 * just enough to bring the first row's checkbox under the start shade: the point under the shade is
 * still the checkbox (the shade takes no pointer event), a click selects the row and
 * `onSelectedIdsChange` reports it. Controls: those of the row actions (`containerWidth: wide` shows
 * every column on a wide viewport, and then no shade).
 */
export const ColumnsHiddenSideways: StoryObj<RowActionsArgs> = {
  name: 'Columns hidden sideways',
  tags: ['visual', 'edge-case'],
  argTypes: { ...ROW_ACTIONS_ARG_TYPES, onSelectedIdsChange: { control: false } },
  args: { ...ROW_ACTIONS_ARGS, selectable: true, containerWidth: 'narrow', onSelectedIdsChange: fn() },
  render: (args) => <RowActionsReport {...args} />,
  play: async ({ args, canvasElement }) => {
    // Written for the default configuration: a narrow box, a selection column.
    if (args.containerWidth !== 'narrow' || !args.selectable) return;
    const scroller = rowActionsScroller(canvasElement);
    const shade = (edge: 'start' | 'end') => scroller.querySelector(`[data-rop-overflow-edge="${edge}"]`) as HTMLElement;
    await waitFor(() => expect(scroller).toHaveAttribute('data-rop-overflow-end'));
    await expect(scroller).not.toHaveAttribute('data-rop-overflow-start');
    await waitFor(() => expect(getComputedStyle(shade('end')).opacity).toBe('1'));
    await expect(getComputedStyle(shade('start')).visibility).toBe('hidden');

    // The first row's checkbox, its centre 4px from the start edge (the right one in rtl, where
    // `scrollLeft` is negative): under the start shade.
    const box = within(scroller).getAllByRole('checkbox')[1]!;
    const row = box.closest('tr')!;
    const rtl = getComputedStyle(scroller).direction === 'rtl';
    const centreX = () => box.getBoundingClientRect().left + box.getBoundingClientRect().width / 2;
    const fromStart = rtl ? scroller.getBoundingClientRect().right - centreX() : centreX() - scroller.getBoundingClientRect().left;
    scroller.scrollLeft = (rtl ? -1 : 1) * Math.round(fromStart - 4);
    await waitFor(() => expect(scroller).toHaveAttribute('data-rop-overflow-start'));
    await waitFor(() => expect(getComputedStyle(shade('start')).opacity).toBe('1'));
    const shadeBox = shade('start').getBoundingClientRect();
    const x = centreX();
    const y = box.getBoundingClientRect().top + box.getBoundingClientRect().height / 2;
    await expect(x).toBeGreaterThanOrEqual(shadeBox.left);
    await expect(x).toBeLessThanOrEqual(shadeBox.right);
    const hit = canvasElement.ownerDocument.elementFromPoint(x, y);
    await expect(hit === box || box.contains(hit)).toBe(true);

    await userEvent.click(box);
    await expect(box).toBeChecked();
    await expect(row).toHaveAttribute('data-selected');
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(1);
  },
};

/**
 * `ColumnsHiddenSideways` inside a `dir="rtl"` wrapper (the document language stays English): the
 * columns start on the right, the end shade is on the left, and each gradient is darkest on the
 * scroller's outer edge. The same play function, in the mirrored direction.
 */
export const ColumnsHiddenSidewaysRtl: StoryObj<RowActionsArgs> = {
  ...ColumnsHiddenSideways,
  name: 'Columns hidden sideways (rtl)',
  tags: ['visual', 'edge-case'],
  render: (args) => (
    <div dir="rtl">
      <RowActionsReport {...args} />
    </div>
  ),
};

/** An app's direction switch: a toggle button above a wrapper whose `dir` it sets. */
function DirectionSwitch({ children }: { children: ReactNode }) {
  const [rtl, setRtl] = useState(false);
  return (
    <>
      <Button variant="secondary" aria-pressed={rtl} onClick={() => setRtl((on) => !on)}>
        Right to left
      </Button>
      <div dir={rtl ? 'rtl' : 'ltr'} style={{ marginTop: 8 }}>
        {children}
      </div>
    </>
  );
}

/**
 * `ColumnsHiddenSideways` under a direction switch, as an app with a language menu has it. Switching
 * the direction moves the scroll back to the start of the new direction; Firefox does not fire a
 * `scroll` event for it, and the shades still follow at once (the table watches `dir` attributes).
 * The play function scrolls to the middle (both shades), switches to right to left (the end shade
 * alone, now on the left), scrolls to the end (the start shade alone) and switches back (the end shade
 * alone, on the right), checking each state with no scroll in between.
 */
export const ColumnsHiddenSidewaysDirectionSwitch: StoryObj<RowActionsArgs> = {
  ...ColumnsHiddenSideways,
  name: 'Columns hidden sideways: direction switched after a scroll',
  tags: ['edge-case'],
  parameters: { docsLazyHeight: 'min(676px, 100dvh - 28px)' },
  render: (args) => (
    <DirectionSwitch>
      <RowActionsReport {...args} />
    </DirectionSwitch>
  ),
  play: async ({ args, canvasElement }) => {
    // Written for the default configuration: a narrow box.
    if (args.containerWidth !== 'narrow') return;
    const scroller = rowActionsScroller(canvasElement);
    const toggle = within(canvasElement).getByRole('button', { name: 'Right to left' });
    const edges = () => ({ start: scroller.hasAttribute('data-rop-overflow-start'), end: scroller.hasAttribute('data-rop-overflow-end') });
    const max = () => scroller.scrollWidth - scroller.clientWidth;
    await waitFor(() => expect(edges()).toEqual({ start: false, end: true }));

    scroller.scrollLeft = Math.round(max() / 2);
    await waitFor(() => expect(edges()).toEqual({ start: true, end: true }));
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(getComputedStyle(scroller).direction).toBe('rtl'));
    await expect(scroller.scrollLeft).toBe(0);
    await expect(edges()).toEqual({ start: false, end: true });

    // The end of an rtl scroller is at a negative `scrollLeft`.
    scroller.scrollLeft = -max();
    await waitFor(() => expect(edges()).toEqual({ start: true, end: false }));
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() => expect(getComputedStyle(scroller).direction).toBe('ltr'));
    await expect(scroller.scrollLeft).toBe(0);
    await expect(edges()).toEqual({ start: false, end: true });
  },
};
