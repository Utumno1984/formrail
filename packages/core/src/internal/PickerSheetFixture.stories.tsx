// Internal fixture of the phone surface of the picking controls (#802), before any of them uses it: a stand-in field
// that opens `PickerSheet` as a control will, in the page, a Dialog or a side Sheet. The page is taller than the
// viewport, so a scroll caused by a focus is visible. Driven by `e2e/picker-sheet.spec.ts`.
import { StrictMode, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { useOverlayPresentation, type OverlayPresentationPreference } from '../overlay/presentation';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { PickerActions, PickerEmpty, PickerGroup, PickerLoading, PickerOption, PickerSearch } from './picker-parts';
import { openInGesture, PickerSheet } from './picker-sheet';

interface FixtureArgs {
  presentation: OverlayPresentationPreference;
  search: boolean;
  footer: boolean;
  rows: number;
  inside: 'page' | 'dialog' | 'sheet';
  strict: boolean;
  title: string;
  /** What has the focus at the opening: the search of a control to type in, the list of one to choose from. */
  start: 'search' | 'list';
  data: keyof typeof DATA;
  multiple: boolean;
  clearable: boolean;
  /** The text of "Clear" with more than one value. */
  clearLabel: string;
  groups: boolean;
  loading: boolean;
  /** Chosen at the start, by position. */
  chosen: number[];
  /** Position of an option that cannot be chosen. */
  unavailable: number;
  query: string;
  opened: boolean;
}

/** Label, second line, group. */
type Row = readonly [string, string?, string?];
const DATA = {
  numbered: [] as Row[],
  cities: [
    ['Milan', 'Lombardy, Italy', 'Italy'],
    ['Modena', 'Emilia-Romagna, Italy', 'Italy'],
    ['Monaco', 'Monaco', 'France'],
    ['Montpellier', 'Occitanie, France', 'France'],
    ['Munich', 'Bavaria, Germany', 'Germany'],
    ['Madrid', 'Community of Madrid, Spain', 'Other countries'],
    ['Malaga', 'Andalusia, Spain', 'Other countries'],
    ['Manchester', 'England, United Kingdom', 'Other countries'],
    ['Marseille', 'Provence, France', 'Other countries'],
    ['Mannheim', 'Baden-Württemberg, Germany', 'Other countries'],
    ['Murcia', 'Region of Murcia, Spain', 'Other countries'],
    ['Metz', 'Grand Est, France', 'Other countries'],
    ['Maastricht', 'Limburg, Netherlands', 'Other countries'],
    ['Malmö', 'Skåne, Sweden', 'Other countries'],
  ] as Row[],
  terms: [
    'Immediate payment',
    'Net 7 days from receipt of the goods, with 2% discount if paid by bank transfer',
    ...[14, 30].map((n) => `Net ${n} days`),
    'Net 30 days, end of month',
    ...[45, 60].map((n) => `Net ${n} days`),
    'Net 60 days, end of month',
    'Net 90 days',
    'Cash on delivery',
    'Cash in advance',
    'Letter of credit',
    'Direct debit',
    'Bank transfer on receipt',
  ].map((label): Row => [label]),
  priorities: ['Low', 'Normal', 'High', 'Urgent'].map((label): Row => [label]),
};

function Picker(args: FixtureArgs) {
  const { presentation: preference, search, footer, rows, title, start, data, multiple, clearable, groups, loading, unavailable } = args;
  const [open, setOpen] = useState(args.opened);
  const all = data === 'numbered' ? Array.from({ length: rows }, (_, i): Row => [`City ${i + 1}`]) : DATA[data];
  const [value, setValue] = useState(() => args.chosen.flatMap((i) => all[i]?.[0] ?? []));
  const [query, setQuery] = useState(args.query);
  const [active, setActive] = useState<string>();
  const presentation = useOverlayPresentation(preference, open);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const show = () => {
    setQuery(args.query);
    setActive(undefined);
    setOpen(true);
  };
  const shown = all.filter(([label]) => label.toLowerCase().includes(query.toLowerCase()));
  const choose = (label: string) => {
    if (label === all[unavailable]?.[0]) return;
    if (multiple) return setValue((now) => (now.includes(label) ? now.filter((other) => other !== label) : [...now, label]));
    setValue([label]);
    setOpen(false);
  };
  // The least of a keyboard: the controls bring theirs.
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      const from = shown.findIndex(([label]) => label === (active ?? value[0]));
      const next = shown[Math.max(0, Math.min(shown.length - 1, from + step))]?.[0];
      flushSync(() => setActive(next));
      listRef.current?.querySelector('[data-rop-key-active]')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && active) choose(active);
  };
  const option = ([label, description]: Row) => (
    <PickerOption
      key={label}
      id={`option-${label}`}
      label={label}
      description={label === all[unavailable]?.[0] ? 'Not available for this order' : description}
      disabled={label === all[unavailable]?.[0]}
      selected={value.includes(label)}
      multiple={multiple}
      data-rop-key-active={label === active ? '' : undefined}
      onClick={() => choose(label)}
    />
  );
  const keys = { onKeyDown, 'aria-activedescendant': active && `option-${active}` };
  const list = (
    <div
      ref={listRef}
      role="listbox"
      aria-label={title}
      aria-multiselectable={multiple || undefined}
      aria-busy={loading || undefined}
      tabIndex={start === 'list' ? 0 : undefined}
      style={{ outline: 'none' }}
      {...(start === 'list' ? keys : undefined)}
    >
      {loading ? (
        <PickerLoading twoLines={data === 'cities'} />
      ) : groups
        ? [...new Set(shown.map((row) => row[2]!))].map((name) => (
            <PickerGroup key={name} label={name}>
              {shown.filter((row) => row[2] === name).map(option)}
            </PickerGroup>
          ))
        : shown.map(option)}
    </div>
  );
  const clear = () => {
    setValue([]);
    if (!multiple) setOpen(false);
  };
  const clearAction = clearable && value.length > 0 ? <PickerActions count={value.length} onClear={clear} /> : undefined;
  const first = start === 'list' ? listRef : searchRef;
  return (
    <>
      <Field label={title} help="Opens the list of the cities">
        <Input
          ref={fieldRef}
          inputMode="none"
          value={value.join(', ')}
          onChange={() => undefined}
          data-form={presentation}
          onClick={(event) => openInGesture(event, show, first, fieldRef)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) openInGesture(event, show, searchRef, fieldRef);
          }}
        />
        <PickerSheet
          open={open && presentation === 'sheet'}
          onOpenChange={setOpen}
          title={title}
          initialFocusRef={first}
          listTakesFocus={start === 'list'}
          returnFocusRef={fieldRef}
          search={search ? <PickerSearch ref={searchRef} value={query} onValueChange={setQuery} {...keys} /> : undefined}
          footer={
            multiple ? (
              <PickerActions count={value.length} onClear={clear} clearLabel={args.clearLabel} onDone={() => setOpen(false)} />
            ) : footer ? (
              <PickerActions count={1} onClear={() => setOpen(false)} clearLabel="Done" />
            ) : (
              clearAction
            )
          }
          footerYields={!multiple && !footer}
        >
          {loading || shown.length > 0 ? (
            list
          ) : query ? (
            <PickerEmpty title={`No results for “${query}”`} help="Check the spelling or try fewer letters." onClear={() => setQuery('')} />
          ) : (
            <PickerEmpty title="No results" />
          )}
        </PickerSheet>
        {open && presentation === 'popover' ? <div data-presentation="popover">{list}</div> : null}
      </Field>
      <Button onClick={() => setTimeout(show, 0)}>Open from code</Button>
    </>
  );
}

function Fixture(args: FixtureArgs) {
  let picker = <Picker {...args} />;
  if (args.strict) picker = <StrictMode>{picker}</StrictMode>;
  if (args.inside === 'dialog') {
    picker = (
      <Dialog>
        <DialogTrigger asChild>
          <Button>Edit order</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Order</DialogTitle>
          </DialogHeader>
          <DialogBody>{picker}</DialogBody>
        </DialogContent>
      </Dialog>
    );
  }
  if (args.inside === 'sheet') {
    picker = (
      <Sheet>
        <SheetTrigger asChild>
          <Button>Edit order</Button>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Order</SheetTitle>
          </SheetHeader>
          <SheetBody>{picker}</SheetBody>
        </SheetContent>
      </Sheet>
    );
  }
  return <div style={{ minHeight: '300vh', paddingTop: 200 }}>{picker}</div>;
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/PickerSheetFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  args: {
    presentation: 'auto', search: true, footer: false, rows: 200, inside: 'page', strict: false, title: 'City',
    start: 'search', data: 'numbered', multiple: false, clearable: false, clearLabel: 'Clear', groups: false, loading: false, chosen: [], unavailable: -1, query: '', opened: false,
  },
  argTypes: {
    presentation: { control: 'radio', options: ['auto', 'popover', 'sheet'] },
    start: { control: 'radio', options: ['search', 'list'] },
    data: { control: 'radio', options: Object.keys(DATA) },
    inside: { control: 'radio', options: ['page', 'dialog', 'sheet'] },
  },
  render: (args) => <Fixture {...args} />,
};

export default meta;
type Story = StoryObj<FixtureArgs>;

/** No play function: the e2e tests drive it with real input and through its args. */
export const Manual: Story = {};
/** No search: the panel is as tall as its content. */
export const WithoutSearch: Story = { args: { search: false, rows: 3 } };
/** A row of actions below the list. */
export const WithFooter: Story = { args: { footer: true } };
export const InsideDialog: Story = { args: { inside: 'dialog' } };
export const InsideSheet: Story = { args: { inside: 'sheet' } };

// The look, open from the start. `sheet` at every width: the form itself is the one of a phone.
// The pictures are of the screen: the page below it is there only for the scroll tests.
const open: Partial<FixtureArgs> = { opened: true, presentation: 'sheet', start: 'list', data: 'cities', chosen: [1] };
/** A control to choose from: the list has the focus, the chosen city a check. */
export const Single: Story = { args: { ...open }, tags: ['visual', 'visual-viewport-only'] };
/** More than one value: a box for each, and the actions. */
export const Multiple: Story = { args: { ...open, title: 'Cities', multiple: true, chosen: [0, 1] }, tags: ['visual', 'visual-viewport-only'] };
/** Under the titles of the groups, with a city that cannot be chosen. */
export const Groups: Story = { args: { ...Multiple.args, groups: true, unavailable: 3 }, tags: ['visual', 'visual-viewport-only', 'visual-forced-colors'] };
/** Few options: no search, as tall as its content. */
export const FewOptions: Story = { args: { ...open, title: 'Priority', data: 'priorities', search: false, clearable: true } };
/** Nothing found, with the focus in the search. */
export const NoResults: Story = { args: { ...open, start: 'search', query: 'mzk' }, tags: ['visual', 'visual-viewport-only'] };
/** The first loading. */
export const Loading: Story = { args: { ...open, loading: true }, tags: ['visual', 'visual-viewport-only'] };
