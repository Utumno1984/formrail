// The drafts that `useFormRebase` hears about through `reportDraft` (#1092): a text being typed in a control that
// commits on blur, which the form does not hold yet. A server update of such a field is applied as usual, and the
// field is watched: when the committed value reaches the form and differs from the server's, the overwrite becomes a
// conflict instead of a silent one. Nothing here writes the form or renders the host: the hook reads these records in
// its layout effect.
import {
  Differ,
  MISSING,
  NO_ID,
  ROOT,
  exposed,
  idMapKey,
  indexById,
  isPlainObject,
  itemId,
  labelPathOf,
  own,
  type DiffNode,
  type ItemLabelOption,
} from '../internal/structural-diff';
import type { UseFormRebaseReturn } from './types';
import { SOURCE, decisionDiffer, type ConflictRecord, type MergeOptions, type Segment } from './compute-rebase';

export type IdSegment = Extract<Segment, { idKey: string }>;

export const isIdSegment = (segment: Segment): segment is IdSegment => 'idKey' in segment;

export const findById = (items: readonly unknown[], segment: IdSegment): number => {
  const key = idMapKey(segment.id);
  return items.findIndex((item) => idMapKey(itemId(item, segment.idKey)) === key);
};

/** Value at `segments` under `root` (`MISSING` when a step is absent). */
export function valueAt(root: unknown, segments: readonly Segment[]): unknown {
  let current = root;
  for (const segment of segments) {
    if (isIdSegment(segment)) {
      if (!Array.isArray(current)) return MISSING;
      const index = findById(current, segment);
      if (index < 0) return MISSING;
      current = current[index];
    } else {
      if (!isPlainObject(current)) return MISSING;
      current = own(current, segment.key);
    }
  }
  return current;
}

/** The events of `reportDraft` (declared on `UseFormRebaseReturn`, not imported from core). */
export type DraftEvent = Parameters<UseFormRebaseReturn<object>['reportDraft']>[1];

export const isDraftEvent = (event: unknown): event is DraftEvent =>
  event === 'start' || event === 'resume' || event === 'commit' || event === 'cancel';

/** What the server did to a field while its draft was open: the merge applied it, and the hook watches the field. */
export interface DraftWatch {
  /** Value before the first update that reached the field during the draft (`MISSING` when absent). */
  base: unknown;
  /** Latest server value (`MISSING` when absent). */
  theirs: unknown;
  /** Path of the field in the `applied` entries of the last update that changed it. */
  appliedPath: string;
}

/**
 * One field with a draft, found by its segments (the id of every id-keyed item on the way).
 *
 * The rule of every decision taken from it: **in doubt, the watch stays**. The reports say neither what the field shows
 * (a text that was not accepted may hide the server value) nor which control sends them. A conflict too many costs a
 * click, an overwrite with no conflict loses the server value.
 */
export interface DraftEntry {
  segments: readonly Segment[];
  /** The path of the field in the last render that had it, before it was `gone`: the `name` of a Field that follows its row. */
  path: string;
  /**
   * The drafts open on the field, each between its `'start'` (or `'resume'`) and the `'commit'` or `'cancel'` that ends
   * it, as the path that opened it (the `name` of its Field then). More than one when the rows move under controls keyed
   * by index and the one now on this item opens its own.
   */
  open: string[];
  /**
   * Ended by a `'cancel'`, with its watch kept: a control hidden by `<Activity>` keeps its text, and reports `'resume'`
   * when shown again, which opens the same draft with that watch; or, hidden with the focus in it, a `'commit'` when the
   * browser then fires `blur`. A `'start'` opens a new draft instead, and ends the watch unless `hiding`. Watched like
   * an open draft meanwhile.
   */
  dormant: boolean;
  /** The path that ended the dormant draft (`''` once another draft has ended from it). */
  from: string;
  /**
   * Meaningful while dormant: the field may not show the server value: an update emptied it during the draft
   * (`surelyShown`), and the `'cancel'` of a refused text that gives the same empty value leaves that text on screen. The
   * next change of the field is compared, also one that comes with no draft (a step, a calendar pick). Until an update
   * that the field surely shows.
   */
  hiding: boolean;
  /**
   * Dormant, and the `'cancel'` came from a path that is now another item: the control is keyed by index and the rows
   * moved under its draft. Only a `'resume'` from that path is this draft again.
   */
  away: boolean;
  /**
   * Open when its item left the form: no field any more, only the one event still to come from its control (the
   * `'cancel'` of its unmount, or what ends the draft of a control keyed by index), which must not end the draft of
   * the item that took the place.
   */
  gone: boolean;
  /** After a `'commit'`, until the content at `segments` changes: the committed value has not reached the form yet. */
  pending: boolean;
  /** The value at `segments` that the user's has not replaced yet (meaningful while `pending` or watched). */
  expected: unknown;
  watch: DraftWatch | null;
}

/** A control with no draft shows `theirs`: not an empty value, which keeps a refused text on screen, nor an object, which may hold one. */
export const surelyShown = (theirs: unknown): boolean => theirs !== undefined && theirs !== '' && theirs !== MISSING && typeof theirs !== 'object';

/** Ends the open draft that `path` reports: the one opened from it, or the last (a Field whose row moved). */
export const endDraft = (entry: DraftEntry, path: string): void => {
  entry.open.splice(entry.open.indexOf(path), 1);
};

const INDEX = /^(?:0|[1-9]\d*)$/;

/**
 * The segments of `path` (the notation of `ChangeEntry.path`) in `values`, or `null` when the path cannot be followed:
 * empty, through a value that is neither a plain object nor an array, or an index that is not an item of its array.
 * An array item becomes an id segment when the array has an `arrayIdKeys` entry and every item a distinct id (the
 * merge then goes item by item); otherwise the path stops at the array, which the merge takes as one value. An object
 * key that holds a dot is found as one segment, as `ChangeEntry.path` writes it.
 */
export function resolveDraftPath(
  values: unknown,
  path: string,
  arrayIdKeys: Readonly<Record<string, unknown>> | undefined,
): readonly Segment[] | null {
  if (path === '') return null;
  const parts = path.split('.');
  const segments: Segment[] = [];
  let current = values;
  let schemaPath = '';
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (Array.isArray(current)) {
      if (!INDEX.test(part) || Number(part) >= current.length) return null;
      const idKey = arrayIdKeys && Object.hasOwn(arrayIdKeys, schemaPath) ? arrayIdKeys[schemaPath] : undefined;
      const items: readonly unknown[] = current;
      const byId = typeof idKey === 'string' && indexById(items, idKey) !== null && items.every((item) => itemId(item, idKey) !== NO_ID);
      if (!byId) return segments.length > 0 ? segments : null;
      const item = items[Number(part)];
      segments.push({ idKey, id: itemId(item, idKey) });
      current = item;
    } else if (isPlainObject(current)) {
      // The longest run of parts that is a key of this object (a key may hold a dot); one part when none is.
      let end = i;
      for (let j = parts.length - 1; j > i; j -= 1) {
        if (Object.hasOwn(current, parts.slice(i, j + 1).join('.'))) {
          end = j;
          break;
        }
      }
      const key = parts.slice(i, end + 1).join('.');
      i = end;
      segments.push({ key });
      schemaPath = schemaPath === '' ? key : `${schemaPath}.${key}`;
      current = own(current, key);
    } else return null;
  }
  return segments;
}

const sameSegment = (a: Segment, b: Segment): boolean =>
  isIdSegment(a) ? isIdSegment(b) && a.idKey === b.idKey && idMapKey(a.id) === idMapKey(b.id) : !isIdSegment(b) && a.key === b.key;

/** The path of the field at `segments` in `values`, or `null` when an id-keyed item on the way is not there. */
export function pathIn(values: unknown, segments: readonly Segment[]): string | null {
  const parts: string[] = [];
  let current = values;
  for (const segment of segments) {
    if (isIdSegment(segment)) {
      const index = Array.isArray(current) ? findById(current, segment) : -1;
      if (index < 0) return null;
      parts.push(String(index));
      current = (current as unknown[])[index];
    } else {
      parts.push(segment.key);
      current = isPlainObject(current) ? own(current, segment.key) : MISSING;
    }
  }
  return parts.join('.');
}

/** The same field. */
export const sameSegments = (a: readonly Segment[], b: readonly Segment[]): boolean =>
  a.length === b.length && a.every((segment, i) => sameSegment(segment, b[i]!));

/** One of the two is the other or an ancestor of it: a conflict on `a` covers a field at `b`, or is in it. */
export const overlaps = (a: readonly Segment[], b: readonly Segment[]): boolean => {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) if (!sameSegment(a[i]!, b[i]!)) return false;
  return true;
};

/**
 * The node of the field at `segments` in `values`, named as the merge names it (`differ` carries the `labels`), or
 * `null` when an id-keyed item on the way is not in `values`.
 */
export function nodeAt(differ: Differ, values: unknown, segments: readonly Segment[]): DiffNode | null {
  let node = ROOT;
  let current = values;
  for (const segment of segments) {
    if (isIdSegment(segment)) {
      const index = Array.isArray(current) ? findById(current, segment) : -1;
      if (index < 0) return null;
      current = (current as unknown[])[index];
      node = differ.indexChild(node, index, current, 'values');
    } else {
      node = differ.keyChild(node, segment.key);
      current = isPlainObject(current) ? own(current, segment.key) : MISSING;
    }
  }
  return node;
}

/** The conflict of a watched field whose committed value differs from the server's, shaped as a conflict of the merge. */
export function watchRecord(
  watch: DraftWatch,
  mine: unknown,
  node: DiffNode,
  segments: readonly Segment[],
  itemLabel: ItemLabelOption,
): ConflictRecord {
  const labelPath = itemLabel ? new Differ({ itemLabel, source: SOURCE }).labelPath(node) : labelPathOf(node);
  return {
    conflict: {
      path: node.path,
      label: labelPath.join(' > '),
      base: exposed(watch.base),
      mine: exposed(mine),
      theirs: exposed(watch.theirs),
      baseMissing: watch.base === MISSING,
      mineMissing: mine === MISSING,
      theirsMissing: watch.theirs === MISSING,
    },
    node,
    segments,
    orderIdKey: undefined,
    theirs: watch.theirs,
    labelPath,
  };
}

/**
 * The place of the field at `segments` in `values`, for the order of the conflicts: per step, the index of the key
 * among the keys of its object (after them when absent) or of the item in its array.
 */
function placeOf(values: unknown, segments: readonly Segment[]): number[] {
  const place: number[] = [];
  let current = values;
  for (const segment of segments) {
    if (isIdSegment(segment)) {
      const index = Array.isArray(current) ? findById(current, segment) : -1;
      place.push(index < 0 ? Number.MAX_SAFE_INTEGER : index);
      current = index < 0 ? MISSING : (current as unknown[])[index];
    } else {
      const keys = isPlainObject(current) ? Object.keys(current) : [];
      const index = keys.indexOf(segment.key);
      place.push(index < 0 ? Number.MAX_SAFE_INTEGER : index);
      current = isPlainObject(current) ? own(current, segment.key) : MISSING;
    }
  }
  return place;
}

// No tie-break on length: a conflict on a field and one on the value of its ancestor are never both open (a merge
// conflict that overlaps a watched field ends its watch, see `watchDrafts`). One on the order of its rows may be, and
// comes first, as in a merge.
const before = (a: readonly number[], b: readonly number[]): boolean => {
  for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
};

/** `records` with `record` inserted in the order of the form (`values`), as the merge orders its conflicts. */
export function insertInOrder(records: readonly ConflictRecord[], record: ConflictRecord, values: unknown): ConflictRecord[] {
  const place = placeOf(values, record.segments);
  const at = records.findIndex((other) => before(place, placeOf(values, other.segments)));
  return at < 0 ? [...records, record] : [...records.slice(0, at), record, ...records.slice(at)];
}

/**
 * After a merge: every field with a draft open (or dormant: hidden by `<Activity>` with its text, see
 * `DraftEntry.dormant`), or with a committed value that has not reached the form, whose value the server changed and
 * the merge applied (no conflict of the merge on it, in it or above it; one on the order of its rows says nothing of its
 * value) is watched. A field already watched keeps its `base` and takes the latest server value, whatever the field
 * showed in between. A merge conflict there ends the watch: the field held an edit, and the merge decided. `expected` follows the value the merge leaves, so that it is not taken for the
 * committed value.
 */
export function watchDrafts(
  drafts: readonly DraftEntry[],
  update: { baseline: unknown; incoming: unknown; merged: unknown; records: readonly ConflictRecord[] },
  options: MergeOptions,
): void {
  const { baseline, incoming, merged, records } = update;
  let differ: Differ | undefined;
  for (const entry of drafts) {
    if (entry.gone) continue;
    const { segments } = entry;
    entry.expected = valueAt(merged, segments);
    if (records.some((record) => record.orderIdKey === undefined && overlaps(record.segments, segments))) {
      entry.watch = null;
      continue;
    }
    differ ??= decisionDiffer(options);
    const node = nodeAt(differ, merged, segments);
    if (!node) {
      // The item is not in the form any more: there is no field left to watch.
      entry.watch = null;
      continue;
    }
    const base = valueAt(baseline, segments);
    const theirs = valueAt(incoming, segments);
    if (!differ.differs(base, theirs, node)) continue;
    entry.watch = { base: entry.watch ? entry.watch.base : base, theirs, appliedPath: node.path };
    if (surelyShown(theirs)) entry.hiding = false;
  }
}
