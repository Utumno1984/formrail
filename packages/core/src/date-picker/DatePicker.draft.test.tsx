import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, StrictMode, useState } from 'react';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../calendar/date-math';
import { Field, type FieldStateProps } from '../field/Field';
import { ValidationProvider } from '../field/ValidationContext';
import { DatePicker, type DatePickerProps } from './DatePicker';

// #1092: the drafts DatePicker reports to its Field. Every case runs under StrictMode (each event reported once),
// unless it says otherwise.
const NO_ERRORS = {};

interface HostProps {
  /** A value from outside: applied when it changes (as an update from the server). */
  external?: IsoDate | null;
  state?: FieldStateProps['state'];
  hidden?: boolean;
  shown?: boolean;
  /** The Field's name (a row that moves changes it). */
  name?: string;
  log: string[];
  picker?: Partial<DatePickerProps>;
}

function Host({ external = null, state = 'default', hidden = false, shown = true, name = 'due', log, picker }: HostProps) {
  const [value, setValue] = useState(external);
  const [seen, setSeen] = useState(external);
  if (seen !== external) {
    setSeen(external);
    setValue(external);
  }
  const stateProps = (state === 'default' ? {} : state === 'disabled' ? { state } : { state, stateReason: 'Locked' }) as FieldStateProps;
  return (
    <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(name, event) => log.push(`${name}:${event}`)}>
      <form>
        <Activity mode={hidden ? 'hidden' : 'visible'}>
          {shown ? (
            <Field label="Due date" name={name} {...stateProps}>
              <DatePicker
                locale="en-US"
                today="2026-03-10"
                value={value}
                onValueChange={(next) => {
                  log.push(`change:${String(next)}`);
                  setValue(next);
                }}
                {...picker}
              />
            </Field>
          ) : null}
        </Activity>
        <button type="reset">Reset</button>
      </form>
    </ValidationProvider>
  );
}

const input = () => screen.getByRole('textbox', { name: 'Due date' });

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
  return { log, rerender, user: userEvent.setup() };
}

const SAVED: IsoDate = '2026-03-10';

type Case = [string, () => Promise<string[]>, string[]];

const CASES: Case[] = [
  [
    'typing reports start once',
    async () => {
      const { log, user } = setup();
      await user.type(input(), '03/15/2026');
      return log;
    },
    ['due:start'],
  ],
  [
    'Tab commits before onValueChange',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '03/15/2026');
      await user.tab();
      return log;
    },
    ['due:start', 'due:commit', 'change:2026-03-15'],
  ],
  [
    'Enter commits before onValueChange',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '03/15/2026{Enter}');
      return log;
    },
    ['due:start', 'due:commit', 'change:2026-03-15'],
  ],
  [
    'a text that is not accepted is a commit of the empty value',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '99/99/2026');
      await user.tab();
      return log;
    },
    ['due:start', 'due:commit', 'change:null'],
  ],
  [
    'Alt+ArrowDown during a draft commits it before the calendar opens',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '03/15/2026{Alt>}{ArrowDown}{/Alt}');
      return log;
    },
    ['due:start', 'due:commit', 'change:2026-03-15'],
  ],
  [
    'a calendar pick during a draft is a commit',
    async () => {
      const { log } = setup({ external: SAVED });
      // A draft the focus has not left (a touch on the button does not blur the input here).
      fireEvent.change(input(), { target: { value: '03/1' } });
      fireEvent.click(screen.getByRole('button', { name: /^Choose date/ }));
      fireEvent.click(screen.getByRole('gridcell', { name: 'Friday, March 20, 2026' }));
      return log;
    },
    ['due:start', 'due:commit', 'change:2026-03-20'],
  ],
  [
    'picking the selected date during a draft drops the draft: a cancel, no call, and a focus loss commits nothing',
    async () => {
      const { log } = setup({ external: SAVED });
      fireEvent.change(input(), { target: { value: '03/1' } });
      fireEvent.click(screen.getByRole('button', { name: /^Choose date/ }));
      fireEvent.click(screen.getByRole('gridcell', { name: 'Tuesday, March 10, 2026' }));
      log.push(`text:${(input() as HTMLInputElement).value}`, `open:${String(screen.queryByRole('dialog') !== null)}`);
      act(() => input().focus());
      act(() => input().blur());
      return log;
    },
    ['due:start', 'due:cancel', 'text:03/10/2026', 'open:false'],
  ],
  [
    'Enter on the selected date during a draft drops the draft: a cancel, no call',
    async () => {
      const { log, user } = setup({ external: SAVED });
      fireEvent.change(input(), { target: { value: '03/1' } });
      await user.click(screen.getByRole('button', { name: /^Choose date/ }));
      await user.keyboard('{Enter}');
      log.push(`text:${(input() as HTMLInputElement).value}`, `open:${String(screen.queryByRole('dialog') !== null)}`);
      await user.click(input());
      await user.tab();
      return log;
    },
    ['due:start', 'due:cancel', 'text:03/10/2026', 'open:false'],
  ],
  [
    'a text giving the value the field holds is a cancel',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '2026-03-10');
      await user.tab();
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'a text not accepted on a field already empty is a cancel',
    async () => {
      const { log, user } = setup();
      await user.type(input(), '99/99/2026');
      await user.tab();
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'a block is a cancel',
    async () => {
      const { log, rerender, user } = setup({ external: SAVED });
      await user.type(input(), '1');
      rerender({ external: SAVED, state: 'locked' });
      // Reported when the block drops the draft, not at the next focus loss.
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'a Field whose name changes during a draft (a row that moved): the commit comes with the new name',
    async () => {
      const { log, rerender, user } = setup({ external: SAVED, name: 'items.0.due' });
      await user.clear(input());
      await user.type(input(), '03/15/2026');
      rerender({ external: SAVED, name: 'items.1.due' });
      await user.tab();
      return log;
    },
    ['items.0.due:start', 'items.1.due:commit', 'change:2026-03-15'],
  ],
  [
    'a native reset is a cancel',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.type(input(), '1');
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'an unmount is a cancel',
    async () => {
      const { log, rerender, user } = setup({ external: SAVED });
      await user.type(input(), '1');
      rerender({ external: SAVED, shown: false });
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'a value from outside reports nothing, with a draft or without',
    async () => {
      const { log, rerender, user } = setup({ external: SAVED });
      rerender({ external: '2026-04-01' });
      await user.type(input(), '1');
      rerender({ external: '2026-05-01' });
      expect(input()).toHaveValue('04/01/20261');
      return log;
    },
    ['due:start'],
  ],
  [
    'a locale from outside reports nothing, with a draft or without',
    async () => {
      const { log, rerender, user } = setup({ external: SAVED });
      rerender({ external: SAVED, picker: { locale: 'de-DE' } });
      await user.type(input(), '1');
      rerender({ external: SAVED, picker: { locale: 'it-IT' } });
      return log;
    },
    ['due:start'],
  ],
  [
    'a mount and a hydration report nothing',
    async () => {
      const { log, rerender } = setup();
      rerender({ external: SAVED });
      return log;
    },
    [],
  ],
  [
    'a text not accepted, read again on the next focus loss, reports nothing more',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '99/99/2026');
      await user.tab();
      await user.click(input());
      await user.tab();
      return log;
    },
    ['due:start', 'due:commit', 'change:null'],
  ],
  [
    'an IME composition: start at compositionstart, Enter during it does nothing',
    async () => {
      const { log } = setup({ external: SAVED });
      fireEvent.compositionStart(input());
      fireEvent.keyDown(input(), { key: 'Enter', isComposing: true });
      return log;
    },
    ['due:start'],
  ],
  [
    'after a composition cancelled with no change, the text follows a value from outside',
    async () => {
      const { log, rerender } = setup({ external: SAVED });
      fireEvent.compositionStart(input());
      fireEvent.change(input(), { target: { value: '03/10/2026３' } });
      fireEvent.change(input(), { target: { value: '03/10/2026' } });
      fireEvent.compositionEnd(input());
      rerender({ external: '2026-04-01' });
      expect(input()).toHaveValue('04/01/2026');
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'a composition over a text not accepted, then a focus loss, is a cancel',
    async () => {
      const { log, user } = setup({ external: SAVED });
      await user.clear(input());
      await user.type(input(), '99/99/2026');
      await user.tab();
      act(() => input().focus());
      fireEvent.compositionStart(input());
      fireEvent.blur(input());
      return log;
    },
    ['due:start', 'due:commit', 'change:null', 'due:start', 'due:cancel'],
  ],
  [
    'a composition cancelled with no change is a cancel',
    async () => {
      const { log } = setup({ external: SAVED });
      fireEvent.compositionStart(input());
      fireEvent.change(input(), { target: { value: '03/10/2026３' } });
      fireEvent.change(input(), { target: { value: '03/10/2026' } });
      fireEvent.compositionEnd(input());
      fireEvent.blur(input());
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'blur during a composition',
    async () => {
      const { log } = setup({ external: SAVED });
      fireEvent.compositionStart(input());
      fireEvent.change(input(), { target: { value: '03/15/2026' } });
      fireEvent.blur(input());
      return log;
    },
    ['due:start', 'due:commit', 'change:2026-03-15'],
  ],
  [
    'blur during a composition with no text yet',
    async () => {
      const { log } = setup({ external: SAVED });
      fireEvent.compositionStart(input());
      fireEvent.blur(input());
      return log;
    },
    ['due:start', 'due:cancel'],
  ],
  [
    'hidden and shown with Activity, then commit',
    async () => {
      const { log, rerender, user } = setup({ external: SAVED }, false);
      await user.clear(input());
      await user.type(input(), '03/15/2026');
      rerender({ external: SAVED, hidden: true });
      rerender({ external: SAVED });
      expect(input()).toHaveValue('03/15/2026');
      act(() => input().focus());
      await user.tab();
      return log;
    },
    ['due:start', 'due:cancel', 'due:resume', 'due:commit', 'change:2026-03-15'],
  ],
  [
    'a blocked field: typing and a composition report nothing',
    async () => {
      const { log, user } = setup({ external: SAVED, state: 'locked' });
      await user.type(input(), '1');
      fireEvent.change(input(), { target: { value: '03/11/2026' } });
      fireEvent.compositionStart(input());
      fireEvent.compositionEnd(input());
      await user.tab();
      return log;
    },
    [],
  ],
];

describe('DatePicker draft reports', () => {
  it.each(CASES)('draft reports: %s', async (_name, run, expected) => {
    expect(await run()).toEqual(expected);
  });
});
