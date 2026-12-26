import { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { exampleStory } from '../../internal/example-story';
import { storyControl } from '../../internal/story-docs';
import { ColumnsReport } from '../ListReport.column-examples';
import type { ListReportColumn, ListReportSort } from '../types';
import { EmptyValue } from './EmptyValue';
import { numberCell } from './number-cell';

interface Item {
  id: string;
  name: string;
  owner: string | null;
  amount: number | null | undefined;
}

// Negative, zero, around a thousand, one value too long for its column and the three absent ones.
const ITEMS: Item[] = [
  { id: 'r1', name: 'Amber', owner: 'Ilaria Pellegrini', amount: 999 },
  { id: 'r2', name: 'Birch', owner: null, amount: 1000 },
  { id: 'r3', name: 'Cedar', owner: 'James Brooks', amount: 9 },
  { id: 'r4', name: 'Delta', owner: 'Ayaka Sasaki', amount: null },
  { id: 'r5', name: 'Ember', owner: null, amount: 10 },
  { id: 'r6', name: 'Fjord', owner: 'Charlotte Sullivan', amount: 1234567890123.45 },
  { id: 'r7', name: 'Grove', owner: 'James Foster', amount: -45.5 },
  { id: 'r8', name: 'Harbor', owner: 'Élodie Martin', amount: 0 },
  { id: 'r9', name: 'Indigo', owner: null, amount: undefined },
  { id: 'r10', name: 'Juniper', owner: 'Ilaria Pellegrini', amount: NaN },
];

const amount = (item: Item) => item.amount;
const getRowId = (item: Item) => item.id;

interface PresetArgs {
  style: 'decimal' | 'percent' | 'currency' | 'unit';
  currency: string;
  locale: string;
  maximumFractionDigits?: number;
  empty: string;
  label: string;
  onSortChange: (sort: ListReportSort) => void;
}

/** The `Intl` options the "Number" story builds from its Controls (the play computes its expectation with them). */
function intlOptions({ style, currency, maximumFractionDigits }: PresetArgs): Intl.NumberFormatOptions {
  return {
    style,
    ...(style === 'currency' && { currency }),
    ...(style === 'unit' && { unit: 'kilogram' }),
    ...(maximumFractionDigits !== undefined && { maximumFractionDigits }),
  };
}

function NumberDemo(args: PresetArgs) {
  const { style, currency, locale, maximumFractionDigits, empty, onSortChange } = args;
  const columns = useMemo<ListReportColumn<Item>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (item) => item.name, minWidth: 140 },
      {
        id: 'amount',
        header: 'Amount',
        accessor: amount,
        cell: numberCell({ value: amount, ...intlOptions({ style, currency, maximumFractionDigits } as PresetArgs), locale, empty }),
        align: 'end',
        width: 140,
      },
    ],
    [style, currency, locale, maximumFractionDigits, empty],
  );
  return <ColumnsReport title="Amounts" rows={ITEMS} columns={columns} getRowId={getRowId} onSortChange={onSortChange} />;
}

function EmptyValueDemo({ label, empty, locale, onSortChange }: PresetArgs) {
  const columns = useMemo<ListReportColumn<Item>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (item) => item.name, width: 90 },
      { id: 'owner', header: 'Owner', accessor: (item) => item.owner, cell: (item) => item.owner ?? <EmptyValue label={label} />, minWidth: 140 },
      { id: 'amount', header: 'Amount', accessor: amount, cell: numberCell({ value: amount, locale, empty }), align: 'end', width: 100 },
    ],
    [label, empty, locale],
  );
  return <ColumnsReport title="Owners" rows={ITEMS} columns={columns} getRowId={getRowId} onSortChange={onSortChange} />;
}

const meta: Meta<PresetArgs> = {
  title: 'Data/Cell presets',
  // The stories drive the presets through a demo wrapper (`Meta<...Args>`); the props table is the one of `EmptyValue`.
  component: EmptyValue as never,
  parameters: { layout: 'fullscreen', docsLazyMount: true, docsLazyHeight: 'min(632px, 100dvh - 72px)' },
  argTypes: {
    label: { control: 'text' },
    style: storyControl({ control: 'radio', options: ['decimal', 'percent', 'currency', 'unit'], description: '`numberCell({ style })`; "unit" shows kilograms' }),
    currency: storyControl({ control: 'select', options: ['EUR', 'USD', 'JPY', 'CHF'], if: { arg: 'style', eq: 'currency' }, description: '`numberCell({ currency })`, used with `style: "currency"`' }),
    locale: storyControl({ control: 'select', options: ['en-US', 'de-DE', 'ja-JP'], description: '`numberCell({ locale })`' }),
    maximumFractionDigits: storyControl({ control: { type: 'number', min: 0, max: 6 }, description: '`numberCell({ maximumFractionDigits })`; empty = the default of `Intl`' }),
    empty: storyControl({ control: 'text', description: '`numberCell({ empty })`: the accessible name of the dash' }),
    onSortChange: storyControl({ control: false, description: '`useListReport({ onSortChange })`' }),
  },
  args: { style: 'currency', currency: 'EUR', locale: 'en-US', empty: 'No amount', label: 'Not assigned', onSortChange: fn() },
};

export default meta;
type Story = StoryObj<PresetArgs>;

/** Copy-paste example: orders with a total in their own currency, and the same dash in a free `cell`. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('CellPresets.example.tsx'),
};

const rowsOf = (canvasElement: HTMLElement) => within(canvasElement).getAllByRole('row').slice(1);
const namesOf = (canvasElement: HTMLElement) => rowsOf(canvasElement).map((row) => within(row).getAllByRole('cell')[0]!.textContent);
const rowNamed = (canvasElement: HTMLElement, name: string) => rowsOf(canvasElement).find((row) => within(row).getAllByRole('cell')[0]!.textContent === name)!;

/** The end of a play: no focus line on the sorted header in the visual baselines. */
const blurFocus = (canvasElement: HTMLElement) => (canvasElement.ownerDocument.activeElement as HTMLElement | null)?.blur();

/**
 * `numberCell`: a number with the options of `Intl.NumberFormat`, one formatter for all the rows, tabular
 * figures, the full text in a tooltip when it is cut, a named dash for an absent value. Use a free `cell`
 * instead when a row needs more than one number or a markup of its own.
 */
export const Number: Story = {
  tags: ['visual'],
  render: (args) => <NumberDemo {...args} />,
  parameters: { controls: { include: ['style', 'currency', 'locale', 'maximumFractionDigits', 'empty', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(ITEMS.length));
    const format = new Intl.NumberFormat(args.locale, intlOptions(args));
    const cellOf = (name: string) => within(rowNamed(canvasElement, name)).getAllByRole('cell')[1]!;
    await expect(cellOf('Birch').textContent).toBe(format.format(1000));
    await expect(within(cellOf('Delta')).getByRole('img', { name: args.empty })).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Amount' }));
    await expect(args.onSortChange).toHaveBeenCalled();
    // By the number, not by the text: 9 before 10, 999 before 1,000, the absent ones last.
    await waitFor(() => expect(namesOf(canvasElement)).toEqual(['Grove', 'Harbor', 'Cedar', 'Ember', 'Amber', 'Birch', 'Fjord', 'Delta', 'Indigo', 'Juniper']));
    blurFocus(canvasElement);
  },
};

/** `EmptyValue` in a free `cell`, with its own `label`, next to a preset with `empty`. */
export const AbsentValue: Story = {
  name: 'Empty value',
  tags: ['visual'],
  render: (args) => <EmptyValueDemo {...args} />,
  parameters: { controls: { include: ['label', 'empty', 'locale', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(ITEMS.length));
    await expect(within(rowNamed(canvasElement, 'Birch')).getByRole('img', { name: args.label })).toBeVisible();
    await expect(within(rowNamed(canvasElement, 'Delta')).getByRole('img', { name: args.empty })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Owner' }));
    await expect(args.onSortChange).toHaveBeenCalled();
    // The rows with no owner go last.
    await waitFor(() => expect(namesOf(canvasElement).slice(-3).sort()).toEqual(['Birch', 'Ember', 'Indigo']));
    blurFocus(canvasElement);
  },
};

/** For the e2e: the stories without their play. */
export const NumberNoPlay: Story = { ...Number, name: 'Number (no play)', tags: ['internal'], play: undefined };
export const AbsentValueNoPlay: Story = { ...AbsentValue, name: 'Empty value (no play)', tags: ['internal'], play: undefined };
