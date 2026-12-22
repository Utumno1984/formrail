import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { tableContainerOf } from './keep-focus-in-table';

// Progressive mounting of the rows of `ListReportTable` (`progressiveRows`, #1112 part 5b): the first rows at the first
// commit, a spacer as tall as the others, then one block of rows per animation frame, each block twice the one before
// (part 5c: every frame lays out the whole table again, so few frames cost less than many). It is not virtualisation:
// a row, once mounted, stays, and a complete table is the table of `progressiveRows={false}`.

/** Rows mounted at the first commit; a table with this many rows or fewer mounts them all at once. */
export const PROGRESSIVE_FIRST_ROWS = 30;
/** Rows added by the first animation frame after the first commit; each next frame adds twice the block before it. */
export const PROGRESSIVE_CHUNK_ROWS = 30;
/** How much each block grows from one frame to the next (30, 60, 120, 240…: 200 rows in 3 frames, 1,000 in 6). */
export const PROGRESSIVE_BLOCK_GROWTH = 2;
/** The count of a complete mount: every row, whatever the rows become (a change after completion renders everything). */
export const ALL_ROWS = Infinity;
/** The attribute on the scroll container while rows are pending (a test hook, documented). */
export const ROWS_PENDING_ATTRIBUTE = 'data-rop-rows-pending';

/** A key that is only a modifier: it mounts nothing (Ctrl+F mounts at the F). */
const MODIFIER_KEYS: ReadonlySet<string> = /* @__PURE__ */ new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'OS']);

/** Whether the next rows can wait for the next frames: frames exist and run (a hidden page runs none). */
export function canDeferRows(): boolean {
  return (
    typeof requestAnimationFrame === 'function' &&
    typeof cancelAnimationFrame === 'function' &&
    typeof document !== 'undefined' &&
    document.visibilityState !== 'hidden'
  );
}

/** The count of the first commit: every row (`ALL_ROWS`) up to the threshold or when nothing can wait. */
export function firstRowCount(total: number, canDefer: boolean): number {
  return total <= PROGRESSIVE_FIRST_ROWS || !canDefer ? ALL_ROWS : PROGRESSIVE_FIRST_ROWS;
}

/** The count after one more frame: `block` rows more, `ALL_ROWS` once it reaches the end. */
export function nextRowCount(count: number, total: number, block: number): number {
  const next = count + block;
  return next >= total ? ALL_ROWS : next;
}

/** The block of the frame after the one that added `block` rows. */
export function nextBlock(block: number): number {
  return block * PROGRESSIVE_BLOCK_GROWTH;
}

/** Two row lists with the same rows in the same order (a new array of the same rows is not a change). */
export function sameRows<Row>(a: readonly Row[], b: readonly Row[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * How many of the `pending` rows the spacer stands for must be real so that no part of the spacer is in view: the
 * rows of the spacer from its top down to the last one that intersects the view `[viewTop, viewBottom)` (in px, the
 * same coordinates as `spacerTop`). 0 when the spacer is out of the view, the view is empty, or there is no pending row.
 */
export function pendingRowsInView(spacerTop: number, spacerHeight: number, pending: number, viewTop: number, viewBottom: number): number {
  if (pending <= 0 || spacerHeight <= 0 || viewBottom <= viewTop) return 0;
  if (viewBottom <= spacerTop || viewTop >= spacerTop + spacerHeight) return 0;
  const pitch = spacerHeight / pending;
  return Math.min(pending, Math.ceil((viewBottom - spacerTop) / pitch));
}

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;
const subscribeNothing = () => () => {};
/** `true` on the server and while hydrating (the server's snapshot), `false` in a client render. */
const useServerOrHydrating = () =>
  useSyncExternalStore(
    subscribeNothing,
    () => false,
    () => true,
  );

interface MountState<Row> {
  rows: readonly Row[];
  count: number;
  /** The rows the next frame adds. */
  block: number;
}

export interface ProgressiveRows {
  /** How many of the rows (the first ones) are in the DOM. */
  shown: number;
  /** Give it to the spacer `<tr>`: the hook measures it and finds the scroll container from it. */
  spacerRef: RefObject<HTMLTableRowElement | null>;
}

/**
 * The state of a progressive mount of `rows`: how many of the first rows are in the DOM. Mount the hook with the
 * rows (a body that unmounts and mounts again starts again); every row is shown at once when:
 * - there are `PROGRESSIVE_FIRST_ROWS` rows or fewer, or the page is hidden, or there is no `requestAnimationFrame`;
 * - the rows change (another array with other rows or another order), and for good after that;
 * - any key is pressed (not a modifier alone), anything scrolls, the page prints or is hidden.
 * Otherwise the first commit has `PROGRESSIVE_FIRST_ROWS` rows, plus the ones a layout effect finds in view; the first
 * animation frame adds `PROGRESSIVE_CHUNK_ROWS` and each next one twice the block before it (`PROGRESSIVE_BLOCK_GROWTH`).
 * While rows are pending the table's scroll container carries `data-rop-rows-pending`.
 */
export function useProgressiveRows<Row>(rows: readonly Row[]): ProgressiveRows {
  const serverOrHydrating = useServerOrHydrating();
  const [state, setState] = useState<MountState<Row>>(() => ({
    rows,
    // The server and the hydration render the first rows: the HTML must be the same on both sides.
    count: firstRowCount(rows.length, serverOrHydrating || canDeferRows()),
    block: PROGRESSIVE_CHUNK_ROWS,
  }));
  let current = state;
  if (state.rows !== rows) {
    // A change of the rows renders all of them, in their new order, in this commit.
    current = { ...state, rows, count: sameRows(state.rows, rows) ? state.count : ALL_ROWS };
    setState(current);
  }
  const total = rows.length;
  const shown = Math.min(current.count, total);
  const pending = shown < total;
  const spacerRef = useRef<HTMLTableRowElement | null>(null);

  const showAll = useCallback(() => {
    flushSync(() => setState((s) => (s.count === ALL_ROWS ? s : { ...s, count: ALL_ROWS })));
  }, []);

  const warnedPrint = useRef(false);

  // The triggers that mount everything at once, before what they do next (a key's default action, a scroll's paint,
  // the print's layout), and the attribute of the container. Layout effect: the listeners go in the commit that
  // completes the mount, before any other event.
  useIsomorphicLayoutEffect(() => {
    if (!pending) return undefined;
    if (!canDeferRows()) {
      // After a hydration in a hidden page, or without frames: no frame would come.
      setState((s) => ({ ...s, count: ALL_ROWS }));
      return undefined;
    }
    const container = tableContainerOf(spacerRef.current);
    container?.setAttribute(ROWS_PENDING_ATTRIBUTE, '');
    const onKey = (event: KeyboardEvent) => {
      if (!MODIFIER_KEYS.has(event.key)) showAll();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') showAll();
    };
    // `print()` called inside a React render or commit (an effect) fires `beforeprint` there, where `flushSync` cannot
    // render: the rows still pending are not in the printed document. They are mounted right after; say so once.
    const onBeforePrint = () => {
      showAll();
      if (process.env.NODE_ENV === 'production' || warnedPrint.current || !spacerRef.current?.isConnected) return;
      warnedPrint.current = true;
      console.warn(
        '[formrail] ListReportTable: `print()` ran during a React render or commit, so the rows still pending ' +
          '(`progressiveRows`) are not in the printed document. Call `print()` from an event handler, or after ' +
          '`data-rop-rows-pending` is gone, or pass `progressiveRows={false}` in print views.',
      );
    };
    const scrollOptions: AddEventListenerOptions = { capture: true, passive: true };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', showAll, scrollOptions);
    window.addEventListener('beforeprint', onBeforePrint);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', showAll, scrollOptions);
      window.removeEventListener('beforeprint', onBeforePrint);
      document.removeEventListener('visibilitychange', onVisibility);
      container?.removeAttribute(ROWS_PENDING_ATTRIBUTE);
    };
  }, [pending, showAll]);

  // The rows in view at the first paint are real rows: once, at the mount, before the paint. The target is absolute
  // (the same when StrictMode runs the effect twice).
  useIsomorphicLayoutEffect(() => {
    const spacer = spacerRef.current;
    const container = tableContainerOf(spacer);
    if (!spacer || !container || !pending) return;
    const box = container.getBoundingClientRect();
    const viewTop = Math.max(0, box.top + container.clientTop);
    const viewBottom = Math.min(window.innerHeight, box.top + container.clientTop + container.clientHeight);
    const rect = spacer.getBoundingClientRect();
    const extra = pendingRowsInView(rect.top, rect.height, total - shown, viewTop, viewBottom);
    if (extra <= 0) return;
    const target = shown + extra;
    setState((s) => (s.count >= target ? s : { ...s, count: target >= s.rows.length ? ALL_ROWS : target }));
    // Mount only (the values of the first render): the rows of later frames are added below what is in view.
  }, []);

  // One block per animation frame, each twice the one before, committed in the frame (before its paint).
  useIsomorphicLayoutEffect(() => {
    if (!pending || !canDeferRows()) return undefined;
    const frame = requestAnimationFrame(() => {
      flushSync(() =>
        setState((s) => (s.count === ALL_ROWS ? s : { ...s, count: nextRowCount(s.count, s.rows.length, s.block), block: nextBlock(s.block) })),
      );
    });
    return () => cancelAnimationFrame(frame);
  }, [pending, shown]);

  return { shown, spacerRef };
}
