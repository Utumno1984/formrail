import { useCallback, useInsertionEffect, useMemo, useRef, useState } from 'react';
import { unstable_batchedUpdates } from 'react-dom';
import type { ChangeEntry } from '../change-summary/types';
import { useIsomorphicLayoutEffect } from '../internal/use-isomorphic-layout-effect';
import {
  MISSING,
  isPlainObject,
  itemId,
  own,
  resolveItemLabel,
  type DiffNode,
  type ItemLabelOption,
  type PlainObject,
} from '../internal/structural-diff';
import { SOURCE, arrange, decisionDiffer, keysOf, type ConflictRecord, type Segment } from './compute-rebase';
import {
  findById,
  insertInOrder,
  isDraftEvent,
  isIdSegment,
  nodeAt,
  pathIn,
  resolveDraftPath,
  sameSegments,
  surelyShown,
  valueAt,
  endDraft,
  watchRecord,
  watchDrafts,
  type DraftEntry,
  type DraftEvent,
} from './draft-watch';
import { rebaseCarrying, sameOrder } from './rebase-carry';
import type { OpenRebaseConflict, RebaseFormBinding, UseFormRebaseOptions, UseFormRebaseReturn } from './types';
import { itemLabel as defaultItemLabel } from '../change-summary/infer-label';

interface RebaseState {
  applied: ChangeEntry[];
  records: readonly ConflictRecord[];
}

const NO_APPLIED: ChangeEntry[] = [];
const EMPTY: RebaseState = { applied: NO_APPLIED, records: [] };
/** An update of the server is not a discard: the controls keyed by core's `resetCount` stay mounted (#1083). */
const KEEP_RESET_COUNT = { keepResetCount: true };

const NO_OPTIONS = {};

/** Returned by `setAt` when the path cannot be followed in the current values. */
const UNREACHABLE = Symbol('unreachable');

/**
 * Copy of `current` with `value` at `segments` (`MISSING` removes the key or the item). An item
 * missing from its array is inserted after its predecessor in the matching array of `theirsRoot`
 * when that predecessor is present, otherwise at the end. `UNREACHABLE` when a parent is missing.
 */
function setAt(current: unknown, segments: readonly Segment[], value: unknown, theirsRoot: unknown): unknown {
  if (segments.length === 0) return value;
  const [segment, ...rest] = segments as [Segment, ...Segment[]];
  if (!isIdSegment(segment)) {
    if (!isPlainObject(current)) return UNREACHABLE;
    const theirsChild = isPlainObject(theirsRoot) ? own(theirsRoot, segment.key) : MISSING;
    const child = setAt(own(current, segment.key), rest, value, theirsChild);
    if (child === UNREACHABLE) return UNREACHABLE;
    const copy: PlainObject = Object.getPrototypeOf(current) === null ? (Object.create(null) as PlainObject) : {};
    for (const key of Object.keys(current)) {
      if (key !== segment.key) Object.defineProperty(copy, key, { value: current[key], enumerable: true, writable: true, configurable: true });
    }
    if (child !== MISSING) Object.defineProperty(copy, segment.key, { value: child, enumerable: true, writable: true, configurable: true });
    return copy;
  }
  if (!Array.isArray(current)) return UNREACHABLE;
  const index = findById(current, segment);
  const theirsItems: readonly unknown[] = Array.isArray(theirsRoot) ? theirsRoot : [];
  const theirsIndex = findById(theirsItems, segment);
  if (rest.length > 0) {
    if (index < 0) return UNREACHABLE;
    const item = setAt(current[index], rest, value, theirsIndex < 0 ? MISSING : theirsItems[theirsIndex]);
    if (item === UNREACHABLE) return UNREACHABLE;
    const copy = current.slice();
    copy[index] = item;
    return copy;
  }
  if (value === MISSING) return index < 0 ? current : current.filter((_, i) => i !== index);
  if (index >= 0) {
    const copy = current.slice();
    copy[index] = value;
    return copy;
  }
  const copy = current.slice();
  const predecessor = theirsIndex > 0 ? findById(copy, { idKey: segment.idKey, id: itemId(theirsItems[theirsIndex - 1], segment.idKey) }) : -1;
  if (predecessor >= 0) copy.splice(predecessor + 1, 0, value);
  else copy.push(value);
  return copy;
}

/**
 * The conflict of `record` named at its current position in `values`: every id-keyed item on the way is found
 * again by id (`Item N` and the index follow it), and `itemLabel` names it as it is now in `values`. An item that is
 * not there any more keeps the rebase-time path and labels. Never reads the labels kept on `record.node`: they are
 * those of the rebase.
 */
function openConflict(record: ConflictRecord, values: unknown, itemLabel: ItemLabelOption): OpenRebaseConflict {
  const nodes: DiffNode[] = [];
  for (let n: DiffNode | undefined = record.node; n && n.depth > 0; n = n.parent) nodes.unshift(n);
  const parts: string[] = [];
  const labels: string[] = [];
  let current = values;
  let moved = nodes.length === record.segments.length;
  for (let i = 0; moved && i < record.segments.length; i += 1) {
    const segment = record.segments[i]!;
    if (isIdSegment(segment)) {
      const index = Array.isArray(current) ? findById(current, segment) : -1;
      if (index < 0) moved = false;
      else {
        parts.push(String(index));
        current = (current as unknown[])[index];
        const defaultLabel = defaultItemLabel(index);
        labels.push(
          itemLabel
            ? resolveItemLabel(itemLabel, SOURCE, nodes[i]!.schemaPath, current, {
                path: parts.join('.'),
                index,
                side: 'values',
                isLastSegment: i === nodes.length - 1,
                defaultLabel,
              })
            : defaultLabel,
        );
      }
    } else {
      parts.push(segment.key);
      labels.push(nodes[i]!.label);
      current = isPlainObject(current) ? own(current, segment.key) : MISSING;
    }
  }
  const labelPath = moved ? labels : record.labelPath;
  return {
    ...record.conflict,
    currentPath: moved ? parts.join('.') : record.conflict.path,
    labelPath,
    label: labelPath.join(' > '),
  };
}

/** `current` reordered to the incoming order (items not in `theirs` placed as in `arrange`). */
function reorderedAs(current: readonly unknown[], theirs: readonly unknown[], idKey: string): unknown[] {
  const currentKeys = keysOf(current, idKey);
  const order = arrange(keysOf(theirs, idKey), currentKeys, new Set(currentKeys));
  return order.map((key) => current[currentKeys.indexOf(key)]);
}

/**
 * Applies the merge of `computeRebase` to a form of core's `useObjectPageForm`, through its public
 * API only (`baseline`, `values`, `isSaving`, `saveError`, `reset`, `setValues`). The hook of
 * `@formrail/pro` takes that form; the same hook of `@formrail/pro/engine` takes any form that keeps the
 * contract of `RebaseFormBinding` (all this hook reads): core's form as is, or a binding of another form
 * library, with no core package installed.
 *
 * **Applying a rebase**: in a layout effect after the render in which `rebase(incoming)` is called,
 * with the `baseline` and `values` of that render: `form.reset(incoming)` then
 * `form.setValues(merged)`, in one batch, in the same task as that render (a passive effect could run
 * after a keystroke the render did not see, and the merge would drop it), so no render ever shows `values === incoming` in between (`isDirty` and the footer
 * do not flicker). The form is dirty after it only when user edits are left against `incoming`.
 * `reset` clears `fieldErrors`, `formErrors` and `saveError`: validation runs again at the next
 * save. A top-level key cannot be removed through `setValues`; the core API never removes one
 * either, so a merge never needs to.
 *
 * **Text the form does not hold yet** (a control that commits on blur, such as core's `NumberInput` and `DatePicker`:
 * a text being typed, or one that was committed and not accepted): the merge does not see it. Applying a rebase does
 * not change `resetCount`, so a control with `key={form.resetCount}` stays mounted, and an update of another field
 * leaves its focus and its text alone. Pass `reportDraft` as `onDraft` of core's `ValidationProvider`: every Field
 * below it with a `name` forwards the drafts of its control (core's `NumberInput` and `DatePicker` report theirs, a
 * control of your own reports through the Field's `reportDraft`). A form that shows its errors by other means passes a
 * stable empty `fieldErrors`, never an inline `{}`, which would render every Field again:
 *
 * ```tsx
 * const NO_ERRORS = {}; // module scope
 * <ValidationProvider fieldErrors={NO_ERRORS} onDraft={rebase.reportDraft}>…</ValidationProvider>
 * ```
 *
 * An update of the same field, with the key or without it:
 * - a text being typed, with its drafts reported, and no edit of that field in the form: the server value becomes the
 *   form's, listed in `applied` at once (a `RebaseNotice` shows it while the user types), and the text stays. The field
 *   is watched: when the committed value reaches the form and differs from the server's (`isEqual` applies), the field
 *   leaves `applied` and becomes a conflict, with `base` the value before the first update during the draft, `mine`
 *   the committed value (the empty value, for a text that is not accepted) and `theirs` the latest server value. A
 *   commit equal to the server value gives none. The committed value may reach the form after the commit (a parent
 *   that applies it in a transition), and an update between the two is watched too. A value the form holds but React
 *   has not rendered yet when the update comes is merged as an edit of the user (`getLatest` of the form, see
 *   `RebaseFormBinding`): a conflict when it differs. The watch ends with no conflict
 *   when the draft is cancelled and a new one starts, on a successful save, and on a reset or a rehydration. Not at that
 *   new draft when an update emptied the field during the cancelled one (or changed a field whose value is an object):
 *   a refused text may still be on screen, where nothing tells what the server did, so the next change is compared,
 *   also a step or a calendar pick. A value with the same content, written by the app (an array or an object computed
 *   again), does not end it. A panel hidden by `<Activity>` keeps the text, and its control reports `'resume'`
 *   when shown again: the field is still watched, and an update that comes while it is hidden is watched too (an
 *   unmount loses the text, and the next draft is a new one). Hidden with the focus in the field, there are two orders,
 *   and an update gives the same conflict in both. The browser fires `blur` after the hiding: the control, whose draft has ended with a
 *   `'cancel'`, commits its text, which is compared as any commit (`'commit'` after `'cancel'`). Or it takes the focus
 *   with no `blur` (the update moves the row of the field first): the text waits, and core's controls commit it as soon
 *   as the panel is shown again without the focus in the field (`'resume'`, then `'commit'`), so a save from then on
 *   has the value on screen. They differ after a reset or another record loaded while the panel is hidden: in the first
 *   order it replaces the committed text, in the second the text waits and is then committed over it, with no conflict
 *   (the reset has ended the watch, and the reports do not tell one from the other). With `key={form.resetCount}` the
 *   text goes. A value written by your own code, with no reset, is overwritten too, with or without the key. A commit that the parent does not apply leaves the
 *   field watched until then: the next change of the field, by code too, is compared, since a save would overwrite
 *   the server value with it. That holds for a new draft also when the field showed the server value before the user
 *   typed it: the reports do not tell whether it did, and in doubt the hook opens a conflict (one click too many,
 *   never an overwrite in silence). Of two commits both on their way, the first value that reaches the form ends the
 *   wait: apply them in order;
 * - the same with no reports (no `onDraft`, or a control that does not report): the text stays, and when the user
 *   leaves the field, the value of that text (empty, when it is not accepted) replaces the server's **with no
 *   conflict**. This holds for `DatePicker` as for `NumberInput`, since both keep a draft until the user leaves the
 *   field: pass `onDraft`. (Hidden, and shown again without the focus, core's controls drop that text instead: the
 *   server's value shows);
 * - a text being typed, and an edit of that field in the form: the server value is merged with the edit (a conflict,
 *   unless the two are equal), and the text stays;
 * - a text that was not accepted, on a field saved with the empty value of the control (`undefined` for a
 *   `NumberInput`, `null` for a `DatePicker`): the form holds no edit, and the field shows the server value (listed in
 *   `applied`). Another empty value (a `NumberInput` saved as `null`, a field the record does not have) differs from
 *   the one the control gives: the form holds an edit, as in the next case;
 * - a text that was not accepted, on a field saved with a value: the empty value the form holds is an edit, so a
 *   conflict. The text stays, and `acceptTheirs` shows the server value;
 * - the same, and the update empties the field too: the form and the server agree on the empty value, so there is no
 *   conflict and nothing to watch, also for the next value the user commits. The text stays, and nothing on screen tells
 *   that the server's value is empty too (the same update before the user leaves the field is watched, as above).
 *
 * Save pressed while the user types in a watched field: the blur commits first, so the field becomes a conflict, and
 * the save keeps the user's value as for any open conflict (it is never blocked, and its success closes the
 * conflicts); Enter in a `<form onSubmit>` does the same. The update was in `applied` while the user typed. In an
 * array with an `arrayIdKeys` entry the watch follows the item by id, so an update that moves the row keeps it on that
 * row (a Field whose `name` follows the row reports from its new path); a commit reported from the path where the draft
 * started, now another item (rows keyed by index), ends the watch with no conflict, and so does the removal of the
 * row. With rows keyed by index and several drafts open at once (a hidden panel keeps them), rows that change places
 * may leave a watch on an item whose draft has ended, and its next edit is then a conflict: key the rows by id. In an
 * array that the merge takes as one value (no `arrayIdKeys` entry, an item without id, a duplicate id), the watch and
 * its conflict are on the whole array, and so is the wait for a commit: one that lands in a row ends the wait for that of
 * another row which the parent did not apply.
 *
 * One exception: when the form holds an empty value and the server's is empty too (`undefined`, `null`, or a field the
 * server removed), the control sees no change. The text stays, with or without a conflict, also after `acceptTheirs`
 * and also on a form that is then clean. With the key, a discard (`form.reset()`) drops it.
 *
 * A message kept from `onInvalidInput` is the consumer's, and neither an update nor a discard clears it by itself.
 * Keep it in the component that takes the key, so that a discard drops it with the text, and clear it when the value
 * is no longer empty: `if (message !== null && value != null) setMessage(null)` in the render. To hide it there is
 * not enough: it would come back when the server empties the field. The cases without an update are on
 * `onInvalidInput`.
 *
 * `acceptTheirs` of a conflict on the whole record (its `path` is `''`: a record that is not a plain object) is a
 * discard of the draft, and adds one to `resetCount`; it is ignored while the form is saving.
 *
 * **During a save** (`form.isSaving`): the rebase is queued (only the latest `incoming`),
 * `isPending` is `true`, and it is applied when the save settles, against the baseline the save
 * left (the one returned by the handler on success, the unchanged one on failure). A `reset`
 * during a save would win over the save, so it is never called then.
 *
 * **Conflict lifecycle**: a conflict stays open until the user's value and the server's agree:
 * until `acceptTheirs`/`keepMine`/`acceptAllTheirs`, until the user brings the field to the server
 * value by hand (it closes by itself and does not reopen), or until a later rebase brings the server
 * to the user's value. A save that succeeds closes them all (the user's values were saved: conflicts
 * and `applied` are cleared, the save is never blocked), and so does a reset of the form by the
 * consumer (`reset()`, `reset(newBaseline)`, a rehydration: conflicts and `applied` are cleared). A
 * `reset()` on a form that is already clean changes nothing observable and keeps `applied`.
 *
 * **Several rebases in a row**: the open conflicts accumulate. A new rebase keeps every open
 * conflict on a field it does not change (Save would still overwrite the server's value there), and
 * merges the fields it changes against the previous version: on a field of an open conflict, still
 * one conflict, with `theirs` the new server value and `base` the value it replaced; none when the
 * server now holds the user's value. A server that goes back to an older value does not close a
 * conflict. There is one conflict per field (items of id-keyed arrays by id), in the order of the
 * form whatever the order in which the rebases arrive; `path` and labels are those of the last
 * rebase, and a conflict on a field covers the conflicts nested in it. `applied` does not
 * accumulate: it lists the changes of the last rebase only.
 *
 * ```ts
 * // The user changed Number from 'A-1' to 'A-2'; `saved` is the record the form was loaded with.
 * rebase({ ...saved, number: 'A-3' });             // conflicts: Number (base 'A-1', theirs 'A-3')
 * rebase({ ...saved, number: 'A-3', amount: 50 }); // conflicts: Number, still open; applied: Amount
 * rebase({ ...saved, number: 'A-4', amount: 50 }); // conflicts: Number (base 'A-3', theirs 'A-4'); applied: none
 * rebase({ ...saved, number: 'A-2', amount: 50 }); // conflicts: none (the server has the user's value)
 * ```
 *
 * `path` and `mine` of a conflict are those computed by the rebase; `acceptTheirs`/`keepMine`
 * take that `path`. Items of id-keyed arrays are found again by id, so a later reorder by the user
 * does not break the resolution. `acceptTheirs` on a top-level key the server removed goes through
 * `reset(baseline)` + `setValues` (the only way to remove a top-level key) and is ignored while
 * the form is saving.
 *
 * `options` are read when a rebase is applied or a conflict is checked: inline literals are fine. Except
 * `itemLabel`, also compared by identity to name the open conflicts (see `UseFormRebaseOptions.itemLabel`): pass a
 * stable function. SSR-safe: no access to `window`/`document`.
 */
export function useFormRebase<Values extends object>(
  form: RebaseFormBinding<Values>,
  options: UseFormRebaseOptions<Values> = {},
): UseFormRebaseReturn<Values> {
  const [state, setState] = useState<RebaseState>(EMPTY);
  const [queued, setQueued] = useState<{ incoming: Values } | null>(null);

  // Synchronous mirrors, so several calls in one event compose.
  const stateRef = useRef(state);
  const queuedRef = useRef(queued);
  const formRef = useRef(form);
  const optionsRef = useRef(options);
  useInsertionEffect(() => {
    formRef.current = form;
    optionsRef.current = options;
  });
  /** Snapshot of the form in the previous effect run. */
  const observedRef = useRef<{ baseline: Values; values: Values; isSaving: boolean } | null>(null);
  /** Baseline set by this hook's own `reset`, not yet observed. */
  const ownBaselineRef = useRef<{ baseline: Values } | null>(null);
  /** The fields with a draft reported through `reportDraft` (#1092). Never state: a report renders nothing. */
  const draftsRef = useRef<DraftEntry[]>([]);

  const commitState = useCallback((next: RebaseState) => {
    if (stateRef.current === next) return;
    stateRef.current = next;
    setState(next);
  }, []);

  const isResolved = useCallback((record: ConflictRecord, values: Values): boolean => {
    const current = valueAt(values, record.segments);
    if (record.orderIdKey !== undefined) {
      return Array.isArray(current) && sameOrder(current, record.theirs as unknown[], record.orderIdKey);
    }
    return !decisionDiffer(optionsRef.current).differs(record.theirs, current, record.node);
  }, []);

  useIsomorphicLayoutEffect(() => {
    const prev = observedRef.current;
    observedRef.current = { baseline: form.baseline, values: form.values, isSaving: form.isSaving };
    const own = ownBaselineRef.current;
    ownBaselineRef.current = null;
    let next = stateRef.current;

    const drafts = draftsRef.current;
    if (prev) {
      const saved = prev.isSaving && !form.isSaving && form.saveError === null;
      const byOwnReset = own !== null && own.baseline === form.baseline;
      const rehydrated = form.baseline !== prev.baseline && !byOwnReset;
      const discarded = !byOwnReset && form.values === form.baseline && prev.values !== prev.baseline;
      if (saved || rehydrated || discarded) {
        next = EMPTY;
        // The same events end the watches: the server value they were about is saved over, or replaced.
        // A commit still on its way is not among these values: the wait for it goes on.
        for (const entry of drafts) {
          entry.watch = null;
          entry.expected = valueAt(form.values, entry.segments);
        }
      }
    }
    // A value of the user that has reached `values`, over a server value the field may not have shown (a committed value,
    // an earlier one that lands during a new draft, a step or a pick over a refused text): compared with it.
    const land = (values: Values) => {
      for (const entry of drafts) {
        if (!entry.pending && entry.open.length === 0 && !entry.hiding) continue;
        const mine = valueAt(values, entry.segments);
        if (Object.is(mine, entry.expected)) continue;
        const { watch } = entry;
        const differ = decisionDiffer(optionsRef.current);
        const node = nodeAt(differ, values, entry.segments);
        const agrees = watch !== null && node !== null && !differ.differs(watch.theirs, mine, node);
        // Not the user's value, which is still to come: a copy with the same content (an array or an object the app
        // computed again) or, with no commit on its way, a value that is the server's by `isEqual`.
        if (!decisionDiffer(NO_OPTIONS).differs(entry.expected, mine) || (agrees && !entry.pending)) {
          entry.expected = mine;
          continue;
        }
        entry.pending = false;
        entry.watch = null;
        if (!watch || !node || agrees) continue;
        const record = watchRecord(watch, mine, node, entry.segments, optionsRef.current.itemLabel);
        // As in a merge, a field is a conflict or an applied change, never both.
        const { appliedPath } = watch;
        const applied = next.applied.filter((entry) => entry.path !== appliedPath && !entry.path.startsWith(`${appliedPath}.`));
        next = { applied: applied.length === next.applied.length ? next.applied : applied, records: insertInOrder(next.records, record, values) };
      }
    };
    land(form.values);
    for (const entry of drafts) {
      if (entry.gone) continue;
      const path = pathIn(form.values, entry.segments);
      if (path !== null) entry.path = path;
      else {
        entry.gone = entry.open.length > 0;
        entry.dormant = false; // Its control is unmounted, or shows another item.
      }
    }
    draftsRef.current = drafts.filter((entry) => entry.open.length > 0 || entry.pending || entry.dormant);
    if (next.records.length > 0) {
      const open = next.records.filter((record) => !isResolved(record, form.values));
      if (open.length !== next.records.length) next = { applied: next.applied, records: open };
    }

    const pending = queuedRef.current;
    const apply = pending !== null && !form.isSaving;
    let merged: { incoming: Values; values: Values } | undefined;
    if (apply) {
      queuedRef.current = null;
      const { incoming } = pending;
      // The merge reads the form's latest state, not the one of this render: a change the form has queued and React
      // has not rendered yet (a `setValue` in `startTransition`) is merged as the user's, so the `reset` below never
      // replaces it with the server value in silence. A committed value among those changes lands first, and the merge
      // emits its conflict again in the order of the result.
      const latest = form.getLatest ? form.getLatest() : form;
      if (incoming !== latest.baseline) {
        land(latest.values);
        const { arrayIdKeys, labels, isEqual, itemLabel } = optionsRef.current;
        // The conflicts still open (`next.records`) go into the merge (#584), which emits again only those the user's
        // value still has.
        const { result, records } = rebaseCarrying(
          { baseline: latest.baseline, values: latest.values, incoming, arrayIdKeys, labels, isEqual, itemLabel },
          next.records,
        );
        ownBaselineRef.current = { baseline: incoming };
        merged = { incoming, values: result.values };
        watchDrafts(draftsRef.current, { baseline: latest.baseline, incoming, merged: result.values, records }, optionsRef.current);
        next = records.length === 0 && result.applied.length === 0 ? EMPTY : { applied: result.applied, records };
      }
    }
    // One batch: the form never renders `values === incoming` between `reset` and `setValues`.
    unstable_batchedUpdates(() => {
      if (apply) setQueued(null);
      if (merged) {
        form.reset(merged.incoming, KEEP_RESET_COUNT);
        if (merged.values !== merged.incoming) form.setValues(merged.values);
      }
      commitState(next);
    });
  });

  const rebase = useCallback((incoming: Values) => {
    const pending = queuedRef.current;
    if (pending ? pending.incoming === incoming : incoming === formRef.current.baseline) return;
    const next = { incoming };
    queuedRef.current = next;
    setQueued(next);
  }, []);

  // Refs only: a report never renders the host, and never changes `values`, `isDirty`, `applied` or `conflicts`.
  const reportDraft = useCallback((path: string, event: DraftEvent) => {
    if (typeof path !== 'string' || !isDraftEvent(event)) return;
    const { values } = formRef.current;
    const drafts = draftsRef.current;
    const ends = event === 'commit' || event === 'cancel';
    // First the draft of a row that left the form: the clean-up of its control reports from a path that is now the next
    // row's, whose own draft goes on.
    const gone = drafts.find((entry) => entry.gone && entry.path === path) ?? drafts.find((entry) => entry.gone && entry.open.includes(path));
    if (gone && ends) {
      endDraft(gone, path);
      if (gone.open.length === 0) draftsRef.current = drafts.filter((entry) => entry !== gone);
      return;
    }
    const segments = resolveDraftPath(values, path, optionsRef.current.arrayIdKeys);
    const found = segments ? drafts.find((entry) => !entry.gone && sameSegments(entry.segments, segments)) : undefined;
    /** The dormant draft that ended from this path, on the item it has now (or had when the rows moved: `away`). */
    const endedAt = (away: boolean) => drafts.find((other) => other.dormant && other.away === away && other.from === path);
    if (!ends) {
      if (!segments) return;
      let entry = found;
      if (event === 'resume') {
        // The same draft, shown again by `<Activity>` with its text, so with its watch: the one of the item, or, when the
        // rows moved under a control keyed by index, the one it started from this path.
        const own = found?.away ? undefined : found;
        entry = endedAt(true) ?? (own?.dormant ? own : (endedAt(false) ?? own));
      }
      if (!entry) {
        draftsRef.current.push({
          segments,
          path,
          open: [path],
          dormant: false,
          from: path,
          hiding: false,
          away: false,
          gone: false,
          pending: false,
          expected: undefined,
          watch: null,
        });
        return;
      }
      // After a `'cancel'`, a `'start'` is a new draft, typed from the value the field shows: the watch of the text that
      // was dropped ends, unless a commit is still on its way or that value may not be the server's.
      if (event === 'start' && entry.dormant && !entry.pending && !entry.hiding) entry.watch = null;
      // A second start from the same path is the same draft (a control may report every change). From another one, the
      // row moved and this may be the draft of a second control.
      if (!entry.open.includes(path)) entry.open.push(path);
      entry.dormant = false;
      return;
    }
    // A Field whose `name` moved with its row reports from the new path; one keyed by index reports from the path
    // it started from, now another item: that draft ends there, and its commit goes to an item no draft was about. An
    // entry of that item that is not open is not the draft that ends.
    const entry = found && found.open.length > 0 ? found : drafts.find((other) => other.open.includes(path));
    /** Until the content at the field differs from this one, the committed value has not reached the form. */
    const committed = (one: DraftEntry) => {
      one.dormant = false;
      one.expected = valueAt(values, one.segments);
      one.pending = true;
    };
    /** Committed to another item: no committed value left to compare, and no text kept for it. */
    const drop = (one: DraftEntry) => {
      one.dormant = false;
      if (one.open.length === 0 && !one.pending) draftsRef.current = drafts.filter((other) => other !== one);
    };
    if (!entry) {
      if (event === 'cancel') return;
      // A panel hidden with the focus in the field: `<Activity>` has ended its draft (`'cancel'`), then the browser takes
      // the focus out of it and the control commits. When the rows have moved between the two, its Field may not be
      // rendered yet and report from the old path: the item that had it and the one that has it are both compared. (A
      // control keyed by index reports the same, and its value goes to the second one.)
      const away = endedAt(true);
      if (away) (away === found ? committed : drop)(away);
      else for (const one of new Set([found, endedAt(false)])) if (one && !one.away) committed(one);
      return;
    }
    endDraft(entry, path);
    if (event === 'cancel') {
      if (entry.open.length > 0) return;
      // The control may be hidden by `<Activity>` with its text (an unmount reports the same). The entry stays, with its
      // watch, until a `'resume'` or a `'start'` tells which (see `DraftEntry.dormant`).
      entry.dormant = true;
      // A control has one draft: an earlier one that ended from this path is over (by its item it is still found, in case
      // its row moved there from here).
      for (const other of drafts) if (other.from === path) other.from = '';
      entry.from = path;
      entry.hiding = entry.watch !== null && !surelyShown(entry.watch.theirs);
      entry.away = entry !== found;
      return;
    }
    if (entry === found) committed(entry);
    else drop(entry);
  }, []);

  /** Open records, all of them or those on `path`. */
  const openRecords = useCallback(
    (path?: string) =>
      stateRef.current.records.filter(
        (record) => (path === undefined || record.conflict.path === path) && !isResolved(record, formRef.current.values),
      ),
    [isResolved],
  );

  const close = useCallback(
    (closed: readonly ConflictRecord[]) => {
      if (closed.length === 0) return;
      const current = stateRef.current;
      commitState({ applied: current.applied, records: current.records.filter((record) => !closed.includes(record)) });
    },
    [commitState],
  );

  const takeTheirs = useCallback(
    (records: readonly ConflictRecord[]) => {
      const f = formRef.current;
      // The patch is built on the form's latest state, as the merge (#1092): a change still queued in a transition (a
      // sibling under the same top-level key, a hydration) is not overwritten by values read from the last render.
      const latest = f.getLatest ? f.getLatest() : f;
      const latestValues = latest.values as PlainObject;
      let values: PlainObject = latestValues;
      let removesTopKey = false;
      let wholeValues = false;
      const done: ConflictRecord[] = [];
      for (const record of records) {
        let target: unknown;
        if (record.orderIdKey !== undefined) {
          const array = valueAt(values, record.segments);
          if (!Array.isArray(array)) {
            done.push(record);
            continue;
          }
          target = reorderedAs(array, record.theirs as unknown[], record.orderIdKey);
        } else target = record.theirs;
        if (record.segments.length === 0) {
          wholeValues = true;
          done.push(record);
          continue;
        }
        if (record.segments.length === 1 && target === MISSING) {
          if (f.isSaving) continue;
          removesTopKey = true;
        }
        const updated = setAt(values, record.segments, target, latest.baseline);
        if (updated !== UNREACHABLE) values = updated as PlainObject;
        done.push(record);
      }
      // This write is not the commit still on its way to a field: the wait for it goes on from the new value.
      for (const entry of draftsRef.current) {
        const value = valueAt(values, entry.segments);
        if (!Object.is(value, valueAt(latestValues, entry.segments))) entry.expected = value;
      }
      if (wholeValues) {
        if (f.isSaving) return;
        ownBaselineRef.current = { baseline: f.baseline };
        f.reset(); // the whole draft goes: a discard, counted as one (no `KEEP_RESET_COUNT`)
      } else if (removesTopKey) {
        // The rendered baseline: a hydration still queued (`latest.baseline` is then another record) is seen as one
        // when it renders, and ends the update's `applied` and the watches.
        ownBaselineRef.current = { baseline: f.baseline };
        const merged = values as Values;
        unstable_batchedUpdates(() => {
          f.reset(latest.baseline, KEEP_RESET_COUNT);
          f.setValues(merged);
        });
      } else if (values !== latestValues) {
        const patch: PlainObject = {};
        for (const key of Object.keys(values)) {
          if (values[key] !== latestValues[key]) patch[key] = values[key];
        }
        f.setValues(patch as Partial<Values>);
      }
      close(done);
    },
    [close],
  );

  const acceptTheirs = useCallback((path: string) => takeTheirs(openRecords(path)), [openRecords, takeTheirs]);
  const acceptAllTheirs = useCallback(() => takeTheirs(openRecords()), [openRecords, takeTheirs]);
  const keepMine = useCallback(
    (path: string) => close(stateRef.current.records.filter((record) => record.conflict.path === path)),
    [close],
  );

  // `itemLabel` by identity (as `isEqual` of `useChangeSummary`): the labels follow a new function at once.
  const { itemLabel } = options;
  const conflicts = useMemo<OpenRebaseConflict[]>(
    () =>
      state.records.filter((record) => !isResolved(record, form.values)).map((record) => openConflict(record, form.values, itemLabel)),
    [state.records, form.values, isResolved, itemLabel],
  );

  return {
    rebase,
    applied: state.applied,
    conflicts,
    acceptTheirs,
    keepMine,
    acceptAllTheirs,
    reportDraft,
    isPending: queued !== null && form.isSaving,
  };
}
