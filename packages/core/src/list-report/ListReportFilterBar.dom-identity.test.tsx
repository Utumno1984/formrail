// Guard for the split of the filter bar into SearchField and FilterPills (#880): the snapshot below was
// written against the bar BEFORE the split and must stay byte-for-byte identical after it.
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ListReportFilterBar, type ListReportFilterBarInternalProps, type ListReportFilterBarProps } from './ListReportFilterBar';
import type { ListReportColumn, ListReportFilter, UseListReportOptions } from './types';
import { useListReport } from './use-list-report';

afterEach(cleanup);

interface Row {
  id: string;
  name: string;
}

const ROWS: Row[] = [{ id: 'a', name: 'Amber Plan' }];
const COLUMNS: ListReportColumn<Row>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];
const FILTERS: ListReportFilter<Row>[] = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
];

type BarProps = Partial<Omit<ListReportFilterBarProps<Row>, 'table'>> & ListReportFilterBarInternalProps;

function Host({ options, bar }: { options?: Partial<UseListReportOptions<Row>>; bar?: BarProps }) {
  const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, ...options });
  const Bar = ListReportFilterBar as unknown as (props: BarProps & { table: typeof table }) => ReturnType<typeof ListReportFilterBar>;
  return <Bar table={table} {...bar} />;
}

// `useId` values depend on how many components rendered before: numbered in order of appearance.
function html(container: HTMLElement): string {
  const ids = new Map<string, string>();
  return container.innerHTML.replace(/_r_[0-9a-z]+_|«r[0-9a-z]+»|:r[0-9a-z]+:/g, (id) => {
    if (!ids.has(id)) ids.set(id, `id-${ids.size}`);
    return ids.get(id)!;
  });
}

describe('ListReportFilterBar DOM identity (#880: the split must not change the DOM)', () => {
  it('pills and an empty search', () => {
    expect(html(render(<Host />).container)).toMatchSnapshot();
  });

  it('a search with text, custom labels, class and landmark name', () => {
    const { container } = render(
      <Host
        options={{ defaultSearchQuery: 'amber', defaultFilter: 'active' }}
        bar={{ filtersLabel: 'Status', searchLabel: 'Find', searchPlaceholder: 'Type', clearSearchLabel: 'Reset', className: 'gap-0', 'aria-label': 'Records' }}
      />,
    );
    expect(html(container)).toMatchSnapshot();
  });

  it('no filters', () => {
    expect(html(render(<Host options={{ filters: [] }} />).container)).toMatchSnapshot();
  });

  it('no search', () => {
    expect(html(render(<Host bar={{ showSearch: false }} />).container)).toMatchSnapshot();
  });

  it('with the panel of a narrow report', () => {
    expect(html(render(<Host bar={{ panel: <span>panel</span> }} />).container)).toMatchSnapshot();
  });
});
