// A server update and the controls keyed by `form.resetCount` (#1083): `useObjectPageForm`, `useFormRebase` and a
// control that can show a text its value does not hold, together.
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { DatePicker, Field, NumberInput, useObjectPageForm, type IsoDate, type UseObjectPageFormReturn } from '@formrail/core';
import { useFormRebase } from './use-form-rebase';
import type { RebaseFormBinding, UseFormRebaseReturn } from './types';

interface Order {
  qty: number | undefined;
  due: IsoDate | null;
  notes: string;
  code?: string;
}
type Form = UseObjectPageFormReturn<Order>;

const EMPTY: Order = { qty: undefined, due: null, notes: '', code: 'C-1' };
/** Both fields saved with a value. */
const SAVED: Order = { ...EMPTY, qty: 10, due: '2026-01-10' };

interface FieldCase {
  control: string;
  name: 'qty' | 'due';
  /** A text the field accepts, and its value. */
  typed: string;
  value: number | IsoDate;
  /** A text the field does not accept. */
  rejected: string;
  /** The value of the server for this field, and its text. */
  theirs: Partial<Order>;
  theirsText: string;
  /** The server empties the field. */
  emptied: Partial<Order>;
  input: () => HTMLElement;
  Control: (props: { form: Form }) => ReactElement;
}
const NUMBER: FieldCase = {
  control: 'NumberInput',
  name: 'qty',
  typed: '42',
  value: 42,
  rejected: '150',
  theirs: { qty: 20 },
  theirsText: '20',
  emptied: { qty: undefined },
  input: () => screen.getByRole('spinbutton', { name: 'Quantity' }),
  Control: ({ form }) => (
    <NumberInput aria-label="Quantity" max={100} value={form.values.qty} onValueChange={(qty) => form.setValue('qty', qty)} />
  ),
};
const DATE: FieldCase = {
  control: 'DatePicker',
  name: 'due',
  typed: '03/15/2026',
  value: '2026-03-15',
  rejected: '13/45/2026',
  theirs: { due: '2026-02-20' },
  theirsText: '02/20/2026',
  emptied: { due: null },
  input: () => screen.getByRole('textbox', { name: 'Due date' }),
  Control: ({ form }) => (
    <DatePicker aria-label="Due date" locale="en-US" value={form.values.due} onValueChange={(due) => form.setValue('due', due)} />
  ),
};

let form!: Form;
let rebase!: UseFormRebaseReturn<Order>;

interface PageProps {
  Control: FieldCase['Control'];
  baseline?: Order;
  keyed?: boolean;
}
function Page({ Control, baseline = EMPTY, keyed = true }: PageProps) {
  form = useObjectPageForm<Order>({ baseline });
  rebase = useFormRebase(form);
  return <Control key={keyed ? form.resetCount : 'fixed'} form={form} />;
}
const update = (incoming: Order) => act(() => rebase.rebase(incoming));
const applied = () => rebase.applied.map((entry) => entry.path);
const conflicts = () => rebase.conflicts.map((conflict) => conflict.path);

describe.each([NUMBER, DATE])('$control with key={form.resetCount} and a server update', (field) => {
  const { name, typed, value, rejected, theirs, theirsText, emptied, input, Control } = field;
  /** Types `text` in place of what the field shows. */
  async function type(text: string) {
    await userEvent.clear(input());
    await userEvent.type(input(), text);
    expect(input()).toHaveFocus();
  }
  async function typeAndLeave(text: string) {
    await type(text);
    // `blur`, not Tab: a Tab in DatePicker goes to its own button.
    act(() => input().blur());
    expect(input()).toHaveValue(text);
    expect(form.values[name] ?? null).toBeNull();
  }

  describe('of another field', () => {
    it('keeps the focus and the text being typed, which is the value when the user leaves the field', async () => {
      render(<Page Control={Control} />);
      await type(typed);
      const node = input();
      update({ ...EMPTY, notes: 'server' });
      expect(form.values.notes).toBe('server');
      expect(input()).toBe(node);
      expect(node).toHaveFocus();
      expect(node).toHaveValue(typed);
      expect(form.isDirty).toBe(false);
      await userEvent.tab();
      expect(form.values).toEqual({ ...EMPTY, notes: 'server', [name]: value });
      expect(input()).toHaveValue(typed);
    });

    it('with edits of the user to merge: the same', async () => {
      render(<Page Control={Control} />);
      act(() => form.setValue('code', 'mine'));
      await type(typed);
      update({ ...EMPTY, notes: 'server' });
      expect(input()).toHaveFocus();
      expect(input()).toHaveValue(typed);
      await userEvent.tab();
      expect(form.values).toEqual({ ...EMPTY, code: 'mine', notes: 'server', [name]: value });
    });

    it('keeps a text that was not accepted, and a discard then drops it', async () => {
      render(<Page Control={Control} />);
      await typeAndLeave(rejected);
      update({ ...EMPTY, notes: 'server' });
      expect(input()).toHaveValue(rejected);
      act(() => form.reset());
      expect(input()).toHaveValue('');
      expect(form.values.notes).toBe('server');
      expect(form.isDirty).toBe(false);
    });

    it('a conflict there, accepted, keeps the text that was not accepted here', async () => {
      render(<Page Control={Control} />);
      await typeAndLeave(rejected);
      act(() => form.setValue('notes', 'mine'));
      update({ ...EMPTY, notes: 'server' });
      expect(conflicts()).toEqual(['notes']);
      act(() => rebase.acceptTheirs('notes'));
      expect(form.values.notes).toBe('server');
      expect(input()).toHaveValue(rejected);
    });

    it('a conflict there on a field the server removed, accepted: the same', async () => {
      render(<Page Control={Control} />);
      await typeAndLeave(rejected);
      act(() => form.setValue('code', 'mine'));
      const incoming: Order = { qty: EMPTY.qty, due: EMPTY.due, notes: EMPTY.notes };
      update(incoming);
      expect(conflicts()).toEqual(['code']);
      act(() => rebase.acceptTheirs('code'));
      expect('code' in form.values).toBe(false);
      expect(input()).toHaveValue(rejected);
      expect(form.resetCount).toBe(0);
    });
  });

  it('a hydration by the application still mounts the field again', async () => {
    render(<Page Control={Control} />);
    update({ ...EMPTY, notes: 'server' });
    expect(form.resetCount).toBe(0);
    await typeAndLeave(rejected);
    act(() => form.reset({ ...EMPTY, notes: 'hydrated' }));
    expect(form.resetCount).toBe(1);
    expect(input()).toHaveValue('');
  });

  // Documented on `useFormRebase`. Without the key the result is the same: the field is not mounted again.
  describe.each([true, false])('of the same field (keyed: %s)', (keyed) => {
    it('a text not accepted on a field saved empty: the server value shows, with no conflict', async () => {
      render(<Page Control={Control} keyed={keyed} />);
      await typeAndLeave(rejected);
      update({ ...EMPTY, ...theirs });
      expect(input()).toHaveValue(theirsText);
      expect(applied()).toEqual([name]);
      expect(conflicts()).toEqual([]);
      expect(form.isDirty).toBe(false);
    });

    it('a text not accepted on a field saved with a value: a conflict, the text stays until acceptTheirs', async () => {
      render(<Page Control={Control} keyed={keyed} baseline={SAVED} />);
      await typeAndLeave(rejected);
      update({ ...SAVED, ...theirs });
      expect(conflicts()).toEqual([name]);
      expect(rebase.conflicts[0]?.mine ?? null).toBeNull();
      expect(input()).toHaveValue(rejected);
      act(() => rebase.acceptTheirs(name));
      expect(input()).toHaveValue(theirsText);
      expect(form.isDirty).toBe(false);
    });

    it('the same conflict with keepMine: the text stays', async () => {
      render(<Page Control={Control} keyed={keyed} baseline={SAVED} />);
      await typeAndLeave(rejected);
      update({ ...SAVED, ...theirs });
      act(() => rebase.keepMine(name));
      expect(input()).toHaveValue(rejected);
      expect(form.isDirty).toBe(true);
    });

    it('a text not accepted and the server empties the field too: the text stays', async () => {
      render(<Page Control={Control} keyed={keyed} baseline={SAVED} />);
      await typeAndLeave(rejected);
      update({ ...SAVED, ...emptied });
      expect(conflicts()).toEqual([]);
      expect(input()).toHaveValue(rejected);
      expect(form.isDirty).toBe(false);
    });

    it.each([
      ['empty', EMPTY],
      ['with a value', SAVED],
    ])('a text being typed, the field saved %s: no conflict', async (_saved, baseline) => {
      render(<Page Control={Control} keyed={keyed} baseline={baseline} />);
      await type(typed);
      const node = input();
      const incoming = { ...baseline, ...theirs };
      update(incoming);
      expect(applied()).toEqual([name]);
      expect(input()).toBe(node);
      expect(node).toHaveFocus();
      // NumberInput: the typing wins over the server value. DatePicker: the server value rewrites the text.
      const typingStays = field === NUMBER;
      expect(node).toHaveValue(typingStays ? typed : theirsText);
      await userEvent.tab();
      expect(form.values).toEqual(typingStays ? { ...incoming, [name]: value } : incoming);
      expect(form.isDirty).toBe(typingStays);
      expect(conflicts()).toEqual([]);
    });
  });

  it('accepting a conflict on the whole record is a discard: the text that was not accepted goes', async () => {
    // A class instance is not merged key by key.
    class ServerOrder {}
    render(<Page Control={Control} />);
    await typeAndLeave(rejected);
    act(() => form.setValue('notes', 'mine'));
    update(Object.assign(new ServerOrder(), { ...EMPTY, notes: 'server' }));
    expect(conflicts()).toEqual(['']);
    expect(form.resetCount).toBe(0);
    expect(input()).toHaveValue(rejected);
    act(() => rebase.acceptTheirs(''));
    expect(form.values).toBe(form.baseline);
    expect(form.resetCount).toBe(1);
    expect(input()).toHaveValue('');
  });
});

describe('the message of onInvalidInput and an update of the same field', () => {
  function Quantity({ form }: { form: Form }) {
    const [message, setMessage] = useState<string | null>(null);
    return (
      <Field label="Quantity" error={form.values.qty === undefined ? (message ?? undefined) : undefined}>
        <NumberInput
          max={100}
          value={form.values.qty}
          onValueChange={(qty) => {
            setMessage(null);
            form.setValue('qty', qty);
          }}
          onInvalidInput={() => setMessage('Maximum 100')}
        />
      </Field>
    );
  }

  it('shown only while the value is empty, as documented: it does not stay on the server value', async () => {
    render(<Page Control={Quantity} />);
    await userEvent.type(NUMBER.input(), '150');
    await userEvent.tab();
    expect(NUMBER.input()).toHaveAccessibleDescription('Maximum 100');
    update({ ...EMPTY, qty: 20 });
    expect(NUMBER.input()).toHaveValue('20');
    expect(NUMBER.input()).not.toHaveAccessibleDescription(/Maximum/);
    // Nor does it come back when the user empties the field.
    await userEvent.clear(NUMBER.input());
    await userEvent.tab();
    expect(form.values.qty).toBeUndefined();
    expect(NUMBER.input()).not.toHaveAccessibleDescription(/Maximum/);
  });
});

// The second argument of `reset` is optional for a binding: one written before it still compiles (typecheck).
it('a binding whose reset takes the baseline only is a complete RebaseFormBinding', () => {
  expectTypeOf<(newBaseline?: Order) => void>().toMatchTypeOf<RebaseFormBinding<Order>['reset']>();
  expectTypeOf<Form>().toMatchTypeOf<RebaseFormBinding<Order>>();
});
