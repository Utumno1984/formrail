import { createRef, Profiler, StrictMode, useEffect, useLayoutEffect, useState, type ProfilerOnRenderCallback } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ListReport } from './ListReport';
import { ListReportTable, type ListReportTableStatus } from './ListReportTable';
import {
  ALL_ROWS,
  firstRowCount,
  nextBlock,
  nextRowCount,
  pendingRowsInView,
  PROGRESSIVE_BLOCK_GROWTH,
  PROGRESSIVE_CHUNK_ROWS,
  PROGRESSIVE_FIRST_ROWS,
  sameRows,
} from './list-report-progressive-rows';
import type { ListReportColumn, ListReportRowActions, UseListReportReturn } from './types';
import { useListReport } from './use-list-report';

interface Item {
  id: string;
  name: string;
  n: number;
}

const makeRows = (count: number, from = 0): Item[] =>
  Array.from({ length: count }, (_, i) => ({ id: `r${from + i}`, name: `Item ${from + i}`, n: from + i }));

/** One `cell` call is one render of that row. */
const cellRenders = new Map<string, number>();
const COLUMNS: ListReportColumn<Item>[] = [
  {
    id: 'name',
    header: 'Name',
    accessor: (r) => r.name,
    cell: (r) => {
      cellRenders.set(r.id, (cellRenders.get(r.id) ?? 0) + 1);
      return r.name;
    },
  },
  { id: 'n', header: 'Number', accessor: (r) => r.n, sortable: true, firstSortDirection: 'desc' },
];

/** The requestAnimationFrame queue of the page, held by the test and released one frame at a time. */
function holdFrames() {
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();
  const requested = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    const id = nextId;
    nextId += 1;
    queue.set(id, cb);
    return id;
  });
  const cancelled = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    queue.delete(id);
  });
  return {
    requested,
    cancelled,
    /** Callbacks queued and not cancelled. */
    live: () => queue.size,
    /** Runs `frames` frames: each runs the callbacks queued before it (those they queue wait for the next one). */
    release(frames = 1) {
      for (let i = 0; i < frames; i += 1) {
        const batch = [...queue.values()];
        queue.clear();
        act(() => {
          for (const cb of batch) cb(performance.now());
        });
      }
    },
  };
}

const scroller = (name = 'Items') => screen.getByRole('table', { name }).parentElement as HTMLElement;
const dataRows = (name = 'Items') => [...scroller(name).querySelectorAll('tbody tr:not([aria-hidden])')];
const rowNames = (name = 'Items') => dataRows(name).map((tr) => tr.querySelectorAll('td')[0]?.textContent);
const spacers = (name = 'Items') => [...scroller(name).querySelectorAll('tbody tr[data-rop-pending]')];
const isPending = (name = 'Items') => scroller(name).hasAttribute('data-rop-rows-pending');

let latestTable: UseListReportReturn<Item> | undefined;

function Host({
  rows,
  progressive = true,
  status,
  selectable = false,
  name = 'Items',
}: {
  rows: readonly Item[];
  progressive?: boolean;
  status?: ListReportTableStatus;
  selectable?: boolean;
  name?: string;
}) {
  const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, selectable });
  latestTable = table;
  return <ListReportTable table={table} aria-label={name} progressiveRows={progressive} status={status} />;
}

/** The listeners of the mount: `keydown`, `scroll` and `beforeprint` on `window`, `visibilitychange` on `document`. */
const TRACKED: [EventTarget, readonly string[]][] = [
  [window, ['keydown', 'scroll', 'beforeprint']],
  [document, ['visibilitychange']],
];
/** The listeners of those types added to and removed from `window` and `document`. */
function spyListeners() {
  const added: [EventTarget, string, unknown][] = [];
  const removed: [EventTarget, string, unknown][] = [];
  for (const [target, types] of TRACKED) {
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
      if (types.includes(type)) added.push([target, type, listener]);
      add(type, listener, options);
    });
    vi.spyOn(target, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (types.includes(type)) removed.push([target, type, listener]);
      remove(type, listener, options);
    });
  }
  /** Added and not removed since (each removal cancels one addition of the same listener). */
  const remaining = () => {
    const left = [...removed];
    return added
      .filter(([t, type, l]) => {
        const i = left.findIndex(([rt, rtype, rl]) => rt === t && rtype === type && rl === l);
        if (i < 0) return true;
        left.splice(i, 1);
        return false;
      })
      .map(([, type]) => type);
  };
  return { added, removed, remaining };
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  cellRenders.clear();
  latestTable = undefined;
  // Back to the jsdom getter (on the prototype).
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('progressive rows: the pure steps', () => {
  it('the first count: every row up to the threshold or when nothing can wait, else the first rows', () => {
    expect(PROGRESSIVE_FIRST_ROWS).toBe(30);
    expect(PROGRESSIVE_CHUNK_ROWS).toBe(30);
    expect(PROGRESSIVE_BLOCK_GROWTH).toBe(2);
    expect(firstRowCount(0, true)).toBe(ALL_ROWS);
    expect(firstRowCount(30, true)).toBe(ALL_ROWS);
    expect(firstRowCount(31, true)).toBe(30);
    expect(firstRowCount(31, false)).toBe(ALL_ROWS);
    expect(firstRowCount(1000, true)).toBe(30);
  });

  it('the next count adds one block and ends with every row', () => {
    expect(nextRowCount(30, 200, 30)).toBe(60);
    expect(nextRowCount(30, 61, 30)).toBe(60);
    expect(nextRowCount(30, 60, 30)).toBe(ALL_ROWS);
    expect(nextRowCount(180, 200, 30)).toBe(ALL_ROWS);
    expect(nextRowCount(30, 31, 30)).toBe(ALL_ROWS);
    // A larger block: the count grows by it, and a last block larger than what is left ends the mount.
    expect(nextRowCount(60, 200, 60)).toBe(120);
    expect(nextRowCount(120, 241, 120)).toBe(240);
    expect(nextRowCount(120, 240, 120)).toBe(ALL_ROWS);
    expect(nextRowCount(120, 200, 120)).toBe(ALL_ROWS);
  });

  it('each block is twice the one before: 30, 60, 120, 240…', () => {
    expect(nextBlock(30)).toBe(60);
    expect(nextBlock(60)).toBe(120);
    expect(nextBlock(120)).toBe(240);
  });

  it('the same rows in the same order are not a change; any other list is', () => {
    const a = makeRows(3);
    expect(sameRows(a, a)).toBe(true);
    expect(sameRows(a, [...a])).toBe(true);
    expect(sameRows(a, [a[1]!, a[0]!, a[2]!])).toBe(false);
    expect(sameRows(a, a.slice(0, 2))).toBe(false);
    expect(sameRows(a, [...a, ...makeRows(1, 9)])).toBe(false);
    expect(sameRows(a, [a[0]!, a[1]!, { ...a[2]! }])).toBe(false);
  });

  it('the pending rows in view: from the top of the spacer to the last one that meets the view', () => {
    // pitch 47: a view down to 47 px below the spacer's top holds one row; one more pixel, two.
    expect(pendingRowsInView(100, 470, 10, 0, 147)).toBe(1);
    expect(pendingRowsInView(100, 470, 10, 0, 148)).toBe(2);
    expect(pendingRowsInView(100, 470, 10, 0, 101)).toBe(1);
    // the spacer below or at the bottom of the view, or above its top
    expect(pendingRowsInView(100, 470, 10, 0, 100)).toBe(0);
    expect(pendingRowsInView(100, 470, 10, 0, 50)).toBe(0);
    expect(pendingRowsInView(100, 470, 10, 570, 900)).toBe(0);
    expect(pendingRowsInView(100, 470, 10, 569, 900)).toBe(10);
    // never more than the pending rows; nothing for an empty view, an empty spacer or no row
    expect(pendingRowsInView(100, 470, 10, 0, 5000)).toBe(10);
    expect(pendingRowsInView(100, 470, 10, 300, 300)).toBe(0);
    expect(pendingRowsInView(100, 470, 10, 300, 200)).toBe(0);
    expect(pendingRowsInView(100, 0, 10, 0, 900)).toBe(0);
    expect(pendingRowsInView(100, 470, 0, 0, 900)).toBe(0);
    // a smaller row height (pitch 19)
    expect(pendingRowsInView(0, 190, 10, 0, 100)).toBe(6);
  });
});

describe('ListReportTable progressiveRows', () => {
  it('30 rows or fewer mount at the first commit', () => {
    const frames = holdFrames();
    const listeners = spyListeners();
    render(<Host rows={makeRows(30)} />);
    expect(dataRows()).toHaveLength(30);
    expect(spacers()).toHaveLength(0);
    expect(isPending()).toBe(false);
    expect(listeners.added).toEqual([]);
    expect(frames.requested).not.toHaveBeenCalled();
    // The DOM of `progressiveRows={false}`.
    const progressive = scroller().outerHTML;
    cleanup();
    render(<Host rows={makeRows(30)} progressive={false} />);
    expect(scroller().outerHTML).toBe(progressive);
  });

  it('31 rows: the first 30 and a spacer for the last one', () => {
    holdFrames();
    render(<Host rows={makeRows(31)} />);
    expect(dataRows()).toHaveLength(30);
    expect(spacers()).toHaveLength(1);
    expect(isPending()).toBe(true);
  });

  it('more than 30 rows: the first 30 and a spacer as tall as the others', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    expect(rowNames()).toEqual(makeRows(30).map((r) => r.name));
    const spacer = spacers();
    expect(spacer).toHaveLength(1);
    // The last row of the body (the filler of `loadingRowCount` is not there: 200 rows are more).
    expect(scroller().querySelector('tbody')!.lastElementChild).toBe(spacer[0]);
    expect(spacer[0]).toHaveAttribute('aria-hidden', 'true');
    const cell = spacer[0]!.querySelector('td')!;
    expect(cell.colSpan).toBe(2);
    // 170 rows × the row pitch (row height + 3 px), less the 2 px of the cell's padding: the `Filler` formula.
    expect(cell.style.height).toBe('calc((var(--rop-list-report-row-height) + 3px) * 170 - 2px)');
    expect(isPending()).toBe(true);
  });

  it('the first rows again when the body comes back from the loading, empty or no-results state', () => {
    holdFrames();
    const { rerender } = render(<Host rows={[]} status="loading" />);
    expect(dataRows()).toHaveLength(0);
    expect(isPending()).toBe(false);
    rerender(<Host rows={makeRows(200)} status="ready" />);
    expect(dataRows()).toHaveLength(30);
    expect(isPending()).toBe(true);
    // To the empty state during the mount: the spacer and the attribute go with the rows.
    rerender(<Host rows={[]} status="ready" />);
    expect(spacers()).toHaveLength(0);
    expect(isPending()).toBe(false);
    rerender(<Host rows={makeRows(61)} status="ready" />);
    expect(dataRows()).toHaveLength(30);
    expect(isPending()).toBe(true);
  });

  it('a frame renders only its new rows', () => {
    const frames = holdFrames();
    const commits: string[] = [];
    const onRender: ProfilerOnRenderCallback = (_id, phase) => commits.push(phase);
    let headRenders = 0;
    function Counted({ rows }: { rows: readonly Item[] }) {
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
      const counted = {
        ...table,
        getHeaderProps: (id: string) => {
          headRenders += 1;
          return table.getHeaderProps(id);
        },
      };
      return <ListReportTable table={counted} aria-label="Items" progressiveRows />;
    }
    const rows = makeRows(200);
    render(
      <Profiler id="table" onRender={onRender}>
        <Counted rows={rows} />
      </Profiler>,
    );
    expect(commits).toEqual(['mount']);
    headRenders = 0;
    cellRenders.clear();
    frames.release();
    // One commit for the frame, with rows 30 to 59 alone.
    expect(commits).toEqual(['mount', 'update']);
    expect([...cellRenders.keys()]).toEqual(rows.slice(30, 60).map((r) => r.id));
    expect(headRenders).toBe(0);
    expect(dataRows()).toHaveLength(60);
    // The next blocks: 60 rows, then the last 80 (a block of 120 larger than what is left).
    for (const [start, end] of [
      [60, 120],
      [120, 200],
    ] as const) {
      cellRenders.clear();
      frames.release();
      expect([...cellRenders.keys()]).toEqual(rows.slice(start, end).map((r) => r.id));
    }
    // 3 frames from 30 rows: complete, and no frame is left.
    expect(commits).toHaveLength(4);
    expect(headRenders).toBe(0);
    expect(dataRows()).toHaveLength(200);
    expect(spacers()).toHaveLength(0);
    expect(isPending()).toBe(false);
    expect(frames.live()).toBe(0);
  });

  it('each frame adds twice the rows of the one before, in order, from 30 (1,000 rows: 6 frames)', () => {
    const frames = holdFrames();
    const rows = makeRows(1000);
    render(<Host rows={rows} />);
    // 30 at the first commit, then 30, 60, 120, 240, 480 more, and the last 40 (a block of 960 larger than what is left).
    for (const count of [60, 120, 240, 480, 960]) {
      frames.release();
      const mounted = dataRows();
      expect(mounted).toHaveLength(count);
      expect(mounted.at(-1)!.querySelector('td')!.textContent).toBe(rows[count - 1]!.name);
      expect(spacers()[0]!.querySelector('td')!.style.height).toBe(
        `calc((var(--rop-list-report-row-height) + 3px) * ${1000 - count} - 2px)`,
      );
      expect(isPending()).toBe(true);
    }
    frames.release();
    expect(rowNames()).toEqual(rows.map((r) => r.name));
    expect(isPending()).toBe(false);
    expect(frames.live()).toBe(0);
  });

  it('a frame commits its rows inside the frame callback, before the paint (flushSync)', () => {
    const queue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => queue.push(cb));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
    render(<Host rows={makeRows(200)} />);
    expect(dataRows()).toHaveLength(30);
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = env.IS_REACT_ACT_ENVIRONMENT;
    // As the browser runs it: outside `act`, which would flush a deferred update by itself.
    env.IS_REACT_ACT_ENVIRONMENT = false;
    let afterCallback = -1;
    try {
      queue.shift()!(performance.now());
      afterCallback = dataRows().length;
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = before;
      act(() => {});
    }
    expect(afterCallback).toBe(60);
  });

  it('a change of rows completes the mount; after completion a change renders everything at once', () => {
    const frames = holdFrames();
    const rows = makeRows(200);
    const { rerender } = render(<Host rows={rows} />);
    frames.release();
    expect(dataRows()).toHaveLength(60);
    // A sort from the header during the mount: every row, in the new order, in the next commit.
    fireEvent.click(screen.getByRole('button', { name: 'Number' }));
    expect(rowNames()).toEqual([...rows].reverse().map((r) => r.name));
    expect(spacers()).toHaveLength(0);
    expect(isPending()).toBe(false);
    expect(frames.live()).toBe(0);
    // Complete: another list of more than 30 rows renders at once.
    rerender(<Host rows={makeRows(150, 1000)} />);
    expect(dataRows()).toHaveLength(150);
    expect(isPending()).toBe(false);
    expect(frames.requested).toHaveBeenCalledTimes(2);
  });

  it('new rows from the consumer during the mount render complete', () => {
    holdFrames();
    const { rerender } = render(<Host rows={makeRows(200)} />);
    const next = makeRows(120, 500);
    rerender(<Host rows={next} />);
    expect(rowNames()).toEqual(next.map((r) => r.name));
    expect(isPending()).toBe(false);
  });

  it('a new array of the same rows keeps the mount going', () => {
    const frames = holdFrames();
    const rows = makeRows(200);
    const { rerender } = render(<Host rows={rows} />);
    rerender(<Host rows={[...rows]} />);
    expect(dataRows()).toHaveLength(30);
    expect(isPending()).toBe(true);
    frames.release();
    expect(dataRows()).toHaveLength(60);
    // The blocks keep growing across a new array of the same rows: 60 more, then the last 80.
    rerender(<Host rows={[...rows]} />);
    expect(dataRows()).toHaveLength(60);
    frames.release();
    expect(dataRows()).toHaveLength(120);
    frames.release();
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
  });

  it('selecting all during the mount selects every result; the rows that mount later are checked', () => {
    const frames = holdFrames();
    render(<Host rows={makeRows(100)} selectable />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all results' }));
    expect(isPending()).toBe(true);
    expect(latestTable!.selection.selectedResultCount).toBe(100);
    frames.release(2);
    expect(dataRows()).toHaveLength(100);
    expect(screen.getByRole('checkbox', { name: 'Select Item 99' })).toBeChecked();
  });

  it('selecting a mounted row during the mount keeps the mount going', () => {
    const frames = holdFrames();
    render(<Host rows={makeRows(100)} selectable />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Item 2' }));
    expect(screen.getByRole('checkbox', { name: 'Select Item 2' })).toBeChecked();
    expect(dataRows()).toHaveLength(30);
    expect(isPending()).toBe(true);
    frames.release();
    expect(dataRows()).toHaveLength(60);
  });

  it('pending rows do not set aria-busy', () => {
    holdFrames();
    const { rerender } = render(<Host rows={makeRows(200)} />);
    expect(isPending()).toBe(true);
    expect(scroller()).not.toHaveAttribute('aria-busy');
    rerender(<Host rows={makeRows(200)} status="loading" />);
    expect(scroller()).toHaveAttribute('aria-busy', 'true');
  });

  it('a key mounts the pending rows, a modifier alone does not', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    for (const key of ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'OS']) fireEvent.keyDown(document.body, { key });
    expect(dataRows()).toHaveLength(30);
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
  });

  it('a key mounts the rows before the listeners that come after the table’s', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    let seen = -1;
    const later = () => {
      seen = dataRows().length;
    };
    window.addEventListener('keydown', later);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' });
    window.removeEventListener('keydown', later);
    expect(seen).toBe(200);
  });

  it('a key whose propagation stops at its target still mounts the rows (a capture listener on window)', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    const stop = (event: Event) => event.stopPropagation();
    document.body.addEventListener('keydown', stop);
    try {
      fireEvent.keyDown(document.body, { key: 'Tab' });
    } finally {
      document.body.removeEventListener('keydown', stop);
    }
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
  });

  it('a scroll of the container, or of anything, mounts the pending rows', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    fireEvent.scroll(scroller());
    expect(dataRows()).toHaveLength(200);
    cleanup();
    render(<Host rows={makeRows(200)} />);
    fireEvent.scroll(window);
    expect(dataRows()).toHaveLength(200);
  });

  it('print and a hidden page mount the pending rows', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(dataRows()).toHaveLength(200);
    cleanup();

    render(<Host rows={makeRows(200)} />);
    // A visibility change to visible mounts nothing.
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(dataRows()).toHaveLength(30);
    setVisibility('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
  });

  it('a table mounted in a hidden page mounts every row at the first commit', () => {
    const frames = holdFrames();
    const listeners = spyListeners();
    setVisibility('hidden');
    const commits: string[] = [];
    render(
      <Profiler id="t" onRender={(_id, phase) => commits.push(phase)}>
        <Host rows={makeRows(200)} />
      </Profiler>,
    );
    expect(commits).toEqual(['mount']);
    expect(dataRows()).toHaveLength(200);
    expect(spacers()).toHaveLength(0);
    expect(listeners.added).toEqual([]);
    expect(frames.requested).not.toHaveBeenCalled();
  });

  it('without requestAnimationFrame every row mounts at once', () => {
    const raf = window.requestAnimationFrame;
    const caf = window.cancelAnimationFrame;
    // @ts-expect-error -- a browser without frames
    delete window.requestAnimationFrame;
    try {
      const commits: string[] = [];
      render(
        <Profiler id="t" onRender={(_id, phase) => commits.push(phase)}>
          <Host rows={makeRows(200)} />
        </Profiler>,
      );
      expect(commits).toEqual(['mount']);
      expect(dataRows()).toHaveLength(200);
      expect(isPending()).toBe(false);
      cleanup();
      // Nor without cancelAnimationFrame.
      window.requestAnimationFrame = raf;
      // @ts-expect-error -- a browser without frames
      delete window.cancelAnimationFrame;
      render(<Host rows={makeRows(200)} />);
      expect(dataRows()).toHaveLength(200);
    } finally {
      window.requestAnimationFrame = raf;
      window.cancelAnimationFrame = caf;
    }
  });

  it('unmount during the mount leaves no frame and no listener', () => {
    const frames = holdFrames();
    const listeners = spyListeners();
    const { unmount } = render(<Host rows={makeRows(200)} />);
    frames.release();
    expect(listeners.remaining().sort()).toEqual(['beforeprint', 'keydown', 'scroll', 'visibilitychange']);
    expect(frames.live()).toBe(1);
    unmount();
    expect(listeners.remaining()).toEqual([]);
    expect(frames.live()).toBe(0);
  });

  it('the listeners go with the completion, and the attribute with them', () => {
    const frames = holdFrames();
    const listeners = spyListeners();
    render(<Host rows={makeRows(61)} />);
    frames.release();
    expect(isPending()).toBe(true);
    frames.release();
    expect(isPending()).toBe(false);
    expect(listeners.remaining()).toEqual([]);
    expect(frames.live()).toBe(0);
  });

  it('StrictMode runs one sequence', () => {
    const frames = holdFrames();
    const listeners = spyListeners();
    render(
      <StrictMode>
        <Host rows={makeRows(200)} />
      </StrictMode>,
    );
    for (const count of [60, 120]) {
      expect(frames.live()).toBe(1);
      expect(listeners.remaining()).toHaveLength(4);
      frames.release();
      expect(dataRows()).toHaveLength(count);
    }
    frames.release();
    expect(dataRows()).toHaveLength(200);
    expect(frames.live()).toBe(0);
    expect(listeners.remaining()).toEqual([]);
  });

  it('two tables in a page: each completes, and one key mounts both', () => {
    const frames = holdFrames();
    render(
      <>
        <Host rows={makeRows(61)} name="One" />
        <Host rows={makeRows(200)} name="Two" />
      </>,
    );
    frames.release(2);
    expect(dataRows('One')).toHaveLength(61);
    expect(dataRows('Two')).toHaveLength(120);
    expect(isPending('One')).toBe(false);
    expect(isPending('Two')).toBe(true);
    cleanup();

    render(
      <>
        <Host rows={makeRows(61)} name="One" />
        <Host rows={makeRows(200)} name="Two" />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(dataRows('One')).toHaveLength(61);
    expect(dataRows('Two')).toHaveLength(200);
  });

  it('the rows in view at the mount are mounted before the paint (layout effect)', () => {
    holdFrames();
    // A view 2,400 px tall, the spacer 1,000 px from its top with a pitch of 47 px: 30 rows of it are in view.
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(2400);
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('tr[data-rop-pending]')) {
        const pending = Number(/\* (\d+) -/.exec(this.querySelector('td')!.style.height)![1]);
        return rect(1000, pending * 47);
      }
      if (this.matches('div[tabindex]')) return rect(0, 9400);
      return original.call(this);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(9400);
    const commits: string[] = [];
    render(
      <Profiler id="t" onRender={(_id, phase) => commits.push(phase)}>
        <Host rows={makeRows(200)} />
      </Profiler>,
    );
    // ceil((2400 − 1000) / 47) = 30 rows of the spacer: 60 rows, in the commit that follows the mount's layout effect.
    expect(dataRows()).toHaveLength(60);
    // A nested update: the one a layout effect schedules, committed before the browser paints.
    expect(commits).toEqual(['mount', 'nested-update']);
    expect(isPending()).toBe(true);
  });

  it('the rows in view are bounded by the scroller’s box, not only by the viewport', () => {
    holdFrames();
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(2400);
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('tr[data-rop-pending]')) return rect(1000, 170 * 47);
      if (this.matches('div[tabindex]')) return rect(100, 1000);
      return original.call(this);
    });
    // The scroller shows 1,000 px from 100: down to 1,100, so 100 px of the spacer: 3 rows.
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1000);
    render(<Host rows={makeRows(200)} />);
    expect(dataRows()).toHaveLength(33);
  });

  it('a spacer out of view adds no row at the mount', () => {
    holdFrames();
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('tr[data-rop-pending]')) return rect(1500, 170 * 47);
      if (this.matches('div[tabindex]')) return rect(0, 9400);
      return original.call(this);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(9400);
    const commits: string[] = [];
    render(
      <Profiler id="t" onRender={(_id, phase) => commits.push(phase)}>
        <Host rows={makeRows(200)} />
      </Profiler>,
    );
    expect(dataRows()).toHaveLength(30);
    expect(commits).toEqual(['mount']);
  });

  it('false mounts every row at the first commit', () => {
    const frames = holdFrames();
    render(<Host rows={makeRows(200)} progressive={false} />);
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
    expect(spacers()).toHaveLength(0);
    expect(frames.requested).not.toHaveBeenCalled();
  });

  it('a change of what the rows read during the mount reaches the rows mounted and the rows to come', () => {
    // The body skips a render of the table that changes nothing of it (part 5c): a label of the rows, the selection
    // column or the selection itself is a change of it.
    const frames = holdFrames();
    const rows = makeRows(200);
    const pick = (label: string) => `Pick ${label}`;
    function Labelled({ labelled, selectable }: { labelled: boolean; selectable: boolean }) {
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, selectable, getRowLabel: (r) => r.name });
      latestTable = table;
      return <ListReportTable table={table} aria-label="Items" labels={labelled ? { selectRow: pick } : undefined} />;
    }
    const checkboxNames = () => dataRows().map((tr) => tr.querySelector('input[type="checkbox"]')?.getAttribute('aria-label') ?? null);
    const { rerender } = render(<Labelled labelled={false} selectable={false} />);
    expect(isPending()).toBe(true);
    expect(checkboxNames().every((name) => name === null)).toBe(true);
    // The selection column during the mount: on the rows mounted and on the next ones.
    rerender(<Labelled labelled={false} selectable />);
    expect(isPending()).toBe(true);
    expect(checkboxNames()).toEqual(rows.slice(0, 30).map((r) => `Select ${r.name}`));
    frames.release();
    expect(checkboxNames()).toEqual(rows.slice(0, 60).map((r) => `Select ${r.name}`));
    // A label of the rows during the mount.
    rerender(<Labelled labelled selectable />);
    expect(isPending()).toBe(true);
    expect(checkboxNames()).toEqual(rows.slice(0, 60).map((r) => `Pick ${r.name}`));
    // The selection during the mount (a new table, the same rows).
    act(() => latestTable!.selection.toggle('r1'));
    expect(isPending()).toBe(true);
    expect(dataRows()[1]!.querySelector('input')).toBeChecked();
    frames.release(2);
    expect(isPending()).toBe(false);
    expect(checkboxNames()).toEqual(rows.map((r) => `Pick ${r.name}`));
    expect(dataRows().filter((tr) => tr.querySelector('input')?.checked)).toHaveLength(1);
  });

  it('row actions, their inline form and the labels set during the mount reach the rows mounted and the rows to come', () => {
    // The same table on every render (its owner does not render again): only the props of the table change.
    const frames = holdFrames();
    const actions: ListReportRowActions<Item> = () => [{ id: 'edit', label: 'Edit', icon: <svg />, onSelect: () => {} }];
    type Labels = {
      selectRow?: (label: string) => string;
      rowActions?: (label: string) => string;
      rowAction?: (actionLabel: string, rowLabel: string) => string;
    };
    type Props = { rowActions?: ListReportRowActions<Item>; inline?: number; labels?: Labels };
    let setProps: (props: Props) => void = () => {};
    function WithProps({ table }: { table: UseListReportReturn<Item> }) {
      const [props, set] = useState<Props>({});
      setProps = set;
      return (
        <ListReportTable table={table} aria-label="Items" rowActions={props.rowActions} rowActionsInline={props.inline} labels={props.labels} />
      );
    }
    function Owner({ rows }: { rows: readonly Item[] }) {
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, selectable: true, getRowLabel: (r) => r.name });
      return <WithProps table={table} />;
    }
    const rows = makeRows(40);
    const buttons = () => dataRows().map((tr) => tr.querySelectorAll('button').length);
    const checkboxNames = () => dataRows().map((tr) => tr.querySelector('input[type="checkbox"]')?.getAttribute('aria-label'));
    // The names of each row's buttons: the inline "Edit" and the menu trigger (both forms are in the DOM).
    const buttonNames = () => dataRows().map((tr) => [...tr.querySelectorAll('button')].map((b) => b.getAttribute('aria-label')).join(' | '));
    const named = (count: number, name: (label: string) => string) => rows.slice(0, count).map((r) => name(r.name));
    render(<Owner rows={rows} />);
    expect(isPending()).toBe(true);
    expect(buttons()).toEqual(Array(30).fill(0));
    // The actions during the mount: a menu trigger on the rows mounted and on the next ones.
    act(() => setProps({ rowActions: actions }));
    expect(isPending()).toBe(true);
    expect(buttons()).toEqual(Array(30).fill(1));
    // Their inline form during the mount: one more button per row.
    act(() => setProps({ rowActions: actions, inline: 1 }));
    expect(isPending()).toBe(true);
    expect(buttons()).toEqual(Array(30).fill(2));
    // A label of the rows during the mount.
    expect(checkboxNames()).toEqual(rows.slice(0, 30).map((r) => `Select ${r.name}`));
    // Each label below changes alone: the others keep their function, so only that label can tell the body to render.
    const pick = (label: string) => `Pick ${label}`;
    const more = (label: string) => `More for ${label}`;
    const arrow = (action: string, label: string) => `${action} → ${label}`;
    act(() => setProps({ rowActions: actions, inline: 1, labels: { selectRow: pick } }));
    expect(isPending()).toBe(true);
    expect(checkboxNames()).toEqual(rows.slice(0, 30).map((r) => `Pick ${r.name}`));
    expect(buttonNames()).toEqual(named(30, (l) => `Edit ${l} | Actions for ${l}`));
    // The name of the menu trigger during the mount.
    act(() => setProps({ rowActions: actions, inline: 1, labels: { selectRow: pick, rowActions: more } }));
    expect(isPending()).toBe(true);
    expect(buttonNames()).toEqual(named(30, (l) => `Edit ${l} | More for ${l}`));
    // The name of the inline buttons during the mount.
    act(() => setProps({ rowActions: actions, inline: 1, labels: { selectRow: pick, rowActions: more, rowAction: arrow } }));
    expect(isPending()).toBe(true);
    expect(buttonNames()).toEqual(named(30, (l) => `Edit → ${l} | More for ${l}`));
    // The rows to come get all of it.
    frames.release();
    expect(isPending()).toBe(false);
    expect(buttons()).toEqual(Array(40).fill(2));
    expect(checkboxNames()).toEqual(rows.map((r) => `Pick ${r.name}`));
    expect(buttonNames()).toEqual(named(40, (l) => `Edit → ${l} | More for ${l}`));
  });

  it('progressive rows are the default', () => {
    const frames = holdFrames();
    function Default() {
      const [rows] = useState(() => makeRows(200));
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
      return <ListReportTable table={table} aria-label="Items" />;
    }
    render(<Default />);
    expect(rowNames()).toEqual(makeRows(30).map((r) => r.name));
    expect(spacers()).toHaveLength(1);
    expect(isPending()).toBe(true);
    frames.release(3);
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
    cleanup();
    function DefaultReport() {
      const [rows] = useState(() => makeRows(200));
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
      return <ListReport title="Items" table={table} />;
    }
    render(<DefaultReport />);
    expect(dataRows()).toHaveLength(30);
    expect(isPending()).toBe(true);
    frames.release(3);
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
  });

  it('with fake timers the frames advance with the fake clock (Vitest fakes requestAnimationFrame)', () => {
    vi.useFakeTimers();
    try {
      render(<Host rows={makeRows(200)} />);
      expect(dataRows()).toHaveLength(30);
      expect(isPending()).toBe(true);
      for (const count of [60, 120]) {
        act(() => vi.advanceTimersToNextFrame());
        expect(dataRows()).toHaveLength(count);
      }
      act(() => vi.advanceTimersToNextFrame());
      expect(dataRows()).toHaveLength(200);
      expect(isPending()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('progressiveRows never reaches the DOM', () => {
    holdFrames();
    render(<Host rows={makeRows(200)} />);
    expect(scroller().outerHTML).not.toMatch(/progressive/i);
  });

  it('ListReport passes progressiveRows to its table', () => {
    const frames = holdFrames();
    function Report({ progressive }: { progressive?: boolean }) {
      const [rows] = useState(() => makeRows(200));
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
      return <ListReport title="Items" table={table} progressiveRows={progressive} />;
    }
    render(<Report progressive />);
    expect(dataRows()).toHaveLength(30);
    expect(isPending()).toBe(true);
    frames.release(3);
    expect(dataRows()).toHaveLength(200);
    cleanup();
    render(<Report progressive={false} />);
    expect(dataRows()).toHaveLength(200);
    expect(isPending()).toBe(false);
  });

  it('a table mounted with the page scrolled past it adds no row at the mount', () => {
    holdFrames();
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
    const rect = (top: number, height: number) =>
      ({ top, bottom: top + height, height, left: 0, right: 1000, width: 1000, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const original = HTMLElement.prototype.getBoundingClientRect;
    // The table's box starts 10,000 px above the viewport and ends 553 px above it: the spacer is wholly above the view.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.matches('tr[data-rop-pending]')) return rect(-8543, 170 * 47);
      if (this.matches('div[tabindex]')) return rect(-10000, 9447);
      return original.call(this);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(9447);
    render(<Host rows={makeRows(200)} />);
    expect(dataRows()).toHaveLength(30);
  });

  describe('a print started from a React effect', () => {
    function printFrom(hook: typeof useEffect | typeof useLayoutEffect) {
      let atPrint = -1;
      function PrintView() {
        hook(() => {
          const onPrint = () => {
            if (atPrint < 0) atPrint = dataRows().length;
          };
          window.addEventListener('beforeprint', onPrint);
          // What `window.print()` does: `beforeprint`, synchronously.
          window.dispatchEvent(new Event('beforeprint'));
          return () => window.removeEventListener('beforeprint', onPrint);
        }, []);
        return <Host rows={makeRows(200)} />;
      }
      return { PrintView, atPrint: () => atPrint };
    }
    const warnings = (spy: { mock: { calls: unknown[][] } }) =>
      spy.mock.calls.filter((call) => String(call[0]).includes('`print()` ran during a React render or commit'));

    it.each([
      ['useEffect', useEffect],
      ['useLayoutEffect', useLayoutEffect],
    ] as const)('%s: warns once, and mounts the pending rows right after', (_name, hook) => {
      holdFrames();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { PrintView, atPrint } = printFrom(hook);
      render(<PrintView />);
      // The limit: React cannot render inside the commit, so the print saw the first rows only.
      expect(atPrint()).toBe(30);
      expect(warnings(warn)).toHaveLength(1);
      expect(String(warnings(warn)[0]?.[0])).toContain('progressiveRows={false}');
      // The pending rows are mounted right after the commit.
      expect(dataRows()).toHaveLength(200);
      expect(isPending()).toBe(false);
      // A table mounted again is another table: it warns again.
      cleanup();
      render(<PrintView />);
      expect(warnings(warn)).toHaveLength(2);
    });

    it('a layout effect that runs before the table’s own: the first rows, no warning, and the others keep arriving', () => {
      const frames = holdFrames();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      let atPrint = -1;
      // A component before the table in the tree: its layout effects run before the table's, in the same commit, so the
      // table's `beforeprint` listener is not there yet.
      function PrintFirst() {
        useLayoutEffect(() => {
          const onPrint = () => {
            if (atPrint < 0) atPrint = document.querySelectorAll('tbody tr:not([aria-hidden])').length;
          };
          window.addEventListener('beforeprint', onPrint);
          window.dispatchEvent(new Event('beforeprint'));
          return () => window.removeEventListener('beforeprint', onPrint);
        }, []);
        return null;
      }
      render(
        <>
          <PrintFirst />
          <Host rows={makeRows(200)} />
        </>,
      );
      // The DOM of the commit is in place before any layout effect: the print has the first rows.
      expect(atPrint).toBe(30);
      expect(warnings(warn)).toHaveLength(0);
      expect(dataRows()).toHaveLength(30);
      expect(isPending()).toBe(true);
      frames.release(3);
      expect(dataRows()).toHaveLength(200);
      expect(isPending()).toBe(false);
    });

    it('does not warn twice for the same table', () => {
      holdFrames();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      function Twice() {
        useEffect(() => {
          window.dispatchEvent(new Event('beforeprint'));
          window.dispatchEvent(new Event('beforeprint'));
        }, []);
        return <Host rows={makeRows(200)} />;
      }
      render(<Twice />);
      expect(warnings(warn)).toHaveLength(1);
    });

    it('a print from an event handler has every row and no warning', () => {
      holdFrames();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      let atPrint = -1;
      function Page() {
        return (
          <>
            <button
              type="button"
              onClick={() => {
                window.addEventListener('beforeprint', () => (atPrint = dataRows().length), { once: true });
                window.dispatchEvent(new Event('beforeprint'));
              }}
            >
              Print
            </button>
            <Host rows={makeRows(200)} />
          </>
        );
      }
      render(<Page />);
      fireEvent.click(screen.getByRole('button', { name: 'Print' }));
      expect(atPrint).toBe(200);
      expect(warnings(warn)).toHaveLength(0);
    });

    it('does not warn in production, and still mounts the rows right after', () => {
      holdFrames();
      vi.stubEnv('NODE_ENV', 'production');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { PrintView } = printFrom(useEffect);
      render(<PrintView />);
      expect(warnings(warn)).toHaveLength(0);
      expect(dataRows()).toHaveLength(200);
      vi.unstubAllEnvs();
    });

    it('a print with nothing pending does not warn', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      render(<Host rows={makeRows(20)} />);
      window.dispatchEvent(new Event('beforeprint'));
      expect(warnings(warn)).toHaveLength(0);
    });
  });

  describe('the waiting recipe of the Docs', () => {
    /** The rows with data (not the skeleton rows of the loading state). */
    const itemRows = () => rowNames().filter((name) => name?.startsWith('Item '));

    it('with rows that load: first the first data row, then the attribute gone', async () => {
      function Loading() {
        const [rows, setRows] = useState<Item[]>([]);
        useEffect(() => {
          const timer = setTimeout(() => setRows(makeRows(200)), 50);
          return () => clearTimeout(timer);
        }, []);
        const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
        return <ListReport title="Items" table={table} status={rows.length === 0 ? 'loading' : 'ready'} />;
      }
      render(<Loading />);
      const scroller = screen.getByRole('table').parentElement;
      // While the table loads there is no attribute: a wait for its absence alone ends at once, with no row.
      await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'));
      expect(itemRows()).toHaveLength(0);
      // The recipe: the first data row, then the attribute gone.
      await screen.findByText('Item 0');
      await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'), { timeout: 10_000 });
      expect(itemRows()).toHaveLength(200);
    });

    it('the scroll container is the parent of the table and the element of scrollerRef, never the root of ListReport', () => {
      holdFrames();
      const scrollerRef = createRef<HTMLDivElement>();
      function Report() {
        const [rows] = useState(() => makeRows(200));
        const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id });
        return <ListReport title="Items" table={table} data-testid="report" scrollerRef={scrollerRef} />;
      }
      render(<Report />);
      expect(screen.getByRole('table').parentElement).toHaveAttribute('data-rop-rows-pending');
      expect(scrollerRef.current).toBe(screen.getByRole('table').parentElement);
      // Rows are pending, and a check on the root says otherwise: the wrong element.
      expect(itemRows()).toHaveLength(30);
      expect(screen.getByTestId('report')).not.toHaveAttribute('data-rop-rows-pending');
    });
  });
});
