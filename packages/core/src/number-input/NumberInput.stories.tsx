import { useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '../button/Button';
import { Field, type FieldStateProps } from '../field/Field';
import type { FieldState } from '../field/FieldContext';
import { FIELD_FOCUS_ARG_TYPES, FIELD_FOCUS_ARGS, tabToFocusLine, type FieldFocusArgs } from '../internal/field-focus-story';
import { storyControl, withoutControls } from '../internal/story-docs';
import { NumberInput, type NumberInputInvalidReason, type NumberInputProps, type NumberInputSize } from './NumberInput';
import { stepFrom } from './number-parse';

const STATES: FieldState[] = ['default', 'disabled', 'forced', 'locked'];
const SIZES: NumberInputSize[] = ['sm', 'md'];
const LOCALES = ['en-US', 'it-IT', 'de-DE'];

interface DemoArgs {
  fieldState: FieldState;
  min: number;
  max: number;
  step: number;
  locale: string;
  size: NumberInputSize;
  invalid: boolean;
  required: boolean;
  onValueChange: (value: number | undefined) => void;
  onInvalidInput: (text: string, reason: NumberInputInvalidReason) => void;
}

const meta: Meta<DemoArgs> = {
  title: 'Forms/NumberInput',
  // The stories drive the component through a demo wrapper (`Meta<DemoArgs>`): `never` keeps the docs
  // props table of the real component.
  component: NumberInput as never,
  parameters: { layout: 'padded' },
  argTypes: {
    min: { control: 'number' },
    max: { control: 'number' },
    step: { control: 'number' },
    locale: { control: 'select', options: LOCALES },
    size: { control: 'radio', options: SIZES },
    onValueChange: { control: false },
    onInvalidInput: { control: false },
    // Set by the demo (a local controlled value, the default texts).
    ...withoutControls('value', 'defaultValue', 'labels'),
    // forced = value decided by a business rule; locked = not editable. No channel changes the value.
    fieldState: storyControl({ control: 'radio', options: STATES, description: '`state` of the surrounding `Field` (`forced` / `locked`: no channel changes the value).' }),
    invalid: storyControl({ control: 'boolean', description: 'Gives the surrounding `Field` an `error`.' }),
    required: storyControl({ control: 'boolean', description: '`required` of the surrounding `Field`.' }),
  },
  args: {
    fieldState: 'default',
    min: 0,
    max: 100,
    step: 1,
    locale: 'en-US',
    size: 'md',
    invalid: false,
    required: false,
    onValueChange: fn(),
    onInvalidInput: fn(),
  },
};

export default meta;
type Story = StoryObj<DemoArgs>;

const column: CSSProperties = { display: 'grid', gap: 16, maxWidth: 320 };
// No row gap: every Field carries the distance to what follows it (`--space-rop-field-gap`).
const fieldColumn: CSSProperties = { display: 'grid', maxWidth: 320 };
const stateProps = (state: FieldState) =>
  ({ state, stateReason: state === 'default' ? undefined : 'Set by the framework agreement.' }) as FieldStateProps;

function Controlled({
  initial,
  onValueChange,
  ...rest
}: { initial?: number } & Pick<NumberInputProps, 'onBlur' | 'onKeyDown' | 'style'> & Omit<DemoArgs, 'fieldState' | 'invalid' | 'required'>) {
  const [value, setValue] = useState<number | undefined>(initial);
  return (
    <NumberInput
      {...rest}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange(next);
      }}
    />
  );
}

/** Copy-paste example: a quantity NumberInput with min, max and step. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('NumberInput.example.tsx'),
};

/** The demo's reading of a text `onInvalidInput` reported out of range: above `max` or below `min`. */
const isAboveMax = (text: string, max: number) => Number(text.trim().replace(',', '.').replace('\u2212', '-')) > max;

/** "Quantity" in a Field whose error comes from `onInvalidInput`, cleared by the next value or by emptying the text. */
function QuantityDemo({ fieldState, invalid, required, onInvalidInput, onValueChange, ...args }: DemoArgs) {
  const [invalidMessage, setInvalidMessage] = useState<string | null>(null);
  // Emptying a text that was not accepted calls nothing: the value already is `undefined`. Only when the
  // text is blank: leaving a text as it was does not report it again, and its message must stay.
  const clearIfBlank = (event: FocusEvent<HTMLInputElement> | KeyboardEvent<HTMLInputElement>) => {
    if (event.currentTarget.value.trim() === '') setInvalidMessage(null);
  };
  return (
    <div style={column}>
      <Field
        label="Quantity"
        help="Units on the invoice line."
        required={required}
        error={invalidMessage ?? (invalid ? 'Exceeds the ordered quantity.' : undefined)}
        {...stateProps(fieldState)}
      >
        <Controlled
          {...args}
          initial={1}
          onValueChange={(next) => {
            setInvalidMessage(null);
            onValueChange(next);
          }}
          onBlur={clearIfBlank}
          onKeyDown={(event) => {
            if (event.key === 'Enter') clearIfBlank(event);
          }}
          onInvalidInput={(text, reason) => {
            if (reason === 'unparsable') setInvalidMessage('Enter a number');
            else setInvalidMessage(isAboveMax(text, args.max) ? `Maximum ${args.max}` : `Minimum ${args.min}`);
            onInvalidInput(text, reason);
          }}
        />
      </Field>
    </div>
  );
}

/**
 * "Quantity". Controls: the Field `fieldState`, `invalid` and `required`, `min`/`max`/`step`,
 * `locale` and `size`; `onValueChange` and `onInvalidInput` are in Actions. A committed text
 * outside the limits or not a number stays as typed and the Field shows "Maximum 100", "Minimum 0"
 * or "Enter a number" from `onInvalidInput`. The play function presses ArrowUp three times, clicks
 * Increase (one call each, focus kept on the input), then types `150` and leaves the field: the text
 * stays, the value is `undefined` and the error is shown, also after focusing and leaving it again.
 * Emptying the field clears the error; with `150` typed again, so does a click on Decrease, which
 * gives `max`.
 */
export const Quantity: Story = {
  tags: ['playground'],
  render: (args) => <QuantityDemo {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('spinbutton', { name: /Quantity/ });
    const { min, max, step } = args;
    // The script needs four steps of room above 1 and 150 above `max` (the defaults have both); other
    // Controls values are left to manual play.
    if (args.fieldState !== 'default' || min > 1 || stepFrom(1, step, 1, 4, undefined, undefined) > max || max >= 150) return;
    await userEvent.click(input);
    let expected = 1;
    for (let i = 0; i < 3; i++) {
      await userEvent.keyboard('{ArrowUp}');
      expected = stepFrom(expected, step, 1, 1, min, max);
      await expect(args.onValueChange).toHaveBeenLastCalledWith(expected);
    }
    await userEvent.click(canvas.getByRole('button', { name: 'Increase' }));
    expected = stepFrom(expected, step, 1, 1, min, max);
    await expect(args.onValueChange).toHaveBeenLastCalledWith(expected);
    await expect(input).toHaveFocus();
    await expect(args.onValueChange).toHaveBeenCalledTimes(4);
    await userEvent.clear(input);
    await userEvent.type(input, '150');
    // Typing is a draft: nothing is reported per keystroke.
    await expect(args.onValueChange).toHaveBeenCalledTimes(4);
    await userEvent.tab();
    // Not corrected: the text stays, the value is empty, the reason is reported once.
    await expect(input).toHaveValue('150');
    await expect(input).not.toHaveAttribute('aria-valuenow');
    await expect(args.onValueChange).toHaveBeenLastCalledWith(undefined);
    await expect(args.onInvalidInput).toHaveBeenCalledTimes(1);
    await expect(args.onInvalidInput).toHaveBeenCalledWith('150', 'out-of-range');
    await expect(input).toHaveAccessibleDescription(new RegExp(`Maximum ${max}$`));
    await expect(canvas.getByRole('button', { name: 'Increase' })).toBeDisabled();
    // Focused and left as it was: nothing is reported again, the text and its error stay.
    await userEvent.click(input);
    await userEvent.tab();
    await expect(input).toHaveValue('150');
    await expect(input).toHaveAccessibleDescription(new RegExp(`Maximum ${max}$`));
    // Emptied: no callback (the value already is `undefined`), the demo clears the error itself.
    await userEvent.clear(input);
    await userEvent.tab();
    await expect(input).toHaveValue('');
    await expect(input).not.toHaveAccessibleDescription(/Maximum/);
    await expect(args.onValueChange).toHaveBeenCalledTimes(5);
    await expect(args.onInvalidInput).toHaveBeenCalledTimes(1);
    await userEvent.type(input, '150');
    await userEvent.tab();
    await expect(input).toHaveAccessibleDescription(new RegExp(`Maximum ${max}$`));
    await expect(args.onInvalidInput).toHaveBeenCalledTimes(2);
    // Decrease starts from the 150 the user sees, and steps stay within the limits.
    await userEvent.click(canvas.getByRole('button', { name: 'Decrease' }));
    await expect(args.onValueChange).toHaveBeenLastCalledWith(max);
    await expect(args.onValueChange).toHaveBeenCalledTimes(6);
    await expect(input).toHaveAttribute('aria-valuenow', String(max));
    await expect(input).not.toHaveAccessibleDescription(/Maximum/);
    await expect(args.onInvalidInput).toHaveBeenCalledTimes(2);
  },
};

/**
 * "Unit price" in `it-IT` with `step={0.01}`: the text uses the comma, the value is a number. The
 * play function types `12,37` and leaves the field: `onValueChange(12.37)`, not rounded to the step.
 */
export const UnitPrice: Story = {
  args: { locale: 'it-IT', step: 0.01, min: 0, max: 100000 },
  render: ({ fieldState, invalid, required, ...args }) => (
    <div style={column}>
      <Field
        label="Unit price"
        help="EUR, without VAT."
        name="unitPrice"
        required={required}
        error={invalid ? 'Price differs from the order.' : undefined}
        {...stateProps(fieldState)}
      >
        <Controlled {...args} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole('spinbutton', { name: /Unit price/ });
    if (args.fieldState !== 'default' || args.locale !== 'it-IT') return;
    await userEvent.click(input);
    await userEvent.type(input, '12,37');
    await expect(args.onValueChange).not.toHaveBeenCalled();
    await userEvent.tab();
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await expect(args.onValueChange).toHaveBeenCalledWith(12.37);
    await expect(input).toHaveValue('12,37');
    await expect(input).toHaveAttribute('aria-valuenow', '12.37');
  },
};

/**
 * Inside a native `<form>`: the Field's `name` goes to a hidden input holding the canonical value
 * (`12.5`, whatever the locale), so `FormData` never receives `12,5`. Reset restores the
 * `defaultValue` without calling `onValueChange`. The play function types `12,5`, submits, checks
 * the submitted value, then resets.
 */
export const NativeForm: Story = {
  args: { locale: 'it-IT', step: 0.5 },
  parameters: { controls: { include: ['locale', 'step', 'onValueChange'] } },
  render: function Render({ locale, step, onValueChange }) {
    const [submitted, setSubmitted] = useState<string | null>(null);
    return (
      <form
        style={fieldColumn}
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(String(new FormData(event.currentTarget).get('quantity')));
        }}
      >
        <Field label="Quantity" name="quantity">
          <NumberInput defaultValue={2} min={0} step={step} locale={locale} onValueChange={onValueChange} />
        </Field>
        <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
          <Button type="submit" variant="primary">
            Submit
          </Button>
          <Button type="reset">Reset</Button>
        </div>
        <output aria-label="Submitted value">{submitted ?? 'Nothing submitted'}</output>
      </form>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole('spinbutton', { name: 'Quantity' });
    if (args.locale !== 'it-IT') return;
    await userEvent.clear(input);
    await userEvent.type(input, '12,5');
    await userEvent.click(canvas.getByRole('button', { name: 'Submit' }));
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
    await expect(args.onValueChange).toHaveBeenCalledWith(12.5);
    await expect(canvas.getByRole('status', { name: 'Submitted value' })).toHaveTextContent('12.5');
    await userEvent.click(canvas.getByRole('button', { name: 'Reset' }));
    // The browser resets the controls after the `reset` event: the field follows on the next task.
    await waitFor(() => expect(input).toHaveValue('2'));
    await expect(args.onValueChange).toHaveBeenCalledTimes(1);
  },
};

const GRID: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  // Every Field sits alone in its cell, so it is the cell's last child and takes no field gap (#729): the grid
  // gives the distance to the row below with the same token.
  columnGap: 16,
  rowGap: 'var(--space-rop-field-gap)',
  boxSizing: 'border-box',
};
const CELL: CSSProperties = { minWidth: 0 };

const LOOKS = [
  { id: 'empty', label: 'Empty', props: {} },
  { id: 'value', label: 'With value', props: { defaultValue: 42 } },
  { id: 'at-max', label: 'At max', props: { defaultValue: 100 } },
  { id: 'at-min', label: 'At min', props: { defaultValue: 0 } },
] as const;

const LINES = [
  { item: 'Hex bolt M8', width: 96, quantity: 12 },
  { item: 'Steel plate', width: 120, quantity: 1250 },
  { item: 'Copper wire', width: 160, quantity: 300 },
];

/**
 * Three widths of the same column of an order. With a mouse the steppers are 24px wide in each. Under a finger (a phone, or
 * the device toolbar of the browser) they are 44px tall, and as wide as the field allows with room for five digits: 44px at
 * 160px, 24px at 96px. The rows keep their height, and a tap on the digits always puts the caret in the field.
 */
export const NarrowColumn: Story = {
  name: 'In a narrow column',
  tags: ['!visual'],
  args: { min: 0, max: 9999 },
  argTypes: { fieldState: { control: false }, invalid: { control: false }, required: { control: false } },
  render: ({ fieldState: _state, invalid: _invalid, required: _required, ...args }) => (
    <table className="font-rop-sans text-rop-body text-rop-text">
      <thead>
        <tr>
          <th scope="col" className="p-1 text-start">
            Item
          </th>
          <th scope="col" className="p-1 text-start">
            Quantity
          </th>
        </tr>
      </thead>
      <tbody>
        {LINES.map(({ item, width, quantity }) => (
          <tr key={item}>
            <td className="p-1">{item}</td>
            <td className="p-1">
              <Controlled {...args} initial={quantity} aria-label={`Quantity of ${item}`} style={{ width }} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const field = canvas.getByRole('spinbutton', { name: 'Quantity of Steel plate' });
    const row = within(field.closest('tr')!);
    if (args.step !== 1 || args.max < 1251 || args.min > 1250) return;
    await userEvent.click(row.getByRole('button', { name: 'Increase' }));
    await expect(field).toHaveAttribute('aria-valuenow', '1251');
    await userEvent.click(row.getByRole('button', { name: 'Decrease' }));
    await expect(field).toHaveAttribute('aria-valuenow', '1250');
    await expect(args.onValueChange).toHaveBeenCalledTimes(2);
  },
};

/**
 * The visual matrix: empty, with a value, at max / at min (one stepper disabled), every Field state
 * with and without an error, in `sm` and `md`. Photographed on mobile, tablet and desktop. The play
 * function only checks the stepper states; it changes nothing.
 */
export const States: Story = {
  tags: ['visual'],
  parameters: { controls: { include: ['locale'] } },
  render: ({ locale, onValueChange }) => (
    <div style={{ display: 'grid', rowGap: 'var(--space-rop-field-gap)' }}>
      {SIZES.map((size) => (
        <div key={size} style={GRID}>
          {LOOKS.map((look) => (
            <div key={look.id} style={CELL} data-testid={`look-${size}-${look.id}`}>
              <Field label={`${look.label} (${size})`}>
                <NumberInput {...look.props} size={size} min={0} max={100} locale={locale} onValueChange={onValueChange} />
              </Field>
            </div>
          ))}
          {STATES.flatMap((state) =>
            [false, true].map((invalid) => (
              <div key={`${state}-${invalid}`} style={CELL} data-testid={`state-${size}-${state}${invalid ? '-invalid' : ''}`}>
                <Field
                  label={`${state}${invalid ? ' + invalid' : ''} (${size})`}
                  error={invalid ? 'Out of range.' : undefined}
                  {...stateProps(state)}
                >
                  <NumberInput defaultValue={12.5} size={size} min={0} max={100} step={0.5} locale={locale} onValueChange={onValueChange} />
                </Field>
              </div>
            )),
          )}
        </div>
      ))}
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    for (const size of SIZES) {
      const atMax = within(canvas.getByTestId(`look-${size}-at-max`));
      await expect(atMax.getByRole('button', { name: 'Increase' })).toBeDisabled();
      await expect(atMax.getByRole('button', { name: 'Decrease' })).toBeEnabled();
      const atMin = within(canvas.getByTestId(`look-${size}-at-min`));
      await expect(atMin.getByRole('button', { name: 'Decrease' })).toBeDisabled();
      for (const state of ['forced', 'locked', 'disabled'] as const) {
        const cell = within(canvas.getByTestId(`state-${size}-${state}`));
        await expect(cell.getByRole('button', { name: 'Increase' })).toBeDisabled();
      }
    }
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/**
 * Keyboard focus: the border becomes a 2px line in the focus colour, inside the box, and in the error colour when the
 * field is `invalid` (its 1px red border thickens). The steppers sit 3px in from the border, clear of the line; the
 * label, the help, the error and the steppers do not move. The play function tabs to the field, checks the line, then
 * presses ArrowUp and ArrowDown: `onValueChange` reports both steps, the focus and the line stay.
 */
export const FocusState: StoryObj<FieldFocusArgs & { onValueChange: (value: number | undefined) => void }> = {
  tags: ['visual', 'visual-focus'],
  args: { ...FIELD_FOCUS_ARGS, label: 'Quantity', onValueChange: fn() },
  parameters: { controls: { include: ['invalid', 'size', 'label', 'onValueChange'] } },
  argTypes: FIELD_FOCUS_ARG_TYPES,
  render: ({ invalid, size, label, onValueChange }) => (
    <div style={fieldColumn}>
      <Field label={label} help="Units in the record." error={invalid ? 'Enter a quantity up to 100.' : undefined}>
        <NumberInput size={size} defaultValue={12} min={0} max={100} locale="en-US" data-visual-focus="" onValueChange={onValueChange} />
      </Field>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const input = within(canvasElement).getByRole('spinbutton');
    await tabToFocusLine(input, args.invalid);
    await userEvent.keyboard('{ArrowUp}');
    await expect(args.onValueChange).toHaveBeenLastCalledWith(13);
    await userEvent.keyboard('{ArrowDown}');
    await expect(args.onValueChange).toHaveBeenLastCalledWith(12);
    await expect(args.onValueChange).toHaveBeenCalledTimes(2);
    await expect(input).toHaveFocus();
    await expect(input.matches(':focus-visible')).toBe(true);
  },
};
