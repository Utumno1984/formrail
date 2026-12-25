import { describe, expect, it } from 'vitest';
import { CDP_RATES, RESET_READINGS, RESET_WAIT_MS, calibrateX1, calibrateX4, fixedLoop, resetAndCheck, scalingDomain } from '../e2e/helpers/perf.ts';

// #1112, part 0c: the decisions of the harness that depend on the 4x domain, on a runner where thread time and wall
// time differ (on the CI runners both scale and agree, so the e2e harness cannot tell them apart).

/**
 * A fake runner: a page and its CDP session. Each fixed-loop run costs `cost(rate, run).thread` ms of main-thread
 * time (the `TaskDuration` metric) and returns `cost(rate, run).wall` ms from `evaluate`, at the current CPU rate.
 */
function fakeRunner(cost) {
  let rate = 1;
  let taskMs = 0;
  let run = 0;
  const rates = [];
  /** The fixed-loop runs and the waits of the page, in order: `run` or the ms waited. */
  const log = [];
  const cdp = {
    async send(method, params) {
      if (method === 'Emulation.setCPUThrottlingRate') {
        rate = params.rate;
        rates.push(rate);
        return {};
      }
      if (method === 'Performance.enable') return {};
      if (method === 'Performance.getMetrics') return { metrics: [{ name: 'TaskDuration', value: taskMs / 1000 }] };
      throw new Error(`unexpected CDP method ${method}`);
    },
  };
  const page = {
    async evaluate() {
      const t = cost(rate, run++);
      taskMs += t.thread;
      log.push('run');
      return t.wall;
    },
    // Resolves at once: the tests read how long the harness asked to wait, they do not spend it.
    async waitForTimeout(ms) {
      log.push(ms);
    },
    async close() {},
  };
  const context = { newPage: async () => page, newCDPSession: async () => cdp };
  return { page, cdp, context, rates, log, setRate: (r) => cdp.send('Emulation.setCPUThrottlingRate', { rate: r }) };
}

// x1: thread 10 ms, wall 30 ms. Only one domain (or none) shows the rate.
const THREAD_ONLY = (rate) => ({ thread: 10 * rate, wall: 30 });
const WALL_ONLY = (rate) => ({ thread: 10, wall: 30 * rate });
const NEITHER = () => ({ thread: 10, wall: 30 });
const X1 = { threadMs: 10, wallMs: 30 };
/** A reset to x1 that never happens: the page keeps its 4x rate. */
const NO_RESET = { ...CDP_RATES, reset: async () => {} };
const leaked = (domain, ms, x1) => new RegExp(`leaked into the x1 series: fixed loop ${ms.toFixed(1)} ms \\(${domain}\\) against ${x1.toFixed(1)} ms at x1`);

describe('the 4x domain when thread time and wall time differ', () => {
  it('scalingDomain divides each domain by its own x1 value', () => {
    // Thread 10 -> 40 scales, wall 40 -> 40 does not; and the other way round.
    expect(scalingDomain({ threadMs: 10, wallMs: 40 }, { threadMs: 40, wallMs: 40 })).toBe('thread');
    expect(scalingDomain({ threadMs: 40, wallMs: 10 }, { threadMs: 40, wallMs: 40 })).toBe('wall');
    expect(scalingDomain({ threadMs: 10, wallMs: 40 }, { threadMs: 40, wallMs: 10 })).toBe('thread');
    expect(scalingDomain({ threadMs: 40, wallMs: 10 }, { threadMs: 10, wallMs: 40 })).toBe('wall');
    // Both scale: thread first. Neither: not scaled, also when the x4 of one domain is 4x the x1 of the other.
    expect(scalingDomain(X1, { threadMs: 40, wallMs: 120 })).toBe('thread');
    expect(scalingDomain(X1, { threadMs: 30, wallMs: 30 })).toBe('thread');
    expect(scalingDomain(X1, { threadMs: 120, wallMs: 40 })).toBe('not scaled');
  });

  it('fixedLoop keeps the two domains apart: each is the fastest of its own runs, rounded to 0.1 ms', async () => {
    const wallOnly = fakeRunner(WALL_ONLY);
    await wallOnly.setRate(4);
    expect(await fixedLoop(wallOnly.page, wallOnly.cdp)).toEqual({ threadMs: 10, wallMs: 120 });
    const threadOnly = fakeRunner(THREAD_ONLY);
    await threadOnly.setRate(4);
    expect(await fixedLoop(threadOnly.page, threadOnly.cdp)).toEqual({ threadMs: 40, wallMs: 30 });
    // The fastest thread run is the second, the fastest wall run the third; values as the results record them.
    const runs = [
      { thread: 12, wall: 33.33 },
      { thread: 10.04, wall: 31 },
      { thread: 11, wall: 30.06 },
    ];
    const varied = fakeRunner((_, run) => runs[run]);
    expect(await fixedLoop(varied.page, varied.cdp)).toEqual({ threadMs: 10, wallMs: 30.1 });
  });

  it('calibrateX4 labels the domain the runner scales in, and reads its reset back in that domain', async () => {
    for (const [cost, x4, domain] of [
      [THREAD_ONLY, { threadMs: 40, wallMs: 30 }, 'thread'],
      [WALL_ONLY, { threadMs: 10, wallMs: 120 }, 'wall'],
      [NEITHER, { threadMs: 10, wallMs: 30 }, 'not scaled'],
    ]) {
      const runner = fakeRunner(cost);
      const x1 = await calibrateX1(runner.context);
      expect(x1, domain).toEqual(X1);
      expect(await calibrateX4(runner.context, x1), domain).toEqual({ x4, domain });
      // Applied once, set back to x1 by the reset and again when the page closes.
      expect(runner.rates.slice(-4), domain).toEqual([1, 4, 1, 1]);
    }
    // A reset that never happens on the 4x calibration page is caught in the domain the rate shows in.
    await expect(calibrateX4(fakeRunner(THREAD_ONLY).context, X1, NO_RESET)).rejects.toThrow(leaked('thread', 40, 10));
    await expect(calibrateX4(fakeRunner(WALL_ONLY).context, X1, NO_RESET)).rejects.toThrow(leaked('wall', 120, 30));
  });

  it('a reset that never happens is caught in the domain of the 4x column: thread, wall, and wall when not scaled', async () => {
    for (const [cost, domain, read, ms] of [
      [THREAD_ONLY, 'thread', 'thread', 40],
      [WALL_ONLY, 'wall', 'wall', 120],
      // "not scaled": the read-back is in wall time, the domain of the observers.
      [WALL_ONLY, 'not scaled', 'wall', 120],
    ]) {
      const leaking = fakeRunner(cost);
      await leaking.setRate(4);
      await expect(resetAndCheck(leaking.page, leaking.cdp, NO_RESET, { x1: X1, domain }), domain).rejects.toThrow(leaked(read, ms, X1[`${read}Ms`]));
      // The real reset: the loop reads its x1 value again, in the same domain, and the check passes.
      const reset = fakeRunner(cost);
      await reset.setRate(4);
      await expect(resetAndCheck(reset.page, reset.cdp, CDP_RATES, { x1: X1, domain }), domain).resolves.toBeUndefined();
      expect(reset.rates.at(-1), domain).toBe(1);
    }
  });
});

// #1160: a short slowdown of the runner must not read as a rate that was not reset.
describe('the reset check reads the loop again before it fails', () => {
  /** A runner whose n-th reading (three runs each) costs `ms[n]` in both domains, the last value from then on. */
  const reading = (...ms) =>
    fakeRunner((_, run) => {
      const v = ms[Math.min(Math.floor(run / 3), ms.length - 1)];
      return { thread: v, wall: v };
    });
  const X1_100 = { threadMs: 100, wallMs: 100 };
  const RUNS = ['run', 'run', 'run'];
  const check = (runner, rates = CDP_RATES, domain = 'thread') => resetAndCheck(runner.page, runner.cdp, rates, { x1: X1_100, domain });

  it('has a small fixed number of readings, with a wait between them', () => {
    expect([RESET_READINGS, RESET_WAIT_MS]).toEqual([3, 500]);
  });

  it('a first reading inside the window passes, with no other reading and no wait', async () => {
    for (const ms of [80, 100, 120]) {
      const runner = reading(ms);
      await expect(check(runner), `${ms}`).resolves.toBeUndefined();
      expect(runner.log, `${ms}`).toEqual(RUNS);
    }
  });

  it('a later reading inside the window passes, each further one after a wait', async () => {
    for (const domain of ['thread', 'wall']) {
      // Slower, then inside; slower, faster, then inside (the last reading allowed, on the edge of the window).
      const second = reading(131, 100);
      await expect(check(second, CDP_RATES, domain), domain).resolves.toBeUndefined();
      expect(second.log, domain).toEqual([...RUNS, RESET_WAIT_MS, ...RUNS]);
      const last = reading(131, 70, 120);
      await expect(check(last, CDP_RATES, domain), domain).resolves.toBeUndefined();
      expect(last.log, domain).toEqual([...RUNS, RESET_WAIT_MS, ...RUNS, RESET_WAIT_MS, ...RUNS]);
    }
  });

  it('every reading outside the window, slower or faster, fails with all of them listed', async () => {
    for (const [values, listed] of [
      [[131, 125, 120.1], '131.0, 125.0, 120.1'],
      [[70, 75, 79.9], '70.0, 75.0, 79.9'],
      [[121, 79, 130], '121.0, 79.0, 130.0'],
    ]) {
      // A fourth reading would be inside: it is never taken.
      const runner = reading(...values, 100);
      await expect(check(runner), listed).rejects.toThrow(
        `CPU throttling leaked into the x1 series: fixed loop ${values[2].toFixed(1)} ms (thread) against 100.0 ms at x1, outside ±20% (readings, ms: ${listed})`,
      );
      expect(runner.log, listed).toEqual([...RUNS, RESET_WAIT_MS, ...RUNS, RESET_WAIT_MS, ...RUNS]);
    }
  });

  it('a rate that is never reset fails on every reading, and the reset is not asked again', async () => {
    for (const [cost, domain, read] of [
      [THREAD_ONLY, 'thread', '40.0, 40.0, 40.0'],
      [WALL_ONLY, 'wall', '120.0, 120.0, 120.0'],
      [WALL_ONLY, 'not scaled', '120.0, 120.0, 120.0'],
    ]) {
      const runner = fakeRunner(cost);
      await runner.setRate(4);
      let resets = 0;
      const rates = { ...CDP_RATES, reset: async () => void resets++ };
      await expect(resetAndCheck(runner.page, runner.cdp, rates, { x1: X1, domain }), domain).rejects.toThrow(`(readings, ms: ${read})`);
      expect(resets, domain).toBe(1);
    }
  });
});
