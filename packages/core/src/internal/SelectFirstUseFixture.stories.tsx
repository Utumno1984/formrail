// Internal fixture for the Select whose options mount at the first need (#1112): an untouched Select,
// a Select driven by random gesture sequences (Tab, scripted focus, pointer, tap, letters, the opening
// gestures), a value changed from outside, a native form reset and a locked Field. Driven by
// `e2e/select.spec.ts`. Both Selects are inside a `<form>`, so Radix renders its hidden native `<select>`:
// its option count tells from the page whether the options are mounted.
import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Field, type FieldStateProps } from '../field/Field';
import { Input } from '../input/Input';
import { Select, type SelectOption } from '../select/Select';

const COUNTRIES: SelectOption[] = [
  { value: 'it', label: 'Italy' },
  { value: 'fr', label: 'France' },
  { value: 'de', label: 'Germany', disabled: true },
  { value: 'es', label: 'Spain' },
  { value: 'pt', label: 'Portugal' },
  { value: 'at', label: 'Austria' },
];

const CURRENCIES: SelectOption[] = [
  { value: 'eur', label: 'Euro' },
  { value: 'chf', label: 'Swiss franc' },
];

function FirstUseForm() {
  const [country, setCountry] = useState<string | undefined>(undefined);
  const [changes, setChanges] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [locked, setLocked] = useState(false);
  return (
    <form style={{ display: 'grid', maxWidth: 320 }} onSubmit={(event) => event.preventDefault()}>
      <div data-testid="currency">
        <Field label="Currency">
          <Select options={CURRENCIES} placeholder="Select a currency" />
        </Field>
      </div>
      <Field label="Note">
        <Input value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      <div data-testid="country">
        <Field label="Country" {...((locked ? { state: 'locked', stateReason: 'Save in progress.' } : {}) as FieldStateProps)}>
          <Select
            options={COUNTRIES}
            value={country}
            placeholder="Select a country"
            unknownValueLabel="(no longer available)"
            onValueChange={(next) => {
              setCountry(next);
              setChanges((all) => [...all, next]);
            }}
          />
        </Field>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" onClick={() => setCountry('es')}>
          Outside: Spain
        </button>
        <button type="button" onClick={() => setCountry('zz')}>
          Outside: unknown
        </button>
        <button type="button" onClick={() => setCountry(undefined)}>
          Outside: clear
        </button>
        <button type="reset">Reset the form</button>
        <button type="button" onClick={() => setLocked((l) => !l)}>
          {locked ? 'Unlock' : 'Lock'}
        </button>
      </div>
      <output aria-label="Changes">{changes.join(' ')}</output>
    </form>
  );
}

const meta: Meta = {
  title: 'Internal/SelectFirstUseFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  render: () => <FirstUseForm />,
};

export default meta;
type Story = StoryObj;

/** No play function: the e2e tests drive it with the real keyboard, mouse and touch. */
export const Manual: Story = {};
