import { useMemo } from 'react';
import { EmptyValue, ListReport, numberCell, useListReport, type ListReportColumn } from '@formrail/core';

interface Order {
  code: string;
  buyer: string | null;
  total: number | null;
  currency: string;
}

const orders: Order[] = [
  { code: 'ORD-001', buyer: 'Ilaria Pellegrini', total: 1250.5, currency: 'EUR' },
  { code: 'ORD-002', buyer: null, total: 98000, currency: 'JPY' },
  { code: 'ORD-003', buyer: 'James Brooks', total: null, currency: 'EUR' },
  { code: 'ORD-004', buyer: 'Ayaka Sasaki', total: 0, currency: 'USD' },
];

// One getter for both: the `accessor` sorts by the number, the preset writes it.
const total = (order: Order) => order.total;

export function OrderList() {
  // A preset reads its options when it is called: add the locale to the dependencies when it can change.
  const columns = useMemo<ListReportColumn<Order>[]>(
    () => [
      { id: 'code', header: 'Order', accessor: (order) => order.code, width: 120 },
      // `EmptyValue` in a free `cell`: the same named dash as the presets.
      {
        id: 'buyer',
        header: 'Buyer',
        accessor: (order) => order.buyer,
        cell: (order) => order.buyer ?? <EmptyValue label="No buyer" />,
        minWidth: 180,
      },
      {
        id: 'total',
        header: 'Total',
        accessor: total,
        cell: numberCell({
          value: total,
          style: 'currency',
          currency: (order) => order.currency,
          locale: 'en-GB',
          empty: 'No total',
        }),
        align: 'end',
        width: 150,
      },
    ],
    [],
  );
  const table = useListReport({ rows: orders, columns, getRowId: (order) => order.code });

  return (
    <div style={{ height: 'clamp(20rem, 100vh - 4rem, 30rem)', display: 'flex', flexDirection: 'column' }}>
      <ListReport title="Orders" table={table} />
    </div>
  );
}
