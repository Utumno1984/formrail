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
/** `saved` without the key of `name`: the server removed the field. */
function without(saved: Order, name: keyof Order): Order {
  const incoming: Partial<Order> = { ...saved };
  delete incoming[name];
  return incoming as Order;
}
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
      act(() => form.setValue('notes', 'mine too'));
      update(without(EMPTY, 'code'));
      expect(conflicts()).toEqual(['code']);
      act(() => rebase.acceptTheirs('code'));
      expect('code' in form.values).toBe(false);
      expect(form.values.notes).toBe('mine too');
      expect(input()).toHaveValue(rejected);
      expect(form.resetCount).toBe(0);
    });
  });

  // The update is queued during the save and applied when it ends.
  it.each(['succeeds', 'fails'])('of another field during a save that %s: the focus and the text being typed stay', async (outcome) => {
    render(<Page Control={Control} />);
    await type(typed);
    const node = input();
    let settle!: () => void;
    let saved!: Promise<boolean>;
    act(() => {
      saved = form.save(
        () =>
          new Promise<void>((resolve, reject) => {
            settle = outcome === 'succeeds' ? resolve : () => reject(new Error('refused'));
          }),
      );
    });
    update({ ...EMPTY, notes: 'server' });
    expect(rebase.isPending).toBe(true);
    expect(form.values.notes).toBe('');
    await act(async () => {
      settle();
      expect(await saved).toBe(outcome === 'succeeds');
    });
    expect(rebase.isPending).toBe(false);
    expect(form.values.notes).toBe('server');
    expect(form.resetCount).toBe(0);
    expect(input()).toBe(node);
    expect(node).toHaveFocus();
    expect(node).toHaveValue(typed);
    await userEvent.tab();
    expect(form.values).toEqual({ ...EMPTY, notes: 'server', [name]: value });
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

    it('a text not accepted and the server removed the field: acceptTheirs leaves the text on a clean form', async () => {
      render(<Page Control={Control} keyed={keyed} baseline={SAVED} />);
      await typeAndLeave(rejected);
      const node = input();
      update(without(SAVED, name));
      expect(conflicts()).toEqual([name]);
      expect(form.isDirty).toBe(true);
      expect(input()).toHaveValue(rejected);
      act(() => rebase.acceptTheirs(name));
      expect(name in form.values).toBe(false);
      expect(form.isDirty).toBe(false);
      expect(conflicts()).toEqual([]);
      expect(form.resetCount).toBe(0);
      expect(input()).toBe(node);
      expect(input()).toHaveValue(rejected);
      // A discard drops it, with the key only.
      act(() => form.reset());
      expect(input()).toHaveValue(keyed ? '' : rejected);
    });

    it('a text not accepted and another empty value of the server: the same', async () => {
      render(<Page Control={Control} keyed={keyed} baseline={SAVED} />);
      await typeAndLeave(rejected);
      // Not the empty value the control gives (`undefined` for a number, `null` for a date).
      const otherEmpty = (field === NUMBER ? null : undefined) as never;
      update({ ...SAVED, [name]: otherEmpty });
      expect(conflicts()).toEqual([name]);
      act(() => rebase.acceptTheirs(name));
      expect(form.values[name]).toBe(otherEmpty);
      expect(form.isDirty).toBe(false);
      expect(input()).toHaveValue(rejected);
      act(() => form.reset());
      expect(input()).toHaveValue(keyed ? '' : rejected);
    });

    it('a text being typed after an edit of the field: a conflict, the text stays', async () => {
      render(<Page Control={Control} keyed={keyed} baseline={SAVED} />);
      const edit = field === NUMBER ? { qty: 5 } : { due: '2026-05-05' };
      act(() => form.setValues(edit as Partial<Order>));
      await type(typed);
      update({ ...SAVED, ...theirs });
      expect(conflicts()).toEqual([name]);
      expect(form.values).toEqual({ ...SAVED, ...edit });
      expect(input()).toHaveFocus();
      expect(input()).toHaveValue(typed);
    });

    it.each([
      ['empty', EMPTY],
      ['with a value', SAVED],
    ])('a text being typed and then not accepted, the field saved %s: the empty value replaces the server value', async (_saved, baseline) => {
      render(<Page Control={Control} keyed={keyed} baseline={baseline} />);
      await type(rejected);
      const incoming = { ...baseline, ...theirs };
      update(incoming);
      act(() => input().blur());
      // NumberInput only: in a DatePicker the server value has rewritten the text.
      expect(input()).toHaveValue(field === NUMBER ? rejected : theirsText);
      expect(form.values).toEqual(field === NUMBER ? { ...incoming, qty: undefined } : incoming);
      expect(conflicts()).toEqual([]);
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

// The remedy documented on `useFormRebase`: the message in the component that takes the key, cleared in the render when
// the value is not empty.
describe('the message of onInvalidInput and an update of the same field', () => {
  const MESSAGE = 'Not accepted';
  const QUANTITY: FieldCase['Control'] = function Quantity({ form }) {
    const [message, setMessage] = useState<string | null>(null);
    const value = form.values.qty;
    if (message !== null && value != null) setMessage(null);
    return (
      <Field label="Quantity" error={message ?? undefined}>
        <NumberInput max={100} value={value} onValueChange={(qty) => form.setValue('qty', qty)} onInvalidInput={() => setMessage(MESSAGE)} />
      </Field>
    );
  };
  const DUE: FieldCase['Control'] = function Due({ form }) {
    const [message, setMessage] = useState<string | null>(null);
    const value = form.values.due;
    if (message !== null && value != null) setMessage(null);
    return (
      <Field label="Due date" error={message ?? undefined}>
        <DatePicker locale="en-US" value={value} onValueChange={(due) => form.setValue('due', due)} onInvalidInput={() => setMessage(MESSAGE)} />
      </Field>
    );
  };

  describe.each([
    { ...NUMBER, Control: QUANTITY },
    { ...DATE, Control: DUE },
  ])('$control', ({ name, rejected, theirs, theirsText, emptied, input, Control }) => {
    async function reject() {
      await userEvent.clear(input());
      await userEvent.type(input(), rejected);
      act(() => input().blur());
      expect(form.values[name] ?? null).toBeNull();
      expect(input()).toHaveAccessibleDescription(MESSAGE);
      expect(input()).toBeInvalid();
    }
    function expectNoMessage(text: string) {
      expect(input()).toHaveValue(text);
      expect(input()).not.toHaveAccessibleDescription(MESSAGE);
      expect(input()).toBeValid();
    }

    it('goes with the server value, and does not come back when the server empties the field', async () => {
      render(<Page Control={Control} />);
      await reject();
      update({ ...EMPTY, ...theirs });
      expectNoMessage(theirsText);
      update({ ...EMPTY, ...emptied });
      expectNoMessage('');
    });

    it('stays with the text in a conflict, and goes with acceptTheirs', async () => {
      render(<Page Control={Control} baseline={SAVED} />);
      await reject();
      update({ ...SAVED, ...theirs });
      expect(input()).toHaveValue(rejected);
      expect(input()).toHaveAccessibleDescription(MESSAGE);
      act(() => rebase.acceptTheirs(name));
      expectNoMessage(theirsText);
    });

    it('stays with the text when the server removed the field, and goes with it at a discard', async () => {
      render(<Page Control={Control} baseline={SAVED} />);
      await reject();
      update(without(SAVED, name));
      act(() => rebase.acceptTheirs(name));
      expect(input()).toHaveValue(rejected);
      expect(input()).toHaveAccessibleDescription(MESSAGE);
      act(() => form.reset());
      expectNoMessage('');
    });
  });
});

// The second argument of `reset` is optional for a binding: one written before it still compiles (typecheck).
it('a binding whose reset takes the baseline only is a complete RebaseFormBinding', () => {
  expectTypeOf<(newBaseline?: Order) => void>().toMatchTypeOf<RebaseFormBinding<Order>['reset']>();
  expectTypeOf<Form>().toMatchTypeOf<RebaseFormBinding<Order>>();
});
