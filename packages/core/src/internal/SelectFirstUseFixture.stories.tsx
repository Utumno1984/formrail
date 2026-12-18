// Internal fixture for the Select whose options mount at the first need (#1112): an untouched Select,
// a Select driven by random gesture sequences (Tab, scripted focus, pointer, tap, letters, the opening
// gestures, a focus and a key sent from inside a React effect), a value changed from outside, a native
// form reset and a locked Field; a third Select whose `onValueChange` renders synchronously (`flushSync`),
// focused and sent a key from a click handler. Driven by
// `e2e/select.spec.ts`. Both Selects are inside a `<form>`, so Radix renders its hidden native `<select>`:
// its option count tells from the page whether the options are mounted.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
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

// Three options starting with "s": a second pick for the same key would move to the Swiss franc.
const DESTINATIONS: SelectOption[] = [
  { value: 'se', label: 'Sweden' },
  { value: 'ch', label: 'Swiss franc' },
  { value: 'es', label: 'Spain' },
];

type EffectKind = 'useEffect' | 'useLayoutEffect';

function sendFocusAndKey(trigger: HTMLElement, key: string): void {
  trigger.focus();
  trigger.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function FirstUseForm() {
  const [country, setCountry] = useState<string | undefined>(undefined);
  const countryTrigger = useRef<HTMLButtonElement>(null);
  const [effectKey, setEffectKey] = useState('f');
  // A focus and a key sent from inside an effect, as a grid that replays the key which opened its cell
  // editor: no render happens between the two.
  const [replay, setReplay] = useState<{ kind: EffectKind; key: string } | null>(null);
  useEffect(() => {
    if (replay?.kind === 'useEffect') sendFocusAndKey(countryTrigger.current!, replay.key);
  }, [replay]);
  useLayoutEffect(() => {
    if (replay?.kind === 'useLayoutEffect') sendFocusAndKey(countryTrigger.current!, replay.key);
  }, [replay]);
  const [changes, setChanges] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [locked, setLocked] = useState(false);
  const [destination, setDestination] = useState<string | undefined>(undefined);
  const destinationTrigger = useRef<HTMLButtonElement>(null);
  const [destinationChanges, setDestinationChanges] = useState<string[]>([]);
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
            ref={countryTrigger}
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
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'end' }}>
        <label>
          Effect key{' '}
          <input value={effectKey} maxLength={1} size={2} onChange={(event) => setEffectKey(event.target.value)} />
        </label>
        {(['useEffect', 'useLayoutEffect'] as const).map((kind) => (
          <button key={kind} type="button" onClick={() => setReplay({ kind, key: effectKey })}>
            Focus and key from {kind}
          </button>
        ))}
      </div>
      <output aria-label="Changes">{changes.join(' ')}</output>
      <div data-testid="destination">
        <Field label="Destination">
          <Select
            ref={destinationTrigger}
            options={DESTINATIONS}
            value={destination}
            placeholder="Select a destination"
            onValueChange={(next) => {
              setDestinationChanges((all) => [...all, next]);
              flushSync(() => setDestination(next));
            }}
          />
        </Field>
      </div>
      <button type="button" onClick={() => sendFocusAndKey(destinationTrigger.current!, 's')}>
        Focus and key from a click
      </button>
      <output aria-label="Destination changes">{destinationChanges.join(' ')}</output>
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
