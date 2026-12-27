import { useMemo, type MouseEvent } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { exampleStory } from '../../internal/example-story';
import { internalIcons } from '../../internal/icons';
import { storyControl } from '../../internal/story-docs';
import { storyTextWidth, useStoryRoom } from '../../internal/story-room';
import { ColumnsReport } from '../ListReport.column-examples';
import type { ListReportColumn, ListReportSort } from '../types';
import { booleanCell, type BooleanCellOptions } from './boolean-cell';
import { dateCell, dateTimeCell, type DateTimeCellOptions } from './date-cell';
import { EmptyValue } from './EmptyValue';
import { linkCell } from './link-cell';
import { numberCell } from './number-cell';
import { statusCell, type StatusCellStatus } from './status-cell';
import { tagsCell } from './tags-cell';

interface Item {
  id: string;
  name: string;
  owner: string | null;
  team: string;
  region: string;
  amount: number | null | undefined;
}

// Negative, zero, around a thousand, one value too long for its column and the three absent ones.
const ITEMS: Item[] = [
  { id: 'r1', name: 'Amber', owner: 'Ilaria Pellegrini', team: 'Purchasing', region: 'Northern Europe', amount: 999 },
  { id: 'r2', name: 'Birch', owner: null, team: 'Logistics', region: 'Iberia', amount: 1000 },
  { id: 'r3', name: 'Cedar', owner: 'James Brooks', team: 'Finance', region: 'Central Europe', amount: 9 },
  { id: 'r4', name: 'Delta', owner: 'Ayaka Sasaki', team: 'Sales', region: 'Asia Pacific', amount: null },
  { id: 'r5', name: 'Ember', owner: null, team: 'Support', region: 'Northern Europe', amount: 10 },
  { id: 'r6', name: 'Fjord', owner: 'Charlotte Sullivan', team: 'Purchasing', region: 'North America', amount: 1234567890123.45 },
  { id: 'r7', name: 'Grove', owner: 'James Foster', team: 'Finance', region: 'Iberia', amount: -45.5 },
  { id: 'r8', name: 'Harbor', owner: 'Élodie Martin', team: 'Logistics', region: 'Central Europe', amount: 0 },
  { id: 'r9', name: 'Indigo', owner: null, team: 'Sales', region: 'Asia Pacific', amount: undefined },
  { id: 'r10', name: 'Juniper', owner: 'Ilaria Pellegrini', team: 'Support', region: 'North America', amount: NaN },
];

const amount = (item: Item) => item.amount;
const getRowId = (item: Item) => item.id;

/** Room for the longest text of the columns beside the preset ("Charlotte Sullivan"), and for their headers. */
const COLUMN_ROOM = 138;

/**
 * How many columns fit beside the one of the preset. That one has the width its content needs, the others share the
 * rest equally: a column is shown only when each of them still has the room for its whole text.
 */
const columnsBeside = (presetWidth: number, room: number): number => Math.floor((room - presetWidth) / COLUMN_ROOM);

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
  external: boolean;
  max: number;
  onClick: (event: MouseEvent<HTMLAnchorElement>) => void;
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

const ITEM_DETAILS: ListReportColumn<Item>[] = [
  { id: 'team', header: 'Team', accessor: (item) => item.team },
  { id: 'region', header: 'Region', accessor: (item) => item.region },
];

/** Narrower than the longest amount: the cell cuts it and offers the tooltip. */
const AMOUNT_WIDTH = 140;

function NumberDemo(args: PresetArgs) {
  const { style, currency, locale, maximumFractionDigits, empty, onSortChange } = args;
  const [roomRef, room] = useStoryRoom();
  const beside = columnsBeside(AMOUNT_WIDTH, room);
  const columns = useMemo<ListReportColumn<Item>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (item) => item.name },
      ...ITEM_DETAILS.slice(0, Math.max(0, beside - 1)),
      {
        id: 'amount',
        header: 'Amount',
        accessor: amount,
        cell: numberCell({ value: amount, ...intlOptions({ style, currency, maximumFractionDigits } as PresetArgs), locale, empty }),
        align: 'end',
        width: AMOUNT_WIDTH,
      },
    ],
    [beside, style, currency, locale, maximumFractionDigits, empty],
  );
  return <ColumnsReport roomRef={roomRef} title="Amounts" rows={ITEMS} columns={columns} getRowId={getRowId} onSortChange={onSortChange} />;
}

function EmptyValueDemo({ label, empty, locale, onSortChange }: PresetArgs) {
  const [roomRef, room] = useStoryRoom();
  const beside = columnsBeside(AMOUNT_WIDTH, room);
  // Too narrow for the name and the owner to share the rest: the name and the amount keep to what they need.
  const narrow = beside < 2;
  const columns = useMemo<ListReportColumn<Item>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (item) => item.name, width: narrow ? 90 : undefined },
      { id: 'owner', header: 'Owner', accessor: (item) => item.owner, cell: (item) => item.owner ?? <EmptyValue label={label} />, minWidth: 98 },
      ...ITEM_DETAILS.slice(0, beside >= 3 ? 1 : 0),
      { id: 'amount', header: 'Amount', accessor: amount, cell: numberCell({ value: amount, locale, empty }), align: 'end', width: narrow ? 100 : AMOUNT_WIDTH },
    ],
    [beside, narrow, label, empty, locale],
  );
  return <ColumnsReport roomRef={roomRef} title="Owners" rows={ITEMS} columns={columns} getRowId={getRowId} onSortChange={onSortChange} />;
}

interface Ticket {
  id: string;
  name: string;
  owner: string;
  team: string;
  /** A calendar date. */
  due: string | null;
  /** An instant, as an ISO string. */
  updated: string | null | undefined;
}

// Around midnight UTC (another day on either side), both years, the absent values.
const TICKETS: Ticket[] = [
  { id: 't1', name: 'Amber', owner: 'Ilaria Pellegrini', team: 'Purchasing', due: '2026-06-12', updated: '2026-06-12T00:30:00Z' },
  { id: 't2', name: 'Birch', owner: 'James Brooks', team: 'Logistics', due: '2027-04-02', updated: '2027-04-02T23:30:00Z' },
  { id: 't3', name: 'Cedar', owner: 'Ayaka Sasaki', team: 'Finance', due: '2025-12-01', updated: '2025-12-01T09:05:00Z' },
  { id: 't4', name: 'Delta', owner: 'Charlotte Sullivan', team: 'Sales', due: null, updated: null },
  { id: 't5', name: 'Ember', owner: 'James Foster', team: 'Support', due: '2026-01-31', updated: '2026-01-31T18:45:00Z' },
  { id: 't6', name: 'Fjord', owner: 'Élodie Martin', team: 'Purchasing', due: '2026-09-30', updated: '2026-09-30T12:00:00Z' },
  { id: 't7', name: 'Grove', owner: 'Ayaka Sasaki', team: 'Finance', due: '2026-03-29', updated: '2026-03-29T01:30:00Z' },
  { id: 't8', name: 'Harbor', owner: 'Ilaria Pellegrini', team: 'Logistics', due: '2026-11-18', updated: '2026-11-18T07:15:00Z' },
  { id: 't9', name: 'Indigo', owner: 'James Brooks', team: 'Sales', due: null, updated: undefined },
  { id: 't10', name: 'Juniper', owner: 'Charlotte Sullivan', team: 'Support', due: '2027-01-05', updated: '2027-01-05T16:20:00Z' },
];

const due = (ticket: Ticket) => ticket.due;
const updated = (ticket: Ticket) => ticket.updated;
const getTicketId = (ticket: Ticket) => ticket.id;
const BY_DUE = ['Cedar', 'Ember', 'Grove', 'Amber', 'Fjord', 'Harbor', 'Juniper', 'Birch', 'Delta', 'Indigo'];
// Short names in the Controls (an IANA name has a slash, which a story URL does not carry).
const TIME_ZONES = { UTC: 'UTC', 'Los Angeles': 'America/Los_Angeles', Tokyo: 'Asia/Tokyo' };

/** The columns that follow the ones of the preset, as many as fit. */
const TICKET_DETAILS: ListReportColumn<Ticket>[] = [
  { id: 'owner', header: 'Owner', accessor: (ticket) => ticket.owner },
  { id: 'team', header: 'Team', accessor: (ticket) => ticket.team },
];

function DateDemo({ dateStyle, locale, timeZone, empty, onSortChange }: PresetArgs) {
  const [roomRef, room] = useStoryRoom();
  // A date needs no more than any other column: the four of them share the room.
  const fits = columnsBeside(0, room);
  const narrow = fits < 3;
  const columns = useMemo<ListReportColumn<Ticket>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (ticket) => ticket.name, width: narrow ? 80 : undefined },
      { id: 'due', header: 'Due', accessor: due, cell: dateCell({ value: due, dateStyle, timeZone, locale, empty }), minWidth: 108 },
      { id: 'updated', header: 'Updated', accessor: updated, cell: dateCell({ value: updated, dateStyle, timeZone, locale, empty }), minWidth: 108 },
      ...TICKET_DETAILS.slice(0, fits >= 4 ? 1 : 0),
    ],
    [fits, narrow, dateStyle, timeZone, locale, empty],
  );
  return <ColumnsReport roomRef={roomRef} title="Due dates" rows={TICKETS} columns={columns} getRowId={getTicketId} onSortChange={onSortChange} />;
}

/** The padding of a cell, both sides. */
const CELL_PADDING = 24;

/** The room of the longest time in the column: it changes with the styles, the language and the time zone. */
const dateTimeWidth = ({ dateStyle, timeStyle, locale, timeZone }: Pick<PresetArgs, 'dateStyle' | 'timeStyle' | 'locale' | 'timeZone'>): number => {
  const instants = TICKETS.flatMap((ticket) => ticket.updated ?? []);
  return Math.max(190, storyTextWidth(instants.map((iso) => written({ locale, timeZone }, iso, { dateStyle, timeStyle }))) + CELL_PADDING);
};

function DateTimeDemo({ dateStyle, timeStyle, locale, timeZone, empty, onSortChange }: PresetArgs) {
  const [roomRef, room] = useStoryRoom();
  const width = useMemo(() => dateTimeWidth({ dateStyle, timeStyle, locale, timeZone }), [dateStyle, timeStyle, locale, timeZone]);
  const beside = columnsBeside(width, room);
  // Room for the name alone: the time takes all the rest.
  const narrow = beside < 2;
  const columns = useMemo<ListReportColumn<Ticket>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (ticket) => ticket.name, width: narrow ? 90 : undefined },
      {
        id: 'updated',
        header: 'Updated',
        accessor: updated,
        cell: dateTimeCell({ value: updated, dateStyle, timeStyle, timeZone, locale, empty }),
        width: narrow ? undefined : width,
        minWidth: 180,
      },
      ...TICKET_DETAILS.slice(0, Math.max(0, beside - 1)),
    ],
    [beside, narrow, width, dateStyle, timeStyle, timeZone, locale, empty],
  );
  return <ColumnsReport roomRef={roomRef} title="Last updates" rows={TICKETS} columns={columns} getRowId={getTicketId} onSortChange={onSortChange} />;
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
  requester: string;
  team: string;
  /** Whole euros. */
  total: number;
}

// `archived` stands for a status added by the data after the code was written.
const REQUESTS: Request[] = [
  { id: 'q1', name: 'Amber', state: 'submitted', paid: true, requester: 'Ilaria Pellegrini', team: 'Purchasing', total: 12400 },
  { id: 'q2', name: 'Birch', state: 'approved', paid: false, requester: 'James Brooks', team: 'Logistics', total: 860 },
  { id: 'q3', name: 'Cedar', state: 'rejected', paid: null, requester: 'Ayaka Sasaki', team: 'Finance', total: 3150 },
  { id: 'q4', name: 'Delta', state: null, paid: true, requester: 'Charlotte Sullivan', team: 'Sales', total: 540 },
  { id: 'q5', name: 'Ember', state: 'draft', paid: false, requester: 'James Foster', team: 'Support', total: 7200 },
  { id: 'q6', name: 'Fjord', state: 'on-hold', paid: undefined, requester: 'Élodie Martin', team: 'Purchasing', total: 1980 },
  { id: 'q7', name: 'Grove', state: 'archived' as RequestState, paid: true, requester: 'Ayaka Sasaki', team: 'Finance', total: 430 },
  { id: 'q8', name: 'Harbor', state: 'approved', paid: false, requester: 'Ilaria Pellegrini', team: 'Logistics', total: 9600 },
  { id: 'q9', name: 'Indigo', state: undefined, paid: true, requester: 'James Brooks', team: 'Sales', total: 2750 },
  { id: 'q10', name: 'Juniper', state: 'draft', paid: false, requester: 'Charlotte Sullivan', team: 'Support', total: 610 },
];

const state = (request: Request) => request.state;
const paid = (request: Request) => request.paid;
const getRequestId = (request: Request) => request.id;
const total = (request: Request) => request.total;
const euros = numberCell({ value: total, style: 'currency', currency: 'EUR', maximumFractionDigits: 0, locale: 'en-US' });
/** The columns that follow the one of the preset, as many as fit. */
const REQUEST_DETAILS: ListReportColumn<Request>[] = [
  { id: 'requester', header: 'Requester', accessor: (request) => request.requester },
  { id: 'team', header: 'Team', accessor: (request) => request.team },
  { id: 'total', header: 'Total', accessor: total, cell: euros, align: 'end' },
];

/** Room for every label but the longest: the cell cuts that one and offers the tooltip. */
const STATUS_WIDTH = 180;
/** The checkbox column of a selectable table (the height of a row). */
const SELECTION_WIDTH = 44;

function StatusDemo({ variant, empty, onSortChange, selectable }: PresetArgs & { selectable?: boolean }) {
  const [roomRef, room] = useStoryRoom();
  const beside = columnsBeside(STATUS_WIDTH, room - (selectable ? SELECTION_WIDTH : 0));
  // Room for the name alone: the status takes all the rest.
  const narrow = beside < 2;
  const columns = useMemo<ListReportColumn<Request>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (request) => request.name, width: narrow ? 90 : undefined },
      {
        id: 'state',
        header: 'Status',
        accessor: state,
        cell: statusCell({ value: state, statuses: STATUSES, variant: variant === 'dot' ? 'dot' : 'badge', empty }),
        width: narrow ? undefined : STATUS_WIDTH,
        minWidth: 150,
      },
      ...REQUEST_DETAILS.slice(0, Math.max(0, beside - 1)),
    ],
    [beside, narrow, variant, empty],
  );
  return <ColumnsReport roomRef={roomRef} title="Requests" rows={REQUESTS} columns={columns} getRowId={getRequestId} onSortChange={onSortChange} selectable={selectable} />;
}

/** Room for "Yes", "No" and the header. */
const PAID_WIDTH = 100;

function YesNoDemo({ variant, labels, empty, onSortChange }: PresetArgs) {
  const [roomRef, room] = useStoryRoom();
  const beside = columnsBeside(PAID_WIDTH, room);
  const columns = useMemo<ListReportColumn<Request>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (request) => request.name },
      {
        id: 'paid',
        header: 'Paid',
        accessor: paid,
        cell: booleanCell({ value: paid, labels, variant: variant === 'icon' ? 'icon' : 'text', empty }),
        width: PAID_WIDTH,
      },
      ...REQUEST_DETAILS.slice(0, Math.max(0, beside - 1)),
    ],
    [beside, variant, labels, empty],
  );
  return <ColumnsReport roomRef={roomRef} title="Payments" rows={REQUESTS} columns={columns} getRowId={getRequestId} onSortChange={onSortChange} />;
}

interface Account {
  id: string;
  name: string;
  supplier: string | null | undefined;
  site: string | null | undefined;
  tags: readonly string[] | null | undefined;
  owner: string;
  team: string;
}

// The supplier: one longer than its column, one without an address, one with an address that is never a link, the absent
// ones. The tags: none, one, as many as `max`, more, one longer than its box, a right-to-left one.
const ACCOUNTS: Account[] = [
  { id: 'a1', name: 'Amber', supplier: 'Pellegrini Packaging and Industrial Logistics Ltd', site: '#pellegrini', tags: ['Urgent', 'Export', 'Fragile', 'Insured'], owner: 'Ilaria Pellegrini', team: 'Purchasing' },
  { id: 'a2', name: 'Birch', supplier: 'Brooks Timber', site: '#brooks', tags: ['Export'], owner: 'James Brooks', team: 'Logistics' },
  { id: 'a3', name: 'Cedar', supplier: 'Sasaki Optics', site: 'mailto:orders@sasaki.example', tags: ['Fragile', 'Insured'], owner: 'Ayaka Sasaki', team: 'Finance' },
  { id: 'a4', name: 'Delta', supplier: null, site: '#delta', tags: null, owner: 'Charlotte Sullivan', team: 'Sales' },
  { id: 'a5', name: 'Ember', supplier: 'Foster Foods', site: null, tags: ['VIP', 'Needs the approval of the regional team', 'Export'], owner: 'James Foster', team: 'Support' },
  { id: 'a6', name: 'Fjord', supplier: 'Martin Marine', site: '#martin', tags: [], owner: 'Élodie Martin', team: 'Purchasing' },
  { id: 'a7', name: 'Grove', supplier: 'Unsafe Imports', site: ' JavaScript:alert(1)', tags: ['Urgent', 'Export', 'Urgent'], owner: 'Ayaka Sasaki', team: 'Finance' },
  { id: 'a8', name: 'Harbor', supplier: 'Aster Glass', site: '#aster', tags: ['قابل للكسر', 'Export', 'تأمين'], owner: 'Ilaria Pellegrini', team: 'Logistics' },
  { id: 'a9', name: 'Indigo', supplier: undefined, site: undefined, tags: undefined, owner: 'James Brooks', team: 'Sales' },
  { id: 'a10', name: 'Juniper', supplier: 'Nordic Paper', site: '#nordic', tags: ['Export', 'Insured', 'Fragile'], owner: 'Charlotte Sullivan', team: 'Support' },
];

const supplier = (account: Account) => account.supplier;
const tagsOf = (account: Account) => account.tags;
const getAccountId = (account: Account) => account.id;
const ACCOUNT_DETAILS: ListReportColumn<Account>[] = [
  { id: 'owner', header: 'Owner', accessor: (account) => account.owner },
  { id: 'team', header: 'Team', accessor: (account) => account.team },
];

/** Room for every supplier but the longest. */
const LINK_WIDTH = 200;

function LinkDemo({ external, empty, onClick, onSortChange }: PresetArgs) {
  const [roomRef, room] = useStoryRoom();
  const beside = columnsBeside(LINK_WIDTH, room - SELECTION_WIDTH);
  const narrow = beside < 2;
  const columns = useMemo<ListReportColumn<Account>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (account) => account.name, width: narrow ? 90 : undefined },
      {
        id: 'supplier',
        header: 'Supplier',
        accessor: supplier,
        cell: linkCell({
          value: supplier,
          href: (account) => account.site,
          external,
          empty,
          // The link of a router, which navigates without leaving the page.
          render: (props) => (
            <a
              {...props}
              href={props.href}
              onClick={(event) => {
                event.preventDefault();
                onClick(event);
              }}
            >
              {props.children}
            </a>
          ),
        }),
        width: narrow ? undefined : LINK_WIDTH,
        minWidth: 150,
      },
      ...ACCOUNT_DETAILS.slice(0, Math.max(0, beside - 1)),
    ],
    [beside, narrow, external, empty, onClick],
  );
  return <ColumnsReport roomRef={roomRef} title="Suppliers" rows={ACCOUNTS} columns={columns} getRowId={getAccountId} onSortChange={onSortChange} selectable />;
}

/** Room for two tags and the "+N" button. */
const TAGS_WIDTH = 230;

function TagsDemo({ max, empty, onSortChange }: PresetArgs) {
  const [roomRef, room] = useStoryRoom();
  const beside = columnsBeside(TAGS_WIDTH, room - SELECTION_WIDTH);
  const narrow = beside < 2;
  const columns = useMemo<ListReportColumn<Account>[]>(
    () => [
      { id: 'name', header: 'Name', accessor: (account) => account.name, width: narrow ? 90 : undefined },
      {
        id: 'tags',
        header: 'Tags',
        // A text to sort and search by; a row without tags goes last.
        accessor: (account) => account.tags?.join(', ') || null,
        cell: tagsCell({ value: tagsOf, max, empty }),
        width: narrow ? undefined : TAGS_WIDTH,
        minWidth: 150,
      },
      ...ACCOUNT_DETAILS.slice(0, Math.max(0, beside - 1)),
    ],
    [beside, narrow, max, empty],
  );
  return <ColumnsReport roomRef={roomRef} title="Shipments" rows={ACCOUNTS} columns={columns} getRowId={getAccountId} onSortChange={onSortChange} selectable />;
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
    external: storyControl({ control: 'boolean', description: '`linkCell({ external })`' }),
    max: storyControl({ control: { type: 'number', min: 1, max: 5 }, description: '`tagsCell({ max })`: the tags before "+N"' }),
    onClick: storyControl({ control: false, description: 'The click on the link that `linkCell({ render })` returns' }),
    onSortChange: storyControl({ control: false, description: '`useListReport({ onSortChange })`' }),
  },
  args: { style: 'currency', currency: 'EUR', locale: 'en-US', empty: 'No amount', label: 'Not assigned', dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC', variant: 'badge', labels: { yes: 'Yes', no: 'No' }, external: false, max: 2, onClick: fn(), onSortChange: fn() },
};

export default meta;
type Story = StoryObj<PresetArgs>;

/** Copy-paste example: orders with a total in their own currency, and the same dash in a free `cell`. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('CellPresets.example.tsx', {}, { layout: 'padded' }),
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
    // The amount is the last column, whatever the screen shows before it.
    const cellOf = (name: string) => within(rowNamed(canvasElement, name)).getAllByRole('cell').at(-1)!;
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
const written = ({ locale, timeZone }: Pick<PresetArgs, 'locale' | 'timeZone'>, iso: string, options: Intl.DateTimeFormatOptions) =>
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

/** The rows of a selectable table: the first cell is the checkbox. */
const accountRow = (canvasElement: HTMLElement, name: string) => rowsOf(canvasElement).find((row) => within(row).getAllByRole('cell')[1]!.textContent === name)!;
const accountNames = (canvasElement: HTMLElement) => rowsOf(canvasElement).map((row) => within(row).getAllByRole('cell')[1]!.textContent);

/**
 * `linkCell`: a link to the record or to a site, here through the link of a router (`render`). An address that would run a
 * script ("Unsafe Imports") is plain text. Use a free `cell` instead for a link with an icon or two links.
 */
export const Link: Story = {
  tags: ['visual'],
  args: { empty: 'No supplier' },
  render: (args) => <LinkDemo {...args} />,
  parameters: { controls: { include: ['external', 'empty', 'onClick', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(ACCOUNTS.length));
    const link = within(accountRow(canvasElement, 'Birch')).getByRole('link', { name: args.external ? 'Brooks Timber (opens in a new tab)' : 'Brooks Timber' });
    await userEvent.click(link);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(within(accountRow(canvasElement, 'Birch')).getByRole('checkbox')).not.toBeChecked();
    await expect(within(accountRow(canvasElement, 'Grove')).queryByRole('link')).toBeNull();
    await expect(within(accountRow(canvasElement, 'Delta')).getByRole('img', { name: args.empty })).toBeVisible();

    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Supplier' }));
    await expect(args.onSortChange).toHaveBeenCalled();
    await waitFor(() => expect(accountNames(canvasElement)).toEqual(['Harbor', 'Birch', 'Ember', 'Fjord', 'Juniper', 'Amber', 'Cedar', 'Grove', 'Delta', 'Indigo']));
    blurFocus(canvasElement);
  },
};

/**
 * `tagsCell`: the first tags, then a "+N" button that names the others and shows them on hover, on keyboard focus, and on
 * a click or a tap. Use a free `cell` instead for tags with a colour of their own or that can be removed.
 */
export const Tags: Story = {
  tags: ['visual'],
  args: { empty: 'No tags' },
  render: (args) => <TagsDemo {...args} />,
  parameters: { controls: { include: ['max', 'empty', 'onSortChange'] } },
  play: async ({ args, canvasElement }) => {
    await waitFor(() => expect(rowsOf(canvasElement).length).toBe(ACCOUNTS.length));
    const page = within(canvasElement.ownerDocument.body);
    const hidden = ACCOUNTS[0]!.tags!.slice(args.max);
    if (hidden.length > 0) {
      const more = within(accountRow(canvasElement, 'Amber')).getByRole('button', { name: `${hidden.length} more: ${hidden.join(', ')}` });
      await expect(page.queryByRole('tooltip')).toBeNull();
      within(accountRow(canvasElement, 'Amber')).getByRole('checkbox').focus();
      await userEvent.tab();
      await expect(more).toHaveFocus();
      await waitFor(() => expect(page.getByRole('tooltip')).toHaveTextContent(hidden.join(', ')));
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(page.queryByRole('tooltip')).toBeNull());
      await expect(more).toHaveFocus();
    }
    await expect(within(accountRow(canvasElement, 'Fjord')).getByRole('img', { name: args.empty })).toBeVisible();

    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Tags' }));
    await expect(args.onSortChange).toHaveBeenCalled();
    await waitFor(() => expect(accountNames(canvasElement).slice(-3)).toEqual(['Delta', 'Fjord', 'Indigo']));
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
export const LinkNoPlay: Story = { ...Link, name: 'Link (no play)', tags: ['internal'], play: undefined };
export const TagsNoPlay: Story = { ...Tags, name: 'Tags (no play)', tags: ['internal'], play: undefined };
