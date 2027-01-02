import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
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
import { Field, type FieldStateProps } from '../field/Field';
import { Input } from '../input/Input';
import type { FieldState } from '../field/FieldContext';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { expectFocusLine, FIELD_FOCUS_ARG_TYPES, FIELD_FOCUS_ARGS, tabToFocusLine, type FieldFocusArgs } from '../internal/field-focus-story';
import { repositionAfterMotion } from '../internal/settle-motion';
import { storyControl, withoutControls } from '../internal/story-docs';
import type { OverlayPresentationPreference } from '../overlay/presentation';
import { Combobox, type ComboboxOption, type ComboboxSize } from './Combobox';
import { defaultComboboxFilter } from './filter';
import { useCombobox } from './use-combobox';

const SIZES: ComboboxSize[] = ['sm', 'md'];
const STATES: FieldState[] = ['default', 'disabled', 'forced', 'locked'];

const CITIES: ComboboxOption[] = [
  { value: 'mi', label: 'Milano' },
  { value: 'mo', label: 'Modena' },
  { value: 'mn', label: 'Mantova', disabled: true },
  { value: 'mc', label: 'Macerata' },
  { value: 'sp', label: 'São Paulo' },
  { value: 'to', label: 'Torino' },
  { value: 'rm', label: 'Roma' },
];

const MANY: ComboboxOption[] = Array.from({ length: 200 }, (_, i) => ({
  value: `c${i + 1}`,
  label: `Customer ${String(i + 1).padStart(3, '0')}`,
}));

const STATUSES: ComboboxOption[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'review', label: 'In review' },
  { value: 'approved', label: 'Approved' },
];

const LONG: ComboboxOption[] = [
  {
    value: 'a',
    label: 'Temporary association of enterprises between maintenance and logistics service providers of the North-East',
  },
  { value: 'b', label: 'Short' },
  {
    value: 'c',
    label: 'Permanent consortium for the infrastructure and general construction of the metropolitan area',
  },
];

interface DemoArgs {
  size: ComboboxSize;
  placeholder: string;
  emptyLabel: string;
  clearOnEmpty: boolean;
  presentation: OverlayPresentationPreference;
  state: FieldState;
  onValueChange: (value: string | undefined) => void;
}

const meta: Meta<DemoArgs> = {
  title: 'Forms/Combobox',
  // The stories drive the component through a demo wrapper (`Meta<...Args>`): `never` keeps the docs
  // props table of the real component without forcing the wrapper's args to match its props.
  component: Combobox as never,
  // Overlays opened at mount, autofocus and history changes would take over the Docs page if the stories
  // were rendered inline: each story gets its own iframe there.
  parameters: { layout: 'padded', docs: { story: { inline: false, height: '360px' } } },
  argTypes: {
    size: { control: 'radio', options: SIZES },
    placeholder: { control: 'text', description: 'Native `placeholder` of the input, shown while nothing is typed or selected.' },
    emptyLabel: { control: 'text' },
    clearOnEmpty: { control: 'boolean' },
    presentation: { control: 'radio', options: ['auto', 'popover', 'sheet'] },
    onValueChange: { control: false },
    // Set by the demo (the city list, a local controlled value).
    ...withoutControls('options', 'value', 'defaultValue', 'unknownValueLabel', 'filter', 'labels'),
    // forced = value decided by a business rule; locked = not editable. Neither ever opens the list.
    state: storyControl({
      control: 'radio',
      options: STATES,
      description: '`state` of the surrounding `Field` (`forced`: value decided by a rule, `locked`: not editable; neither opens the list).',
    }),
  },
  args: {
    size: 'md',
    placeholder: 'Search for a city',
    emptyLabel: 'No results',
    clearOnEmpty: false,
    presentation: 'auto',
    state: 'default',
    onValueChange: fn(),
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

// Only Playground/Manual map `state` onto the Field; elsewhere `Controlled` drops it, so the control would be inert.
const NO_STATE = { controls: { exclude: ['state'] } };

const column = { display: 'grid', gap: 16, maxWidth: 320 } as const;
// No row gap: every Field carries the distance to what follows it (`--space-rop-field-gap`).
const fieldColumn = { display: 'grid', maxWidth: 320 } as const;
const stateProps = (state: FieldState) =>
  ({
    state,
    stateReason: state === 'default' ? undefined : 'Set by the master agreement.',
  }) as FieldStateProps;

/** A controlled Combobox that reports every user pick to `onValueChange` (the Actions panel). */
function Controlled({
  options = CITIES,
  initial,
  unknownValueLabel,
  size,
  placeholder,
  emptyLabel,
  clearOnEmpty,
  presentation,
  onValueChange,
}: {
  options?: ComboboxOption[];
  initial?: string;
  unknownValueLabel?: string;
} & Pick<DemoArgs, 'size' | 'placeholder' | 'emptyLabel' | 'clearOnEmpty' | 'presentation' | 'onValueChange'>) {
  const [value, setValue] = useState<string | undefined>(initial);
  return (
    <Combobox
      options={options}
      value={value}
      size={size}
      placeholder={placeholder}
      emptyLabel={emptyLabel}
      clearOnEmpty={clearOnEmpty}
      presentation={presentation}
      unknownValueLabel={unknownValueLabel}
      onValueChange={(next) => {
        setValue(next);
        onValueChange(next);
      }}
    />
  );
}

const input = (canvasElement: HTMLElement, name = 'City') => within(canvasElement).getByRole('combobox', { name });
const listbox = () => within(document.body).findByRole('listbox');
/** Where the text is typed once the list is open: the search of the sheet on a phone, else the input. */
const typingIn = (control: HTMLElement) => within(document.body).queryByRole('searchbox') ?? control;
/** The region that says "no results": next to the input, or in the sheet once it is open. */
const statusOf = (canvasElement: HTMLElement) =>
  within(typingIn(canvasElement).closest<HTMLElement>('[role="dialog"]') ?? canvasElement).getByRole('status');

/** Copy-paste example: a city Combobox with local options and an in-memory filter. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('Combobox.example.tsx'),
};

/**
 * Controls: `size`, `placeholder`, `emptyLabel`, `clearOnEmpty` and the Field `state`;
 * `onValueChange` is in Actions. The play function types "mil", moves down past the disabled
 * option and picks with Enter, checks the input and that Actions got exactly that value, then
 * types a text with no results, leaves with Tab (the sheet of a phone with Escape) and checks the revert with no new call.
 */
export const Playground: Story = {
  tags: ['playground'],
  render: ({ state, ...args }) => (
    <div style={column}>
      <Field label="City" help="Supplier registered office" {...stateProps(state)}>
        <Controlled {...args} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    if (args.state !== 'default') return;
    const control = input(canvasElement);
    await userEvent.type(control, 'm');
    await listbox();
    // "m" matches Milano, Modena, Mantova (disabled), Macerata and Roma: Milano is active, the
    // first arrow goes to Modena, the second skips Mantova and lands on Macerata.
    // In the sheet of a phone no option is active until an arrow is pressed.
    const inSheet = typingIn(control) !== control;
    await userEvent.keyboard(`${inSheet ? '{ArrowDown}' : ''}{ArrowDown}{ArrowDown}{Enter}`);
    await waitFor(() => expect(control).toHaveValue('Macerata'));
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await expect(args.onValueChange).toHaveBeenLastCalledWith('mc');
    if (inSheet) {
      await waitFor(() => expect(control).toHaveFocus());
      await userEvent.click(control);
      await userEvent.type(typingIn(control), 'xyz');
      await waitFor(() => expect(statusOf(canvasElement)).toHaveTextContent(args.emptyLabel));
      await userEvent.keyboard('{Escape}');
    } else {
      await userEvent.clear(control);
      await userEvent.type(control, 'xyz');
      // Scoped to the list: the live region next to the input carries the same text.
      await expect(await within(await listbox()).findByText(args.emptyLabel)).toBeInTheDocument();
      await userEvent.tab();
    }
    await waitFor(() => expect(control).toHaveValue('Macerata'));
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
  },
};

/** The Playground without a play function: for manual testing and for the e2e that drive the real keyboard and mouse. */
export const Manual: Story = {
  render: Playground.render,
};

/** Page-level shot with the list open and a selection (check and highlight visible). */
export const Base: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="City" help="Supplier registered office">
        <Controlled {...args} initial="mo" />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(input(canvasElement));
    const list = await listbox();
    await expect(within(list).getByRole('option', { name: 'Modena' })).toHaveAttribute('aria-selected', 'true');
  },
};

/**
 * Controls: `emptyLabel` (the list message and the screen reader announcement), `size`,
 * `placeholder`, `clearOnEmpty`. The play function checks that the visually hidden status region
 * is there, empty, before typing; types a text with no results and checks the same node now
 * carries `emptyLabel` while the message is a disabled option the arrows never reach; then types
 * a matching text and checks the region is empty again.
 */
export const NoResults: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="City">
        <Controlled {...args} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const control = input(canvasElement);
    await expect(statusOf(canvasElement)).toHaveTextContent(/^$/u);
    await userEvent.click(control);
    const status = statusOf(canvasElement);
    await expect(status).toHaveTextContent(/^$/u);
    // Results first: the region stays empty.
    await userEvent.type(typingIn(control), 'tor');
    await expect(await within(await listbox()).findByRole('option', { name: 'Torino' })).toBeInTheDocument();
    await expect(status).toHaveTextContent(/^$/u);
    await userEvent.clear(typingIn(control));
    await userEvent.type(typingIn(control), 'zzz');
    if (typingIn(control) !== control) {
      // The sheet of a phone: no list, the message with a way back, and the same region.
      await waitFor(() => expect(status).toHaveTextContent(args.emptyLabel));
      await expect(statusOf(canvasElement)).toBe(status);
      await expect(within(document.body).queryByRole('option')).toBeNull();
      return;
    }
    const list = await listbox();
    // The message is the listbox's only option, disabled: the arrows never make it active.
    await waitFor(() => expect(within(list).getAllByRole('option')).toHaveLength(1));
    const empty = within(list).getByRole('option');
    await expect(empty).toHaveTextContent(args.emptyLabel);
    await expect(empty).toHaveAttribute('aria-disabled', 'true');
    // Announced through the region mounted from the start, not by the option (the focus is on the input).
    await waitFor(() => expect(status).toHaveTextContent(args.emptyLabel));
    await expect(within(canvasElement).getByRole('status')).toBe(status);
    await userEvent.keyboard('{ArrowDown}');
    await expect(input(canvasElement)).not.toHaveAttribute('aria-activedescendant');
  },
};

const CARRIERS: ComboboxOption[] = [
  'Alpine Freight', 'Atlantic Cargo', 'Baltic Lines', 'Blue Arrow Express', 'Central Parcel', 'Continental Road', 'Danube Shipping', 'Eastgate Logistics',
  'Harbour Transport', 'Iberia Courier', 'Marina Express', 'Meridian Haulage', 'Northway Couriers', 'Polar Line', 'Rapid Post', 'Swift Parcel',
].map((label) => ({ value: label.toLowerCase().replaceAll(' ', '-'), label }));

/**
 * On a screen narrower than 768px the options open in a sheet at the bottom of the screen, with a search of its own that
 * starts empty and the chosen option in view; from there up they are in a list next to the field. `presentation` forces
 * one of the two at every width. With `clearOnEmpty` the sheet has a "Clear" button. The play function opens it, searches,
 * picks an option, checks the call, the field and its focus, and opens it again.
 */
export const AdaptivePresentation: Story = {
  tags: ['visual'],
  args: { placeholder: 'Search for a carrier', clearOnEmpty: true },
  parameters: NO_STATE,
  render: (args) => (
    <div style={fieldColumn}>
      <Field label="Customer reference">
        <Input defaultValue="PO-2026-0418" />
      </Field>
      <Field label="Carrier" help="Who takes the goods to the delivery address">
        <Controlled {...args} options={CARRIERS} initial="meridian-haulage" />
      </Field>
      <Field label="Tracking number">
        <Input />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const control = input(canvasElement, 'Carrier');
    await userEvent.click(control);
    await expect(within(await listbox()).getByRole('option', { name: 'Meridian Haulage' })).toHaveAttribute('aria-selected', 'true');
    const typing = typingIn(control);
    await userEvent.clear(typing);
    await userEvent.type(typing, 'mar');
    await waitFor(() => expect(within(document.body).getAllByRole('option')).toHaveLength(1));
    await userEvent.click(within(await listbox()).getByRole('option', { name: 'Marina Express' }));
    await waitFor(() => expect(control).toHaveFocus());
    await expect(control).toHaveValue('Marina Express');
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await expect(args.onValueChange).toHaveBeenLastCalledWith('marina-express');
    await waitFor(() => expect(within(document.body).queryByRole('option')).toBeNull());
    await userEvent.click(control);
    await listbox();
    await repositionAfterMotion();
  },
};

/** A Combobox in an invalid Field: the input is `aria-invalid` and the message is linked to it. Click the input to open the list. */
export const WithError: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="City" error="Select a city" required>
        <Controlled {...args} />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(input(canvasElement)).toHaveAttribute('aria-invalid', 'true');
    await userEvent.click(input(canvasElement));
    await listbox();
  },
};

/** A disabled Field: the input is not focusable and clicking it does not open the list; the reason is read by assistive technology. */
export const Disabled: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="City" state="disabled" stateReason="Not editable while in draft">
        <Controlled {...args} initial="mi" />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(input(canvasElement));
    await expect(within(document.body).queryByRole('listbox')).toBeNull();
    await expect(input(canvasElement)).toBeDisabled();
  },
};

/** Focusable, shows the value, and nothing opens it: not typing, the arrows, Enter or a click. */
export const Forced: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="City" state="forced" stateReason="Set by the master agreement.">
        <Controlled {...args} initial="mi" />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const control = input(canvasElement);
    await userEvent.tab();
    await expect(control).toHaveFocus();
    await userEvent.keyboard('{Enter}{ArrowDown}{ArrowUp}to');
    await userEvent.click(control);
    await expect(within(document.body).queryByRole('listbox')).toBeNull();
    await expect(control).toHaveValue('Milano');
    await expect(control).toHaveAccessibleDescription('Set by the master agreement.');
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/** A value the catalogue no longer has: the input shows the declared label (or the raw value), and nothing is reported. */
export const UnknownValue: Story = {
  parameters: NO_STATE,
  render: (args) => (
    <div style={fieldColumn}>
      <Field label="City">
        <Controlled {...args} initial="zz" unknownValueLabel="(no longer available)" />
      </Field>
      <Field label="City (no label)">
        <Controlled {...args} initial="yy" />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    await expect(input(canvasElement)).toHaveValue('(no longer available)');
    await expect(input(canvasElement, 'City (no label)')).toHaveValue('yy');
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/** 200 options: the list scrolls inside a declared maximum height and the arrows keep the active option in view. */
export const LongList: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="Customer">
        <Controlled {...args} options={MANY} />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(input(canvasElement, 'Customer'));
    await listbox();
  },
};

/** Very long labels: the input stays inside the Field's width; the list wraps them. */
export const LongLabels: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <div style={column}>
      <Field label="Company name">
        <Controlled {...args} options={LONG} initial="a" />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const control = input(canvasElement, 'Company name');
    await expect(control.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    await userEvent.click(control);
    await listbox();
  },
};

/**
 * "Load data": the parent sets the options and the value after the mount. The selection shows up
 * and `onValueChange` is never called (the Actions panel stays empty).
 */
export const AsyncLoad: Story = {
  tags: ['visual'],
  // This render builds a bare Combobox from `size` and `placeholder` only.
  parameters: { controls: { exclude: ['state', 'emptyLabel', 'clearOnEmpty'] } },
  render: ({ size, placeholder, onValueChange }) => {
    function Host() {
      const [data, setData] = useState<{
        options: ComboboxOption[];
        value?: string;
      }>({ options: [] });
      return (
        <div style={fieldColumn}>
          <Button onClick={() => setData({ options: CITIES, value: 'to' })} style={{ marginBottom: 16 }}>
            Load data
          </Button>
          <Field label="City">
            <Combobox
              options={data.options}
              value={data.value}
              size={size}
              placeholder={placeholder}
              onValueChange={(next) => {
                setData((d) => ({ ...d, value: next }));
                onValueChange(next);
              }}
            />
          </Field>
        </div>
      );
    }
    return <Host />;
  },
  play: async ({ args, canvasElement }) => {
    await expect(input(canvasElement)).toHaveValue('');
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Load data' }));
    await waitFor(() => expect(input(canvasElement)).toHaveValue('Torino'));
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/** Two Comboboxes on the page: distinct ids, and opening the second closes the first. */
export const Two: Story = {
  parameters: NO_STATE,
  render: (args) => (
    <div style={fieldColumn}>
      <Field label="City of birth">
        <Controlled {...args} />
      </Field>
      <Field label="City of residence">
        <Controlled {...args} />
      </Field>
    </div>
  ),
};

/** Close to the bottom edge of the viewport: the list opens upward (or shrinks) and stays on screen. */
export const NearBottom: Story = {
  parameters: NO_STATE,
  render: (args) => (
    <div>
      <div style={{ height: '70vh' }} />
      <div style={column}>
        <Field label="City">
          <Controlled {...args} />
        </Field>
      </div>
    </div>
  ),
};

/** The same field low in a tall page, for the virtual keyboard e2e (`visualViewport` simulated). */
export const KeyboardSafe: Story = {
  parameters: NO_STATE,
  render: (args) => (
    <div>
      <div style={{ height: '40vh' }} />
      <div style={column} data-testid="kb-field">
        <Field label="City">
          <Controlled {...args} options={MANY} />
        </Field>
      </div>
      <div style={{ height: '80vh' }} />
    </div>
  ),
};

/**
 * Keyboard focus: the border becomes a 2px line in the focus colour, inside the input, and in the error colour when the
 * field is `invalid` (its 1px red border thickens); nothing around it moves. The focus stays on the input while the
 * list is open next to it, and so does the line. The play function tabs to the input, checks the line, opens the list, checks the
 * line again and picks the next option (`onValueChange` reports it).
 */
export const FocusState: StoryObj<FieldFocusArgs & { onValueChange: (value: string | undefined) => void }> = {
  tags: ['visual', 'visual-focus'],
  args: { ...FIELD_FOCUS_ARGS, label: 'Status', onValueChange: fn() },
  parameters: { controls: { include: ['invalid', 'size', 'label', 'onValueChange'] } },
  argTypes: FIELD_FOCUS_ARG_TYPES,
  render: ({ invalid, size, label, onValueChange }) => (
    <div style={fieldColumn}>
      <Field label={label} help="Shown in the list." error={invalid ? 'Select another status.' : undefined}>
        <Combobox size={size} options={STATUSES} defaultValue="draft" presentation="popover" data-visual-focus="" onValueChange={onValueChange} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const control = within(canvasElement).getByRole('combobox');
    await tabToFocusLine(control, args.invalid);
    await userEvent.keyboard('{ArrowDown}');
    await listbox();
    await expectFocusLine(control, args.invalid);
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await waitFor(() => expect(within(document.body).queryByRole('listbox')).toBeNull());
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await expect(args.onValueChange).toHaveBeenLastCalledWith('review');
    await expect(control).toHaveFocus();
    await expectFocusLine(control, args.invalid);
  },
};

/** The popover is above the dialog: the options take the click and the dialog stays open. */
export const InsideDialog: Story = {
  tags: ['visual'],
  parameters: NO_STATE,
  render: (args) => (
    <Dialog defaultOpen>
      <DialogTrigger asChild>
        <Button variant="primary">Open</Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Edit supplier</DialogTitle>
          <DialogClose />
        </DialogHeader>
        <DialogBody>
          <Field label="City">
            <Controlled {...args} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
  play: async ({ args }) => {
    const body = within(document.body);
    const dialog = await body.findByRole('dialog', {
      name: 'Edit supplier',
    });
    await userEvent.type(within(dialog).getByRole('combobox', { name: 'City' }), 'm');
    const list = await listbox();
    await repositionAfterMotion();
    for (const option of within(list).getAllByRole('option')) {
      const box = option.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      await expect(option.contains(hit)).toBe(true);
    }
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/**
 * Same stacking as in a Dialog: the options are above the sheet and a pick leaves it open. The play function first
 * closes the sheet with its close button (the focus goes back to the trigger) and opens it again.
 */
export const InsideSheet: Story = {
  parameters: NO_STATE,
  render: (args) => (
    <Sheet defaultOpen>
      <main style={{ padding: 24, fontFamily: 'var(--font-rop-sans)' }}>
        <h1 style={{ margin: '0 0 12px', fontSize: 20 }}>Suppliers</h1>
        <SheetTrigger asChild>
          <Button>Edit supplier</Button>
        </SheetTrigger>
      </main>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Edit supplier</SheetTitle>
          <SheetClose />
        </SheetHeader>
        <SheetBody>
          <Field label="City">
            <Controlled {...args} />
          </Field>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
  play: async ({ canvasElement }) => {
    const body = within(document.body);
    // #721: the close button of the header closes the sheet (by touch it is the only way out: 44 x 44 px there) and
    // the focus goes back to the trigger; the sheet is opened again for the rest.
    await userEvent.click(await body.findByRole('button', { name: 'Close: Edit supplier' }));
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    const opener = within(canvasElement).getByRole('button', { name: 'Edit supplier' });
    await waitFor(() => expect(opener).toHaveFocus());
    await userEvent.click(opener);
    const sheet = await body.findByRole('dialog', {
      name: 'Edit supplier',
    });
    await userEvent.type(within(sheet).getByRole('combobox', { name: 'City' }), 'o');
    const list = await listbox();
    await repositionAfterMotion();
    for (const option of within(list).getAllByRole('option')) {
      const box = option.getBoundingClientRect();
      await expect(option.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))).toBe(
        true,
      );
    }
    await userEvent.click(within(list).getByRole('option', { name: 'Torino' }));
    await expect(await body.findByRole('dialog', { name: 'Edit supplier' })).toBeInTheDocument();
    await waitFor(() => expect(within(sheet).getByRole('combobox', { name: 'City' })).toHaveValue('Torino'));
  },
};

function HeadlessDemo({ onValueChange }: { onValueChange: (value: string | undefined) => void }) {
  const [selected, setSelected] = useState<ComboboxOption | null>(null);
  const combobox = useCombobox<ComboboxOption>({
    items: CITIES,
    itemToString: (city) => city.label,
    itemToKey: (city) => city.value,
    isItemDisabled: (city) => !!city.disabled,
    selectedItem: selected,
    // The default filter (case- and diacritics-insensitive substring), capped to three results.
    filter: (items, inputValue) => defaultComboboxFilter(items, inputValue, (city) => city.label).slice(0, 3),
    onSelectedItemChange: (city) => {
      setSelected(city);
      onValueChange(city?.value);
    },
  });
  return (
    <div style={{ ...column, fontFamily: 'var(--font-rop-sans, sans-serif)' }}>
      <label>
        City{' '}
        <input {...combobox.getInputProps()} style={{ border: '1px solid var(--color-rop-border)', padding: '4px 8px' }} />
      </label>
      <ul {...combobox.getListboxProps({ 'aria-label': 'Cities' })} hidden={!combobox.isOpen} style={{ margin: 0, paddingLeft: 16 }}>
        {combobox.filteredItems.map((city, index) => (
          <li
            key={city.value}
            {...combobox.getOptionProps(city, index)}
            style={{ fontWeight: index === combobox.activeIndex ? 700 : 400 }}
          >
            {city.label}
          </li>
        ))}
        {combobox.filteredItems.length === 0 && (
          <li role="option" aria-disabled="true" aria-selected="false">
            No results
          </li>
        )}
      </ul>
    </div>
  );
}

/**
 * Headless hook: `useCombobox` gives the input, listbox and option props (ARIA combobox with listbox,
 * focus stays on the input) and no markup or style; `defaultComboboxFilter(items, inputValue,
 * itemToString)` is the filter `Combobox` uses and can be wrapped in a custom `filter`. Here the
 * filter caps the results to three. The play function types "m" and checks that only three of the
 * four matching cities are listed, then narrows to "mod" and picks it with the keyboard.
 */
export const HeadlessHook: Story = {
  name: 'Headless hook: useCombobox',
  parameters: { controls: { include: ['onValueChange'] } },
  render: ({ onValueChange }) => <HeadlessDemo onValueChange={onValueChange} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('combobox', { name: 'City' });
    await userEvent.click(field);
    await userEvent.keyboard('m');
    await waitFor(() => expect(canvas.getAllByRole('option')).toHaveLength(3));
    await userEvent.keyboard('od');
    await waitFor(() => expect(canvas.getAllByRole('option')).toHaveLength(1));
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(field).toHaveValue('Modena'));
    await expect(args.onValueChange).toHaveBeenLastCalledWith('mo');
  },
};
