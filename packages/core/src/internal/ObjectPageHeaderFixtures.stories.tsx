// Internal fixture for the condensed header of the Object Page (e2e/object-page-condensed-header.spec.ts): the popups
// opened from the `status` of the header. Not exported from the package, not a documented story, not photographed.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { Button } from '../button/Button';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Dialog, DialogBody, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { MultiSelect } from '../multi-select/MultiSelect';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { Select } from '../select/Select';

const meta = {
  title: 'Internal/ObjectPageHeaderFixtures',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
];

const page = (status: ReactNode) => (
  <div style={{ height: '100dvh' }}>
    <ObjectPage>
      <ObjectPageHeader
        title="Record with a name that takes quite a few lines of a phone, as it is the name of the whole group"
        subtitle="Batch 42"
        status={status}
        actions={<Button variant="primary">Back to list</Button>}
      />
      {['General', 'Details', 'Notes'].map((title) => (
        <ObjectPageSection key={title} id={title.toLowerCase()} title={title}>
          <div style={{ height: 400 }}>{title}</div>
        </ObjectPageSection>
      ))}
    </ObjectPage>
  </div>
);

/** The menu is anchored to its trigger, which the condensed header of a phone puts out of sight without the focus in it. */
export const MenuInStatus: Story = {
  render: () =>
    page(
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary">Pending</Button>
        </MenuTrigger>
        <MenuContent presentation="menu" align="start">
          <MenuItem>Approve</MenuItem>
          <MenuItem>Reject</MenuItem>
        </MenuContent>
      </Menu>,
    ),
};

/** A combobox with no `aria-haspopup`: its role says that it has a list. */
export const SelectInStatus: Story = {
  render: () => page(<Select aria-label="Status" defaultValue="pending" options={OPTIONS} />),
};

export const MultiSelectInStatus: Story = {
  render: () => page(<MultiSelect aria-label="Status" defaultValue={['pending']} options={OPTIONS} />),
};

export const ComboboxInStatus: Story = {
  render: () => page(<Combobox aria-label="Status" defaultValue="pending" options={OPTIONS} />),
};

export const DatePickerInStatus: Story = {
  render: () => page(<DatePicker aria-label="Due date" />),
};

export const DialogInStatus: Story = {
  render: () =>
    page(
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">Pending</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Status</DialogTitle>
          <DialogBody>
            <Button variant="secondary">Approve</Button>
          </DialogBody>
        </DialogContent>
      </Dialog>,
    ),
};

const choice = (name: string, form?: string) => (
  <fieldset style={{ display: 'flex', margin: 0, border: 0, padding: 0 }}>
    {['low', 'high'].map((value) => (
      <label key={value}>
        <input type="radio" name={name} value={value} form={form} defaultChecked={value === 'high'} />
        {value}
      </label>
    ))}
  </fieldset>
);

/** Native choices already made when the page is mounted: of a form elsewhere in the page, and of the form the page is in. */
export const RadioInStatus: Story = {
  render: () => (
    <>
      <form id="elsewhere" />
      <form id="around">
        {page(
          <>
            {choice('priority', 'elsewhere')}
            {choice('channel')}
          </>,
        )}
      </form>
    </>
  ),
};
