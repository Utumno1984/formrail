// Internal fixture of the phone surface of the picking controls (#802), before any of them uses it: a stand-in field
// that opens `PickerSheet` as a control will, in the page, a Dialog or a side Sheet. The page is taller than the
// viewport, so a scroll caused by a focus is visible. Driven by `e2e/picker-sheet.spec.ts`.
import { StrictMode, useRef, useState, type KeyboardEvent } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { useOverlayPresentation, type OverlayPresentationPreference } from '../overlay/presentation';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { openInGesture, PickerSheet } from './picker-sheet';

interface FixtureArgs {
  presentation: OverlayPresentationPreference;
  search: boolean;
  footer: boolean;
  rows: number;
  inside: 'page' | 'dialog' | 'sheet';
  strict: boolean;
  longTitle: boolean;
}

const LONG_TITLE = 'Delivery address of the warehouse that receives the replacement parts';

function Picker({ presentation: preference, search, footer, rows, longTitle }: FixtureArgs) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const presentation = useOverlayPresentation(preference, open);
  const searchRef = useRef<HTMLInputElement>(null);
  const title = longTitle ? LONG_TITLE : 'City';
  const show = () => {
    setQuery('');
    setOpen(true);
  };
  const cities = Array.from({ length: rows }, (_, i) => `City ${i + 1}`).filter((city) => city.toLowerCase().includes(query.toLowerCase()));
  const list = (
    <div role="listbox" aria-label={title}>
      {cities.map((city) => (
        // The real rows, and their keyboard, come with the controls.
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
        <div
          key={city}
          role="option"
          aria-selected={city === value}
          style={{ minHeight: 44, display: 'flex', alignItems: 'center', padding: '0 12px' }}
          onClick={() => {
            setValue(city);
            setOpen(false);
          }}
        >
          {city}
        </div>
      ))}
    </div>
  );
  return (
    <>
      <Field label={title} help="Opens the list of the cities">
        <Input
          inputMode="none"
          value={value}
          onChange={() => undefined}
          data-form={presentation}
          onClick={() => openInGesture(show, searchRef)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) openInGesture(show, searchRef);
          }}
        />
        <PickerSheet
          open={open && presentation === 'sheet'}
          onOpenChange={setOpen}
          title={title}
          initialFocusRef={searchRef}
          search={
            search ? <Input ref={searchRef} type="search" aria-label="Search" value={query} onChange={(event) => setQuery(event.target.value)} /> : undefined
          }
          footer={footer ? <Button onClick={() => setOpen(false)}>Done</Button> : undefined}
        >
          {cities.length > 0 ? list : <p style={{ margin: 0, padding: 12 }}>No results</p>}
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
  args: { presentation: 'auto', search: true, footer: false, rows: 200, inside: 'page', strict: false, longTitle: false },
  argTypes: {
    presentation: { control: 'radio', options: ['auto', 'popover', 'sheet'] },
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
