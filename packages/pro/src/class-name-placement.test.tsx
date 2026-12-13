import { useListReport, type ListReportColumn } from '@formrail/core';
import { describe, it, vi } from 'vitest';
import { checkCompleteness, checkPlacement, isTodo, type PlacementEntry, type Probe } from '../../core/test/class-name-placement';
import * as pro from './index';
import { ChangeSummary, RebaseNotice, VirtualListReport, VirtualListReportTable } from './index';
import { mockTableLayout } from '../test/virtual-table-utils';

// #1099: where `className` and `style` go, for every runtime export of `@formrail/pro`, with the core's checks
// (`packages/core/test/class-name-placement.ts`). Every Pro component is a host: its outermost element takes both.

interface Item {
  id: string;
  name: string;
}
const COLUMNS: ListReportColumn<Item>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];
const ITEMS: Item[] = [{ id: 'a', name: 'Item a' }];
function Report({ part, probe }: { part: 'report' | 'table'; probe: Probe }) {
  const table = useListReport<Item>({ rows: ITEMS, columns: COLUMNS, getRowId: (r) => r.id });
  return part === 'report' ? <VirtualListReport title="Items" table={table} {...probe} /> : <VirtualListReportTable table={table} aria-label="Items" {...probe} />;
}

/** The first element the rendering put in its container (not a portal): the outermost element of a host component. */
const outer = () => document.body.firstElementChild!.firstElementChild!;

const ROWS_BY_EXPORT: Record<string, PlacementEntry> = {
  ChangeSummary: { render: (probe) => <ChangeSummary entries={[]} {...probe} />, target: outer },
  // The strip shows only with something to say; its live region sits beside it, outside the strip.
  RebaseNotice: {
    render: (probe) => (
      <RebaseNotice
        applied={[]}
        conflicts={[]}
        pending
        onAcceptTheirs={vi.fn()}
        onKeepMine={vi.fn()}
        onAcceptAllTheirs={vi.fn()}
        locale="en-US"
        timeZone="UTC"
        {...probe}
      />
    ),
    target: () => document.querySelector('.rop-pro-rebase-notice')!,
  },
  VirtualListReport: { render: (probe) => <Report part="report" probe={probe} />, target: outer },
  VirtualListReportTable: { render: (probe) => <Report part="table" probe={probe} />, target: outer },
};

const HOOK = 'a hook: it renders no element';
const FUNCTION = 'a function: it renders no element';
/** Runtime exports with no `className`, each with the reason. */
const EXCLUSIONS: Record<string, string> = {
  computeChangeSummary: FUNCTION,
  computeChangeSummaryResult: FUNCTION,
  computeRebase: FUNCTION,
  formatChangeValue: FUNCTION,
  inferSegmentLabel: FUNCTION,
  useChangeSummary: HOOK,
  useFormRebase: HOOK,
};

describe('className and style placement (#1099)', () => {
  it('every runtime export of @formrail/pro is a row or an exclusion with a reason', () => {
    checkCompleteness(pro, ROWS_BY_EXPORT, EXCLUSIONS);
  });

  for (const [name, entry] of Object.entries(ROWS_BY_EXPORT)) {
    if (isTodo(entry)) it.todo(`${name} (${entry.todo})`);
    else
      it(name, () => {
        const layout = mockTableLayout();
        try {
          checkPlacement(name, entry);
        } finally {
          layout.restore();
        }
      });
  }
});
