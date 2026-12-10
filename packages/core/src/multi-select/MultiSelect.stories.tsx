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
import type { FieldState } from '../field/FieldContext';
import { expectFocusLine, FIELD_FOCUS_ARG_TYPES, FIELD_FOCUS_ARGS, tabToFocusLine, type FieldFocusArgs } from '../internal/field-focus-story';
import { repositionAfterMotion } from '../internal/settle-motion';
import { storyControl, withoutControls } from '../internal/story-docs';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { MultiSelect, type MultiSelectOption, type MultiSelectSize } from './MultiSelect';

const SIZES: MultiSelectSize[] = ['sm', 'md'];
const STATES: FieldState[] = ['default', 'disabled', 'forced', 'locked'];

const COST_CENTERS: MultiSelectOption[] = [
  { value: 'adm', label: 'Administration' },
  { value: 'fin', label: 'Finance' },
  { value: 'hr', label: 'Human resources' },
  { value: 'it', label: 'IT services' },
  { value: 'log', label: 'Logistics', disabled: true },
  { value: 'mkt', label: 'Marketing' },
  { value: 'ops', label: 'Operations' },
  { value: 'rnd', label: 'Research and development' },
  { value: 'sal', label: 'Sales' },
];

const TAGS: MultiSelectOption[] = ['Archived', 'Confirmed', 'Delivered', 'Draft', 'In progress', 'In review', 'On hold', 'Planned'].map(
  (label) => ({ value: label, label }),
);

const FOCUS_TAGS = ['Confirmed', 'Delivered', 'In progress', 'In review', 'On hold'];

const LONG_LABEL: MultiSelectOption = {
  value: 'long',
  label: 'Shared services of the North-East regional maintenance and logistics consortium',
};

const MANY: MultiSelectOption[] = Array.from({ length: 30 }, (_, i) => ({
  value: `cc${i + 1}`,
  label: `CC-${String(i + 1).padStart(3, '0')}`,
}));

interface DemoArgs {
  fieldState: FieldState;
  size: MultiSelectSize;
  invalid: boolean;
  required: boolean;
  placeholder: string;
  options: MultiSelectOption[];
  onValueChange: (values: string[]) => void;
}

const meta: Meta<DemoArgs> = {
  title: 'Forms/MultiSelect',
  component: MultiSelect as never,
  parameters: { layout: 'padded', docs: { story: { inline: false, height: '380px' } } },
  argTypes: {
    size: { control: 'radio', options: SIZES },
    placeholder: { control: 'text', description: 'Native `placeholder` of the search input, shown while nothing is typed.' },
    options: { control: 'object' },
    onValueChange: { control: false },
    // Set by the demo (a local controlled value, the default texts and filter).
    ...withoutControls('value', 'defaultValue', 'filter', 'unknownValueLabel', 'labels'),
    // forced = decided by a business rule; locked = not editable. Neither opens nor changes the value.
    fieldState: storyControl({ control: 'radio', options: STATES, description: '`state` of the surrounding `Field` (`forced` / `locked`: neither opens nor changes the value).' }),
    invalid: storyControl({ control: 'boolean', description: 'Gives the surrounding `Field` an `error`.' }),
    required: storyControl({ control: 'boolean', description: '`required` of the surrounding `Field`.' }),
  },
  args: {
    fieldState: 'default',
    size: 'md',
    invalid: false,
    required: false,
    placeholder: 'Search cost centers',
    options: COST_CENTERS,
    onValueChange: fn(),
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

const column = { display: 'grid', gap: 16, maxWidth: 360 } as const;
// No row gap: every Field carries the distance to what follows it (`--space-rop-field-gap`).
const fieldColumn = { display: 'grid', maxWidth: 360 } as const;

function fieldProps({ fieldState, invalid, required }: Pick<DemoArgs, 'fieldState' | 'invalid' | 'required'>) {
  return {
    state: fieldState,
    stateReason: fieldState === 'default' || fieldState === 'disabled' ? undefined : 'Set by the budget owner.',
    error: invalid ? 'Pick at least one cost center.' : undefined,
    required,
  } as FieldStateProps & { error?: string; required: boolean };
}

/** A controlled MultiSelect that reports every user change to `onValueChange` (the Actions panel). */
function Controlled({
  initial = [],
  options,
  size,
  placeholder,
  onValueChange,
}: { initial?: string[] } & Pick<DemoArgs, 'options' | 'size' | 'placeholder' | 'onValueChange'>) {
  const [value, setValue] = useState<readonly string[]>(initial);
  return (
    <MultiSelect
      options={options}
      value={value}
      size={size}
      placeholder={placeholder}
      onValueChange={(next) => {
        setValue(next);
        onValueChange(next);
      }}
    />
  );
}

function Demo({ initial, ...args }: DemoArgs & { initial?: string[] }) {
  return (
    <div style={column}>
      <Field label="Cost centers" help="Where the invoice is charged" {...fieldProps(args)}>
        <Controlled {...args} initial={initial} />
      </Field>
    </div>
  );
}

const input = (canvasElement: HTMLElement, name = 'Cost centers') => within(canvasElement).getByRole('combobox', { name });
const listbox = () => within(document.body).findByRole('listbox');
const chipLabels = (canvasElement: HTMLElement) =>
  Array.from(canvasElement.querySelectorAll('[data-rop-multi-select] > span')).map((chip) => chip.textContent);

/** Copy-paste example: a cost-centers MultiSelect with an initial value. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('MultiSelect.example.tsx'),
};

/**
 * "Cost centers". Controls: the Field state, `size`, `invalid`, `required`, `placeholder`, the
 * `options` fixture; `onValueChange` is in Actions. The play function opens the list, picks three
 * options (two clicks and Enter) checking the list stays open, types a filter that hides a picked
 * value and checks its chip stays, then empties the text and removes the last chip with Backspace.
 */
export const Playground: Story = {
  tags: ['playground'],
  render: (args) => <Demo {...args} />,
  play: async ({ args, canvasElement }) => {
    if (args.fieldState !== 'default' || args.options !== COST_CENTERS) return;
    const control = input(canvasElement);
    await userEvent.click(control);
    const list = await listbox();
    await userEvent.click(within(list).getByRole('option', { name: 'Finance' }));
    await expect(list).toBeVisible();
    await userEvent.click(within(list).getByRole('option', { name: 'Marketing' }));
    await userEvent.type(control, 'sal');
    await userEvent.keyboard('{Enter}');
    await expect(await listbox()).toBeVisible();
    await expect(control).toHaveValue('');
    await expect(args.onValueChange).toHaveBeenCalledTimes(3);
    await expect(args.onValueChange).toHaveBeenLastCalledWith(['fin', 'mkt', 'sal']);
    await expect(chipLabels(canvasElement)).toEqual(['Finance', 'Marketing', 'Sales']);
    // A filter that hides Finance: its chip stays.
    await userEvent.type(control, 'mar');
    await waitFor(() => expect(within(document.body).getAllByRole('option')).toHaveLength(1));
    await expect(chipLabels(canvasElement)).toContain('Finance');
    await userEvent.clear(control);
    await userEvent.keyboard('{Backspace}');
    await expect(args.onValueChange).toHaveBeenLastCalledWith(['fin', 'mkt']);
    await expect(chipLabels(canvasElement)).toEqual(['Finance', 'Marketing']);
  },
};

/** The Playground without a play function: for manual testing and for the e2e that drive the real keyboard and mouse. */
export const Manual: Story = {
  render: (args) => <Demo {...args} />,
};

/** Empty, with the placeholder: as tall as a Combobox of the same size. */
export const Empty: Story = {
  tags: ['visual'],
  render: (args) => <Demo {...args} />,
};

/** Chips on one row, and enough chips to wrap on several rows (the field grows, nothing overflows). */
export const Chips: Story = {
  tags: ['visual'],
  render: (args) => (
    <div style={fieldColumn}>
      <Field label="One row">
        <Controlled {...args} initial={['fin', 'mkt']} />
      </Field>
      <Field label="Several rows">
        <Controlled {...args} initial={['adm', 'fin', 'hr', 'it', 'mkt', 'ops', 'rnd', 'sal']} />
      </Field>
    </div>
  ),
};

/** A chip with a very long label is truncated with a real max width; hovering it shows the full label. */
export const TruncatedChip: Story = {
  tags: ['visual'],
  render: (args) => (
    <div style={column}>
      <Field label="Cost centers">
        <Controlled {...args} options={[LONG_LABEL, ...COST_CENTERS]} initial={['long', 'sal']} />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const box = canvasElement.querySelector<HTMLElement>('[data-rop-multi-select]')!;
    const chip = box.querySelector<HTMLElement>(':scope > span')!;
    await expect(chip.getBoundingClientRect().right).toBeLessThanOrEqual(box.getBoundingClientRect().right);
    const text = chip.firstElementChild as HTMLElement;
    await expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
  },
};

/** The list open with two selected options (check and highlight visible). */
export const Open: Story = {
  tags: ['visual'],
  render: (args) => <Demo {...args} initial={['fin', 'sal']} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(input(canvasElement));
    const list = await listbox();
    await expect(within(list).getByRole('option', { name: 'Finance' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    await repositionAfterMotion();
  },
};

/** Every Field state, valid and invalid, with chips, at both sizes. */
export const States: Story = {
  tags: ['visual'],
  parameters: { controls: { include: [] } },
  render: (args) => (
    <div style={{ display: 'grid', columnGap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
      {SIZES.flatMap((size) =>
        STATES.flatMap((fieldState) =>
          [false, true].map((invalid) => (
            <Field
              key={`${size}-${fieldState}-${invalid}`}
              label={`${size} / ${fieldState}${invalid ? ' / invalid' : ''}`}
              {...fieldProps({ fieldState, invalid, required: false })}
            >
              <Controlled {...args} size={size} initial={['fin', 'sal']} />
            </Field>
          )),
        ),
      )}
      {SIZES.map((size) => (
        <Field key={size} label={`${size} / empty`}>
          <Controlled {...args} size={size} />
        </Field>
      ))}
    </div>
  ),
};

/**
 * `locked`: the chips are readable, the reason is read with the field, and no gesture opens the
 * list or changes the value (typing, arrows, Enter, Backspace, clicks on the input and on a chip).
 */
export const Locked: Story = {
  tags: ['visual'],
  args: { fieldState: 'locked' },
  render: (args) => <Demo {...args} initial={['fin', 'mkt']} />,
  play: async ({ args, canvasElement }) => {
    if (args.fieldState !== 'locked') return;
    const control = input(canvasElement);
    await userEvent.tab();
    await expect(control).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{Enter}ab{Backspace}{Backspace}');
    await userEvent.click(control);
    await userEvent.click(canvasElement.querySelector<HTMLElement>('[data-rop-multi-select] > span')!);
    await expect(within(document.body).queryByRole('listbox')).toBeNull();
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
    await expect(chipLabels(canvasElement)).toEqual(['Finance', 'Marketing']);
    await expect(control).toHaveAccessibleDescription(/^Set by the budget owner\./u);
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/** 30 values: the field grows row by row; the page stays the only scroller. */
export const ManyValues: Story = {
  render: (args) => (
    <div style={column}>
      <Field label="Cost centers">
        <Controlled {...args} options={MANY} initial={MANY.map((o) => o.value)} />
      </Field>
    </div>
  ),
};

/**
 * "Load data": the parent sets the options and the value after the mount. The raw chips become
 * labels and `onValueChange` is never called (the Actions panel stays empty).
 */
export const AsyncLoad: Story = {
  parameters: { controls: { include: ['size', 'placeholder'] } },
  render: ({ size, placeholder, onValueChange }) => {
    function Host() {
      const [data, setData] = useState<{ options: MultiSelectOption[]; value: readonly string[] }>({
        options: [],
        value: ['mkt', 'sal'],
      });
      return (
        <div style={fieldColumn}>
          <Button onClick={() => setData((d) => ({ ...d, options: COST_CENTERS }))} style={{ marginBottom: 16 }}>
            Load data
          </Button>
          <Field label="Cost centers">
            <MultiSelect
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
    await expect(chipLabels(canvasElement)).toEqual(['mkt', 'sal']);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Load data' }));
    await waitFor(() => expect(chipLabels(canvasElement)).toEqual(['Marketing', 'Sales']));
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/** In a native form: the values are posted as repeated `name` entries; Reset goes back to the default. */
export const NativeForm: Story = {
  parameters: { controls: { include: ['size'] } },
  render: ({ size, onValueChange }) => {
    function Host() {
      const [posted, setPosted] = useState('');
      return (
        <form
          style={fieldColumn}
          onSubmit={(event) => {
            event.preventDefault();
            setPosted(new FormData(event.currentTarget).getAll('centers').join(', '));
          }}
        >
          <Field label="Cost centers" name="centers">
            <MultiSelect options={COST_CENTERS} defaultValue={['fin']} size={size} onValueChange={onValueChange} />
          </Field>
          <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
            <Button type="submit" variant="primary">
              Submit
            </Button>
            <Button type="reset">Reset</Button>
          </div>
          <output data-testid="posted">{posted}</output>
        </form>
      );
    }
    return <Host />;
  },
};

/** The same field low in a tall page, for the virtual keyboard e2e (`visualViewport` simulated). */
export const KeyboardSafe: Story = {
  render: (args) => (
    <div>
      <div style={{ height: '40vh' }} />
      <div style={column}>
        <Field label="Cost centers">
          <Controlled {...args} options={MANY} />
        </Field>
      </div>
      <div style={{ height: '80vh' }} />
    </div>
  ),
};

/**
 * Keyboard focus, with chips on several rows: the box draws one 2px line on its border, around the chips and the text
 * input, in the focus colour or in the error colour when the field is `invalid` (its 1px red border thickens); the
 * text input inside draws none, and nothing moves. The play function tabs to the field, checks the line of the box,
 * then removes the last chip with Backspace: `onValueChange` reports it and the line stays.
 */
export const FocusState: StoryObj<FieldFocusArgs & { onValueChange: (values: string[]) => void }> = {
  tags: ['visual', 'visual-focus'],
  args: { ...FIELD_FOCUS_ARGS, label: 'Tags', onValueChange: fn() },
  parameters: { controls: { include: ['invalid', 'size', 'label', 'onValueChange'] } },
  argTypes: FIELD_FOCUS_ARG_TYPES,
  render: ({ invalid, size, label, onValueChange }) => (
    <div style={fieldColumn}>
      <Field label={label} help="Shown in the list." error={invalid ? 'Remove a tag.' : undefined}>
        <MultiSelect size={size} options={TAGS} defaultValue={FOCUS_TAGS} data-visual-focus="" onValueChange={onValueChange} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const control = within(canvasElement).getByRole('combobox');
    const box = canvasElement.querySelector<HTMLElement>('[data-rop-multi-select]')!;
    await tabToFocusLine(control, args.invalid, box);
    await userEvent.keyboard('{Backspace}');
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await expect(args.onValueChange).toHaveBeenLastCalledWith(FOCUS_TAGS.slice(0, -1));
    await expect(control).toHaveFocus();
    await expectFocusLine(control, args.invalid, box);
  },
};

/** The list is above the dialog and takes the clicks; the first Escape closes only the list. */
export const InsideDialog: Story = {
  tags: ['visual'],
  render: (args) => (
    <Dialog defaultOpen>
      <DialogTrigger asChild>
        <Button variant="primary">Open</Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Split invoice</DialogTitle>
          <DialogClose />
        </DialogHeader>
        <DialogBody>
          <Field label="Cost centers">
            <Controlled {...args} initial={['fin']} />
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
    const dialog = await within(document.body).findByRole('dialog', { name: 'Split invoice' });
    const control = within(dialog).getByRole('combobox', { name: 'Cost centers' });
    await userEvent.click(control);
    const list = await listbox();
    for (const option of within(list).getAllByRole('option')) {
      const box = option.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      await expect(option.contains(hit)).toBe(true);
    }
    await userEvent.click(within(list).getByRole('option', { name: 'Sales' }));
    await expect(args.onValueChange).toHaveBeenLastCalledWith(['fin', 'sal']);
    await expect(within(document.body).getByRole('dialog', { name: 'Split invoice' })).toBeInTheDocument();
    await repositionAfterMotion();
  },
};

/**
 * Same stacking in a Sheet. The play function closes the sheet with its close button (the focus goes back to the
 * trigger), opens it again and checks that the field is there, with no list open and nothing reported.
 */
export const InsideSheet: Story = {
  render: (args) => (
    <Sheet defaultOpen>
      <main style={{ padding: 24, fontFamily: 'var(--font-rop-sans)' }}>
        <h1 style={{ margin: '0 0 12px', fontSize: 20 }}>Invoices</h1>
        <SheetTrigger asChild>
          <Button>Split invoice</Button>
        </SheetTrigger>
      </main>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Split invoice</SheetTitle>
          <SheetClose />
        </SheetHeader>
        <SheetBody>
          <Field label="Cost centers">
            <Controlled {...args} />
          </Field>
        </SheetBody>
      </SheetContent>
    </Sheet>
  ),
  play: async ({ args, canvasElement }) => {
    const body = within(document.body);
    // #721: the close button of the header closes the sheet (by touch it is the only way out: 44 x 44 px there) and
    // the focus goes back to the trigger; the sheet is opened again for the rest.
    await userEvent.click(await body.findByRole('button', { name: 'Close: Split invoice' }));
    await waitFor(() => expect(body.queryByRole('dialog')).toBeNull());
    const opener = within(canvasElement).getByRole('button', { name: 'Split invoice' });
    await waitFor(() => expect(opener).toHaveFocus());
    await userEvent.click(opener);
    const sheet = await body.findByRole('dialog', { name: 'Split invoice' });
    await expect(within(sheet).getByRole('combobox', { name: 'Cost centers' })).toHaveAttribute('aria-expanded', 'false');
    await expect(body.queryByRole('listbox')).toBeNull();
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};
