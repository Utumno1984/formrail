// Internal fixture of the Combobox in the sheet of a phone (#802), for `e2e/combobox-sheet.spec.ts`: a form as an
// application has it, in the page, a Dialog or a side Sheet, and what an application can do to it from outside while the
// sheet is open. The page is taller than the screen, so a scroll caused by a focus is visible.
import { StrictMode, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Combobox, type ComboboxOption } from '../combobox/Combobox';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Field, type FieldStateProps } from '../field/Field';
import type { FieldState } from '../field/FieldContext';
import { Input } from '../input/Input';
import type { OverlayPresentationPreference } from '../overlay/presentation';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';

const options = (labels: string[]) => labels.map((label): ComboboxOption => ({ value: label.toLowerCase(), label }));
const DATA = {
  carriers: options([
    'Alpine Freight', 'Atlantic Cargo', 'Baltic Lines', 'Blue Arrow Express', 'Central Parcel', 'Continental Road', 'Danube Shipping', 'Eastgate Logistics',
    'Harbour Transport', 'Iberia Courier', 'Marina Express', 'Meridian Haulage', 'Northway Couriers', 'Polar Line', 'Rapid Post', 'Swift Parcel',
  ]),
  few: options(['Iberia Courier', 'Marina Express', 'Meridian Haulage', 'Northway Couriers']),
  long: options([
    'Temporary association of road and rail carriers for the northern and eastern regions',
    'Blue Arrow Express, next working day before noon, with signature on delivery',
    'Collection by the customer',
    'Permanent consortium for refrigerated transport in the metropolitan area',
    'Meridian Haulage, full truck load with tail lift and two-person delivery',
    'Northway Couriers',
    'Polar Line, temperature-controlled transport between two and eight degrees',
  ]),
  many: options(Array.from({ length: 1000 }, (_, i) => `Customer ${String(i + 1).padStart(4, '0')}`)),
};

interface FixtureArgs {
  presentation: OverlayPresentationPreference;
  inside: 'page' | 'dialog' | 'sheet';
  data: keyof typeof DATA;
  /** Position of the option chosen at the start; -1 for none. */
  chosen: number;
  clearOnEmpty: boolean;
  strict: boolean;
  label: string;
  /** Room above the fields, to have them near the bottom of the screen. */
  above: number;
}

function DeliveryForm({ presentation, data, chosen, clearOnEmpty, label, above }: FixtureArgs) {
  const [items, setItems] = useState(DATA[data]);
  const [value, setValue] = useState(items[chosen]?.value);
  const [state, setState] = useState<FieldState>('default');
  const [touched, setTouched] = useState(false);
  const [isThere, setIsThere] = useState(true);
  // Written by hand: a render at each event would be part of what is measured.
  const log = useRef<HTMLOutputElement>(null);
  const hear = (what: string) => {
    if (log.current) log.current.textContent += `${what};`;
  };
  const other = items.find((item) => item.value !== value)!;
  const from: [string, () => void][] = [
    ['Set value', () => setValue(other.value)],
    ['Unset value', () => setValue(undefined)],
    ['Unknown value', () => setValue('retired carrier')],
    ['Drop first option', () => setItems((now) => now.slice(1))],
    ...(data === 'few' ? [['All options', () => setItems(DATA.carriers)] satisfies [string, () => void]] : []),
    ['Lock', () => setState('locked')],
    ['Disable', () => setState('disabled')],
    ['Unblock', () => setState('default')],
    ['Remove', () => setIsThere(false)],
  ];
  return (
    <>
      <form
        aria-label="Delivery"
        onSubmit={(event) => event.preventDefault()}
        onChange={() => hear('form change')}
        onBlur={() => hear('form blur')}
        style={{ display: 'grid', paddingTop: above }}
      >
        <Field label="Customer reference">
          <Input defaultValue="PO-2026-0418" />
        </Field>
        {isThere ? (
          <Field
            label={label}
            required
            error={touched && value === undefined ? 'Choose a carrier' : undefined}
            help="Who takes the goods to the delivery address"
            {...({ state, stateReason: state === 'default' ? undefined : 'The order is being shipped.' } as FieldStateProps)}
          >
            <Combobox
              presentation={presentation}
              options={items}
              value={value}
              onValueChange={(next) => {
                hear(`value ${next}`);
                setValue(next);
              }}
              onFocus={() => hear('focus')}
              onBlur={() => {
                hear('blur');
                setTouched(true);
              }}
              clearOnEmpty={clearOnEmpty}
              placeholder="Search for a carrier"
              data-testid="carrier"
            />
          </Field>
        ) : null}
        <Field label="Tracking number">
          <Input />
        </Field>
      </form>
      <div role="group" aria-label="Demo" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 24 }}>
        {from.map(([name, run]) => (
          <Button key={name} size="sm" onClick={run}>
            {name}
          </Button>
        ))}
        <output ref={log} data-testid="log" style={{ flexBasis: '100%', overflowWrap: 'anywhere' }} />
      </div>
    </>
  );
}

function Fixture(args: FixtureArgs) {
  const form = <DeliveryForm {...args} />;
  if (args.inside === 'page') {
    return (
      <main style={{ minHeight: '200vh', fontFamily: 'var(--font-rop-sans)' }}>
        <h1 style={{ margin: '0 0 24px', fontSize: '1.25rem', lineHeight: 1.4 }}>Delivery of order 4500018273</h1>
        {form}
      </main>
    );
  }
  if (args.inside === 'dialog') {
    return (
      <Dialog>
        <DialogTrigger asChild>
          <Button>Edit delivery</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit delivery</DialogTitle>
          </DialogHeader>
          <DialogBody>{form}</DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button variant="primary">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button>Edit delivery</Button>
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Edit delivery</SheetTitle>
        </SheetHeader>
        <SheetBody>{form}</SheetBody>
      </SheetContent>
    </Sheet>
  );
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/ComboboxSheetFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  args: { presentation: 'auto', inside: 'page', data: 'carriers', chosen: 11, clearOnEmpty: false, strict: false, label: 'Carrier', above: 0 },
  argTypes: {
    presentation: { control: 'radio', options: ['auto', 'popover', 'sheet'] },
    inside: { control: 'radio', options: ['page', 'dialog', 'sheet'] },
    data: { control: 'select', options: Object.keys(DATA) },
  },
  render: (args) => (args.strict ? <StrictMode><Fixture {...args} /></StrictMode> : <Fixture {...args} />),
};

export default meta;

export const Manual: StoryObj<FixtureArgs> = {};
