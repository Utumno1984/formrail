// Measurement harness of the `perf` CI gate (#1112, parts 0b and 0c). Read by e2e/perf/*.spec.ts; the budget and its verdict
// are scripts/perf-budget.mjs. Rules of a measure, in the order they run:
//   - every counter reading and every time sample is a FRESH page and navigation (no state left by a previous
//     gesture, no overlay left open); the first time sample of a gesture is a warm-up (HTTP and code cache) and is
//     discarded;
//   - the counters come from a React DevTools hook installed before the page's scripts. It must see exactly one
//     renderer, a production one (`bundleType === 0`). It walks the committed fiber tree only in `count` mode: the
//     time samples run in `time` mode, where a commit is only counted, so the walk never inflates a time;
//   - before the gesture: fonts loaded and the page quiet (no commit, no DOM mutation for QUIET_MS), the end state
//     still false (a gesture that did nothing cannot pass); after it: the end state true, then quiet again, so a late
//     commit (an effect, a timer) is inside the window;
//   - time = main-thread CPU time (`TaskDuration` in thread ticks), not wall time; the gesture is raw input
//     (`page.mouse`, `page.keyboard`). The window between the two readings also holds the harness's own work in the
//     page, kept to what does not depend on the page's work: `waitFor` and `waitQuiet` each run one `evaluate` with a
//     25 ms timer loop that reads the clock, and `waitFor` checks the end state there (`Gesture.done`, plain DOM reads,
//     no Playwright locator) once the page has been quiet for SETTLE_MS after the gesture, then again only after a new
//     commit or DOM mutation and SETTLE_MS of quiet: one check for a gesture that ends in one stretch of work, however
//     many frames it takes. (Until #1112 part 5c the end state was a locator query sent every 50 ms: each query ran the
//     Playwright selector engine in the page, at a cost that grew with the DOM, and their number with the frames of
//     the gesture, so a mount over more frames measured the harness's queries as the page's time.);
//   - CPU 4x: a fixed loop (the calibration) is timed in thread time and in wall time on a blank page at x1, before
//     the x1 series, and at 4x after it. The 4x samples use the domain whose 4x / x1 ratio is within SCALE_RANGE
//     (thread first, then wall) and the results say which (`cpu4xDomain`); when neither scales, the gesture has no
//     4x number and reads "not scaled". Every page sets its rate before the gesture (1 for the x1 samples) and sets
//     it back to 1 in a `finally`; every 4x page (calibration and samples), after its reset, reads the loop back on the
//     same page within RESET_TOLERANCE of its x1 value (no CDP command reads the rate), so a reset that did not happen
//     fails before the next x1 sample;
//   - Event Timing (`durationThreshold: 16`, `buffered: true`) and Long Tasks (50 ms) report only slow entries: a
//     sample without an entry is BELOW, a browser without the observer NOT_MEASURED, never 0; the gesture's value is
//     the median of the samples that have an entry, BELOW when fewer than half have one;
//   - the results carry the run environment: CPU model, cores, container image (PERF_IMAGE, given by the CI job and
//     by scripts/perf-run.mjs) or NOT_IN_CONTAINER, Chromium version, and whether the run is the CI job;
//   - every measured page (`measureOnce`) records the console errors, the console warnings and the uncaught exceptions
//     of the page (part 0e) from protocol events, so nothing runs in the page: listeners on before `page.goto`, each
//     entry in the phase the harness is in when it arrives, `load` until the first thread-time reading and `gesture`
//     from it (never a timestamp). A gesture's entries are grouped (`groupConsole`) and kept also when its measure fails.
//     An exception thrown in a timer callback, which the Playwright clock of the fixed date reports as a console error,
//     is recorded as the page error it is (scripts/perf-budget.mjs `fromClockTimer`, from the location of the call);
//   - the first-frame counter (part 5a, `Gesture.firstFrame`, the list gestures only): in `count` mode, a capture
//     listener on `window` for the event that starts the gesture's work (`click`, never `pointerdown`: a frame between
//     the press and the release would read before the click's commit), added before the gesture and removed by its
//     first event, schedules one `requestAnimationFrame` there; its callback reads the components rendered so far. The
//     page's `requestAnimationFrame` is the Playwright clock's (the fixed date): a frame callback is a timer of that
//     clock, due at the next 16 ms frame of the clock's time, and the clock runs its timers in order of due time, then
//     of creation. That time catches up with real time only when the page reads it (`performance.now()`, which React's
//     scheduler calls). The reading runs after the event's own work and its microtasks (the commit of a click), and
//     before every frame callback that work schedules (due at the same frame or a later one, and created after it) and
//     every timer of 16 ms or more. Not before every timer: one under 16 ms, 0 ms included, runs before the reading
//     when it falls due before the reading's frame, and after it when a read of the time in between has moved the clock
//     past that frame, so it lands on either side depending on the clock's phase and on the page's reads. Work outside
//     the clock (React's scheduler on a MessageChannel, a ResizeObserver, a transition) can also land before the
//     reading, or sometimes before and sometimes after. A gesture whose click schedules such work (a timer under 16 ms,
//     work outside the clock) does not declare `firstFrame`: its counter would hold that work, or hold it only on some
//     runs. `time` mode adds no listener.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import type { BrowserContext, CDPSession, Page } from '@playwright/test';
import { CONSOLE_GROUP_LIMIT, CONSOLE_TEXT_LIMIT, blocksGesture, fromClockTimer } from '../../scripts/perf-budget.mjs';

export const QUIET_MS = 300;
/** How long the page stays quiet before the end state is checked (`waitFor`): longer than the gap between two frames. */
export const SETTLE_MS = 50;
export const SERIES = 5;
export const CPU4X_SAMPLES = 3;
/** A fixed loop at 4x scales in a domain when its 4x / x1 ratio is within this range (inclusive). */
export const SCALE_RANGE = [3, 5] as const;
/** A 4x page set back to x1 reads the fixed loop within this fraction of its x1 value, both ways. */
export const RESET_TOLERANCE = 0.2;
export const LOOP_ITERATIONS = 10_000_000;
/** No Event Timing or Long Tasks entry: the gesture was faster than the observer's threshold. */
export const BELOW = 'below threshold';
/** The browser has no such observer. */
export const NOT_MEASURED = 'not measured';
export const NOT_IN_CONTAINER = 'not in a container';
/** A fixed date for every page (`page.clock.setFixedTime`): no counter depends on the day of the run. */
export const FIXED_DATE = new Date('2026-06-15T09:00:00Z');

export type HookMode = 'count' | 'time';
type HookWindow = Window & {
  __perfHook: { mode: HookMode; renderers: { bundleType: number }[]; rendered: number; mounted: number; commits: number; lastCommit: number; reset: () => void };
};

/** The DevTools hook, as an init script: counts rendered and mounted components per commit (`count` mode only). */
export function installHook(mode: HookMode): void {
  // React's internal fiber tags of components (function, class, forwardRef, simple memo).
  const COMPONENT = new Set([0, 1, 11, 15]);
  const PERFORMED_WORK = 1;
  type Fiber = { tag: number; flags: number; child: Fiber | null; sibling: Fiber | null; alternate: Fiber | null };
  const state = {
    mode,
    renderers: [] as { bundleType: number }[],
    rendered: 0,
    mounted: 0,
    commits: 0,
    lastCommit: 0,
    reset() {
      state.rendered = state.mounted = state.commits = 0;
    },
  };
  const mount = (root: Fiber | null) => {
    const stack = root ? [root] : [];
    for (let f = stack.pop(); f; f = stack.pop()) {
      if (COMPONENT.has(f.tag)) {
        state.rendered++;
        state.mounted++;
      }
      if (f.sibling && f !== root) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
  };
  // DevTools' rule: a subtree whose child pointer did not change bailed out; a child with no alternate is new.
  const update = (next: Fiber, prev: Fiber) => {
    const stack: [Fiber, Fiber][] = [[next, prev]];
    for (let pair = stack.pop(); pair; pair = stack.pop()) {
      const [n, p] = pair;
      if (COMPONENT.has(n.tag) && (n.flags & PERFORMED_WORK) !== 0) state.rendered++;
      if (n.child === p.child) continue;
      for (let c = n.child; c; c = c.sibling) {
        if (c.alternate) stack.push([c, c.alternate]);
        else mount(c);
      }
    }
  };
  (window as unknown as HookWindow).__perfHook = state;
  (window as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__: unknown }).__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    isDisabled: false,
    renderers: new Map(),
    inject(renderer: { bundleType: number }) {
      state.renderers.push(renderer);
      return state.renderers.length;
    },
    onCommitFiberRoot(_id: number, root: { current: Fiber }) {
      state.commits++;
      state.lastCommit = performance.now();
      if (state.mode !== 'count') return;
      const current = root.current;
      if (current.alternate) update(current, current.alternate);
      else mount(current);
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  };
}

/** Resolves once fonts are loaded and no commit and no DOM mutation happened for `quietMs`. */
export async function waitQuiet(page: Page, quietMs = QUIET_MS): Promise<void> {
  await page.evaluate(async (ms) => {
    await document.fonts.ready;
    const hook = (window as unknown as HookWindow).__perfHook;
    await new Promise<void>((resolve, reject) => {
      let last = performance.now();
      let commits = hook.commits;
      const observer = new MutationObserver(() => (last = performance.now()));
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      const start = last;
      const tick = () => {
        const now = performance.now();
        if (hook.commits !== commits) [commits, last] = [hook.commits, now];
        if (now - last >= ms) resolve();
        else if (now - start > 15_000) reject(new Error(`the page never stayed quiet for ${ms} ms`));
        else return void setTimeout(tick, 25);
        observer.disconnect();
      };
      tick();
    });
  }, quietMs);
}

export type Domain = 'thread' | 'wall';
export type Cpu4xDomain = Domain | 'not scaled';
export interface LoopTime {
  threadMs: number;
  wallMs: number;
}

const round = (ms: number) => Math.round(ms * 10) / 10;
const roundLoop = (t: LoopTime): LoopTime => ({ threadMs: round(t.threadMs), wallMs: round(t.wallMs) });

/**
 * The fixed loop, fastest of three runs in each domain (one `evaluate` per run, read between two thread readings),
 * rounded to 0.1 ms as the results record it: the domain is decided on the numbers scripts/perf-budget.mjs checks again.
 */
export async function fixedLoop(page: Page, cdp: CDPSession): Promise<LoopTime> {
  const runs: LoopTime[] = [];
  for (let r = 0; r < 3; r++) {
    const before = await threadTimeMs(cdp);
    const wallMs = await page.evaluate((n) => {
      const t = performance.now();
      let x = 0;
      for (let i = 0; i < n; i++) x = (x + i * 7) % 1_000_003;
      return performance.now() - t + (x < 0 ? 1 : 0);
    }, LOOP_ITERATIONS);
    runs.push({ threadMs: (await threadTimeMs(cdp)) - before, wallMs });
  }
  return roundLoop({ threadMs: Math.min(...runs.map((r) => r.threadMs)), wallMs: Math.min(...runs.map((r) => r.wallMs)) });
}

/** The domain the 4x rate shows in: thread time when it scales, else wall time, else "not scaled". */
export function scalingDomain(x1: LoopTime, x4: LoopTime): Cpu4xDomain {
  const scales = (d: Domain) => {
    const ratio = d === 'thread' ? x4.threadMs / x1.threadMs : x4.wallMs / x1.wallMs;
    return ratio >= SCALE_RANGE[0] && ratio <= SCALE_RANGE[1];
  };
  if (scales('thread')) return 'thread';
  if (scales('wall')) return 'wall';
  return 'not scaled';
}

/** A reading's time in a domain (the 4x samples). */
export const inDomain = (r: { threadMs: number; wallMs: number }, domain: Domain): number => (domain === 'thread' ? r.threadMs : r.wallMs);

/** The domain a leaked rate is read in: the one that scales (wall when none does: the observers are wall time). */
const leakDomain = (domain: Cpu4xDomain): Domain => (domain === 'thread' ? 'thread' : 'wall');

/** True when `ms` is within RESET_TOLERANCE of `x1Ms`, both ways. */
export const withinReset = (ms: number, x1Ms: number): boolean => Math.abs(ms - x1Ms) <= x1Ms * RESET_TOLERANCE;

export type RateSetter = (cdp: CDPSession, rate: number) => Promise<void>;
/** How a 4x page applies its rate and goes back to x1 (the CDP call; the tests give one that does nothing). */
export interface Rates {
  apply: RateSetter;
  reset: RateSetter;
}
export const CDP_RATES: Rates = { apply: (cdp, rate) => setCpuRate(cdp, rate), reset: (cdp, rate) => setCpuRate(cdp, rate) };
/** What a 4x page reads back after its reset: the x1 fixed loop and the domain the rate shows in. */
export interface ResetCheck {
  x1: LoopTime;
  domain: Cpu4xDomain;
}

/**
 * After a 4x page: back to x1 with `rates.reset`, then the fixed loop on the same page must read within
 * RESET_TOLERANCE of its x1 value. No CDP command reads the rate back, so this is the proof the reset happened.
 */
export async function resetAndCheck(page: Page, cdp: CDPSession, rates: Rates, check: ResetCheck): Promise<void> {
  await rates.reset(cdp, 1);
  const d = leakDomain(check.domain);
  const ms = (await fixedLoop(page, cdp))[`${d}Ms`];
  const ref = check.x1[`${d}Ms`];
  if (!withinReset(ms, ref)) {
    throw new Error(`CPU throttling leaked into the x1 series: fixed loop ${ms.toFixed(1)} ms (${d}) against ${ref.toFixed(1)} ms at x1, outside ±${RESET_TOLERANCE * 100}%`);
  }
}

/** Opens a fresh page at x1 with thread-time metrics on; `run` runs on it, the page is always set back to x1 and closed. */
async function onPage<T>(context: BrowserContext, run: (page: Page, cdp: CDPSession) => Promise<T>): Promise<T> {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    // Every page states its rate: no CDP command reads the current one back.
    await setCpuRate(cdp, 1);
    await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
    return await run(page, cdp);
  } finally {
    // Back to x1 also when the page failed (a no-op on a x1 page): the next page must never inherit a rate.
    await setCpuRate(cdp, 1);
    await page.close();
  }
}

/** The x1 calibration: the fixed loop on a fresh blank page. */
export const calibrateX1 = (context: BrowserContext): Promise<LoopTime> => onPage(context, fixedLoop);

/** The 4x calibration: the fixed loop at 4x on a fresh blank page, the domain it scales in, then the reset check. */
export async function calibrateX4(context: BrowserContext, x1: LoopTime, rates: Rates = CDP_RATES): Promise<{ x4: LoopTime; domain: Cpu4xDomain }> {
  return onPage(context, async (page, cdp) => {
    await rates.apply(cdp, 4);
    const x4 = await fixedLoop(page, cdp);
    const domain = scalingDomain(x1, x4);
    await resetAndCheck(page, cdp, rates, { x1, domain });
    return { x4, domain };
  });
}

export async function setCpuRate(cdp: CDPSession, rate: number): Promise<void> {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
}

/** Main-thread CPU time of the page so far, in ms (thread ticks, not wall time). */
export async function threadTimeMs(cdp: CDPSession): Promise<number> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const task = metrics.find((m) => m.name === 'TaskDuration');
  if (!task) throw new Error('no TaskDuration metric');
  return task.value * 1000;
}

/** What `prepare` hands to the gesture: the point to click, the text before the gesture. */
export interface Ctx {
  x?: number;
  y?: number;
  text?: string;
}

export interface Gesture {
  /** The name of the budget line. */
  name: string;
  story: string;
  /** The view the page opens in: a story (the default) or a Docs page (`story` is then the Docs entry, #1112 part 7). */
  viewMode?: 'story' | 'docs';
  /** How long the end state may take after the gesture (ms); default 15 s. A whole page load needs more at CPU 4x. */
  doneWithinMs?: number;
  /**
   * The budget counters of the gesture, when not both (scripts/perf-budget.mjs `"counted"`, #1112 part 7): a whole page
   * load counts its DOM nodes only, its component count is not deterministic (it is reported in `extra.components`).
   */
  counters?: readonly ['nodes'];
  /** Storybook URL args (`rows:20`) and extra query parameters (`module=…&record=…`). */
  args?: string;
  query?: string;
  /**
   * After load and before the quiet wait: get the page to the starting point (focus a field, open a record…) and
   * return what the gesture needs (coordinates read here, so no Playwright script runs inside the window).
   */
  prepare: (page: Page) => Promise<Ctx>;
  /** The gesture itself, as raw input. */
  act: (page: Page, ctx: Ctx) => Promise<void>;
  /** The end state, false before the gesture and true after it, checked in the page (`endState`). */
  done: EndState;
  /** Selector of the data rows, for the per-row counters (list gestures). */
  rows?: string;
  /**
   * The per-row counters are budget counters (scripts/perf-budget.mjs `ROW_COUNTERS`, #1112 part 6b): only on a gesture
   * whose rows are all alike, so the values per row are whole numbers (the list fixtures). Elsewhere they are reported.
   */
  rowCounters?: boolean;
  /**
   * The event that starts the gesture's work, synchronously (#1112 part 5a): the components rendered between it and the
   * first animation frame after it are the budget counter `firstFrame` (scripts/perf-budget.mjs `FRAME_COUNTERS`). Only
   * on the list gestures, whose "Open" mounts the list in the click's own commit.
   */
  firstFrame?: 'click';
}

export interface Reading {
  mode: HookMode;
  rendered: number;
  mounted: number;
  commits: number;
  nodes: number;
  rowCount: number;
  nodesPerRow: number | null;
  classBytesPerRow: number | null;
  /** Components rendered before the first frame after `Gesture.firstFrame` (`count` mode): absent when no frame read it. */
  firstFrame?: number;
  threadMs: number;
  /** Wall time from the gesture to the last commit or DOM mutation it caused (the 4x samples in the wall domain). */
  wallMs: number;
  longestTaskMs: ObserverValue;
  /** The sum of the long tasks of the gesture (ms): reported, never budgeted (#1112 part 7, the Docs page load). */
  longTasksTotalMs: ObserverValue;
  eventMs: ObserverValue;
}

/** An Event Timing or Long Tasks reading: the longest entry (ms), BELOW without an entry, NOT_MEASURED without observer. */
export type ObserverValue = number | typeof BELOW | typeof NOT_MEASURED;

/**
 * The set-up of a fresh gesture page, shared by every measure and by the trace run (e2e/perf-trace/): rate 1, the fixed
 * date, the hook in `mode`, thread-time metrics, the story, the gesture's `prepare`, a production renderer, a quiet page
 * and the end state still false. Returns what `prepare` gave. The caller owns the page (and closes it).
 */
export async function setUpGesturePage(page: Page, cdp: CDPSession, gesture: Gesture, mode: HookMode, date = FIXED_DATE): Promise<Ctx> {
  // Every page states its rate: no CDP command reads the current one back, so a x1 page never relies on the rate
  // a previous 4x page left (measureOnce also sets it back to 1 in its `finally`).
  await setCpuRate(cdp, 1);
  await page.clock.setFixedTime(date);
  await page.addInitScript(installHook, mode);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const args = gesture.args ? `&args=${encodeURIComponent(gesture.args)}` : '';
  await page.goto(`/iframe.html?id=${gesture.story}&viewMode=${gesture.viewMode ?? 'story'}${args}${gesture.query ? `&${gesture.query}` : ''}`);
  // `prepare` waits for the story's elements, so React is loaded (and injected into the hook) when it returns.
  const ctx = await gesture.prepare(page);
  await assertProductionHook(page, mode);
  await waitQuiet(page);
  if (await readEndState(page, gesture.done, ctx)) throw new Error(`${gesture.name}: the end state is already true before the gesture`);
  return ctx;
}

export type ConsoleType = 'error' | 'warning' | 'pageerror';
export type ConsolePhase = 'load' | 'gesture';
export interface ConsoleEntry {
  type: ConsoleType;
  phase: ConsolePhase;
  text: string;
  count: number;
}
/** The console of a gesture in the results: at most CONSOLE_GROUP_LIMIT groups, and how many were left out. */
export interface ConsoleGroups {
  entries: ConsoleEntry[];
  omitted: number;
}

/**
 * Groups entries by type, phase and text (cut at CONSOLE_TEXT_LIMIT characters) with their count, in the order they
 * first came, the blocking ones (scripts/perf-budget.mjs `blocksGesture`) first: the bound never leaves out the entry
 * that fails the gesture while it keeps one that does not.
 */
export function groupConsole(raw: Omit<ConsoleEntry, 'count'>[]): ConsoleGroups {
  const groups = new Map<string, ConsoleEntry>();
  for (const { type, phase, text } of raw) {
    const cut = [...text].slice(0, CONSOLE_TEXT_LIMIT).join('');
    const key = JSON.stringify([type, phase, cut]);
    const group = groups.get(key);
    if (group) group.count++;
    else groups.set(key, { type, phase, text: cut, count: 1 });
  }
  const all = [...groups.values()].sort((a, b) => Number(blocksGesture(b)) - Number(blocksGesture(a)));
  return { entries: all.slice(0, CONSOLE_GROUP_LIMIT), omitted: Math.max(0, all.length - CONSOLE_GROUP_LIMIT) };
}

/** What the browser reported on the measured pages of one gesture. Protocol events only: no code runs in the page. */
export class ConsoleLog {
  private readonly raw: Omit<ConsoleEntry, 'count'>[] = [];

  /** Listens on `page` (before its navigation); `phase` is read when an entry arrives. */
  attach(page: Page, phase: () => ConsolePhase): void {
    page.on('console', (message) => {
      const type = message.type();
      // The clock of the fixed date reports what a timer callback throws as a console error: a page error all the same,
      // recognised by the location of the console call.
      if (type === 'error' || type === 'warning') this.raw.push(fromClockTimer({ type, phase: phase(), text: message.text() }, message.location()));
    });
    page.on('pageerror', (error) => this.raw.push({ type: 'pageerror', phase: phase(), text: `${error.name}: ${error.message}` }));
  }

  grouped(): ConsoleGroups {
    return groupConsole(this.raw);
  }
}

/** One fresh page and navigation, one gesture, one reading; with `log`, the page's console entries go into it. */
export async function measureOnce(
  context: BrowserContext,
  gesture: Gesture,
  mode: HookMode,
  rate = 1,
  date = FIXED_DATE,
  rates: Rates = CDP_RATES,
  reset?: ResetCheck,
  log?: ConsoleLog,
): Promise<Reading> {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  // The phase comes from the harness's own steps: `gesture` from the first thread-time reading on.
  let phase: ConsolePhase = 'load';
  log?.attach(page, () => phase);
  try {
    const ctx = await setUpGesturePage(page, cdp, gesture, mode, date);
    // The first-frame listener is a counter reading: never on a time sample.
    const listenOn = mode === 'count' ? (gesture.firstFrame ?? null) : null;
    await page.evaluate((listenOn) => {
      const w = window as unknown as PageWindow;
      w.__perfEntries = [];
      w.__perfObserved = PerformanceObserver.supportedEntryTypes.filter((t) => t === 'longtask' || t === 'event');
      w.__perfLastMutation = 0;
      const keep = (list: PerformanceObserverEntryList) => w.__perfEntries.push(...list.getEntries());
      const longTasks = new PerformanceObserver(keep);
      const events = new PerformanceObserver(keep);
      longTasks.observe({ type: 'longtask' });
      events.observe({ type: 'event', durationThreshold: 16, buffered: true } as PerformanceObserverInit);
      w.__perfObservers = [longTasks, events];
      new MutationObserver(() => (w.__perfLastMutation = performance.now())).observe(document, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      w.__perfHook.reset();
      if (listenOn) {
        const read = () => (w.__perfFirstFrame = w.__perfHook.rendered);
        window.addEventListener(listenOn, () => requestAnimationFrame(read), { capture: true, once: true });
      }
    }, listenOn);
    if (rate !== 1) await rates.apply(cdp, rate);
    // `buffered` hands over the entries from before the gesture (the load, `prepare`): drop them, delivered or not.
    // (No time filter: the page clock is Playwright's, while the entries carry the browser's own timestamps.)
    const start = await page.evaluate(() => {
      const w = window as unknown as PageWindow;
      for (const o of w.__perfObservers) o.takeRecords();
      w.__perfEntries = [];
      return performance.now();
    });
    phase = 'gesture';
    const before = await threadTimeMs(cdp);
    await gesture.act(page, ctx);
    await waitFor(page, gesture, ctx);
    await waitQuiet(page);
    const threadMs = (await threadTimeMs(cdp)) - before;
    const reading = { mode, threadMs, ...(await page.evaluate(readPage, { rowSelector: gesture.rows ?? null, start })) };
    if (listenOn && typeof reading.firstFrame !== 'number') throw new Error(`${gesture.name}: no animation frame read the components after the ${listenOn}`);
    if (rate !== 1 && reset) await resetAndCheck(page, cdp, rates, reset);
    return reading;
  } finally {
    // Back to x1 also when the gesture failed: the next page must never inherit the rate.
    if (rate !== 1) await setCpuRate(cdp, 1);
    await page.close();
  }
}

/**
 * The end state of a gesture, checked in the page: `check` is sent as source (as `page.evaluate` sends a function), so
 * it reads only what it is given, what `prepare` returned and `arg`, and the page. A locator query would run in the page
 * too, through the Playwright selector engine, with a cost that grows with the page's DOM: inside the measured window
 * it was part of every sample.
 */
export interface EndState {
  source: string;
  arg: unknown;
}

export function endState<A = undefined>(check: (ctx: Ctx, arg: A) => boolean, arg?: A): EndState {
  return { source: check.toString(), arg };
}

/** Reads a gesture's end state once (before the gesture, and the tests). */
export async function readEndState(page: Page, state: EndState, ctx: Ctx = {}): Promise<boolean> {
  return page.evaluate(function endStateInPage({ source, arg, ctx }) {
    // Indirect eval: the check runs in the page's global scope, with nothing of the harness around it.
    return Boolean((0, eval)(`(${source})`)(ctx, arg));
  }, { source: state.source, arg: state.arg, ctx });
}

/**
 * Waits in the page for the gesture's end state, for at most `doneWithinMs` (15 s by default); returns how many times
 * the end state was checked. One `evaluate`, no polling from outside: the check runs once the page has been quiet (no
 * commit, no DOM mutation) for SETTLE_MS after the gesture, then again only after a new commit or mutation and SETTLE_MS
 * of quiet, and once more at the limit. So it follows the quiet stretches of the gesture, not its frames: a mount over
 * N more frames costs no more checks.
 */
export async function waitFor(page: Page, gesture: Gesture, ctx: Ctx): Promise<number> {
  const { reached, checks } = await page.evaluate(
    function waitForEndState({ source, arg, ctx, settleMs, limitMs }) {
      const check = (0, eval)(`(${source})`) as (c: Ctx, a: unknown) => boolean;
      const hook = (window as unknown as HookWindow).__perfHook;
      return new Promise<{ reached: boolean; checks: number }>((resolve) => {
        let checks = 0;
        const read = () => {
          checks += 1;
          return Boolean(check(ctx, arg));
        };
        let last = performance.now();
        const start = last;
        let commits = hook.commits;
        // The first check follows SETTLE_MS of quiet after the gesture, changed or not.
        let changed = true;
        const observer = new MutationObserver(() => {
          last = performance.now();
          changed = true;
        });
        observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        const finish = (reached: boolean) => {
          observer.disconnect();
          resolve({ reached, checks });
        };
        const tick = () => {
          const now = performance.now();
          if (hook.commits !== commits) [commits, last, changed] = [hook.commits, now, true];
          if (changed && now - last >= settleMs) {
            changed = false;
            if (read()) return finish(true);
          }
          if (now - start > limitMs) return finish(read());
          setTimeout(tick, 25);
        };
        tick();
      });
    },
    { source: gesture.done.source, arg: gesture.done.arg, ctx, settleMs: SETTLE_MS, limitMs: gesture.doneWithinMs ?? 15_000 },
  );
  if (!reached) throw new Error(`${gesture.name}: the end state was not reached`);
  return checks;
}

type PageWindow = HookWindow & {
  __perfEntries: PerformanceEntry[];
  __perfObservers: PerformanceObserver[];
  __perfObserved: string[];
  __perfLastMutation: number;
  /** The first-frame reading: absent until its frame runs (and without a listener). */
  __perfFirstFrame?: number;
};

function readPage({ rowSelector, start }: { rowSelector: string | null; start: number }): Omit<Reading, 'mode' | 'threadMs'> {
  const w = window as unknown as PageWindow;
  const rows = rowSelector ? [...document.querySelectorAll(rowSelector)] : [];
  const all = rows.flatMap((r) => [r, ...r.querySelectorAll('*')]);
  // `getAttribute`, never `className`: on an SVG element it is an SVGAnimatedString.
  const classBytes = all.reduce((sum, el) => sum + (el.getAttribute('class')?.length ?? 0), 0);
  const per = (n: number) => (rows.length ? Math.round((n / rows.length) * 10) / 10 : null);
  // The values are named inline: this function runs in the page, where the module's constants do not exist.
  const longest = (type: string): ObserverValue => {
    if (!w.__perfObserved.includes(type)) return 'not measured';
    const d = w.__perfEntries.filter((e) => e.entryType === type).map((e) => e.duration);
    return d.length ? Math.max(...d) : 'below threshold';
  };
  const total = (type: string): ObserverValue => {
    if (!w.__perfObserved.includes(type)) return 'not measured';
    const d = w.__perfEntries.filter((e) => e.entryType === type).map((e) => e.duration);
    return d.length ? Math.round(d.reduce((sum, v) => sum + v, 0)) : 'below threshold';
  };
  return {
    rendered: w.__perfHook.rendered,
    mounted: w.__perfHook.mounted,
    commits: w.__perfHook.commits,
    nodes: document.getElementsByTagName('*').length,
    rowCount: rows.length,
    nodesPerRow: per(all.length),
    classBytesPerRow: per(classBytes),
    wallMs: Math.max(0, Math.max(w.__perfHook.lastCommit, w.__perfLastMutation) - start),
    longestTaskMs: longest('longtask'),
    longTasksTotalMs: total('longtask'),
    eventMs: longest('event'),
    firstFrame: w.__perfFirstFrame,
  };
}

/** The hook saw exactly one renderer, a production one, and is in the expected mode. */
export async function assertProductionHook(page: Page, mode: HookMode): Promise<void> {
  const hook = await page.evaluate(() => {
    const h = (window as unknown as HookWindow).__perfHook;
    return h ? { mode: h.mode, bundleTypes: h.renderers.map((r) => r.bundleType) } : null;
  });
  if (!hook) throw new Error('the React DevTools hook is not attached');
  if (hook.bundleTypes.length !== 1) throw new Error(`expected exactly one React renderer, saw ${hook.bundleTypes.length}`);
  if (hook.bundleTypes[0] !== 0) throw new Error(`the renderer is not a production build (bundleType ${hook.bundleTypes[0]})`);
  if (hook.mode !== mode) throw new Error(`the hook is in ${hook.mode} mode, expected ${mode}`);
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  const at = (i: number) => s[i] ?? 0;
  return s.length % 2 ? at(m) : (at(m - 1) + at(m)) / 2;
};

export interface GestureResult {
  /** `components` is absent when the gesture budgets the nodes only (`Gesture.counters`). */
  counters: { components?: number[]; nodes: number[]; nodesPerRow?: number[]; classBytesPerRow?: number[]; firstFrame?: number[] };
  /** The budget counters of the gesture, when not both (`Gesture.counters`). */
  counted?: ['nodes'];
  samples: number[];
  samplesSecond?: number[];
  /** In the domain of `cpu4xDomain`; empty when it is "not scaled". */
  cpu4x: number[];
  cpu4xDomain: Cpu4xDomain;
  extra: Record<string, unknown>;
  console: ConsoleGroups;
}

/** The value of a gesture from its samples: the median of those with an entry, BELOW when fewer than half have one. */
export function observerMedian(values: ObserverValue[]): ObserverValue {
  if (values.length === 0 || values.includes(NOT_MEASURED)) return NOT_MEASURED;
  const entries = values.filter((v): v is number => typeof v === 'number');
  if (entries.length * 2 < values.length) return BELOW;
  return round(median(entries));
}

/**
 * The whole measure of a gesture: two counter readings, the x1 calibration, a warm-up and five x1 samples (five more
 * when their median is above `threshold`, the budget's), the 4x calibration, the CPU 4x samples in the domain that
 * scales (none when neither does), each 4x page read back at x1 after its reset. Never retried. `rates`: tests only.
 * The console entries of every measured page go into `log`, which the caller still reads when the measure throws.
 */
export async function measureGesture(
  context: BrowserContext,
  gesture: Gesture,
  threshold: number | undefined,
  rates: Rates = CDP_RATES,
  log = new ConsoleLog(),
): Promise<GestureResult> {
  const one = await measureOnce(context, gesture, 'count', 1, FIXED_DATE, rates, undefined, log);
  const counts = [one, await measureOnce(context, gesture, 'count', 1, FIXED_DATE, rates, undefined, log)];
  const x1 = await calibrateX1(context);
  await measureOnce(context, gesture, 'time', 1, FIXED_DATE, rates, undefined, log);
  const series = async () => {
    const out: Reading[] = [];
    for (let i = 0; i < SERIES; i++) out.push(await measureOnce(context, gesture, 'time', 1, FIXED_DATE, rates, undefined, log));
    return out;
  };
  const first = await series();
  const samples = first.map((r) => round(r.threadMs));
  const second = threshold !== undefined && needsSecondSeries(samples, threshold) ? (await series()).map((r) => round(r.threadMs)) : undefined;
  const { x4, domain: cpu4xDomain } = await calibrateX4(context, x1, rates);
  const cpu4x: number[] = [];
  for (let i = 0; i < CPU4X_SAMPLES && cpu4xDomain !== 'not scaled'; i++) {
    const r = await measureOnce(context, gesture, 'time', 4, FIXED_DATE, rates, { x1, domain: cpu4xDomain }, log);
    cpu4x.push(round(inDomain(r, cpu4xDomain)));
  }
  const timed = [...first];
  const base = { components: counts.map((c) => c.rendered), nodes: counts.map((c) => c.nodes) };
  return {
    counters: {
      ...(gesture.counters ? { nodes: base.nodes } : base),
      ...(gesture.rowCounters ? rowCounters(counts) : {}),
      // Read on both counter pages (measureOnce throws when a declared reading is missing).
      ...(gesture.firstFrame ? { firstFrame: counts.map((c) => c.firstFrame ?? 0) } : {}),
    },
    ...(gesture.counters ? { counted: ['nodes'] as ['nodes'] } : {}),
    samples,
    ...(second ? { samplesSecond: second } : {}),
    cpu4x,
    cpu4xDomain,
    extra: {
      calibration: { x1, x4 },
      mounted: counts.map((c) => c.mounted),
      commits: counts.map((c) => c.commits),
      rowCount: one.rowCount,
      nodesPerRow: one.nodesPerRow,
      classBytesPerRow: one.classBytesPerRow,
      longestTaskMs: observerMedian(timed.map((r) => r.longestTaskMs)),
      longTasksTotalMs: observerMedian(timed.map((r) => r.longTasksTotalMs)),
      // A counter the gesture does not budget is still reported.
      ...(gesture.counters ? { components: base.components } : {}),
      eventMs: observerMedian(timed.map((r) => r.eventMs)),
    },
    console: log.grouped(),
  };
}

/**
 * The per-row counters of two readings, as budget counters: whole numbers, or the measure throws (rows that differ
 * give a mean with a fraction, which no exact counter can hold).
 */
export function rowCounters(counts: Pick<Reading, 'nodesPerRow' | 'classBytesPerRow'>[]): { nodesPerRow: number[]; classBytesPerRow: number[] } {
  const whole = (name: string, values: (number | null)[]) => {
    for (const v of values) if (!Number.isInteger(v)) throw new Error(`${name} per row is not a whole number (${v}): the rows of a budgeted list must be alike`);
    return values as number[];
  };
  return { nodesPerRow: whole('nodes', counts.map((c) => c.nodesPerRow)), classBytesPerRow: whole('class bytes', counts.map((c) => c.classBytesPerRow)) };
}

/**
 * `measureGesture` with its own console log: when the measure throws, the gesture is recorded with its console only
 * (part 0e: the check lists the entries next to "not measured") and the error is thrown again.
 */
export async function measureKeepingConsole(context: BrowserContext, gesture: Gesture, threshold: number | undefined, env: Env = process.env): Promise<GestureResult> {
  const log = new ConsoleLog();
  try {
    return await measureGesture(context, gesture, threshold, CDP_RATES, log);
  } catch (error) {
    recordResult(gesture.name, { console: log.grouped() }, env, context.browser()?.version());
    throw error;
  }
}

/** The rule of the gate (scripts/perf-budget.mjs `judgeTime`): a second series when the first median is above. */
export const needsSecondSeries = (samples: number[], threshold: number): boolean => median(samples) > threshold;

type Env = Record<string, string | undefined>;

/** Where the results go: `PERF_OUT` (the CI job), else test-results/perf (ignored by git, never a budget file). */
export const resultsFile = (env: Env = process.env): string => resolve(env.PERF_OUT ?? 'test-results/perf', 'results.json');
/** The directory the trace run writes `traces/<gesture>.json` into: the results' directory. */
export const resultsDir = (env: Env = process.env): string => dirname(resultsFile(env));

/**
 * Adds one gesture to the results file (one worker: no concurrent writer); `chromium` is the browser version. A gesture
 * whose measure failed is recorded with its console only.
 */
export function recordResult(name: string, result: GestureResult | Pick<GestureResult, 'console'>, env: Env = process.env, chromium = 'unknown'): void {
  const file = resultsFile(env);
  mkdirSync(dirname(file), { recursive: true });
  const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { environment: environment(env, chromium), gestures: {} };
  all.gestures[name] = result;
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

/** What the run environment is read from (a parameter, so the tests can give another machine). */
export interface SystemProbe {
  cpuinfo: () => string | null;
  cores: () => number;
  inContainer: () => boolean;
}
const SYSTEM: SystemProbe = {
  cpuinfo: () => (existsSync('/proc/cpuinfo') ? readFileSync('/proc/cpuinfo', 'utf8') : null),
  cores: () => availableParallelism(),
  inContainer: () => existsSync('/.dockerenv'),
};

/**
 * The run environment (scripts/perf-budget.mjs validates it and prints it above the summary table). `ci`: the run is
 * the CI job (only CI times may become thresholds, see `propose`). `image`: PERF_IMAGE, the pinned image reference with
 * its digest; inside a container that was not given it, "unknown"; outside a container, NOT_IN_CONTAINER.
 */
export function environment(env: Env = process.env, chromium = 'unknown', system: SystemProbe = SYSTEM) {
  return {
    ci: env.GITHUB_ACTIONS === 'true',
    cpu: system.cpuinfo()?.match(/^model name\s*:\s*(.+)$/m)?.[1]?.trim() || 'unknown',
    cores: system.cores(),
    image: env.PERF_IMAGE || (system.inContainer() ? 'unknown' : NOT_IN_CONTAINER),
    chromium,
  };
}

/** The budget line's threshold of a gesture, if the committed budget has one. */
export function budgetThreshold(name: string): number | undefined {
  const file = resolve('perf-budget.json');
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, 'utf8')).gestures?.[name]?.time?.threshold;
}

/** The commit the served build was made from must be the commit of this checkout. */
export function expectedCommit(): string {
  return process.env.PERF_EXPECTED_COMMIT ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
}
