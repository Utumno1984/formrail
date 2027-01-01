import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  Button,
  ListReport,
  tagsCell,
  useListReport,
  useListReportScrollRestoration,
  useListReportUrlState,
  type ListReportColumn,
  type ListReportFilter,
} from '@formrail/core';
import { exampleStory } from '../../../core/src/internal/example-story';
import { storyControl, withoutControls } from '../../../core/src/internal/story-docs';
import { VirtualListReport } from './VirtualListReport';
import { VirtualListReportTable, type VirtualListReportTableHandle } from './VirtualListReportTable';
import { DEMO_STATUS_LABEL, formatAmount, makeDemoRows, type DemoRow } from './demo-rows';

const FILTERS: ListReportFilter<DemoRow>[] = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending', predicate: (r) => r.status === 'pending' },
  { id: 'approved', label: 'Approved', predicate: (r) => r.status === 'approved' },
  { id: 'rejected', label: 'Rejected', predicate: (r) => r.status === 'rejected' },
];

const COLUMNS: ListReportColumn<DemoRow>[] = [
  { id: 'number', header: 'Number', accessor: (r) => r.number, width: 150 },
  { id: 'supplier', header: 'Supplier', accessor: (r) => r.supplier, minWidth: 200 },
  { id: 'date', header: 'Date', accessor: (r) => r.date, firstSortDirection: 'desc', width: 130 },
  { id: 'amount', header: 'Amount', accessor: (r) => r.amount, cell: (r) => formatAmount(r.amount), align: 'end', firstSortDirection: 'desc', searchable: false, width: 140 },
  { id: 'status', header: 'Status', accessor: (r) => DEMO_STATUS_LABEL[r.status], searchable: false, width: 130 },
];

const PAGE: CSSProperties = {
  boxSizing: 'border-box',
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  fontFamily: 'var(--font-rop-sans)',
};
const BOX: CSSProperties = { width: 1100, maxWidth: '100%', height: 'min(600px, calc(var(--rop-demo-viewport-height, 100dvh) - 104px))' };

// `rowHeight: '3rem'`: overrides the row height variable on the table's scroll container, what a
// consumer does with its own CSS (the container declares the default itself, so a parent cannot).
const REM3_CLASS = 'rop-demo-row-height-3rem';
function RowHeightStyle({ rowHeight }: { rowHeight: RowHeight }) {
  return rowHeight === '3rem' ? <style>{`.${REM3_CLASS} [tabindex="0"]:has(> table) { --rop-list-report-row-height: 3rem; }`}</style> : null;
}

type RowCount = 50 | 1000 | 10_000 | 100_000 | 200_000;
type RowHeight = 'default' | '3rem';

interface DemoArgs {
  rowCount: RowCount;
  virtualizeThreshold: number;
  overscan: number;
  rowHeight: RowHeight;
  selectable: boolean;
  scrollbarGutter: 'auto' | 'stable';
  /** Pass `bulkActions` (Approve, Export) to the floorplan. */
  withBulkActions: boolean;
  locale: 'en-US' | 'de-DE' | 'fr-FR';
  /** Width of the box around the report (px, capped to the viewport). */
  boxWidth: number;
  onSearchQueryChange: (query: string) => void;
  onSelectedIdsChange: (ids: ReadonlySet<string>) => void;
  onApprove: (numbers: string[]) => void;
  onExport: (numbers: string[]) => void;
}

declare global {
  interface Window {
    /** ms from the first render of the demo to its first layout effect (mount of the report). Read by the e2e suite. */
    __ropVirtualMountMs?: number;
  }
}

function Demo({
  rowCount,
  virtualizeThreshold,
  overscan,
  rowHeight,
  selectable,
  withBulkActions,
  locale,
  boxWidth,
  scrollbarGutter,
  onSearchQueryChange,
  onSelectedIdsChange,
  onApprove,
  onExport,
}: DemoArgs) {
  const rows = makeDemoRows(rowCount);
  const [renderStart] = useState(() => performance.now());
  useLayoutEffect(() => {
    window.__ropVirtualMountMs = performance.now() - renderStart;
  }, [renderStart]);
  const handle = useRef<VirtualListReportTableHandle>(null);
  const table = useListReport<DemoRow>({ rows, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, selectable, locale, onSearchQueryChange, onSelectedIdsChange });
  const last = rows[rows.length - 1];
  return (
    <div style={PAGE}>
      <RowHeightStyle rowHeight={rowHeight} />
      <div style={boxWidth === BOX.width ? BOX : { ...BOX, width: boxWidth }}>
        <VirtualListReport
          title="Invoices"
          table={table}
          virtualizeThreshold={virtualizeThreshold}
          overscan={overscan}
          scrollbarGutter={scrollbarGutter}
          handleRef={handle}
          filtersLabel="Status"
          searchLabel="Search invoices"
          className={rowHeight === '3rem' ? REM3_CLASS : undefined}
          actions={
            last ? (
              <Button variant="secondary" onClick={() => handle.current?.scrollToRowId(last.id, { align: 'center' })}>
                Go to {last.number}
              </Button>
            ) : undefined
          }
          bulkActions={
            withBulkActions
              ? (selection) => (
                  <>
                    <Button size="sm" disabled={selection.selectedResultCount === 0} onClick={() => onApprove(selection.getSelectedRows().map((r) => r.number))}>
                      Approve
                    </Button>
                    <Button size="sm" variant="secondary" disabled={selection.selectedResultCount === 0} onClick={() => onExport(selection.getSelectedRows().map((r) => r.number))}>
                      Export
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

const scrollerOf = (canvasElement: HTMLElement) => within(canvasElement).getByRole('table', { name: 'Invoices' }).parentElement as HTMLElement;
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** Scrolls the table's container and waits until the rows of the new position are mounted. */
async function scrollTable(canvasElement: HTMLElement, top: number) {
  const scroller = scrollerOf(canvasElement);
  scroller.scrollTop = top;
  await frame();
  await frame();
}

const meta: Meta<DemoArgs> = {
  title: 'Pro/Floorplans/Virtual List Report',
  component: VirtualListReport as never,
  subcomponents: { VirtualListReportTable: VirtualListReportTable as never },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          '`VirtualListReport` / `VirtualListReportTable` (`@formrail/pro`): the core List Report with virtualized rows. ' +
          'Same props and `useListReport` state as the Free `ListReport`; below `virtualizeThreshold` it is the Free table (same DOM, no virtualizer). ' +
          'Rows are mounted only around the viewport, between spacer rows of a native `<table>`; the focused row stays mounted; ' +
          'shift-click / Shift+Space select a range over the current results; "Select all N results" and Escape act on the data. ' +
          'Below 640px the selection bar has no "Select all N results": the header checkbox selects every result, and its description says so.',
      },
    },
  },
  argTypes: {
    virtualizeThreshold: { control: { type: 'number', min: 0, step: 50 } },
    overscan: { control: { type: 'number', min: 0, max: 50, step: 1 } },
    // Set by the demo (`table` from useListReport, title, actions, texts, the handle).
    ...withoutControls(
      'title',
      'status',
      'table',
      'titleLevel',
      'breadcrumbs',
      'toolbarStart',
      'actions',
      'actionItems',
      'errorMessage',
      'onRetry',
      'onClearFilters',
      'loadingRowCount',
      'filtersLabel',
      'searchLabel',
      'showSearch',
      'scrollerRef',
      'bulkActions',
      'bulkActionItems',
      'rowActions',
      'rowActionsInline',
      'handleRef',
      'labels',
      'ref',
    ),
    rowCount: storyControl({ control: 'select', options: [50, 1000, 100_000], description: 'Rows given to `useListReport({ rows })` (deterministic, generated once).' }),
    rowHeight: storyControl({
      control: 'radio',
      options: ['default', '3rem'],
      description: 'Overrides `--rop-list-report-row-height` on the scroll container (consumer CSS): the pitch is re-measured.',
    }),
    scrollbarGutter: { control: 'radio', options: ['auto', 'stable'] },
    selectable: storyControl({ control: 'boolean', description: 'An option of the hook, not a prop: `useListReport({ selectable })`.' }),
    withBulkActions: storyControl({
      control: 'boolean',
      description:
        'Pass `bulkActions` (Approve, Export) to the floorplan.',
    }),
    locale: storyControl({
      control: 'select',
      options: ['en-US', 'de-DE', 'fr-FR'],
      description: 'An option of the hook, not a prop: `useListReport({ locale })`. Formats the numbers of the default count, selection text and "Select all N results" with `Intl.NumberFormat`.',
    }),
    boxWidth: storyControl({
      control: { type: 'range', min: 320, max: 1100, step: 10 },
      description: 'Width of the box around the report (px, capped to the viewport). Narrower than the columns, the table scrolls sideways and a shade marks each edge that hides columns.',
    }),
    onSearchQueryChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onSearchQueryChange })`.' }),
    onSelectedIdsChange: storyControl({ control: false, description: 'An option of the hook: `useListReport({ onSelectedIdsChange })`.' }),
    onApprove: storyControl({ control: false, description: 'The "Approve" button of the demo\'s `bulkActions`.' }),
    onExport: storyControl({ control: false, description: 'The "Export" button of the demo\'s `bulkActions`.' }),
  },
  args: {
    rowCount: 100_000,
    virtualizeThreshold: 200,
    overscan: 10,
    rowHeight: 'default',
    selectable: true,
    scrollbarGutter: 'auto',
    withBulkActions: true,
    locale: 'en-US',
    boxWidth: 1100,
    onSearchQueryChange: fn(),
    onSelectedIdsChange: fn(),
    onApprove: fn(),
    onExport: fn(),
  },
  render: (args) => <Demo {...args} />,
};

export default meta;
type Story = StoryObj<DemoArgs>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('VirtualListReport.example.tsx', {}, { layout: 'padded' }) };

/**
 * 100,000 invoices. Controls: dataset size, threshold, overscan, row height, selection. The play function
 * scrolls to the bottom (last row `aria-rowindex` = N + 1), selects INV-000010, scrolls to INV-005000
 * and shift-clicks it (4,991 selected, across rows that are not mounted), selects all the results with
 * the selection bar's action, then empties the selection with Escape (the bar goes away).
 */
export const Default: Story = {
  tags: ['playground'],
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const table = canvas.getByRole('table', { name: 'Invoices' });
    const count = args.rowCount;
    await expect(table).toHaveAttribute('aria-rowcount', String(count + 1));
    const mounted = () => table.querySelectorAll('tbody > tr[aria-rowindex]');
    await expect(mounted().length).toBeLessThan(60);

    // To the bottom: the last row is mounted, with its aria-rowindex.
    await scrollTable(canvasElement, scrollerOf(canvasElement).scrollHeight);
    await waitFor(() => expect(Array.from(mounted()).at(-1)).toHaveAttribute('aria-rowindex', String(count + 1)));
    await expect(canvas.getByText(`INV-${String(count).padStart(6, '0')}`)).toBeVisible();

    // A range across unmounted rows: INV-000010 ... INV-005000. One user-event instance keeps Shift held.
    const user = userEvent.setup();
    await scrollTable(canvasElement, 0);
    await user.click(await canvas.findByRole('checkbox', { name: 'Select INV-000010' }));
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(1);
    const pitch = (mounted()[0] as HTMLElement).getBoundingClientRect().height;
    await scrollTable(canvasElement, 4990 * pitch);
    const target = await canvas.findByRole('checkbox', { name: 'Select INV-005000' });
    await user.keyboard('{Shift>}');
    await user.click(target);
    await user.keyboard('{/Shift}');
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(2);
    const fmt = new Intl.NumberFormat(args.locale);
    await expect(canvas.getByText(`${fmt.format(4991)} selected`, { normalizer: (t) => t })).toBeInTheDocument();
    await expect(canvas.queryByRole('checkbox', { name: 'Select INV-000010' })).toBeNull();

    // Select every result from the selection bar, then Escape empties the selection.
    const selectAll = canvas.getByRole('button', { name: /^Select all .+ results$/ });
    await expect(selectAll.textContent).toBe(`Select all ${fmt.format(count)} results`);
    await user.click(selectAll);
    await expect(canvas.getByText(`${fmt.format(count)} selected`, { normalizer: (t) => t })).toBeInTheDocument();
    await expect(canvas.getByRole('checkbox', { name: 'Select all results' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await expect(canvas.queryByRole('group', { name: 'Selection Invoices' })).toBeNull();
    await expect(args.onSelectedIdsChange).toHaveBeenLastCalledWith(new Set());
  },
};

/**
 * Numbers in the locale of `useListReport({ locale })` (Control `locale`): 10,000 invoices. The play function
 * types a search, checks the "n of 10,000" count in the chosen locale, selects a row, uses "Select all n results" and
 * checks the formatted selection text. Stories and baselines always use a fixed locale.
 */
export const LocaleCount: Story = {
  args: { rowCount: 10_000 },
  argTypes: { rowCount: { control: false } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const fmt = new Intl.NumberFormat(args.locale);
    const search = canvas.getByRole('searchbox', { name: 'Search invoices' });
    await userEvent.type(search, 'INV-001{Enter}');
    await expect(args.onSearchQueryChange).toHaveBeenLastCalledWith('INV-001');
    await waitFor(() => expect(canvasElement.querySelector('[data-rop-count]')?.textContent).toBe(`${fmt.format(1000)} of ${fmt.format(10_000)}`));
    const user = userEvent.setup();
    await user.click(await canvas.findByRole('checkbox', { name: 'Select INV-001000' }));
    await expect(canvas.getByText('1 selected')).toBeInTheDocument();
    const selectAll = canvas.getByRole('button', { name: /^Select all .+ results$/ });
    await expect(selectAll).toBeVisible();
    await expect(selectAll.textContent).toBe(`Select all ${fmt.format(1000)} results`);
    await user.click(selectAll);
    await expect(canvasElement.querySelector('[data-rop-selection-count]')?.textContent).toBe(`${fmt.format(1000)} selected`);
  },
};

/**
 * Fixture of the e2e suite: `Default` without the play function. `tags: []`: without the `playground` tag that
 * the spread would copy from `Default` (one Playground per Docs page, see story-example.ts).
 */
export const DefaultNoPlay: Story = { ...Default, tags: [], play: undefined };

/**
 * Selection on 10,000 invoices without the consumer's `bulkActions` (Control `withBulkActions`: on, the Approve and
 * Export actions come back). Below 640px the bar never has "Select all N results": the header checkbox selects every
 * result, the rows never mounted included, and its description says so ("All 10,000 results, including those not on screen"). From 640px the
 * action is there as in `Default`. The play function selects three invoices, checks the bar and the description,
 * selects everything from the header checkbox, checks that the bar did not move, then clears the selection and
 * checks that the bar is gone and the focus is on the header checkbox. Where the action is there, it then gives it the focus and selects
 * every result from outside: the action hides itself (`visibility: hidden`) and the focus goes to the header checkbox.
 * Last, it activates the action with Enter (the focus goes to the header checkbox), clicks the title (the focus on
 * body), changes the selection from outside so that the action shows and hides again, and checks that the focus is
 * still on body.
 */
export const Selection: Story = {
  args: { rowCount: 10_000, withBulkActions: false },
  argTypes: { rowCount: { control: false } },
  play: async ({ args, canvasElement }) => {
    // Written for the selection column, at the 10,000 rows of the story.
    if (!args.selectable || args.rowCount !== 10_000) return;
    const canvas = within(canvasElement);
    const win = canvasElement.ownerDocument.defaultView!;
    const fmt = new Intl.NumberFormat(args.locale);
    // The bar is there only with a selection.
    const bar = () => canvas.queryByRole('group', { name: 'Selection Invoices' });
    const count = () => bar()?.querySelector('[data-rop-selection-count]') as HTMLElement;
    const allBox = canvas.getByRole('checkbox', { name: 'Select all results' });
    const description = `All ${fmt.format(10_000)} results, including those not on screen`;
    const boxes = () => [scrollerOf(canvasElement), bar()].map((el) => el?.getBoundingClientRect());
    const unmoved = async (since: ReturnType<typeof boxes>) => {
      for (const [i, now] of boxes().entries()) {
        for (const k of ['x', 'y', 'width', 'height'] as const) await expect(Math.abs((now?.[k] ?? 0) - (since[i]?.[k] ?? 0))).toBeLessThanOrEqual(0.5);
      }
    };
    const empty = boxes();
    await expect(bar()).toBeNull();
    await expect(allBox).toHaveAccessibleDescription(description);

    const user = userEvent.setup();
    await user.click(canvas.getByRole('checkbox', { name: 'Select INV-000002' }));
    const one = boxes();
    // The table gives the bar its room from the bottom: nothing above it moves.
    await expect(Math.abs(one[0]!.y - empty[0]!.y)).toBeLessThanOrEqual(0.5);
    for (const number of ['INV-000003', 'INV-000004']) await user.click(canvas.getByRole('checkbox', { name: `Select ${number}` }));
    await expect(count()).toHaveTextContent('3 selected');
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(3);
    await expect(allBox).toBePartiallyChecked();
    await expect(allBox).toHaveAccessibleDescription(description);
    // Below 640px the action is not there at all; from there it is shown.
    const action = canvas.queryByRole('button', { name: /^Select all .+ results$/ });
    if (win.innerWidth < 640) await expect(action).toBeNull();
    else await expect(action).toBeVisible();
    await unmoved(one);

    // The header checkbox, in its partial state, selects every result (not only the mounted rows).
    await user.click(allBox);
    await expect(count()).toHaveTextContent(`${fmt.format(10_000)} selected`);
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(4);
    await expect(allBox).toBeChecked();
    await unmoved(one);

    await user.click(canvas.getByRole('button', { name: 'Clear selection' }));
    await expect(bar()).toBeNull();
    await expect(allBox).toHaveFocus();
    await unmoved(empty);

    // Where the action exists (from 640px): it has the focus and every result gets
    // selected by a change that is not a gesture on it (a programmatic click on the header checkbox does not move the
    // focus). The action is then under `visibility: hidden`: the focus goes to the header checkbox, never to the body.
    if (!action) return;
    await user.click(canvas.getByRole('checkbox', { name: 'Select INV-000002' }));
    const shown = canvas.getByRole('button', { name: /^Select all .+ results$/ });
    shown.focus();
    await expect(shown).toHaveFocus();
    allBox.click();
    await expect(count()).toHaveTextContent(`${fmt.format(10_000)} selected`);
    await waitFor(() => expect(allBox).toHaveFocus());
    await expect(canvasElement.ownerDocument.activeElement).not.toBe(canvasElement.ownerDocument.body);
    await user.click(canvas.getByRole('button', { name: 'Clear selection' }));
    await expect(bar()).toBeNull();
    await unmoved(empty);

    // The action activated for real, from the keyboard: every result selected, the focus on the header checkbox.
    // Then a click on a blank area (the focus on body) and the selection changed from outside, the action shown then
    // hidden again: nothing of the bar is tracked any more, so the focus stays on body.
    await user.click(canvas.getByRole('checkbox', { name: 'Select INV-000002' }));
    canvas.getByRole('button', { name: /^Select all .+ results$/ }).focus();
    await user.keyboard('{Enter}');
    await expect(count()).toHaveTextContent(`${fmt.format(10_000)} selected`);
    await expect(allBox).toHaveFocus();
    await user.click(canvas.getByRole('heading', { name: /Invoices/ }));
    const body = canvasElement.ownerDocument.body;
    await expect(canvasElement.ownerDocument.activeElement).toBe(body);
    canvas.getByRole('checkbox', { name: 'Select INV-000002' }).click();
    await expect(count()).toHaveTextContent(`${fmt.format(9_999)} selected`);
    allBox.click();
    await expect(count()).toHaveTextContent(`${fmt.format(10_000)} selected`);
    // Two frames: the observers' callbacks, if any were left, would have run.
    await new Promise<void>((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())));
    await expect(canvasElement.ownerDocument.activeElement).toBe(body);
    await user.click(canvas.getByRole('button', { name: 'Clear selection' }));
    await expect(bar()).toBeNull();
    await unmoved(empty);
  },
};

/** Fixture of the e2e suite: `Selection` without the play function. */
export const SelectionNoPlay: Story = { ...Selection, play: undefined };

/** Fixture of the e2e suite: the declared ceiling, 200,000 rows (not offered in Controls). */
export const Ceiling200k: Story = {
  args: { rowCount: 200_000 },
  argTypes: { rowCount: { control: false } },
};

/** Fixture of the e2e suite: the Free `ListReport` with the same columns and the same 1,000 rows, for the geometry comparison. */
export const FreeReference: Story = {
  args: { rowCount: 1000 },
  argTypes: { rowCount: { control: false }, virtualizeThreshold: { control: false }, overscan: { control: false }, withBulkActions: { control: false } },
  render: function FreeReferenceStory({ rowCount, rowHeight, selectable }) {
    const table = useListReport<DemoRow>({ rows: makeDemoRows(rowCount), columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, selectable });
    return (
      <div style={PAGE}>
        <RowHeightStyle rowHeight={rowHeight} />
        <div style={BOX}>
          <ListReport
            title="Invoices"
            table={table}
            filtersLabel="Status"
            searchLabel="Search invoices"
            className={rowHeight === '3rem' ? REM3_CLASS : undefined}
          />
        </div>
      </div>
    );
  },
};

const TAGS = ['Fragile', 'Insured', 'Export', 'Urgent'];
const tagsOf = (row: DemoRow) => TAGS.slice(0, Number(row.id.slice(4)) % 2 ? 4 : 2);
const TAG_COLUMNS: ListReportColumn<DemoRow>[] = [
  COLUMNS[0]!,
  { id: 'tags', header: 'Tags', accessor: (r) => tagsOf(r).join(', '), cell: tagsCell({ value: tagsOf }), width: 220 },
];

/** Fixture of the e2e suite: a `tagsCell` column, with the "+N" button in every other row (rows of one height). */
export const TagsColumn: Story = {
  tags: ['internal', '!autodocs'],
  args: { rowCount: 1000 },
  render: function TagsColumnStory({ rowCount }) {
    const table = useListReport<DemoRow>({ rows: makeDemoRows(rowCount), columns: TAG_COLUMNS, getRowId: (r) => r.id });
    return (
      <div style={PAGE}>
        <div style={BOX}>
          <VirtualListReport title="Invoices" table={table} />
        </div>
      </div>
    );
  },
};

// --- Visual regression: top / middle / bottom / with a selection --------------------------------

/** Visual baseline: the top of 100,000 rows (compare with `FreeReference` at the same rows). */
export const VisualTop: Story = {
  tags: ['visual'],
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('table', { name: 'Invoices' })).toHaveAttribute('aria-rowcount', '100001');
  },
};

/** Visual baseline: scrolled to row 50,000. */
export const VisualMiddle: Story = {
  tags: ['visual'],
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', { name: 'Invoices' });
    const pitch = (table.querySelector('tbody > tr[aria-rowindex]') as HTMLElement).getBoundingClientRect().height;
    await scrollTable(canvasElement, 50_000 * pitch);
    await waitFor(() => expect(within(canvasElement).getByText('INV-050001')).toBeVisible());
  },
};

/** Visual baseline: scrolled to the bottom. */
export const VisualBottom: Story = {
  tags: ['visual'],
  play: async ({ canvasElement }) => {
    await scrollTable(canvasElement, scrollerOf(canvasElement).scrollHeight);
    await waitFor(() => expect(within(canvasElement).getByText('INV-100000')).toBeVisible());
  },
};

/** Visual baseline: a range selected with shift-click, scrolled into its middle. */
export const VisualSelection: Story = {
  tags: ['visual'],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const user = userEvent.setup();
    await user.click(canvas.getByRole('checkbox', { name: 'Select INV-000002' }));
    await user.keyboard('{Shift>}');
    await user.click(canvas.getByRole('checkbox', { name: 'Select INV-000006' }));
    await user.keyboard('{/Shift}');
    await expect(canvas.getByText('5 selected')).toBeInTheDocument();
    // Leave the focus off the rows: no focus ring in the picture.
    (document.activeElement as HTMLElement | null)?.blur();
  },
};

/**
 * Visual baseline: `VisualSelection` without the consumer's `bulkActions`: below 640px the selection bar is the count
 * and "Clear selection"; from 640px "Select all 100,000 results" is shown.
 */
export const VisualSelectionWithoutBulkActions: Story = {
  // Tags written out, not spread: Storybook's indexer reads them statically.
  tags: ['visual'],
  args: { withBulkActions: false },
  play: VisualSelection.play,
};

/**
 * Columns hidden sideways, 10,000 rows in a 360px box: the play function scrolls to the middle of the
 * dataset (end shade alone), then sideways just enough to bring a row's checkbox under the start shade:
 * the point under the shade is still the checkbox, a click selects the row (`onSelectedIdsChange` in
 * Actions); scrolled to the end, only the start shade is left.
 */
export const ColumnsHiddenSideways: Story = {
  args: { rowCount: 10_000, boxWidth: 360 },
  play: async ({ args, canvasElement }) => {
    // Written for a box narrower than the columns, with a selection column.
    if (args.boxWidth > 400 || !args.selectable || args.rowCount !== 10_000) return;
    const scroller = scrollerOf(canvasElement);
    const shade = (edge: 'start' | 'end') => scroller.querySelector(`[data-rop-overflow-edge="${edge}"]`) as HTMLElement;
    const table = within(canvasElement).getByRole('table', { name: 'Invoices' });
    const pitch = (table.querySelector('tbody > tr[aria-rowindex]') as HTMLElement).getBoundingClientRect().height;
    await scrollTable(canvasElement, 5_000 * pitch);
    const box = await waitFor(() => within(scroller).getByRole('checkbox', { name: 'Select INV-005003' }));
    await expect(scroller).toHaveAttribute('data-rop-overflow-end');
    await expect(scroller).not.toHaveAttribute('data-rop-overflow-start');

    const centreX = () => box.getBoundingClientRect().left + box.getBoundingClientRect().width / 2;
    scroller.scrollLeft = Math.round(centreX() - scroller.getBoundingClientRect().left - 4);
    await waitFor(() => expect(scroller).toHaveAttribute('data-rop-overflow-start'));
    await waitFor(() => expect(getComputedStyle(shade('start')).opacity).toBe('1'));
    const x = centreX();
    const y = box.getBoundingClientRect().top + box.getBoundingClientRect().height / 2;
    const shadeBox = shade('start').getBoundingClientRect();
    await expect(x).toBeGreaterThanOrEqual(shadeBox.left);
    await expect(x).toBeLessThanOrEqual(shadeBox.right);
    const hit = canvasElement.ownerDocument.elementFromPoint(x, y);
    await expect(hit === box || box.contains(hit)).toBe(true);
    await userEvent.click(box);
    await expect(box).toBeChecked();
    await expect(box.closest('tr')).toHaveAttribute('data-selected');
    await expect(args.onSelectedIdsChange).toHaveBeenCalledTimes(1);

    scroller.scrollLeft = scroller.scrollWidth;
    await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-overflow-end'));
    await expect(scroller).toHaveAttribute('data-rop-overflow-start');
  },
};

// --- Scroll restoration: list -> detail -> back ------------------------------------------------

interface ScrollRestorationArgs {
  loadDelayMs: number;
  rowHeight: RowHeight;
  onOpenDetail: (invoiceId: string) => void;
}

const readView = (): string | null => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('view'));

function RestorationList({ loadDelayMs, rowHeight, onOpen }: { loadDelayMs: number; rowHeight: RowHeight; onOpen: (id: string) => void }) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLoaded(true), loadDelayMs);
    return () => clearTimeout(timer);
  }, [loadDelayMs]);
  const url = useListReportUrlState({ filters: FILTERS, sortableColumnIds: ['number', 'date', 'amount'] });
  const scroll = useListReportScrollRestoration({ ready: loaded });
  const columns = useMemo<ListReportColumn<DemoRow>[]>(
    () =>
      COLUMNS.map((c) =>
        c.id === 'number'
          ? {
              ...c,
              cell: (r: DemoRow) => (
                <button type="button" onClick={() => onOpen(r.id)} style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline', color: 'inherit' }}>
                  {r.number}
                </button>
              ),
            }
          : c,
      ),
    [onOpen],
  );
  const table = useListReport<DemoRow>({ rows: loaded ? makeDemoRows(100_000) : [], columns, getRowId: (r) => r.id, filters: FILTERS, ...url });
  return (
    <VirtualListReport
      title="Invoices"
      table={table}
      status={loaded ? 'ready' : 'loading'}
      filtersLabel="Status"
      searchLabel="Search invoices"
      scrollerRef={scroll.ref}
      className={rowHeight === '3rem' ? REM3_CLASS : undefined}
    />
  );
}

function RestorationDemo({ loadDelayMs, rowHeight, onOpenDetail }: ScrollRestorationArgs) {
  const [detail, setDetail] = useState(() => readView() === 'detail');
  useEffect(() => {
    const onPop = () => setDetail(readView() === 'detail');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const open = useMemo(
    () => (id: string) => {
      const params = new URLSearchParams(window.location.search);
      params.set('view', 'detail');
      window.history.pushState(window.history.state, '', `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      setDetail(true);
      onOpenDetail(id);
    },
    [onOpenDetail],
  );
  return (
    <div style={PAGE}>
      <RowHeightStyle rowHeight={rowHeight} />
      {detail ? (
        <div>
          <p style={{ marginTop: 0 }}>Invoice detail (a page of its own: the list is unmounted).</p>
          <Button variant="secondary" onClick={() => window.history.back()}>
            Back to the list
          </Button>
        </div>
      ) : (
        <div style={{ ...BOX, height: 'min(500px, calc(var(--rop-demo-viewport-height, 100dvh) - 104px))' }}>
          <RestorationList loadDelayMs={loadDelayMs} rowHeight={rowHeight} onOpen={open} />
        </div>
      )}
    </div>
  );
}

/**
 * The core's `useListReportScrollRestoration` (unchanged) on `VirtualListReport` with 100,000 rows: scroll
 * deep into the list, open an invoice (the list unmounts), come back: once the data arrives (`loadDelayMs`
 * later) the container is scrolled where it was and the rows mounted are those of that position. The
 * play function does the round trip at row ~60,000.
 */
export const ScrollRestoration: StoryObj<ScrollRestorationArgs> = {
  argTypes: {
    loadDelayMs: { control: { type: 'range', min: 0, max: 2000, step: 100 }, description: 'Time the list takes to get its data after (re)mounting, in ms' },
    rowHeight: { control: 'radio', options: ['default', '3rem'], description: 'Overrides `--rop-list-report-row-height`' },
    onOpenDetail: { control: false },
    ...{ rowCount: { table: { disable: true } }, virtualizeThreshold: { table: { disable: true } }, overscan: { table: { disable: true } }, selectable: { table: { disable: true } } },
    ...{ withBulkActions: { table: { disable: true } } },
    ...{ onSelectedIdsChange: { table: { disable: true } }, onApprove: { table: { disable: true } }, onExport: { table: { disable: true } } },
  },
  args: { loadDelayMs: 400, rowHeight: 'default', onOpenDetail: fn() },
  render: (args) => <RestorationDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const win = canvasElement.ownerDocument.defaultView!;
    for (const key of Object.keys(win.sessionStorage)) if (key.startsWith('rop:list-report-scroll:')) win.sessionStorage.removeItem(key);
    win.history.replaceState(win.history.state, '', win.location.pathname);
    win.dispatchEvent(new PopStateEvent('popstate', { state: win.history.state }));

    const table = () => canvas.getByRole('table', { name: 'Invoices' });
    await waitFor(() => expect(table()).toHaveAttribute('aria-rowcount', '100001'), { timeout: 5000 });
    const pitch = (table().querySelector('tbody > tr[aria-rowindex]') as HTMLElement).getBoundingClientRect().height;
    const target = 60_000 * pitch;
    await scrollTable(canvasElement, target);
    await waitFor(() => expect(canvas.getByText('INV-060001')).toBeInTheDocument());
    const storedKey = `rop:list-report-scroll:#${win.location.pathname}?`;
    await waitFor(() => expect(win.sessionStorage.getItem(storedKey)).not.toBeNull(), { timeout: 3000 });

    await userEvent.click(canvas.getByRole('button', { name: 'INV-060005' }));
    await expect(args.onOpenDetail).toHaveBeenCalledWith('inv-60005');
    await userEvent.click(await canvas.findByRole('button', { name: 'Back to the list' }));
    await waitFor(() => expect(table()).toHaveAttribute('aria-rowcount', '100001'), { timeout: 5000 });
    await waitFor(() => expect(Math.abs(scrollerOf(canvasElement).scrollTop - target)).toBeLessThanOrEqual(1), { timeout: 5000 });
    await waitFor(() => expect(canvas.getByText('INV-060001')).toBeVisible());
  },
};

/** Fixture of the e2e suite: `ScrollRestoration` without the play function. */
export const ScrollRestorationNoPlay: StoryObj<ScrollRestorationArgs> = { ...ScrollRestoration, play: undefined };
