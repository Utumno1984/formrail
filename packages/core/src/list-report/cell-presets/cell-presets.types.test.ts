import type { ListReportColumn } from '../types';
import { numberCell } from './number-cell';

interface Order {
  name: string;
  total: number | null;
  currency: string;
}

// The assertions are the typecheck (`tsconfig.test.json`): a `@ts-expect-error` that stops erroring fails it.
describe('cell preset types', () => {
  it('infers the row from the column and checks the getter', () => {
    const column: ListReportColumn<Order> = {
      id: 'total',
      header: 'Total',
      cell: numberCell({ value: (o) => o.total, style: 'currency', currency: (o) => o.currency }),
    };
    const wrongGetter: ListReportColumn<Order> = {
      id: 'name',
      header: 'Name',
      // @ts-expect-error a string is not a number
      cell: numberCell({ value: (o) => o.name }),
    };
    const wrongField: ListReportColumn<Order> = {
      id: 'missing',
      header: 'Missing',
      // @ts-expect-error `o` is an `Order`, not `any`
      cell: numberCell({ value: (o) => o.missing }),
    };
    expect([column, wrongGetter, wrongField]).toHaveLength(3);
  });
});
