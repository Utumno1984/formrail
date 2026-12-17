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
// The panel of the controls can be hidden by `<Activity>`, also with the focus in a field: the browsers then fire `blur`
// after the hiding, and an update may come between the two. The app can write a copy of the same content during a draft.
//
// The model is checked too: fewer sequences run with real `NumberInput`s and `DatePicker`s in Fields, whose reports,
// values and texts must be those of `Control` (C).
//
// Where A does not ask for a conflict (the documented ends of the watch, TSDoc of `useFormRebase`):
// - "save, reset, rehydration": the user saved over the update, or asked for the new record;
// - "the rows moved under the draft": with controls keyed by index, the commit goes to another item than the one the
//   draft was typed on; that item had no draft, so nothing watched it. Also when the server removed the row meanwhile;
// - "a refused text in one value": with no `arrayIdKeys` the rows are one field, so the commit of a row ends the wait for
//   an earlier commit of another row that the parent ignored, whose refused text stays on screen;
// - "an older commit applied after a newer one": the first value that reaches the form ends the wait for both, as the
//   reports carry no value (a wait for each would never end after a refused commit, the common case);
// - "the server agrees": an update that brings the server to the value the user's edit already gave the form.
// Where B allows a conflict that a better informed hook would not open:
// - "unapplied commit": the parent did not apply a commit and the server changed the field before the next one. The
//   reports do not say whether the field then showed the server value or a text it had refused. Also a commit that changes
//   nothing, as an update between the hiding of the control and its `blur` had brought the same value;
// - "emptied during a draft": the server emptied the field during a draft that ended with no change callback. The field
//   shows either nothing or the refused text, and the `'cancel'` is the same. Also any change of a value that is an object
//   (or the whole array, with no `arrayIdKeys`): the hook does not know what its control shows;
// - "a draft open elsewhere": with controls keyed by index, the rows moved and the control of another row still holds an
//   open draft typed on this item (or shown again on it), with its watch; or that draft ended while a third one was open on the item under it.
//   The reports do not say which control they come from.
// - "a value over a hidden draft": with controls keyed by index, a commit went to an item that has a hidden draft of its
//   own. It replaced a server value: the conflict opens, late, when that draft is shown again;
// - "the rows moved during the hiding": between the `'cancel'` of a hidden control and its `'commit'`. The path is that of
//   a row that moved or of the one that took its place, so both are compared.
// In all of them the hook cannot know what is on screen: a conflict too many costs a click, a missing one loses the update.
import { Activity } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { DatePicker, Field, NumberInput, ValidationProvider, useObjectPageForm, type IsoDate, type UseObjectPageFormReturn } from '@formrail/core';
import { useFormRebase } from './use-form-rebase';
import type { UseFormRebaseReturn } from './types';

type Qty = number | undefined;
interface Line {
  id: string;
  qty: Qty;
}
interface Order {
  qty: Qty;
  size: { qty: Qty };
  lines: Line[];
}
/** The row controls follow the id of their row or keep their place; `'none'`: their place, and no `arrayIdKeys`, so the merge takes the array as one value. */
type RowKey = 'id' | 'index' | 'none';
/** A field: `'qty'`, `'size'` (a field whose value is an object), or the quantity of the row with this id. */
type FieldId = string;

const SAVED: Order = {
  qty: 10,
  size: { qty: 20 },
  lines: [
    { id: 'a', qty: 1 },
    { id: 'b', qty: 2 },
    { id: 'c', qty: 3 },
  ],
};
const BY_ID = { arrayIdKeys: { lines: 'id' } };
const NO_IDS = {};

// --- the steps ---------------------------------------------------------------------------------------------------------

/** What the user types, in the control that shows `field`: a new number, the value the form holds, the server's, nothing, or a text the control refuses. */
type Typed = 'new' | 'same' | 'server' | 'nothing' | 'refused';
/** What the parent does with the value of a commit. */
type Parent = 'applies' | 'applies later' | 'refuses' | 'ignores the empty value';
/** `field` takes a new value, none or the one it was loaded with; its row changes place, or goes (and comes back). */
type Change = 'value' | 'empty' | 'saved value' | 'move row' | 'move and change row' | 'remove or add row';
/**
 * `pick`: a step button or a calendar: a value with no text typed, so with no draft reported. `hide`: an `<Activity>` hides
 * the panel with the focus elsewhere; `hide the focused field`: with the focus in the field, whose `blur` the browsers
 * fire AFTER the hiding (jsdom fires none), so the control reports `'cancel'` and then commits. `update`: one between the
 * two; React has not rendered the hidden panel again yet (Firefox, WebKit), so the `'commit'` comes with the old `name`.
 */
type Step =
  | { do: 'type'; field: FieldId; typed: Typed }
  | { do: 'leave'; parent: Parent }
  | { do: 'hide the focused field'; parent: Parent; update?: { change: Change; field: FieldId } }
  | { do: 'pick'; field: FieldId; parent: Parent }
  | { do: 'server'; change: Change; field: FieldId }
  | { do: 'parent applies a late commit' | 'app writes a copy' | 'hide' | 'show' | 'save' | 'save succeeds' | 'save fails' | 'reset' | 'rehydrate' }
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
  const fields = oneOf<FieldId[]>([['qty', 'qty'], ['size', 'size'], ['size', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'c'], ['c', 'b'], ['a', 'qty']]);
  const field = () => fields[random() < 0.65 ? 0 : 1]!;
  const typings = few<Typed>(['same', 'server', 'nothing', 'refused', 'refused'], 2);
  const parents = few<Parent>(['applies later', 'refuses', 'ignores the empty value', 'ignores the empty value'], 2);
  const changes = few<Change>(['value', 'empty', 'empty', 'saved value', 'move row', 'move and change row', 'move and change row', 'remove or add row'], 2);
  const extra = () => (random() < 0.3 ? 2 : 0);
  const weights = { panel: extra(), save: extra() / 2, reset: extra() / 2, conflict: extra(), pick: extra(), copy: extra() };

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
  const hideFocused = (): Step => {
    typing = false;
    hidden = true;
    const answer = parent();
    return random() < 0.3 ? { do: 'hide the focused field', parent: answer, update: change() } : { do: 'hide the focused field', parent: answer };
  };
  const change = () => ({ change: oneOf(changes), field: field() });
  const update = (): Step => ({ do: 'server', ...change() });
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
      [weights.copy, () => [{ do: 'app writes a copy' }]],
      [hidden ? 0 : weights.copy, () => [type(), update(), { do: 'app writes a copy' }, leave()]],
      [hidden ? 6 : weights.panel, () => ((hidden = !hidden), (typing = false), [{ do: hidden ? 'hide' : 'show' }])],
      [hidden ? 0 : weights.panel, () => [type(), update(), hideFocused()]],
      [hidden || !typing ? 0 : weights.panel, () => [hideFocused()]],
      [saving ? 3 : weights.save, () => ((saving = !saving), [{ do: saving ? 'save' : random() < 0.6 ? 'save succeeds' : 'save fails' }])],
      [weights.reset, () => [{ do: random() < 0.5 ? 'reset' : 'rehydrate' }]],
      [weights.conflict, () => [{ do: random() < 0.5 ? 'keep mine' : 'accept theirs' }]],
    ]);
    steps.push(...next());
  }
  return steps;
}

// --- the screen --------------------------------------------------------------------------------------------------------

const FIELDS = ['qty', 'size', 'a', 'b', 'c'];
const ROWS = ['a', 'b', 'c'];
/** No such row. */
const ABSENT = Symbol('absent');
const valueOf = (record: Order, field: FieldId): Qty | typeof ABSENT => {
  if (field === 'qty') return record.qty;
  if (field === 'size') return record.size.qty;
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
  /** The items under it each time a panel was shown again: the control then reports its draft from there. */
  shownOn: FieldId[];
  /** Committed, and a later value reached the form first. */
  overtaken?: boolean;
  /** Refused and kept, and another row of an array taken as one value was committed after it. */
  forgotten?: boolean;
}

let form!: UseObjectPageFormReturn<Order>;
let rebase!: UseFormRebaseReturn<Order>;
function useOrder(rowKey: RowKey) {
  form = useObjectPageForm<Order>({ baseline: SAVED });
  rebase = useFormRebase(form, rowKey === 'none' ? NO_IDS : BY_ID);
}
function Host({ rowKey }: { rowKey: RowKey }) {
  useOrder(rowKey);
  return null;
}

// --- the page with real controls ---------------------------------------------------------------------------------------

/** The page of the second run: real controls in Fields, in a panel that `<Activity>` hides. `simulated`: `Control` alone. */
type Page = 'simulated' | 'NumberInput' | 'DatePicker';
/** What the real controls did in this step, to be what `Control` says: the reports (`path event`) and the values emitted. */
const did = { reports: [] as string[], values: [] as Qty[] };
/** What the parent does with a value emitted in this step. */
let answer: ((value: Qty) => void) | null = null;

const NO_ERRORS = {};
const DAY = 86_400_000;
const FIRST_DAY = Date.UTC(2026, 0, 1);
/** The numbers of the model as days, so that the same sequences drive a `DatePicker`. */
const isoOf = (value: number) => new Date(FIRST_DAY + value * DAY).toISOString().slice(0, 10) as IsoDate;
const numberOf = (date: IsoDate) => (Date.parse(date) - FIRST_DAY) / DAY;

function RealControl({ page, name, value }: { page: Page; name: string; value: Qty }) {
  const emit = (next: Qty) => {
    did.values.push(next);
    answer?.(next);
  };
  return (
    <Field label={name} name={name}>
      {page === 'DatePicker' ? (
        <DatePicker locale="en-US" data-at={name} value={value === undefined ? null : isoOf(value)} onValueChange={(next) => emit(next === null ? undefined : numberOf(next))} />
      ) : (
        <NumberInput locale="en-US" data-at={name} value={value} onValueChange={emit} />
      )}
    </Field>
  );
}

function RealHost({ rowKey, page, hidden }: { rowKey: RowKey; page: Page; hidden: boolean }) {
  useOrder(rowKey);
  const { qty, size, lines } = form.values;
  return (
    <ValidationProvider
      fieldErrors={NO_ERRORS}
      onDraft={(path, event) => {
        did.reports.push(`${path} ${event}`);
        rebase.reportDraft(path, event);
      }}
    >
      <Activity mode={hidden ? 'hidden' : 'visible'}>
        <RealControl page={page} name="qty" value={qty} />
        <RealControl page={page} name="size" value={size.qty} />
        {lines.map((line, index) => (
          <RealControl key={rowKey === 'id' ? line.id : index} page={page} name={`lines.${index}.qty`} value={line.qty} />
        ))}
      </Activity>
    </ValidationProvider>
  );
}
const inputAt = (path: string) => document.querySelector<HTMLInputElement>(`input[data-at="${path}"]`)!;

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

  constructor(
    private readonly at: (values: Order) => { field: FieldId; path: string } | null,
    readonly report: UseFormRebaseReturn<Order>['reportDraft'],
  ) {}

  /** The render after a change of the form. `hidden`: inside a hidden `<Activity>`, where the effects are off. */
  render(hidden: boolean) {
    const place = this.at(form.values);
    if (!place) {
      // Unmounted: the clean-up ends an open draft, from the last `name` it had.
      if (this.draft && !hidden) this.report(this.path, 'cancel');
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

  /** The rows have changed, and React has not rendered this hidden control yet: one that keeps its place is on another row. */
  moved() {
    const place = this.at(form.values);
    if (place?.path === this.path) this.field = place.field;
  }

  /** The text on screen. */
  get text(): string {
    return (this.draft ?? this.kept)?.text ?? String(this.value ?? '');
  }

  /** Ends the draft: `true` when the change callback is called with `value`. */
  private emit(value: Qty): boolean {
    const called = !Object.is(value, this.value) || (this.sent !== null && !Object.is(this.sent.value, value));
    if (this.draft) this.report(this.path, called ? 'commit' : 'cancel');
    this.draft = null;
    if (called) this.sent = { value };
    return called;
  }

  /** Enter or a focus loss: the value to give to the parent, or `null` when the change callback is not called. */
  leave(): { value: Qty; draft: Draft } | null {
    const { draft } = this;
    if (!draft) return null;
    const refused = draft.text === REFUSED;
    this.kept = refused ? draft : null;
    const value = refused || draft.text === '' ? undefined : Number(draft.text);
    return this.emit(value) ? { value, draft } : null;
  }

  /** The value one step up (`NumberInput`): from the number on screen, or from the value under a text that is none. */
  get next(): number {
    const { text } = this;
    const from = text === REFUSED ? this.value : text === '' ? undefined : Number(text);
    return from === undefined ? 0 : from + 1;
  }

  /** A step or a calendar pick: any text goes, and a draft ends with it. Returns as `emit`. */
  pick(value: Qty): boolean {
    const called = this.emit(value);
    this.kept = null;
    return called;
  }
}
const REFUSED = 'not a number';
/** The `field` of a draft typed on a row then removed, or over a text typed on another row. */
const MOVED = 'another row';
const toUS = (date: IsoDate) => `${date.slice(5, 7)}/${date.slice(8)}/${date.slice(0, 4)}`;

const placeOfField = (field: FieldId) => () => ({ field, path: field });
const placeOfRow = (rowKey: RowKey, row: number) => ({ lines }: Order) => {
  const index = rowKey === 'id' ? lines.findIndex(({ id }) => id === ROWS[row]) : row;
  const line = lines[index];
  return line ? { field: line.id, path: `lines.${index}.qty` } : null;
};

// --- the run -----------------------------------------------------------------------------------------------------------

/** Runs `steps` and returns the first broken property, or `null`. A step that has no meaning at its turn does nothing. */
async function run(steps: readonly Step[], rowKey: RowKey, page: Page = 'simulated'): Promise<string | null> {
  const real = page !== 'simulated';
  const { unmount, rerender } = render(real ? <RealHost rowKey={rowKey} page={page} hidden={false} /> : <Host rowKey={rowKey} />);
  /** What `Control` says of a step, when the reports are those of real controls. */
  const said = { reports: [] as string[], values: [] as Qty[] };
  did.reports = [];
  did.values = [];
  const controls = [placeOfField('qty'), placeOfField('size'), placeOfRow(rowKey, 0), placeOfRow(rowKey, 1), placeOfRow(rowKey, 2)].map(
    (at) => new Control(at, (path, event) => (real ? said.reports.push(`${path} ${event}`) : rebase.reportDraft(path, event))),
  );
  /** The text on the page for a text of the model. */
  const written = (text: string) => (page !== 'DatePicker' || text === REFUSED || text === '' ? text : toUS(isoOf(Number(text))));
  let focused: Control | null = null;
  let hidden = false;
  /** The record on the server. */
  let server = SAVED;
  /** The last new number, typed or from the server: none is ever used twice. */
  let number = 100;
  const late: { draft: Draft; apply: () => void }[] = [];
  let save: { sent: Order; queued: boolean; settle: (ok: boolean) => Promise<void> } | null = null;

  // Per field (the rows as one with no `arrayIdKeys`: the merge takes the array as one value, and so do the watch and its
  // conflict): the server changes so far; the fields whose latest server value has not been on screen (always one by
  // one); those with a commit not applied, and among them those the server changed around it ("unapplied commit"); those the server emptied
  // during a draft ("emptied during a draft").
  const version = new Map<FieldId, number>();
  const unseen = new Set<FieldId>();
  const waiting = new Set<FieldId>();
  const doubtful = new Set<FieldId>();
  const emptied = new Set<FieldId>();
  const crossed = new Set<FieldId>(); // "a draft open elsewhere", ended
  const covered = new Set<FieldId>(); // "a value over a hidden draft"
  const unit = (field: FieldId) => (rowKey === 'none' && ROWS.includes(field) ? 'lines' : field);
  const fieldsOf = (one: string) => (one === 'lines' ? ROWS : [one]);
  /** The value the merge compares for `one` unit, as text. */
  const contentOf = (record: Order, one: string) => {
    const value = one === 'lines' ? record.lines : valueOf(record, one);
    return value === ABSENT ? 'absent' : JSON.stringify(value);
  };
  /** The value is an object: the hook cannot tell whether a control shows it. */
  const isObject = (one: string) => one === 'lines' || one === 'size';
  const versionOf = (field: FieldId) => version.get(unit(field)) ?? 0;

  /** In the order of the page, in which React runs their effects. */
  const onPage = () => {
    const places = ['qty', 'size', 'lines.0.qty', 'lines.1.qty', 'lines.2.qty'];
    return [...controls].sort((a, b) => places.indexOf(a.path) - places.indexOf(b.path));
  };
  const tell = (control: Control, event: 'start' | 'resume' | 'cancel') => control.report(control.path, event);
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
    shownOn: [],
    version: versionOf(field),
    informed: !fieldsOf(unit(field)).some((one) => unseen.has(one)),
  });
  const openOn = (field: FieldId) => controls.some(({ draft }) => draft && [draft.field, ...draft.shownOn].some((at) => unit(at) === unit(field)));
  /** The open conflict on the field, or on its row. */
  const conflictOn = (field: FieldId) => {
    const path = !ROWS.includes(field) || unit(field) === 'lines' ? unit(field) : `lines.${form.values.lines.findIndex(({ id }) => id === field)}`;
    // (Not the conflict of a row that is only on the server, whose index is the one it has there.)
    return rebase.conflicts.find(({ currentPath, mineMissing }) => (currentPath === path && !mineMissing) || currentPath === `${path}.qty`);
  };
  renderControls();

  let broken: string | null = null;
  for (const [at, step] of steps.entries()) {
    const before = { values: form.values, baseline: form.baseline };
    const conflictsBefore = new Set(FIELDS.filter((field) => conflictOn(field)));
    const conflictsMeanwhile = new Set(conflictsBefore);
    /** The fields on which this step may open a conflict (property B). */
    const mayOpen: ((field: FieldId) => boolean)[] = [];

    /** A value of the user has reached the form, whose values were `values`. */
    const landed = (draft: Draft, values: Order) => {
      const after = form.values;
      const changed = (field: FieldId) => !Object.is(valueOf(values, field), valueOf(after, field));
      const versionNow = versionOf(draft.field);
      const doubts = new Set([...doubtful, ...emptied, ...crossed]);
      mayOpen.push(
        (field) =>
          changed(field) &&
          (field !== draft.field || !draft.informed || versionNow !== draft.version || doubts.has(unit(field)) || openOn(field)), // "a draft open elsewhere"
      );
      for (const field of FIELDS.filter(changed)) {
        if (draft.overtaken && !openOn(field)) unseen.delete(field);
        for (const { draft: older } of late) if (older.field === field) older.overtaken = true;
        for (const set of [waiting, doubtful, emptied, crossed, covered]) set.delete(unit(field));
        if (hidden && field !== draft.field && openOn(field)) covered.add(unit(field));
        for (const { kept } of controls) if (kept && unit(field) === 'lines' && unit(kept.field) === 'lines') kept.forgotten = true;
        if (field !== draft.field) unseen.delete(field); // "the rows moved under the draft"
      }
    };
    const leave = (control: Control, parent: Parent) => {
      const { field, path } = control;
      const typedOn = control.draft?.field;
      const commit = control.leave();
      if (typedOn !== undefined && field !== null && typedOn !== field && openOn(field)) crossed.add(unit(typedOn));
      const blur = () => fireEvent.blur(inputAt(path));
      if (commit) give(control, commit.value, commit.draft, parent, blur);
      else if (real && field !== null) act(blur);
    };
    /** The change callback of `control`, called by `gesture` on a real one. */
    const give = ({ field, path }: Control, value: Qty, draft: Draft, parent: Parent, gesture: () => void) => {
      if (field === null) return;
      if (draft.field !== field) draft.field = MOVED; // Reported on another item, wherever the parent applies it.
      const apply = (next: Qty = value) => {
        const { lines } = form.getLatest().values;
        if (field === 'qty') form.setValue('qty', next);
        else if (field === 'size') form.setValue('size', { qty: next });
        else form.setValue('lines', withQty(lines, (line, index) => (rowKey === 'id' ? line.id === field : path === `lines.${index}.qty`), next));
      };
      const applied = parent === 'applies' || (parent === 'ignores the empty value' && value !== undefined);
      const { values } = form;
      if (real) {
        said.values.push(value);
        answer = applied ? apply : null;
        act(gesture);
        answer = null;
      } else if (applied) act(() => apply());
      if (applied) {
        landed(draft, values);
        if (valueOf(values, field) === valueOf(form.values, field)) doubtful.add(unit(field)); // "unapplied commit"
        return;
      }
      if (parent === 'applies later') late.push({ draft, apply: () => apply() });
      waiting.add(unit(field));
      if (versionOf(field) !== draft.version || emptied.has(unit(field)) || openOn(field)) doubtful.add(unit(field));
    };
    /** The server's changes have reached the form, whose values were `values` over the record `baseline`. */
    const updated = (baseline: Order, values: Order) => {
      const differ = (one: string, left: Order, right: Order) => contentOf(left, one) !== contentOf(right, one);
      const units = new Set(FIELDS.map(unit));
      const edited = new Set([...units].filter((one) => differ(one, values, baseline)));
      const changed = new Set([...units].filter((one) => differ(one, baseline, form.baseline)));
      mayOpen.push((field) => edited.has(unit(field)) && changed.has(unit(field)));
      for (const one of units) {
        if (!changed.has(one)) continue;
        version.set(one, (version.get(one) ?? 0) + 1);
        if (waiting.has(one)) doubtful.add(one);
        if (!isObject(one)) emptied.delete(one);
        const typedOn = fieldsOf(one).some((field) => openOn(field) || controls.some((control) => control.draft && control.field === field));
        if (typedOn && (isObject(one) || valueOf(form.baseline, one) === undefined)) emptied.add(one);
        for (const field of fieldsOf(one)) {
          const now = valueOf(form.baseline, field);
          if (Object.is(valueOf(baseline, field), now)) continue;
          const forgotten = controls.some((control) => control.field === field && control.kept?.forgotten); // "a refused text in one value"
          if ((edited.has(one) && Object.is(valueOf(values, field), now)) || forgotten) unseen.delete(field); // "the server agrees"
          else unseen.add(field);
        }
      }
    };
    const receive = ({ change, field }: { change: Change; field: FieldId }) => {
      const { baseline, values } = form;
      server = serverChange(server, change, field, (number += 10));
      act(() => rebase.rebase(server));
      if (save) save.queued = true;
      else updated(baseline, values);
      for (const field of FIELDS) if (conflictOn(field)) conflictsMeanwhile.add(field);
    };
    const settled = () => {
      for (const set of [unseen, doubtful, crossed, covered]) set.clear(); // "save, reset, rehydration"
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
        const theirs = valueOf(form.baseline, field);
        const shown = { same: control.value, server: theirs === ABSENT ? undefined : theirs, nothing: undefined, new: (number += 10), refused: REFUSED };
        const text = String(shown[step.typed] ?? '');
        if (real) {
          // Another text first: a change to the text already there fires nothing.
          act(() => fireEvent.change(inputAt(control.path), { target: { value: `${written(text)}0` } }));
          act(() => fireEvent.change(inputAt(control.path), { target: { value: written(text) } }));
        }
        if (control.draft) control.draft.text = text;
        else {
          control.draft = newDraft(control, field, text);
          tell(control, 'start');
        }
        break;
      }
      case 'pick': {
        const control = controls.find((one) => one.field === step.field);
        if (hidden || !control || page === 'DatePicker') break; // (A calendar to open: not worth it here.)
        if (focused && focused !== control) break;
        focused = null;
        const draft = control.draft ?? newDraft(control, step.field, '');
        const value = real ? control.next : (number += 10);
        const stepUp = () => fireEvent.keyDown(inputAt(control.path), { key: 'ArrowUp' });
        if (control.pick(value)) give(control, value, draft, step.parent, stepUp);
        else if (real) act(stepUp);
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
        landed(commit.draft, before.values);
        break;
      }
      case 'app writes a copy':
        // An effect of the app that computes the same content again.
        act(() => {
          const { size, lines } = form.getLatest().values;
          form.setValues({ size: { ...size }, lines: lines.map((line) => ({ ...line })) });
        });
        break;
      case 'hide':
      case 'hide the focused field': {
        if (hidden) break;
        hidden = true;
        const movedOn: FieldId[] = [];
        if (real) rerender(<RealHost rowKey={rowKey} page={page} hidden />);
        for (const control of onPage()) if (control.draft) tell(control, 'cancel');
        // The controls have reported before the browser moves the focus out of what it does not show any more.
        if (step.do === 'hide the focused field' && focused) {
          // (With real controls `act` renders the hidden panel at once: the update comes after, as any other.)
          if (step.update && !real) {
            const { field } = focused;
            receive(step.update);
            focused.moved();
            // The item it was typed on, and the one its old `name` is now.
            const at = form.values.lines.find((_, index) => focused!.path === `lines.${index}.qty`)?.id ?? focused.field;
            if (focused.draft && at !== null && at !== field) movedOn.push(focused.draft.field, at);
          }
          leave(focused, step.parent);
          for (const field of movedOn) crossed.add(unit(field)); // "the rows moved during the hiding"
        }
        focused = null;
        break;
      }
      case 'show':
        if (!hidden) break;
        hidden = false;
        if (real) rerender(<RealHost rowKey={rowKey} page={page} hidden={false} />);
        for (const control of onPage()) {
          if (!control.draft) continue;
          if (control.field) control.draft.shownOn.push(control.field);
          tell(control, 'resume');
        }
        break;
      case 'server':
        receive(step);
        break;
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
        if (step.do === 'rehydrate') server = serverChange(server, 'value', 'qty', (number += 10));
        else if (form.values === form.baseline) break; // Nothing to discard: nothing ends.
        act(() => (step.do === 'reset' ? form.reset() : form.reset(server)));
        settled();
        break;
      case 'keep mine':
      case 'accept theirs': {
        const conflict = rebase.conflicts[0];
        if (!conflict) break;
        const shown = FIELDS.filter((id) => conflictOn(id) === conflict);
        act(() => (step.do === 'keep mine' ? rebase.keepMine(conflict.path) : rebase.acceptTheirs(conflict.path)));
        for (const field of shown) unseen.delete(field); // The notice showed it.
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
      if (conflict && !conflictsBefore.has(field) && !covered.has(unit(field)) && !fieldsOf(unit(field)).some((one) => mayOpen.some((may) => may(one)))) broken = `B: a conflict on ${field} (${String(mine)} over ${String(theirs)}) that nothing explains ${when}`;
      // (The conflict of a removed row has no value to compare.)
      const latest = conflict?.currentPath.endsWith('qty') ? (theirs === ABSENT ? undefined : theirs) : conflict?.currentPath === 'size' ? form.baseline.size : form.baseline.lines;
      if (conflict && (conflict.currentPath.endsWith('qty') || isObject(conflict.currentPath)) && JSON.stringify(conflict.theirs) !== JSON.stringify(latest)) {
        broken = `A: the conflict on ${field} shows ${JSON.stringify(conflict.theirs)}, the server has ${JSON.stringify(latest)} ${when}`;
      }
      // Both sides agree again, by the user's hand, after a conflict that showed the server value.
      if (conflictsMeanwhile.has(field) && Object.is(mine, theirs)) unseen.delete(field);
    }
    if (real) {
      // `Control` is what the real ones do: the same reports and values, and the same text on screen.
      if (JSON.stringify(did) !== JSON.stringify(said)) broken = `C: the controls did ${JSON.stringify(did)}, the model ${JSON.stringify(said)} ${when}`;
      for (const { path, field, text } of controls) {
        if (field !== null && inputAt(path).value !== written(text)) broken = `C: ${path} shows "${inputAt(path).value}", the model "${written(text)}" ${when}`;
      }
      for (const list of [did.reports, did.values, said.reports, said.values]) list.length = 0;
    }
    if (broken) break;
  }
  unmount();
  return broken;
}

/** The record after a change on the server: a new value is never one the form has seen. */
function serverChange(latest: Order, change: Change, field: FieldId, fresh: number): Order {
  // Every record comes with objects of its own, as from a response.
  const record: Order = { ...latest, size: { ...latest.size }, lines: latest.lines.map((line) => ({ ...line })) };
  const { lines } = record;
  const set = (qty: Qty): Order =>
    field === 'qty' ? { ...record, qty } : field === 'size' ? { ...record, size: { qty } } : ({ ...record, lines: withQty(lines, ({ id }) => id === field, qty) });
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
      if (!ROWS.includes(field)) return record;
      return { ...record, lines: at >= 0 ? lines.filter(({ id }) => id !== field) : [{ id: field, qty: fresh }, ...lines] };
  }
}

/** `steps` without every step the failure does not need, taken away one at a time. */
async function shortest(steps: readonly Step[], rowKey: RowKey, page: Page): Promise<Step[]> {
  let best = [...steps];
  for (let at = 0; at < best.length; ) {
    const shorter = best.filter((_, index) => index !== at);
    if (await run(shorter, rowKey, page)) {
      best = shorter;
      at = 0;
    } else at += 1;
  }
  return best;
}

/** Runs the sequences of these seeds, and fails on the first that breaks a property, at its shortest. */
async function check(from: number, to: number, rowKey: RowKey, page: Page) {
  for (let seed = from; seed <= to; seed += 1) {
    const steps = sequenceOf(seed);
    if (!(await run(steps, rowKey, page))) continue;
    const least = await shortest(steps, rowKey, page);
    const lines = least.map((step, index) => `  ${index + 1}. ${JSON.stringify(step)}`);
    expect.fail(`seed ${seed}, row controls: ${rowKey}, ${page}\n${await run(least, rowKey, page)}\n${lines.join('\n')}`);
  }
}

// In parts, so that each stays far from the time limit of a test on a busy machine.
const PART = 150;
const PARTS = [0, 1, 2, 3, 4, 5].map((part) => ({ from: part * PART + 1, to: (part + 1) * PART }));
const ROW_KEYS = [{ rowKey: 'id' }, { rowKey: 'index' }, { rowKey: 'none' }] as const;

describe.each<{ rowKey: RowKey }>(ROW_KEYS)('random drafts and updates, row controls keyed by $rowKey', ({ rowKey }) => {
  it.each(PARTS)('seeds $from to $to: no silent overwrite, no false conflict', ({ from, to }) => check(from, to, rowKey, 'simulated'));
});

// The same sequences, fewer (a real page is slow): `Control` must not drift from the real controls.
const REAL_PARTS = [
  { from: 117, to: 122 },
  { from: 345, to: 350 },
];
describe.each<{ page: Page }>([{ page: 'NumberInput' }, { page: 'DatePicker' }])('the same with a real $page in Fields under Activity', ({ page }) => {
  describe.each<{ rowKey: RowKey }>(ROW_KEYS)('row controls keyed by $rowKey', ({ rowKey }) => {
    it.each(REAL_PARTS)('seeds $from to $to: the model is right, no silent overwrite, no false conflict', ({ from, to }) => check(from, to, rowKey, page));
  });
});
