// The draft reports of real controls (#1092): `NumberInput` and `DatePicker` in a `Field` with a `name`, under
// `ValidationProvider onDraft={rebase.reportDraft}`. The same cases as the direct calls of
// `use-form-rebase.drafts.test.tsx`, driven by typing, a composition and a focus loss.
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DatePicker,
  Field,
  NumberInput,
  ValidationProvider,
  useObjectPageForm,
  type IsoDate,
  type UseObjectPageFormReturn,
} from '@formrail/core';
import { useFormRebase } from './use-form-rebase';
import type { OpenRebaseConflict, UseFormRebaseReturn } from './types';

interface Order {
  qty: number | undefined;
  due: IsoDate | null;
  notes: string;
}

const SAVED: Order = { qty: 10, due: '2026-01-10', notes: '' };
const NO_ERRORS = {};

let form!: UseObjectPageFormReturn<Order>;
let rebase!: UseFormRebaseReturn<Order>;

function Host({ withDraft }: { withDraft: boolean }) {
  form = useObjectPageForm<Order>({ baseline: SAVED });
  rebase = useFormRebase(form);
  return (
    <ValidationProvider fieldErrors={NO_ERRORS} onDraft={withDraft ? rebase.reportDraft : undefined}>
      <Field label="Quantity" name="qty">
        <NumberInput locale="en-US" max={100} value={form.values.qty} onValueChange={(qty) => form.setValue('qty', qty)} />
      </Field>
      <Field label="Due date" name="due">
        <DatePicker locale="en-US" value={form.values.due} onValueChange={(due) => form.setValue('due', due)} />
      </Field>
    </ValidationProvider>
  );
}

interface ControlCase {
  control: string;
  name: 'qty' | 'due';
  /** A text the field accepts, and its value. */
  typed: string;
  value: number | IsoDate;
  /** A text the field does not accept, and the empty value its commit sends. */
  rejected: string;
  empty: undefined | null;
  /** The server value of the field, and its text. */
  theirs: number | IsoDate;
  theirsText: string;
  input: () => HTMLInputElement;
}

const NUMBER: ControlCase = {
  control: 'NumberInput',
  name: 'qty',
  typed: '42',
  value: 42,
  rejected: '150',
  empty: undefined,
  theirs: 20,
  theirsText: '20',
  input: () => screen.getByRole('spinbutton', { name: 'Quantity' }),
};
const DATE: ControlCase = {
  control: 'DatePicker',
  name: 'due',
  typed: '03/15/2026',
  value: '2026-03-15',
  rejected: '99/99/2026',
  empty: null,
  theirs: '2026-02-20',
  theirsText: '02/20/2026',
  input: () => screen.getByRole('textbox', { name: 'Due date' }),
};

const sides = (c: OpenRebaseConflict) => ({ path: c.path, base: c.base, mine: c.mine, theirs: c.theirs });
const conflicts = () => rebase.conflicts.map(sides);
const applied = () => rebase.applied.map((entry) => entry.path);
const update = (incoming: Order) => act(() => rebase.rebase(incoming));

describe.each([NUMBER, DATE])('$control in a Field under ValidationProvider onDraft={rebase.reportDraft}', (field) => {
  const { name, typed, value, rejected, empty, theirs, theirsText, input } = field;
  const incoming: Order = { ...SAVED, [name]: theirs };

  async function type(text: string) {
    await userEvent.clear(input());
    await userEvent.type(input(), text);
    expect(input()).toHaveFocus();
  }
  /** `blur`, not Tab: a Tab in DatePicker goes to its own button. */
  const leave = () => act(() => input().blur());

  it('a draft, an update of its field, a different commit: a conflict (base, mine, theirs)', async () => {
    render(<Host withDraft />);
    await type(typed);
    update(incoming);
    // The update is applied under the text being typed, which stays.
    expect(applied()).toEqual([name]);
    expect(form.values[name]).toBe(theirs);
    expect(input()).toHaveValue(typed);
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs }]);
    expect(applied()).toEqual([]);
    act(() => rebase.acceptTheirs(name));
    expect(form.values[name]).toBe(theirs);
    expect(input()).toHaveValue(theirsText);
    expect(conflicts()).toEqual([]);
  });

  it('a draft not accepted after an update: a conflict with the empty value', async () => {
    render(<Host withDraft />);
    await type(rejected);
    update(incoming);
    leave();
    expect(input()).toHaveValue(rejected);
    expect(form.values[name]).toBe(empty);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: empty, theirs }]);
  });

  it('a draft committed to the server value: no conflict', async () => {
    render(<Host withDraft />);
    await type(theirsText);
    update(incoming);
    leave();
    expect(form.values[name]).toBe(theirs);
    expect(form.isDirty).toBe(false);
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual([name]);
  });

  it('an update during an IME composition: a conflict', () => {
    render(<Host withDraft />);
    act(() => input().focus());
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: typed } });
    update(incoming);
    fireEvent.compositionEnd(input());
    expect(input()).toHaveValue(typed);
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs }]);
  });

  it('no draft reports: today’s behaviour, the commit replaces the server value with no conflict', async () => {
    render(<Host withDraft={false} />);
    await type(typed);
    update(incoming);
    expect(input()).toHaveValue(typed);
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([]);
  });
});
