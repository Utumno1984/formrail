import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { Input } from '../input/Input';
import { storyControl, withoutControls } from '../internal/story-docs';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, type AccordionHeadingLevel } from './Accordion';

interface DemoArgs {
  type: 'single' | 'multiple';
  collapsible: boolean;
  disabled: boolean;
  headingLevel: AccordionHeadingLevel;
  /** Story-only: which item is disabled (`none` for no one). */
  disabledItem: 'none' | 'shipping' | 'billing';
  /** Story-only: the `disabledReason` of that item (blank: plainly `disabled`). */
  disabledReason: string;
  /** Story-only: items open at first. */
  open: string[];
  /** Story-only: replaces the first label with a very long one. */
  longLabel: boolean;
  onValueChange: (value: string | string[]) => void;
}

const ITEMS = [
  { value: 'details', label: 'Invoice details' },
  { value: 'shipping', label: 'Shipping' },
  { value: 'billing', label: 'Billing' },
];

const LONG_LABEL =
  'Invoice details with a very long label that has to wrap inside the trigger instead of pushing the chevron out of the page';

function Demo({ type, collapsible, disabled, headingLevel, disabledItem, disabledReason, open, longLabel, onValueChange }: DemoArgs) {
  const items = ITEMS.map((item, i) => ({ ...item, label: i === 0 && longLabel ? LONG_LABEL : item.label }));
  const body = items.map((item) => (
    <AccordionItem
      key={item.value}
      value={item.value}
      disabled={item.value === disabledItem}
      disabledReason={item.value === disabledItem ? disabledReason : undefined}
    >
      <AccordionTrigger>{item.label}</AccordionTrigger>
      <AccordionContent>
        <Input aria-label={`${ITEMS.find((i) => i.value === item.value)!.label} note`} placeholder="Note" />
      </AccordionContent>
    </AccordionItem>
  ));
  return (
    <div style={{ maxWidth: 520, color: 'var(--color-rop-text)' }}>
      {type === 'single' ? (
        <Accordion
          // Re-mount when the controls that decide the initial state change.
          key={`single-${open.join()}`}
          type="single"
          collapsible={collapsible}
          disabled={disabled}
          headingLevel={headingLevel}
          defaultValue={open[0] ?? ''}
          onValueChange={onValueChange}
        >
          {body}
        </Accordion>
      ) : (
        <Accordion
          key={`multiple-${open.join()}`}
          type="multiple"
          disabled={disabled}
          headingLevel={headingLevel}
          defaultValue={open}
          onValueChange={onValueChange}
        >
          {body}
        </Accordion>
      )}
    </div>
  );
}

const meta = {
  title: 'Navigation/Accordion',
  component: Accordion,
  subcomponents: { AccordionItem, AccordionTrigger, AccordionContent },
  parameters: { layout: 'padded' },
  argTypes: {
    type: { control: 'radio', options: ['single', 'multiple'] },
    collapsible: { control: 'boolean' },
    disabled: { control: 'boolean' },
    headingLevel: { control: 'select', options: [2, 3, 4, 5, 6] },
    onValueChange: { control: false },
    // Set by the demo (`defaultValue` from the `open` control) or not used by it.
    ...withoutControls('value', 'defaultValue', 'orientation', 'dir'),
    disabledItem: storyControl({
      control: 'select',
      options: ['none', 'shipping', 'billing'],
      description: 'Which item gets `disabled` on its `AccordionItem` (`none`: no one).',
    }),
    disabledReason: storyControl({
      control: 'text',
      description:
        'The `disabledReason` of that item: its trigger stays in the Tab order and is a stop of the arrow keys, is described by the reason, which a hint shows on hover, keyboard focus and tap. Blank: plainly `disabled` (skipped by the arrows).',
    }),
    open: storyControl({
      control: 'check',
      options: ['details', 'shipping', 'billing'],
      description: 'Items open at first, passed as `defaultValue` (the first one only with `type="single"`).',
    }),
    longLabel: storyControl({ control: 'boolean', description: 'Replaces the first label with a very long one (wrapping).' }),
  },
  args: {
    type: 'single',
    collapsible: true,
    disabled: false,
    headingLevel: 3,
    disabledItem: 'none',
    disabledReason: '',
    open: [],
    longLabel: false,
    onValueChange: fn(),
  },
  render: (args) => <Demo {...(args as unknown as DemoArgs)} />,
} satisfies Meta<DemoArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Example: Story = { tags: ['example', '!visual'], ...exampleStory('Accordion.example.tsx') };

/**
 * Controls: single / multiple, collapsible, disabled, heading level. The play function reaches the
 * first trigger with Tab, opens the second item with ArrowDown + Enter (the Actions panel logs
 * `onValueChange`), checks `aria-expanded` and that its field is visible, then opens the third and
 * checks that the second closed and that its field is no longer reachable with Tab.
 */
export const Playground: Story = {
  tags: ['playground'],
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Invoice details' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    const second = canvas.getByRole('button', { name: 'Shipping' });
    await expect(second).toHaveFocus();
    await expect(second).toHaveAttribute('aria-expanded', 'true');
    await expect(await canvas.findByRole('textbox', { name: 'Shipping note' })).toBeVisible();
    await expect(args.onValueChange).toHaveBeenLastCalledWith('shipping');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(canvas.getByRole('button', { name: 'Billing' })).toHaveAttribute('aria-expanded', 'true');
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => expect(canvas.queryByRole('textbox', { name: 'Shipping note' })).toBeNull());
    // Tab from the second trigger goes to the third trigger, not into the closed panel.
    second.focus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Billing' })).toHaveFocus();
  },
};

/** Visual: everything closed. */
export const Closed: Story = { tags: ['visual'] };

/** Visual: one item open. */
export const OneOpen: Story = { tags: ['visual'], args: { open: ['shipping'] } };

/** Visual: `multiple` with two items open. */
export const MultipleOpen: Story = { tags: ['visual'], args: { type: 'multiple', open: ['details', 'billing'] } };

/** Visual: a disabled item (skipped by the arrow keys). Plain `disabled`: the keyboard e2e tests use it as such. */
export const DisabledItem: Story = {
  tags: ['visual'],
  args: { open: ['details'], disabledItem: 'shipping' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('button', { name: 'Billing' })).toHaveFocus();
  },
};

/**
 * A disabled item that says why (`disabledReason`): the trigger of "Shipping" stays in the Tab order and is a stop of
 * the arrow keys, is described by its reason and shows it in a hint on hover, keyboard focus and tap. The play
 * function moves from the first trigger to "Shipping" with ArrowDown, checks its name, description and hint, then
 * presses Enter and Space: nothing opens, no `onValueChange`. It ends with the hint open (visual baseline).
 */
export const DisabledItemWithReason: Story = {
  tags: ['visual'],
  args: { open: ['details'], disabledItem: 'shipping', disabledReason: 'Available once a delivery address is set' },
  play: async ({ args, canvasElement }) => {
    if (args.disabledItem !== 'shipping' || !args.disabledReason.trim() || args.disabled) return;
    const canvas = within(canvasElement);
    const shipping = canvas.getByRole('button', { name: 'Shipping' });
    await expect(shipping).toHaveAttribute('aria-disabled', 'true');
    await expect(shipping).toHaveAccessibleName('Shipping');
    await expect(shipping).toHaveAccessibleDescription(args.disabledReason);
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Invoice details' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(shipping).toHaveFocus();
    await expect(await within(canvasElement.ownerDocument.body).findByRole('tooltip')).toHaveTextContent(args.disabledReason);
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    await expect(shipping).toHaveAttribute('aria-expanded', 'false');
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

/** Visual: a long label wraps inside the trigger; the chevron stays in place; no overflow at 375px. */
export const LongTrigger: Story = { tags: ['visual'], args: { longLabel: true, open: ['details'] } };

/** `collapsible` off: the open item cannot be closed by clicking it. */
export const NotCollapsible: Story = {
  args: { collapsible: false, open: ['details'] },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Invoice details' }));
    await expect(canvas.getByRole('button', { name: 'Invoice details' })).toHaveAttribute('aria-expanded', 'true');
    await expect(args.onValueChange).not.toHaveBeenCalled();
  },
};

function ClosedFromOutsideDemo() {
  const [value, setValue] = useState('details');
  return (
    <div style={{ maxWidth: 520, color: 'var(--color-rop-text)' }}>
      <button type="button" onClick={() => setValue('')}>
        Close from outside
      </button>
      <Accordion type="single" value={value}>
        <AccordionItem value="details">
          <AccordionTrigger>Invoice details</AccordionTrigger>
          <AccordionContent>
            <Input aria-label="Details note" placeholder="Note" />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}

/** Controlled from outside: the button closes the open item while the focus is inside its panel. */
export const ClosedFromOutside: Story = {
  render: () => <ClosedFromOutsideDemo />,
};
