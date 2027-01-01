// Draft of #802, part 2: the Combobox where it is used, for the pictures of the phone sheet. To become
// `Forms/Combobox` "Adaptive presentation", or go away, with the definitive change.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Dialog, DialogBody, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { Combobox } from './Combobox';

const options = (labels: string[]) => labels.map((label) => ({ value: label.toLowerCase().replace(/\W+/gu, '-'), label }));
const CARRIERS = options([
  'Alpine Freight', 'Atlantic Cargo', 'Baltic Lines', 'Blue Arrow Express', 'Central Parcel', 'Continental Road', 'Danube Shipping',
  'Eastgate Logistics', 'Harbour Transport', 'Iberia Courier', 'Marina Express', 'Meridian Haulage', 'Northway Couriers', 'Polar Line', 'Rapid Post', 'Swift Parcel',
]);
const LONG = options([
  'Temporary association of road and rail carriers for the northern and eastern regions',
  'Blue Arrow Express, next working day before noon, with signature on delivery',
  'Collection by the customer',
  'Permanent consortium for refrigerated transport in the metropolitan area',
  'Meridian Haulage, full truck load with tail lift and two-person delivery',
  'Northway Couriers',
  'Polar Line, temperature-controlled transport between two and eight degrees',
]);

interface Args {
  inside: 'page' | 'dialog';
  long: boolean;
  clearable: boolean;
  few: boolean;
}

function DeliveryFields({ long, clearable, few }: Args) {
  const [carrier, setCarrier] = useState<string | undefined>(long ? LONG[1]!.value : 'meridian-haulage');
  return (
    <div style={{ display: 'grid' }}>
      <Field label="Customer reference">
        <Input defaultValue="PO-2026-0418" />
      </Field>
      <Field label="Delivery address" required>
        <Input defaultValue="12 Harbour Street, Hamburg" />
      </Field>
      <Field label={long ? 'Carrier for the replacement parts of this order' : 'Carrier'} help="Who takes the goods to the delivery address">
        <Combobox options={few ? CARRIERS.slice(9, 13) : long ? LONG : CARRIERS} value={carrier} onValueChange={setCarrier} clearOnEmpty={clearable} placeholder="Search for a carrier" />
      </Field>
      <Field label="Tracking number">
        <Input defaultValue="" />
      </Field>
    </div>
  );
}

const meta: Meta<Args> = {
  title: 'Internal/ComboboxPhone',
  tags: ['!autodocs', 'internal', '!visual'],
  args: { inside: 'page', long: false, clearable: false, few: false },
  argTypes: { inside: { control: 'radio', options: ['page', 'dialog'] } },
  render: (args) =>
    args.inside === 'page' ? (
      <main style={{ fontFamily: 'var(--font-rop-sans)' }}>
        <h1 style={{ margin: '0 0 24px', fontSize: '1.25rem', lineHeight: 1.4 }}>Delivery of order 4500018273</h1>
        <DeliveryFields {...args} />
      </main>
    ) : (
      <Dialog>
        <DialogTrigger asChild>
          <Button>Edit delivery</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit delivery</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DeliveryFields {...args} />
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button variant="primary">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    ),
};

export default meta;

export const Manual: StoryObj<Args> = {};
