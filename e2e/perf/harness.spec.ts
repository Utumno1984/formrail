import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type BrowserContext, type ConsoleMessage, type Page, type Request, type Response, type WebError } from '@playwright/test';
import {
  BELOW,
  CDP_RATES,
  ConsoleLog,
  CPU4X_SAMPLES,
  FIXED_DATE,
  NOT_MEASURED,
  SCALE_RANGE,
  SERIES,
  assertProductionHook,
  calibrateX1,
  calibrateX4,
  endState,
  expectedCommit,
  installHook,
  measureGesture,
  measureKeepingConsole,
  measureOnce,
  needsSecondSeries,
  readEndState,
  setCpuRate,
  setUpGesturePage,
  threadTimeMs,
  waitFor,
  waitQuiet,
  inDomain,
  type Gesture,
  type GestureResult,
  type LoopTime,
  type Rates,
} from '../helpers/perf';
import { CLOCK_CONSOLE_CALL } from '../../scripts/perf-budget.mjs';
import { hold, installFrameHold, release } from '../helpers/progressive-rows';
import { CALIBRATION, DATA_ROWS, GESTURES, LIST_FULL, LIST_SIMPLE, ROWS_PENDING, calibration, openList } from './gestures';

// #1112, parts 0b and 0c: the measuring instrument itself. Each test proves that a measure means what the gate takes it
// for.

const ratioIn = (cal: { x1: LoopTime; x4: LoopTime }, domain: 'thread' | 'wall') =>
  domain === 'thread' ? cal.x4.threadMs / cal.x1.threadMs : cal.x4.wallMs / cal.x1.wallMs;
const noRate = async () => {};
/**
 * The calibration with its late commit (`lateMs`): "Open" renders 101 components; 100 ms later the fixture renders
 * itself and its 100 leaves again and mounts 10 more.
 */
const LATE_RENDERED = 101 + 1 + 100 + 10;
/** The median of an odd count (the series here are five or three samples). */
const middle = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;

test('every gesture result carries counters and times', async ({ context }) => {
  const r = await measureGesture(context, calibration(), undefined);
  expect(r.counters.components).toEqual([101, 101]);
  expect(r.counters.nodes).toHaveLength(2);
  expect(r.counters.nodes[0]).toBeGreaterThan(300);
  // A gesture that does not ask for them (rowCounters unset) carries no per-row counter, rows or not.
  expect(Object.keys(r.counters).sort()).toEqual(['components', 'nodes']);
  expect(r.samples).toHaveLength(SERIES);
  expect(r.samples.every((ms) => ms > 0)).toBe(true);
  expect(r.cpu4x).toHaveLength(CPU4X_SAMPLES);
  expect(['thread', 'wall']).toContain(r.cpu4xDomain);
  expect(r.extra).toMatchObject({ mounted: [100, 100], commits: [1, 1], rowCount: 100, nodesPerRow: 3, classBytesPerRow: 6 });
  expect(Object.keys(r.extra)).toEqual(expect.arrayContaining(['longestTaskMs', 'eventMs', 'calibration']));
  for (const key of ['longestTaskMs', 'eventMs']) {
    const v = r.extra[key];
    expect(v === BELOW || (typeof v === 'number' && v > 0), `${key}: ${String(v)}`).toBe(true);
  }
});

test('thread time counts work, not waiting', async ({ page, context }) => {
  await page.addInitScript(installHook, 'time' as const);
  await page.goto(`/iframe.html?id=${CALIBRATION}&viewMode=story`);
  await page.getByRole('button', { name: 'Open', exact: true }).waitFor();
  await waitQuiet(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  const span = async (fn: () => Promise<unknown>) => {
    const before = await threadTimeMs(cdp);
    await fn();
    return (await threadTimeMs(cdp)) - before;
  };
  const busy = await span(() => page.evaluate(() => {
    const t = performance.now();
    while (performance.now() - t < 300);
  }));
  const idle = await span(() => page.evaluate(() => new Promise((r) => setTimeout(r, 300))));
  expect(busy).toBeGreaterThanOrEqual(250);
  expect(idle).toBeLessThan(50);
});

test('every list gesture emits the per-row counters, as whole numbers, and a showcase gesture none', async ({ context }) => {
  test.setTimeout(240_000);
  const lists = GESTURES.filter((g) => g.name.startsWith('list-'));
  expect(lists).toHaveLength(6);
  for (const gesture of lists) {
    expect(gesture.rowCounters, gesture.name).toBe(true);
    const r = await measureGesture(context, gesture, undefined, { ...CDP_RATES, apply: noRate });
    for (const counter of ['nodesPerRow', 'classBytesPerRow'] as const) {
      const readings = r.counters[counter];
      expect(readings, `${gesture.name}: ${counter}`).toHaveLength(2);
      expect(readings?.every((v) => Number.isInteger(v) && v > 0), `${gesture.name}: ${counter} ${String(readings)}`).toBe(true);
    }
  }
  const showcase = GESTURES.filter((g) => !g.name.startsWith('list-'));
  expect(showcase.length).toBeGreaterThan(0);
  expect(showcase.filter((g) => g.rowCounters).map((g) => g.name)).toEqual([]);
});

test('the counters come from the production renderer', async ({ page }) => {
  await page.goto(`/iframe.html?id=${CALIBRATION}&viewMode=story`);
  await expect(assertProductionHook(page, 'count')).rejects.toThrow('not attached');
  const reading = await measureOnce(page.context(), calibration(), 'count');
  expect(reading.rendered).toBe(101);
  // The same check refuses a development renderer and a second renderer.
  const dev = await page.context().newPage();
  await dev.addInitScript(() => {
    const w = window as unknown as { __perfHook: { mode: string; renderers: { bundleType: number }[] } };
    w.__perfHook = { mode: 'count', renderers: [{ bundleType: 1 }] };
  });
  await dev.goto(`/iframe.html?id=${CALIBRATION}&viewMode=story`);
  await expect(assertProductionHook(dev, 'count')).rejects.toThrow('not a production build');
  await dev.evaluate(() => (window as unknown as { __perfHook: { renderers: unknown[] } }).__perfHook.renderers.push({ bundleType: 0 }));
  await expect(assertProductionHook(dev, 'count')).rejects.toThrow('exactly one React renderer');
  await dev.close();
  // And a hook in the wrong mode (a time sample with the counting walk on).
  const counting = await page.context().newPage();
  await counting.addInitScript(() => {
    (window as unknown as { __perfHook: unknown }).__perfHook = { mode: 'count', renderers: [{ bundleType: 0 }] };
  });
  await counting.goto(`/iframe.html?id=${CALIBRATION}&viewMode=story`);
  await assertProductionHook(counting, 'count');
  await expect(assertProductionHook(counting, 'time')).rejects.toThrow('the hook is in count mode, expected time');
  await counting.close();
});

/** Runs scripts/perf-budget.mjs check on a budget built from `base` and results from `measured`. */
function check(name: string, base: { rendered: number; nodes: number }, measured: { rendered: number; nodes: number }) {
  const dir = mkdtempSync(join(tmpdir(), 'perf-probe-'));
  const line = { counters: { components: base.rendered, nodes: base.nodes }, time: { threshold: 200, fixed: true } };
  writeFileSync(join(dir, 'budget.json'), JSON.stringify({ version: 1, gestures: { [name]: line } }));
  const counters = { components: [measured.rendered, measured.rendered], nodes: [measured.nodes, measured.nodes] };
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ gestures: { [name]: { counters, samples: [1, 1, 1, 1, 1] } } }));
  try {
    execFileSync('node', [resolve('scripts/perf-budget.mjs'), 'check', '--results', join(dir, 'results.json'), '--budget', join(dir, 'budget.json')], {
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
    });
    return { code: 0, err: '' };
  } catch (error) {
    const e = error as { status: number; stderr: string };
    return { code: e.status, err: e.stderr };
  }
}

/** Runs scripts/perf-budget.mjs check on one gesture's measured result against one budget line; the FAIL lines it prints. */
function checkResult(name: string, line: { counters: Record<string, number>; time: { threshold: number } }, result: GestureResult) {
  const dir = mkdtempSync(join(tmpdir(), 'perf-probe-'));
  writeFileSync(join(dir, 'budget.json'), JSON.stringify({ version: 1, gestures: { [name]: line } }));
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ gestures: { [name]: result } }));
  try {
    execFileSync('node', [resolve('scripts/perf-budget.mjs'), 'check', '--results', join(dir, 'results.json'), '--budget', join(dir, 'budget.json')], {
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
    });
    return { code: 0, failures: [] as string[] };
  } catch (error) {
    const e = error as { status: number; stderr: string };
    return { code: e.status, failures: e.stderr.split('\n').filter((l) => l.startsWith('FAIL ')) };
  }
}

test('one extra component per cell turns the counter red', async ({ context }) => {
  const plain = await measureOnce(context, openList(200, false), 'count');
  const probed = await measureOnce(context, openList(200, false, ';probe:!true'), 'count');
  expect(check('list-200-simple', plain, plain).code).toBe(0);
  // The counter sees the probe exactly: one more component per cell (200 rows x 4 columns).
  expect(probed.rendered - plain.rendered).toBe(800);
  // The real budget of List 200 simple (perf-budget.json): one extra component per cell is red on it, the plain run is green.
  const real = JSON.parse(readFileSync(resolve('perf-budget.json'), 'utf8')).gestures['list-200-simple'].counters as { components: number; nodes: number };
  const realBase = { rendered: real.components, nodes: real.nodes };
  expect(check('list-200-simple', realBase, { rendered: plain.rendered, nodes: plain.nodes }).code).toBe(0);
  const red = check('list-200-simple', realBase, { rendered: probed.rendered, nodes: probed.nodes });
  expect(red.code).toBe(1);
  expect(red.err).toMatch(/list-200-simple: components: measured \d+ is above the limit/);
});

test('throttling never leaks into the normal-CPU series', async ({ context }) => {
  // The real reset: every 4x page reads the fixed loop back within ±20% of x1 (the gesture would throw otherwise).
  const ok = await measureGesture(context, calibration(), undefined);
  expect(ok.cpu4x).toHaveLength(CPU4X_SAMPLES);
  // A reset that never happens is caught on the 4x calibration page (the first 4x page), before any later x1 sample.
  const leaked = /CPU throttling leaked into the x1 series: fixed loop [\d.]+ ms \((thread|wall)\) against [\d.]+ ms at x1, outside ±20%/;
  let applied = 0;
  const counted: Rates = { apply: (cdp, rate) => (applied++, setCpuRate(cdp, rate)), reset: noRate };
  await expect(measureGesture(context, calibration(), undefined, counted)).rejects.toThrow(leaked);
  expect(applied).toBe(1);
  // And on each 4x sample of the gesture: here only the calibration page's reset happens.
  let resets = 0;
  const onlyFirst: Rates = { ...CDP_RATES, reset: (cdp, rate) => (resets++ === 0 ? setCpuRate(cdp, rate) : Promise.resolve()) };
  await expect(measureGesture(context, calibration(), undefined, onlyFirst)).rejects.toThrow(leaked);
  expect(resets).toBe(2);
  // A reading faster than x1 by more than 20% is outside the window too (it is not a one-sided check).
  const x1 = await calibrateX1(context);
  const slowX1 = { threadMs: x1.threadMs * 2, wallMs: x1.wallMs * 2 };
  await expect(measureOnce(context, calibration(), 'time', 4, FIXED_DATE, CDP_RATES, { x1: slowX1, domain: 'wall' })).rejects.toThrow(leaked);
});

test('the 4x column measures a 4x slowdown', async ({ context }) => {
  const r = await measureGesture(context, calibration(), undefined);
  const cal = r.extra.calibration as { x1: LoopTime; x4: LoopTime };
  // The rate shows on this runner, in the domain the column is labelled with (thread first, then wall).
  expect(r.cpu4xDomain).not.toBe('not scaled');
  const domain = r.cpu4xDomain as 'thread' | 'wall';
  expect(ratioIn(cal, domain)).toBeGreaterThanOrEqual(SCALE_RANGE[0]);
  expect(ratioIn(cal, domain)).toBeLessThanOrEqual(SCALE_RANGE[1]);
  if (domain === 'wall') expect(ratioIn(cal, 'thread') >= SCALE_RANGE[0] && ratioIn(cal, 'thread') <= SCALE_RANGE[1]).toBe(false);
  expect(r.cpu4x).toHaveLength(CPU4X_SAMPLES);
  // The gesture's own 4x samples are slower than its x1 time in the same domain (3x to 5x on the loop; 2x is the floor
  // that tells a 4x page from a x1 one through the harness's own fixed costs).
  const x1 = domain === 'thread' ? middle(r.samples) : inDomain(await measureOnce(context, calibration(), 'time'), 'wall');
  expect(middle(r.cpu4x)).toBeGreaterThanOrEqual(2 * x1);
  // The summary labels the column with the domain.
  const row = summaryRow(r);
  expect(row).toContain(`| ${middle(r.cpu4x)} | ${domain} |`);
});

test('a 4x rate that was never applied is caught', async ({ context }) => {
  // The same loop, with a 4x rate that does nothing: neither domain scales.
  const x1 = await calibrateX1(context);
  expect((await calibrateX4(context, x1, { ...CDP_RATES, apply: noRate })).domain).toBe('not scaled');
  expect((await calibrateX4(context, x1)).domain).not.toBe('not scaled');
  // A gesture whose 4x rate is never applied reports no 4x number: the column reads "not scaled", never a x1 value.
  const r = await measureGesture(context, calibration(), undefined, { ...CDP_RATES, apply: noRate });
  expect(r.cpu4xDomain).toBe('not scaled');
  expect(r.cpu4x).toEqual([]);
  expect(summaryRow(r)).toMatch(/\| not scaled \| not scaled \|/);
});

/** The gesture's row in the summary of scripts/perf-budget.mjs (an empty budget: the row says "no budget line"). */
function summaryRow(result: GestureResult): string {
  const dir = mkdtempSync(join(tmpdir(), 'perf-summary-'));
  writeFileSync(join(dir, 'budget.json'), JSON.stringify({ version: 1, gestures: {} }));
  writeFileSync(join(dir, 'results.json'), JSON.stringify({ gestures: { probe: result } }));
  const out = execFileSync('node', [resolve('scripts/perf-budget.mjs'), 'summary', '--results', join(dir, 'results.json'), '--budget', join(dir, 'budget.json')], {
    encoding: 'utf8',
  });
  return out.split('\n').find((l) => l.startsWith('| probe |')) ?? '';
}

/** A click handler that keeps the main thread busy for `ms`, then marks the body with `data-perf-<mark>`. */
const slowClick = (page: Page, ms: number, mark: string) =>
  page.evaluate(
    ([ms, mark]) =>
      document.addEventListener('click', () => {
        const t = performance.now();
        while (performance.now() - t < ms);
        document.body.setAttribute(`data-perf-${mark}`, '');
      }),
    [ms, mark] as const,
  );

/**
 * A gesture on the calibration story with no input event and no slow task: below both observers' thresholds. Its
 * `prepare` makes a slow click first, whose Event Timing entry the buffered observer hands over (the browser buffers
 * only entries of 104 ms or more, hence 150 ms): it must not count.
 */
const quick = (): Gesture => ({
  ...calibration(),
  name: 'quick',
  prepare: async (page) => {
    await page.getByRole('button', { name: 'Open', exact: true }).waitFor();
    await slowClick(page, 150, 'before');
    await page.mouse.click(5, 5);
    await page.locator('body[data-perf-before]').waitFor({ state: 'attached' });
    return {};
  },
  act: async (page) => {
    await page.evaluate(() => document.body.setAttribute('data-perf-quick', ''));
  },
  done: endState(() => document.querySelectorAll('body[data-perf-quick]').length === 1),
});

test('a gesture faster than the observer thresholds is reported as below threshold', async ({ context }) => {
  const r = await measureGesture(context, quick(), undefined);
  expect(r.extra.eventMs).toBe(BELOW);
  expect(r.extra.longestTaskMs).toBe(BELOW);
  expect(summaryRow(r)).toMatch(/\| below threshold \| below threshold \|$/);
  // A slow click (a 60 ms handler) has an entry in both: a number, the longest entry.
  const slow: Gesture = {
    ...calibration(),
    name: 'slow',
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Open', exact: true }).waitFor();
      await slowClick(page, 60, 'slow');
      return { x: 5, y: 5 };
    },
    act: (page, ctx) => page.mouse.click(ctx.x ?? 0, ctx.y ?? 0),
    done: endState(() => document.querySelectorAll('body[data-perf-slow]').length === 1),
  };
  const measured = await measureGesture(context, slow, undefined);
  expect(measured.extra.eventMs).toBeGreaterThanOrEqual(60);
  expect(measured.extra.longestTaskMs).toBeGreaterThanOrEqual(50);
  const reading = await measureOnce(context, slow, 'time');
  // Its wall time runs from the gesture to the mutation the handler makes after 60 ms.
  expect(reading.wallMs).toBeGreaterThanOrEqual(60);
  // A browser without the observers: "not measured", a value of its own.
  await context.addInitScript(() => Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { get: () => [] }));
  const none = await measureOnce(context, quick(), 'time');
  expect([none.eventMs, none.longestTaskMs]).toEqual([NOT_MEASURED, NOT_MEASURED]);
});

test('the perf fixtures are internal, out of Docs and out of the visual tests', async ({ request, page }) => {
  const index = (await (await request.get('/index.json')).json()) as { entries: Record<string, { type: string; tags: string[] }> };
  const fixtures = Object.entries(index.entries).filter(([id]) => id.startsWith('internal-perf-fixtures--'));
  expect(fixtures.length).toBe(4);
  for (const [id, entry] of fixtures) {
    expect(entry.type, id).toBe('story');
    expect(entry.tags, id).toContain('internal');
    expect(entry.tags, id).not.toContain('visual');
    expect(entry.tags, id).not.toContain('autodocs');
  }
  // Deterministic data: every row is built from its index.
  await page.goto(`/iframe.html?id=${LIST_SIMPLE}&viewMode=story&args=rows:20`);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.locator(DATA_ROWS).first()).toContainText('R-0001');
  await expect(page.locator(DATA_ROWS).nth(19)).toContainText('R-0020');
});

// #1112, part 5c: a list of more than 30 rows mounts the others over the next frames, behind a spacer row.
test('a list gesture is done only when no row is pending', async ({ page }) => {
  // The page's frame callbacks wait while held (helpers/progressive-rows.ts): the rows after the first ones stay
  // pending until the test releases the frames.
  await installFrameHold(page);
  const gesture = openList(200, false);
  await page.goto(`/iframe.html?id=${LIST_SIMPLE}&viewMode=story&args=rows:200`);
  await hold(page);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  const pending = page.locator('#storybook-root [data-rop-rows-pending]');
  await expect(pending).toHaveCount(1);
  await expect(page.locator('#storybook-root tbody tr[data-rop-pending]')).toHaveCount(1);
  // The data-row selector leaves the spacer out: the rows mounted so far, one fewer than the body's rows.
  const mounted = await page.locator(DATA_ROWS).count();
  expect(mounted).toBeGreaterThanOrEqual(30);
  expect(mounted).toBeLessThan(200);
  expect(mounted).toBe((await page.locator('#storybook-root table tbody tr').count()) - 1);
  expect(await readEndState(page, gesture.done)).toBe(false);
  while ((await pending.count()) > 0) {
    expect(await readEndState(page, gesture.done)).toBe(false);
    expect(await release(page, 1)).toBe(1);
  }
  await expect(page.locator(DATA_ROWS)).toHaveCount(200);
  expect(await readEndState(page, gesture.done)).toBe(true);
  // Every row counted is not enough: a table that still says rows are pending is not done.
  await page.locator('#storybook-root table').locator('xpath=..').evaluate((el) => el.setAttribute('data-rop-rows-pending', ''));
  expect(await readEndState(page, gesture.done)).toBe(false);
});

test('time samples run with the counting walk off and without the first-frame listener', async ({ context }) => {
  const timed = await measureOnce(context, calibration(), 'time');
  expect(timed.mode).toBe('time');
  expect(timed.rendered).toBe(0);
  expect(timed.commits).toBe(1);
  const counted = await measureOnce(context, calibration(), 'count');
  expect(counted.rendered).toBe(101);
  // #1112, part 5a: a gesture that declares the first-frame counter adds its listener to the counter readings only.
  const framed = { ...calibration(), firstFrame: 'click' as const };
  const framedTime = await measureOnce(context, framed, 'time');
  expect(framedTime.firstFrame).toBeUndefined();
  expect(framedTime.rendered).toBe(0);
  expect((await measureOnce(context, framed, 'count')).firstFrame).toBe(101);
});

// #1112, part 5a: the components rendered between the click and the first animation frame after it.
test('the first-frame counter reads the work before the first frame only', async ({ context }) => {
  // Ten more leaves mount 100 ms after "Open", in a second commit: inside the window, after the first frame.
  const late = await measureOnce(context, { ...calibration(100), firstFrame: 'click' }, 'count');
  expect({ firstFrame: late.firstFrame, rendered: late.rendered, mounted: late.mounted, commits: late.commits }).toEqual({
    firstFrame: 101,
    rendered: LATE_RENDERED,
    mounted: 110,
    commits: 2,
  });
  // Without the late commit, the first frame sees all of it.
  const once = await measureOnce(context, { ...calibration(), firstFrame: 'click' }, 'count');
  expect({ firstFrame: once.firstFrame, rendered: once.rendered }).toEqual({ firstFrame: 101, rendered: 101 });
  // A list of 20 rows mounts in the click's commit: the whole count is before the first frame.
  const list = await measureOnce(context, openList(20, false), 'count');
  expect(list.firstFrame).toBe(list.rendered);
  expect(list.rendered).toBeGreaterThan(20);
  // A gesture without the listener reads nothing.
  expect((await measureOnce(context, calibration(), 'count')).firstFrame).toBeUndefined();
});

test('the first-frame counter reads the frame after the first click only, on both counter pages', async ({ context }) => {
  // A second click on "Open" once the late commit is in: its frame would read every component of the window.
  const twice: Gesture = {
    ...calibration(100),
    firstFrame: 'click',
    act: async (page, ctx) => {
      await page.mouse.click(ctx.x ?? 0, ctx.y ?? 0);
      await page.locator('[data-perf-late]').first().waitFor({ state: 'attached' });
      await page.mouse.click(ctx.x ?? 0, ctx.y ?? 0);
    },
  };
  const r = await measureGesture(context, twice, undefined, { ...CDP_RATES, apply: noRate });
  // The window holds the late commit and whatever the second click renders.
  for (const n of r.counters.components ?? []) expect(n).toBeGreaterThanOrEqual(LATE_RENDERED);
  expect(r.counters.components).toHaveLength(2);
  expect(r.counters.firstFrame).toEqual([101, 101]);
  // A counter of the gesture: after the other counters, never in what is only reported.
  expect(Object.keys(r.counters)).toEqual(['components', 'nodes', 'firstFrame']);
  expect(Object.keys(r.extra)).not.toContain('firstFrame');
});

test('the first-frame reading runs before the frame callbacks that the click schedules, in the first frame', async ({ context }) => {
  // The page answers the click (a listener added before the measure's, in the bubble phase) with work for the next frame,
  // as a progressive mount does: 1,000 components counted in a frame callback. The reading comes first in that frame (the
  // measure's listener is a capture one, so its frame callback is registered first), and never waits for a second frame.
  const scheduled: Gesture = {
    ...calibration(),
    firstFrame: 'click',
    prepare: async (page) => {
      const ctx = await calibration().prepare(page);
      await page.evaluate(() => {
        const w = window as unknown as { __perfHook: { rendered: number } };
        window.addEventListener('click', () => requestAnimationFrame(() => (w.__perfHook.rendered += 1000)), { once: true });
      });
      return ctx;
    },
  };
  const reading = await measureOnce(context, scheduled, 'count');
  expect({ firstFrame: reading.firstFrame, rendered: reading.rendered }).toEqual({ firstFrame: 101, rendered: 1101 });
});

/**
 * How the page answers the click with 1,000 more components counted: at once (`now`), in a frame callback (`frame`) or
 * in a timer of that many ms. By default in a bubble listener on `window`, after React's handler; with `early`, in a
 * capture listener on `document`, after the measure's listener and before React, so nothing reads the clock's time
 * between the reading's frame and the answer. With `busyMs`, the answer first runs that long, reading the time. With
 * `alignFrame`, a capture listener on `window` that runs before the measure's reads the time until the clock's next
 * frame is 14 to 15 ms away, so the reading's frame is due that far from the click.
 */
interface Answer {
  at: 'now' | 'frame' | number;
  early?: boolean;
  busyMs?: number;
  alignFrame?: boolean;
}

/** The calibration whose page answers the click (`Answer`). */
const answering =
  (answer: Answer): Gesture['prepare'] =>
  async (page) => {
    const ctx = await calibration().prepare(page);
    await page.evaluate(({ at, early = false, busyMs = 0, alignFrame = false }) => {
      const w = window as unknown as { __perfHook: { rendered: number } };
      const more = () => {
        w.__perfHook.rendered += 1000;
      };
      // The clock's frames are 16 ms apart: its time left 1 to 2 ms into a frame, the next one is 14 to 15 ms away.
      const align = () => {
        for (let t = performance.now(); t % 16 < 1 || t % 16 >= 2; t = performance.now());
      };
      if (alignFrame) window.addEventListener('click', align, { capture: true, once: true });
      const answer = () => {
        for (const start = performance.now(); performance.now() - start < busyMs; );
        if (at === 'now') more();
        else if (at === 'frame') requestAnimationFrame(more);
        else setTimeout(more, at);
      };
      (early ? document : window).addEventListener('click', answer, { capture: early, once: true });
    }, answer);
    return ctx;
  };

test('a timer the click schedules runs on either side of the first-frame reading under 16 ms, after it from 16 ms', async ({ context }) => {
  // The page's frame callback is a timer of the Playwright clock, due at the next 16 ms frame of the clock's time, and
  // the clock runs its timers in order of due time, then of creation. That time catches up with real time only when the
  // page reads it (`performance.now()`, which React's scheduler calls).
  const timer = async (answer: Answer) => {
    const r = await measureOnce(context, { ...calibration(), firstFrame: 'click', prepare: answering(answer) }, 'count');
    return { firstFrame: r.firstFrame, rendered: r.rendered };
  };
  // The reading's frame due 14 to 15 ms after the click, no read of the time since: a 0 ms and an 8 ms timer fall due
  // before it, and their work is in the first-frame counter.
  expect(await timer({ at: 0, early: true, alignFrame: true })).toEqual({ firstFrame: 1101, rendered: 1101 });
  expect(await timer({ at: 8, early: true, alignFrame: true })).toEqual({ firstFrame: 1101, rendered: 1101 });
  // A 0 ms timer created once a read of the time is past that frame (17 ms later) falls due after it: not counted.
  expect(await timer({ at: 0, busyMs: 17 })).toEqual({ firstFrame: 101, rendered: 1101 });
  // A 16 ms timer falls due at that frame or after it, and is created after the reading: never counted.
  expect(await timer({ at: 16, early: true })).toEqual({ firstFrame: 101, rendered: 1101 });
  // A frame callback created with no read of the time since falls due at the reading's own frame, 14 to 15 ms away, and
  // runs after it (created after it): never counted, also when that frame is well before 16 ms.
  expect(await timer({ at: 'frame', early: true, alignFrame: true })).toEqual({ firstFrame: 101, rendered: 1101 });
});

test('a first-frame counter that differs between the two counter pages is non-deterministic in the check', async ({ context }) => {
  // The same 1,000 components land after the reading on the first counter page (a frame callback) and before it on the
  // second (in the click itself): the window holds the same count, the first frame does not, and the check must see it.
  let pages = 0;
  const sides: Gesture = {
    ...calibration(),
    firstFrame: 'click',
    prepare: (page) => answering({ at: pages++ === 1 ? 'now' : 'frame' })(page),
  };
  const r = await measureGesture(context, sides, undefined, { ...CDP_RATES, apply: noRate });
  expect(r.counters.components).toEqual([1101, 1101]);
  expect(r.counters.firstFrame).toEqual([101, 1101]);
  const nodes = r.counters.nodes[0] ?? 0;
  expect(r.counters.nodes).toEqual([nodes, nodes]);
  const verdict = checkResult(sides.name, { counters: { components: 1101, nodes, firstFrame: 101 }, time: { threshold: 100_000 } }, r);
  expect(verdict).toEqual({ code: 1, failures: ['FAIL calibration: firstFrame: non-deterministic counter, readings 101, 1101'] });
});

test('a frame between pointer down and click does not move the first-frame counter', async ({ context }) => {
  const pressed: Gesture = {
    ...calibration(),
    firstFrame: 'click',
    act: async (page, ctx) => {
      await page.mouse.move(ctx.x ?? 0, ctx.y ?? 0);
      await page.mouse.down();
      // At least one animation frame of the page runs between the press and the release, then 50 ms more.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      await page.waitForTimeout(50);
      await page.mouse.up();
    },
  };
  const reading = await measureOnce(context, pressed, 'count');
  expect({ firstFrame: reading.firstFrame, rendered: reading.rendered }).toEqual({ firstFrame: 101, rendered: 101 });
});

test('a declared first-frame counter that no click starts fails the measure', async ({ context }) => {
  // A keystroke gesture never clicks: its listener never schedules the frame, and the measure says so.
  const keystroke = GESTURES.find((g) => g.name === 'showcase-keystroke-so-15');
  if (!keystroke) throw new Error('no keystroke gesture');
  await expect(measureOnce(context, { ...keystroke, firstFrame: 'click' }, 'count')).rejects.toThrow(
    'showcase-keystroke-so-15: no animation frame read the components after the click',
  );
});

test('the measured page loads no source map', async ({ context, request }) => {
  // Part 0f: the perf build writes hidden source maps (PERF_SOURCEMAPS=1) that only the diagnosis reads from disk. The
  // measured page must neither ask for one nor be told where one is: the code measured is the code without maps.
  const requested: string[] = [];
  const scripts = new Set<string>();
  const onRequest = (r: Request) => {
    requested.push(r.url());
    if (r.resourceType() === 'script') scripts.add(r.url());
  };
  const headers: string[] = [];
  const onResponse = (r: Response) => {
    const h = r.headers();
    if (h.sourcemap || h['x-sourcemap']) headers.push(r.url());
  };
  context.on('request', onRequest);
  context.on('response', onResponse);
  try {
    await measureOnce(context, openList(20, false), 'time');
  } finally {
    context.off('request', onRequest);
    context.off('response', onResponse);
  }
  expect(scripts.size).toBeGreaterThan(10);
  expect(requested.filter((url) => new URL(url).pathname.endsWith('.map'))).toEqual([]);
  expect(headers).toEqual([]);
  const withUrl: string[] = [];
  for (const url of scripts) {
    const body = await (await request.get(url)).text();
    if (body.includes('sourceMappingURL')) withUrl.push(url);
  }
  expect(withUrl).toEqual([]);
});

test('the measured build is the build of this checkout', async ({ request }) => {
  const response = await request.get('/perf-stamp.json');
  expect(response.ok(), 'storybook-static/perf-stamp.json (node scripts/perf-run.mjs stamp)').toBe(true);
  expect(((await response.json()) as { commit: string }).commit).toBe(expectedCommit());
});

test('the truncated-cell count of each list fixture is the declared one', async ({ page }) => {
  for (const story of [LIST_SIMPLE, LIST_FULL]) {
    for (const rows of [20, 50, 200]) {
      await page.goto(`/iframe.html?id=${story}&viewMode=story&args=rows:${rows}`);
      await page.getByRole('button', { name: 'Open', exact: true }).click();
      await expect(page.locator(DATA_ROWS)).toHaveCount(rows);
      const declared = Number(await page.locator('[data-perf-truncated]').getAttribute('data-perf-truncated'));
      const truncated = await page.evaluate(
        () =>
          [...document.querySelectorAll('#storybook-root tbody td *')].filter((el) => getComputedStyle(el).textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth)
            .length,
      );
      expect(truncated, `${story} rows ${rows}`).toBe(declared);
    }
  }
});

test('a commit scheduled 100 ms after the gesture is counted', async ({ context }) => {
  const reading = await measureOnce(context, calibration(100), 'count');
  expect(reading.mounted).toBe(110);
  expect(reading.commits).toBe(2);
});

test('commits that change no DOM node keep the page busy after the gesture', async ({ context }) => {
  // One component mounts with the rows and commits four times, 200 ms apart, rendering nothing: the quiet wait must
  // run past the last of them (a wait that watched only the DOM would stop after about 300 ms, missing the last).
  const reading = await measureOnce(context, calibration(0, 4), 'count');
  expect({ rendered: reading.rendered, mounted: reading.mounted, commits: reading.commits }).toEqual({ rendered: 106, mounted: 101, commits: 5 });
});

test('an end state already true before the gesture fails', async ({ context }) => {
  const always = { ...calibration(), done: endState(() => true) };
  await expect(measureOnce(context, always, 'count')).rejects.toThrow('the end state is already true before the gesture');
});

test('every counter reading and every time sample starts from a fresh navigation', async ({ context }) => {
  const navigations: string[] = [];
  const listener = (page: import('@playwright/test').Page) =>
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations.push(request.url());
    });
  context.on('page', listener);
  await measureGesture(context, calibration(), undefined);
  context.off('page', listener);
  // Two counter readings, the warm-up, five x1 samples and the 4x samples: one page and one navigation each.
  expect(navigations).toHaveLength(2 + 1 + SERIES + CPU4X_SAMPLES);
  expect(navigations.every((url) => url.includes(`id=${CALIBRATION}`))).toBe(true);
});

test('the counter reads exactly the components of the calibration fixture', async ({ context }) => {
  const reading = await measureOnce(context, calibration(), 'count');
  expect({ rendered: reading.rendered, mounted: reading.mounted, commits: reading.commits }).toEqual({ rendered: 101, mounted: 100, commits: 1 });
});

test('class bytes include SVG elements', async ({ context }) => {
  const reading = await measureOnce(context, calibration(), 'count');
  // Per row: `r` on the tr, `cc` on the td, `sss` on the svg (6 bytes; 3 without the SVG).
  expect(reading.classBytesPerRow).toBe(6);
  expect(reading.nodesPerRow).toBe(3);
});


test('a time above the threshold asks for a second series of five, never at or below it', async ({ context }) => {
  expect(needsSecondSeries([10, 20, 30, 40, 50], 30)).toBe(false);
  expect(needsSecondSeries([10, 20, 30, 40, 50], 29.9)).toBe(true);
  const slow = await measureGesture(context, calibration(), 0.001);
  expect(slow.samplesSecond).toHaveLength(SERIES);
  const fast = await measureGesture(context, calibration(), 100_000);
  expect(fast.samplesSecond).toBeUndefined();
});

// #1112, part 0e: the browser console of the measured pages.
const LOAD_ERROR = 'Perf fixture: an error on load';
const openError = (i: number) => `Perf fixture: error ${i} on open`;
/** The calibration fixture with a console error at mount and `onOpen` distinct errors on "Open". */
const noisy = (onOpen: number): Gesture => ({ ...calibration(), name: 'noisy', args: `consoleErrorOnLoad:!true;consoleErrorOnOpen:${onOpen}` });

test('an error during the load and an error during the gesture are recorded with their phase', async ({ context }) => {
  const log = new ConsoleLog();
  await measureOnce(context, noisy(1), 'count', 1, FIXED_DATE, CDP_RATES, undefined, log);
  expect(log.grouped()).toEqual({
    entries: [
      { type: 'error', phase: 'load', text: LOAD_ERROR, count: 1 },
      { type: 'error', phase: 'gesture', text: openError(1), count: 1 },
    ],
    omitted: 0,
  });
  // Uncaught exceptions and warnings, in each phase (a page error is listed first: it fails the gesture).
  const thrown: Gesture = {
    ...calibration(),
    name: 'thrown',
    prepare: async (page) => {
      const ctx = await calibration().prepare(page);
      // Not in a timer: the page's timers are the Playwright clock's (the fixed date), which reports what their
      // callbacks throw as a console error instead of an uncaught exception.
      await page.evaluate(() => {
        console.warn('Perf harness: a warning on load');
        queueMicrotask(() => {
          throw new Error('Perf harness: thrown on load');
        });
      });
      return ctx;
    },
    act: async (page, ctx) => {
      await page.evaluate(() => {
        document.addEventListener(
          'click',
          () => {
            throw new TypeError('Perf harness: thrown during the gesture');
          },
          { once: true },
        );
      });
      await page.mouse.click(ctx.x ?? 0, ctx.y ?? 0);
    },
  };
  const thrownLog = new ConsoleLog();
  await measureOnce(context, thrown, 'time', 1, FIXED_DATE, CDP_RATES, undefined, thrownLog);
  expect(thrownLog.grouped().entries).toEqual([
    { type: 'pageerror', phase: 'load', text: 'Error: Perf harness: thrown on load', count: 1 },
    { type: 'pageerror', phase: 'gesture', text: 'TypeError: Perf harness: thrown during the gesture', count: 1 },
    { type: 'warning', phase: 'load', text: 'Perf harness: a warning on load', count: 1 },
  ]);
});

test('an exception thrown in a timer during the gesture is a page error of the gesture', async ({ context }) => {
  // The page's timers are the Playwright clock's (the fixed date, part 0b), which catches what a timer callback throws
  // and reports it with console.error from its own script: the harness records it as the page error it is
  // (scripts/perf-budget.mjs `fromClockTimer`, which knows the clock by the location of that call). This test pins that
  // delivery: if a Playwright update changes it or moves the call, it goes red, and `CLOCK_CONSOLE_CALL` is checked
  // against the new delivery.
  const timer = async (kind: string) => {
    const delivered: { type: string; text: string; location: { url: string; lineNumber: number; columnNumber: number } }[] = [];
    const pageErrors: string[] = [];
    const onConsole = (message: ConsoleMessage) => delivered.push({ type: message.type(), text: message.text(), location: message.location() });
    const onPageError = (error: WebError) => pageErrors.push(String(error.error()));
    context.on('console', onConsole);
    context.on('weberror', onPageError);
    const log = new ConsoleLog();
    try {
      await measureOnce(context, { ...calibration(), name: `timer-${kind}`, args: `timerOnOpen:${kind}` }, 'count', 1, FIXED_DATE, CDP_RATES, undefined, log);
    } finally {
      context.off('console', onConsole);
      context.off('weberror', onPageError);
    }
    expect(pageErrors, kind).toEqual([]);
    expect(delivered, kind).toHaveLength(1);
    return { delivered: delivered[0]!, entries: log.grouped() };
  };
  const pageError = (text: string) => ({ entries: [{ type: 'pageerror', phase: 'gesture', text, count: 1 }], omitted: 0 });
  // An error thrown in the callback: a console error, its text the stack, called from the clock's script.
  const thrown = await timer('throw');
  expect(thrown.delivered).toEqual({
    type: 'error',
    text: expect.stringMatching(/^Error: Perf fixture: thrown in a timer on open\n\s+at /),
    location: expect.objectContaining(CLOCK_CONSOLE_CALL),
  });
  expect(thrown.entries).toEqual(pageError('Error: Perf fixture: thrown in a timer on open'));
  // Whatever its value, and wherever the error was created or thrown, the clock reports it from the same call.
  const cases: [string, string][] = [
    ['throw-string', 'Perf fixture: a string thrown in a timer on open'],
    ['rethrow', 'Error: Perf fixture: rethrown in a timer on open'],
    ['deep', 'Error: Perf fixture: thrown deep in a timer on open'],
  ];
  for (const [kind, text] of cases) {
    const { delivered, entries } = await timer(kind);
    expect(delivered.location, kind).toEqual(expect.objectContaining(CLOCK_CONSOLE_CALL));
    expect(entries, kind).toEqual(pageError(text));
  }
  // An error the page catches and logs itself from inside a timer is called from the page's own script: an error, not
  // a page error, although its stack runs through the clock.
  const logged = await timer('log');
  expect(logged.delivered.location.url).toMatch(/^http:.+\.js$/);
  expect(logged.entries).toEqual({
    entries: [{ type: 'error', phase: 'gesture', text: expect.stringMatching(/^Error: Perf fixture: logged in a timer on open\n\s+at /), count: 1 }],
    omitted: 0,
  });
});

test('console entries are grouped, bounded and kept when the measure fails', async ({ context }) => {
  // 22 distinct errors on every measured page: the load error and 21 on "Open". 20 groups kept, each counted on every page.
  const log = new ConsoleLog();
  const r = await measureGesture(context, noisy(21), undefined, CDP_RATES, log);
  const pages = 2 + 1 + r.samples.length + (r.samplesSecond?.length ?? 0) + r.cpu4x.length;
  expect(pages).toBe(2 + 1 + SERIES + CPU4X_SAMPLES);
  expect(r.console).toEqual(log.grouped());
  expect(r.console.omitted).toBe(2);
  expect(r.console.entries).toEqual([
    { type: 'error', phase: 'load', text: LOAD_ERROR, count: pages },
    ...Array.from({ length: 19 }, (_, i) => ({ type: 'error', phase: 'gesture', text: openError(i + 1), count: pages })),
  ]);
  // A measure that fails (its end state is already true): the gesture is recorded with its console only, and the check
  // reports both the failure and the entry.
  const dir = mkdtempSync(join(tmpdir(), 'perf-console-'));
  const failing: Gesture = { ...noisy(1), name: 'list-20-simple', done: endState(() => true) };
  await expect(measureKeepingConsole(context, failing, undefined, { PERF_OUT: dir })).rejects.toThrow('the end state is already true before the gesture');
  const recorded = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')) as { gestures: Record<string, unknown> };
  expect(recorded.gestures['list-20-simple']).toEqual({ console: { entries: [{ type: 'error', phase: 'load', text: LOAD_ERROR, count: 1 }], omitted: 0 } });
  const summary = execFileSync('node', [resolve('scripts/perf-budget.mjs'), 'summary', '--results', join(dir, 'results.json')], { encoding: 'utf8' });
  expect(summary).toContain(`| list-20-simple | error | load | 1 | no | ${LOAD_ERROR} |`);
  expect(summary).toContain('- list-20-simple: time: not measured');
});

test('console capture leaves the counters unchanged', async ({ context }) => {
  const counters = (r: { rendered: number; mounted: number; commits: number; nodes: number; nodesPerRow: number | null; classBytesPerRow: number | null }) => [
    r.rendered,
    r.mounted,
    r.commits,
    r.nodes,
    r.nodesPerRow,
    r.classBytesPerRow,
  ];
  for (const gesture of [calibration(), noisy(3)]) {
    const without = await measureOnce(context, gesture, 'count');
    const log = new ConsoleLog();
    const withLog = await measureOnce(context, gesture, 'count', 1, FIXED_DATE, CDP_RATES, undefined, log);
    expect(counters(withLog), gesture.name).toEqual(counters(without));
    expect(counters(without)).toEqual([101, 100, 1, without.nodes, 3, 6]);
    expect(log.grouped().entries.length, gesture.name).toBe(gesture.args ? 4 : 0);
  }
  // The listeners are protocol events: the page has the same globals with and without them (no binding, no script).
  const globals = async (listen: boolean) => {
    const page = await context.newPage();
    if (listen) new ConsoleLog().attach(page, () => 'load');
    await page.goto(`/iframe.html?id=${CALIBRATION}&viewMode=story`);
    await page.getByRole('button', { name: 'Open', exact: true }).waitFor();
    const names = await page.evaluate(() => Object.getOwnPropertyNames(window).sort());
    await page.close();
    return names;
  };
  expect(await globals(true)).toEqual(await globals(false));
});

// #1112, part 5c: the wait for the end state (`waitFor`). It runs in the page and checks the end state with plain DOM
// reads, once per quiet stretch of the gesture: never once per frame, never with a Playwright locator (whose selector
// engine runs in the page, at a cost that grows with the DOM).

/** The frames after the click's commit of a progressive mount: blocks of 30, 60, 120… after the first 30 rows. */
const mountFrames = (rows: number) => (rows <= 30 ? 0 : Math.ceil(Math.log2(rows / 30)));

/** The gesture on a fresh page as a measure runs it: how many times `waitFor` checked the end state, and the commits. */
async function waitChecks(context: BrowserContext, gesture: Gesture): Promise<{ checks: number; commits: number; mounted: number }> {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    const ctx = await setUpGesturePage(page, cdp, gesture, 'count');
    const hook = () => page.evaluate(() => (window as unknown as { __perfHook: { commits: number; mounted: number } }).__perfHook);
    const before = await hook();
    await gesture.act(page, ctx);
    const checks = await waitFor(page, gesture, ctx);
    await waitQuiet(page);
    const after = await hook();
    return { checks, commits: after.commits - before.commits, mounted: after.mounted - before.mounted };
  } finally {
    await page.close();
  }
}

test('the end state is checked once a mount is over, however many frames the mount takes', async ({ context }) => {
  for (const rows of [20, 200, 1000]) {
    const r = await waitChecks(context, openList(rows, true));
    // The mount took its frames, one commit each after the click's: 1,000 rows six more, 200 rows three.
    expect(r.commits, `${rows} rows`).toBeGreaterThanOrEqual(1 + mountFrames(rows));
    // A check per 50 ms, per commit or per frame would find a pending table first, and check again with every frame.
    expect(r.checks, `${rows} rows`).toBe(1);
  }
});

test('an end state that comes after a quiet stretch is checked again only after the change', async ({ context }) => {
  // "Open" commits the table at once; the 10 late leaves, the end state here, mount 400 ms later in a commit of their own.
  const late: Gesture = { ...calibration(400), name: 'late', done: endState(() => document.querySelectorAll('[data-perf-late]').length === 10) };
  const r = await waitChecks(context, late);
  expect(r.mounted).toBe(110);
  // Checked once the table is quiet (not yet), then once after the late commit: never while the page does nothing.
  expect(r.checks).toBe(2);
});

type CheckWindow = Window & { __perfHook: { commits: number }; __perfBase?: number; __perfT0?: number };

test('a commit that changes no DOM node is a change: the end state is checked again after it', async ({ context }) => {
  // After "Open", the fixture commits three more times, 200 ms apart, without changing the DOM. The end state holds
  // between the second and the fourth commit after the click: only a check after the first silent commit sees it (a
  // last check at the limit finds four commits, and fails).
  const silent: Gesture = {
    ...calibration(0, 3),
    name: 'silent',
    doneWithinMs: 3_000,
    act: async (page, ctx) => {
      await page.evaluate(() => {
        const w = window as unknown as CheckWindow;
        w.__perfBase = w.__perfHook.commits;
      });
      await page.mouse.click(ctx.x ?? 0, ctx.y ?? 0);
    },
    done: endState(() => {
      const w = window as unknown as CheckWindow;
      const after = w.__perfBase === undefined ? 0 : w.__perfHook.commits - w.__perfBase;
      return after >= 2 && after <= 3;
    }),
  };
  const r = await waitChecks(context, silent);
  // Checked once the table is quiet (one commit, not yet), then after the first silent commit.
  expect(r.checks).toBe(2);
});

test('a DOM change made outside React is a change: the end state is checked again after it', async ({ context }) => {
  // No commit at all: the page sets an attribute 300 ms after the gesture and removes it 600 ms later. Only a check after
  // that mutation sees it (a last check at the limit finds it gone, and fails).
  const raw: Gesture = {
    ...calibration(),
    name: 'raw',
    doneWithinMs: 3_000,
    act: async (page) => {
      await page.evaluate(() => {
        setTimeout(() => document.body.setAttribute('data-perf-raw', ''), 300);
        setTimeout(() => document.body.removeAttribute('data-perf-raw'), 900);
      });
    },
    done: endState(() => document.body.hasAttribute('data-perf-raw')),
  };
  const r = await waitChecks(context, raw);
  expect(r.commits).toBe(0);
  expect(r.checks).toBe(2);
});

test('an end state that comes without any change of the page is read once more at the limit', async ({ context }) => {
  // The end state is a time, true one second after the gesture: no commit and no mutation follow, so nothing calls for a
  // check until the limit, where it is read once more and found.
  const timed: Gesture = {
    ...calibration(),
    name: 'timed',
    doneWithinMs: 2_500,
    act: async (page) => {
      await page.evaluate(() => {
        (window as unknown as CheckWindow).__perfT0 = performance.now();
      });
    },
    done: endState(() => {
      const t0 = (window as unknown as CheckWindow).__perfT0;
      return t0 !== undefined && performance.now() - t0 > 1_000;
    }),
  };
  const r = await waitChecks(context, timed);
  // The check after the gesture (not yet) and the one at the limit: none in between.
  expect(r.checks).toBe(2);
});

test('the wait for the end state leaves no observer of the page behind', async ({ context }) => {
  // An observer left on the document would run on every later mutation, inside the measured window of `waitQuiet`.
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    const gesture = calibration();
    const ctx = await setUpGesturePage(page, cdp, gesture, 'count');
    await page.evaluate(() => {
      const w = window as unknown as { __perfObservers: { seen: number; live: Set<MutationObserver> } };
      w.__perfObservers = { seen: 0, live: new Set() };
      const { observe, disconnect } = MutationObserver.prototype;
      MutationObserver.prototype.observe = function (this: MutationObserver, target: Node, options?: MutationObserverInit) {
        if (target === document) {
          w.__perfObservers.seen += 1;
          w.__perfObservers.live.add(this);
        }
        return observe.call(this, target, options);
      };
      MutationObserver.prototype.disconnect = function (this: MutationObserver) {
        w.__perfObservers.live.delete(this);
        return disconnect.call(this);
      };
    });
    await gesture.act(page, ctx);
    expect(await waitFor(page, gesture, ctx)).toBe(1);
    const observers = await page.evaluate(() => {
      const { seen, live } = (window as unknown as { __perfObservers: { seen: number; live: Set<MutationObserver> } }).__perfObservers;
      return { seen, live: live.size };
    });
    expect(observers).toEqual({ seen: 1, live: 0 });
  } finally {
    await page.close();
  }
});

test('an end state that never comes fails at its limit', async ({ context }) => {
  const never: Gesture = { ...calibration(), name: 'never', doneWithinMs: 1_000, done: endState(() => false) };
  const started = Date.now();
  await expect(measureOnce(context, never, 'time')).rejects.toThrow('never: the end state was not reached');
  // The limit of the gesture, not the 15 s default.
  expect(Date.now() - started).toBeLessThan(10_000);
});

test('the end state is checked in the page, with what prepare returned', async ({ page }) => {
  await page.goto(`/iframe.html?id=${CALIBRATION}&viewMode=story`);
  await page.getByRole('button', { name: 'Open', exact: true }).waitFor();
  const state = endState((ctx, arg) => document.querySelector('button') !== null && ctx.text === 'from prepare' && arg === 7, 7);
  expect(await readEndState(page, state, { text: 'from prepare' })).toBe(true);
  expect(await readEndState(page, state, { text: 'other' })).toBe(false);
  // A check that is not a boolean reads as one.
  expect(await readEndState(page, endState(() => document.querySelector('[data-perf-end]') as unknown as boolean))).toBe(false);
});

/**
 * The thread time of "Open" on a list, with three ways of waiting for its end state: `poll`, a locator query of the end
 * state every 50 ms (the wait before part 5c); `page`, the end state checked in the page on every DOM mutation (the
 * reference, the page's own time); `harness`, `waitFor`. Each one then waits for the quiet page, as a measure does.
 * PERF_WAIT_SAMPLES=<n> prints the median of n samples of each (the measure of the pull request); by default one.
 */
const WAIT_SAMPLES = Math.max(1, Number(process.env.PERF_WAIT_SAMPLES) || 1);
type Wait = 'poll' | 'page' | 'harness';

async function openTimed(context: BrowserContext, rows: number, full: boolean, wait: Wait): Promise<{ ms: number; checks: number; rows: number }> {
  const gesture = openList(rows, full);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  try {
    const ctx = await setUpGesturePage(page, cdp, gesture, 'time');
    const before = await threadTimeMs(cdp);
    await gesture.act(page, ctx);
    let checks = 0;
    if (wait === 'harness') checks = await waitFor(page, gesture, ctx);
    else if (wait === 'poll') {
      const done = async () => (await page.locator(DATA_ROWS).count()) === rows && (await page.locator(ROWS_PENDING).count()) === 0;
      for (checks = 1; !(await done()); checks += 1) await page.waitForTimeout(50);
    } else {
      await page.evaluate(
        ({ selector, pending, rows }) =>
          new Promise<void>((resolve, reject) => {
            const isDone = () => document.querySelectorAll(selector).length === rows && !document.querySelector(pending);
            if (isDone()) return resolve();
            const timer = setTimeout(() => reject(new Error('the list never mounted')), 15_000);
            const observer = new MutationObserver(() => {
              if (!isDone()) return;
              observer.disconnect();
              clearTimeout(timer);
              resolve();
            });
            observer.observe(document, { subtree: true, childList: true, attributes: true });
          }),
        { selector: DATA_ROWS, pending: ROWS_PENDING, rows },
      );
    }
    await waitQuiet(page);
    const ms = (await threadTimeMs(cdp)) - before;
    return { ms, checks, rows: await page.locator(DATA_ROWS).count() };
  } finally {
    await page.close();
  }
}

test('the thread time of a list gesture: the harness waits as the page itself would', async ({ context }) => {
  test.setTimeout(60_000 + WAIT_SAMPLES * 60_000);
  const lines: string[] = [];
  for (const rows of [50, 200]) {
    const ms: Record<Wait, number[]> = { poll: [], page: [], harness: [] };
    const checks: Record<Wait, number[]> = { poll: [], page: [], harness: [] };
    // A warm-up page (HTTP and code cache), as in a measure.
    await openTimed(context, rows, true, 'page');
    // Interleaved, in an order that turns, so a change of the machine's load (or of the browser's heap) touches every
    // way alike.
    const ways = ['poll', 'page', 'harness'] as const;
    for (let i = 0; i < WAIT_SAMPLES; i += 1) {
      for (const wait of [...ways.slice(i % 3), ...ways.slice(0, i % 3)]) {
        const r = await openTimed(context, rows, true, wait);
        expect(r.rows, `${wait}, ${rows} rows`).toBe(rows);
        ms[wait].push(r.ms);
        checks[wait].push(r.checks);
      }
    }
    expect(checks.harness.every((n) => n === 1), `harness checks ${checks.harness.join(', ')}`).toBe(true);
    const cell = (w: Wait) => `${w} ${middle(ms[w]).toFixed(1)} ms${w === 'page' ? '' : ` (checks ${middle(checks[w])})`}`;
    lines.push(`list-${rows}-full, median of ${WAIT_SAMPLES}: ${cell('poll')}, ${cell('page')}, ${cell('harness')}`);
  }
  test.info().annotations.push({ type: 'wait-cost', description: lines.join('\n') });
  if (WAIT_SAMPLES > 1) console.log(lines.join('\n'));
});
