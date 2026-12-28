import type { ListReportColumn } from '../types';
import { booleanCell } from './boolean-cell';
import { dateCell, dateTimeCell } from './date-cell';
import { linkCell } from './link-cell';
import { numberCell } from './number-cell';
import { statusCell } from './status-cell';
import { tagsCell } from './tags-cell';

interface Order {
  name: string;
  total: number | null;
  currency: string;
  state: 'open' | 'done';
  paid: boolean | null;
  tags: readonly string[];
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

  it('infers the row of the date presets and checks getter and styles', () => {
    const cells: ListReportColumn<Order>['cell'][] = [
      dateCell({ value: (o) => o.name, dateStyle: 'long' }),
      dateTimeCell({ value: (o) => o.total, timeStyle: 'medium' }),
      // @ts-expect-error a boolean is not a date
      dateCell({ value: (o) => o.total === null }),
      // @ts-expect-error `timeStyle` belongs to `dateTimeCell`
      dateCell({ value: (o) => o.name, timeStyle: 'short' }),
    ];
    const wrongField: ListReportColumn<Order> = {
      id: 'missing',
      header: 'Missing',
      // @ts-expect-error `o` is an `Order`, not `any`
      cell: dateTimeCell({ value: (o) => o.missing }),
    };
    expect([...cells, wrongField]).toHaveLength(5);
  });

  it('checks that `statuses` is exhaustive and the getter of a yes/no is a boolean', () => {
    const open = { label: 'Open', tone: 'info' } as const;
    const cells: ListReportColumn<Order>['cell'][] = [
      statusCell({ value: (o) => o.state, statuses: { open, done: open } }),
      booleanCell({ value: (o) => o.paid }),
      // @ts-expect-error the entry of `done` is missing
      statusCell({ value: (o) => o.state, statuses: { open } }),
      // @ts-expect-error a string is not a boolean
      booleanCell({ value: (o) => o.name }),
    ];
    const wrongField: ListReportColumn<Order> = {
      id: 'missing',
      header: 'Missing',
      // @ts-expect-error `o` is an `Order`, not `any`
      cell: statusCell({ value: (o) => o.missing, statuses: { open } }),
    };
    expect([...cells, wrongField]).toHaveLength(5);
  });

  it('infers the row of the link and of the tags and checks the getters', () => {
    const cells: ListReportColumn<Order>['cell'][] = [
      linkCell({ value: (o) => o.name, href: (o) => `/orders/${o.name}`, external: (o) => o.paid === true }),
      tagsCell({ value: (o) => o.tags, max: 3 }),
      // @ts-expect-error a boolean is not the text of a link
      linkCell({ value: (o) => o.paid, href: (o) => o.name }),
      // @ts-expect-error `href` is needed
      linkCell({ value: (o) => o.name }),
      // @ts-expect-error a string is not a list of tags
      tagsCell({ value: (o) => o.name }),
    ];
    const wrongField: ListReportColumn<Order> = {
      id: 'missing',
      header: 'Missing',
      // @ts-expect-error `o` is an `Order`, not `any`
      cell: tagsCell({ value: (o) => o.missing }),
    };
    expect([...cells, wrongField]).toHaveLength(6);
  });
});
