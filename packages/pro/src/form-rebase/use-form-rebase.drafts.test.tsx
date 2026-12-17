// A text being typed and a server update of the same field (#1092): `reportDraft` tells `useFormRebase` that a
// control which commits on blur has a draft, so the overwrite of a newer server value becomes a conflict. Here the
// reports are made directly, as a control outside a Field makes them, and the committed value is set as the control's
// change callback sets it.
import { Profiler, StrictMode, startTransition, type ReactNode } from 'react';
import { act, render } from '@testing-library/react';
import { useObjectPageForm, type UseObjectPageFormReturn } from '@formrail/core';
import { useFormRebase } from './use-form-rebase';
import { resolveDraftPath } from './draft-watch';
import type { OpenRebaseConflict, UseFormRebaseOptions, UseFormRebaseReturn } from './types';

interface Line {
  id?: string;
  name: string;
  qty: number;
}
interface Order {
  qty: number | string | null | undefined;
  notes: string;
  lines: Line[];
  code?: string;
  range?: { from: string; to: string };
}

const LINES: Line[] = [
  { id: 'a', name: 'Chair', qty: 1 },
  { id: 'b', name: 'Desk', qty: 2 },
];
const SAVED: Order = { qty: 10, notes: '', lines: LINES };
const BY_ID: UseFormRebaseOptions<Order> = { arrayIdKeys: { lines: 'id' } };

let form!: UseObjectPageFormReturn<Order>;
let rebase!: UseFormRebaseReturn<Order>;
let renders = 0;

function Host({ baseline, options }: { baseline: Order; options: UseFormRebaseOptions<Order> }) {
  form = useObjectPageForm<Order>({ baseline });
  rebase = useFormRebase(form, options);
  return null;
}

function mount(baseline: Order = SAVED, options: UseFormRebaseOptions<Order> = BY_ID, wrap: (node: ReactNode) => ReactNode = (n) => n) {
  renders = 0;
  return render(
    <>
      {wrap(
        <Profiler id="host" onRender={() => (renders += 1)}>
          <Host baseline={baseline} options={options} />
        </Profiler>,
      )}
    </>,
  );
}

const report = (path: string, event: 'start' | 'resume' | 'commit' | 'cancel') => act(() => rebase.reportDraft(path, event));
const update = (incoming: Order) => act(() => rebase.rebase(incoming));
const set = (value: Order['qty']) => act(() => form.setValue('qty', value));
/** The control commits `value`: `'commit'` just before its change callback, in the same event. */
const commit = (value: Order['qty'], path = 'qty') =>
  act(() => {
    rebase.reportDraft(path, 'commit');
    form.setValue('qty', value);
  });
const conflicts = () => rebase.conflicts.map((c) => c.path);
const applied = () => rebase.applied.map((entry) => entry.path);
const sides = (c: OpenRebaseConflict | undefined) => c && { path: c.path, base: c.base, mine: c.mine, theirs: c.theirs };
const withLine = (index: number, patch: Partial<Line>, lines: Line[] = form.values.lines) =>
  lines.map((line, i) => (i === index ? { ...line, ...patch } : line));

/** `saved` without the key `name`: the server removed the field. */
function without(saved: Order, name: keyof Order): Order {
  const incoming: Partial<Order> = { ...saved };
  delete incoming[name];
  return incoming as Order;
}

/** A save whose handler settles when the test says so. */
function startSave() {
  let settle!: (ok: boolean) => void;
  let sent: Order | undefined;
  let done!: Promise<boolean>;
  act(() => {
    done = form.save(
      (values) =>
        new Promise<void>((resolve, reject) => {
          sent = values;
          settle = (ok) => (ok ? resolve() : reject(new Error('refused')));
        }),
    );
  });
  return {
    sent: () => sent,
    settle: async (ok = true) => {
      await act(async () => {
        settle(ok);
        await done;
      });
    },
  };
}

describe('useFormRebase: reportDraft called directly', () => {
  it('a draft, an update of its field, a different commit: a conflict (base, mine, theirs)', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    // Announced at once, while the user is still typing; no conflict yet.
    expect(applied()).toEqual(['qty']);
    expect(conflicts()).toEqual([]);
    expect(form.values.qty).toBe(20);
    commit(42);
    expect(form.values.qty).toBe(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(rebase.conflicts[0]).toMatchObject({ baseMissing: false, mineMissing: false, theirsMissing: false, label: 'Qty' });
    // A field is a conflict or an applied change, never both.
    expect(applied()).toEqual([]);
  });

  it('the same under StrictMode', () => {
    mount(SAVED, BY_ID, (node) => <StrictMode>{node}</StrictMode>);
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('a draft not accepted after an update: a conflict with the empty value', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit(undefined);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: undefined, theirs: 20 }]);
    expect(rebase.conflicts[0]?.mineMissing).toBe(false);
  });

  it('a draft committed to the server value: no conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    // The control holds 20 already: it reports `'cancel'` and calls nothing.
    report('qty', 'cancel');
    expect(conflicts()).toEqual([]);
    set(55);
    expect(conflicts()).toEqual([]);
    expect(form.values.qty).toBe(55);
  });

  it('a commit back to the value before the update: a conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit(10);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 10, theirs: 20 }]);
  });

  it('a commit equal by isEqual: no conflict', () => {
    mount(SAVED, { ...BY_ID, isEqual: (a, b, path) => (path === 'qty' ? String(a) === String(b) : undefined) });
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit('20');
    expect(form.values.qty).toBe('20');
    expect(conflicts()).toEqual([]);
    // No conflict was opened at all: the update stays an applied change.
    expect(applied()).toEqual(['qty']);
    // The watch is over: a later change by code is not compared.
    set(55);
    expect(conflicts()).toEqual([]);
  });

  it('a commit applied in a transition: still a conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'commit');
    // Renders come before the committed value lands: they do not end the watch.
    act(() => form.setValue('notes', 'a render before the value lands'));
    expect(conflicts()).toEqual([]);
    act(() => startTransition(() => form.setValue('qty', 42)));
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('an update between a commit and its transition: still a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    // The value the update put there is not the committed one.
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual(['qty']);
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('typing again before the transition lands: still a conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'commit');
    report('qty', 'start');
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    // The landing ended the watch: the draft still open commits with nothing to compare.
    act(() => rebase.acceptTheirs('qty'));
    commit(43);
    expect(conflicts()).toEqual([]);
  });

  it('a stray cancel after a commit that has not landed: the commit is still compared', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'commit');
    report('qty', 'cancel');
    report('qty', 'commit');
    set(42);
    expect(conflicts()).toEqual(['qty']);
  });

  it('two updates during one draft: one conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    update({ ...SAVED, qty: 30, notes: 'other' });
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 30 }]);
  });

  it('an update that leaves the field alone keeps the watch', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    update({ ...SAVED, qty: 20, notes: 'other' });
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('an update of another field during a draft: no watch, the commit is the value', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, notes: 'server' });
    commit(42);
    expect(conflicts()).toEqual([]);
    expect(form.values).toEqual({ ...SAVED, notes: 'server', qty: 42 });
  });

  it('a draft committed with no update: no conflict, and nothing is left watching', () => {
    mount();
    report('qty', 'start');
    commit(42);
    update({ ...SAVED, qty: 20 });
    // The value 42 is an edit in the form: the merge decides, as for any edit.
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    act(() => rebase.acceptTheirs('qty'));
    set(55);
    expect(conflicts()).toEqual([]);
  });

  it('a draft on a field the user had edited: the conflict of the merge, once', () => {
    mount();
    set(5);
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 5, theirs: 20 }]);
    commit(42);
    expect(conflicts()).toEqual(['qty']);
    act(() => rebase.keepMine('qty'));
    expect(conflicts()).toEqual([]);
    set(43);
    expect(conflicts()).toEqual([]);
  });

  it.each([
    [
      'a cancel and a new draft',
      () => {
        report('qty', 'cancel');
        report('qty', 'start');
      },
    ],
    [
      'a successful save',
      async () => {
        const save = startSave();
        await save.settle(true);
      },
    ],
    ['a rehydration', () => act(() => form.reset({ ...SAVED, qty: 20, notes: 'hydrated' }))],
    [
      'a discard',
      () => {
        act(() => form.setValue('notes', 'mine'));
        act(() => form.reset());
      },
    ],
  ])('a watch ended by %s: no conflict afterwards', async (_end, end) => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    await end();
    expect(conflicts()).toEqual([]);
    commit(42);
    set(55);
    expect(conflicts()).toEqual([]);
  });

  it('a failed save keeps the watch', async () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    const save = startSave();
    await save.settle(false);
    commit(42);
    expect(conflicts()).toEqual(['qty']);
  });

  it('a watch ended by the conflict it opened: a new draft is not compared', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit(42);
    act(() => rebase.acceptTheirs('qty'));
    expect(form.values.qty).toBe(20);
    report('qty', 'start');
    commit(43);
    expect(conflicts()).toEqual([]);
  });

  describe('an update queued during a save and a draft', () => {
    it('applied while the draft is open: the field is watched', async () => {
      mount();
      report('qty', 'start');
      const save = startSave();
      update({ ...SAVED, qty: 20 });
      expect(rebase.isPending).toBe(true);
      await save.settle(true);
      expect(form.values.qty).toBe(20);
      commit(42);
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    });

    it('a draft committed before it is applied: an edit, merged as such', async () => {
      mount();
      report('qty', 'start');
      const save = startSave();
      update({ ...SAVED, qty: 20 });
      commit(42);
      expect(conflicts()).toEqual([]);
      await save.settle(true);
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    });

    it('a draft cancelled before it is applied: not watched', async () => {
      mount();
      report('qty', 'start');
      const save = startSave();
      update({ ...SAVED, qty: 20 });
      report('qty', 'cancel');
      await save.settle(true);
      set(42);
      expect(conflicts()).toEqual([]);
    });
  });

  describe('a draft in a row', () => {
    const MOVED = (qty: number): Order => ({ ...SAVED, lines: [{ ...LINES[1]!, qty }, LINES[0]!] });

    it('a draft in a row the update moves: the conflict follows the row', () => {
      mount();
      report('lines.1.qty', 'start');
      update(MOVED(5));
      expect(applied()).toEqual(['lines.0.qty']);
      // The Field of the row moved with it: its name is now `lines.0.qty`.
      act(() => {
        rebase.reportDraft('lines.0.qty', 'commit');
        form.setValue('lines', withLine(0, { qty: 9 }));
      });
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 2, mine: 9, theirs: 5 }]);
    });

    it('a commit that resolves to another item (rows keyed by index): no conflict, and the watch is over', () => {
      mount();
      report('lines.1.qty', 'start');
      update(MOVED(5));
      // The control at index 1 now shows the item `a`: its commit goes there.
      act(() => {
        rebase.reportDraft('lines.1.qty', 'commit');
        form.setValue('lines', withLine(1, { qty: 9 }));
      });
      expect(conflicts()).toEqual([]);
      act(() => form.setValue('lines', withLine(0, { qty: 7 })));
      expect(conflicts()).toEqual([]);
      // No draft is left on `b`: a commit reported from its path does nothing.
      act(() => {
        rebase.reportDraft('lines.0.qty', 'commit');
        form.setValue('lines', withLine(0, { qty: 8 }));
      });
      expect(conflicts()).toEqual([]);
    });

    it('a draft ended on another item keeps an earlier commit of its own item', () => {
      mount();
      report('lines.1.qty', 'start');
      update({ ...SAVED, lines: withLine(1, { qty: 5 }, LINES) });
      // A commit whose value has not landed, then the user types again.
      report('lines.1.qty', 'commit');
      report('lines.1.qty', 'start');
      // An update moves the row; the control keyed by index now shows `a` and commits there.
      update({ ...SAVED, lines: [{ ...LINES[1]!, qty: 5 }, LINES[0]!] });
      act(() => {
        rebase.reportDraft('lines.1.qty', 'commit');
        form.setValue('lines', withLine(1, { qty: 3 }));
      });
      expect(conflicts()).toEqual([]);
      // The earlier commit on `b` lands: compared with the server value.
      act(() => form.setValue('lines', withLine(0, { qty: 9 })));
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 2, mine: 9, theirs: 5 }]);
    });

    it('an item with no id: the array is one value, as in the merge', () => {
      const lines = [LINES[0]!, { name: 'Lamp', qty: 3 }];
      const saved = { ...SAVED, lines };
      mount(saved);
      report('lines.1.qty', 'start');
      update({ ...saved, lines: [LINES[0]!, { name: 'Lamp', qty: 4 }] });
      act(() => {
        rebase.reportDraft('lines.1.qty', 'commit');
        form.setValue('lines', withLine(1, { qty: 9 }));
      });
      expect(conflicts()).toEqual(['lines']);
    });

    it('a draft in a row the update removes', () => {
      mount();
      report('lines.1.qty', 'start');
      expect(() => update({ ...SAVED, lines: [LINES[0]!] })).not.toThrow();
      expect(applied()).toEqual(['lines.1']);
      // The row unmounts with its control.
      report('lines.1.qty', 'cancel');
      act(() => form.setValue('lines', [{ ...LINES[1]!, qty: 9 }, ...form.values.lines]));
      expect(conflicts()).toEqual([]);
    });
  });

  it('a watch conflict and a merge conflict: the same API', () => {
    const options: UseFormRebaseOptions<Order> = {
      ...BY_ID,
      labels: { 'lines.qty': 'Quantity' },
      itemLabel: (_path, item) => (item as Line).name,
    };
    const edited = (watch: boolean) => {
      mount(SAVED, options);
      if (watch) {
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: withLine(1, { qty: 5 }, LINES) });
        act(() => {
          rebase.reportDraft('lines.1.qty', 'commit');
          form.setValue('lines', withLine(1, { qty: 9 }));
        });
      } else {
        act(() => form.setValue('lines', withLine(1, { qty: 9 })));
        update({ ...SAVED, lines: withLine(1, { qty: 5 }, LINES) });
      }
      // The user moves the row: `currentPath` and the labels follow it.
      act(() => form.setValue('lines', [form.values.lines[1]!, form.values.lines[0]!]));
      return rebase.conflicts;
    };
    const fromMerge = edited(false);
    const fromWatch = edited(true);
    expect(fromWatch).toEqual(fromMerge);
    expect(fromWatch[0]).toMatchObject({ path: 'lines.1.qty', currentPath: 'lines.0.qty', label: 'Lines > Desk > Quantity' });

    // A later update of the field: one conflict, `theirs` updated, `base` the value it replaced.
    update({ ...SAVED, lines: [LINES[0]!, { ...LINES[1]!, qty: 6 }] });
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 5, mine: 9, theirs: 6 }]);
    act(() => rebase.acceptTheirs('lines.0.qty'));
    expect(form.values.lines.find((line) => line.id === 'b')?.qty).toBe(6);
    expect(conflicts()).toEqual([]);
  });

  it.each(['keepMine', 'acceptAllTheirs'] as const)('a watch conflict and %s', (resolve) => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit(42);
    act(() => (resolve === 'keepMine' ? rebase.keepMine('qty') : rebase.acceptAllTheirs()));
    expect(conflicts()).toEqual([]);
    expect(form.values.qty).toBe(resolve === 'keepMine' ? 42 : 20);
  });

  it('a watch conflict takes its place in the order of the form', () => {
    mount();
    act(() => form.setValue('notes', 'mine'));
    report('qty', 'start');
    update({ ...SAVED, qty: 20, notes: 'server' });
    expect(conflicts()).toEqual(['notes']);
    commit(42);
    expect(conflicts()).toEqual(['qty', 'notes']);
  });

  it('a watch conflict after the existing ones when its field comes later', () => {
    mount();
    act(() => form.setValue('qty', 5));
    report('notes', 'start');
    update({ ...SAVED, qty: 20, notes: 'server' });
    act(() => {
      rebase.reportDraft('notes', 'commit');
      form.setValue('notes', 'mine');
    });
    expect(conflicts()).toEqual(['qty', 'notes']);
  });

  it('a draft left by pressing Save: the documented result', async () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    // The notice shows the update before the user leaves the field.
    expect(applied()).toEqual(['qty']);
    // Pointer: the blur commits, then the click saves (two events).
    commit(42);
    expect(conflicts()).toEqual(['qty']);
    const save = startSave();
    expect(save.sent()?.qty).toBe(42);
    await save.settle(true);
    // The save keeps the user's value, as for any open conflict, and is never blocked.
    expect(form.baseline.qty).toBe(42);
    expect(conflicts()).toEqual([]);
    expect(applied()).toEqual([]);
  });

  it('a draft left by pressing Enter in a form: the commit and the save in one event', async () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    let sent: Order | undefined;
    let done!: Promise<boolean>;
    await act(async () => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
      done = form.save((values) => {
        sent = values;
      });
      await done;
    });
    expect(sent?.qty).toBe(42);
    expect(form.baseline.qty).toBe(42);
    expect(conflicts()).toEqual([]);
  });

  it('a commit the parent does not apply, then a change by code: the documented result', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    // The parent keeps the server value: nothing reaches the form.
    report('qty', 'commit');
    act(() => form.setValue('notes', 'other'));
    expect(conflicts()).toEqual([]);
    // The next change of the field would overwrite the server value at Save: it is compared.
    set(55);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 55, theirs: 20 }]);
  });

  it.each([
    ['null', { ...SAVED, qty: null }],
    ['undefined', { ...SAVED, qty: undefined }],
    ['a key the server removed', without(SAVED, 'qty')],
  ])('a refused text and a server that empties the field, then a change with no draft (a step, a pick): a conflict (%s)', (_case, incoming) => {
    mount();
    report('qty', 'start');
    update(incoming);
    // The control holds an empty value already: `'cancel'`, no callback.
    report('qty', 'cancel');
    expect(conflicts()).toEqual([]);
    expect(form.values.qty).toBe(incoming.qty);
    // The refused text is still on screen: nothing told the user that the server emptied the field.
    set(55);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 55, theirs: incoming.qty }]);
  });

  it('a field saved as null and a text not accepted: as documented', () => {
    mount({ ...SAVED, qty: null });
    // `undefined` (the empty value of a NumberInput) is not `null`: an edit.
    report('qty', 'start');
    commit(undefined);
    expect(form.isDirty).toBe(true);
    update({ ...SAVED, qty: 20 });
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: null, mine: undefined, theirs: 20 }]);
  });

  it('no draft reports: today’s behaviour', () => {
    mount();
    update({ ...SAVED, qty: 20 });
    set(42);
    expect(conflicts()).toEqual([]);
    expect(form.values.qty).toBe(42);
  });

  it('reportDraft alone changes nothing', () => {
    mount();
    update({ ...SAVED, qty: 20, notes: 'server' });
    const before = { renders, values: form.values, isDirty: form.isDirty, applied: rebase.applied, conflicts: rebase.conflicts };
    const reportDraft = rebase.reportDraft;
    for (const event of ['start', 'commit', 'start', 'cancel', 'commit', 'cancel', 'start', 'commit'] as const) report('qty', event);
    report('lines.0.qty', 'start');
    expect(renders).toBe(before.renders);
    expect(form.values).toBe(before.values);
    expect(form.isDirty).toBe(before.isDirty);
    expect(rebase.applied).toBe(before.applied);
    expect(rebase.conflicts).toBe(before.conflicts);
    // Stable identity across renders.
    set(42);
    expect(rebase.reportDraft).toBe(reportDraft);
  });

  it('reportDraft with an unknown path or event: nothing', () => {
    mount();
    const calls: [string, string][] = [
      ['nope.deep', 'start'],
      ['qty.inner', 'start'],
      ['lines.9.qty', 'start'],
      ['lines.x.qty', 'start'],
      ['', 'start'],
      ['qty', 'begin'],
    ];
    const count = renders;
    for (const [path, event] of calls) expect(() => report(path, event as 'start')).not.toThrow();
    expect(() => act(() => rebase.reportDraft(undefined as unknown as string, 'start'))).not.toThrow();
    expect(renders).toBe(count);
    // None of them opened a draft on `qty`.
    update({ ...SAVED, qty: 20 });
    commit(42);
    expect(conflicts()).toEqual([]);
  });
});

describe('useFormRebase: reportDraft, edges', () => {
  it('a landed commit leaves nothing watching: a later update and a change by code', () => {
    mount();
    report('qty', 'start');
    commit(42);
    set(10);
    update({ ...SAVED, qty: 20 });
    set(55);
    expect(conflicts()).toEqual([]);
  });

  it('a watched field whose value is an object: its applied entries go with the conflict', () => {
    const saved = { ...SAVED, range: { from: 'a', to: 'b' } };
    mount(saved);
    report('range', 'start');
    update({ ...saved, range: { from: 'c', to: 'b' } });
    expect(applied()).toEqual(['range.from']);
    act(() => {
      rebase.reportDraft('range', 'commit');
      form.setValue('range', { from: 'x', to: 'y' });
    });
    expect(conflicts()).toEqual(['range']);
    expect(applied()).toEqual([]);
  });

  it('a merge conflict inside a watched object field: that conflict only, never one on the field too', () => {
    const saved = { ...SAVED, range: { from: 'a', to: 'b' } };
    mount(saved);
    act(() => form.setValue('range', { from: 'a', to: 'z' }));
    report('range', 'start');
    update({ ...saved, range: { from: 'a', to: 'q' } });
    expect(conflicts()).toEqual(['range.to']);
    act(() => {
      rebase.reportDraft('range', 'commit');
      form.setValue('range', { from: 'x', to: 'z' });
    });
    expect(conflicts()).toEqual(['range.to']);
  });

  it('a merge conflict above a watched field: that conflict only, never one on the field too', () => {
    const saved = { ...SAVED, range: { from: 'a', to: 'b' } };
    mount(saved);
    act(() => form.setValue('range', { from: 'x', to: 'b' }));
    report('range.to', 'start');
    update(without(saved, 'range'));
    expect(conflicts()).toEqual(['range']);
    act(() => {
      rebase.reportDraft('range.to', 'commit');
      form.setValue('range', { from: 'x', to: 'y' });
    });
    expect(conflicts()).toEqual(['range']);
  });

  it('a watch conflict on a row the user then removes: the labels of the item, as for a merge conflict', () => {
    const options: UseFormRebaseOptions<Order> = { ...BY_ID, itemLabel: (_path, item) => (item as Line).name };
    const removed = (watch: boolean) => {
      mount(SAVED, options);
      if (watch) {
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: withLine(1, { qty: 5 }, LINES) });
        act(() => {
          rebase.reportDraft('lines.1.qty', 'commit');
          form.setValue('lines', withLine(1, { qty: 9 }));
        });
      } else {
        act(() => form.setValue('lines', withLine(1, { qty: 9 })));
        update({ ...SAVED, lines: withLine(1, { qty: 5 }, LINES) });
      }
      act(() => form.setValue('lines', [form.values.lines[0]!]));
      return rebase.conflicts;
    };
    const fromMerge = removed(false);
    const fromWatch = removed(true);
    expect(fromWatch).toEqual(fromMerge);
    expect(fromWatch[0]).toMatchObject({ currentPath: 'lines.1.qty', label: 'Lines > Desk > Qty' });
  });

  it('a watch conflict before a conflict on a key the user removed from the same row', () => {
    mount();
    report('lines.1.qty', 'start');
    const nameless: Partial<Line> = { ...LINES[1]! };
    delete nameless.name;
    act(() => form.setValue('lines', [LINES[0]!, nameless as Line]));
    update({ ...SAVED, lines: withLine(1, { name: 'Standing desk', qty: 5 }, LINES) });
    expect(conflicts()).toEqual(['lines.1.name']);
    act(() => {
      rebase.reportDraft('lines.1.qty', 'commit');
      form.setValue('lines', withLine(1, { qty: 9 }));
    });
    expect(conflicts()).toEqual(['lines.1.qty', 'lines.1.name']);
  });

  it('an unknown event does not end an open draft', () => {
    mount();
    report('qty', 'start');
    expect(() => act(() => rebase.reportDraft('qty', 'end' as 'cancel'))).not.toThrow();
    update({ ...SAVED, qty: 20 });
    commit(42);
    expect(conflicts()).toEqual(['qty']);
  });

  it('a cancel, then a new draft before any render: the old watch does not come back', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    act(() => {
      rebase.reportDraft('qty', 'cancel');
      rebase.reportDraft('qty', 'start');
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
    });
    expect(conflicts()).toEqual([]);
  });

  it('a cancel and a resume (Activity): the same draft, still watched', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'cancel');
    report('qty', 'resume');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('an update between a cancel and a resume: watched', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    update({ ...SAVED, qty: 20 });
    expect(applied()).toEqual(['qty']);
    report('qty', 'resume');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(applied()).toEqual([]);
  });

  it('a cancel, a render, then a new draft: the old watch does not come back', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'cancel');
    act(() => form.setValue('notes', 'other'));
    report('qty', 'start');
    commit(42);
    expect(conflicts()).toEqual([]);
  });

  it('a cancel, then a commit with no new draft (a panel hidden with the focus in the field, which the browser then blurs): a conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'cancel');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(applied()).toEqual([]);
    // The draft is over: shown again, the control reports nothing, and a new one is not compared with the old update.
    act(() => rebase.keepMine('qty'));
    report('qty', 'start');
    commit(43);
    expect(conflicts()).toEqual([]);
  });

  it('a cancel, then another one (a panel hidden with the focus in a field whose text gives the value it has): a new draft is no conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'cancel');
    report('qty', 'cancel');
    report('qty', 'start');
    commit(42);
    expect(conflicts()).toEqual([]);
  });

  it('a cancel, then a commit, with the update between the two: a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    update({ ...SAVED, qty: 20 });
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('a cancel, then a commit the parent applies after an update: a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('a cancel, then a commit that lands, with no update: nothing is left watching', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    commit(42);
    update({ ...SAVED, qty: 42 });
    set(43);
    expect(conflicts()).toEqual([]);
  });

  it('a cancel, then a commit the parent refuses: no draft is hidden any more, and a new one that is cancelled starts afresh', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    report('qty', 'commit');
    // Shown again and typed in: the draft of a control that has just started.
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    commit(42);
    expect(conflicts()).toEqual(['qty']);
  });

  it('a commit after a cancel over an update that emptied the field: once it has landed, nothing is left watching', async () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: undefined });
    report('qty', 'cancel');
    commit(42);
    expect(conflicts()).toEqual(['qty']);
    act(() => rebase.keepMine('qty'));
    await startSave().settle();
    update({ ...SAVED, qty: undefined });
    set(50);
    expect(conflicts()).toEqual([]);
  });

  it('a commit with no draft at all: nothing', () => {
    mount();
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    set(42);
    expect(conflicts()).toEqual([]);
  });

  describe('a write by the app with the same content during a draft', () => {
    const copy = () => act(() => form.setValue('lines', form.values.lines.map((line) => ({ ...line }))));
    const commitRow = (qty: number) =>
      act(() => {
        rebase.reportDraft('lines.0.qty', 'commit');
        form.setValue('lines', withLine(0, { qty }));
      });
    const theirs = withLine(0, { qty: 5 }, LINES);

    it('in rows with no arrayIdKeys: the array is still watched, a conflict', () => {
      mount(SAVED, {});
      report('lines.0.qty', 'start');
      update({ ...SAVED, lines: theirs });
      copy();
      expect(conflicts()).toEqual([]);
      commitRow(42);
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines', base: LINES, mine: withLine(0, { qty: 42 }, LINES), theirs }]);
    });

    it('in a field whose value is an object: still watched, a conflict', () => {
      const saved = { ...SAVED, range: { from: '1', to: '2' } };
      mount(saved);
      report('range', 'start');
      update({ ...saved, range: { from: '1', to: '3' } });
      act(() => form.setValue('range', { from: '1', to: '3' }));
      act(() => {
        rebase.reportDraft('range', 'commit');
        form.setValue('range', { from: '1', to: '9' });
      });
      expect(conflicts()).toEqual(['range']);
    });

    it('with a commit still on its way: it is compared when it lands', () => {
      mount(SAVED, {});
      report('lines.0.qty', 'start');
      report('lines.0.qty', 'commit');
      update({ ...SAVED, lines: theirs });
      copy();
      expect(conflicts()).toEqual([]);
      act(() => form.setValue('lines', withLine(0, { qty: 42 })));
      expect(conflicts()).toEqual(['lines']);
    });

    it('with a commit on its way and the update after the copy: the same', () => {
      mount(SAVED, {});
      report('lines.0.qty', 'start');
      report('lines.0.qty', 'commit');
      copy();
      update({ ...SAVED, lines: theirs });
      act(() => form.setValue('lines', withLine(0, { qty: 42 })));
      expect(conflicts()).toEqual(['lines']);
    });

    it('equal by isEqual only: still watched, a conflict', () => {
      mount(SAVED, { isEqual: (a, b) => String(a) === String(b) });
      report('qty', 'start');
      update({ ...SAVED, qty: 20 });
      set('20');
      expect(conflicts()).toEqual([]);
      commit(42);
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    });

    it('a commit equal by isEqual in a field whose value is an object ends the watch: the next edit is no conflict', () => {
      const saved = { ...SAVED, range: { from: '1', to: '2' } };
      const commitRange = (to: string) =>
        act(() => {
          rebase.reportDraft('range', 'commit');
          form.setValue('range', { from: '1', to });
        });
      mount(saved, { isEqual: (a, b) => (typeof a === 'string' && typeof b === 'string' ? a.trim() === b.trim() : undefined) });
      report('range', 'start');
      update({ ...saved, range: { from: '1', to: '3' } });
      commitRange('3 ');
      expect(applied()).toEqual(['range.to']);
      report('range', 'start');
      commitRange('9');
      expect(conflicts()).toEqual([]);
    });

    it('a commit equal by isEqual ends the watch: the next edit is no conflict', () => {
      mount(SAVED, { isEqual: (a, b) => String(a) === String(b) });
      report('qty', 'start');
      update({ ...SAVED, qty: 20 });
      commit('20');
      report('qty', 'start');
      commit(43);
      expect(conflicts()).toEqual([]);
    });
  });

  it('a commit the parent never applies, an update, a new draft committed: a conflict (the field may still show the refused text)', () => {
    mount();
    report('qty', 'start');
    // The parent refuses the commit: nothing reaches the form.
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    report('qty', 'start');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
    expect(form.values.qty).toBe(42);
  });

  it('a draft open when the update came, committed, the parent never applies it, a new draft committed: a conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'commit');
    report('qty', 'start');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('an update that comes with a commit on its way and another during the next draft: a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    report('qty', 'start');
    update({ ...SAVED, qty: 30 });
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 30 }]);
  });

  it('a start while the draft is open keeps the watch', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'start');
    commit(42);
    expect(conflicts()).toEqual(['qty']);
  });

  it('a commit on its way, a stray cancel, a new draft: the commit is still compared when it lands', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'commit');
    report('qty', 'cancel');
    report('qty', 'start');
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('an update during a draft, a commit never applied, another update, a new draft committed: a conflict', () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'commit');
    update({ ...SAVED, qty: 30 });
    report('qty', 'start');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 30 }]);
  });

  it('a commit never applied, a new draft hidden by Activity, an update while hidden, shown and committed: a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'commit');
    report('qty', 'start');
    report('qty', 'cancel');
    update({ ...SAVED, qty: 20 });
    report('qty', 'resume');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('a commit on its way, a new draft hidden by Activity, shown again: the watch of the commit is kept', () => {
    mount();
    report('qty', 'start');
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    report('qty', 'start');
    report('qty', 'cancel');
    report('qty', 'start');
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('a draft shown again by Activity is a draft like any other: a commit never applied after it, an update, a new draft: a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    report('qty', 'resume');
    report('qty', 'commit');
    update({ ...SAVED, qty: 20 });
    report('qty', 'start');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it('a draft shown again by Activity, an update, then more typing (a second start): still watched', () => {
    mount();
    report('qty', 'start');
    report('qty', 'cancel');
    report('qty', 'resume');
    update({ ...SAVED, qty: 20 });
    report('qty', 'start');
    commit(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  it.each<[string, () => void | Promise<void>]>([
    [
      'a successful save',
      async () => {
        const save = startSave();
        await save.settle(true);
      },
    ],
    ['a rehydration', () => act(() => form.reset({ ...SAVED, qty: 20, notes: 'hydrated' }))],
    [
      'a discard',
      () => {
        act(() => form.setValue('notes', 'mine'));
        act(() => form.reset());
      },
    ],
  ])('%s while the draft is hidden by Activity ends its watch: shown and committed, no conflict', async (_end, end) => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    report('qty', 'cancel');
    await end();
    report('qty', 'resume');
    commit(42);
    expect(form.values.qty).toBe(42);
    expect(conflicts()).toEqual([]);
  });

  it('an earlier commit that lands during a new draft, over an update the draft hides: a conflict', () => {
    mount();
    report('qty', 'start');
    report('qty', 'commit'); // 41, applied late
    report('qty', 'start');
    commit(42);
    report('qty', 'start');
    act(() => form.reset());
    update({ ...SAVED, qty: 20 });
    set(41);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 41, theirs: 20 }]);
  });

  it('a commit still on its way when the user takes the server value of an earlier conflict: compared when it lands', () => {
    mount();
    set(11);
    report('qty', 'start');
    report('qty', 'commit'); // 42, applied late
    update({ ...SAVED, qty: 20 });
    act(() => rebase.acceptTheirs('qty'));
    expect(form.values.qty).toBe(20);
    update({ ...SAVED, qty: 30 });
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 20, mine: 42, theirs: 30 }]);
  });

  it.each<[string, Order | undefined, number]>([
    ['a rehydration', { ...SAVED, qty: 15 }, 15],
    ['a discard', undefined, 10],
  ])('a commit still on its way over %s: compared with a later update when it lands', (_case, hydrated, base) => {
    mount();
    set(11);
    report('qty', 'start');
    report('qty', 'commit'); // 42, applied late
    act(() => form.reset(hydrated));
    update({ ...SAVED, qty: 20 });
    set(42);
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base, mine: 42, theirs: 20 }]);
  });

  it('acceptTheirs of one field with the commit of another still rendering: that one is compared', () => {
    mount();
    act(() => form.setValue('notes', 'mine'));
    report('qty', 'start');
    update({ ...SAVED, qty: 20, notes: 'theirs' });
    expect(conflicts()).toEqual(['notes']);
    act(() => {
      rebase.reportDraft('qty', 'commit');
      form.setValue('qty', 42);
      rebase.acceptTheirs('notes');
    });
    expect(form.values.notes).toBe('theirs');
    expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: 20 }]);
  });

  describe('an update that empties the field', () => {
    const EMPTIED: Order = { ...SAVED, qty: undefined };

    it.each([
      ['undefined', EMPTIED, undefined],
      ['null', { ...SAVED, qty: null }, null],
      ['an empty text', { ...SAVED, qty: '' }, ''],
      ['a key the server removed', without(SAVED, 'qty'), undefined],
    ])('during a draft that ends with no callback (a refused text stays on screen): the next draft is a conflict (%s)', (_case, incoming, theirs) => {
      mount();
      report('qty', 'start');
      update(incoming);
      report('qty', 'cancel');
      report('qty', 'start');
      commit(42);
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs }]);
    });

    it('again during the pause after that draft, with another empty value: the next draft is still a conflict', () => {
      mount();
      report('qty', 'start');
      update(EMPTIED);
      report('qty', 'cancel');
      update({ ...SAVED, qty: null });
      report('qty', 'start');
      commit(42);
      expect(rebase.conflicts.map(sides)).toEqual([{ path: 'qty', base: 10, mine: 42, theirs: null }]);
    });

    it('after the draft ended: the field shows it, the next draft is no conflict', () => {
      mount();
      report('qty', 'start');
      report('qty', 'cancel');
      update(EMPTIED);
      report('qty', 'start');
      commit(42);
      expect(conflicts()).toEqual([]);
    });

    it('during a draft, then a value that replaces any refused text: the next draft is no conflict', () => {
      mount();
      report('qty', 'start');
      update(EMPTIED);
      report('qty', 'cancel');
      update({ ...SAVED, qty: 20 });
      report('qty', 'start');
      commit(42);
      expect(conflicts()).toEqual([]);
    });

    it('in a part of a field whose value is an object: the next draft is a conflict', () => {
      const saved = { ...SAVED, range: { from: '1', to: '2' } };
      mount(saved);
      report('range', 'start');
      update({ ...saved, range: { from: '1', to: '' } });
      report('range', 'cancel');
      report('range', 'start');
      act(() => {
        rebase.reportDraft('range', 'commit');
        form.setValue('range', { from: '1', to: '9' });
      });
      expect(conflicts()).toEqual(['range']);
    });
  });

  it.each<[string, string, Order]>([
    ['a field', 'qty', SAVED],
    ['a row of an array the merge takes as one value', 'lines.1.qty', { ...SAVED, lines: [LINES[0]!, { name: 'Lamp', qty: 3 }] }],
  ])('a control that reports every change is still one draft: %s', (_case, path, saved) => {
    const commitAt = (qty: number) =>
      act(() => {
        rebase.reportDraft(path, 'commit');
        if (path === 'qty') form.setValue('qty', qty);
        else form.setValue('lines', withLine(1, { qty }));
      });
    mount(saved);
    report(path, 'start');
    report(path, 'cancel');
    act(() => form.setValue('notes', 'a render'));
    for (let change = 0; change < 3; change += 1) report(path, 'start');
    commitAt(42);
    // Saved, and changed by the server while nothing is typed: the next draft starts from it.
    act(() => form.reset(form.values));
    update(path === 'qty' ? { ...form.values, qty: 20 } : { ...form.values, lines: withLine(1, { qty: 20 }) });
    report(path, 'start');
    commitAt(43);
    expect(conflicts()).toEqual([]);
  });

  // Two drafts at once: a draft kept by `<Activity>` stays open with no focus, while the user types in another row.
  describe('rows with more than one draft', () => {
    const C: Line = { id: 'c', name: 'Lamp', qty: 3 };
    const D: Line = { id: 'd', name: 'Shelf', qty: 4 };
    const [A, B] = LINES as [Line, Line];
    const ROWS: Order = { ...SAVED, lines: [A, B, C] };
    const rows = (...lines: Line[]): Order => ({ ...SAVED, lines });
    /** The control at `path` commits `qty`, and the parent sets it there. */
    const commitRow = (index: number, qty: number) =>
      act(() => {
        rebase.reportDraft(`lines.${index}.qty`, 'commit');
        form.setValue('lines', withLine(index, { qty }));
      });

    describe('controls keyed by id', () => {
      it.each<[string, () => void]>([
        ['an update', () => update(rows(A, { ...C, qty: 7 }))],
        [
          'the user',
          () => {
            update(rows(A, B, { ...C, qty: 7 }));
            act(() => form.setValue('lines', [form.values.lines[0]!, form.values.lines[2]!]));
          },
        ],
      ])('a row with a draft removed by %s: its unmount does not end the draft of the row that takes its place', (_who, remove) => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.2.qty', 'start');
        remove();
        // The clean-up of the control of `b`, from the last `name` it had, where `c` is now.
        report('lines.1.qty', 'cancel');
        commitRow(1, 9);
        expect(rebase.conflicts.filter(({ path }) => path === 'lines.1.qty').map(sides)).toEqual([{ path: 'lines.1.qty', base: 3, mine: 9, theirs: 7 }]);
      });

      it('the same when the row had moved since its draft started', () => {
        mount(ROWS);
        report('lines.2.qty', 'start');
        report('lines.0.qty', 'start');
        update(rows(C, A, B));
        update(rows({ ...A, qty: 7 }, B));
        report('lines.0.qty', 'cancel');
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 1, mine: 9, theirs: 7 }]);
      });

      it('two rows with a draft removed at once, each having moved to the place of another: the third draft goes on', () => {
        mount(rows(A, B, C, D));
        for (const index of [0, 1, 2]) report(`lines.${index}.qty`, 'start');
        update(rows(C, A, D, B));
        update(rows(D, { ...B, qty: 7 }));
        // The clean-ups, in the order of the page.
        report('lines.0.qty', 'cancel');
        report('lines.1.qty', 'cancel');
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 9, theirs: 7 }]);
      });

      it('a row removed with a commit the parent refused, no draft: the end of the next row’s draft is its own', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'commit');
        report('lines.2.qty', 'start');
        update(rows(A, C));
        report('lines.1.qty', 'cancel');
        update(rows(A, { ...C, qty: 8 }));
        report('lines.1.qty', 'start');
        commitRow(1, 9);
        expect(conflicts()).toEqual([]);
      });

      it('the place of a removed row: its next draft ends like any other', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        update(rows(A, C));
        report('lines.1.qty', 'cancel');
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update(rows(A, { ...C, qty: 8 }));
        report('lines.1.qty', 'start');
        commitRow(1, 9);
        expect(conflicts()).toEqual([]);
      });

      it('a row removed during its draft and added again: a new draft on it is no conflict', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        update(rows(A, C));
        report('lines.1.qty', 'cancel');
        update(rows(A, { ...B, qty: 8 }, C));
        report('lines.1.qty', 'start');
        commitRow(1, 9);
        expect(conflicts()).toEqual([]);
      });

      it('a row removed during its draft and added elsewhere before the draft ends: an edit of the new row is no conflict', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        update(rows(A, C));
        update(rows({ ...B, qty: 8 }, A, C));
        report('lines.0.qty', 'start');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });

      it('a row removed during its draft and added elsewhere: a new draft on it is watched', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        update(rows(A, C));
        update(rows({ ...B, qty: 8 }, A, C));
        report('lines.0.qty', 'start');
        update(rows({ ...B, qty: 5 }, A, C));
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 8, mine: 9, theirs: 5 }]);
      });

      it('a row removed during its draft and added elsewhere: the end of a new draft on it is its own', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        update(rows(A, C));
        update(rows({ ...B, qty: 8 }, A, C));
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        update(rows({ ...B, qty: 5 }, A, C));
        report('lines.0.qty', 'start');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });

      it('rows that change places while a panel is hidden: a draft is shown again as the one of its row, not of the place', () => {
        mount();
        // Row 0: a draft that ended with the same value. Row 1: one that the hiding ends.
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update({ ...SAVED, lines: [{ ...B, qty: 7 }, A] });
        report('lines.0.qty', 'resume');
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 2, mine: 9, theirs: 7 }]);
      });

      it('a new draft at the place where another row’s draft had ended: watched as its own', () => {
        mount();
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update({ ...SAVED, lines: [B, A] });
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, { ...A, qty: 7 }] });
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 1, mine: 9, theirs: 7 }]);
      });

      it('a row removed while its draft is hidden by Activity and added again: shown, a new draft is no conflict', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update(rows(A, C));
        update(rows(A, { ...B, qty: 8 }, C));
        report('lines.1.qty', 'resume');
        commitRow(1, 9);
        expect(conflicts()).toEqual([]);
      });

      it('a row that moves while its draft is hidden by Activity: shown at its new place, still watched', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update(rows({ ...B, qty: 8 }, A, C));
        report('lines.0.qty', 'resume');
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 2, mine: 9, theirs: 8 }]);
      });

      /** The commit of a hidden control whose Field React has not rendered again yet: the old path, and the row by id. */
      const commitHidden = (path: string, id: string, qty: number) =>
        act(() => {
          rebase.reportDraft(path, 'commit');
          form.setValue('lines', form.values.lines.map((line) => (line.id === id ? { ...line, qty } : line)));
        });

      it('a row that moves between the hiding and the commit of its focused field, reported from its old path: a conflict', () => {
        mount(ROWS);
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        update(rows(B, { ...A, qty: 5 }, C));
        commitHidden('lines.0.qty', 'a', 42);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 1, mine: 42, theirs: 5 }]);
      });

      it('the same after a first move during the draft: its last path counts, not the one it started from', () => {
        mount(ROWS);
        report('lines.0.qty', 'start');
        update(rows(B, A, C));
        report('lines.1.qty', 'cancel');
        update(rows({ ...A, qty: 5 }, B, C));
        commitHidden('lines.1.qty', 'a', 42);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 1, mine: 42, theirs: 5 }]);
      });

      it('the same with a hidden draft on each of the two rows that change places: a conflict on the one committed', () => {
        mount(ROWS);
        for (const event of ['start', 'cancel'] as const) for (const path of ['lines.0.qty', 'lines.1.qty']) report(path, event);
        update(rows({ ...B, qty: 8 }, { ...A, qty: 5 }, C));
        commitHidden('lines.0.qty', 'a', 42);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 1, mine: 42, theirs: 5 }]);
        // The other draft is shown again, still watched.
        report('lines.0.qty', 'resume');
        commitRow(0, 43);
        expect(conflicts()).toEqual(['lines.0.qty', 'lines.1.qty']);
      });

      it('the same at the place where the draft of another row had ended: that row is not compared', () => {
        mount(ROWS);
        // The draft of b is cancelled, then a takes its place during its own draft.
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        report('lines.0.qty', 'start');
        update(rows({ ...B, qty: 8 }, { ...A, qty: 5 }, C));
        report('lines.1.qty', 'cancel');
        report('lines.1.qty', 'commit');
        // The parent refuses it. b shows the server value: an edit of it is no conflict.
        report('lines.0.qty', 'start');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });

      it('the same, and the rows change places again before the commit: a conflict on the row of the draft', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        report('lines.0.qty', 'start');
        update(rows(B, { ...A, qty: 5 }, C));
        report('lines.1.qty', 'cancel');
        update(rows({ ...A, qty: 5 }, { ...B, qty: 8 }, C));
        commitHidden('lines.1.qty', 'a', 42);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 1, mine: 42, theirs: 5 }]);
      });

      it('the same with the Field rendered before the commit, reported from the new path: a conflict', () => {
        mount(ROWS);
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        update(rows(B, { ...A, qty: 5 }, C));
        commitRow(1, 42);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 1, mine: 42, theirs: 5 }]);
      });

      it('a commit after the hiding on one row: the hidden draft of another row is still watched', () => {
        mount(ROWS);
        for (const event of ['start', 'cancel'] as const) for (const path of ['lines.0.qty', 'lines.1.qty']) report(path, event);
        commitRow(0, 42);
        update(rows({ ...A, qty: 42 }, { ...B, qty: 8 }, C));
        report('lines.1.qty', 'resume');
        commitRow(1, 43);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 43, theirs: 8 }]);
      });

      it('an update that also gives a conflict on the order of the rows: the draft is still watched', () => {
        mount(ROWS);
        // The user's own order, then a server order that differs from both.
        act(() => form.setValue('lines', [B, A, C]));
        report('lines.0.qty', 'start');
        update(rows(A, C, { ...B, qty: 8 }));
        expect(conflicts()).toEqual(['lines']);
        const index = form.values.lines.findIndex(({ id }) => id === 'b');
        commitRow(index, 9);
        expect(rebase.conflicts.map(sides)[1]).toEqual({ path: `lines.${index}.qty`, base: 2, mine: 9, theirs: 8 });
      });
    });

    describe('controls keyed by index', () => {
      it('the row of a draft removed, more typing on the next one, which the server then changes: a conflict', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        update(rows(A, C));
        // The control reports every change: from now on the draft is on `c`.
        report('lines.1.qty', 'start');
        update(rows(A, { ...C, qty: 7 }));
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 3, mine: 9, theirs: 7 }]);
      });

      it('a hidden draft whose row is removed, with a refused commit before it: shown on the next row, it is watched there', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'commit');
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update(rows(A, C));
        report('lines.1.qty', 'resume');
        update(rows(A, { ...C, qty: 7 }));
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 3, mine: 9, theirs: 7 }]);
      });

      it('two drafts on a row that is removed: neither end is taken for that of another draft', () => {
        mount(rows(A, B, C, D));
        report('lines.1.qty', 'start');
        report('lines.2.qty', 'start');
        update(rows(B, A, C, D));
        report('lines.0.qty', 'start');
        update(rows(A, { ...C, qty: 7 }, D));
        report('lines.0.qty', 'cancel');
        report('lines.1.qty', 'cancel');
        // A new row brings `c` back under the control where its draft is.
        update(rows(A, { id: 'e', name: 'Stool', qty: 5 }, { ...C, qty: 7 }, D));
        commitRow(2, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.2.qty', base: 3, mine: 9, theirs: 7 }]);
      });

      it('a commit to another item that the parent refuses: the draft is over all the same', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        report('lines.1.qty', 'commit');
        report('lines.0.qty', 'start');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });

      it('two controls with a draft on the same item: each end is that of its own', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, A] });
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        // The other one ends too, on `a`.
        commitRow(1, 7);
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        report('lines.0.qty', 'start');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });

      it('two controls with a draft on the same item, one committed to another item: the other is still watched', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, A] });
        report('lines.0.qty', 'start');
        commitRow(1, 7);
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('a second draft of the item from another path, hidden on another item, shown when the rows are back: a conflict', () => {
        mount();
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update({ ...SAVED, lines: [B, A] });
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        report('lines.0.qty', 'cancel');
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        report('lines.0.qty', 'resume');
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('a draft hidden on an item with a refused commit from the same control: shown, it is that draft, not the commit', () => {
        mount(ROWS);
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'commit');
        update(rows(A, C, B));
        report('lines.1.qty', 'start');
        update(rows(A, B, { ...C, qty: 7 }));
        report('lines.1.qty', 'cancel');
        update(rows(A, { ...C, qty: 7 }, B));
        report('lines.1.qty', 'resume');
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 3, mine: 9, theirs: 7 }]);
      });

      it('a draft committed to an item whose own draft had ended: it is over, and a new draft on its first item is no conflict', () => {
        mount();
        // Row 0: the same value typed, so nothing to commit. Row 1: a draft, during which the rows change places.
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        commitRow(1, 7);
        // Row 0 shows `b` with 5.
        report('lines.0.qty', 'start');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
        expect(form.values.lines.map(({ qty }) => qty)).toEqual([9, 7]);
      });

      it('a new draft is known by the path it started from, not by that of an earlier one', () => {
        mount();
        report('lines.1.qty', 'start');
        report('lines.1.qty', 'cancel');
        update({ ...SAVED, lines: [B, A] });
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        // The draft of `b` ends here, on `a`.
        commitRow(0, 7);
        report('lines.1.qty', 'start');
        commitRow(1, 9);
        expect(conflicts()).toEqual([]);
      });

      it('a draft hidden by Activity while on another item, shown by the control of its first item: the old watch does not come back', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        report('lines.1.qty', 'cancel');
        // Row 0 shows `b` and was given no draft of `b`.
        report('lines.0.qty', 'resume');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });

      it('a draft hidden by Activity while on another item, shown when the rows are back: the same draft, a conflict', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        report('lines.1.qty', 'cancel');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        report('lines.1.qty', 'resume');
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('a draft hidden with the focus while on another item: its commit goes there, and a new draft on its first item is no conflict', () => {
        mount();
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [B, { ...A, qty: 5 }] });
        report('lines.0.qty', 'cancel');
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
        report('lines.1.qty', 'start');
        commitRow(1, 42);
        expect(conflicts()).toEqual([]);
      });

      it('the same with the rows back before the commit: the draft is on its item again, a conflict', () => {
        mount();
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [B, { ...A, qty: 5 }] });
        report('lines.0.qty', 'cancel');
        update({ ...SAVED, lines: [{ ...A, qty: 5 }, B] });
        commitRow(0, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.0.qty', base: 1, mine: 9, theirs: 5 }]);
      });

      it('a hidden draft that is on another item, then a commit there by the control of that item: not compared', () => {
        mount();
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [B, { ...A, qty: 5 }] });
        report('lines.0.qty', 'cancel');
        // The control at 1, now on a, commits a text it had no draft for.
        commitRow(1, 42);
        expect(conflicts()).toEqual([]);
      });

      it('the same with an earlier commit of the first item still on its way: that one is compared', () => {
        mount();
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'commit');
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [B, { ...A, qty: 5 }] });
        report('lines.0.qty', 'cancel');
        commitRow(0, 9);
        act(() => form.setValue('lines', withLine(1, { qty: 42 })));
        expect(conflicts()).toEqual(['lines.1.qty']);
      });

      it('the same over an update that emptied the first item: once that commit has landed, nothing is left watching', async () => {
        const emptied = { ...SAVED, lines: [B, { ...A, qty: undefined as unknown as number }] };
        mount();
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'commit');
        report('lines.0.qty', 'start');
        update(emptied);
        report('lines.0.qty', 'cancel');
        commitRow(0, 9);
        act(() => form.setValue('lines', withLine(1, { qty: 42 })));
        expect(conflicts()).toEqual(['lines.1.qty']);
        act(() => rebase.keepMine('lines.1.qty'));
        await startSave().settle();
        update(emptied);
        act(() => form.setValue('lines', withLine(1, { qty: 50 })));
        expect(conflicts()).toEqual([]);
      });

      it.each<[string, () => void]>([
        ['hidden and shown on another item', () => update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] })],
        ['hidden, then moved to another item', () => undefined],
      ])('a draft %s, then the rows are back before the commit: a conflict', (_case, before) => {
        mount();
        report('lines.1.qty', 'start');
        before();
        report('lines.1.qty', 'cancel');
        if (form.values.lines[0] === A) update({ ...SAVED, lines: [{ ...B, qty: 5 }, A] });
        report('lines.1.qty', 'resume');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('a draft hidden on an item with a draft of its own that had ended: shown, it is the hidden one', () => {
        mount();
        report('lines.1.qty', 'start');
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        update({ ...SAVED, lines: [B, A] });
        report('lines.1.qty', 'cancel');
        report('lines.1.qty', 'resume');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('a draft that ended on another item, then a new one from the same control, hidden and shown: the new one', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, A] });
        report('lines.1.qty', 'cancel');
        // The control of row 1 is on `a` now.
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, { ...A, qty: 7 }] });
        report('lines.1.qty', 'cancel');
        report('lines.1.qty', 'resume');
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 1, mine: 9, theirs: 7 }]);
      });

      it('two controls with a draft on the same item: the end of one does not end the other', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, A] });
        // Row 0 shows `b` now: its own draft, ended with the same value.
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        // More typing, from a control that reports every change.
        report('lines.1.qty', 'start');
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('two controls with a draft on the same item, one hidden and shown: each still has its own', () => {
        mount();
        report('lines.1.qty', 'start');
        update({ ...SAVED, lines: [B, A] });
        report('lines.0.qty', 'start');
        report('lines.0.qty', 'cancel');
        report('lines.0.qty', 'resume');
        // The draft of row 0 ends with the same value; the one of row 1 goes on.
        report('lines.0.qty', 'cancel');
        update({ ...SAVED, lines: [A, { ...B, qty: 5 }] });
        commitRow(1, 9);
        expect(rebase.conflicts.map(sides)).toEqual([{ path: 'lines.1.qty', base: 2, mine: 9, theirs: 5 }]);
      });

      it('two drafts on one item: each commit ends the one opened from its own path', () => {
        const a5 = { ...A, qty: 5 };
        mount();
        report('lines.0.qty', 'start');
        update({ ...SAVED, lines: [B, a5] });
        report('lines.1.qty', 'start');
        commitRow(0, 7); // The first control, now on b.
        update({ ...SAVED, lines: [a5, { ...B, qty: 7 }] });
        commitRow(1, 8); // The second one, now on b.
        expect(conflicts()).toEqual([]);
        report('lines.0.qty', 'start'); // A new draft on a, which shows 5.
        commitRow(0, 9);
        expect(conflicts()).toEqual([]);
      });
    });
  });

  it('a successful save after an update that changed nothing still ends the watch', async () => {
    mount();
    report('qty', 'start');
    update({ ...SAVED, qty: 20 });
    // A new object with the same content: nothing applied, nothing to resolve.
    update({ ...form.baseline });
    expect(applied()).toEqual([]);
    const save = startSave();
    await save.settle(true);
    commit(42);
    expect(conflicts()).toEqual([]);
  });

  it('a watched row the user removes before the value lands: no conflict, nothing throws', () => {
    mount();
    report('lines.1.qty', 'start');
    update({ ...SAVED, lines: withLine(1, { qty: 5 }, LINES) });
    report('lines.1.qty', 'commit');
    expect(() => act(() => form.setValue('lines', [form.values.lines[0]!]))).not.toThrow();
    expect(conflicts()).toEqual([]);
  });

  it('a block watch leaves no applied entry under the array', () => {
    const lines = [LINES[0]!, { name: 'Lamp', qty: 3 }];
    const saved = { ...SAVED, lines };
    mount(saved);
    report('lines.1.qty', 'start');
    update({ ...saved, lines: [LINES[0]!, { name: 'Lamp', qty: 4 }] });
    expect(applied().length).toBeGreaterThan(0);
    act(() => {
      rebase.reportDraft('lines.1.qty', 'commit');
      form.setValue('lines', withLine(1, { qty: 9 }));
    });
    expect(conflicts()).toEqual(['lines']);
    expect(applied()).toEqual([]);
  });

  it('a field the record did not have, added by the server: baseMissing', () => {
    const saved = without(SAVED, 'code');
    mount(saved);
    report('code', 'start');
    update({ ...saved, code: 'S' });
    act(() => {
      rebase.reportDraft('code', 'commit');
      form.setValue('code', 'mine');
    });
    expect(rebase.conflicts[0]).toMatchObject({ path: 'code', base: undefined, baseMissing: true, mine: 'mine', theirs: 'S', theirsMissing: false });
  });

  it('a field the server removed: theirsMissing', () => {
    const saved = { ...SAVED, code: 'C-1' };
    mount(saved);
    report('code', 'start');
    update(without(saved, 'code'));
    act(() => {
      rebase.reportDraft('code', 'commit');
      form.setValue('code', 'mine');
    });
    expect(rebase.conflicts[0]).toMatchObject({ path: 'code', base: 'C-1', baseMissing: false, theirs: undefined, theirsMissing: true });
  });

  it('a committed value that removes the key: mineMissing', () => {
    mount();
    report('lines.1.name', 'start');
    update({ ...SAVED, lines: withLine(1, { name: 'Standing desk' }, LINES) });
    act(() => {
      rebase.reportDraft('lines.1.name', 'commit');
      const nameless: Partial<Line> = { ...form.values.lines[1]! };
      delete nameless.name;
      form.setValue('lines', [form.values.lines[0]!, nameless as Line]);
    });
    expect(rebase.conflicts[0]).toMatchObject({ path: 'lines.1.name', base: 'Desk', mine: undefined, mineMissing: true, theirs: 'Standing desk' });
  });
});

describe('resolveDraftPath', () => {
  const values = {
    qty: 1,
    'a.b': { c: 1 },
    lines: [{ id: 'x', qty: 1 }, { id: 'y' }],
    blocks: [{ qty: 1 }],
    twice: [{ id: 1 }, { id: 1 }],
    tags: ['t'],
    nested: { lines: [{ id: 7 }] },
  };
  const keys = { lines: 'id', twice: 'id', blocks: 'id', 'nested.lines': 'id' };
  it.each([
    ['qty', [{ key: 'qty' }]],
    ['absent', [{ key: 'absent' }]],
    ['a.b.c', [{ key: 'a.b' }, { key: 'c' }]],
    ['lines.1.qty', [{ key: 'lines' }, { idKey: 'id', id: 'y' }, { key: 'qty' }]],
    ['nested.lines.0', [{ key: 'nested' }, { key: 'lines' }, { idKey: 'id', id: 7 }]],
    // As the merge: an item with no id, duplicate ids, no arrayIdKeys entry: the array is one value.
    ['blocks.0.qty', [{ key: 'blocks' }]],
    ['twice.1', [{ key: 'twice' }]],
    ['tags.0', [{ key: 'tags' }]],
    ['lines.2.qty', null],
    ['lines.2', null],
    ['lines.01', null],
    ['lines.-1', null],
    ['qty.x', null],
    ['absent.x', null],
    ['', null],
  ])('%s', (path, expected) => {
    expect(resolveDraftPath(values, path, keys)).toEqual(expected);
  });

  it('without arrayIdKeys, every array is one value', () => {
    expect(resolveDraftPath(values, 'lines.1.qty', undefined)).toEqual([{ key: 'lines' }]);
  });

  it('a root that is an array: nothing to watch', () => {
    expect(resolveDraftPath([{ id: 1 }], '0', undefined)).toBeNull();
  });
});
