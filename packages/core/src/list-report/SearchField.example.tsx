import { useMemo } from 'react';
import { ListReportTable, SearchField, useListReport, type ListReportColumn } from '@formrail/core';

interface Row {
  code: string;
  name: string;
}

const rows: Row[] = [
  { code: 'REC-0001', name: 'Amber Plan' },
  { code: 'REC-0002', name: 'Café Report' },
  { code: 'REC-0003', name: 'Delta Summary' },
];

export function SearchableRecords() {
  const columns = useMemo<ListReportColumn<Row>[]>(
    () => [
      { id: 'code', header: 'Code', accessor: (row) => row.code, width: 110 },
      { id: 'name', header: 'Name', accessor: (row) => row.name, minWidth: 180 },
    ],
    [],
  );
  // One `table` drives both: the field edits the search, the table shows the result.
  const table = useListReport({ rows, columns, getRowId: (row) => row.code });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <SearchField table={table} placeholder="Search records" />
      <ListReportTable table={table} aria-label="Records" />
    </div>
  );
}
