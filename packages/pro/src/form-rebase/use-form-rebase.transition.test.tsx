// A value the form has queued but React has not rendered yet (a `setValue` in `startTransition`) when a server update
// is applied (#1092): the merge reads the form's latest state, so the value is kept and the overwrite of the server
// value is a conflict. It is never replaced by the server value in silence.
import { StrictMode, startTransition } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Field, NumberInput, ValidationProvider, useObjectPageForm, type UseObjectPageFormReturn } from '@formrail/core';
import { useFormRebase } from './use-form-rebase';
import type { OpenRebaseConflict, UseFormRebaseReturn } from './types';
import { SAVED as RHF_SAVED, setupInvoiceForm as setupRhf } from '../../test/rhf-harness';
import { SAVED as TANSTACK_SAVED, setupInvoiceForm as setupTanStack } from '../../test/tanstack-harness';

interface Line {
  id: string;
  qty: number;
}
interface Order {
  qty: number | null | undefined;
  notes: string;
  meta: { owner: string; ref: string };
  lines: Line[];
}

const SAVED: Order = { qty: 10, notes: '', meta: { owner: 'Ada', ref: 'R1' }, lines: [{ id: 'a', qty: 1 }, { id: 'b', qty: 2 }] };

let form!: UseObjectPageFormReturn<Order>;
let rebase!: UseFormRebaseReturn<Order>;
let seen: Order[] = [];

const sides = (c: OpenRebaseConflict | undefined) => c && { path: c.path, base: c.base, mine: c.mine, theirs: c.theirs };
const conflicts = () => rebase.conflicts.map(sides);
const applied = () => rebase.applied.map((entry) => entry.path);
const NO_ERRORS = {};

function Host({ withDraft, control }: { withDraft: boolean; control: boolean }) {
  form = useObjectPageForm<Order>({ baseline: SAVED });
  rebase = useFormRebase(form, { arrayIdKeys: { lines: 'id' } });
  seen.push(form.values);
  if (!control) return null;
  return (
    <ValidationProvider fieldErrors={NO_ERRORS} onDraft={withDraft ? rebase.reportDraft : undefined}>
      <Field label="Quantity" name="qty">
        <NumberInput
          locale="en-US"
          value={form.values.qty ?? undefined}
          // The parent applies the change in a transition: the form queues it, React renders it later.
          onValueChange={(next) => startTransition(() => form.setValue('qty', next))}
        />
      </Field>
    </ValidationProvider>
  );
}

function mount({ withDraft = false, control = false, strict = false } = {}) {
  seen = [];
  const node = <Host withDraft={withDraft} control={control} />;
  return render(strict ? <StrictMode>{node}</StrictMode> : node);
}

/** A change made in a transition, and a server update applied before the transition is rendered. */
const raceWith = (change: () => void, incoming: Order) =>
  act(() => {
    startTransition(change);
    rebase.rebase(incoming);
  });

describe('useFormRebase: a value queued in a transition when an update comes', () => {
  it.each([
    ['', false],
    [' (under StrictMode)', true],
  ])('a setValue still in its transition, then an update of the field: a conflict, the value kept%s', (_, strict) => {
    mount({ strict });
    raceWith(() => form.setValue('qty', 42), { ...SAVED, qty: 20 });
    expect(form.values.qty).toBe(42);
    expect(form.baseline.qty).toBe(20);
    expect(conflicts()).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(applied()).toEqual([]);
    // No render ever showed the server value in the field.
    expect(seen.map((values) => values.qty)).not.toContain(20);
  });

  it('a setValue still in its transition and an update of another field: both kept, no conflict', () => {
    mount();
    raceWith(() => form.setValue('qty', 42), { ...SAVED, notes: 'from the server' });
    expect(form.values).toEqual({ ...SAVED, qty: 42, notes: 'from the server' });
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual(['notes']);
    expect(form.isDirty).toBe(true);
  });

  it('a nested value still in its transition: the sibling the server changed is applied, the value kept', () => {
    mount();
    raceWith(() => form.setValue('meta', { ...form.values.meta, owner: 'Grace' }), { ...SAVED, meta: { owner: 'Ada', ref: 'R2' } });
    expect(form.values.meta).toEqual({ owner: 'Grace', ref: 'R2' });
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual(['meta.ref']);
  });

  it('a setValue equal to the server value, still in its transition: no conflict', () => {
    mount();
    raceWith(() => form.setValue('qty', 20), { ...SAVED, qty: 20 });
    expect(form.values.qty).toBe(20);
    expect(conflicts()).toEqual([]);
  });

  it('a discard still in its transition, then an update: the update on the discarded form, no conflict', () => {
    mount();
    act(() => form.setValue('qty', 42));
    raceWith(() => form.reset(), { ...SAVED, qty: 20 });
    expect(form.values).toBe(form.baseline);
    expect(form.values.qty).toBe(20);
    expect(conflicts()).toEqual([]);
  });

  it('a hydration still in its transition, then an update: merged on the hydrated record, no conflict', () => {
    mount();
    const hydrated: Order = { ...SAVED, notes: 'hydrated', qty: 11 };
    raceWith(() => form.reset(hydrated), { ...hydrated, qty: 20 });
    expect(form.values.qty).toBe(20);
    expect(form.values.notes).toBe('hydrated');
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual(['qty']);
  });

  it('a value still in its transition that resolves an open conflict: the conflict closes', () => {
    mount();
    act(() => form.setValue('qty', 42));
    act(() => rebase.rebase({ ...SAVED, qty: 20 }));
    expect(conflicts()).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    raceWith(() => form.setValue('qty', 20), { ...SAVED, qty: 20, notes: 'later' });
    expect(form.values).toEqual({ ...SAVED, qty: 20, notes: 'later' });
    expect(conflicts()).toEqual([]);
  });

  it('with draft reports: a commit still in its transition, then an update of the field: a conflict', () => {
    mount();
    act(() => rebase.reportDraft('qty', 'start'));
    raceWith(() => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
    }, { ...SAVED, qty: 20 });
    expect(form.values.qty).toBe(42);
    expect(conflicts()).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(applied()).toEqual([]);
    // The commit has landed: a later change by code is not compared.
    act(() => rebase.keepMine('qty'));
    act(() => form.setValue('qty', 43));
    expect(conflicts()).toEqual([]);
  });

  it('with draft reports: an update during the draft, then a commit still in its transition and a second update elsewhere: a conflict', () => {
    mount();
    act(() => rebase.reportDraft('qty', 'start'));
    act(() => rebase.rebase({ ...SAVED, qty: 20 }));
    expect(applied()).toEqual(['qty']);
    raceWith(() => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
    }, { ...SAVED, qty: 20, notes: 'later' });
    expect(form.values).toEqual({ ...SAVED, qty: 42, notes: 'later' });
    expect(conflicts()).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(applied()).toEqual(['notes']);
  });

  it('with draft reports: a commit equal to the server value, still in its transition: no conflict, nothing left watching', () => {
    mount();
    act(() => rebase.reportDraft('qty', 'start'));
    raceWith(() => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 30);
    }, { ...SAVED, qty: 30 });
    expect(form.values.qty).toBe(30);
    expect(conflicts()).toEqual([]);
    // The commit landed with the update: a later change by code is a plain edit, not compared with the server value.
    act(() => form.setValue('qty', 55));
    expect(conflicts()).toEqual([]);
  });

  it('with draft reports: a hydration still in its transition, then an update: the watch takes the hydrated value as base', () => {
    mount();
    act(() => rebase.reportDraft('qty', 'start'));
    const hydrated: Order = { ...SAVED, qty: 11 };
    raceWith(() => form.reset(hydrated), { ...hydrated, qty: 20 });
    expect(applied()).toEqual(['qty']);
    act(() => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
    });
    expect(conflicts()).toEqual([{ path: 'qty', base: 11, mine: 42, theirs: 20 }]);
  });

  it('with draft reports: a hydration still in its transition to the very record of the update: a rehydration, the watch ends', () => {
    mount();
    act(() => rebase.reportDraft('qty', 'start'));
    act(() => rebase.rebase({ ...SAVED, qty: 20 }));
    expect(applied()).toEqual(['qty']);
    const hydrated: Order = { ...SAVED, qty: 30 };
    raceWith(() => form.reset(hydrated), hydrated);
    expect(form.values).toBe(hydrated);
    expect(applied()).toEqual([]);
    act(() => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
    });
    expect(conflicts()).toEqual([]);
  });

  it('with draft reports: a row removed in the transition that commits in it: no conflict, nothing throws', () => {
    mount();
    act(() => rebase.reportDraft('lines.0.qty', 'start'));
    act(() => rebase.rebase({ ...SAVED, lines: [{ id: 'a', qty: 5 }, SAVED.lines[1]!] }));
    expect(applied()).toEqual(['lines.0.qty']);
    raceWith(() => {
      rebase.reportDraft('lines.0.qty', 'commit');
      form.setValue('lines', [form.values.lines[1]!]);
    }, { ...SAVED, lines: [{ id: 'a', qty: 5 }, SAVED.lines[1]!], notes: 'later' });
    expect(form.values.lines).toEqual([{ id: 'b', qty: 2 }]);
    expect(form.values.notes).toBe('later');
    expect(conflicts()).toEqual([]);
  });
});

// `acceptTheirs` and `acceptAllTheirs` write a patch: it is built on the form's latest state, so a change still queued in
// a transition under the same top-level key (a sibling of the accepted field), or a hydration still queued, is kept.
describe('useFormRebase: acceptTheirs with a change still in its transition', () => {
  type Tagged = Order & { tag?: string };
  const TAGGED: Tagged = { ...SAVED, tag: 'x' };

  /** A conflict on `meta.ref`: base R1, mine R-mine, theirs R2. */
  function conflictOnRef() {
    mount();
    act(() => form.setValue('meta', { ...form.values.meta, ref: 'R-mine' }));
    act(() => rebase.rebase({ ...SAVED, meta: { owner: 'Ada', ref: 'R2' } }));
    expect(conflicts()).toEqual([{ path: 'meta.ref', base: 'R1', mine: 'R-mine', theirs: 'R2' }]);
  }

  it.each([
    ['acceptTheirs', () => rebase.acceptTheirs('meta.ref')],
    ['acceptAllTheirs', () => rebase.acceptAllTheirs()],
  ])('%s, with a sibling of the field still in its transition: the server value taken, the sibling kept', (_, accept) => {
    conflictOnRef();
    act(() => {
      startTransition(() => form.setValue('meta', { ...form.getLatest().values.meta, owner: 'Grace' }));
      accept();
    });
    expect(form.values.meta).toEqual({ owner: 'Grace', ref: 'R2' });
    expect(conflicts()).toEqual([]);
  });

  it('acceptTheirs, with another field still in its transition: both kept', () => {
    conflictOnRef();
    act(() => {
      startTransition(() => form.setValue('notes', 'typed'));
      rebase.acceptTheirs('meta.ref');
    });
    expect(form.values).toEqual({ ...SAVED, notes: 'typed', meta: { owner: 'Ada', ref: 'R2' } });
    expect(conflicts()).toEqual([]);
  });

  it('acceptTheirs of an item the user removed, with a hydration and a removal still in their transition: put back where the latest record has it', () => {
    mount();
    const [a, b] = SAVED.lines as [Line, Line];
    const c: Line = { id: 'c', qty: 3 };
    act(() => form.reset({ ...SAVED, lines: [a, b, c] }));
    act(() => form.setValue('lines', [a, c]));
    act(() => rebase.rebase({ ...SAVED, lines: [a, { id: 'b', qty: 9 }, c] }));
    const [conflict] = rebase.conflicts;
    expect(conflict && { mine: conflict.mine, theirs: conflict.theirs }).toEqual({ mine: undefined, theirs: { id: 'b', qty: 9 } });
    act(() => {
      startTransition(() => {
        form.reset({ ...SAVED, lines: [c, b, a] });
        form.setValue('lines', [c, a]);
      });
      rebase.acceptTheirs(conflict!.path);
    });
    // After its predecessor in the latest record (`c`), not in the record of the update (`a`).
    expect(form.values.lines).toEqual([c, { id: 'b', qty: 9 }, a]);
  });

  /** A conflict on a top-level key the server removed (base x, mine y, theirs missing), and `qty` applied. */
  function conflictOnRemovedKey() {
    mount();
    act(() => form.reset(TAGGED));
    act(() => form.setValues({ tag: 'y' } as Partial<Order>));
    act(() => rebase.rebase({ ...SAVED, qty: 20 }));
    expect(conflicts().map((c) => c?.path)).toEqual(['tag']);
    expect(applied()).toEqual(['qty']);
  }

  it('acceptTheirs of a key the server removed, with another field still in its transition: the key goes, the field kept', () => {
    conflictOnRemovedKey();
    act(() => {
      startTransition(() => form.setValue('notes', 'typed'));
      rebase.acceptTheirs('tag');
    });
    expect(form.values).toEqual({ ...SAVED, qty: 20, notes: 'typed' });
    expect('tag' in form.values).toBe(false);
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual(['qty']);
  });

  it('acceptTheirs of the whole record, with a hydration still in its transition: the discard leaves the hydration alone and the update closed', () => {
    // A class instance is not merged key by key: the conflict is on the whole record.
    class ServerOrder {}
    mount();
    act(() => form.setValue('notes', 'mine'));
    act(() => rebase.rebase(Object.assign(new ServerOrder(), { ...SAVED, notes: 'server' }) as Order));
    expect(conflicts().map((c) => c?.path)).toEqual(['']);
    const hydrated: Order = { ...SAVED, qty: 77 };
    act(() => {
      startTransition(() => form.reset(hydrated));
      rebase.acceptTheirs('');
    });
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual([]);
    expect(form.baseline).toBe(hydrated);
  });

  it('acceptTheirs of a key the server removed, with a hydration still in its transition: the hydration kept', () => {
    conflictOnRemovedKey();
    const hydrated: Order = { ...SAVED, notes: 'hydrated' };
    act(() => {
      startTransition(() => form.reset(hydrated));
      rebase.acceptTheirs('tag');
    });
    expect(form.baseline).toBe(hydrated);
    expect(form.values).toEqual(hydrated);
    expect(form.isDirty).toBe(false);
    expect(conflicts()).toEqual([]);
    // A hydration, as when it renders before the click: the list of the update's changes goes with the update.
    expect(applied()).toEqual([]);
  });
});

describe('useFormRebase: NumberInput in a Field, onValueChange applied in a transition', () => {
  it.each([
    ['with onDraft', true],
    ['without onDraft', false],
  ])('%s: Tab commits, an update comes before the transition is rendered: a conflict, the typed value kept', async (_, withDraft) => {
    mount({ withDraft, control: true });
    const user = userEvent.setup();
    const input = screen.getByRole('spinbutton', { name: 'Quantity' });
    await user.clear(input);
    await user.type(input, '42');
    act(() => {
      input.blur(); // the control commits: `onValueChange(42)` starts the transition
      rebase.rebase({ ...SAVED, qty: 20 });
    });
    expect(form.values.qty).toBe(42);
    expect(conflicts()).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect((input as HTMLInputElement).value).toBe('42');
    expect(seen.map((values) => values.qty)).not.toContain(20);
  });
});

// The bindings of React Hook Form and TanStack Form give no `getLatest`: their stores are synchronous, so a change made
// in a transition is in `values` before the hook applies the update.
describe('useFormRebase: the React Hook Form and TanStack Form bindings, a change made in a transition', () => {
  const theirs = { ...RHF_SAVED, amount: '200' };

  it('React Hook Form: setValue in a transition, then an update of the field: a conflict, the value kept', () => {
    const view = setupRhf();
    act(() => {
      startTransition(() => view.current().form.setValue('amount', '150'));
      view.current().rebase.rebase(theirs);
    });
    const { binding, rebase: r } = view.current();
    expect(binding.values.amount).toBe('150');
    expect(r.conflicts.map(sides)).toEqual([{ path: 'amount', base: '100', mine: '150', theirs: '200' }]);
    expect(view.input('Amount').value).toBe('150');
    view.unmount();
  });

  it('TanStack Form: setFieldValue in a transition, then an update of the field: a conflict, the value kept', () => {
    const view = setupTanStack();
    act(() => {
      startTransition(() => view.current().form.setFieldValue('amount', '150'));
      view.current().rebase.rebase({ ...TANSTACK_SAVED, amount: '200' });
    });
    const { binding, rebase: r } = view.current();
    expect(binding.values.amount).toBe('150');
    expect(r.conflicts.map(sides)).toEqual([{ path: 'amount', base: '100', mine: '150', theirs: '200' }]);
    view.unmount();
  });
});
