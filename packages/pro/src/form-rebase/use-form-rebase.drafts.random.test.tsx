// Random but repeatable sequences of drafts, commits and server updates (#1092), on the hook with a real form. The
// named tests check the sequences someone thought of; this file checks two properties on the ones nobody did:
//
// A (safety): when a value of the user stands in the form over a different server value that the user could not see, a
//   conflict is open on that field (and every open conflict carries the latest server value).
// B (no false conflict): no conflict opens on a field whose draft started from the server value on screen, with no
//   server change of the field since, and no earlier commit that the parent did not apply.
//
// The reference model below knows nothing of how the hook works. It is a user in front of a screen: for each control,
// the text the user has in front (`text` of `Control`, the contract of `NumberInput`: a draft, a refused text that is
// kept, or the value of the form), and for each field, whether its latest server value has ever been on that screen.
//
// Where A does not ask for a conflict (the documented ends of the watch, TSDoc of `useFormRebase`):
// - "save, reset, rehydration": the user saved over the update, or asked for the new record;
// - "the rows moved under the draft": with controls keyed by index, the commit goes to another item than the one the
//   draft was typed on; that item had no draft, so nothing watched it. Also when the server removed the row meanwhile;
// - "an older commit applied after a newer one": the first value that reaches the form ends the wait for both, as the
//   reports carry no value (a wait for each would never end after a refused commit, the common case);
// - "the server agrees": an update that brings the server to the value the user's edit already gave the form.
// Where B allows a conflict that a better informed hook would not open:
// - "unapplied commit": the parent did not apply a commit and the server changed the field before the next one. The
//   reports do not say whether the field then showed the server value or a text it had refused;
// - "emptied during a draft": the server emptied the field during a draft that ended with no change callback. The field
//   shows either nothing or the refused text, and the `'cancel'` is the same.
// - "a draft open elsewhere": with controls keyed by index, the rows moved and the control of another row still holds an
//   open draft typed on this item, with its watch; or that draft ended while a third one was open on the item under it.
//   The reports do not say which control they come from.
// In all of them the hook cannot know what is on screen: a conflict too many costs a click, a missing one loses the update.
import { act, render } from '@testing-library/react';
import { useObjectPageForm, type UseObjectPageFormReturn } from '@formrail/core';
import { useFormRebase } from './use-form-rebase';
import type { UseFormRebaseReturn } from './types';

type Qty = number | undefined;
interface Line {
  id: string;
  qty: Qty;
}
interface Order {
  qty: Qty;
  lines: Line[];
}
type RowKey = 'id' | 'index';
/** A field: `'qty'`, or the quantity of the row with this id. */
type FieldId = string;

const SAVED: Order = {
  qty: 10,
  lines: [
    { id: 'a', qty: 1 },
    { id: 'b', qty: 2 },
    { id: 'c', qty: 3 },
  ],
};
const OPTIONS = { arrayIdKeys: { lines: 'id' } };

// --- the steps ---------------------------------------------------------------------------------------------------------

/** What the user types, in the control that shows `field`: a new number, the value the form holds, the server's, nothing, or a text the control refuses. */
type Typed = 'new' | 'same' | 'server' | 'nothing' | 'refused';
/** What the parent does with the value of a commit. */
type Parent = 'applies' | 'applies later' | 'refuses' | 'ignores the empty value';
/** `field` takes a new value, none or the one it was loaded with; its row changes place, or goes (and comes back). */
type Change = 'value' | 'empty' | 'saved value' | 'move row' | 'move and change row' | 'remove or add row';
/** `pick`: a step button or a calendar: a value with no text typed, so with no draft reported. */
type Step =
  | { do: 'type'; field: FieldId; typed: Typed }
  | { do: 'leave'; parent: Parent }
  | { do: 'pick'; field: FieldId; parent: Parent }
  | { do: 'server'; change: Change; field: FieldId }
  | { do: 'parent applies a late commit' | 'hide' | 'show' | 'save' | 'save succeeds' | 'save fails' | 'reset' | 'rehydrate' }
  | { do: 'keep mine' | 'accept theirs' };

/** Mulberry32: the same seed gives the same sequence everywhere. */
function randomOf(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sequenceOf(seed: number): Step[] {
  const random = randomOf(seed);
  const below = (n: number) => Math.floor(random() * n);
  const oneOf = <T,>(choices: readonly T[]) => choices[below(choices.length)]!;
  /** One of `choices`, each as likely as its weight. */
  const pick = <T,>(choices: readonly (readonly [weight: number, value: T])[]): T => {
    let at = random() * choices.reduce((sum, [weight]) => sum + weight, 0);
    for (const [weight, value] of choices) if ((at -= weight) < 0) return value;
    return choices[0]![1];
  };
  /** From 1 to `most` different ones of `choices`. */
  const few = <T,>(choices: readonly T[], most: number): T[] => {
    const left = [...choices];
    return Array.from({ length: 1 + below(most) }, () => left.splice(below(left.length), 1)[0]!);
  };
  // Each sequence draws from a few kinds of step only, chosen for it, on two fields: steps that meet on the same field
  // are found far more often than with every kind on every field.
  const fields = oneOf<FieldId[]>([['qty', 'qty'], ['a', 'b'], ['b', 'a'], ['b', 'c'], ['c', 'b'], ['a', 'qty']]);
  const field = () => fields[random() < 0.65 ? 0 : 1]!;
  const typings = few<Typed>(['same', 'server', 'nothing', 'refused', 'refused'], 2);
  const parents = few<Parent>(['applies later', 'refuses', 'ignores the empty value', 'ignores the empty value'], 2);
  const changes = few<Change>(['value', 'empty', 'empty', 'saved value', 'move row', 'move and change row', 'move and change row', 'remove or add row'], 2);
  const extra = () => (random() < 0.3 ? 2 : 0);
  const weights = { panel: extra(), save: extra() / 2, reset: extra() / 2, conflict: extra(), pick: extra() };

  // A step that would do nothing at its turn is not drawn (as far as this can tell without running the sequence).
  let typing = false;
  let hidden = false;
  let saving = false;
  let late = 0;
  const type = (): Step => {
    typing = true;
    return { do: 'type', field: field(), typed: random() < 0.5 ? 'new' : oneOf(typings) };
  };
  const parent = (): Parent => {
    const answer = random() < 0.5 ? 'applies' : oneOf(parents);
    if (answer === 'applies later') late += 1;
    return answer;
  };
  const leave = (): Step => {
    typing = false;
    return { do: 'leave', parent: parent() };
  };
  const update = (): Step => ({ do: 'server', change: oneOf(changes), field: field() });
  const steps: Step[] = [type()];
  const length = 8 + below(8);
  while (steps.length < length) {
    const next = pick<() => Step[]>([
      [hidden ? 0 : 1, () => [type()]],
      [hidden ? 0 : 4, () => [type(), leave()]],
      [hidden ? 0 : 3, () => [type(), update(), leave()]],
      [typing ? 8 : 0, () => [leave()]],
      [4, () => [update()]],
      [hidden ? 0 : weights.pick, () => [{ do: 'pick', field: field(), parent: parent() }]],
      [late > 0 ? 2 : 0, () => ((late -= 1), [{ do: 'parent applies a late commit' }])],
      [hidden ? 6 : weights.panel, () => ((hidden = !hidden), (typing = false), [{ do: hidden ? 'hide' : 'show' }])],
      [saving ? 3 : weights.save, () => ((saving = !saving), [{ do: saving ? 'save' : random() < 0.6 ? 'save succeeds' : 'save fails' }])],
      [weights.reset, () => [{ do: random() < 0.5 ? 'reset' : 'rehydrate' }]],
      [weights.conflict, () => [{ do: random() < 0.5 ? 'keep mine' : 'accept theirs' }]],
    ]);
    steps.push(...next());
  }
  return steps;
}

// --- the screen --------------------------------------------------------------------------------------------------------

const FIELDS = ['qty', 'a', 'b', 'c'];
/** No such row. */
const ABSENT = Symbol('absent');
const valueOf = (record: Order, field: FieldId): Qty | typeof ABSENT => {
  if (field === 'qty') return record.qty;
  const line = record.lines.find(({ id }) => id === field);
  return line ? line.qty : ABSENT;
};
const withQty = (lines: Line[], at: (line: Line, index: number) => boolean, qty: Qty) =>
  lines.map((line, index) => (at(line, index) ? { ...line, qty } : line));

/** A text being typed, and what the user had in front when starting it. */
interface Draft {
  text: string;
  field: FieldId;
  /** Server changes of the field so far. */
  version: number;
  /** The field's latest server value had been on screen. */
  informed: boolean;
  /** The item under it when a panel was last shown again: the control then reports its draft from there. */
  shownOn?: FieldId | null;
  /** Committed, and a later value reached the form first. */
  overtaken?: boolean;
}

let form!: UseObjectPageFormReturn<Order>;
let rebase!: UseFormRebaseReturn<Order>;
function Host() {
  form = useObjectPageForm<Order>({ baseline: SAVED });
  rebase = useFormRebase(form, OPTIONS);
  return null;
}

/**
 * A control that commits on blur, as `NumberInput` documents itself: what is typed is a draft; a refused text stays
 * until the value changes to something other than the empty one; a commit of the value shown calls nothing. Its Field's
 * `name` is the place of its row now.
 */
class Control {
  draft: Draft | null = null;
  /** A refused text, left on screen. */
  kept: Draft | null = null;
  /** The last value emitted since the value shown came. */
  sent: { value: Qty } | null = null;
  path = '';
  /** The field it edits now (`null`: not on the page). */
  field: FieldId | null = null;
  value: Qty;

  constructor(private readonly at: (values: Order) => { field: FieldId; path: string } | null) {}

  /** The render after a change of the form. `hidden`: inside a hidden `<Activity>`, where the effects are off. */
  render(hidden: boolean) {
    const place = this.at(form.values);
    if (!place) {
      // Unmounted: the clean-up ends an open draft, from the last `name` it had.
      if (this.draft && !hidden) rebase.reportDraft(this.path, 'cancel');
      this.draft = this.kept = this.sent = this.field = null;
      return;
    }
    const value = valueOf(form.values, place.field) as Qty;
    if (this.field === null) this.value = value;
    if (!Object.is(value, this.value)) {
      this.value = value;
      this.sent = null;
      if (value !== undefined) this.kept = null;
    }
    this.field = place.field;
    this.path = place.path;
  }

  /** The text on screen is the value of the form. */
  get showsValue(): boolean {
    return this.draft === null && this.kept === null;
  }

  /** Enter or a focus loss: the value to give to the parent, or `null` when the change callback is not called. */
  leave(): { value: Qty; draft: Draft } | null {
    const { draft } = this;
    if (!draft) return null;
    this.draft = null;
    const refused = draft.text === REFUSED;
    this.kept = refused ? draft : null;
    const value = refused || draft.text === '' ? undefined : Number(draft.text);
    if (Object.is(value, this.value) && (this.sent === null || Object.is(this.sent.value, value))) {
      rebase.reportDraft(this.path, 'cancel');
      return null;
    }
    this.sent = { value };
    rebase.reportDraft(this.path, 'commit');
    return { value, draft };
  }

  /** A step or a calendar pick: any text goes, and a draft ends with it. */
  pick(value: Qty) {
    if (this.draft) rebase.reportDraft(this.path, 'commit');
    this.draft = this.kept = null;
    this.sent = { value };
  }
}
const REFUSED = 'not a number';
/** The `field` of a draft typed on a row then removed, or over a text typed on another row. */
const MOVED = 'another row';

const simpleControl = () => new Control(() => ({ field: 'qty', path: 'qty' }));
const rowControl = (rowKey: RowKey, row: number) =>
  new Control(({ lines }) => {
    const index = rowKey === 'index' ? row : lines.findIndex(({ id }) => id === FIELDS[row + 1]);
    const line = lines[index];
    return line ? { field: line.id, path: `lines.${index}.qty` } : null;
  });

// --- the run -----------------------------------------------------------------------------------------------------------

/** Runs `steps` and returns the first broken property, or `null`. A step that has no meaning at its turn does nothing. */
async function run(steps: readonly Step[], rowKey: RowKey): Promise<string | null> {
  const { unmount } = render(<Host />);
  const controls = [simpleControl(), rowControl(rowKey, 0), rowControl(rowKey, 1), rowControl(rowKey, 2)];
  let focused: Control | null = null;
  let hidden = false;
  /** The record on the server. */
  let server = SAVED;
  /** The last new number, typed or from the server: none is ever used twice. */
  let number = 100;
  const late: { draft: Draft; apply: () => void }[] = [];
  let save: { sent: Order; queued: boolean; settle: (ok: boolean) => Promise<void> } | null = null;

  // Per field: the server changes so far; the fields whose latest server value has not been on screen; those with a
  // commit not applied, and among them those the server changed around it ("unapplied commit"); those the server emptied
  // during a draft ("emptied during a draft").
  const version = new Map<FieldId, number>();
  const unseen = new Set<FieldId>();
  const waiting = new Set<FieldId>();
  const doubtful = new Set<FieldId>();
  const emptied = new Set<FieldId>();
  const crossed = new Set<FieldId>(); // "a draft open elsewhere", ended
  const versionOf = (field: FieldId) => version.get(field) ?? 0;

  const renderControls = () => {
    for (const control of controls) control.render(hidden);
  };
  const seeing = () => {
    for (const { field, showsValue } of hidden ? [] : controls) {
      if (field !== null && showsValue && Object.is(valueOf(form.values, field), valueOf(form.baseline, field))) unseen.delete(field);
    }
  };
  const newDraft = ({ kept }: Control, field: FieldId, text: string): Draft => ({
    text,
    // Over a refused text: if the rows moved under that one, they moved under this one too.
    field: kept && kept.field !== field ? MOVED : field,
    version: versionOf(field),
    informed: !unseen.has(field),
  });
  const openOn = (field: FieldId) => controls.some(({ draft }) => draft && (draft.field === field || draft.shownOn === field));
  /** The open conflict on the field, or on its row. */
  const conflictOn = (field: FieldId) => {
    const path = field === 'qty' ? 'qty' : `lines.${form.values.lines.findIndex(({ id }) => id === field)}`;
    // (Not the conflict of a row that is only on the server, whose index is the one it has there.)
    return rebase.conflicts.find(({ currentPath, mineMissing }) => (currentPath === path && !mineMissing) || (field !== 'qty' && currentPath === `${path}.qty`));
  };
  renderControls();

  let broken: string | null = null;
  for (const [at, step] of steps.entries()) {
    const before = { values: form.values, baseline: form.baseline };
    const conflictsBefore = new Set(FIELDS.filter((field) => conflictOn(field)));
    const changed = (field: FieldId) => !Object.is(valueOf(before.values, field), valueOf(form.values, field));
    /** The fields on which this step may open a conflict (property B). */
    let mayOpen: (field: FieldId) => boolean = () => false;

    /** A value of the user has reached the form. */
    const landed = (draft: Draft) => {
      const doubts = new Set([...doubtful, ...emptied, ...crossed]);
      mayOpen = (field) =>
        changed(field) &&
        (field !== draft.field ||
          !draft.informed ||
          versionOf(field) !== draft.version ||
          doubts.has(field) ||
          openOn(field)); // "a draft open elsewhere"
      for (const field of FIELDS.filter(changed)) {
        if (draft.overtaken && !openOn(field)) unseen.delete(field);
        for (const { draft: older } of late) if (older.field === field) older.overtaken = true;
        waiting.delete(field);
        doubtful.delete(field);
        emptied.delete(field);
        crossed.delete(field);
        if (field !== draft.field) unseen.delete(field); // "the rows moved under the draft"
      }
    };
    const leave = (control: Control, parent: Parent) => {
      const { field } = control;
      const typedOn = control.draft?.field;
      const commit = control.leave();
      if (typedOn !== undefined && field !== null && typedOn !== field && openOn(field)) crossed.add(typedOn);
      if (commit) give(control, commit.value, commit.draft, parent);
    };
    /** The change callback of `control`. */
    const give = ({ field, path }: Control, value: Qty, draft: Draft, parent: Parent) => {
      if (field === null) return;
      if (draft.field !== field) draft.field = MOVED; // Reported on another item, wherever the parent applies it.
      const apply = () => {
        const { lines } = form.getLatest().values;
        if (field === 'qty') form.setValue('qty', value);
        else form.setValue('lines', withQty(lines, (line, index) => (rowKey === 'id' ? line.id === field : path === `lines.${index}.qty`), value));
      };
      if (parent === 'applies' || (parent === 'ignores the empty value' && value !== undefined)) {
        act(apply);
        landed(draft);
        return;
      }
      if (parent === 'applies later') late.push({ draft, apply });
      waiting.add(field);
      if (versionOf(field) !== draft.version || emptied.has(field) || openOn(field)) doubtful.add(field);
    };
    /** The server's changes have reached the form, whose values were `values` over the record `baseline`. */
    const updated = (baseline: Order, values: Order) => {
      const edited = new Set(FIELDS.filter((field) => !Object.is(valueOf(values, field), valueOf(baseline, field))));
      mayOpen = (field) => edited.has(field) && !Object.is(valueOf(baseline, field), valueOf(form.baseline, field));
      for (const field of FIELDS) {
        const now = valueOf(form.baseline, field);
        if (Object.is(valueOf(baseline, field), now)) continue;
        version.set(field, versionOf(field) + 1);
        if (waiting.has(field)) doubtful.add(field);
        emptied.delete(field);
        if (edited.has(field) && Object.is(valueOf(values, field), now)) unseen.delete(field); // "the server agrees"
        else unseen.add(field);
        if (now === undefined && (openOn(field) || controls.some((control) => control.draft && control.field === field))) emptied.add(field);
      }
    };
    const settled = () => {
      for (const set of [unseen, doubtful, emptied, crossed]) set.clear(); // "save, reset, rehydration"
    };

    switch (step.do) {
      case 'type': {
        const control = controls.find((one) => one.field === step.field);
        if (hidden || !control) break;
        if (focused && focused !== control) leave(focused, 'applies');
        renderControls();
        seeing();
        const { field } = control;
        if (field === null) break;
        focused = control;
        const shown = { same: control.value, server: valueOf(form.baseline, field) as Qty, nothing: undefined, new: (number += 1), refused: REFUSED };
        const text = String(shown[step.typed] ?? '');
        if (control.draft) control.draft.text = text;
        else {
          control.draft = newDraft(control, field, text);
          rebase.reportDraft(control.path, 'start');
        }
        break;
      }
      case 'pick': {
        const control = controls.find((one) => one.field === step.field);
        if (hidden || !control) break;
        if (focused && focused !== control) break;
        focused = null;
        const draft = control.draft ?? newDraft(control, step.field, '');
        control.pick((number += 1));
        give(control, number, draft, step.parent);
        break;
      }
      case 'leave':
        if (focused && !hidden) leave(focused, step.parent);
        focused = null;
        break;
      case 'parent applies a late commit': {
        const commit = late.shift();
        if (!commit) break;
        act(commit.apply);
        landed(commit.draft);
        break;
      }
      case 'hide':
        if (hidden) break;
        hidden = true;
        focused = null;
        for (const { draft, path } of controls) if (draft) rebase.reportDraft(path, 'cancel');
        break;
      case 'show':
        if (!hidden) break;
        hidden = false;
        for (const { draft, path, field } of controls) {
          if (!draft) continue;
          draft.shownOn = field;
          rebase.reportDraft(path, 'resume');
        }
        break;
      case 'server': {
        server = serverChange(server, step.change, step.field, (number += 1));
        act(() => rebase.rebase(server));
        if (save) save.queued = true;
        else updated(before.baseline, before.values);
        break;
      }
      case 'save': {
        if (save) break;
        const sent = form.values;
        let end!: (ok: boolean) => void;
        let done!: Promise<boolean>;
        act(() => {
          done = form.save(() => new Promise<void>((resolve, reject) => (end = (ok) => (ok ? resolve() : reject(new Error('refused'))))));
        });
        const settle = (ok: boolean) =>
          act(async () => {
            end(ok);
            await done;
          });
        save = { sent, queued: false, settle };
        break;
      }
      case 'save succeeds':
      case 'save fails': {
        if (!save) break;
        const { sent, queued, settle } = save;
        save = null;
        await settle(step.do === 'save succeeds');
        if (step.do === 'save succeeds') settled();
        if (queued) updated(step.do === 'save succeeds' ? sent : before.baseline, before.values);
        server = form.baseline;
        break;
      }
      case 'reset':
      case 'rehydrate':
        if (save) break;
        if (step.do === 'rehydrate') server = serverChange(server, 'value', 'qty', (number += 1));
        else if (form.values === form.baseline) break; // Nothing to discard: nothing ends.
        act(() => (step.do === 'reset' ? form.reset() : form.reset(server)));
        settled();
        break;
      case 'keep mine':
      case 'accept theirs': {
        const conflict = rebase.conflicts[0];
        if (!conflict) break;
        const field = FIELDS.find((id) => conflictOn(id) === conflict);
        act(() => (step.do === 'keep mine' ? rebase.keepMine(conflict.path) : rebase.acceptTheirs(conflict.path)));
        if (field) unseen.delete(field); // The notice showed it.
        break;
      }
    }
    renderControls();
    seeing();

    const when = `after step ${at + 1} (${JSON.stringify(step)})`;
    for (const field of FIELDS) {
      const mine = valueOf(form.values, field);
      const theirs = valueOf(form.baseline, field);
      const conflict = conflictOn(field);
      if (mine === ABSENT) {
        for (const { draft } of controls) if (draft?.field === field) draft.field = MOVED;
        continue;
      }
      if (!conflict && !Object.is(mine, theirs) && unseen.has(field)) broken = `A: ${field} is ${String(mine)} over ${String(theirs)}, never on screen, with no conflict ${when}`;
      if (conflict && !conflictsBefore.has(field) && !mayOpen(field)) broken = `B: a conflict on ${field} (${String(mine)} over ${String(theirs)}) that nothing explains ${when}`;
      if (conflict?.currentPath.endsWith('qty') && !Object.is(conflict.theirs, theirs === ABSENT ? undefined : theirs)) {
        broken = `A: the conflict on ${field} shows ${String(conflict.theirs)}, the server has ${String(theirs)} ${when}`;
      }
      // Both sides agree again, by the user's hand, after a conflict that showed the server value.
      if (conflictsBefore.has(field) && Object.is(mine, theirs)) unseen.delete(field);
    }
    if (broken) break;
  }
  unmount();
  return broken;
}

/** The record after a change on the server: a new value is never one the form has seen. */
function serverChange(record: Order, change: Change, field: FieldId, fresh: number): Order {
  const { lines } = record;
  const set = (qty: Qty): Order => (field === 'qty' ? { ...record, qty } : { ...record, lines: withQty(lines, ({ id }) => id === field, qty) });
  const at = lines.findIndex(({ id }) => id === field);
  const moved = (): Line[] => {
    // With the row before it (the first one, or the simple field: the first two rows).
    const row = Math.max(at, 1);
    return lines.length < 2 ? lines : [...lines.slice(0, row - 1), lines[row]!, lines[row - 1]!, ...lines.slice(row + 1)];
  };
  switch (change) {
    case 'value':
      return set(fresh);
    case 'empty':
      return set(undefined);
    case 'saved value':
      return set(valueOf(SAVED, field) as Qty);
    case 'move row':
      return { ...record, lines: moved() };
    case 'move and change row':
      return { ...set(fresh), lines: withQty(moved(), ({ id }) => id === field, fresh) };
    case 'remove or add row':
      if (field === 'qty') return record;
      return { ...record, lines: at >= 0 ? lines.filter(({ id }) => id !== field) : [{ id: field, qty: fresh }, ...lines] };
  }
}

/** `steps` without every step the failure does not need, taken away one at a time. */
async function shortest(steps: readonly Step[], rowKey: RowKey): Promise<Step[]> {
  let best = [...steps];
  for (let at = 0; at < best.length; ) {
    const shorter = best.filter((_, index) => index !== at);
    if (await run(shorter, rowKey)) {
      best = shorter;
      at = 0;
    } else at += 1;
  }
  return best;
}

// In parts, so that each stays far from the time limit of a test on a busy machine.
const PART = 250;
const PARTS = [0, 1, 2, 3, 4, 5].map((part) => ({ from: part * PART + 1, to: (part + 1) * PART }));

describe.each<{ rowKey: RowKey }>([{ rowKey: 'id' }, { rowKey: 'index' }])('random drafts and updates, row controls keyed by $rowKey', ({ rowKey }) => {
  it.each(PARTS)('seeds $from to $to: no silent overwrite, no false conflict', async ({ from, to }) => {
    for (let seed = from; seed <= to; seed += 1) {
      const steps = sequenceOf(seed);
      if (!(await run(steps, rowKey))) continue;
      const least = await shortest(steps, rowKey);
      const lines = least.map((step, index) => `  ${index + 1}. ${JSON.stringify(step)}`);
      expect.fail(`seed ${seed}, rows keyed by ${rowKey}\n${await run(least, rowKey)}\n${lines.join('\n')}`);
    }
  });
});
