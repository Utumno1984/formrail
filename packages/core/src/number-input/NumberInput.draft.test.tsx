import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, StrictMode, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { Field, type FieldStateProps } from '../field/Field';
import { ValidationProvider } from '../field/ValidationContext';
import { NumberInput, type NumberInputProps } from './NumberInput';

// #1092: the drafts NumberInput reports to its Field. Every case runs under StrictMode: each event is reported once.
const NO_ERRORS = {};

interface HostProps {
  /** A value from outside: applied when it changes (as an update from the server). */
  external?: number | undefined;
  state?: FieldStateProps['state'];
  hidden?: boolean;
  shown?: boolean;
  /** The Field's name (a row that moves changes it). */
  name?: string;
  log: string[];
  input?: Partial<NumberInputProps>;
}

function Host({ external, state = 'default', hidden = false, shown = true, name = 'qty', log, input }: HostProps) {
  const [value, setValue] = useState(external);
  const [seen, setSeen] = useState(external);
  if (!Object.is(seen, external)) {
    setSeen(external);
    setValue(external);
  }
  const stateProps = (state === 'default' ? {} : state === 'disabled' ? { state } : { state, stateReason: 'Locked' }) as FieldStateProps;
  return (
    <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(name, event) => log.push(`${name}:${event}`)}>
      <form>
        <Activity mode={hidden ? 'hidden' : 'visible'}>
          {shown ? (
            <Field label="Quantity" name={name} {...stateProps}>
              <NumberInput
                locale="en-US"
                value={value}
                onValueChange={(next) => {
                  log.push(`change:${String(next)}`);
                  setValue(next);
                }}
                {...input}
              />
            </Field>
          ) : null}
        </Activity>
        <button type="reset">Reset</button>
      </form>
    </ValidationProvider>
  );
}

const spin = () => screen.getByRole('spinbutton', { name: 'Quantity' });

function setup(props: Omit<HostProps, 'log'> = {}, strict = true) {
  const log: string[] = [];
  const wrap = (next: Omit<HostProps, 'log'>) =>
    strict ? (
      <StrictMode>
        <Host log={log} {...next} />
      </StrictMode>
    ) : (
      <Host log={log} {...next} />
    );
  const view = render(wrap(props));
  const rerender = (next: Omit<HostProps, 'log'>) => view.rerender(wrap(next));
  return { log, rerender, unmount: view.unmount, user: userEvent.setup() };
}

type Case = [string, (props: Omit<HostProps, 'log'>) => Promise<string[]>, string[]];

const CASES: Case[] = [
  [
    'typing reports start once',
    async (props) => {
      const { log, user } = setup(props);
      await user.type(spin(), '425');
      return log;
    },
    ['qty:start'],
  ],
  [
    'Tab commits before onValueChange',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.clear(spin());
      await user.type(spin(), '42');
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:commit', 'change:42'],
  ],
  [
    'Enter commits before onValueChange',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.clear(spin());
      await user.type(spin(), '42{Enter}');
      return log;
    },
    ['qty:start', 'qty:commit', 'change:42'],
  ],
  [
    'a text that is not accepted is a commit of the empty value',
    async () => {
      const { log, user } = setup({ external: 10, input: { max: 100 } });
      await user.clear(spin());
      await user.type(spin(), '150');
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:commit', 'change:undefined'],
  ],
  [
    'a stepper press during a draft is a commit',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.clear(spin());
      await user.type(spin(), '42');
      await user.click(screen.getByRole('button', { name: 'Increase' }));
      return log;
    },
    ['qty:start', 'qty:commit', 'change:43'],
  ],
  [
    'an arrow key during a draft is a commit',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.clear(spin());
      await user.type(spin(), '42{ArrowDown}');
      return log;
    },
    ['qty:start', 'qty:commit', 'change:41'],
  ],
  [
    'a step at the limit during a draft, the value unchanged, is a cancel',
    async () => {
      const { log, user } = setup({ external: 100, input: { max: 100 } });
      await user.clear(spin());
      await user.type(spin(), '100{End}');
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a text giving the value the field holds is a cancel',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.clear(spin());
      await user.type(spin(), '10');
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a text not accepted on a field already empty is a cancel',
    async () => {
      const { log, user } = setup({ input: { max: 100 } });
      await user.type(spin(), '150');
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a block is a cancel',
    async () => {
      const { log, rerender, user } = setup({ external: 10 });
      await user.type(spin(), '4');
      rerender({ external: 10, state: 'locked' });
      // Reported when the block drops the draft, not at the next focus loss.
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a Field whose name changes during a draft (a row that moved): the commit comes with the new name',
    async () => {
      const { log, rerender, user } = setup({ external: 10, name: 'items.0.qty' });
      await user.type(spin(), '4');
      rerender({ external: 10, name: 'items.1.qty' });
      await user.tab();
      return log;
    },
    ['items.0.qty:start', 'items.1.qty:commit', 'change:104'],
  ],
  [
    'a native reset is a cancel',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.type(spin(), '4');
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'an unmount is a cancel',
    async () => {
      const { log, rerender, user } = setup({ external: 10 });
      await user.type(spin(), '4');
      rerender({ external: 10, shown: false });
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a value from outside reports nothing, with a draft or without',
    async () => {
      const { log, rerender, user } = setup({ external: 10 });
      rerender({ external: 20 });
      await user.type(spin(), '4');
      rerender({ external: 30 });
      return log;
    },
    ['qty:start'],
  ],
  [
    'a locale from outside reports nothing',
    async () => {
      const { log, rerender } = setup({ external: 1.5 });
      rerender({ external: 1.5, input: { locale: 'de-DE' } });
      return log;
    },
    [],
  ],
  [
    'a mount and a hydration report nothing',
    async () => {
      const { log, rerender } = setup({});
      rerender({ external: 10 });
      return log;
    },
    [],
  ],
  [
    'a step with no draft reports nothing',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.click(spin());
      await user.keyboard('{ArrowUp}');
      await user.tab();
      return log;
    },
    ['change:11'],
  ],
  [
    'a text not accepted, read again on the next focus loss, reports nothing more',
    async () => {
      const { log, user } = setup({ external: 10, input: { max: 100 } });
      await user.clear(spin());
      await user.type(spin(), '150');
      await user.tab();
      await user.click(spin());
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:commit', 'change:undefined'],
  ],
  [
    'an IME composition: start at compositionstart, Enter during it does nothing',
    async () => {
      const { log } = setup({ external: 10 });
      fireEvent.compositionStart(spin());
      fireEvent.keyDown(spin(), { key: 'Enter', isComposing: true });
      return log;
    },
    ['qty:start'],
  ],
  [
    'after a composition cancelled with no change, the text follows a value from outside',
    async () => {
      const { log, rerender } = setup({ external: 10 });
      fireEvent.compositionStart(spin());
      fireEvent.change(spin(), { target: { value: '10４' } });
      fireEvent.change(spin(), { target: { value: '10' } });
      fireEvent.compositionEnd(spin());
      rerender({ external: 20 });
      expect(spin()).toHaveValue('20');
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a composition over a text not accepted, then a focus loss, is a cancel',
    async () => {
      const { log, user } = setup({ external: 10, input: { max: 100 } });
      await user.clear(spin());
      await user.type(spin(), '150');
      await user.tab();
      act(() => spin().focus());
      fireEvent.compositionStart(spin());
      fireEvent.blur(spin());
      return log;
    },
    ['qty:start', 'qty:commit', 'change:undefined', 'qty:start', 'qty:cancel'],
  ],
  [
    'a composition cancelled with no change is a cancel',
    async () => {
      const { log } = setup({ external: 10 });
      fireEvent.compositionStart(spin());
      fireEvent.change(spin(), { target: { value: '10４' } });
      fireEvent.change(spin(), { target: { value: '10' } });
      fireEvent.compositionEnd(spin());
      fireEvent.blur(spin());
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a composition that changes the text, then a focus loss, is a commit',
    async () => {
      const { log } = setup({ external: 10 });
      fireEvent.compositionStart(spin());
      fireEvent.change(spin(), { target: { value: '104' } });
      fireEvent.compositionEnd(spin());
      fireEvent.blur(spin());
      return log;
    },
    ['qty:start', 'qty:commit', 'change:104'],
  ],
  [
    'blur during a composition',
    async () => {
      const { log } = setup({ external: 10 });
      fireEvent.compositionStart(spin());
      fireEvent.change(spin(), { target: { value: '104' } });
      fireEvent.blur(spin());
      return log;
    },
    ['qty:start', 'qty:commit', 'change:104'],
  ],
  [
    'blur during a composition with no text yet',
    async () => {
      const { log } = setup({ external: 10 });
      fireEvent.compositionStart(spin());
      fireEvent.blur(spin());
      return log;
    },
    ['qty:start', 'qty:cancel'],
  ],
  [
    'a composition during an open draft, cancelled, keeps the draft',
    async () => {
      const { log, user } = setup({ external: 10 });
      await user.type(spin(), '4');
      fireEvent.compositionStart(spin());
      fireEvent.compositionEnd(spin());
      expect(spin()).toHaveValue('104');
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:commit', 'change:104'],
  ],
  [
    'hidden and shown with Activity, then commit',
    async () => {
      const { log, rerender, user } = setup({ external: 10 }, false);
      await user.type(spin(), '4');
      rerender({ external: 10, hidden: true });
      rerender({ external: 10 });
      expect(spin()).toHaveValue('104');
      act(() => spin().focus());
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:cancel', 'qty:resume', 'qty:commit', 'change:104'],
  ],
  [
    // StrictMode runs the effects of a subtree shown again twice (development only): one more cancel and resume, in
    // the same commit, before anything else can happen. Every commit still follows a start or a resume.
    'hidden and shown with Activity under StrictMode, then commit',
    async () => {
      const { log, rerender, user } = setup({ external: 10 });
      await user.type(spin(), '4');
      rerender({ external: 10, hidden: true });
      rerender({ external: 10 });
      act(() => spin().focus());
      await user.tab();
      return log;
    },
    ['qty:start', 'qty:cancel', 'qty:resume', 'qty:cancel', 'qty:resume', 'qty:commit', 'change:104'],
  ],
  [
    'a blocked field: typing and a composition report nothing',
    async () => {
      const { log, user } = setup({ external: 10, state: 'locked' });
      await user.type(spin(), '4');
      fireEvent.change(spin(), { target: { value: '104' } });
      fireEvent.compositionStart(spin());
      fireEvent.compositionEnd(spin());
      await user.tab();
      return log;
    },
    [],
  ],
];

describe('NumberInput draft reports', () => {
  it('without StrictMode the same reports: typing, then Tab', async () => {
    const { log, user } = setup({ external: 10 }, false);
    await user.type(spin(), '4');
    await user.tab();
    expect(log).toEqual(['qty:start', 'qty:commit', 'change:104']);
  });

  it.each(CASES)('draft reports: %s', async (_name, run, expected) => {
    expect(await run({})).toEqual(expected);
  });

  it('a Field with no name reports to nobody', async () => {
    const log: string[] = [];
    render(
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(name, event) => log.push(`${name}:${event}`)}>
        <Field label="Quantity">
          <NumberInput locale="en-US" defaultValue={10} />
        </Field>
      </ValidationProvider>,
    );
    const user = userEvent.setup();
    await user.type(spin(), '4');
    await user.tab();
    expect(log).toEqual([]);
    expect(spin()).toHaveValue('104');
  });
});
