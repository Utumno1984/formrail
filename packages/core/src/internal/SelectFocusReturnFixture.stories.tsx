// Internal fixture for the focus of a Select as its list closes (#1212). `Country` reports every `onFocus` and
// `onBlur` it receives, next to what a press outside the list can land on: a button, an input, another Select,
// empty space. `Category` moves the focus to `Note` from an effect on its new value, as a form that goes on to
// the next field does. The page is taller than the viewport, so a scroll caused by a focus is visible. Driven by
// `e2e/select-focus-return.spec.ts`.
import { useEffect, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { Select, type SelectOption } from '../select/Select';

const COUNTRIES: SelectOption[] = [
  { value: 'it', label: 'Italy' },
  { value: 'fr', label: 'France' },
  { value: 'es', label: 'Spain' },
];

const CATEGORIES: SelectOption[] = [
  { value: 'goods', label: 'Goods' },
  { value: 'services', label: 'Services' },
];

function FocusReturnPage() {
  const [events, setEvents] = useState<string[]>([]);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const note = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (category !== undefined) note.current?.focus();
  }, [category]);
  return (
    <div style={{ display: 'flex', gap: 24, minHeight: '300vh', alignItems: 'flex-start' }}>
      <div style={{ width: 240 }}>
        <Field label="Country">
          <Select
            options={COUNTRIES}
            onFocus={() => setEvents((all) => [...all, 'focus'])}
            onBlur={() => setEvents((all) => [...all, 'blur'])}
          />
        </Field>
        <output aria-label="Country events">{events.join(' ')}</output>
      </div>
      <div style={{ width: 240 }}>
        <Field label="Category">
          <Select options={CATEGORIES} value={category} onValueChange={setCategory} />
        </Field>
        <Field label="Note">
          <Input ref={note} />
        </Field>
        <Button>Next</Button>
      </div>
    </div>
  );
}

const meta: Meta = {
  title: 'Internal/SelectFocusReturnFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  render: () => <FocusReturnPage />,
};

export default meta;
type Story = StoryObj;

/** No play function: the e2e tests drive it with the real keyboard and mouse. */
export const Manual: Story = {};
