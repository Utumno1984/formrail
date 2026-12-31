// Internal fixture for Tab at the edges of a modal panel (#1215). The control under test is the first stop of the panel,
// the last or the only one (`toast` is the `Select` with a toast of
// the library after the panel). The page under the panel has two buttons, where a Tab that leaves the panel can end. Driven
// by `e2e/modal-tab-guard.spec.ts`.
import * as RadixDialog from '@radix-ui/react-dialog';
import * as Popover from '@radix-ui/react-popover';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { DatePicker } from '../date-picker/DatePicker';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { overlayLayer } from '../overlay/layers';
import { Select } from '../select/Select';
import { Sheet, SheetContent, SheetTitle } from '../sheet/Sheet';
import { ToastProvider } from '../toast/ToastProvider';
import { useToast } from '../toast/use-toast';

const SELECT = <Select aria-label="Country" options={[{ value: 'it', label: 'Italy' }, { value: 'fr', label: 'France' }]} />;

function Saved() {
  const { show } = useToast();
  useEffect(() => void show({ description: 'Saved', action: { label: 'Undo', onClick: () => {} } }), [show]);
  return null;
}

/** A toast mounted once the panel is there: its region is portalled to `body` after the panel. */
function LateToast() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    mounted && (
      <ToastProvider>
        <Saved />
      </ToastProvider>
    )
  );
}

const CONTROLS = {
  select: SELECT,
  toast: (
    <>
      {SELECT}
      <LateToast />
    </>
  ),
  menu: (
    <Menu>
      <MenuTrigger>Actions</MenuTrigger>
      <MenuContent>
        <MenuItem>Copy</MenuItem>
      </MenuContent>
    </Menu>
  ),
  date: <DatePicker aria-label="Due date" defaultValue="2026-12-10" />,
  popover: (
    <Popover.Root>
      <Popover.Trigger>Details</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className={overlayLayer.popover} style={{ background: '#fff' }}>
          <button type="button">In the popover</button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  ),
  // A layer that is not a popover: it also pauses the trap of the panel.
  layer: (
    <RadixDialog.Root modal={false}>
      <RadixDialog.Trigger>Help</RadixDialog.Trigger>
      <RadixDialog.Portal>
        <RadixDialog.Content
          aria-describedby={undefined}
          className={overlayLayer.popover}
          style={{ position: 'fixed', top: 0, left: 0, background: '#fff' }}
        >
          <RadixDialog.Title>Help</RadixDialog.Title>
          <button type="button">In the layer</button>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  ),
  frame: <iframe title="Preview" srcDoc="<p>Preview</p>" style={{ height: 40 }} />,
};

const NAME = <input aria-label="Name" defaultValue="Rossi" />;

interface FixtureArgs {
  panel: 'Dialog' | 'Sheet';
  control: keyof typeof CONTROLS;
  position: 'first' | 'last' | 'only';
}

function TabGuardPage({ panel, control, position }: FixtureArgs) {
  const [Root, Content, Title] = panel === 'Dialog' ? [Dialog, DialogContent, DialogTitle] : [Sheet, SheetContent, SheetTitle];
  return (
    <>
      <button type="button">Page before</button>
      <Root defaultOpen>
        <Content aria-describedby={undefined} {...(panel === 'Sheet' && { closeButton: false })}>
          <Title tabIndex={-1}>Panel</Title>
          {position === 'last' && NAME}
          {CONTROLS[control]}
          {position === 'first' && NAME}
        </Content>
      </Root>
      <button type="button">Page after</button>
    </>
  );
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/ModalTabGuardFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  args: { panel: 'Dialog', control: 'select', position: 'last' },
  render: (args) => <TabGuardPage {...args} />,
};

export default meta;
/** No play function: the e2e tests drive it with the real keyboard. */
export const Manual: StoryObj<FixtureArgs> = {};
