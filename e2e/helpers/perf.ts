// Measurement harness of the `perf` CI gate (#1112, part 0b). Read by e2e/perf/*.spec.ts; the budget and its verdict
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
//     page: `waitFor` runs a locator query of the end state every 50 ms, and `waitQuiet` a 25 ms timer loop for at
//     least QUIET_MS. That floor is small, the same on every run of a gesture, and grows with its duration; it is
//     inside every sample and every threshold alike;
//   - CPU 4x samples run after the x1 series; every page sets its rate before the gesture (1 for the x1 samples) and
//     sets it back to 1 in a `finally`, so a 4x rate never reaches a x1 sample (harness.spec.ts proves it on a fixed
//     loop).
// Not here yet (part 0c): proof that the 4x domain scales, explicit "below threshold" for Event Timing and Long
// Tasks (`longestTaskMs` and `eventMs` are null when no entry exists), the runner identity in the results.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { BrowserContext, CDPSession, Page } from '@playwright/test';

export const QUIET_MS = 300;
export const SERIES = 5;
export const CPU4X_SAMPLES = 3;
/**
 * A page whose fixed loop runs slower than this factor of the x1 calibration is throttled. A leaked 4x rate reads
 * about 4x even on the fastest of three runs; machine noise slows one run, rarely the fastest of three by 2.5x.
 */
export const LEAK_FACTOR = 2.5;
/** A fixed date for every page (`page.clock.setFixedTime`): no counter depends on the day of the run. */
export const FIXED_DATE = new Date('2026-06-15T09:00:00Z');

export type HookMode = 'count' | 'time';
type HookWindow = Window & {
  __perfHook: { mode: HookMode; renderers: { bundleType: number }[]; rendered: number; mounted: number; commits: number; reset: () => void };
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

/** Wall time (ms) of a fixed loop, the fastest of three: the probe of a leaked CPU throttling rate. */
export const fixedLoopMs = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const runs: number[] = [];
    for (let r = 0; r < 3; r++) {
      const t = performance.now();
      let x = 0;
      for (let i = 0; i < 3_000_000; i++) x = (x + i * 7) % 1_000_003;
      runs.push(performance.now() - t + (x < 0 ? 1 : 0));
    }
    return Math.min(...runs);
  });

/** Fails when the page runs the fixed loop more than LEAK_FACTOR slower than `x1Ms`, the same loop at x1. */
export async function assertNotThrottled(page: Page, x1Ms: number): Promise<void> {
  const ms = await fixedLoopMs(page);
  if (ms > x1Ms * LEAK_FACTOR) {
    throw new Error(`CPU throttling leaked into a x1 page: fixed loop ${ms.toFixed(1)} ms against ${x1Ms.toFixed(1)} ms at x1`);
  }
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
  /** The end state, false before the gesture and true after it. */
  done: (page: Page, ctx: Ctx) => Promise<boolean>;
  /** Selector of the data rows, for the per-row counters (list gestures). */
  rows?: string;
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
  threadMs: number;
  longestTaskMs: number | null;
  eventMs: number | null;
}

/** One fresh page and navigation, one gesture, one reading. */
export async function measureOnce(context: BrowserContext, gesture: Gesture, mode: HookMode, rate = 1, date = FIXED_DATE): Promise<Reading> {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    // Every page states its rate: no CDP command reads the current one back, so a x1 page never relies on the rate
    // a previous 4x page left (it is also set back to 1 in the `finally`).
    await setCpuRate(cdp, 1);
    await page.clock.setFixedTime(date);
    await page.addInitScript(installHook, mode);
    await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
    const args = gesture.args ? `&args=${encodeURIComponent(gesture.args)}` : '';
    await page.goto(`/iframe.html?id=${gesture.story}&viewMode=story${args}${gesture.query ? `&${gesture.query}` : ''}`);
    // `prepare` waits for the story's elements, so React is loaded (and injected into the hook) when it returns.
    const ctx = await gesture.prepare(page);
    await assertProductionHook(page, mode);
    await waitQuiet(page);
    if (await gesture.done(page, ctx)) throw new Error(`${gesture.name}: the end state is already true before the gesture`);
    await page.evaluate(() => {
      const w = window as unknown as HookWindow & { __perfEntries: PerformanceEntry[] };
      w.__perfEntries = [];
      const keep = (list: PerformanceObserverEntryList) => w.__perfEntries.push(...list.getEntries());
      new PerformanceObserver(keep).observe({ type: 'longtask' });
      new PerformanceObserver(keep).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit);
      w.__perfHook.reset();
    });
    if (rate !== 1) await setCpuRate(cdp, rate);
    const before = await threadTimeMs(cdp);
    await gesture.act(page, ctx);
    await waitFor(page, gesture, ctx);
    await waitQuiet(page);
    const threadMs = (await threadTimeMs(cdp)) - before;
    return { mode, threadMs, ...(await page.evaluate(readPage, gesture.rows ?? null)) };
  } finally {
    // Back to x1 also when the gesture failed: the next page must never inherit the rate.
    if (rate !== 1) await setCpuRate(cdp, 1);
    await page.close();
  }
}

async function waitFor(page: Page, gesture: Gesture, ctx: Ctx): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (!(await gesture.done(page, ctx))) {
    if (Date.now() > deadline) throw new Error(`${gesture.name}: the end state was not reached`);
    await page.waitForTimeout(50);
  }
}

function readPage(rowSelector: string | null): Omit<Reading, 'mode' | 'threadMs'> {
  const w = window as unknown as HookWindow & { __perfEntries: PerformanceEntry[] };
  const rows = rowSelector ? [...document.querySelectorAll(rowSelector)] : [];
  const all = rows.flatMap((r) => [r, ...r.querySelectorAll('*')]);
  // `getAttribute`, never `className`: on an SVG element it is an SVGAnimatedString.
  const classBytes = all.reduce((sum, el) => sum + (el.getAttribute('class')?.length ?? 0), 0);
  const per = (n: number) => (rows.length ? Math.round((n / rows.length) * 10) / 10 : null);
  const longest = (type: string) => {
    const d = w.__perfEntries.filter((e) => e.entryType === type).map((e) => e.duration);
    return d.length ? Math.max(...d) : null;
  };
  return {
    rendered: w.__perfHook.rendered,
    mounted: w.__perfHook.mounted,
    commits: w.__perfHook.commits,
    nodes: document.getElementsByTagName('*').length,
    rowCount: rows.length,
    nodesPerRow: per(all.length),
    classBytesPerRow: per(classBytes),
    longestTaskMs: longest('longtask'),
    eventMs: longest('event'),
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
  counters: { components: number[]; nodes: number[] };
  samples: number[];
  samplesSecond?: number[];
  cpu4x: number[];
  extra: Record<string, unknown>;
}

/**
 * The whole measure of a gesture: two counter readings, a warm-up and five x1 samples (five more when their median is
 * above `threshold`, the budget's), then the CPU 4x samples. Never retried.
 */
export async function measureGesture(context: BrowserContext, gesture: Gesture, threshold: number | undefined): Promise<GestureResult> {
  const one = await measureOnce(context, gesture, 'count');
  const counts = [one, await measureOnce(context, gesture, 'count')];
  await measureOnce(context, gesture, 'time');
  const series = async () => {
    const out: Reading[] = [];
    for (let i = 0; i < SERIES; i++) out.push(await measureOnce(context, gesture, 'time'));
    return out;
  };
  const first = await series();
  const samples = first.map((r) => round(r.threadMs));
  const second = threshold !== undefined && needsSecondSeries(samples, threshold) ? (await series()).map((r) => round(r.threadMs)) : undefined;
  const cpu4x: number[] = [];
  for (let i = 0; i < CPU4X_SAMPLES; i++) cpu4x.push(round((await measureOnce(context, gesture, 'time', 4)).threadMs));
  const timed = [...first];
  return {
    counters: { components: counts.map((c) => c.rendered), nodes: counts.map((c) => c.nodes) },
    samples,
    ...(second ? { samplesSecond: second } : {}),
    cpu4x,
    extra: {
      mounted: counts.map((c) => c.mounted),
      commits: counts.map((c) => c.commits),
      rowCount: one.rowCount,
      nodesPerRow: one.nodesPerRow,
      classBytesPerRow: one.classBytesPerRow,
      longestTaskMs: median(timed.map((r) => r.longestTaskMs ?? 0)) || null,
      eventMs: median(timed.map((r) => r.eventMs ?? 0)) || null,
    },
  };
}

const round = (ms: number) => Math.round(ms * 10) / 10;

/** The rule of the gate (scripts/perf-budget.mjs `judgeTime`): a second series when the first median is above. */
export const needsSecondSeries = (samples: number[], threshold: number): boolean => median(samples) > threshold;

type Env = Record<string, string | undefined>;

/** Where the results go: `PERF_OUT` (the CI job), else test-results/perf (ignored by git, never a budget file). */
export const resultsFile = (env: Env = process.env): string => resolve(env.PERF_OUT ?? 'test-results/perf', 'results.json');

/** Adds one gesture to the results file (one worker: no concurrent writer). */
export function recordResult(name: string, result: GestureResult, env: Env = process.env): void {
  const file = resultsFile(env);
  mkdirSync(dirname(file), { recursive: true });
  const all = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { environment: environment(env), gestures: {} };
  all.gestures[name] = result;
  writeFileSync(file, `${JSON.stringify(all, null, 2)}\n`);
}

/** `ci`: the run is the CI job (only CI times may become thresholds, see `propose`). */
export const environment = (env: Env = process.env) => ({ ci: env.GITHUB_ACTIONS === 'true' });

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
