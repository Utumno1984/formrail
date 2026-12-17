// Internal fixture for `DatePicker` in a native form (#1094): the ISO value in `FormData` and the browser's own
// validation, with no message of the consumer. Driven by `e2e/date-picker.spec.ts`.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DatePicker } from '../date-picker/DatePicker';

interface FixtureArgs {
  locale: string;
}

function NativeForm({ locale }: FixtureArgs) {
  const [sent, setSent] = useState<string[]>([]);
  return (
    <form
      style={{ display: 'grid', gap: 12, maxWidth: 400 }}
      onSubmit={(event) => {
        event.preventDefault();
        const due = new FormData(event.currentTarget).getAll('due');
        setSent((all) => [...all, JSON.stringify(due)]);
      }}
    >
      {/* The button beside the field: the calendar opens below it, and the browser's message too. */}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <DatePicker aria-label="Due date" name="due" locale={locale} today="2026-03-10" />
        <button type="submit">Send</button>
      </div>
      <output aria-label="Sent">{sent.join(' ')}</output>
    </form>
  );
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/DatePickerFormFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  argTypes: { locale: { control: 'select', options: ['it-IT', 'en-US', 'de-DE'] } },
  args: { locale: 'it-IT' },
  render: (args) => <NativeForm {...args} />,
};

export default meta;
type Story = StoryObj<FixtureArgs>;

/** No play function: the e2e tests drive it with the real keyboard and mouse. */
export const Manual: Story = {};
