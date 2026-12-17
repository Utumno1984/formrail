import type { ChangeEntry, ChangeSummaryOptions } from '../change-summary/types';

/**
 * Options of `computeRebase`: a three-way merge of `incoming` (a new version of the record from
 * the server) into `values` (the user's draft), both descending from `baseline`.
 *
 * ## "Touched" = different from the baseline
 *
 * A path is **touched** when `values` differs from `baseline` there, with the same rules as
 * `isDirty` of core's `useObjectPageForm` and `computeChangeSummary` (see "No value" rule and
 * "Default leaf comparison" on `ChangeSummaryOptions`: `''`, `null`, `undefined` and a missing key
 * are four distinct values). It is not a focus or typing flag: a field edited and then brought
 * back to its baseline value is not touched and takes the incoming value.
 *
 * ## Rule per path
 *
 * For a leaf, for an array without id key (a block) and for any node whose comparison is decided by
 * `isEqual` (`true`/`false`), "changed" meaning "different from `baseline`":
 *
 * | user (`values`) | server (`incoming`) | result | `applied` | `conflicts` |
 * |---|---|---|---|---|
 * | not changed | not changed | `incoming` | — | — |
 * | not changed | changed | `incoming` | the entries of `baseline` → `incoming` | — |
 * | changed | not changed | `values` | — | — |
 * | changed | changed to the same value | `values` | — | — |
 * | changed | changed to a different value | `values` | — | one conflict |
 *
 * A plain object changed by both sides is merged key by key with the same rule (keys of `values`
 * first, then the keys only in `incoming`); a key absent from the result is absent from the
 * merged object. Both sides plain objects is enough to descend: a `baseline` side that is Absent
 * (`undefined`, `null`, missing) gives Absent children. Any other pair changed by both sides
 * differently (type change, `Date`, `Map`, class instance, one side Absent) is one conflict on the
 * node.
 *
 * ## Arrays with an id key (`arrayIdKeys`)
 *
 * Merged item by item, items matched by id (same rules as `ChangeSummaryOptions.arrayIdKeys`):
 * - an item in all three sides is merged with the rule per path (on its fields);
 * - added by the server → added; added by the user → kept; added by both with the same id → one
 *   item, merged with the rule per path on its fields against an absent baseline;
 * - removed by the server and not touched by the user → removed (an `applied` entry `removed`);
 *   removed by the server **and** touched by the user → the user's item stays, one conflict on
 *   the item (`theirsMissing: true`);
 * - removed by the user and not changed by the server → removed; removed by the user **and**
 *   changed by the server → stays removed, one conflict on the item (`mineMissing: true`); removed
 *   by both → removed.
 *
 * **Order**: "the order" of a side is the relative order of the items it shares with `baseline`.
 * The user's order wins when the user changed it, otherwise the server's. The items that order does
 * not place (added by the other side, or kept after a conflict) go after their immediate
 * predecessor in the list of their side when that predecessor is in the result, otherwise at the
 * end (the first item of its list has no predecessor: at the end). Order changed by both sides in
 * different ways → the user's order and one conflict on the array path (order only: `base`,
 * `mine`, `theirs` are then the lists of ids of `baseline`, `values` and `incoming`, in their order).
 *
 * An array under an id key that holds an item without id (or that is not an object), or a
 * duplicate id, on any side is merged as a block (development `console.warn`, once per path).
 *
 * ## Paths of entries and conflicts
 *
 * Same notation as `ChangeEntry.path`. Indexes are positions in the result `values`; a `removed`
 * entry uses its index in `baseline`; a conflict on an item kept out of the result (removed by the
 * user) uses its index in `incoming`.
 */
export interface RebaseOptions<Values extends object> {
  /** Last saved or hydrated version known to the form (e.g. `useObjectPageForm().baseline`). */
  baseline: Values;
  /** The user's current values (e.g. `useObjectPageForm().values`). */
  values: Values;
  /** New version from the server; it becomes the new baseline. */
  incoming: Values;
  /** Same semantics as `ChangeSummaryOptions.arrayIdKeys`. */
  arrayIdKeys?: ChangeSummaryOptions<Values>['arrayIdKeys'];
  /** Same semantics as `ChangeSummaryOptions.labels` (labels of `applied` and `conflicts`). */
  labels?: ChangeSummaryOptions<Values>['labels'];
  /**
   * Same semantics as `ChangeSummaryOptions.isEqual`, called on the pairs (`baseline`, `values`),
   * (`baseline`, `incoming`) and (`values`, `incoming`) with the concrete path. A node on which it
   * returns `true` or `false` for any pair is never descended into: it follows the rule per path
   * as a whole.
   */
  isEqual?: ChangeSummaryOptions<Values>['isEqual'];
  /**
   * Same semantics as `ChangeSummaryOptions.itemLabel` (return value, development warning, an
   * exception reaching the caller), for the array-item segments of the labels of `applied` and
   * `conflicts`: `Line items > Item 2 (Chair) > Quantity` instead of `Line items > Item 2 > Quantity`.
   *
   * Which item it receives (`ItemLabelContext.side` keeps its two values):
   * - `'values'` for an item present in the result `values`, as it is there (the merged item, so a
   *   name the server changed reads as the server's), with its index there: an item kept, merged,
   *   added by either side, or removed by the server and kept because the user touched it
   *   (`theirsMissing`);
   * - `'baseline'` for an item that exists only in a baseline: removed by the server and not touched
   *   (an `applied` entry `removed`), the item of `baseline` at its index there; removed by the user
   *   and changed by the server (`mineMissing`), the item of `incoming` (the new baseline) at its
   *   index there.
   *
   * Lazy as in `computeChangeSummary`: called only for the item segments of an entry of `applied` or
   * of a conflict, at most once per item and value of `isLastSegment` in one call, never while the
   * merge only decides whether a subtree changed. An order-only conflict on an array has no item
   * segment of that array.
   */
  itemLabel?: ChangeSummaryOptions<Values>['itemLabel'];
}

/**
 * A path changed by both the user and the server, to different values. The result keeps the
 * user's value (`mine`). `*Missing` tell a missing key (or an item without counterpart) from a key
 * present with value `undefined`, as `beforeMissing`/`afterMissing` of `ChangeEntry`.
 */
export interface RebaseConflict {
  /** Same notation as `ChangeEntry.path` (see "Paths" on {@link RebaseOptions}). */
  path: string;
  /** `labelPath.join(' > ')` as in `ChangeEntry.label`. */
  label: string;
  /** Value in `baseline`. */
  base: unknown;
  /** Value in the user's `values` (kept in the result). */
  mine: unknown;
  /** Value in `incoming`. */
  theirs: unknown;
  /** `true` when `baseline` has no key (or no array item) at this path: `base` is then `undefined`. */
  baseMissing: boolean;
  /** `true` when the user's `values` have no key (or no array item) at this path: `mine` is then `undefined`. */
  mineMissing: boolean;
  /** `true` when `incoming` has no key (or no array item) at this path: `theirs` is then `undefined`. */
  theirsMissing: boolean;
}

/**
 * An open conflict as `useFormRebase` returns it: the conflict of the rebase plus where its field is NOW.
 * Items of id-keyed arrays are found again by id, so after the user moves, removes or adds items above it,
 * `currentPath` and `labelPath` (and `label`) name the same item at its new position, while `path` stays the
 * key that `acceptTheirs` / `keepMine` take. An item the user removed has no current position: `currentPath`
 * is then `path`.
 */
export interface OpenRebaseConflict extends RebaseConflict {
  /** Same notation as `path`, with the current index of every id-keyed item on the way. Use it to find the field. */
  currentPath: string;
  /**
   * One label per segment of `currentPath` (`Item N` for an array item, unless `itemLabel` names it), as
   * `ChangeEntry.labelPath`; `label` is their join.
   */
  labelPath: string[];
}

/** Return value of `computeRebase`. */
export interface RebaseResult<Values> {
  /**
   * Values after the merge (the user's new draft). `incoming` itself when `values` is not touched
   * anywhere; `values` itself when `incoming` does not differ from `baseline`.
   */
  values: Values;
  /** The new baseline: always `incoming` (same reference). */
  baseline: Values;
  /**
   * Changes of the server applied to paths the user did not touch: the `ChangeEntry` list of
   * `baseline` → `incoming` on those paths (`before` = baseline, `after` = incoming). A reorder
   * gives no entry, as in `computeChangeSummary`.
   */
  applied: ChangeEntry[];
  /** Paths changed by both sides differently, in depth-first order of the result. */
  conflicts: RebaseConflict[];
}

/**
 * The part of a form that `useFormRebase` reads and drives. Core's `useObjectPageForm()` return value is
 * one as is (no cast, no wrapper); a form of another library (React Hook Form, TanStack Form) needs a
 * binding that keeps this contract:
 *
 * - `baseline` and `values` are snapshots, never mutated in place: a new object whenever the content
 *   changes, the same object while it does not. The hook compares them by identity.
 * - `reset(newBaseline)` makes both `baseline` and `values` the object passed (the same reference, from the
 *   next render on); `reset()` makes `values` the current `baseline`. Neither is a user edit. To apply an update
 *   of the server the hook adds a second argument, `{ keepResetCount: true }`: this reset is not a discard. It is for
 *   a form that counts its resets to mount controls again (`resetCount` of core's form), which leaves the count as
 *   it is: a binding that wraps that form passes it on. Any other binding can ignore it, and a `reset` that takes
 *   `newBaseline` only is complete.
 * - `values === baseline` (the same object) **only after a `reset`**. The hook reads that identity as a
 *   discard and clears the open conflicts and `applied`, as after `reset()`. When the user brings the
 *   values back to the baseline content by hand (typing the old value again), `values` must stay a
 *   different object: a binding that hands back `baseline` for values equal in content turns that
 *   gesture into a discard.
 * - A new `baseline` object that the hook did not set itself (through its own `reset`) is read as a
 *   rehydration: the open conflicts and `applied` are cleared. So `baseline` changes identity only when it
 *   really changes (hydration, save, `reset`), never because the binding re-creates an object with the
 *   same content (on every render, or by cloning what the form library returns).
 * - `setValues(patch)` merges the top-level keys of `patch` into `values` (shallow, like `Object.assign`).
 *   Called right after `reset(newBaseline)` in the same batch, it applies on top of that reset, and no
 *   render shows the values of the reset alone.
 * - `isSaving` is `true` while a save is in flight; `saveError` is `null` when the last save did not fail.
 * - `getLatest()` (optional) returns the latest `baseline` and `values`, including changes React has not rendered yet.
 *   A form that keeps its values in React state needs it: a change made in `startTransition` (a control whose change
 *   callback the app applies in a transition) can still be queued when the hook applies an update. Without
 *   `getLatest` the merge reads `baseline` and `values` as rendered, and the `reset` that applies the update comes
 *   after that change in React's queue, so the server value replaces it with no conflict. `acceptTheirs` and
 *   `acceptAllTheirs` build their patch on it too: without it, a change still queued under the same top-level key (a
 *   sibling of the accepted field) is overwritten. Core's form provides it. A
 *   binding over a synchronous external store (React Hook Form, TanStack Form) can leave it out: its `values` is
 *   never behind the store when the hook reads it.
 */
export interface RebaseFormBinding<Values extends object> {
  /** Last saved or hydrated version (the base of the merge). */
  baseline: Values;
  /** The user's current values. */
  values: Values;
  /** `true` while a save is in flight: a rebase is then queued. */
  isSaving: boolean;
  /** Error of the last save, `null` when there is none (a save that settles with `null` clears the conflicts). */
  saveError: unknown;
  /**
   * `reset(newBaseline)` hydrates (baseline and values become `newBaseline`); `reset()` discards the edits.
   * `options` can be ignored, except by a binding that wraps core's form (see the contract above).
   */
  reset: (newBaseline?: Values, options?: { keepResetCount?: boolean }) => void;
  /** Shallow merge of top-level fields into `values`. */
  setValues: (patch: Partial<Values>) => void;
  /**
   * The latest `baseline` and `values`, changes not rendered yet included (see the contract above). Optional: without
   * it the merge reads `baseline` and `values` as rendered.
   */
  getLatest?: () => { baseline: Values; values: Values };
}

/** Options of `useFormRebase` (the merge options of {@link RebaseOptions}). */
export interface UseFormRebaseOptions<Values extends object> {
  /** Same as `RebaseOptions.arrayIdKeys`: the key that identifies the items of an array, per array path. */
  arrayIdKeys?: RebaseOptions<Values>['arrayIdKeys'];
  /** Same as `RebaseOptions.labels`: label overrides of the path segments. */
  labels?: RebaseOptions<Values>['labels'];
  /** Same as `RebaseOptions.isEqual`: replaces the equality of two leaf values. */
  isEqual?: RebaseOptions<Values>['isEqual'];
  /**
   * Same as `RebaseOptions.itemLabel` (see `ChangeSummaryOptions.itemLabel`): names the array items in the labels
   * of `applied` and `conflicts`. The labels of `applied` are those of the rebase. Those of an open conflict are
   * named at its current position (see {@link OpenRebaseConflict}): the item as it is NOW in `form.values`
   * (`side: 'values'`, its current index), so a row the user moved, or whose name field the user edited, reads as
   * it is now; an item that is not in `form.values` any more keeps the label of the rebase.
   *
   * Compared by identity, like `isEqual` of `useChangeSummary`: a stable function (module scope or `useCallback`)
   * keeps the `conflicts` array between renders until `form.values` or the open conflicts change; a new function
   * names the open conflicts again, so an inline one gives a new `conflicts` array on every render. An exception
   * thrown by it is thrown by the render (or by the layout effect that applies the rebase).
   */
  itemLabel?: RebaseOptions<Values>['itemLabel'];
}

/** Return value of `useFormRebase`. */
export interface UseFormRebaseReturn<Values extends object> {
  /**
   * Merges `incoming` into the form: `form.baseline` becomes `incoming`, `form.values` the merged
   * values. Applied after the render in which it is called; while `form.isSaving` it is queued
   * (only the latest `incoming`) and applied when the save settles, against the baseline the save
   * left. Calling it with the current `form.baseline` (or the object already queued) does nothing,
   * so it can be called on every render or in an effect on the data. Stable identity.
   */
  rebase: (incoming: Values) => void;
  /** `applied` of the last rebase (not accumulated across rebases), until the form is saved or reset. */
  applied: ChangeEntry[];
  /**
   * Open conflicts, accumulated across rebases until they are resolved (see the lifecycle on `useFormRebase`), with
   * their current position (see {@link OpenRebaseConflict}).
   */
  conflicts: OpenRebaseConflict[];
  /** The field (or item, or order) takes the server value and the conflict is closed. Stable identity. */
  acceptTheirs: (path: string) => void;
  /** Closes the conflict and leaves the user's value. Stable identity. */
  keepMine: (path: string) => void;
  /** `acceptTheirs` on every open conflict, in one update. Stable identity. */
  acceptAllTheirs: () => void;
  /**
   * Tells the hook that a control which commits on blur has a draft: a text being typed that the form does not hold
   * yet. `path` is the field's path in the notation of `RebaseConflict.path` (the `name` of its Field). Pass it as
   * `onDraft` of core's `ValidationProvider`, whose Fields forward the reports of their controls, or call it from a
   * control outside a Field. An update of a field with a draft is applied as usual (listed in `applied`), and when the
   * committed value reaches the form and differs from the server's, the field becomes a conflict instead of a silent
   * overwrite (see "Text the form does not hold yet" on `useFormRebase`).
   *
   * - `'start'`: the user changes the text. Report it once per draft, at the first change: one more from the same path
   *   does nothing, but when an update has moved the row meanwhile, one from the new path reads as the draft of a second
   *   control, which no `'commit'` would end (a later edit may then be a conflict too many). After a `'cancel'`, a new
   *   draft: the watch of the one that ended is over, unless an update emptied the field during it (the field may still
   *   show a text that was not accepted, instead of the server value).
   * - `'commit'`: the draft ends and the control calls its change callback (just before it), also with the empty value
   *   of a text it did not accept. After the `'cancel'` of a hiding by `<Activity>`, the commit of the draft it ended: the
   *   browser fires `blur` when the focused field is hidden already.
   * - `'cancel'`: the draft ends and the change callback is not called (an equal value, a blocked field, a native
   *   reset, an unmount, a hiding by `<Activity>`).
   * - `'resume'`: the control is shown again by `<Activity>` with the text it kept: the draft that the `'cancel'` of
   *   its hiding ended opens again, still watched, and an update that came while it was hidden is watched too.
   *
   * A `'cancel'` with no draft open, a `'commit'` with none open and none ended by a `'cancel'`, a path that cannot be
   * followed in `form.values`, or another event, does nothing. A report alone never renders the host and never changes
   * `values`, `applied` or `conflicts`. Stable identity.
   */
  reportDraft: (path: string, event: RebaseDraftEvent) => void;
  /** `true` while a rebase is queued because a save is in flight. */
  isPending: boolean;
}

/**
 * The events of `UseFormRebaseReturn.reportDraft`: the same strings as core's `DraftEvent`, declared here because
 * `@formrail/pro/engine` works with no core package installed.
 */
type RebaseDraftEvent = 'start' | 'resume' | 'commit' | 'cancel';
