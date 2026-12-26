import { useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { exampleStory } from '../../internal/example-story';
import { internalIcons } from '../../internal/icons';
import { storyControl } from '../../internal/story-docs';
import { ColumnsReport } from '../ListReport.column-examples';
import type { ListReportColumn, ListReportSort } from '../types';
import { booleanCell, type BooleanCellOptions } from './boolean-cell';
import { dateCell, dateTimeCell, type DateTimeCellOptions } from './date-cell';
import { EmptyValue } from './EmptyValue';
import { numberCell } from './number-cell';
import { statusCell, type StatusCellStatus } from './status-cell';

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
  dateStyle: NonNullable<DateTimeCellOptions<Item>['dateStyle']>;
  timeStyle: NonNullable<DateTimeCellOptions<Item>['timeStyle']>;
  timeZone: string;
  variant: 'badge' | 'dot' | 'text' | 'icon';
  labels: NonNullable<BooleanCellOptions<Item>['labels']>;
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

interface Ticket {
  id: string;
  name: string;
  /** A calendar date. */
  due: string | null;
  /** An instant, as an ISO string. */
  updated: string | null | undefined;
}

// Around midnight UTC (another day on either side), both years, the absent values.
const TICKETS: Ticket[] = [
  { id: 't1', name: 'Amber', due: '2026-06-12', updated: '2026-06-12T00:30:00Z' },
  { id: 't2', name: 'Birch', due: '2027-04-02', updated: '2027-04-02T23:30:00Z' },
  { id: 't3', name: 'Cedar', due: '2025-12-01', updated: '2025-12-01T09:05:00Z' },
  { id: 't4', name: 'Delta', due: null, updated: null },
  { id: 't5', name: 'Ember', due: '2026-01-31', updated: '2026-01-31T18:45:00Z' },
  { id: 't6', name: 'Fjord', due: '2026-09-30', updated: '2026-09-30T12:00:00Z' },
  { id: 't7', name: 'Grove', due: '2026-03-29', updated: '2026-03-29T01:30:00Z' },
  { id: 't8', name: 'Harbor', due: '2026-11-18', updated: '2026-11-18T07:15:00Z' },
  { id: 't9', name: 'Indigo', due: null, updated: undefined },
  { id: 't10', name: 'Juniper', due: '2027-01-05', updated: '2027-01-05T16:20:00Z' },
];

const due = (ticket: Ticket) => ticket.due;
const updated = (ticket: Ticket) => ticket.updated;
const getTicketId = (ticket: Ticket) => ticket.id;
const BY_DUE = ['Cedar', 'Ember', 'Grove', 'Amber', 'Fjord', 'Harbor', 'Juniper', 'Birch', 'Delta', 'Indigo'];
// Short names in the Controls (an IANA name has a slash, which a story URL does not carry).
const TIME_ZONES = { UTC: 'UTC', 'Los Angeles': 'America/Los_Angeles', Tokyo: 'Asia/Tokyo' };

function DateDemo({ dateStyle, locale, timeZone, empty, onSortChange }: PresetArgs) {
  const columns = useMemo<ListReportColumn<Ticket>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (ticket) => ticket.name, width: 90 },
      { id: 'due', header: 'Due', accessor: due, cell: dateCell({ value: due, dateStyle, timeZone, locale, empty }), width: 120 },
      { id: 'updated', header: 'Updated', accessor: updated, cell: dateCell({ value: updated, dateStyle, timeZone, locale, empty }), minWidth: 120 },
    ],
    [dateStyle, timeZone, locale, empty],
  );
  return <ColumnsReport title="Due dates" rows={TICKETS} columns={columns} getRowId={getTicketId} onSortChange={onSortChange} />;
}

function DateTimeDemo({ dateStyle, timeStyle, locale, timeZone, empty, onSortChange }: PresetArgs) {
  const columns = useMemo<ListReportColumn<Ticket>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (ticket) => ticket.name, width: 90 },
      { id: 'updated', header: 'Updated', accessor: updated, cell: dateTimeCell({ value: updated, dateStyle, timeStyle, timeZone, locale, empty }), minWidth: 210 },
    ],
    [dateStyle, timeStyle, timeZone, locale, empty],
  );
  return <ColumnsReport title="Last updates" rows={TICKETS} columns={columns} getRowId={getTicketId} onSortChange={onSortChange} />;
}

type RequestState = 'approved' | 'draft' | 'rejected' | 'on-hold' | 'submitted';

// One status per tone; the last label is longer than its column.
const STATUSES: Record<RequestState, StatusCellStatus> = {
  approved: { label: 'Completed', tone: 'success', icon: internalIcons.success },
  draft: { label: 'Draft', tone: 'neutral' },
  rejected: { label: 'Rejected', tone: 'error', icon: internalIcons.error },
  'on-hold': { label: 'On hold', tone: 'warning', icon: internalIcons.warning },
  submitted: { label: 'Waiting for the approval of the regional finance team', tone: 'info', icon: internalIcons.info },
};

interface Request {
  id: string;
  name: string;
  state: RequestState | null | undefined;
  paid: boolean | null | undefined;
}

// `archived` stands for a status added by the data after the code was written.
const REQUESTS: Request[] = [
  { id: 'q1', name: 'Amber', state: 'submitted', paid: true },
  { id: 'q2', name: 'Birch', state: 'approved', paid: false },
  { id: 'q3', name: 'Cedar', state: 'rejected', paid: null },
  { id: 'q4', name: 'Delta', state: null, paid: true },
  { id: 'q5', name: 'Ember', state: 'draft', paid: false },
  { id: 'q6', name: 'Fjord', state: 'on-hold', paid: undefined },
  { id: 'q7', name: 'Grove', state: 'archived' as RequestState, paid: true },
  { id: 'q8', name: 'Harbor', state: 'approved', paid: false },
  { id: 'q9', name: 'Indigo', state: undefined, paid: true },
  { id: 'q10', name: 'Juniper', state: 'draft', paid: false },
];

const state = (request: Request) => request.state;
const paid = (request: Request) => request.paid;
const getRequestId = (request: Request) => request.id;

function StatusDemo({ variant, empty, onSortChange, selectable }: PresetArgs & { selectable?: boolean }) {
  const columns = useMemo<ListReportColumn<Request>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (request) => request.name, width: 90 },
      {
        id: 'state',
        header: 'Status',
        accessor: state,
        cell: statusCell({ value: state, statuses: STATUSES, variant: variant === 'dot' ? 'dot' : 'badge', empty }),
        width: 200,
      },
    ],
    [variant, empty],
  );
  return <ColumnsReport title="Requests" rows={REQUESTS} columns={columns} getRowId={getRequestId} onSortChange={onSortChange} selectable={selectable} />;
}

function YesNoDemo({ variant, labels, empty, onSortChange }: PresetArgs) {
  const columns = useMemo<ListReportColumn<Request>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (request) => request.name, minWidth: 140 },
      {
        id: 'paid',
        header: 'Paid',
        accessor: paid,
        cell: booleanCell({ value: paid, labels, variant: variant === 'icon' ? 'icon' : 'text', empty }),
        width: 120,
      },
    ],
    [variant, labels, empty],
  );
  return <ColumnsReport title="Payments" rows={REQUESTS} columns={columns} getRowId={getRequestId} onSortChange={onSortChange} />;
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
    locale: storyControl({ control: 'select', options: ['en-US', 'de-DE', 'ja-JP'], description: '`locale` of the preset' }),
    dateStyle: storyControl({ control: 'radio', options: ['full', 'long', 'medium', 'short'], description: '`dateCell({ dateStyle })`' }),
    timeStyle: storyControl({ control: 'radio', options: ['full', 'long', 'medium', 'short'], description: '`dateTimeCell({ timeStyle })`' }),
    timeZone: storyControl({ control: 'select', options: Object.keys(TIME_ZONES), mapping: TIME_ZONES, description: '`timeZone` of the preset: moves instants, never a date-only value' }),
    maximumFractionDigits: storyControl({ control: { type: 'number', min: 0, max: 6 }, description: '`numberCell({ maximumFractionDigits })`; empty = the default of `Intl`' }),
    empty: storyControl({ control: 'text', description: '`empty` of the preset: the accessible name of the dash' }),
    variant: storyControl({ control: 'radio', options: ['badge', 'dot'], description: '`statusCell({ variant })`' }),
    labels: storyControl({ control: 'object', description: '`booleanCell({ labels })`' }),
    onSortChange: storyControl({ control: false, description: '`useListReport({ onSortChange })`' }),
  },
  args: { style: 'currency', currency: 'EUR', locale: 'en-US', empty: 'No amount', label: 'Not assigned', dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC', variant: 'badge', labels: { yes: 'Yes', no: 'No' }, onSortChange: fn() },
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

/** The text `Intl` writes for one value with the story's arguments. */
const written = ({ locale, timeZone }: PresetArgs, iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { timeZone, ...options }).format(new globalThis.Date(iso));

/** Sorts by the column and checks the order of the raw values (not of the texts), then one dash. */
async function sortByColumn(args: PresetArgs, canvasElement: HTMLElement, column: string) {
  await userEvent.click(within(canvasElement).getByRole('button', { name: column }));
  await expect(args.onSortChange).toHaveBeenCalled();
  await waitFor(() => expect(namesOf(canvasElement)).toEqual(BY_DUE));
  await expect(within(rowNamed(canvasElement, 'Delta')).getAllByRole('img', { name: args.empty })[0]).toBeVisible();
  blurFocus(canvasElement);
}

/**
 * `dateCell`: a date written by `Intl.DateTimeFormat` in a `<time>`. A date-only value keeps its day in every
 * time zone; an instant is shown in `timeZone`. Use a free `cell` instead for a relative or computed text.
 */
export const Date: Story = {
  tags: ['visual'],
  args: { empty: 'No date' },
  render: (args) => <DateDemo {...args} />,
  parameters: { controls: { include: ['dateStyle', 'locale', 'timeZone', 'empty', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(TICKETS.length));
    const [, dueCell, updatedCell] = within(rowNamed(canvasElement, 'Amber')).getAllByRole('cell');
    await expect(dueCell!.textContent).toBe(written(args, '2026-06-12', { dateStyle: args.dateStyle, timeZone: 'UTC' }));
    await expect(updatedCell!.textContent).toBe(written(args, '2026-06-12T00:30:00Z', { dateStyle: args.dateStyle }));
    await sortByColumn(args, canvasElement, 'Due');
  },
};

/** `dateTimeCell`: an instant with its time, in `timeZone`. For a value without a time use `dateCell`. */
export const DateWithTime: Story = {
  name: 'Date with time',
  tags: ['visual'],
  args: { empty: 'No date' },
  render: (args) => <DateTimeDemo {...args} />,
  parameters: { controls: { include: ['dateStyle', 'timeStyle', 'locale', 'timeZone', 'empty', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(TICKETS.length));
    const cell = within(rowNamed(canvasElement, 'Amber')).getAllByRole('cell')[1]!;
    await expect(cell.textContent).toBe(written(args, '2026-06-12T00:30:00Z', { dateStyle: args.dateStyle, timeStyle: args.timeStyle }));
    await sortByColumn(args, canvasElement, 'Updated');
  },
};

/**
 * `statusCell`: one label and tone per status, as a badge or a dot, always with its text. Use a free `cell`
 * instead when the status needs an action or more than one value.
 */
export const Status: Story = {
  tags: ['visual'],
  args: { empty: 'No status' },
  render: (args) => <StatusDemo {...args} />,
  parameters: { controls: { include: ['variant', 'empty', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(REQUESTS.length));
    const cellOf = (name: string) => within(rowNamed(canvasElement, name)).getAllByRole('cell')[1]!;
    await expect(cellOf('Birch').textContent).toBe('Completed');
    await expect(cellOf('Grove').textContent).toBe('archived');
    await expect(within(cellOf('Delta')).getByRole('img', { name: args.empty })).toBeVisible();

    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Status' }));
    await expect(args.onSortChange).toHaveBeenCalled();
    // By the value (`approved`, `archived`, `draft`...), not by the label; the absent ones last.
    await waitFor(() => expect(namesOf(canvasElement)).toEqual(['Birch', 'Harbor', 'Grove', 'Ember', 'Juniper', 'Fjord', 'Cedar', 'Amber', 'Delta', 'Indigo']));
    blurFocus(canvasElement);
  },
};

/** `booleanCell`: yes, no and unknown are three different things. Use a free `cell` instead to let the user change it. */
export const YesNo: Story = {
  name: 'Yes / no',
  tags: ['visual'],
  args: { variant: 'text', empty: 'Unknown' },
  argTypes: { variant: storyControl({ control: 'radio', options: ['text', 'icon'], description: '`booleanCell({ variant })`' }) },
  render: (args) => <YesNoDemo {...args} />,
  parameters: { controls: { include: ['variant', 'labels', 'empty', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(REQUESTS.length));
    const cellOf = (name: string) => within(rowNamed(canvasElement, name)).getAllByRole('cell')[1]!;
    const expectValue = async (name: string, label: string) => {
      if (args.variant === 'icon') await expect(within(cellOf(name)).getByRole('img', { name: label })).toBeVisible();
      else await expect(cellOf(name).textContent).toBe(label);
    };
    await expectValue('Amber', args.labels.yes ?? 'Yes');
    await expectValue('Birch', args.labels.no ?? 'No');
    await expect(within(cellOf('Cedar')).getByRole('img', { name: args.empty })).toBeVisible();

    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Paid' }));
    await expect(args.onSortChange).toHaveBeenCalled();
    // `false` before `true`, the unknown ones last.
    await waitFor(() => expect(namesOf(canvasElement)).toEqual(['Birch', 'Ember', 'Harbor', 'Juniper', 'Amber', 'Delta', 'Grove', 'Indigo', 'Cedar', 'Fjord']));
    blurFocus(canvasElement);
  },
};

/** For the e2e: the stories without their play. */
export const NumberNoPlay: Story = { ...Number, name: 'Number (no play)', tags: ['internal'], play: undefined };
export const AbsentValueNoPlay: Story = { ...AbsentValue, name: 'Empty value (no play)', tags: ['internal'], play: undefined };
export const DateNoPlay: Story = { ...Date, name: 'Date (no play)', tags: ['internal'], play: undefined };
export const DateWithTimeNoPlay: Story = { ...DateWithTime, name: 'Date with time (no play)', tags: ['internal'], play: undefined };
export const StatusNoPlay: Story = { ...Status, name: 'Status (no play)', tags: ['internal'], play: undefined };
export const YesNoNoPlay: Story = { ...YesNo, name: 'Yes / no (no play)', tags: ['internal'], play: undefined };
/** Selectable rows, for the contrast of the dots on a hovered and a selected row. */
export const StatusSelectableNoPlay: Story = { ...StatusNoPlay, name: 'Status, selectable (no play)', render: (args) => <StatusDemo {...args} selectable /> };
