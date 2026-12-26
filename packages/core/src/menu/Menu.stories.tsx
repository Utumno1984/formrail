import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../dialog/Dialog';
import { exampleStory } from '../internal/example-story';
import { storyControl, withoutControls } from '../internal/story-docs';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { Menu, MenuContent, MenuGroup, MenuItem, MenuLabel, MenuLinkItem, MenuSeparator, MenuTrigger, type MenuPresentation } from './Menu';

type Side = 'top' | 'right' | 'bottom' | 'left';
type Align = 'start' | 'center' | 'end';
type DisabledItem = 'none' | 'rename' | 'duplicate' | 'archive';

interface DemoArgs {
  side: Side;
  align: Align;
  presentation: MenuPresentation;
  disabledItem: DisabledItem;
  /** The `disabledReason` of the item chosen by `disabledItem` (blank: none, the item is plainly `disabled`). */
  disabledReason: string;
  modal: boolean;
  loop: boolean;
  onOpenChange: (open: boolean) => void;
  onRename: (event: Event) => void;
  onDuplicate: (event: Event) => void;
  onArchive: (event: Event) => void;
  onDelete: (event: Event) => void;
}

const meta: Meta<DemoArgs> = {
  title: 'Overlays/Menu',
  // The stories drive the menu through a demo wrapper (`Meta<DemoArgs>`): `never` keeps the props table of
  // the real component; the Menu props the demo does not take from the args have no Control.
  component: Menu as never,
  subcomponents: { MenuTrigger, MenuContent, MenuItem, MenuLinkItem, MenuGroup, MenuLabel, MenuSeparator },
  // Overlays opened at mount (`defaultOpen`) would take over the Docs page if the stories were rendered
  // inline: each story gets its own iframe there.
  parameters: { layout: 'fullscreen', docs: { story: { inline: false, height: '420px' } } },
  argTypes: {
    modal: { control: 'boolean' },
    onOpenChange: { control: false },
    ...withoutControls('open', 'defaultOpen', 'dir', 'children'),
    // Props of `MenuContent` (see its tab), driven from the main table.
    side: storyControl({
      control: 'radio',
      options: ['top', 'right', 'bottom', 'left'] satisfies Side[],
      description: 'Prop of `MenuContent` (see its tab): the side of the trigger the menu opens on.',
    }),
    align: storyControl({
      control: 'radio',
      options: ['start', 'center', 'end'] satisfies Align[],
      description: 'Prop of `MenuContent` (see its tab): alignment against the trigger.',
    }),
    presentation: storyControl({
      control: 'radio',
      options: ['menu', 'auto', 'sheet'] satisfies MenuPresentation[],
      description: 'Prop of `MenuContent` (see its tab): anchored, a panel on a phone, or always a panel.',
    }),
    loop: storyControl({ control: 'boolean', description: 'Prop of `MenuContent` (see its tab): the arrow keys wrap from the last item to the first.' }),
    disabledItem: storyControl({
      control: 'select',
      options: ['none', 'rename', 'duplicate', 'archive'] satisfies DisabledItem[],
      description: 'Which `MenuItem` gets `disabled` (`none`: no one).',
    }),
    disabledReason: storyControl({
      control: 'text',
      description:
        'The `disabledReason` of that item: shown under it and its description; the item stays reachable with the arrows but does nothing. Blank: plainly `disabled` (skipped by the arrows).',
    }),
    onRename: storyControl({ control: false, description: 'The `onSelect` of the "Rename" `MenuItem`.' }),
    onDuplicate: storyControl({ control: false, description: 'The `onSelect` of the "Duplicate" `MenuItem`.' }),
    onArchive: storyControl({ control: false, description: 'The `onSelect` of the "Archive" `MenuItem`.' }),
    onDelete: storyControl({ control: false, description: 'The `onSelect` of the "Delete" `MenuItem`.' }),
  },
  args: {
    side: 'bottom',
    align: 'start',
    presentation: 'menu',
    disabledItem: 'archive',
    disabledReason: '',
    modal: true,
    loop: true,
    onOpenChange: fn(),
    onRename: fn(),
    onDuplicate: fn(),
    onArchive: fn(),
    onDelete: fn(),
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

function Page({ children, end }: { children?: React.ReactNode; end?: boolean }) {
  return (
    <main
      style={{
        padding: 24,
        fontFamily: 'var(--font-rop-sans)',
        fontSize: 14,
        minHeight: 420,
        boxSizing: 'border-box',
        display: 'flex',
        justifyContent: end ? 'flex-end' : 'flex-start',
      }}
    >
      <div>{children}</div>
    </main>
  );
}

/** `disabled` for the item chosen by `disabledItem`, with its `disabledReason` when one is typed. */
const itemState = (args: DemoArgs, item: DisabledItem) =>
  args.disabledItem === item
    ? args.disabledReason?.trim()
      ? { disabledReason: args.disabledReason }
      : { disabled: true }
    : {};

function Items({ args }: { args: DemoArgs }) {
  return (
    <>
      <MenuGroup>
        <MenuLabel>Edit</MenuLabel>
        <MenuItem onSelect={args.onRename} {...itemState(args, 'rename')}>
          Rename
        </MenuItem>
        <MenuItem onSelect={args.onDuplicate} {...itemState(args, 'duplicate')}>
          Duplicate
        </MenuItem>
      </MenuGroup>
      <MenuSeparator />
      <MenuGroup>
        <MenuLabel>Danger zone</MenuLabel>
        <MenuItem onSelect={args.onArchive} {...itemState(args, 'archive')}>
          Archive
        </MenuItem>
        <MenuItem tone="danger" onSelect={args.onDelete}>
          Delete…
        </MenuItem>
      </MenuGroup>
    </>
  );
}

function BasicMenu({ args }: { args: DemoArgs }) {
  return (
    <Menu modal={args.modal} onOpenChange={args.onOpenChange}>
      <MenuTrigger asChild>
        <Button variant="secondary">More actions</Button>
      </MenuTrigger>
      <MenuContent side={args.side} align={args.align} loop={args.loop} presentation={args.presentation} title="More actions">
        <Items args={args} />
      </MenuContent>
    </Menu>
  );
}

/**
 * Copy-paste example: a button opens a menu with grouped items; arrow keys move between them, a disabled item is skipped, a chosen item acts and Escape returns the focus to the button.
 */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('Menu.example.tsx'),
};

/**
 * Controls: `side`, `align`, `presentation`, `modal`, `loop`, and which item is disabled; every `onSelect` and
 * `onOpenChange` is in Actions. The play function opens the menu with ArrowDown, checks that the
 * disabled item is skipped, picks "Duplicate" with Enter and checks the action, the closing and the
 * focus back on the trigger.
 */
export const Playground: Story = {
  tags: ['playground'],
  args: { disabledItem: 'rename' },
  render: (args) => (
    <Page>
      <BasicMenu args={args} />
    </Page>
  ),
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', {
      name: 'More actions',
    });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const body = within(canvasElement.ownerDocument.body);
    // "Rename" is disabled: the focus lands on "Duplicate", the first enabled item.
    const duplicate = await body.findByRole('menuitem', { name: 'Duplicate' });
    await waitFor(() => expect(duplicate).toHaveFocus());
    await expect(body.getByRole('menuitem', { name: 'Rename' })).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await expect(args.onRename).not.toHaveBeenCalled();
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** `loop={false}`: arrow navigation stops at the last item instead of wrapping back to the first. */
export const LoopDisabled: Story = {
  args: { disabledItem: 'none', loop: false },
  render: (args) => (
    <Page>
      <BasicMenu args={args} />
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'More actions' });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const body = within(canvasElement.ownerDocument.body);
    const deleteItem = await body.findByRole('menuitem', { name: 'Delete…' });
    // Four items (Rename, Duplicate, Archive, Delete): three more ArrowDown reach the last one.
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    await waitFor(() => expect(deleteItem).toHaveFocus());
    // A further ArrowDown would wrap to "Rename" with the default `loop`; here it stays on "Delete".
    await userEvent.keyboard('{ArrowDown}');
    await expect(deleteItem).toHaveFocus();
  },
};

/**
 * `disabledReason` on a `MenuItem`: "Archive" is unavailable and says why, under its label. The play function opens
 * the menu from the keyboard (the focus lands on "Rename", the first available item), reaches "Archive" with the
 * arrows, checks its name and description, then presses Enter and Space: `onArchive` is never called and the menu
 * stays open. Escape closes it and the focus returns to the trigger.
 */
export const DisabledWithReason: Story = {
  args: { disabledItem: 'archive', disabledReason: 'Only completed items can be archived' },
  render: (args) => (
    <Page>
      <BasicMenu args={args} />
    </Page>
  ),
  play: async ({ args, canvasElement }) => {
    if (args.disabledItem !== 'archive' || !args.disabledReason.trim()) return;
    const trigger = within(canvasElement).getByRole('button', { name: 'More actions' });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(async () => expect(await body.findByRole('menuitem', { name: 'Rename' })).toHaveFocus());
    // One arrow at a time, each one checked: "Duplicate", then "Archive" (reachable, it explains itself).
    await userEvent.keyboard('{ArrowDown}');
    await waitFor(() => expect(body.getByRole('menuitem', { name: 'Duplicate' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    const archive = body.getByRole('menuitem', { name: 'Archive' });
    await waitFor(() => expect(archive).toHaveFocus());
    await expect(archive).toHaveAttribute('aria-disabled', 'true');
    await expect(archive).toHaveAccessibleName('Archive');
    await expect(archive).toHaveAccessibleDescription(args.disabledReason);
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    await expect(args.onArchive).not.toHaveBeenCalled();
    await expect(body.getByRole('menu')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/**
 * The open menu with groups, labels, a separator, an item unavailable with its reason and a danger item (visual baseline,
 * also in forced-colors mode: the menu is a portal on the body and is part of that picture too).
 */
export const OpenWithGroups: Story = {
  tags: ['visual', 'visual-forced-colors'],
  args: { disabledReason: 'Only completed items can be archived' },
  render: (args) => (
    <Page>
      <Menu defaultOpen modal={false}>
        <MenuTrigger asChild>
          <Button variant="secondary">More actions</Button>
        </MenuTrigger>
        <MenuContent side={args.side} align={args.align}>
          <Items args={args} />
        </MenuContent>
      </Menu>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole('menu', { name: 'More actions' });
    await waitFor(() => expect(menu).toBeVisible());
    await expect(body.getByRole('menuitem', { name: 'Archive' })).toHaveAttribute('aria-disabled', 'true');
  },
};

/** The second item reached from the keyboard: the focus line over the highlighted background. Under the pointer there is only the background. */
export const FocusState: Story = {
  tags: ['visual', 'visual-focus'],
  parameters: { controls: { disable: true } },
  render: () => (
    <Page>
      <Menu defaultOpen modal={false}>
        <MenuTrigger asChild>
          <Button variant="secondary">More actions</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem>Rename</MenuItem>
          <MenuItem data-visual-focus="">Duplicate</MenuItem>
          <MenuItem tone="danger">Delete…</MenuItem>
        </MenuContent>
      </Menu>
    </Page>
  ),
};

/** Near the right edge: at 375px the menu stays inside the viewport (visual baseline). */
export const NearRightEdge: Story = {
  tags: ['visual'],
  render: (args) => (
    <Page end>
      <Menu defaultOpen modal={false}>
        <MenuTrigger asChild>
          <Button variant="secondary">More actions</Button>
        </MenuTrigger>
        <MenuContent side="bottom" align="start">
          <Items args={args} />
        </MenuContent>
      </Menu>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole('menu');
    await waitFor(() => {
      const r = menu.getBoundingClientRect();
      expect(r.left).toBeGreaterThanOrEqual(0);
      expect(r.right).toBeLessThanOrEqual(document.documentElement.clientWidth);
    });
  },
};

/** 30 items on a short area: the panel scrolls inside, the item reached with the arrows stays visible. */
export const LongMenu: Story = {
  render: () => (
    <Page>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary">Many actions</Button>
        </MenuTrigger>
        <MenuContent>
          {Array.from({ length: 30 }, (_, i) => (
            <MenuItem key={i}>Action {i + 1}</MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </Page>
  ),
};

function DialogDemo({ args, opensDialog }: { args: DemoArgs; opensDialog: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <Page>
      <Menu onOpenChange={args.onOpenChange}>
        <MenuTrigger asChild ref={triggerRef}>
          <Button variant="secondary">More actions</Button>
        </MenuTrigger>
        <MenuContent presentation={args.presentation} title="More actions">
          <MenuItem onSelect={args.onDuplicate}>Duplicate</MenuItem>
          <MenuItem
            tone="danger"
            onSelect={(event) => {
              args.onDelete(event);
              setConfirm(true);
            }}
          >
            Delete…
          </MenuItem>
        </MenuContent>
      </Menu>
      {opensDialog ? (
        <Dialog open={confirm} onOpenChange={setConfirm}>
          <DialogContent size="sm" returnFocusRef={triggerRef}>
            <DialogHeader>
              <DialogTitle>Delete this record?</DialogTitle>
            </DialogHeader>
            <DialogBody>This cannot be undone.</DialogBody>
            <DialogFooter>
              <DialogClose asChild>
                <Button variant="ghost">Cancel</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </Page>
  );
}

/**
 * "Delete…" opens a controlled Dialog: the Dialog gets the focus, Escape closes it and the focus is
 * back on the menu's trigger, with the page clickable (no stuck `pointer-events: none`).
 */
export const OpensADialog: Story = {
  render: (args) => <DialogDemo args={args} opensDialog />,
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', {
      name: 'More actions',
    });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    await body.findByRole('menu');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(args.onDelete).toHaveBeenCalledTimes(1);
    const dialog = await body.findByRole('dialog', {
      name: 'Delete this record?',
    });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    await waitFor(() => expect(document.body.style.pointerEvents).not.toBe('none'));
  },
};

/**
 * "Delete…" opens a Dialog whose `returnFocusRef` is "All records", not the menu's trigger: once the record is
 * deleted its actions are gone, so the focus goes back to the list. Escape returns the focus there whatever the
 * timing of the animation frames (also on a slow machine): the menu, whose item handed the focus to the Dialog,
 * does not take it back to its trigger. Controls: `presentation` of the menu. The play function opens the menu with
 * the pointer, chooses the item, presses Escape and checks the focus on "All records".
 */
export const OpensADialogReturnFocusElsewhere: Story = {
  argTypes: {
    // Not used by this story: no Control that controls nothing.
    ...Object.fromEntries(
      ['side', 'align', 'loop', 'modal', 'disabledItem', 'disabledReason', 'onRename', 'onArchive'].map((name) => [
        name,
        { control: false, table: { disable: true } },
      ]),
    ),
  },
  render: (args) => <ReturnElsewhereDemo args={args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const list = canvas.getByRole('button', { name: 'All records' });
    await userEvent.click(canvas.getByRole('button', { name: 'More actions' }));
    await userEvent.click(await body.findByRole('menuitem', { name: 'Delete…' }));
    await expect(args.onDelete).toHaveBeenCalledTimes(1);
    const dialog = await body.findByRole('dialog', { name: 'Delete this record?' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(list).toHaveFocus());
  },
};

function ReturnElsewhereDemo({ args }: { args: DemoArgs }) {
  const [confirm, setConfirm] = useState(false);
  const listRef = useRef<HTMLButtonElement>(null);
  return (
    <Page>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button ref={listRef} variant="ghost">
          All records
        </Button>
        <Menu onOpenChange={args.onOpenChange}>
          <MenuTrigger asChild>
            <Button variant="secondary">More actions</Button>
          </MenuTrigger>
          <MenuContent presentation={args.presentation} title="More actions">
            <MenuItem onSelect={args.onDuplicate}>Duplicate</MenuItem>
            <MenuItem
              tone="danger"
              onSelect={(event) => {
                args.onDelete(event);
                setConfirm(true);
              }}
            >
              Delete…
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent size="sm" returnFocusRef={listRef}>
          <DialogHeader>
            <DialogTitle>Delete this record?</DialogTitle>
          </DialogHeader>
          <DialogBody>This cannot be undone.</DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

/** The menu inside a Dialog: it sits above the panel and Escape closes only the menu. */
export const InsideDialog: Story = {
  render: (args) => (
    <Page>
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="primary">Open dialog</Button>
        </DialogTrigger>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Record</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <BasicMenu args={args} />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  ),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open dialog' }));
    const dialog = await body.findByRole('dialog', { name: 'Record' });
    const trigger = within(dialog).getByRole('button', {
      name: 'More actions',
    });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const item = await body.findByRole('menuitem', { name: 'Duplicate' });
    const r = item.getBoundingClientRect();
    await expect(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)).toBe(item);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(body.getByRole('dialog', { name: 'Record' })).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(args.onOpenChange).toHaveBeenCalled();
    // Again: pick "Duplicate" with Enter; the action runs once, the menu closes, the dialog stays.
    await userEvent.keyboard('{ArrowDown}');
    await body.findByRole('menu');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(body.getByRole('dialog', { name: 'Record' })).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** The same, with the menu open inside the Dialog (visual baseline; the play function opens it). */
export const InsideDialogOpen: Story = {
  tags: ['visual'],
  render: (args) => (
    <Page>
      <Dialog defaultOpen>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Record</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <BasicMenu args={args} />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = await body.findByRole('button', { name: 'More actions' });
    await waitFor(() => expect(body.getByRole('dialog', { name: 'Record' })).toBeVisible());
    await userEvent.click(trigger);
    const menu = await body.findByRole('menu');
    await waitFor(() => expect(menu).toBeVisible());
  },
};

/**
 * The menu inside a Sheet: above the panel; Escape closes only the menu. The play function first closes the sheet with
 * its close button (the focus goes back to the trigger) and opens it again.
 */
export const InsideSheet: Story = {
  render: (args) => (
    <Page>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="primary">Open sheet</Button>
        </SheetTrigger>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>Record</SheetTitle>
            <SheetClose />
          </SheetHeader>
          <SheetBody>
            <BasicMenu args={args} />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </Page>
  ),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open sheet' }));
    await body.findByRole('dialog', { name: 'Record' });
    // #721: the close button of the header closes the sheet (by touch it is the only way out: 44 x 44 px there) and
    // the focus goes back to the trigger; the sheet is opened again for the rest.
    await userEvent.click(await body.findByRole('button', { name: 'Close: Record' }));
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    const opener = within(canvasElement).getByRole('button', { name: 'Open sheet' });
    await waitFor(() => expect(opener).toHaveFocus());
    await userEvent.click(opener);
    const sheet = await body.findByRole('dialog', { name: 'Record' });
    const trigger = within(sheet).getByRole('button', { name: 'More actions' });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const item = await body.findByRole('menuitem', { name: 'Duplicate' });
    const r = item.getBoundingClientRect();
    await expect(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)).toBe(item);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(body.getByRole('dialog', { name: 'Record' })).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    await body.findByRole('menu');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(body.getByRole('dialog', { name: 'Record' })).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/**
 * Another control ("Save") has the focus when the menu is opened with the pointer: a pointer press
 * does not move the focus to the trigger, yet Escape and a chosen item return it to the trigger
 * (ticket #463), not to "Save". The play function goes through both.
 */
export const PointerOpenWhileFocusElsewhere: Story = {
  args: { disabledItem: 'none' },
  render: (args) => (
    <Page>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button variant="primary">Save</Button>
        <BasicMenu args={args} />
      </div>
    </Page>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const save = canvas.getByRole('button', { name: 'Save' });
    const trigger = canvas.getByRole('button', { name: 'More actions' });
    // Escape.
    await userEvent.click(save);
    await expect(save).toHaveFocus();
    await userEvent.click(trigger);
    await body.findByRole('menu');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    // A chosen item.
    await userEvent.click(save);
    await expect(save).toHaveFocus();
    await userEvent.click(trigger);
    await userEvent.click(await body.findByRole('menuitem', { name: 'Duplicate' }));
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** Open state owned by the application: the focus goes to the first item and closing returns it. */
export const ExternalState: Story = {
  render: (args) => {
    function Controlled() {
      const [open, setOpen] = useState(false);
      return (
        <Page>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" onClick={() => setOpen(true)}>
              Open from outside
            </Button>
            <Menu
              open={open}
              onOpenChange={(next) => {
                args.onOpenChange(next);
                setOpen(next);
              }}
            >
              <MenuTrigger asChild>
                <Button variant="secondary">More actions</Button>
              </MenuTrigger>
              <MenuContent>
                <Items args={args} />
              </MenuContent>
            </Menu>
          </div>
        </Page>
      );
    }
    return <Controlled />;
  },
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const opener = within(canvasElement).getByRole('button', {
      name: 'Open from outside',
    });
    await userEvent.click(opener);
    const first = await body.findByRole('menuitem', { name: 'Rename' });
    await waitFor(() => expect(first).toHaveFocus());
    // `onOpenChange` reports user closings, not the application's own opening.
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(args.onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(opener).toHaveFocus());
  },
};

/** Right-to-left: the panel aligns to the trigger's start edge (the right one) and opens with ArrowDown. */
export const Rtl: Story = {
  render: (args) => (
    <div dir="rtl">
      <Page>
        <Menu dir="rtl">
          <MenuTrigger asChild>
            <Button variant="secondary">More actions</Button>
          </MenuTrigger>
          <MenuContent align="start" presentation={args.presentation} title="More actions">
            <Items args={args} />
          </MenuContent>
        </Menu>
      </Page>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', {
      name: 'More actions',
    });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const menu = await body.findByRole('menu');
    await expect(menu).toHaveAttribute('dir', 'rtl');
    await waitFor(() => expect(body.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
  },
};

/** Tab from an open menu closes it and moves on to the next control of the page; Shift+Tab to the previous one. */
export const TabOrderPage: Story = {
  render: (args) => (
    <Page>
      <Button variant="ghost">Before</Button> <BasicMenu args={args} /> <Button variant="ghost">After</Button>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const trigger = within(canvasElement).getByRole('button', {
      name: 'More actions',
    });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    await body.findByRole('menu');
    await userEvent.keyboard('{Tab}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(within(canvasElement).getByRole('button', { name: 'After' })).toHaveFocus());
  },
};

/**
 * Two menus and a button in a Dialog: Tab from the last control wraps to the first, Shift+Tab from
 * the first to the last, like the Dialog's own focus trap (the page behind is never reached).
 */
export const TabOrderDialog: Story = {
  render: (args) => (
    <Page>
      <Dialog defaultOpen>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Record</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div style={{ display: 'flex', gap: 8 }}>
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="secondary">First menu</Button>
                </MenuTrigger>
                <MenuContent>
                  <Items args={args} />
                </MenuContent>
              </Menu>
              <Button variant="ghost">Middle</Button>
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="secondary">Last menu</Button>
                </MenuTrigger>
                <MenuContent>
                  <Items args={args} />
                </MenuContent>
              </Menu>
            </div>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  ),
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole('dialog', { name: 'Record' });
    const first = within(dialog).getByRole('button', { name: 'First menu' });
    first.focus();
    await userEvent.keyboard('{Enter}');
    await body.findByRole('menu');
    await userEvent.keyboard('{Tab}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Middle' })).toHaveFocus());
  },
};

function NestedDemo({ args }: { args: DemoArgs }) {
  const [details, setDetails] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <Page>
      <Menu>
        <MenuTrigger asChild ref={triggerRef}>
          <Button variant="secondary">More actions</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={() => setDetails(true)}>Details…</MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={details} onOpenChange={setDetails}>
        <DialogContent size="md" returnFocusRef={triggerRef}>
          <DialogHeader>
            <DialogTitle>Details</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <Menu>
              <MenuTrigger asChild>
                <Button variant="secondary">Inner actions</Button>
              </MenuTrigger>
              <MenuContent>
                <Items args={args} />
              </MenuContent>
            </Menu>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </Page>
  );
}

/** A menu whose item opens a Dialog that holds a second menu: each one opens, closes and returns the focus on its own. */
export const MenuInDialogFromMenu: Story = {
  render: (args) => <NestedDemo args={args} />,
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const outer = within(canvasElement).getByRole('button', { name: 'More actions' });
    outer.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(await body.findByRole('menuitem', { name: 'Details…' }));
    const dialog = await body.findByRole('dialog', { name: 'Details' });
    const inner = within(dialog).getByRole('button', { name: 'Inner actions' });
    inner.focus();
    await userEvent.keyboard('{ArrowDown}');
    await body.findByRole('menu');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(args.onDuplicate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await expect(dialog).toBeInTheDocument();
    await waitFor(() => expect(inner).toHaveFocus());
  },
};

interface NavigationArgs {
  disabled: boolean;
  disabledReason: string;
  href: string;
  onNavigate: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}

const navigationArgTypes = {
  disabled: storyControl({
    control: 'boolean',
    description: 'Prop of `MenuLinkItem`: disables the "Billing" item (no `href` in the DOM, skipped by the arrows).',
  }),
  disabledReason: storyControl({
    control: 'text',
    description:
      'Prop of `MenuLinkItem`: why "Billing" is unavailable (no `href`, shown under it, reachable with the arrows). Blank: none.',
  }),
  href: storyControl({ control: 'text', description: 'Prop of `MenuLinkItem`: the destination of the "Reports" item.' }),
  onNavigate: storyControl({
    control: false,
    description:
      'Prop of `MenuLinkItem`: called once on a plain click or Enter, after the menu closed and the focus returned to the trigger.',
  }),
};

function NavigationMenu({ args, defaultOpen }: { args: NavigationArgs; defaultOpen?: boolean }) {
  return (
    <Page>
      <Menu defaultOpen={defaultOpen} modal={!defaultOpen}>
        <MenuTrigger asChild>
          <Button variant="secondary">Switch workspace</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuLinkItem href="/overview" aria-current="page" onNavigate={args.onNavigate}>
            Overview
          </MenuLinkItem>
          <MenuLinkItem href="/billing" disabled={args.disabled} disabledReason={args.disabledReason} onNavigate={args.onNavigate}>
            Billing
          </MenuLinkItem>
          <MenuLinkItem href={args.href} onNavigate={args.onNavigate}>
            Reports
          </MenuLinkItem>
          <MenuItem>Settings</MenuItem>
        </MenuContent>
      </Menu>
    </Page>
  );
}

/**
 * `MenuLinkItem`: a menu item that is a real `<a href>`. A plain click or Enter goes to `onNavigate` (any router; the
 * browser's navigation is cancelled), a click with Ctrl, Cmd or Shift opens the `href` in the browser untouched. Controls:
 * `disabled` and `href`; `onNavigate` is in Actions. The play function opens the menu from the keyboard, goes down past
 * the disabled item, presses Enter and checks the call and the focus back on the trigger.
 */
export const NavigationItems: StoryObj<NavigationArgs> = {
  argTypes: navigationArgTypes,
  args: { disabled: true, disabledReason: '', href: '/reports', onNavigate: fn() },
  render: (args) => <NavigationMenu args={args} />,
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'Switch workspace' });
    trigger.focus();
    await userEvent.keyboard('{ArrowDown}');
    const body = within(canvasElement.ownerDocument.body);
    const overview = await body.findByRole('menuitem', { name: 'Overview' });
    await waitFor(() => expect(overview).toHaveFocus());
    await expect(overview).toHaveAttribute('href', '/overview');
    await expect(overview).toHaveAttribute('aria-current', 'page');
    // "Billing" is disabled: the arrow skips it and lands on "Reports".
    await userEvent.keyboard('{ArrowDown}');
    const reports = body.getByRole('menuitem', { name: 'Reports' });
    await expect(reports).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onNavigate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  },
};

/** The open menu with link items: current page, an item unavailable with its reason and a plain action (visual baseline). */
export const NavigationItemsOpen: StoryObj<NavigationArgs> = {
  tags: ['visual'],
  argTypes: navigationArgTypes,
  args: { disabled: false, disabledReason: 'Only workspace owners can see billing', href: '/reports', onNavigate: fn() },
  render: (args) => <NavigationMenu args={args} defaultOpen />,
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const menu = await body.findByRole('menu', { name: 'Switch workspace' });
    await waitFor(() => expect(menu).toBeVisible());
    await expect(body.getByRole('menuitem', { name: 'Billing' })).not.toHaveAttribute('href');
  },
};

interface PanelArgs {
  presentation: MenuPresentation;
  title: string;
  items: number;
  withReason: boolean;
  onSelect: (event: Event) => void;
  onOpenChange: (open: boolean) => void;
}

const PANEL_ITEMS = ['Rename', 'Duplicate', 'Share…', 'Export', 'Print', 'Move…', 'Assign…', 'Subscribe', 'Show history', 'Copy the link', 'Archive'];

/**
 * `presentation="auto"` on `MenuContent`: below 768px the menu is a panel at the bottom of the screen, with the same items and
 * the same keyboard; from 768px it is anchored to its button, as always. Controls: `presentation`, `title`, how many items,
 * one of them unavailable. The play function opens the menu, chooses an item, checks the call and the focus back on the
 * button, then leaves the menu open (visual baseline).
 */
export const BottomPanel: StoryObj<PanelArgs> = {
  tags: ['visual'],
  argTypes: {
    title: storyControl({ control: 'text', description: 'Prop of `MenuContent` (see its tab): the title of the panel.' }),
    items: storyControl({ control: { type: 'range', min: 2, max: PANEL_ITEMS.length, step: 1 }, description: 'How many items, besides "Delete".' }),
    withReason: storyControl({ control: 'boolean', description: 'The second item has a `disabledReason`.' }),
    onSelect: storyControl({ control: false, description: 'The `onSelect` of every `MenuItem`.' }),
  },
  args: { presentation: 'auto', title: 'Record actions', items: 4, withReason: true, onSelect: fn() },
  render: ({ presentation, title, items, withReason, onSelect, onOpenChange }) => (
    <Page>
      <Menu onOpenChange={onOpenChange}>
        <MenuTrigger asChild>
          <Button variant="secondary">More actions</Button>
        </MenuTrigger>
        <MenuContent presentation={presentation} title={title}>
          {PANEL_ITEMS.slice(0, items).map((name, index) => (
            <MenuItem key={name} onSelect={onSelect} disabledReason={withReason && index === 1 ? 'Only its owner can duplicate a record' : undefined}>
              {name}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem tone="danger" onSelect={onSelect}>
            Delete…
          </MenuItem>
        </MenuContent>
      </Menu>
    </Page>
  ),
  play: async ({ args, canvasElement }) => {
    const trigger = within(canvasElement).getByRole('button', { name: 'More actions' });
    const body = within(canvasElement.ownerDocument.body);
    const panel = args.presentation === 'sheet' || (args.presentation === 'auto' && window.innerWidth < 768);
    const name = panel && args.title.trim() ? args.title : 'More actions';
    await userEvent.click(trigger);
    const menu = await body.findByRole('menu', { name });
    if (panel) await expect(menu).toHaveAttribute('data-presentation', 'sheet');
    else await expect(menu).not.toHaveAttribute('data-presentation');
    await userEvent.click(body.getByRole('menuitem', { name: 'Rename' }));
    await expect(args.onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
    await userEvent.click(trigger);
    await body.findByRole('menu', { name });
  },
};
