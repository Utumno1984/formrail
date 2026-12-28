// Internal fixture for the condensed header of the Object Page (e2e/object-page-condensed-header.spec.ts): the popups
// opened from the `status` of the header; and for the header of a phone (e2e/object-page-header-phone.spec.ts). Not exported from the package, not a documented story, not photographed.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { Button } from '../button/Button';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Dialog, DialogBody, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { MultiSelect } from '../multi-select/MultiSelect';
import { Divider } from '../divider/Divider';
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

interface PhoneArgs {
  headingLevel: 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  /** The `className` of the header. */
  className: string;
  actions: 'none' | 'icon' | 'one' | 'edit' | 'approve' | 'two' | 'three' | 'four' | 'divided' | 'image' | 'many';
  status: boolean;
  /** Why the icon-only action is unavailable; empty when it is available. */
  reason: string;
}

const more = (reason: string) => (
  <Button size="icon-md" variant="secondary" aria-label="More actions" disabledReason={reason || undefined}>
    <svg viewBox="0 0 16 16" fill="currentColor">
      <circle cx="3" cy="8" r="1.5" />
      <circle cx="8" cy="8" r="1.5" />
      <circle cx="13" cy="8" r="1.5" />
    </svg>
  </Button>
);
const phoneActions = (reason: string): Record<PhoneArgs['actions'], ReactNode> => ({
  none: undefined,
  icon: more(reason),
  one: <Button variant="secondary">Back to list</Button>,
  edit: <Button variant="secondary">Edit</Button>,
  approve: <Button variant="primary">Approve</Button>,
  two: (
    <>
      <Button variant="secondary">Reject</Button>
      <Button variant="primary">Approve</Button>
    </>
  ),
  three: (
    <>
      <Button variant="secondary">Edit</Button>
      <Button variant="secondary">Duplicate</Button>
      <Button variant="primary">Approve</Button>
    </>
  ),
  four: (
    <>
      <Button variant="secondary">Edit</Button>
      <Button variant="secondary">Duplicate</Button>
      <Button variant="secondary">Reject</Button>
      <Button variant="primary">Approve</Button>
    </>
  ),
  divided: (
    <>
      <Button variant="secondary">Edit</Button>
      <Divider orientation="vertical" spacing="none" />
      <Divider orientation="vertical" spacing="none" decorative />
      <Divider spacing="none" className="w-6" />
      <Button variant="primary">Approve</Button>
    </>
  ),
  image: (
    <Button size="icon-md" variant="secondary" aria-label="More actions">
      <img alt="" width="16" height="16" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" />
    </Button>
  ),
  many: (
    <>
      <Button variant="secondary">Request more information</Button>
      <Button variant="secondary">Put on hold</Button>
      <Button variant="secondary">Reject</Button>
      <Button variant="primary">Approve and schedule payment</Button>
      {more(reason)}
    </>
  ),
});

/** The size of the title and the place of the actions: the test chooses the level, the title and the actions. */
export const Phone: StoryObj<PhoneArgs> = {
  args: { headingLevel: 1, title: 'SO-2026-14207', subtitle: 'Riverside warehouse', className: '', actions: 'one', status: false, reason: '' },
  render: ({ headingLevel, title, subtitle, className, actions, status, reason }) => (
    <div style={{ height: '100dvh' }}>
      <ObjectPage headingLevel={headingLevel}>
        <ObjectPageHeader
          className={className}
          title={title}
          subtitle={subtitle}
          status={status ? 'Waiting for approval' : undefined}
          actions={phoneActions(reason)[actions]}
        />
        {['General', 'Details', 'Notes'].map((name) => (
          <ObjectPageSection key={name} id={name.toLowerCase()} title={name}>
            <div style={{ height: 400 }}>{name}</div>
          </ObjectPageSection>
        ))}
      </ObjectPage>
    </div>
  ),
};
