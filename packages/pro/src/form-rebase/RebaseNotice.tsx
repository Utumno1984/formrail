import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import { Button, MessageStrip, cn, composeRefs } from '@formrail/core';
import { KEYBOARD_INSET_EVENT } from '@formrail/core/internal';
import {
  distinctValueTexts,
  formatChangeValueAt,
  isMutedValue,
  type FormatChangeValueOptions,
} from '../change-summary/format-change-value';
import type { ChangeEntry } from '../change-summary/types';
import { useIsomorphicLayoutEffect } from '../internal/use-isomorphic-layout-effect';
import type { RebaseConflict } from './types';

/** Texts of `<RebaseNotice />` (all overridable through `labels`). */
export interface RebaseNoticeLabels {
  /** Title of the notice, first sentence of the announcement. Default "This record was updated while you were editing." */
  title: string;
  /**
   * The count of server changes applied. Default `1 field was updated.` / `N fields were updated.` Also the
   * summary of the expandable list of fields (more than three), and the whole text when `labels.applied` is
   * overridden without `labels.appliedFields` (the notice then keeps counting, as before).
   */
  applied: (count: number) => string;
  /**
   * Names the applied fields, from one up to three of them, with the label of each. Default `Price was updated.` /
   * `Price and Stock were updated.` / `Price, Stock and Tax were updated.` Beyond three the notice shows `applied(count)`
   * and a list of the fields with the value before and after, closed until the user opens it.
   */
  appliedFields: (labels: string[]) => string;
  /** Accessible name of the list of applied fields. Default `Updated fields`. */
  appliedList: string;
  /** Before the value the field had in the previous version. Default `Before`. */
  appliedBefore: string;
  /** Before the value the field has in the new version. Default `Now`. */
  appliedAfter: string;
  /** Above the conflicts. Default `1 field you edited was also changed on the server.` / `N fields you edited were also changed on the server.` */
  conflicts: (count: number) => string;
  /** Accessible name of the list of conflicts. Default `Conflicts`. */
  conflictList: string;
  /** Before the user's value. Default `Yours`. */
  mine: string;
  /** Before the server's value. Default `Server`. */
  theirs: string;
  /** A side that has no value (an item removed, a key absent on that side). Default `Removed`. */
  missing: string;
  /** Visible text of the button that takes the server value. Default `Use server value`. */
  acceptTheirs: string;
  /** Accessible name of that button, with the conflict's label. Default `Use server value for <label>`. */
  acceptTheirsFor: (label: string) => string;
  /** Visible text of the button that keeps the user's value. Default `Keep mine`. */
  keepMine: string;
  /** Accessible name of that button, with the conflict's label. Default `Keep mine for <label>`. */
  keepMineFor: (label: string) => string;
  /** The button that takes every server value (shown from two conflicts up). Default `Use all server values`. */
  acceptAllTheirs: string;
  /** Shown and announced while an update waits for a save in flight. Default "Applying server update after saving…". */
  pending: string;
  /**
   * Announced when a pending update, once applied, changed nothing (the server holds what was saved). Default
   * "Server update applied after saving: no field changed."
   */
  pendingNoChanges: string;
  /**
   * Appended in parentheses to the server's value when both values still read the same with
   * their contents written out (two class instances, a difference past the truncation). Default `contents differ`.
   */
  contentsDiffer: string;
}

export const DEFAULT_REBASE_NOTICE_LABELS: RebaseNoticeLabels = {
  title: 'This record was updated while you were editing.',
  applied: (count) => (count === 1 ? '1 field was updated.' : `${count} fields were updated.`),
  appliedFields: (names) =>
    names.length < 2 ? `${names.join('')} was updated.` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} were updated.`,
  appliedList: 'Updated fields',
  appliedBefore: 'Before',
  appliedAfter: 'Now',
  conflicts: (count) =>
    count === 1
      ? '1 field you edited was also changed on the server.'
      : `${count} fields you edited were also changed on the server.`,
  conflictList: 'Conflicts',
  mine: 'Yours',
  theirs: 'Server',
  missing: 'Removed',
  acceptTheirs: 'Use server value',
  acceptTheirsFor: (label) => `Use server value for ${label}`,
  keepMine: 'Keep mine',
  keepMineFor: (label) => `Keep mine for ${label}`,
  acceptAllTheirs: 'Use all server values',
  pending: 'Applying server update after saving…',
  pendingNoChanges: 'Server update applied after saving: no field changed.',
  // A literal, not `DEFAULT_VALUE_LABELS.contentsDiffer`: a member read at module level is never tree-shaken.
  contentsDiffer: 'contents differ',
};

export interface RebaseNoticeProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'title' | 'role'> {
  /** The server changes applied to fields the user did not touch: `useFormRebase().applied`. Counted, not listed. */
  applied: readonly ChangeEntry[];
  /** The open conflicts, `useFormRebase().conflicts`: each with both values and the two choices. */
  conflicts: readonly RebaseConflict[];
  /** "Use server value": typically `useFormRebase().acceptTheirs`, called with the conflict's `path`. */
  onAcceptTheirs: (path: string) => void;
  /** "Keep mine": typically `useFormRebase().keepMine`, called with the conflict's `path`. */
  onKeepMine: (path: string) => void;
  /** "Use all server values" (shown from two conflicts up): typically `useFormRebase().acceptAllTheirs`. */
  onAcceptAllTheirs: () => void;
  /** `useFormRebase().isPending`: an update is waiting for a save in flight. */
  pending?: boolean;
  /** Overrides of the texts, merged with {@link DEFAULT_REBASE_NOTICE_LABELS}. */
  labels?: Partial<RebaseNoticeLabels>;
  /**
   * Replaces the default text of a value: the same function as `ChangeSummary`'s `renderValue`. Called for
   * each value shown, with the value and the conflict as a change from the user's value to the server's
   * (`kind: 'changed'`, `before` = `mine`, `after` = `theirs`; `labelPath` = the conflict's own for an open conflict of
   * `useFormRebase`, the label split on ` > ` for a conflict of `computeRebase`).
   * Never called for a side with no value (`mineMissing` / `theirsMissing`): that side reads `labels.missing`.
   */
  renderValue?: (value: unknown, entry: ChangeEntry) => ReactNode;
  /** BCP 47 locale of the default number and date formatting. Default: the runtime locale. */
  locale?: string;
  /** IANA time zone of the default date formatting. Default: the runtime time zone. */
  timeZone?: string;
  /**
   * Where the focus goes when a choice closes the last conflict and nothing of the notice is left to focus:
   * typically the field the conflict was about (its control, found with the conflict's `currentPath` for an
   * open conflict of `useFormRebase`). Called with the conflict as it was when chosen. Without it (or when it
   * returns nothing), the focus goes back to where it was before entering the notice.
   *
   * The field may be gone: after "Use server value" on an item the server removed, that item is removed from the
   * form, and the `currentPath` read at the choice names the item that took its place (the next one). Return a
   * live element in that case too (that next item, else the previous one, else a control that is always there):
   * when the notice has nothing left to show it unmounts, and with no target and no element to go back to the
   * focus would be left on `<body>`.
   */
  focusTargetFor?: (conflict: RebaseConflict) => HTMLElement | null | undefined;
  /**
   * The scroll container whose content in view must not move (see "Layout"). Default: the nearest scroll
   * container around the notice. Pass it when the notice sits OUTSIDE that container, right above it (the
   * recommended place: the notice stays in view and the content does not move).
   */
  scrollContainerRef?: RefObject<HTMLElement | null>;
}

const RN = 'rop-pro-rebase-notice';
const NO_BREAK_SPACE = '\u00a0';
/** Inline custom property holding the fade height measured for the cut row (read by the stylesheet after the public one). */
const FIT_FADE = '--_rop-pro-rebase-fit-fade';
/** Inline custom property holding the height the list is cut to; the stylesheet never lets it exceed the CSS cap. */
const SNAP = '--_rop-pro-rebase-snap';
/** Marks the invisible grid item that is as tall as the whole content (rows and gaps), see `AppliedList`. */
const CONTENT_PROBE = 'rop-pro-rebase-notice__applied-content';

/**
 * Where to cut a list that does not fit under its cap. `rows` are the vertical extents of the rows in the scroll
 * content (top, bottom), `cap` the height the stylesheet allows. The cut goes through the middle of the row that
 * crosses the cap, so it is always visible and never a sliver of a few pixels. When the middle of that row is
 * below the cap (the cap falls in its upper half, or in the gap before it) the cut goes through the middle of the
 * previous row that fits, the first row included, so the box never exceeds the cap. Returns `null` when there is
 * nothing to snap to: the content fits (the last row ends at or above the cap), or the first row itself crosses the
 * cap (a single row taller than the cap keeps the cap).
 */
export function snapListHeight(rows: readonly (readonly [number, number])[], cap: number): number | null {
  if (!Number.isFinite(cap)) return null;
  const last = rows[rows.length - 1];
  if (last === undefined || last[1] <= cap) return null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const [top, bottom] = rows[i]!;
    if (top >= cap) continue;
    // Only the first row crossing the cap leaves nothing to snap to; a later one cuts the row before it.
    if (i === 0 && bottom > cap) return null;
    const middle = top + (bottom - top) / 2;
    if (middle <= cap) return middle;
  }
  return null;
}

const frame = (callback: () => void): number =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(callback) : (setTimeout(callback, 0) as unknown as number);
const cancelFrame = (id: number): void => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

/**
 * The list of applied fields. Its height is capped by the stylesheet at `min(--rop-pro-rebase-applied-max-height,
 * 40dvh)` (the CSS cap), whatever the number of fields; a list that fits is not affected. When the content is taller
 * than the CSS cap the list scrolls on its own, and its height is moved down to the middle of a row (the custom
 * property `--_rop-pro-rebase-snap`, which the stylesheet clamps to the CSS cap: the list is never taller than it, so
 * a lower cap takes effect at once, whatever the row height: wrapped labels, stacked Before/Now, coarse pointer). The
 * CSS cap is read from the computed style each time, never deduced, with the snap taken off first, so a measure never
 * depends on the previous one. When even the first row is taller than the cap there is nothing to cut in half and the
 * cap stays.
 *
 * A measure runs when the details open, on window resize, and whenever one of two invisible boxes changes size: a probe
 * as tall as the CSS cap, and a grid item that spans every row of the list and so is as tall as the whole content, gaps
 * and margins included (the list itself is not observed: its height is the result of the measure, and nothing about it
 * can change without one of the two probes changing too). The cap probe is what notices a cap that goes up (a new value of the
 * custom property, a taller viewport): the snapped list itself would not change size then. The content probe is what
 * notices anything that moves the rows without the list changing size (an image or a web font arriving, a class, a gap
 * or a style sheet changing, a narrower container). A `MutationObserver` on the content covers the rest. Known limit: a
 * CSS `zoom` or `transform: scale` on an ancestor is compensated for with the ratio between the box and its layout
 * height, within a couple of percent of rounding.
 *
 * The list is a tab stop only while it really scrolls (`scrollHeight > clientHeight`) or while it holds the focus (the
 * focus would fall to the body otherwise; the state is read again on blur), never inferred from the number of fields.
 * Before the first measure, and on the server, it is not a tab stop. `data-more` marks that rows are still hidden
 * below (the stylesheet fades the bottom).
 *
 * Custom properties (set them on the notice or any ancestor):
 * - `--rop-pro-rebase-applied-max-height` (default `20rem`, about 4 to 5 rows): the height cap, itself limited to 40dvh; the edge is then
 *   moved up to the middle of a row. `none` is not valid inside `min()`: to lift the cap use a large value, such as
 *   `1000rem`.
 * - `--rop-pro-rebase-applied-fade`: the height of the fade at the bottom while rows are hidden. Without a value the
 *   fade covers only the cut row (measured: from its top, just under the divider of the last whole row, to the edge),
 *   so every whole row stays at full contrast; when the cut cannot be moved to the middle of a row (a single row taller
 *   than the cap) it is `4.5rem`. When you set it, your value always wins over the measured one. `0` without a unit
 *   invalidates the whole mask: write `0px` to switch the fade off.
 */
function AppliedList({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const capProbe = useRef<HTMLSpanElement>(null);
  const contentProbe = useRef<HTMLLIElement>(null);
  const [state, setState] = useState({ scrolls: false, more: false });
  const [focused, setFocused] = useState(false);
  /** Only the state: the overflow and whether rows are hidden below (cheap, safe on every scroll event). */
  const read = useCallback(() => {
    const el = ref.current;
    if (el === null) return;
    const scrolls = el.scrollHeight > el.clientHeight + 1;
    const more = scrolls && el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setState((prev) => (prev.scrolls === scrolls && prev.more === more ? prev : { scrolls, more }));
  }, []);
  /** Re-snap the list to the middle of a row, then read the state. */
  const measure = useCallback(() => {
    const el = ref.current;
    if (el === null) return;
    const scrollTop = el.scrollTop;
    // The CSS cap as the stylesheet says it: with no snap, the computed max-height is the cap itself.
    el.style.removeProperty(SNAP);
    const cap = parseFloat(getComputedStyle(el).maxHeight);
    const box = el.getBoundingClientRect();
    // A CSS zoom or scale on an ancestor makes the rects larger than the layout units the cap is in.
    const ratio = el.offsetHeight > 0 ? box.height / el.offsetHeight : 1;
    const scale = Math.abs(ratio - 1) > 0.02 ? ratio : 1;
    const origin = box.top - el.scrollTop * scale;
    const rows = Array.from(el.children)
      .filter((row) => row !== contentProbe.current)
      .map((row): [number, number] => {
        const rect = row.getBoundingClientRect();
        return [(rect.top - origin) / scale, (rect.bottom - origin) / scale];
      });
    const snapped = snapListHeight(rows, cap);
    if (snapped === null) {
      el.style.removeProperty(FIT_FADE);
    } else {
      el.style.setProperty(SNAP, `${snapped}px`);
      // The fade covers the cut row only: from its top (just under the divider of the last whole row) to the edge.
      const cut = rows.find(([top, bottom]) => top < snapped && bottom > snapped);
      if (cut === undefined) el.style.removeProperty(FIT_FADE);
      else el.style.setProperty(FIT_FADE, `${snapped - cut[0]}px`);
    }
    el.scrollTop = scrollTop;
    read();
  }, [read]);
  useIsomorphicLayoutEffect(() => {
    measure();
    const el = ref.current;
    if (el === null) return undefined;
    // Observer callbacks measure on the next frame, once: a measure that resizes what is observed from inside the
    // callback would raise the browser's "ResizeObserver loop" error.
    let pending: number | null = null;
    const later = () => {
      if (pending !== null) return;
      pending = frame(() => {
        pending = null;
        measure();
      });
    };
    const details = el.closest('details');
    details?.addEventListener('toggle', measure);
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
    if (capProbe.current !== null) observer?.observe(capProbe.current);
    if (contentProbe.current !== null) observer?.observe(contentProbe.current);
    // The content can change with every size staying the same (other text): measure once more.
    const mutations = typeof MutationObserver === 'undefined' ? null : new MutationObserver(later);
    mutations?.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      details?.removeEventListener('toggle', measure);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
      mutations?.disconnect();
      if (pending !== null) cancelFrame(pending);
    };
  }, [measure, count]);
  // The wrapper draws the focus ring: the fade is a mask on the list, and a mask would clip an outline drawn on the list itself.
  return (
    <div className={`${RN}__applied-ring`}>
      {/* Invisible and out of the layout: as tall as the CSS cap, so that a cap that goes up is noticed (see above). */}
      <span aria-hidden="true" className={`${RN}__applied-probe`}>
        <span ref={capProbe} />
      </span>
      <ul
        ref={ref}
        aria-label={label}
        className={`${RN}__applied`}
        style={{ gridTemplateRows: `repeat(${count}, auto)` }}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a region that scrolls on its own must be reachable by keyboard
        tabIndex={state.scrolls || focused ? 0 : undefined}
        data-more={state.more ? '' : undefined}
        onScroll={read}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setFocused(true);
        }}
        onBlur={(event) => {
          if (event.target !== event.currentTarget) return;
          setFocused(false);
          read();
        }}
      >
        {children}
        {/* Spans every row: as tall as the content, gaps included, whatever the list height is capped to. */}
        <li ref={contentProbe} aria-hidden="true" className={CONTENT_PROBE} />
      </ul>
    </div>
  );
}

/** Up to this many applied fields are named in the sentence; more go in the list. */
const NAMED_MAX = 3;
type Action = 'theirs' | 'mine' | 'all';

/** The element focused inside the notice, and where it was (to find its heir once it is gone). */
interface Focused {
  element: HTMLElement;
  index: number;
  action: Action;
  /** The conflict of that choice (none for "Use all server values"). */
  conflict: RebaseConflict | undefined;
}

const merged = (labels: Partial<RebaseNoticeLabels> | undefined): RebaseNoticeLabels => {
  const out = { ...DEFAULT_REBASE_NOTICE_LABELS };
  for (const key of Object.keys(labels ?? {}) as (keyof RebaseNoticeLabels)[]) {
    const value = labels?.[key];
    if (value !== undefined) (out as Record<string, unknown>)[key] = value;
  }
  return out;
};

const toEntry = (conflict: RebaseConflict): ChangeEntry => ({
  path: conflict.path,
  label: conflict.label,
  // An open conflict of `useFormRebase` carries its labels; a conflict of `computeRebase` has only the joined label.
  labelPath: 'labelPath' in conflict && Array.isArray(conflict.labelPath) ? (conflict.labelPath as string[]) : conflict.label.split(' > '),
  kind: 'changed',
  before: conflict.mine,
  after: conflict.theirs,
  beforeMissing: conflict.mineMissing,
  afterMissing: conflict.theirsMissing,
});

/** The nearest vertical scroll container of `node` (the document's when there is none). */
function scrollerOf(node: Element): Element {
  const view = node.ownerDocument.defaultView;
  for (let el = node.parentElement; el; el = el.parentElement) {
    const overflow = view?.getComputedStyle(el).overflowY;
    if (overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay') return el;
  }
  return node.ownerDocument.scrollingElement ?? node.ownerDocument.documentElement;
}

/** A control the user types in (kept in view by the layout rule), not a button or a link. */
const TYPING_TARGET = 'input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Room left between a revealed control and what covers the top of its container: its focus ring (2px + 2px offset) and air. */
const REVEAL_GAP = 8;

const isLost = (doc: Document): boolean => doc.activeElement === null || doc.activeElement === doc.body;

/**
 * The bottom of what the container keeps stuck over its own top edge (a sticky Anchor Bar), found by hit-testing
 * just below that edge, above `x`; `null` when nothing covers it. Only the container's own content counts (an
 * overlay above the page holds the focus itself), and a layer that holds `focused` does not cover it (an Anchor Bar
 * link with the focus).
 */
function coverBottom(container: Element, x: number, focused: HTMLElement): number | null {
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  // Not in every DOM (jsdom has no layout).
  if (typeof doc.elementFromPoint !== 'function' || !view) return null;
  const box = container.getBoundingClientRect();
  let bottom: number | null = null;
  // Stacked sticky layers (a bar under a bar): look again below each one found, a few times at most.
  for (let y = box.top + 1, round = 0; round < 3 && y < box.bottom; round += 1) {
    const hit = doc.elementFromPoint(x, y);
    if (!hit || hit === container || !container.contains(hit)) break;
    let layer: Element | null = null;
    for (let el: Element | null = hit; el && el !== container; el = el.parentElement) {
      const position = view.getComputedStyle(el).position;
      if (position === 'sticky' || position === 'fixed') layer = el;
    }
    if (!layer || layer.contains(focused)) break;
    bottom = layer.getBoundingClientRect().bottom;
    y = bottom + 1;
  }
  return bottom;
}

/**
 * Brings the focused `active` back into the visible part of `container`, clear of what stays stuck over its top: the
 * container scrolls by the least that shows it whole (`scrollIntoView` first, then below a sticky bar). The notice has
 * just resized the container, and its `ResizeObserver` has not run yet: an Object Page is asked to measure what it pins
 * now, or the control would be brought below a header that is about to be released (#791).
 */
function reveal(active: HTMLElement, container: Element): void {
  container.dispatchEvent(new Event(KEYBOARD_INSET_EVENT));
  const box = container.getBoundingClientRect();
  let rect = active.getBoundingClientRect();
  if (rect.top < box.top || rect.bottom > box.bottom) {
    active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    rect = active.getBoundingClientRect();
  }
  const x = Math.min(Math.max(rect.left + rect.width / 2, box.left + 1), box.right - 1);
  const cover = coverBottom(container, x, active);
  if (cover !== null && rect.top < cover + REVEAL_GAP) container.scrollTop -= cover + REVEAL_GAP - rect.top;
}

/**
 * "This record was updated while you were editing": the result of a `useFormRebase` rebase, as a
 * `MessageStrip` (information when only `applied`, warning with conflicts). It shows how many server
 * changes were applied and lists every conflict with both values ("Yours" / "Server", formatted like
 * `ChangeSummary`) and two choices, "Use server value" and "Keep mine", named after the field ("Use
 * server value for Due date"). Shown while there is something to say (`applied`, `conflicts` or
 * `pending`), nothing otherwise.
 *
 * **Keep it mounted** (also with empty lists): it owns a polite live region, always in the document,
 * that announces each update ONCE (a region created together with its message may be skipped by a
 * screen reader). An update is a new `applied` array (`useFormRebase` gives a new one per rebase and
 * keeps it while conflicts are resolved): pass the hook's array, not a copy made at every render.
 * The focus is never moved by an update (the user may be typing).
 *
 * **Layout**: when the notice appears, grows, shrinks or goes away, the content in view does not move,
 * whatever has the focus (a field the user is typing in never jumps): the scroll container is scrolled by
 * as much as the content right after the notice was pushed (or let up). Recommended place: right ABOVE the
 * page's scroll container, outside it, with `scrollContainerRef` (an `ObjectPage`'s scroller): the notice is
 * always in view and takes its room from the top of the scroller, whose content does not move (only what was
 * in the top strip of it scrolls out of view). Inside the container (the default) the content after it does not
 * move either, but at the top of the page the notice itself may then be out of view. Never animated.
 *
 * **Focus not obscured** (WCAG 2.4.11): a control the user types in that was in that strip is scrolled back into
 * view, below whatever the container keeps stuck at its top (a sticky Anchor Bar); the content moves by the least
 * that shows it. Any other focused control (a header button, also when reached with the keyboard) may scroll out of
 * view with the strip, and the content does not move for it. SC 2.4.11 is about a focused component hidden by
 * author-created content: that control leaves the view by a scroll of its container, it is not covered by anything
 * (the notice sits above the container, never over it), and it received the focus fully visible (SC 2.4.11 applies
 * when a component receives the focus). The update itself does not move the focus; a choice in the notice may, to a
 * live element, with `preventScroll`. The next control the user moves to is scrolled into view by the browser. A
 * field being typed in is kept in view because the user has no next step that would bring it back.
 *
 * **Focus**: when a choice removes the element that had the focus, the focus goes to the same choice of
 * the conflict that takes its place (the next one, else the previous one), else to `focusTargetFor(conflict)`
 * (the field the conflict was about), else back to where it was before entering the notice, else to the
 * notice itself (focusable from script only). A callback that moves the focus itself wins.
 *
 * **The list of applied fields** (more than three): closed until opened, and its height is always capped at the CSS
 * cap, `min(--rop-pro-rebase-applied-max-height, 40dvh)`, whatever the number of fields; a list that fits is not
 * affected. When it is taller it scrolls on its own, its height is moved down to the middle of a row (never above the
 * CSS cap; when even the first row is taller than the cap there is nothing to cut in half and the cap stays), it fades
 * at the bottom, and it is a tab stop only while it scrolls or holds the focus. Custom properties, set on the notice
 * or any ancestor:
 * - `--rop-pro-rebase-applied-max-height`, default `20rem`: the cap. `none` is not valid inside `min()`: to lift the
 *   cap use a large value, such as `1000rem`.
 * - `--rop-pro-rebase-applied-fade`, default the height of the cut row (measured; `4.5rem` when there is no row to cut
 *   in half): the height of the fade, over the cut row only so the whole rows above stay at full contrast. A value you
 *   set always wins. `0` without a unit invalidates the whole mask: write `0px` to switch the fade off.
 *
 * Known limit: a CSS `zoom` or `transform: scale` on an ancestor is compensated for with the ratio between the list
 * box and its layout height, within a couple of percent of rounding.
 */
export const RebaseNotice = /* @__PURE__ */ forwardRef<HTMLDivElement, RebaseNoticeProps>(function RebaseNotice(
  {
    applied,
    conflicts,
    onAcceptTheirs,
    onKeepMine,
    onAcceptAllTheirs,
    pending = false,
    labels: labelsProp,
    renderValue,
    locale,
    timeZone,
    focusTargetFor,
    scrollContainerRef,
    className,
    onFocus,
    onBlur,
    ...rest
  },
  ref,
) {
  const labels = merged(labelsProp);
  const visible = applied.length > 0 || conflicts.length > 0 || pending;
  const format: FormatChangeValueOptions = { locale, timeZone };

  const liveRef = useRef<HTMLSpanElement>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const stripRefs = useMemo(() => composeRefs(ref, stripRef), [ref]);

  /* ---------------------------------------------------------------------------------------------- */
  /* Announcement: once per update, from the region that is always mounted.                         */
  /* ---------------------------------------------------------------------------------------------- */
  const [announcement, setAnnouncement] = useState('');
  const announced = useRef<{ applied: readonly ChangeEntry[] | null; pending: boolean; count: number }>({
    applied: null,
    pending: false,
    count: 0,
  });
  // Names when each applied field has a label and `labels.applied` was not replaced on its own (backward compatible).
  const named =
    applied.length > 0 &&
    applied.length <= NAMED_MAX &&
    (labelsProp?.applied === undefined || labelsProp.appliedFields !== undefined) &&
    applied.every((entry) => entry.label.length > 0);
  const appliedText = applied.length === 0 ? '' : named ? labels.appliedFields(applied.map((entry) => entry.label)) : labels.applied(applied.length);
  const message = [labels.title, appliedText, conflicts.length > 0 ? labels.conflicts(conflicts.length) : '']
    .filter(Boolean)
    .join(' ');
  useEffect(() => {
    const last = announced.current;
    let text: string | undefined;
    const content = applied.length > 0 || conflicts.length > 0;
    if (pending && !last.pending) text = `${labels.title} ${labels.pending}`;
    else if (applied !== last.applied && content) text = message;
    // The pending update was applied and changed nothing: say so, or the region would keep "Applying…" forever.
    else if (last.pending && !pending && !content) text = `${labels.title} ${labels.pendingNoChanges}`;
    announced.current = { applied, pending, count: last.count };
    if (text === undefined) return;
    // A trailing no-break space on every other update: the same text twice in a row is still a change.
    announced.current.count += 1;
    setAnnouncement(announced.current.count % 2 === 0 ? `${text}${NO_BREAK_SPACE}` : text);
  }, [applied, pending, conflicts.length, message, labels.title, labels.pending, labels.pendingNoChanges]);

  /* ---------------------------------------------------------------------------------------------- */
  /* Layout: the content in view never moves when the notice appears, grows, shrinks or goes away.   */
  /* ---------------------------------------------------------------------------------------------- */
  const containerRef = useRef(scrollContainerRef);
  useIsomorphicLayoutEffect(() => {
    containerRef.current = scrollContainerRef;
  });
  /** The element right after the notice (its own next sibling, else its parent's...), with its top. */
  const after = useRef<{ element: Element; top: number; container: Element | null; scrollTop: number } | null>(null);
  const follower = useCallback((): Element | null => {
    const start: Element | null = stripRef.current ?? liveRef.current;
    for (let node: Element | null = start; node && node !== node.ownerDocument.body; node = node.parentElement) {
      let next = node.nextElementSibling;
      // The live region of this notice is not content (it is fixed and takes no room).
      while (next && next === liveRef.current) next = next.nextElementSibling;
      if (next) return next;
    }
    return null;
  }, []);
  const record = useCallback(() => {
    const element = follower();
    const live = liveRef.current;
    const container = live ? (containerRef.current?.current ?? scrollerOf(live)) : null;
    after.current = element ? { element, top: element.getBoundingClientRect().top, container, scrollTop: container?.scrollTop ?? 0 } : null;
  }, [follower]);

  useIsomorphicLayoutEffect(() => {
    const live = liveRef.current;
    const held = after.current;
    if (live && held && held.element.isConnected && held.element === follower()) {
      // What the notice pushed down (or let up) since the last record: the container scrolls by as much, so
      // the content in view stays where it was, whatever has the focus.
      const delta = held.element.getBoundingClientRect().top - held.top;
      if (delta !== 0) {
        const container = containerRef.current?.current ?? scrollerOf(live);
        // From where the container is NOW: a scroll made since the last record in the same task (a callback that
        // scrolls, or moves the focus and the browser scrolls to it) is kept. One exception, outside the container
        // (right above it): the container grew at its top, and at the end of the content the browser already pulled
        // its position back to the new maximum in that relayout (#470). Then the position comes from the record.
        // Inside the container, the follower's own move already includes any such clamp.
        const outside = held.container === container && !container.contains(held.element);
        const max = container.scrollHeight - container.clientHeight;
        const clamped = outside && held.scrollTop > max && Math.abs(container.scrollTop - max) < 1;
        container.scrollTop = (clamped ? held.scrollTop : container.scrollTop) + delta;
        // A control the user is typing in that was in the top strip of the container, now covered, is brought back
        // into view, below what the container keeps stuck at its top (a sticky Anchor Bar: #470, it was left under
        // it). Any other control (a header button, even reached with the keyboard) may scroll out of view and the
        // content does not move for it. WCAG 2.4.11 (#470) is about a focused component hidden by author-created
        // content: this button leaves the view by a scroll, it is not covered by anything, and it received the focus
        // fully visible. The update does not move the focus (a choice in the notice may, with `preventScroll`); the
        // next control the user moves to is scrolled into view by the browser. A field being typed in has no "next".
        const active = live.ownerDocument.activeElement;
        if (active instanceof HTMLElement && container !== active && container.contains(active) && active.matches(TYPING_TARGET)) {
          reveal(active, container);
        }
      }
    }
    record();
  });

  // Between two renders the content after the notice moves only by a scroll, a resize, or a change of the box the
  // notice sits in that this component did not make (#470: a consumer that caps the notice's row by the room left
  // above the virtual keyboard): record it again then, or the next render would scroll by that move too.
  useEffect(() => {
    const live = liveRef.current;
    const doc = live?.ownerDocument;
    const view = doc?.defaultView;
    if (!live || !doc || !view) return undefined;
    doc.addEventListener('scroll', record, { capture: true, passive: true });
    view.addEventListener('resize', record);
    const slot = live.parentElement;
    const observer = slot && typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(record) : null;
    if (slot) observer?.observe(slot);
    return () => {
      doc.removeEventListener('scroll', record, { capture: true });
      view.removeEventListener('resize', record);
      observer?.disconnect();
    };
  }, [record]);

  /* ---------------------------------------------------------------------------------------------- */
  /* Focus: a choice that removes the focused button never leaves the focus on <body>.              */
  /* ---------------------------------------------------------------------------------------------- */
  const focused = useRef<Focused | null>(null);
  const cameFrom = useRef<HTMLElement | null>(null);

  const handleFocus = (event: FocusEvent<HTMLDivElement>) => {
    onFocus?.(event);
    const strip = stripRef.current;
    const from = event.relatedTarget;
    if (strip && from instanceof HTMLElement && !strip.contains(from)) cameFrom.current = from;
    const target = event.target.closest<HTMLElement>('[data-rebase-action]');
    const index = Number(target?.dataset.rebaseIndex ?? -1);
    focused.current = target
      ? { element: target, index, action: target.dataset.rebaseAction as Action, conflict: conflicts[index] }
      : null;
  };
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    onBlur?.(event);
    const to = event.relatedTarget;
    // The focus went somewhere on purpose (another element, or nowhere while the button is still there).
    if ((to instanceof Node && !stripRef.current?.contains(to)) || (to === null && event.target.isConnected)) focused.current = null;
  };

  useIsomorphicLayoutEffect(() => {
    const last = focused.current;
    if (!last || last.element.isConnected) return;
    focused.current = null;
    const doc = last.element.ownerDocument;
    if (!isLost(doc)) return; // the callback moved the focus itself
    const strip = stripRef.current;
    const button = (index: number, action: Action) =>
      strip?.querySelector<HTMLElement>(`[data-rebase-index="${index}"][data-rebase-action="${action}"]`) ?? null;
    let target: HTMLElement | null = null;
    if (last.action !== 'all' && conflicts.length > 0) {
      target = button(Math.min(last.index, conflicts.length - 1), last.action);
    }
    if (!target && last.conflict && focusTargetFor) {
      const chosen = focusTargetFor(last.conflict);
      if (chosen?.isConnected) target = chosen;
    }
    if (!target && cameFrom.current?.isConnected) target = cameFrom.current;
    if (!target && strip) target = strip;
    target?.focus({ preventScroll: true });
  });

  /* ---------------------------------------------------------------------------------------------- */
  /* Rendering.                                                                                      */
  /* ---------------------------------------------------------------------------------------------- */
  const valueNode = (value: unknown, entry: ChangeEntry, shown: string): ReactNode =>
    renderValue ? (
      renderValue(value, entry)
    ) : (
      <span className={cn('rop-pro-change-summary__value', isMutedValue(value) && 'rop-pro-change-summary__value--muted')}>{shown}</span>
    );

  const side = (conflict: RebaseConflict, entry: ChangeEntry, which: 'mine' | 'theirs', shown: string) => {
    const missing = which === 'mine' ? conflict.mineMissing : conflict.theirsMissing;
    const value = which === 'mine' ? conflict.mine : conflict.theirs;
    return (
      <span className={`${RN}__side`}>
        <span className={`${RN}__side-label`}>{`${which === 'mine' ? labels.mine : labels.theirs}:`}</span>{' '}
        {missing ? <span className="rop-pro-change-summary__value rop-pro-change-summary__value--muted">{labels.missing}</span> : valueNode(value, entry, shown)}
      </span>
    );
  };

  const texts = (conflict: RebaseConflict): [string, string] => {
    const one = (value: unknown, missing: boolean, level: 0 | 1 | 2 | 3) =>
      missing ? labels.missing : formatChangeValueAt(value, format, level);
    return distinctValueTexts(
      (which, level) => (which === 0 ? one(conflict.mine, conflict.mineMissing, level) : one(conflict.theirs, conflict.theirsMissing, level)),
      labels.contentsDiffer,
    );
  };

  const entryTexts = (entry: ChangeEntry): [string, string] => {
    const one = (value: unknown, missing: boolean, level: 0 | 1 | 2 | 3) => (missing ? labels.missing : formatChangeValueAt(value, format, level));
    return distinctValueTexts(
      (which, level) => (which === 0 ? one(entry.before, entry.beforeMissing, level) : one(entry.after, entry.afterMissing, level)),
      labels.contentsDiffer,
    );
  };

  // Keys: the path, plus its occurrence when two conflicts share one (an item removed by each side).
  const seen = new Map<string, number>();
  const keyOf = (path: string) => {
    const n = seen.get(path) ?? 0;
    seen.set(path, n + 1);
    return n === 0 ? path : `${path}#${n}`;
  };

  return (
    <>
      <span ref={liveRef} role="status" className={`${RN}__live`}>
        {announcement}
      </span>
      {visible ? (
        <MessageStrip
          {...rest}
          ref={stripRefs}
          tone={conflicts.length > 0 ? 'warning' : 'info'}
          // Announced by the region above, once per update: the strip itself is not live.
          live={false}
          title={labels.title}
          // Focusable from script only: where the focus goes when nothing else of the notice is left.
          tabIndex={-1}
          onFocus={handleFocus}
          onBlur={handleBlur}
          className={cn(RN, className)}
        >
          {pending ? <p className={`${RN}__text`}>{labels.pending}</p> : null}
          {applied.length > 0 && applied.length <= NAMED_MAX ? <p className={`${RN}__text`}>{appliedText}</p> : null}
          {applied.length > NAMED_MAX ? (
            <details className={`${RN}__details`}>
              <summary className={`${RN}__summary`}>{appliedText}</summary>
              <AppliedList label={labels.appliedList} count={applied.length}>
                {applied.map((entry) => {
                  const [beforeText, afterText] = renderValue ? ['', ''] : entryTexts(entry);
                  return (
                    <li key={entry.path} className={`${RN}__item`}>
                      <span className={`${RN}__label`}>{entry.label || entry.path}</span>{' '}
                      <span className={`${RN}__values`}>
                        <span className={`${RN}__side`}>
                          <span className={`${RN}__side-label`}>{`${labels.appliedBefore}:`}</span>{' '}
                          {entry.beforeMissing ? <span className="rop-pro-change-summary__value rop-pro-change-summary__value--muted">{labels.missing}</span> : valueNode(entry.before, entry, beforeText)}
                        </span>{' '}
                        <span className={`${RN}__side`}>
                          <span className={`${RN}__side-label`}>{`${labels.appliedAfter}:`}</span>{' '}
                          {entry.afterMissing ? <span className="rop-pro-change-summary__value rop-pro-change-summary__value--muted">{labels.missing}</span> : valueNode(entry.after, entry, afterText)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </AppliedList>
            </details>
          ) : null}
          {conflicts.length > 0 ? (
            <>
              <p className={`${RN}__text`}>{labels.conflicts(conflicts.length)}</p>
              <ul aria-label={labels.conflictList} className={`${RN}__list`}>
                {conflicts.map((conflict, index) => {
                  const entry = toEntry(conflict);
                  const [mineText, theirsText] = renderValue ? ['', ''] : texts(conflict);
                  return (
                    // The `{' '}` between the flex items render nothing (white space between flex items is not laid
                    // out) but keep the words apart in the text of the item (`Due date Yours: … Server: …`).
                    <li key={keyOf(conflict.path)} className={`${RN}__item`}>
                      <span className={`${RN}__label`}>{conflict.label}</span>{' '}
                      <span className={`${RN}__values`}>
                        {side(conflict, entry, 'mine', mineText)}{' '}
                        {side(conflict, entry, 'theirs', theirsText)}
                      </span>{' '}
                      <span className={`${RN}__actions`}>
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={labels.acceptTheirsFor(conflict.label)}
                          data-rebase-index={index}
                          data-rebase-action="theirs"
                          onClick={() => onAcceptTheirs(conflict.path)}
                        >
                          {labels.acceptTheirs}
                        </Button>{' '}
                        <Button
                          size="sm"
                          variant="secondary"
                          aria-label={labels.keepMineFor(conflict.label)}
                          data-rebase-index={index}
                          data-rebase-action="mine"
                          onClick={() => onKeepMine(conflict.path)}
                        >
                          {labels.keepMine}
                        </Button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {conflicts.length > 1 ? (
                <span className={`${RN}__actions`}>
                  <Button size="sm" variant="secondary" data-rebase-action="all" onClick={onAcceptAllTheirs}>
                    {labels.acceptAllTheirs}
                  </Button>
                </span>
              ) : null}
            </>
          ) : null}
        </MessageStrip>
      ) : null}
    </>
  );
});
