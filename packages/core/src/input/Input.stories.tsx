import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Button } from '../button/Button';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Field, type FieldStateProps } from '../field/Field';
import { MultiSelect } from '../multi-select/MultiSelect';
import { NumberInput } from '../number-input/NumberInput';
import { Select } from '../select/Select';
import { Textarea } from '../textarea/Textarea';
import type { FieldState } from '../field/FieldContext';
import { FIELD_FOCUS_ARG_TYPES, FIELD_FOCUS_ARGS, tabToFocusLine, type FieldFocusArgs } from '../internal/field-focus-story';
import { Input, type InputSize } from './Input';

const SIZES: InputSize[] = ['sm', 'md'];
const TYPES = ['text', 'email', 'password', 'tel', 'url'] as const;

interface DemoArgs {
  size: InputSize;
  type: (typeof TYPES)[number];
  placeholder: string;
  disabled: boolean;
  readOnly: boolean;
  onChange: (value: string) => void;
}

const meta: Meta<DemoArgs> = {
  title: 'Forms/Input',
  // The demo's `onChange` receives the value (it feeds Actions); the component's receives the event.
  component: Input as never,
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: [
          'A styled native `<input>`. Outside a `Field` it behaves as the element it renders; inside one it takes `id`, `aria-describedby`, `aria-invalid`, `aria-required`, `disabled` and `readOnly` from the `Field`. `forced` and `locked` fields set native `readOnly`, so typing, paste, Backspace and the arrow keys change nothing.',
          '',
          'Copy-paste example:',
          '',
          '```tsx',
          "import '@formrail/core/styles.css';",
          "import { Field, Input } from '@formrail/core';",
          '',
          'export function SupplierName() {',
          '  return (',
          '    <Field label="Company name" help="As it appears on the invoice.">',
          '      <Input defaultValue="Acme Ltd" onChange={(event) => console.log(event.currentTarget.value)} />',
          '    </Field>',
          '  );',
          '}',
          '```',
          '',
          '### Mobile keyboard',
          '',
          'On a phone or a tablet the control text is 16 px (token `--text-rop-control`, below 768 px and on a coarse pointer at any width), so Safari on iOS does not zoom the page when a field gets focus. Never disable zoom in the viewport meta (`maximum-scale=1`, `user-scalable=no`): it breaks WCAG 1.4.4. Pick the on-screen keyboard with the native `inputMode` and `enterKeyHint` attributes, which every text control accepts:',
          '',
          '| Data | Control | `inputMode` |',
          '| --- | --- | --- |',
          '| Amounts and quantities | `NumberInput` | `decimal` (`numeric` for an integer step, set by the component) |',
          '| Codes and counts with leading zeros | `Input` (not `NumberInput`, which drops the zeros) | `numeric` |',
          '| Phone | `Input type="tel"` | `tel` |',
          '| Email | `Input type="email"` | `email` |',
          '| Filters and searches | `Input type="search"` | `search` |',
          '',
          '`enterKeyHint` labels the action key: `next` inside a form, `done` on the last field, `search` for filters (the List Report search already sets it). `DatePicker` sets no `inputMode`: the locale format has separators that the numeric keypad of iOS lacks.',
          '',
          'The 16 px size follows the primary pointer: a hybrid laptop (`pointer: fine` with `any-pointer: coarse`) stays at 14 px, by decision, like the hover rules (`rop-hover`). Both sizes are tokens (`--text-rop-control`, `--text-rop-control-touch`, see Theming).',
        ].join('\n'),
      },
    },
  },
  argTypes: {
    size: { control: 'radio', options: SIZES },
    type: { control: 'select', options: TYPES, description: 'Native input type.' },
    placeholder: { control: 'text', description: 'Native `placeholder`.' },
    disabled: { control: 'boolean', description: 'Native `disabled`. Inside a `Field`, prefer the `Field` `state`.' },
    readOnly: { control: 'boolean', description: 'Native `readOnly`: focusable, not editable.' },
    onChange: { control: false, description: 'Native `onChange`.' },
  },
  args: {
    size: 'md',
    type: 'text',
    placeholder: 'Acme Ltd',
    disabled: false,
    readOnly: false,
    onChange: fn(),
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

const column = { display: 'grid', gap: 16, maxWidth: 360 } as const;
// No row gap: every Field carries the distance to what follows it (`--space-rop-field-gap`).
const fieldColumn = { display: 'grid', maxWidth: 360 } as const;
const stateProps = (state: FieldState) =>
  ({ state, stateReason: state === 'default' ? undefined : 'Decided by the framework agreement.' }) as FieldStateProps;

/** Copy-paste example: a controlled text Input in a Field. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('Input.example.tsx'),
};

/**
 * Controls: `size`, `type`, `placeholder`, `disabled`, `readOnly`; `onChange` is in Actions. The play
 * function types a name, then empties the input and checks that the last value reported is `''`.
 */
export const Playground: Story = {
  tags: ['playground'],
  render: ({ onChange, ...props }) => (
    <div style={column}>
      <Field label="Company name">
        <Input {...props} onChange={(event) => onChange(event.currentTarget.value)} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    if (args.disabled || args.readOnly || args.type !== 'text') return;
    const input = within(canvasElement).getByRole('textbox', { name: 'Company name' });
    await userEvent.type(input, 'Acme');
    await expect(input).toHaveValue('Acme');
    await expect(args.onChange).toHaveBeenLastCalledWith('Acme');
    await userEvent.clear(input);
    await expect(input).toHaveValue('');
    await expect(args.onChange).toHaveBeenLastCalledWith('');
  },
};

/** The Playground without a play function: for manual testing and for the e2e that drive the real keyboard and mouse. */
export const Manual: Story = {
  render: Playground.render,
};

/**
 * Inside a `Field`: the label names the input, the help and the error are part of its accessible
 * description, and `required` marks it. The play function checks the name and the description.
 */
export const InsideField: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={fieldColumn}>
      <Field label="Company name" help="As it appears on the invoice." required>
        <Input defaultValue="Acme Ltd" />
      </Field>
      <Field label="VAT number" error="The VAT number must have 11 digits.">
        <Input defaultValue="123" />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const name = canvas.getByRole('textbox', { name: /Company name/ });
    await expect(name).toHaveAccessibleDescription('As it appears on the invoice.');
    await expect(name).toBeRequired();
    const vat = canvas.getByRole('textbox', { name: 'VAT number' });
    await expect(vat).toBeInvalid();
    await expect(vat).toHaveAccessibleDescription('The VAT number must have 11 digits.');
  },
};

/**
 * `forced` (the value is decided by a business rule) and `locked` (not editable): both stay
 * focusable and read-only, and the reason is read by assistive technology. The play function tries
 * to type into both and checks that the values do not change and `onChange` never runs.
 */
export const ForcedAndLocked: Story = {
  args: { onChange: fn() },
  parameters: { controls: { include: ['onChange'] } },
  render: ({ onChange }) => (
    <div style={fieldColumn}>
      <Field label="Discount" {...stateProps('forced')}>
        <Input defaultValue="10%" onChange={(event) => onChange(event.currentTarget.value)} />
      </Field>
      <Field label="Customer code" {...stateProps('locked')}>
        <Input defaultValue="C-0042" onChange={(event) => onChange(event.currentTarget.value)} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    for (const [label, value] of [
      ['Discount', '10%'],
      ['Customer code', 'C-0042'],
    ] as const) {
      const input = canvas.getByRole('textbox', { name: label });
      await userEvent.click(input);
      await expect(input).toHaveFocus();
      await userEvent.keyboard('typed{Backspace}{Backspace}');
      await userEvent.paste('pasted');
      await expect(input).toHaveValue(value);
      await expect(input).toHaveAccessibleDescription('Decided by the framework agreement.');
    }
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

function ControlledDemo({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState('Acme Ltd');
  return (
    <div style={fieldColumn}>
      <Field label="Controlled">
        <Input
          value={value}
          onChange={(event) => {
            setValue(event.currentTarget.value);
            onChange(event.currentTarget.value);
          }}
        />
      </Field>
      <button type="button" onClick={() => setValue('Loaded from outside')} style={{ marginBottom: 16 }}>
        Set from outside
      </button>
      <Field label="Uncontrolled">
        <Input defaultValue="Acme Ltd" onChange={(event) => onChange(event.currentTarget.value)} />
      </Field>
      <output data-testid="mirror">{value}</output>
    </div>
  );
}

/**
 * Controlled (`value` + `onChange`) and uncontrolled (`defaultValue`). Changing `value` from outside
 * never calls `onChange`: only the user does. The play function sets the value from outside, checks
 * that nothing was reported, then types and checks that the report arrives.
 */
export const ControlledVsUncontrolled: Story = {
  parameters: { controls: { include: ['onChange'] } },
  render: ({ onChange }) => <ControlledDemo onChange={onChange} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const controlled = canvas.getByRole('textbox', { name: 'Controlled' });
    await userEvent.click(canvas.getByRole('button', { name: 'Set from outside' }));
    await expect(controlled).toHaveValue('Loaded from outside');
    await expect(args.onChange).not.toHaveBeenCalled();
    await userEvent.type(controlled, '!');
    await expect(args.onChange).toHaveBeenLastCalledWith('Loaded from outside!');
    await expect(canvas.getByTestId('mirror')).toHaveTextContent('Loaded from outside!');
  },
};

/** Both sizes, empty with a placeholder, filled, invalid, disabled, forced and locked: the pictures of the visual regression. */
export const Looks: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={fieldColumn}>
      <Field label="Size md (default)">
        <Input placeholder="Acme Ltd" />
      </Field>
      <Field label="Size sm">
        <Input size="sm" placeholder="Acme Ltd" />
      </Field>
      <Field label="Filled" help="Help text.">
        <Input defaultValue="Acme Ltd" />
      </Field>
      <Field label="Invalid" error="This field is required.">
        <Input defaultValue="" />
      </Field>
      <Field label="Disabled" state="disabled">
        <Input defaultValue="Acme Ltd" />
      </Field>
      <Field label="Forced" {...stateProps('forced')}>
        <Input defaultValue="10%" />
      </Field>
      <Field label="Locked" {...stateProps('locked')}>
        <Input defaultValue="C-0042" />
      </Field>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('textbox', { name: 'Invalid' })).toBeInvalid();
    await expect(canvas.getByRole('textbox', { name: 'Disabled' })).toBeDisabled();
    await expect(canvas.getByRole('textbox', { name: 'Locked' })).toHaveAttribute('readonly');
  },
};

/**
 * Keyboard focus: the border becomes a 2px line in the focus colour, inside the box, and in the error colour when the
 * field is `invalid` (its 1px red border thickens); the label, the help and the error do not move. The play function
 * tabs to the input, checks the line, then types a letter at the end and deletes it: `onChange` reports both, the line stays.
 */
export const FocusState: StoryObj<FieldFocusArgs & { onChange: (value: string) => void }> = {
  tags: ['visual', 'visual-focus', 'visual-forced-colors'],
  args: { ...FIELD_FOCUS_ARGS, onChange: fn() },
  parameters: { controls: { include: ['invalid', 'size', 'label', 'onChange'] } },
  argTypes: { ...FIELD_FOCUS_ARG_TYPES, onChange: { description: 'Native `onChange` (the demo reports the value).' } },
  render: ({ invalid, size, label, onChange }) => (
    <div style={fieldColumn}>
      <Field label={label} help="As it appears on the invoice." error={invalid ? 'Enter the name of a company.' : undefined}>
        <Input size={size} defaultValue="Acme Ltd" data-visual-focus="" onChange={(event) => onChange(event.currentTarget.value)} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole('textbox');
    await tabToFocusLine(input, args.invalid);
    await userEvent.keyboard('{End}s{Backspace}');
    await expect(args.onChange).toHaveBeenCalledTimes(2);
    await expect(args.onChange).toHaveBeenLastCalledWith('Acme Ltd');
    await expect(input.matches(':focus-visible')).toBe(true);
  },
};

const NARROW_WIDTHS = [120, 200, 320] as const;
const NARROW_OPTIONS = [
  { value: 'it', label: 'Italy' },
  { value: 'fr', label: 'France' },
];
/** The boxes whose border box must stay inside the column. */
const NARROW_BOXES = 'input, textarea, button, a, [role="combobox"], [data-rop-multi-select]';

/**
 * Every text-like control in columns narrower than its intrinsic width (120, 200 and 320 px), standalone
 * and inside a `Field`, in a column whose items are as wide as their content (`align-items: flex-start`), so
 * only the control's own `max-width` keeps it inside (a `Field` is given the column's width, as it has in a form). The border box of each one ends inside its column: the columns draw their edge
 * with an outline, so a control that crosses it is visible. Also a search input and a Button rendered as a link
 * (`asChild`), whose box-sizing differs from a text input's, and a link, a Combobox and a NumberInput with an explicit
 * width. The play function measures it, and that every control inside a `Field` is exactly as wide as the column.
 */
export const NarrowContainers: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24, padding: 8 }}>
      {NARROW_WIDTHS.map((width) => (
        <div
          key={width}
          data-testid={`column-${width}`}
          style={{ width, outline: '1px dashed var(--color-rop-border)', outlineOffset: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}
        >
          <Input aria-label="Input" defaultValue="A value longer than the column" />
          <Input aria-label="Input sm" size="sm" defaultValue="A value longer than the column" />
          <Textarea aria-label="Textarea" defaultValue="A value longer than the column" />
          <Combobox aria-label="Combobox" options={NARROW_OPTIONS} defaultValue="fr" />
          <MultiSelect aria-label="MultiSelect" options={NARROW_OPTIONS} defaultValue={['fr', 'it']} />
          <Select aria-label="Select" options={NARROW_OPTIONS} defaultValue="it" />
          <NumberInput aria-label="NumberInput" defaultValue={12} />
          <DatePicker aria-label="DatePicker" defaultValue="2026-03-10" />
          <Input aria-label="Search" type="search" defaultValue="A value longer than the column" />
          <Button>A button with a long label</Button>
          <Button asChild variant="secondary">
            <a href="#narrow-containers">A link with a long label</a>
          </Button>
          {/* Explicit widths (256px, as a consumer `style` or width class gives them): only the cap keeps these inside
              the column, as they are content-box (with `max-width: 100%` their padding and border passed it). The
              no-wrap case, a `size="inline"` link, is in its own story below. */}
          <Button asChild variant="secondary" style={{ width: 256 }}>
            <a href="#narrow-containers">A wide link</a>
          </Button>
          <Combobox aria-label="Combobox 256px" options={NARROW_OPTIONS} defaultValue="fr" style={{ width: 256 }} />
          <NumberInput aria-label="NumberInput 256px" defaultValue={12} style={{ width: 256 }} />
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field Input">
              <Input defaultValue="A value longer than the column" />
            </Field>
          </div>
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field Textarea">
              <Textarea defaultValue="A value longer than the column" />
            </Field>
          </div>
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field Search">
              <Input type="search" defaultValue="A value longer than the column" />
            </Field>
          </div>
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field Select">
              <Select options={NARROW_OPTIONS} defaultValue="it" />
            </Field>
          </div>
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field Combobox">
              <Combobox options={NARROW_OPTIONS} defaultValue="fr" />
            </Field>
          </div>
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field MultiSelect">
              <MultiSelect options={NARROW_OPTIONS} defaultValue={['fr', 'it']} />
            </Field>
          </div>
          <div data-narrow-field style={{ alignSelf: 'stretch' }}>
            <Field label="Field NumberInput">
              <NumberInput defaultValue={12} />
            </Field>
          </div>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const width of NARROW_WIDTHS) {
      const column = canvas.getByTestId(`column-${width}`);
      const edge = column.getBoundingClientRect();
      for (const box of column.querySelectorAll<HTMLElement>(NARROW_BOXES)) {
        const rect = box.getBoundingClientRect();
        const name = box.getAttribute('aria-label') ?? box.tagName;
        await expect(rect.right, `${name} in ${width}px: inline-end edge`).toBeLessThanOrEqual(edge.right + 0.5);
        await expect(rect.left, `${name} in ${width}px: inline-start edge`).toBeGreaterThanOrEqual(edge.left - 0.5);
      }
      for (const field of column.querySelectorAll<HTMLElement>('[data-narrow-field]')) {
        const control = field.querySelector<HTMLElement>(NARROW_BOXES)!;
        const label = field.querySelector('label')?.textContent ?? '';
        await expect(Math.abs(control.getBoundingClientRect().width - edge.width), `${label} in ${width}px: width`).toBeLessThanOrEqual(0.5);
      }
    }
  },
};

/**
 * A Button `asChild` link with `size="inline"` in the same 120, 200 and 320 px columns. Its label never wraps
 * (`whitespace-nowrap`), so only the width cap keeps the link's box inside the column: with `max-width: 100%` its
 * padding and border passed it, as a link is content-box. The box stays inside, while the label runs past it in the
 * narrow columns: the documented trade-off of `size="inline"` (see the Button docs). That is why this case is a
 * separate story and is not photographed (no `visual` tag): the containment it proves is the box's, measured by the
 * play function and by `e2e/text-control-containment.spec.ts`.
 */
export const NarrowContainersInlineLink: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24, padding: 8 }}>
      {NARROW_WIDTHS.map((width) => (
        <div
          key={width}
          data-testid={`column-${width}`}
          style={{ width, outline: '1px dashed var(--color-rop-border)', outlineOffset: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}
        >
          <Button asChild size="inline" variant="ghost">
            <a href="#narrow-containers-inline-link">An inline link that does not wrap</a>
          </Button>
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const width of NARROW_WIDTHS) {
      const edge = canvas.getByTestId(`column-${width}`).getBoundingClientRect();
      const rect = within(canvas.getByTestId(`column-${width}`)).getByRole('link').getBoundingClientRect();
      await expect(rect.right, `inline link in ${width}px: inline-end edge`).toBeLessThanOrEqual(edge.right + 0.5);
      await expect(rect.left, `inline link in ${width}px: inline-start edge`).toBeGreaterThanOrEqual(edge.left - 0.5);
    }
  },
};
