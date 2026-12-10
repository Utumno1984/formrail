// Internal fixture for `NumberInput` in a native form (#1084): the browser's own validation, with no message of the
// consumer. Driven by `e2e/number-input-native-form.spec.ts`.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { NumberInput } from '../number-input/NumberInput';

interface FixtureArgs {
  required: boolean;
  noValidate: boolean;
}

function NativeForm({ required, noValidate }: FixtureArgs) {
  const [sent, setSent] = useState<string[]>([]);
  return (
    <form
      noValidate={noValidate}
      style={{ display: 'grid', gap: 12, maxWidth: 320 }}
      onSubmit={(event) => {
        event.preventDefault();
        const qty = new FormData(event.currentTarget).get('qty');
        setSent((all) => [...all, JSON.stringify(qty)]);
      }}
    >
      <NumberInput aria-label="Quantity" name="qty" required={required} min={0} max={100} locale="en-US" />
      <button type="submit">Send</button>
      <output aria-label="Sent">{sent.join(' ')}</output>
    </form>
  );
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/NumberInputFormFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  argTypes: { required: { control: 'boolean' }, noValidate: { control: 'boolean' } },
  args: { required: false, noValidate: false },
  render: (args) => <NativeForm {...args} />,
};

export default meta;
type Story = StoryObj<FixtureArgs>;

/** No play function: the e2e tests drive it with the real keyboard and mouse. */
export const Manual: Story = {};
