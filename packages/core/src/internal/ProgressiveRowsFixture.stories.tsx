// Internal fixture of `progressiveRows` (#1112, part 5b): a List Report table whose rows mount over a few frames, driven
// by `e2e/list-report-progressive-rows.spec.ts` and `e2e/list-report-progressive-rows-random.spec.ts`. The table starts
// unmounted: the tests hold the animation frames, then press "Mount".
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../dialog/Dialog';
import { ListReportTable, type ListReportTableStatus } from '../list-report/ListReportTable';
import type { ListReportColumn, UseListReportReturn } from '../list-report/types';
import { useListReport } from '../list-report/use-list-report';
import { useListReportScrollRestoration } from '../list-report/use-list-report-scroll-restoration';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from '../sheet/Sheet';

export interface FixtureRecord {
  id: string;
  /** `REC-0001`…: the only searchable text. */
  code: string;
  name: string;
  /** Unique per record (a permutation of the indexes): no tie in a sort. */
  amount: number;
}

const NAMES = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir', 'Ginkgo', 'Hazel'];

export const fixtureRecords = (count: number): FixtureRecord[] =>
  Array.from({ length: count }, (_, i) => {
    const code = `REC-${String(i + 1).padStart(4, '0')}`;
    return { id: code, code, name: `${NAMES[i % NAMES.length]} ${code}`, amount: (i * 97) % 1009 };
  });

const COLUMNS: ListReportColumn<FixtureRecord>[] = [
  {
    id: 'code',
    header: 'Code',
    width: 150,
    accessor: (r) => r.code,
    sortable: true,
    firstSortDirection: 'desc',
    // A control of its own in every row (the edge case of a focusable cell in rows 30 and 31).
    cell: (r) => (
      <button type="button" style={{ font: 'inherit' }}>
        {r.code}
      </button>
    ),
  },
  { id: 'name', header: 'Customer', accessor: (r) => r.name, searchable: false },
  { id: 'amount', header: 'Amount', width: 120, align: 'end', accessor: (r) => r.amount, sortable: true, searchable: false },
];

export interface FixtureArgs {
  /** Rows given to the hook. */
  rows: number;
  /** `box`: the table's own scroller (`maxHeight` 400px); `page`: no height, the page scrolls. */
  scroller: 'box' | 'page';
  /** `--rop-list-report-row-height` on the scroller (`default`: the token's 2.75rem). */
  rowHeight: 'default' | '1rem';
  progressive: boolean;
  /** `useListReportScrollRestoration` on the table, with the key `progressive-fixture`. */
  restore: boolean;
  dir: 'ltr' | 'rtl';
  /** Where "Mount" puts the table: in the page, or in a Dialog or a Sheet that it opens (#1112 part 5c). */
  container: 'page' | 'dialog' | 'sheet';
}

interface FixtureWindow {
  __progressiveFixture?: {
    setStatus: (status: ListReportTableStatus) => void;
    setRowCount: (count: number) => void;
  };
}

function Table({ args, table, status }: { args: FixtureArgs; table: UseListReportReturn<FixtureRecord>; status: ListReportTableStatus }) {
  const scroll = useListReportScrollRestoration({ key: 'progressive-fixture', ready: args.restore && status === 'ready' });
  const style: CSSProperties | undefined = args.rowHeight === '1rem' ? ({ '--rop-list-report-row-height': '1rem' } as CSSProperties) : undefined;
  return (
    <ListReportTable
      ref={args.restore ? scroll.ref : undefined}
      table={table}
      aria-label="Records"
      status={status}
      loadingRowCount={10}
      maxHeight={args.scroller === 'box' ? 400 : undefined}
      progressiveRows={args.progressive}
      style={style}
    />
  );
}

function ProgressiveFixture(args: FixtureArgs) {
  const [count, setCount] = useState(args.rows);
  const rows = useMemo(() => fixtureRecords(count), [count]);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ListReportTableStatus>('ready');
  const [mounted, setMounted] = useState(false);
  const table = useListReport<FixtureRecord>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    selectable: true,
    getRowLabel: (r) => r.code,
    searchQuery: query,
    onSearchQueryChange: setQuery,
  });

  useEffect(() => {
    (window as FixtureWindow).__progressiveFixture = { setStatus, setRowCount: setCount };
    return () => {
      delete (window as FixtureWindow).__progressiveFixture;
    };
  }, []);

  return (
    <main dir={args.dir} style={{ padding: 16, fontFamily: 'var(--font-rop-sans)', fontSize: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <button type="button">Before</button>
        <input type="search" aria-label="Search" value={query} onChange={(event) => setQuery(event.target.value)} />
        <button type="button" onClick={() => setMounted((m) => !m)}>
          {mounted ? 'Unmount' : 'Mount'}
        </button>
        <output data-testid="selected">{`${table.selection.selectedResultCount} selected`}</output>
      </div>
      {args.container === 'page' && mounted ? <Table args={args} table={table} status={status} /> : null}
      {args.container === 'dialog' ? (
        <Dialog open={mounted} onOpenChange={setMounted}>
          <DialogContent size="lg">
            <DialogHeader>
              <DialogTitle>Records in a dialog</DialogTitle>
            </DialogHeader>
            <DialogBody>
              <Table args={args} table={table} status={status} />
            </DialogBody>
          </DialogContent>
        </Dialog>
      ) : null}
      {args.container === 'sheet' ? (
        <Sheet open={mounted} onOpenChange={setMounted}>
          <SheetContent side="right" size="lg">
            <SheetHeader>
              <SheetTitle>Records in a sheet</SheetTitle>
            </SheetHeader>
            <SheetBody>
              <Table args={args} table={table} status={status} />
            </SheetBody>
          </SheetContent>
        </Sheet>
      ) : null}
      <button type="button" style={{ marginTop: 12 }}>
        After
      </button>
    </main>
  );
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/ProgressiveRowsFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  args: { rows: 200, scroller: 'box', rowHeight: 'default', progressive: true, restore: false, dir: 'ltr', container: 'page' },
};

export default meta;
type Story = StoryObj<FixtureArgs>;

export const Fixture: Story = { render: (args) => <ProgressiveFixture {...args} /> };
