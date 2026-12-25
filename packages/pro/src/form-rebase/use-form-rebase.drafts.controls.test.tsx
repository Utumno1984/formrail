// The draft reports of real controls (#1092): `NumberInput` and `DatePicker` in a `Field` with a `name`, under
// `ValidationProvider onDraft={rebase.reportDraft}`. The same cases as the direct calls of
// `use-form-rebase.drafts.test.tsx`, driven by typing, a composition and a focus loss.
import { Activity } from 'react';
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

/** `panel`: the Fields inside an `<Activity>` (`'hidden'` keeps their state) or not rendered at all (`'unmounted'`). */
/** `keyed`: each Field takes `form.resetCount` in its key. */
/** `refuseEmpty`: the parent ignores the empty value of a text that was not accepted (`(v) => v != null && set(v)`). */
function Host({
  withDraft,
  panel = 'visible',
  refuseEmpty = false,
  keyed = false,
}: {
  withDraft: boolean;
  panel?: 'visible' | 'hidden' | 'unmounted';
  refuseEmpty?: boolean;
  keyed?: boolean;
}) {
  form = useObjectPageForm<Order>({ baseline: SAVED });
  rebase = useFormRebase(form);
  return (
    <ValidationProvider fieldErrors={NO_ERRORS} onDraft={withDraft ? rebase.reportDraft : undefined}>
      {panel !== 'unmounted' && (
        <Activity mode={panel}>
          <Field key={keyed ? `qty-${form.resetCount}` : 'qty'} label="Quantity" name="qty">
            <NumberInput locale="en-US" max={100} value={form.values.qty} onValueChange={(qty) => (qty !== undefined || !refuseEmpty) && form.setValue('qty', qty)} />
          </Field>
          <Field key={keyed ? `due-${form.resetCount}` : 'due'} label="Due date" name="due">
            <DatePicker locale="en-US" value={form.values.due} onValueChange={(due) => (due !== null || !refuseEmpty) && form.setValue('due', due)} />
          </Field>
        </Activity>
      )}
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

  it('an update, then the panel hidden and shown with Activity: the kept draft is still watched, a conflict', async () => {
    const { rerender } = render(<Host withDraft />);
    await type(typed);
    update(incoming);
    rerender(<Host withDraft panel="hidden" />);
    rerender(<Host withDraft panel="visible" />);
    expect(input()).toHaveValue(typed);
    act(() => input().focus());
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs }]);
    expect(applied()).toEqual([]);
  });

  it('an update while the panel is hidden by Activity, with a draft kept: a conflict when shown and left', async () => {
    const { rerender } = render(<Host withDraft />);
    await type(typed);
    rerender(<Host withDraft panel="hidden" />);
    update(incoming);
    expect(applied()).toEqual([name]);
    rerender(<Host withDraft panel="visible" />);
    expect(input()).toHaveValue(typed);
    act(() => input().focus());
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs }]);
    expect(applied()).toEqual([]);
  });

  it.each(['before', 'after'])('the panel hidden by Activity with the focus in the field, an update %s the hiding: a conflict as the browser blurs it', async (when) => {
    const { rerender } = render(<Host withDraft />);
    await type(typed);
    if (when === 'before') update(incoming);
    const element = input();
    rerender(<Host withDraft panel="hidden" />);
    if (when === 'after') update(incoming);
    // The browsers fire it after the hiding; jsdom fires nothing.
    fireEvent.blur(element);
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs }]);
    expect(applied()).toEqual([]);
    // Shown again: no draft any more, and once the user has decided a new one is not compared with that update.
    act(() => rebase.keepMine(name));
    rerender(<Host withDraft panel="visible" />);
    expect(input()).toHaveValue(typed);
    await type(name === 'qty' ? '43' : '03/16/2026');
    leave();
    expect(conflicts()).toEqual([]);
  });

  /** The focused node leaves the document and comes back (a row that moves): the focus goes to the body, with no `blur`. */
  function loseFocusSilently(element: HTMLInputElement) {
    const { parentNode, nextSibling } = element;
    element.remove();
    parentNode!.insertBefore(element, nextSibling);
    expect(document.body).toHaveFocus();
  }

  it.each(['before', 'after', 'with'])(
    'hidden and the focus lost with no blur, an update %s: shown again, a conflict without going back in the field',
    async (when) => {
      const { rerender } = render(<Host withDraft />);
      await type(typed);
      if (when === 'before') update(incoming);
      const element = input();
      rerender(<Host withDraft panel="hidden" />);
      loseFocusSilently(element);
      if (when === 'after') update(incoming);
      expect(conflicts()).toEqual([]);
      // `with`: the update and the panel shown again in one render.
      act(() => {
        if (when === 'with') rebase.rebase(incoming);
        rerender(<Host withDraft panel="visible" />);
      });
      expect(input()).toHaveValue(typed);
      expect(form.values[name]).toBe(value);
      expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs }]);
      expect(applied()).toEqual([]);
      act(() => input().focus());
      leave();
      expect(conflicts()).toHaveLength(1);
    },
  );

  it('hidden and the focus lost with no blur, the text not accepted: shown again, a conflict with the empty value', async () => {
    const { rerender } = render(<Host withDraft />);
    await type(rejected);
    const element = input();
    rerender(<Host withDraft panel="hidden" />);
    loseFocusSilently(element);
    update(incoming);
    rerender(<Host withDraft panel="visible" />);
    expect(input()).toHaveValue(rejected);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: empty, theirs }]);
  });

  // The form changes with no update of the server while the panel is hidden, the text not committed. The reports do not tell
  // it from an update, so without the key the text is committed over it: the documented limit.
  describe.each([false, true])('hidden and the focus lost with no blur, then the form changed (keyed by resetCount: %s)', (keyed) => {
    async function hideAndChange(change: () => void) {
      const { rerender } = render(<Host withDraft keyed={keyed} />);
      await type(typed);
      const element = input();
      rerender(<Host withDraft keyed={keyed} panel="hidden" />);
      loseFocusSilently(element);
      act(change);
      rerender(<Host withDraft keyed={keyed} panel="visible" />);
      expect(conflicts()).toEqual([]);
    }

    it(`another record: ${keyed ? 'its value' : 'the text, with no conflict'}`, async () => {
      await hideAndChange(() => form.reset({ ...SAVED, [name]: theirs }));
      expect(form.values[name]).toBe(keyed ? theirs : value);
      expect(form.isDirty).toBe(!keyed);
      expect(input()).toHaveValue(keyed ? theirsText : typed);
    });

    it(`a discard: ${keyed ? 'the saved value' : 'the text'}`, async () => {
      await hideAndChange(() => form.reset());
      expect(form.values[name]).toBe(keyed ? SAVED[name] : value);
      expect(form.isDirty).toBe(!keyed);
      expect(input()).toHaveValue(keyed ? (name === 'qty' ? '10' : '01/10/2026') : typed);
    });

    it('a value emptied by the app, which is no reset: the text', async () => {
      await hideAndChange(() => form.setValue(name, empty));
      expect(form.values[name]).toBe(value);
      expect(input()).toHaveValue(typed);
    });
  });

  it('no draft reports, hidden and the focus lost with no blur, an update: the server value shows, the text is dropped', async () => {
    const { rerender } = render(<Host withDraft={false} />);
    await type(typed);
    const element = input();
    rerender(<Host withDraft={false} panel="hidden" />);
    loseFocusSilently(element);
    update(incoming);
    rerender(<Host withDraft={false} panel="visible" />);
    expect(input()).toHaveValue(theirsText);
    expect(form.values[name]).toBe(theirs);
    expect(form.isDirty).toBe(false);
    expect(applied()).toEqual([name]);
    expect(conflicts()).toEqual([]);
  });

  it('a refused text whose empty value the form holds, then the server empties the field too: both agree, the text stays, the next commit is no conflict', async () => {
    render(<Host withDraft />);
    await type(rejected);
    leave();
    update({ ...SAVED, [name]: empty });
    expect(conflicts()).toEqual([]);
    expect(input()).toHaveValue(rejected);
    await type(typed);
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([]);
  });

  it('hidden and shown twice, an update each time: one conflict, base the value before the first one', async () => {
    const { rerender } = render(<Host withDraft />);
    await type(typed);
    update(incoming);
    rerender(<Host withDraft panel="hidden" />);
    rerender(<Host withDraft panel="visible" />);
    rerender(<Host withDraft panel="hidden" />);
    const later = name === 'qty' ? 30 : '2026-02-25';
    update({ ...SAVED, [name]: later });
    rerender(<Host withDraft panel="visible" />);
    act(() => input().focus());
    leave();
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs: later }]);
  });

  it('a draft lost by an unmount: the field mounted again shows the server value, and a new edit is no conflict', async () => {
    const { rerender } = render(<Host withDraft />);
    await type(typed);
    update(incoming);
    rerender(<Host withDraft panel="unmounted" />);
    rerender(<Host withDraft panel="visible" />);
    expect(input()).toHaveValue(theirsText);
    await type(typed);
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([]);
  });

  it.each(['before', 'after'])('the server empties the field %s a refused text is left, which stays on screen: the next commit is a conflict', async (when) => {
    render(<Host withDraft refuseEmpty />);
    await type(rejected);
    if (when === 'after') leave();
    update({ ...SAVED, [name]: empty });
    if (when === 'before') leave();
    // Nothing on screen tells that the server emptied the field.
    expect(form.values[name]).toBe(empty);
    expect(input()).toHaveValue(rejected);
    await type(typed);
    leave();
    expect(form.values[name]).toBe(value);
    expect(conflicts()).toEqual([{ path: name, base: SAVED[name], mine: value, theirs: empty }]);
    expect(applied()).toEqual([]);
  });

  it('a commit the parent never applies, an update that the field then shows, a new edit: a conflict (the reports do not tell)', async () => {
    render(<Host withDraft refuseEmpty />);
    await type(rejected);
    leave();
    expect(form.values[name]).toBe(SAVED[name]);
    update(incoming);
    // The value changed to something other than the empty one: the kept text goes, the user sees the server value.
    expect(input()).toHaveValue(theirsText);
    await type(typed);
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
