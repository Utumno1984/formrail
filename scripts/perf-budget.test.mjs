import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, utimesSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { MIN_MAPPED_SHARE, MIN_SAMPLES, TOP_FILES, TOP_FUNCTIONS } from './perf-profile.mjs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BELOW,
  CONSOLE_GROUP_LIMIT,
  CONSOLE_PHASES,
  CONSOLE_TEXT_LIMIT,
  CONSOLE_TYPES,
  REACT_PRODUCTION_ERROR,
  RESIZE_OBSERVER_LOOP,
  CLOCK_CONSOLE_CALL,
  FRAME_COUNTERS,
  KNOWN_COUNTERS,
  blocksGesture,
  fromClockTimer,
  FIXED_THRESHOLD_MS,
  NOT_IN_CONTAINER,
  NOT_MEASURED,
  PerfInputError,
  ROW_COUNTERS,
  SERIES_SIZE,
  SCALE_RANGE as SCRIPT_SCALE_RANGE,
  TIME_MARGIN,
  checkResults,
  compareBudgets,
  judgeTime,
  limitFor,
  median,
  proposeBudget,
  readBaseFromGit,
  renderSummary,
  run,
  validateBudget,
  validateResults,
} from './perf-budget.mjs';

import {
  BELOW as HARNESS_BELOW,
  NOT_IN_CONTAINER as HARNESS_NOT_IN_CONTAINER,
  NOT_MEASURED as HARNESS_NOT_MEASURED,
  RESET_TOLERANCE,
  SCALE_RANGE,
  environment,
  groupConsole,
  inDomain,
  observerMedian,
  recordResult,
  resultsFile,
  rowCounters,
  scalingDomain,
  withinReset,
} from '../e2e/helpers/perf.ts';
import { collectTests } from './e2e-shard.mjs';
import { PERF_PORT, localDockerArgs, perfDockerArgs, traceGestures, traceRun } from './perf-run.mjs';
import { GESTURE_CAP_MS, TRACE_LIMIT } from './perf-trace.mjs';
import { installedPlaywrightVersion, playwrightImage } from './visual-docker.mjs';

const SCRIPT = resolve(dirname(fileURLToPath(import.meta.url)), 'perf-budget.mjs');

const line = (components = 100, nodes = 100, threshold = 200, fixed = true) => ({
  counters: { components, nodes },
  time: fixed ? { threshold, fixed } : { threshold },
});
const budgetOf = (gestures) => ({ version: 1, gestures });
const result = (components, nodes = [100, 100], samples = [10, 10, 10, 10, 10], extra = {}) => ({
  counters: { components: Array.isArray(components) ? components : [components, components], nodes },
  samples,
  ...extra,
});
const checkOne = (res, bud = line()) => checkResults({ gestures: { g: res } }, budgetOf({ g: bud }));
/** A complete run environment (every field is required once `environment` is present). */
const runEnv = (ci) => ({ ci, cpu: 'Test CPU @ 2.0GHz', cores: 4, image: NOT_IN_CONTAINER, chromium: '140.0.0.0' });

/** The gestures that open a list (`list-<rows>-simple|full`), with the per-row and first-frame counters; not those on a paged list. */
const OPENS_A_LIST = /^list-\d+-/;

describe('limitFor and the counter comparison', () => {
  it('a counter above budget + 1% (at least +10) fails and names the gesture', () => {
    for (const [budget, pass, fail] of [[100, 110, 111], [10000, 10100, 10101]]) {
      expect(limitFor(budget)).toBe(pass);
      expect(checkOne(result(pass), line(budget, 100)).ok).toBe(true);
      const r = checkOne(result(fail), line(budget, 100));
      expect(r.ok).toBe(false);
      expect(r.failures).toHaveLength(1);
      const msg = r.failures[0];
      expect(msg).toContain('g:');
      expect(msg).toContain('components');
      expect(msg).toContain(`measured ${fail}`);
      expect(msg).toContain(`limit ${pass}`);
      expect(msg).toContain(`budget ${budget}`);
    }
  });

  it('matches a simple model for random budgets and values', () => {
    let seed = 12345;
    const rnd = (n) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let i = 0; i < 400; i++) {
      const budget = 1 + rnd(5000);
      const value = 1 + rnd(6000);
      const model = value <= Math.max(Math.floor(budget * 1.01 + 1e-9), budget + 10);
      expect(checkOne(result(value), line(budget, 100)).ok, `budget ${budget} value ${value}`).toBe(model);
    }
  });

  it('counter budget 0: limit 10 and a reading of 0 passes', () => {
    expect(limitFor(0)).toBe(10);
    expect(checkOne(result(0, [0, 0]), line(0, 0)).ok).toBe(true);
    expect(checkOne(result(10, [0, 0]), line(0, 0)).ok).toBe(true);
    expect(checkOne(result(11, [0, 0]), line(0, 0)).ok).toBe(false);
  });

  it('two different readings of a counter fail as non-deterministic', () => {
    const r = checkOne(result([100, 101]), line(100000, 100));
    expect(r.ok).toBe(false);
    expect(r.failures.join('\n')).toContain('non-deterministic counter');
    const same = checkOne(result([100, 100, 100]), line(100000, 100));
    expect(same.ok).toBe(true);
  });

  it('a zero counter on a budgeted gesture fails as not attached', () => {
    const r = checkOne(result(0), line(100, 100));
    expect(r.ok).toBe(false);
    expect(r.failures.join('\n')).toContain('measure not attached');
  });
});

describe('time verdict', () => {
  it('uses the mean of the two middle values for an even count', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 1, 1, 1, 1, 1000, 1000, 1000, 1000, 1000])).toBe(500.5);
  });

  it('a time above threshold asks for a second series and is judged on the median of ten', () => {
    const first = [300, 300, 300, 300, 300];
    // The first five alone are above 200: a second series is asked, and nothing passes without it.
    const asked = judgeTime('g', first, undefined, 200);
    expect(asked.status).toBe('second-series');
    const asked2 = checkOne(result(100, [100, 100], first));
    expect(asked2.ok).toBe(false);
    expect(asked2.needsSecondSeries).toEqual(['g']);
    // Median of ten below the threshold passes (the first five alone would fail).
    const low = [100, 100, 100, 100, 100];
    expect(judgeTime('g', [300, 300, 300, 100, 100], low, 200)).toMatchObject({ status: 'pass', median: 100 });
    expect(judgeTime('g', first, low, 200)).toMatchObject({ status: 'pass', median: 200 });
    // Median of ten above the threshold fails, even if the second series alone is below it.
    expect(judgeTime('g', first, [150, 150, 150, 150, 150], 200)).toMatchObject({ status: 'fail', median: 225 });
    // Not the minimum: ten values whose minimum is below the threshold but whose median is above.
    expect(judgeTime('g', [100, 300, 300, 300, 300], [100, 300, 300, 300, 300], 200).status).toBe('fail');
    // A median equal to the threshold passes.
    expect(judgeTime('g', [200, 200, 200, 200, 200], undefined, 200).status).toBe('pass');
    expect(judgeTime('g', [201, 201, 201, 201, 201], undefined, 200).status).toBe('second-series');
  });

  it('a second series is not read when the first five are within the threshold', () => {
    expect(judgeTime('g', [10, 10, 10, 10, 10], [900, 900, 900, 900, 900], 200)).toMatchObject({ status: 'pass', median: 10 });
  });

  it('one outlier sample (10x the others) is ignored by the median', () => {
    expect(checkOne(result(100, [100, 100], [10, 10, 10, 10, 100])).ok).toBe(true);
    expect(checkOne(result(100, [100, 100], [10, 10, 10, 10, 2000])).ok).toBe(true);
  });
});

describe('propose', () => {
  const samples = (n) => [n, n, n, n, n];

  it('a gesture under 200 ms gets a fixed 200 ms threshold that is never raised', () => {
    const { proposed } = proposeBudget({ gestures: { g: result(100, [100, 100], samples(150)) } }, budgetOf({ g: line(100, 100, 500, false) }));
    expect(proposed.gestures.g.time).toEqual({ threshold: 200, fixed: true });
    // A median of exactly 200 is not "below 200": 1.3 x 200 = 260, not fixed.
    const at200 = proposeBudget({ gestures: { g: result(100, [100, 100], samples(200)) } }, budgetOf({ g: line(100, 100, 500, false) }));
    expect(at200.proposed.gestures.g.time).toEqual({ threshold: 260 });
    // Above 200 and a fixed current line: the fixed threshold stays, and the slower measure is listed under "would
    // raise" (the line is reported, not silently kept).
    const fixed = proposeBudget({ gestures: { g: result(100, [100, 100], samples(500)) } }, budgetOf({ g: line(100, 100, 200, true) }));
    expect(fixed.proposed.gestures.g.time).toEqual({ threshold: 200, fixed: true });
    expect(fixed.wouldRaise).toEqual([{ label: 'g time (ms)', current: 200, proposed: 650 }]);
    // New gesture: median x 1.3 rounded up.
    const fresh = proposeBudget({ gestures: { n: result(5, [5, 5], samples(301)) } }, budgetOf({}));
    expect(fresh.proposed.gestures.n.time).toEqual({ threshold: 392 });
    expect(fresh.proposed.gestures.n.counters).toEqual({ components: 5, nodes: 5 });
    // The median of the ten samples (both series) is used.
    const ten = proposeBudget({ gestures: { n: result(5, [5, 5], samples(300), { samplesSecond: samples(400) }) } }, budgetOf({}));
    expect(ten.proposed.gestures.n.time).toEqual({ threshold: 455 });
  });

  it('propose never raises a budget line by itself', () => {
    const current = budgetOf({ g: line(100, 100, 400, false) });
    const { proposed, wouldRaise } = proposeBudget({ gestures: { g: result(150, [90, 90], samples(500)) } }, current);
    expect(proposed.gestures.g.counters).toEqual({ components: 100, nodes: 90 });
    expect(proposed.gestures.g.time).toEqual({ threshold: 400 });
    expect(wouldRaise.map((w) => w.label).sort()).toEqual(['g components', 'g time (ms)']);
    // Lowering is applied.
    const lower = proposeBudget({ gestures: { g: result(80, [90, 90], samples(250)) } }, current);
    expect(lower.proposed.gestures.g.counters.components).toBe(80);
    expect(lower.proposed.gestures.g.time).toEqual({ threshold: 325 });
    expect(lower.wouldRaise).toEqual([]);
    // Equal is not a raise.
    expect(proposeBudget({ gestures: { g: result(100, [100, 100], samples(200)) } }, budgetOf({ g: line(100, 100, 260, false) })).wouldRaise).toEqual([]);
  });

  it('keeps budgeted gestures that are not in the results and rejects unreliable readings', () => {
    const current = budgetOf({ a: line(), b: line(7, 7, 300, false) });
    const { proposed } = proposeBudget({ gestures: { a: result(100) } }, current);
    expect(proposed.gestures.b).toEqual(current.gestures.b);
    expect(() => proposeBudget({ gestures: { a: result([100, 101]) } }, current)).toThrow(PerfInputError);
    expect(() => proposeBudget({ gestures: { a: result(0) } }, current)).toThrow(/not attached/);
  });
});

describe('CPU 4x samples', () => {
  it('CPU 4x samples are reported and never block', () => {
    const r = checkOne(result(100, [100, 100], [10, 10, 10, 10, 10], { cpu4x: [5000, 6000, 7000], cpu4xDomain: 'thread' }));
    expect(r.ok).toBe(true);
    expect(r.rows[0].cpu4x).toBe(6000);
    expect(renderSummary(r)).toContain('6000');
    // Samples that fail the time threshold only through 4x samples must not change a failing verdict either.
    const bad = checkOne(result(100, [100, 100], [900, 900, 900, 900, 900], { samplesSecond: [900, 900, 900, 900, 900], cpu4x: [1, 1, 1], cpu4xDomain: 'thread' }));
    expect(bad.ok).toBe(false);
  });
});

describe('inputs that do not match', () => {
  it('a new gesture without budget, a budgeted gesture not measured and a malformed budget each fail with their own message', () => {
    const r = checkResults({ gestures: { fresh: result(100) } }, budgetOf({ old: line() }));
    expect(r.ok).toBe(false);
    expect(r.failures).toContain('fresh: gesture without a budget line (add it to perf-budget.json)');
    expect(r.failures).toContain('old: budgeted gesture not measured');
    expect(r.failures).toHaveLength(2);
    const cases = [
      [{ version: 1, gestures: {}, extra: 1 }, /unknown key "extra"/],
      [budgetOf({ g: { ...line(), extra: 1 } }), /gesture "g": unknown key "extra"/],
      [budgetOf({ g: { counters: { components: 1, nodes: 1, widgets: 1 }, time: { threshold: 1 } } }), /unknown counter "widgets"/],
      [budgetOf({ g: { counters: { components: -1, nodes: 1 }, time: { threshold: 1 } } }), /counter "components" must be a non-negative integer/],
      [budgetOf({ g: { counters: { components: 1.5, nodes: 1 }, time: { threshold: 1 } } }), /counter "components" must be a non-negative integer/],
      [budgetOf({ g: { counters: { components: 1, nodes: 1 }, time: {} } }), /needs a positive "threshold"/],
      [budgetOf({ g: { counters: { components: 1, nodes: 1 } } }), /missing "time"/],
      [budgetOf({ g: { time: { threshold: 1 } } }), /missing "counters"/],
      [{ version: 2, gestures: {} }, /version must be 1/],
      [budgetOf({ g: { counters: {}, time: { threshold: 1 } } }), /counter "components" is missing/],
      [budgetOf({ g: { counters: { components: 1 }, time: { threshold: 1 } } }), /counter "nodes" is missing/],
      [budgetOf({ g: { ...line(), time: { threshold: 5, extra: 1 } } }), /unknown time key "extra"/],
      [budgetOf({ g: { ...line(), time: { threshold: 0 } } }), /positive "threshold"/],
      [budgetOf({ g: { ...line(), time: { threshold: 5, fixed: 'yes' } } }), /"fixed" must be a boolean/],
      [budgetOf({ g: { ...line(), time: { threshold: 100, fixed: true } } }), /a fixed threshold is 200 ms/],
    ];
    for (const [bad, pattern] of cases) {
      expect(() => validateBudget(bad)).toThrow(PerfInputError);
      expect(() => checkResults({ gestures: {} }, bad)).toThrow(pattern);
    }
  });

  it('a gesture whose counter or time is missing fails, unknown fields in the results are ignored', () => {
    const r = checkResults({ gestures: { g: { counters: { components: [100, 100] }, samples: [1, 1, 1, 1, 1], future: 1 } } }, budgetOf({ g: line() }));
    expect(r.failures).toEqual(['g: nodes: counter not measured']);
    const noTime = checkResults({ gestures: { g: { counters: { components: [100, 100], nodes: [100, 100] } } } }, budgetOf({ g: line() }));
    expect(noTime.failures).toEqual(['g: time: not measured']);
    expect(checkOne({ ...result(100), future: { x: 1 } }).ok).toBe(true);
  });

  it('malformed results are invalid input', () => {
    for (const bad of [{}, { gestures: { g: { samples: [1, 2] } } }, { gestures: { g: { counters: { components: [] } } } }, { gestures: { g: { counters: { components: [100] } } } }, { gestures: { g: { samples: [1, 1, 1, 1, 1], samplesSecond: [1, 1, 1] } } }, { gestures: { g: { counters: { components: [1.5] } } } }, { gestures: { g: { cpu4x: ['x'] } } }]) {
      expect(() => checkResults(bad, budgetOf({}))).toThrow(PerfInputError);
    }
  });
});

describe('raised and lowered lines, summary', () => {
  const base = budgetOf({ g: line(100, 100, 300, false), same: line() });
  const next = budgetOf({ g: line(120, 80, 250, false), same: line(), added: line() });

  it('raised budget lines are listed in their own summary section', () => {
    const changes = compareBudgets(base, next);
    expect(changes.raised).toEqual([{ label: 'g components', before: 100, after: 120 }]);
    expect(changes.lowered.map((c) => c.label).sort()).toEqual(['g nodes', 'g time (ms)']);
    const report = checkResults({ gestures: {} }, budgetOf({}));
    const summary = renderSummary(report, changes);
    const raised = summary.split('### Raised budget lines')[1].split('### Lowered budget lines')[0];
    const lowered = summary.split('### Lowered budget lines')[1];
    expect(raised).toContain('g components: 100 -> 120');
    expect(raised).not.toContain('g nodes');
    expect(lowered).toContain('g nodes: 100 -> 80');
    expect(lowered).not.toContain('g components');
    expect(renderSummary(report, compareBudgets(base, base))).toContain('None.');
  });

  it('the summary table has one row per gesture with its verdict', () => {
    const budget = budgetOf({ a: line(), b: line(), c: line() });
    const report = checkResults(
      { gestures: { a: result(100), b: result(500), c: result(100, [100, 100], [300, 300, 300, 300, 300], { cpu4x: [800], cpu4xDomain: 'wall' }) } },
      budget,
    );
    const rows = renderSummary(report).split('\n').filter((l) => /^\| [abc] /.test(l));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain('pass');
    expect(rows[0]).toContain('components 100/100 (limit 110)');
    expect(rows[1]).toContain('FAIL');
    expect(rows[2]).toContain('second series');
    expect(rows[2]).toContain('| 800 |');
    expect(renderSummary(report)).toContain('| Gesture | Counters | x1 median (ms) | Threshold (ms) | Verdict | x4 median (ms) |');
    // The first-frame counter (#1112, part 5a) comes after the other counters, whatever the order of the budget line.
    const framed = checkResults(
      { gestures: { f: { ...result(111), counters: { ...result(111).counters, nodesPerRow: [3, 3], firstFrame: [101, 101] } } } },
      budgetOf({ f: { counters: { firstFrame: 100, nodesPerRow: 3, nodes: 100, components: 111 }, time: { threshold: 200, fixed: true } } }),
    );
    const row = renderSummary(framed).split('\n').find((l) => l.startsWith('| f |'));
    expect(row).toContain('| components 111/111 (limit 121), nodes 100/100 (limit 110), nodesPerRow 3/3 (limit 13), firstFrame 101/100 (limit 110) |');
  });
});

describe('command line', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'perf-budget-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (name, value) => {
    const path = join(dir, name);
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    return path;
  };
  const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });

  it('check never writes the budget file, also on failure', () => {
    const budgetPath = write('perf-budget.json', budgetOf({ g: line(100, 100, 200, true) }));
    const resultsPath = write('results.json', { gestures: { g: result(999) } });
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(budgetPath, old, old);
    const before = readFileSync(budgetPath, 'utf8');
    const mtime = statSync(budgetPath).mtimeMs;
    for (const args of [['check'], ['check', '--base', budgetPath], ['summary'], ['propose', '--out', join(dir, 'out.json')]]) {
      cli(...args, '--results', resultsPath, '--budget', budgetPath);
      expect(readFileSync(budgetPath, 'utf8')).toBe(before);
      expect(statSync(budgetPath).mtimeMs).toBe(mtime);
    }
    const failed = cli('check', '--results', resultsPath, '--budget', budgetPath);
    expect(failed.status).toBe(1);
    expect(readFileSync(budgetPath, 'utf8')).toBe(before);
    expect(statSync(budgetPath).mtimeMs).toBe(mtime);
  });

  it('smoke: exit 1 names only the counter 6% over, the slow time passes on ten, propose writes only --out', () => {
    const budgetPath = write('perf-budget.json', budgetOf({
      ok: line(1000, 1000, 400, false),
      over: line(2000, 1000, 400, false),
      slow: line(1000, 1000, 400, false),
    }));
    const resultsPath = write('results.json', { environment: runEnv(true), gestures: {
      ok: result(1000, [1000, 1000], [100, 100, 100, 100, 100]),
      over: result(2120, [1000, 1000], [100, 100, 100, 100, 100]),
      slow: result(1000, [1000, 1000], [560, 560, 560, 100, 100], { samplesSecond: [100, 100, 100, 100, 100] }),
    } });
    const r = cli('check', '--results', resultsPath, '--budget', budgetPath);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('over: components');
    expect(r.stderr).not.toContain('slow');
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    const before = readFileSync(budgetPath);
    const outPath = join(dir, 'proposed.json');
    const p = cli('propose', '--results', resultsPath, '--budget', budgetPath, '--out', outPath);
    expect(p.status).toBe(0);
    expect(readFileSync(budgetPath).equals(before)).toBe(true);
    expect(JSON.parse(readFileSync(outPath, 'utf8')).gestures.ok.time).toEqual({ threshold: 200, fixed: true });
    expect(p.stdout).toContain('over components');
    // Writing the proposal over the budget itself is refused.
    expect(cli('propose', '--results', resultsPath, '--budget', budgetPath, '--out', budgetPath).status).toBe(2);
    expect(readFileSync(budgetPath).equals(before)).toBe(true);
  });

  it('exit code 2 for invalid input or usage, summary goes to GITHUB_STEP_SUMMARY', () => {
    const budgetPath = write('perf-budget.json', budgetOf({ g: line() }));
    const resultsPath = write('results.json', { gestures: { g: result(100) } });
    expect(cli().status).toBe(2);
    expect(cli('check').status).toBe(2);
    expect(cli('check', '--results', join(dir, 'missing.json'), '--budget', budgetPath).status).toBe(2);
    expect(cli('check', '--results', write('bad.json', '{nope'), '--budget', budgetPath).status).toBe(2);
    expect(cli('check', '--results', resultsPath, '--budget', write('b2.json', { version: 1, gestures: {}, x: 1 })).status).toBe(2);
    expect(cli('check', '--results', resultsPath, '--budget', budgetPath, '--bogus', 'x').status).toBe(2);
    const stepSummary = join(dir, 'step.md');
    const outcome = run(['check', '--results', resultsPath, '--budget', budgetPath], { GITHUB_STEP_SUMMARY: stepSummary });
    expect(outcome.code).toBe(0);
    expect(existsSync(stepSummary)).toBe(true);
    expect(readFileSync(stepSummary, 'utf8')).toContain('| g |');
  });
});

describe('budget removals, prototype-named gestures, propose round trip and --base/--out handling', () => {
  it('a counter, a whole line or `fixed` removed from the budget is reported as raised', () => {
    const base = budgetOf({ g: line(100, 100, 200, true), h: line() });
    const withoutLine = budgetOf({ g: line(100, 100, 200, true) });
    expect(compareBudgets(base, withoutLine).raised).toEqual([{ label: 'h (whole line)', before: 'present', after: null }]);
    const notFixed = budgetOf({ g: line(100, 100, 200, false), h: line() });
    expect(compareBudgets(base, notFixed).raised).toEqual([{ label: 'g fixed', before: true, after: false }]);
    // A counter missing from a line is refused outright, so it cannot slip through as a cheaper line.
    expect(() => compareBudgets(base, budgetOf({ g: { counters: { components: 100 }, time: { threshold: 200, fixed: true } }, h: line() }))).toThrow(/counter "nodes" is missing/);
    // Dropping a counter on the base side only (an older, partial base) reports the removal.
    const partialBase = { version: 1, gestures: { g: line() } };
    delete partialBase.gestures.g.counters.nodes;
    expect(() => compareBudgets(partialBase, budgetOf({ g: line() }))).toThrow(PerfInputError);
    const text = renderSummary(checkResults({ gestures: {} }, budgetOf({})), compareBudgets(base, withoutLine));
    expect(text).toContain('h (whole line): present -> removed');
    expect(compareBudgets(base, budgetOf({ ...base.gestures, n: line() })).added).toEqual(['n']);
  });

  it('a base budget that does not exist yet makes every line new', () => {
    const changes = compareBudgets(null, budgetOf({ g: line() }));
    expect(changes).toMatchObject({ raised: [], lowered: [], added: ['g'], noBase: true });
    expect(renderSummary(checkResults({ gestures: {} }, budgetOf({})), changes)).toContain('No base budget');
  });

  it('prototype-named gestures in compareBudgets and proposeBudget are looked up as own properties', () => {
    const raised = compareBudgets(budgetOf({ toString: line() }), budgetOf({}));
    expect(raised.raised).toEqual([{ label: 'toString (whole line)', before: 'present', after: null }]);
    expect(compareBudgets(budgetOf({}), budgetOf({ toString: line() })).added).toEqual(['toString']);
    const { proposed } = proposeBudget({ gestures: { constructor: result(5, [5, 5], [100, 100, 100, 100, 100]) } }, budgetOf({}));
    expect(proposed.gestures.constructor.counters).toEqual({ components: 5, nodes: 5 });
    expect(proposeBudget({ gestures: {} }, budgetOf({ constructor: line() })).proposed.gestures.constructor).toEqual(line());
  });

  it('a threshold under 200 ms that is not fixed is refused', () => {
    expect(() => validateBudget(budgetOf({ g: line(1, 1, 150, false) }))).toThrow(/under 200 ms must be fixed/);
    expect(() => validateBudget(budgetOf({ g: line(1, 1, 200, false) }))).not.toThrow();
  });

  it('a time sample of 0 is a valid sample', () => {
    // One zero among real samples (a series that is all zero is a broken measurement, see part 0c below).
    expect(checkOne(result(100, [100, 100], [0, 10, 10, 10, 10])).ok).toBe(true);
  });

  it('gesture names that exist on Object.prototype are checked like any other', () => {
    for (const name of ['constructor', 'toString', 'hasOwnProperty']) {
      const r = checkResults({ gestures: { [name]: result(999) } }, budgetOf({ [name]: line() }));
      expect(r.failures.join('\n')).toContain(`${name}: components`);
    }
    expect(checkResults({ gestures: {} }, budgetOf({ toString: line() })).failures).toEqual(['toString: budgeted gesture not measured']);
    expect(checkResults({ gestures: {} }, budgetOf({})).failures).toEqual([]);
    expect(checkResults({ gestures: { toString: result(100) } }, budgetOf({})).failures).toHaveLength(1);
  });

  it('a gesture without a budget line has its own row, and a counter failure shows FAIL even when a second series is also asked', () => {
    const r = checkResults({ gestures: { fresh: result(100), g: result(999, [100, 100], [300, 300, 300, 300, 300]) } }, budgetOf({ g: line() }));
    const fresh = r.rows.find((row) => row.name === 'fresh');
    expect(fresh.verdict).toBe('no budget line');
    expect(r.rows.find((row) => row.name === 'g').verdict).toBe('FAIL');
    expect(renderSummary(r)).toContain('| fresh |');
  });

  it('propose keeps budget counters missing from the results and refuses a new gesture without samples', () => {
    const current = budgetOf({ g: line(100, 77, 400, false) });
    const { proposed } = proposeBudget({ gestures: { g: { counters: { components: [90, 90] }, samples: [1, 1, 1, 1, 1] } } }, current);
    expect(proposed.gestures.g.counters).toEqual({ components: 90, nodes: 77 });
    expect(() => proposeBudget({ gestures: { n: { counters: { components: [5, 5], nodes: [5, 5] } } } }, current)).toThrow(/no time samples/);
    // Without samples the current line keeps its time.
    expect(proposeBudget({ gestures: { g: { counters: { components: [90, 90] } } } }, current).proposed.gestures.g.time).toEqual({ threshold: 400 });
  });

  describe('command line', () => {
    let dir;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'perf-budget-r-'));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));
    const write = (name, value) => {
      const path = join(dir, name);
      writeFileSync(path, JSON.stringify(value));
      return path;
    };

    it('--base reaches the step summary: raised lines in their own section, a missing base file is "no base budget"', () => {
      const base = write('base.json', budgetOf({ g: line(100, 100, 200, true), h: line() }));
      const budget = write('budget.json', budgetOf({ g: line(150, 90, 200, true) }));
      const results = write('results.json', { gestures: { g: result(150, [90, 90]) } });
      const step = join(dir, 'step.md');
      const out = run(['check', '--results', results, '--budget', budget, '--base', base], { GITHUB_STEP_SUMMARY: step });
      expect(out.code).toBe(0);
      const md = readFileSync(step, 'utf8');
      const raised = md.split('### Raised budget lines')[1].split('### Lowered budget lines')[0];
      expect(raised).toContain('g components: 100 -> 150');
      expect(raised).toContain('h (whole line): present -> removed');
      expect(md.split('### Lowered budget lines')[1]).toContain('g nodes: 100 -> 90');
      const step2 = join(dir, 'step2.md');
      run(['check', '--results', results, '--budget', budget, '--base', join(dir, 'absent.json')], { GITHUB_STEP_SUMMARY: step2 });
      expect(readFileSync(step2, 'utf8')).toContain('No base budget');
    });

    it('propose refuses --out that is the committed budget, also through another path or a link', () => {
      const budget = write('budget.json', budgetOf({ g: line() }));
      const results = write('results.json', { gestures: { g: result(100) } });
      expect(() => run(['propose', '--results', results, '--budget', budget, '--out', budget])).toThrow(/must not be a budget file/);
      const link = join(dir, 'link.json');
      symlinkSync(budget, link);
      expect(() => run(['propose', '--results', results, '--budget', budget, '--out', link])).toThrow(/must not be a budget file/);
      const other = write('other.json', budgetOf({ g: line() }));
      expect(() => run(['propose', '--results', results, '--budget', other, '--out', budget])).not.toThrow();
      // The real committed budget: whatever happens, the file is put back as it was.
      const committed = resolve(dirname(SCRIPT), '..', 'perf-budget.json');
      const saved = existsSync(committed) ? readFileSync(committed) : null;
      try {
        expect(() => run(['propose', '--results', results, '--budget', other, '--out', committed])).toThrow(/must not be a budget file/);
      } finally {
        if (saved) writeFileSync(committed, saved);
        else rmSync(committed, { force: true });
      }
    });

    it('propose followed by check on the proposed file passes, and a new gesture missing a counter is refused', () => {
      const budget = write('budget.json', budgetOf({}));
      const results = write('results.json', { environment: runEnv(true), gestures: { n: result(5, [7, 7], [100, 100, 100, 100, 100]) } });
      const out = join(dir, 'proposed.json');
      expect(run(['propose', '--results', results, '--budget', budget, '--out', out]).code).toBe(0);
      const checked = run(['check', '--results', results, '--budget', out], {});
      expect(checked.err).toEqual([]);
      expect(checked.code).toBe(0);
      const partial = write('partial.json', { environment: runEnv(true), gestures: { n: { counters: { components: [5, 5] }, samples: [100, 100, 100, 100, 100] } } });
      expect(() => run(['propose', '--results', partial, '--budget', budget, '--out', join(dir, 'p2.json')])).toThrow(/counter "nodes" is missing/);
      expect(existsSync(join(dir, 'p2.json'))).toBe(false);
    });

    it('a --base path that does not exist gives a warning of its own, not only "No base budget"', () => {
      const budget = write('budget.json', budgetOf({ g: line() }));
      const results = write('results.json', { gestures: { g: result(100) } });
      const step = join(dir, 'step.md');
      const out = run(['check', '--results', results, '--budget', budget, '--base', join(dir, 'nope.json')], { GITHUB_STEP_SUMMARY: step });
      expect(out.code).toBe(0);
      expect(out.err.join('\n')).toContain('WARN the base budget file was not found');
      expect(readFileSync(step, 'utf8')).toContain('Warning: the base budget file was not found');
    });
  });
});

// #1112, part 0b: how the gate is wired (Playwright project, CI job, local run, documentation).
describe('the perf gate wiring', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const perfJob = () => {
    const lines = ci.split('\n');
    const at = lines.indexOf('  perf:');
    const end = lines.findIndex((l, i) => i > at && /^ {2}\S/.test(l) && !/^ {2}#/.test(l));
    return lines.slice(at, end).filter((l) => !/^\s*#/.test(l)).join('\n');
  };
  const stepOf = (job, pattern) => job.split(/\n(?= {6}- )/).find((s) => pattern.test(s)) ?? '';
  const loadConfig = async (env) => {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
      vi.resetModules();
      return (await import('../playwright.config.ts')).default;
    } finally {
      for (const key of Object.keys(env)) if (saved[key] === undefined) delete process.env[key];
      Object.assign(process.env, saved);
    }
  };
  const listTests = (env, extra = []) => {
    const r = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json', ...extra], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, E2E_BLOB: '', ...env },
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0) throw new Error(r.stderr);
    return collectTests(JSON.parse(r.stdout));
  };

  it('the perf specs run only in the perf project, without retries', async () => {
    const config = await loadConfig({ E2E_EXCLUDE_VISUAL: '' });
    const perf = config.projects.find((p) => p.name === 'perf');
    expect(perf).toMatchObject({ testDir: './e2e/perf', retries: 0, workers: 1, fullyParallel: false });
    for (const p of config.projects.filter((x) => x.name !== 'perf')) {
      // A project whose directory holds e2e/perf must ignore it; the visual and trace projects have a directory of their own.
      const reachesPerf = !relative(p.testDir ?? './e2e', 'e2e/perf/gestures.spec.ts').startsWith('..');
      const ignored = !reachesPerf || (p.testIgnore instanceof RegExp && p.testIgnore.test('perf/gestures.spec.ts'));
      expect(ignored, p.name).toBe(true);
    }
    expect(config.projects.filter((p) => !relative(p.testDir ?? './e2e', 'e2e/perf/gestures.spec.ts').startsWith('..')).length).toBeGreaterThan(1);
    expect((await loadConfig({ E2E_EXCLUDE_VISUAL: '1' })).projects.map((p) => p.name)).not.toContain('perf');
    expect(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts['test:e2e']).toMatch(/^E2E_EXCLUDE_VISUAL=1 /);
  });

  it('the perf project disables trace, video and screenshots and fixes viewport, locale and timezone', async () => {
    const perf = (await loadConfig({})).projects.find((p) => p.name === 'perf');
    expect(perf.use).toMatchObject({
      trace: 'off',
      video: 'off',
      screenshot: 'off',
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      locale: 'en-US',
      timezoneId: 'UTC',
    });
  });

  it('the e2e list of the aggregate job and of the shard plan contain no perf test', () => {
    // The env of scripts/e2e-shard.mjs and of the aggregate `e2e` job (E2E_EXCLUDE_VISUAL=1).
    const listed = listTests({ E2E_EXCLUDE_VISUAL: '1' });
    expect(listed.length).toBeGreaterThan(100);
    expect(listed.filter((t) => t.project === 'perf' || t.file.startsWith('perf/'))).toEqual([]);
    expect(ci).toContain('listed=$(E2E_EXCLUDE_VISUAL=1 npx playwright test --list');
    // Not vacuous: the perf project does list its specs.
    const perf = listTests({}, ['--project=perf']);
    expect(perf.length).toBeGreaterThan(10);
    expect(perf.every((t) => t.project === 'perf' && t.file.startsWith('perf/'))).toBe(true);
  }, 120_000);

  it('the perf job builds Storybook once', async () => {
    const job = perfJob();
    expect(job.match(/build-storybook/g)).toHaveLength(1);
    expect(stepOf(job, /playwright test --project=perf/)).toMatch(/VISUAL_PREBUILT: '1'/);
    const config = await loadConfig({ VISUAL_PREBUILT: '1' });
    expect(config.webServer.command).not.toContain('build-storybook');
  });

  it('the perf job stops its server in an always step', () => {
    // One owner of the server: the perf project's webServer, which Playwright stops at the end of the run, also on a
    // failure. The job itself starts no server (nothing in the background), so it has nothing left to stop.
    const job = perfJob();
    expect(job).not.toMatch(/http-server|serve-site|&\s*$|nohup|run_in_background/m);
    expect(job).toMatch(/npx playwright test --project=perf/);
    // The local run: the container goes with --rm --init, and a `finally` removes it when the run was interrupted.
    const source = readFileSync(join(ROOT, 'scripts/perf-run.mjs'), 'utf8');
    expect(source).toMatch(/finally \{\n\s+\/\/[^\n]*\n\s+spawnSync\('docker', \['rm', '-f', name\]/);
    expect(perfDockerArgs({ image: 'i', cwd: '/c', commit: 'c', name: 'n' }).slice(0, 3)).toEqual(['run', '--rm', '--init']);
  });

  it('the perf job uploads results and proposal also when the check fails, once per attempt', () => {
    const job = perfJob();
    const propose = stepOf(job, /perf-budget\.mjs propose/);
    const check = stepOf(job, /perf-budget\.mjs check/);
    const upload = stepOf(job, /upload-artifact/);
    for (const step of [propose, check, upload]) expect(step).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
    expect(propose).toContain('--out perf-out/perf-budget.proposed.json');
    expect(check).toContain('--results perf-out/results.json');
    expect(upload).toMatch(/name: perf-results-\$\{\{ github\.run_attempt \}\}/);
    // The whole output directory, the traces excepted (they have an artefact of their own).
    expect(upload).toMatch(/path: \|\n\s+perf-out\/\n\s+!perf-out\/traces\/\n/);
    expect(job).toMatch(/PERF_OUT: perf-out/);
  });

  it('the check compares with the base budget from git: none on the base is a warning, an unknown base fails', () => {
    expect(stepOf(perfJob(), /perf-budget\.mjs check/)).toContain('--base-git FETCH_HEAD');
    const dir = mkdtempSync(join(tmpdir(), 'perf-git-'));
    const git = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
    const cwd = process.cwd();
    try {
      git('init', '-q');
      writeFileSync(join(dir, 'x'), '1');
      git('add', '.');
      git('commit', '-qm', 'no budget');
      git('tag', 'empty');
      writeFileSync(join(dir, 'perf-budget.json'), JSON.stringify(budgetOf({ g: line(100, 100, 300, false) })));
      git('add', '.');
      git('commit', '-qm', 'budget');
      expect(readBaseFromGit('HEAD', dir)).toEqual(budgetOf({ g: line(100, 100, 300, false) }));
      expect(readBaseFromGit('empty', dir)).toBeNull();
      expect(() => readBaseFromGit('no-such-ref', dir)).toThrow(/base ref not found/);
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line(120, 100, 300, false) })));
      const results = join(dir, 'r.json');
      writeFileSync(results, JSON.stringify({ gestures: { g: result(120, [100, 100], [10, 10, 10, 10, 10]) } }));
      process.chdir(dir);
      const raised = run(['check', '--results', results, '--budget', budget, '--base-git', 'HEAD'], {});
      expect(raised.code).toBe(0);
      expect(run(['summary', '--results', results, '--budget', budget, '--base-git', 'HEAD'], {}).out[0]).toContain('- g components: 100 -> 120');
      expect(run(['check', '--results', results, '--budget', budget, '--base-git', 'empty'], {}).err.join('\n')).toContain('empty has no perf-budget.json yet');
      expect(() => run(['check', '--results', results, '--budget', budget, '--base-git', 'nope'], {})).toThrow(PerfInputError);
      expect(() => run(['check', '--results', results, '--budget', budget, '--base-git', 'HEAD', '--base', budget], {})).toThrow(/exclusive/);
    } finally {
      process.chdir(cwd);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a base budget on git that is not valid JSON fails the check, it never passes as "no base budget"', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-git-bad-'));
    const git = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
    const cwd = process.cwd();
    try {
      git('init', '-q');
      writeFileSync(join(dir, 'perf-budget.json'), '{ "version": 1, "gestures": {');
      git('add', '.');
      git('commit', '-qm', 'broken budget');
      expect(() => readBaseFromGit('HEAD', dir)).toThrow(/base budget of HEAD is not valid JSON/);
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line(120, 100, 300, false) })));
      const results = join(dir, 'r.json');
      writeFileSync(results, JSON.stringify({ gestures: { g: result(120, [100, 100], [10, 10, 10, 10, 10]) } }));
      process.chdir(dir);
      expect(() => run(['check', '--results', results, '--budget', budget, '--base-git', 'HEAD'], {})).toThrow(PerfInputError);
      const cli = spawnSync(process.execPath, [SCRIPT, 'check', '--results', results, '--budget', budget, '--base-git', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
      });
      expect(cli.status).toBe(2);
      expect(cli.stderr).toContain('not valid JSON');
      expect(cli.stderr).not.toContain('no perf-budget.json yet');
    } finally {
      process.chdir(cwd);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('--allow-local-times takes no value: it may come before the other arguments', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-flag-'));
    try {
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line(100, 100, 900, false) })));
      const results = join(dir, 'r.json');
      writeFileSync(results, JSON.stringify({ gestures: { g: result(90, [90, 90], [500, 500, 500, 500, 500]) } }));
      const out = join(dir, 'p.json');
      for (const args of [
        ['--allow-local-times', '--results', results, '--budget', budget, '--out', out],
        ['--results', results, '--allow-local-times', '--budget', budget, '--out', out],
      ]) {
        rmSync(out, { force: true });
        expect(run(['propose', ...args]).code).toBe(0);
        expect(JSON.parse(readFileSync(out, 'utf8')).gestures.g.time).toEqual({ threshold: 650 });
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the harness stamps its results as CI only in the CI job, so propose keeps local times out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-stamp-'));
    try {
      expect(environment({}).ci).toBe(false);
      expect(environment({ GITHUB_ACTIONS: 'false' }).ci).toBe(false);
      expect(environment({ GITHUB_ACTIONS: 'true' }).ci).toBe(true);
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line(100, 100, 900, false) })));
      const measured = { counters: { components: [90, 90], nodes: [90, 90] }, samples: [500, 500, 500, 500, 500], cpu4x: [], extra: {} };
      const stamped = (env) => {
        recordResult('g', measured, env);
        const file = resultsFile(env);
        const out = join(dir, `p-${env.GITHUB_ACTIONS ?? 'local'}.json`);
        run(['propose', '--results', file, '--budget', budget, '--out', out]);
        return { environment: JSON.parse(readFileSync(file, 'utf8')).environment, time: JSON.parse(readFileSync(out, 'utf8')).gestures.g.time };
      };
      // A local run (no GITHUB_ACTIONS): stamped as not CI, so its times never become a threshold.
      const local = { PERF_OUT: join(dir, 'local') };
      expect(stamped(local)).toEqual({ environment: { ...environment(local), ci: false }, time: { threshold: 900 } });
      const ci = { PERF_OUT: join(dir, 'ci'), GITHUB_ACTIONS: 'true' };
      expect(stamped(ci)).toEqual({ environment: { ...environment(ci), ci: true }, time: { threshold: 650 } });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('propose refuses local time results', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-local-'));
    try {
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line(100, 100, 900, false) })));
      const res = (environment) => {
        const path = join(dir, `r-${JSON.stringify(environment)}.json`);
        writeFileSync(path, JSON.stringify({ ...(environment ? { environment } : {}), gestures: { g: result(90, [90, 90], [500, 500, 500, 500, 500]) } }));
        return path;
      };
      const proposed = (results, ...flags) => {
        const out = join(dir, 'p.json');
        const r = run(['propose', '--results', results, '--budget', budget, '--out', out, ...flags]);
        return { ...JSON.parse(readFileSync(out, 'utf8')).gestures.g, out: r.out.join('\n') };
      };
      // Local (or unstamped) results: counters are taken, the time threshold stays the current one.
      for (const env of [undefined, runEnv(false)]) {
        const p = proposed(res(env));
        expect(p.counters).toEqual({ components: 90, nodes: 90 });
        expect(p.time).toEqual({ threshold: 900 });
        expect(p.out).toContain('Local results');
      }
      expect(proposed(res(runEnv(true))).time).toEqual({ threshold: 650 });
      expect(proposed(res(undefined), '--allow-local-times').time).toEqual({ threshold: 650 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('test:perf goes through the machine queue', () => {
    const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts;
    expect(scripts['test:perf']).toBe('scripts/heavy.sh --class e2e node scripts/perf-run.mjs');
    const args = perfDockerArgs({ image: 'img', cwd: '/w', uid: 1, gid: 2, commit: 'abc', name: 'n' });
    expect(args).toEqual(expect.arrayContaining([`PLAYWRIGHT_PORT=${PERF_PORT}`, 'VISUAL_PREBUILT=1', 'PERF_EXPECTED_COMMIT=abc', '--project=perf', '--workers=1']));
    // Its own port, never the 6007 every worktree shares.
    expect(PERF_PORT).not.toBe('6007');
  });

  it('test:perf runs in the pinned Playwright image', () => {
    const image = playwrightImage(installedPlaywrightVersion());
    expect(localDockerArgs('c', 'n')).toContain(image);
    expect(perfJob()).toContain(`image: ${image}`);
  });

  it("the documented margins match the script's constants", () => {
    // limitFor: +1%, at least +10. Time: median x TIME_MARGIN, fixed FIXED_THRESHOLD_MS under it, second series of SERIES_SIZE.
    expect([limitFor(10000) - 10000, limitFor(100) - 100]).toEqual([100, 10]);
    const pct = `+${Math.round((TIME_MARGIN - 1) * 100)}%`;
    const spec = readFileSync(join(ROOT, 'docs/planning/design-system-spec.md'), 'utf8');
    const gate = spec.slice(spec.indexOf('**Performance gate on real gestures**'), spec.indexOf('### 1.12'));
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const guide = readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8');
    const governance = guide.slice(guide.indexOf('- **Governance**'), guide.indexOf('**Design principles'));
    for (const [name, text] of [['spec §1.11', gate], ['README', readme], ['CLAUDE.md Governance', governance]]) {
      expect(text, name).toMatch(/\+1% \(at least \+10\)/);
      expect(text, name).toContain(pct);
      expect(text, name).toContain(`${FIXED_THRESHOLD_MS} ms`);
      expect(text, name).toMatch(new RegExp(`second series(?: of (?:five|${SERIES_SIZE}))?`));
    }
    expect(gate).toMatch(/never raised without a written reason/);
    expect(governance).toMatch(/never\s+raised without a written reason/);
  });
});

// #1112, part 0c: measurement hardening (the 4x domain, values below the observers' thresholds, the run environment).
describe('measurement hardening', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  const loop = (threadMs, wallMs) => ({ threadMs, wallMs });
  const withExtra = (extra, more = {}) => ({ ...result(100), extra, ...more });
  const rowOf = (res) => renderSummary(checkOne(res)).split('\n').find((l) => l.startsWith('| g |'));

  it('the 4x domain is the one whose fixed loop scales between 3 and 5 times, thread time first', () => {
    expect(SCALE_RANGE).toEqual([3, 5]);
    const x1 = loop(10, 10);
    expect(scalingDomain(x1, loop(40, 40))).toBe('thread');
    expect(scalingDomain(x1, loop(10, 40))).toBe('wall');
    expect(scalingDomain(x1, loop(40, 10))).toBe('thread');
    // A rate that was never applied (x1 read as 4x), or a slowdown far from 4x, is not scaled in either domain.
    expect(scalingDomain(x1, loop(10, 10))).toBe('not scaled');
    expect(scalingDomain(x1, loop(60, 60))).toBe('not scaled');
    // Inclusive bounds, in each domain.
    for (const [x4, domain] of [[30, 'thread'], [50, 'thread'], [29.9, 'not scaled'], [50.1, 'not scaled']]) {
      expect(scalingDomain(x1, loop(x4, 10)), `thread ${x4}`).toBe(domain);
      expect(scalingDomain(x1, loop(10, x4)), `wall ${x4}`).toBe(domain === 'thread' ? 'wall' : domain);
    }
    // A loop that read 0 at x1 proves nothing.
    expect(scalingDomain(loop(0, 0), loop(40, 40))).toBe('not scaled');
  });

  it('a 4x sample is read in the domain that scaled', () => {
    expect(inDomain({ threadMs: 12, wallMs: 30 }, 'thread')).toBe(12);
    expect(inDomain({ threadMs: 12, wallMs: 30 }, 'wall')).toBe(30);
  });

  it('the reset window is ±20% of the x1 loop, both ways', () => {
    expect(RESET_TOLERANCE).toBe(0.2);
    for (const [ms, ok] of [[100, true], [120, true], [120.1, false], [80, true], [79.9, false], [400, false], [25, false]]) {
      expect(withinReset(ms, 100), `${ms}`).toBe(ok);
    }
  });

  it('4x samples carry the domain they were read in; "not scaled" carries no number', () => {
    const r = checkOne(withExtra({}, { cpu4x: [40, 50, 60], cpu4xDomain: 'wall' }));
    expect(r.rows[0]).toMatchObject({ cpu4x: 50, cpu4xDomain: 'wall' });
    expect(rowOf(withExtra({}, { cpu4x: [40, 50, 60], cpu4xDomain: 'wall' }))).toContain('| 50 | wall |');
    expect(rowOf(withExtra({}, { cpu4x: [], cpu4xDomain: 'not scaled' }))).toContain('| not scaled | not scaled |');
    expect(rowOf(result(100))).toContain('| - | - |');
    const invalid = [
      [{ cpu4x: [40, 50, 60] }, /4x samples need the domain that scaled/],
      [{ cpu4x: [40, 50, 60], cpu4xDomain: 'not scaled' }, /4x samples need the domain that scaled/],
      [{ cpu4xDomain: 'cpu' }, /"cpu4xDomain" must be "thread", "wall" or "not scaled"/],
    ];
    for (const [more, pattern] of invalid) expect(() => checkOne({ ...result(100), ...more }), JSON.stringify(more)).toThrow(pattern);
  });

  it('below threshold and not measured are distinct in the results and the summary', () => {
    // The two words are the same in the harness and in the script.
    expect([HARNESS_BELOW, HARNESS_NOT_MEASURED]).toEqual([BELOW, NOT_MEASURED]);
    expect(BELOW).not.toBe(NOT_MEASURED);
    // The harness: the median of the samples that have an entry; below threshold when fewer than half have one.
    expect(observerMedian([BELOW, 30, BELOW, 40, 50])).toBe(40);
    expect(observerMedian([BELOW, BELOW, BELOW, 30, 40])).toBe(BELOW);
    expect(observerMedian([BELOW, BELOW, 30, 40])).toBe(35);
    expect(observerMedian([BELOW, BELOW, BELOW, 40])).toBe(BELOW);
    expect(observerMedian([BELOW, BELOW, BELOW, BELOW, BELOW])).toBe(BELOW);
    expect(observerMedian([24, 24, 32, 24, 600])).toBe(24);
    expect(observerMedian([NOT_MEASURED, NOT_MEASURED])).toBe(NOT_MEASURED);
    expect(observerMedian([30, NOT_MEASURED, 30])).toBe(NOT_MEASURED);
    expect(observerMedian([])).toBe(NOT_MEASURED);
    // The script: both words and positive numbers pass; 0, null, NaN, a negative or another word are refused.
    for (const v of [BELOW, NOT_MEASURED, 16, 0.5]) {
      expect(() => checkOne(withExtra({ eventMs: v, longestTaskMs: v })), String(v)).not.toThrow();
    }
    for (const v of [0, null, Number.NaN, -1, 'below', '']) {
      for (const key of ['eventMs', 'longestTaskMs']) {
        expect(() => checkOne(withExtra({ [key]: v })), `${key} ${String(v)}`).toThrow(new RegExp(`"${key}" must be a positive number, "below threshold" or "not measured"`));
      }
    }
    expect(() => checkOne(withExtra([]))).toThrow(/"extra" must be an object/);
    // The summary prints them as text, in their own columns (Event, then Longest task); a missing value is "not measured".
    expect(renderSummary(checkOne(result(100)))).toContain('| x4 median (ms) | x4 domain | Event (ms) | Longest task (ms) |');
    expect(rowOf(withExtra({ eventMs: BELOW, longestTaskMs: 72 }))).toMatch(/\| below threshold \| 72 \|$/);
    expect(rowOf(withExtra({ eventMs: 24, longestTaskMs: NOT_MEASURED }))).toMatch(/\| 24 \| not measured \|$/);
    expect(rowOf(withExtra({}))).toMatch(/\| not measured \| not measured \|$/);
    // A budgeted gesture that is not measured, and a gesture without a budget line, still have both cells.
    const missing = checkResults({ gestures: { fresh: withExtra({ eventMs: BELOW }) } }, budgetOf({ old: line() }));
    const summary = renderSummary(missing);
    expect(summary).toMatch(/\| fresh \|.*\| below threshold \| not measured \|$/m);
    expect(summary).toMatch(/\| old \|.*\| not measured \| not measured \|$/m);
  });

  it('time samples that are all zero are refused', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-zero-'));
    try {
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ slow: line(100, 100, 900, false) })));
      const zero = [0, 0, 0, 0, 0];
      const cases = {
        samples: result(100, [100, 100], zero),
        samplesSecond: result(100, [100, 100], [950, 950, 950, 950, 950], { samplesSecond: zero }),
        cpu4x: result(100, [100, 100], [10, 10, 10, 10, 10], { cpu4x: [0, 0, 0], cpu4xDomain: 'thread' }),
      };
      for (const [key, measured] of Object.entries(cases)) {
        const message = `gesture "slow": "${key}" samples are all zero: a broken measurement`;
        expect(() => checkResults({ gestures: { slow: measured } }, budgetOf({ slow: line(100, 100, 900, false) })), key).toThrow(message);
        expect(() => proposeBudget({ gestures: { slow: measured } }, budgetOf({})), key).toThrow(message);
        // Through the command line: invalid input (exit code 2), with the gesture name, for check and for propose.
        const file = join(dir, `${key}.json`);
        writeFileSync(file, JSON.stringify({ environment: runEnv(true), gestures: { slow: measured } }));
        for (const command of ['check', 'propose']) {
          const r = spawnSync('node', [SCRIPT, command, '--results', file, '--budget', budget, '--out', join(dir, 'p.json')].slice(0, command === 'check' ? 6 : 8), {
            encoding: 'utf8',
            env: { ...process.env, GITHUB_STEP_SUMMARY: '' },
          });
          expect(r.status, `${command} ${key}`).toBe(2);
          expect(r.stderr, `${command} ${key}`).toContain(message);
        }
      }
      expect(existsSync(join(dir, 'p.json'))).toBe(false);
      // One zero among real samples, and an empty 4x series ("not scaled"), are not a broken measurement.
      expect(checkOne(result(100, [100, 100], [0, 10, 10, 10, 10], { cpu4x: [0, 40, 40], cpu4xDomain: 'wall' })).ok).toBe(true);
      expect(checkOne(result(100, [100, 100], [10, 10, 10, 10, 10], { cpu4x: [], cpu4xDomain: 'not scaled' })).ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the results carry the environment of the run', () => {
    const machine = (inContainer, cpuinfo = 'processor\t: 0\nvendor_id\t: X\nmodel name\t: Test CPU @ 2.0GHz\nprocessor\t: 1\nmodel name\t: Test CPU @ 2.0GHz\n') => ({
      cpuinfo: () => cpuinfo,
      cores: () => 4,
      inContainer: () => inContainer,
    });
    const pinned = `mcr.microsoft.com/playwright:v1.64.1-noble@sha256:${'a'.repeat(64)}`;
    // CPU model from /proc/cpuinfo, the core count, the image given by PERF_IMAGE (or none outside a container), Chromium.
    expect(environment({ GITHUB_ACTIONS: 'true', PERF_IMAGE: pinned }, '140.0.7339.16', machine(true))).toEqual({
      ci: true,
      cpu: 'Test CPU @ 2.0GHz',
      cores: 4,
      image: pinned,
      chromium: '140.0.7339.16',
    });
    expect(environment({}, '140', machine(false))).toMatchObject({ ci: false, image: HARNESS_NOT_IN_CONTAINER });
    expect(HARNESS_NOT_IN_CONTAINER).toBe(NOT_IN_CONTAINER);
    expect(environment({}, '140', machine(true)).image).toBe('unknown');
    expect(environment({}, '140', machine(false, null)).cpu).toBe('unknown');
    expect(environment({}, '140', machine(false, 'processor\t: 0\n')).cpu).toBe('unknown');
    // This machine's environment is a valid one.
    expect(() => validateResults({ environment: environment({}, '140'), gestures: {} })).not.toThrow();
    // The schema: every field required and typed.
    const good = environment({ PERF_IMAGE: pinned }, '140', machine(true));
    expect(() => validateResults({ environment: good, gestures: {} })).not.toThrow();
    const bad = [
      [{ ci: 'yes' }, /"ci" must be a boolean/],
      [{ cpu: '' }, /"cpu" must be the CPU model/],
      [{ cpu: undefined }, /"cpu" must be the CPU model/],
      [{ cores: 0 }, /"cores" must be a positive integer/],
      [{ cores: 2.5 }, /"cores" must be a positive integer/],
      [{ image: 'mcr.microsoft.com/playwright:v1.64.1-noble' }, /"image" must be an image pinned by digest/],
      [{ image: `x@sha256:${'a'.repeat(63)}` }, /"image" must be an image pinned by digest/],
      [{ image: undefined }, /"image" must be an image pinned by digest/],
      [{ chromium: '' }, /"chromium" must be the browser version/],
    ];
    for (const [change, pattern] of bad) expect(() => validateResults({ environment: { ...good, ...change }, gestures: {} }), JSON.stringify(change)).toThrow(pattern);
    expect(() => validateResults({ environment: 'ci', gestures: {} })).toThrow(/"environment" must be an object/);
    for (const image of [NOT_IN_CONTAINER, 'unknown']) expect(() => validateResults({ environment: { ...good, image }, gestures: {} })).not.toThrow();
    // The summary prints it above the table; a file without it says so.
    const summary = renderSummary(checkResults({ environment: good, gestures: { g: result(100) } }, budgetOf({ g: line() })));
    const env = ['- Run: local', '- CPU: Test CPU @ 2.0GHz (4 cores)', `- Container image: ${pinned}`, '- Chromium: 140'];
    for (const l of env) expect(summary.indexOf(l), l).toBeGreaterThan(-1);
    expect(Math.max(...env.map((l) => summary.indexOf(l)))).toBeLessThan(summary.indexOf('| Gesture |'));
    expect(renderSummary(checkResults({ environment: { ...good, ci: true }, gestures: {} }, budgetOf({})))).toContain('- Run: CI job');
    expect(renderSummary(checkOne(result(100)))).toContain('Environment: not recorded.');
    // The harness writes it into the results file, with the browser version it is given.
    const dir = mkdtempSync(join(tmpdir(), 'perf-env-'));
    try {
      const measured = { counters: { components: [90, 90], nodes: [90, 90] }, samples: [5, 5, 5, 5, 5], cpu4x: [], cpu4xDomain: 'not scaled', extra: {} };
      recordResult('g', measured, { PERF_OUT: dir }, '140.0.7339.16');
      const written = JSON.parse(readFileSync(resultsFile({ PERF_OUT: dir }), 'utf8'));
      expect(written.environment).toEqual(environment({ PERF_OUT: dir }, '140.0.7339.16'));
      expect(() => validateResults(written)).not.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // The CI job and the local run give the pinned image (the one the job runs in) to the harness.
    const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
    const job = ci.slice(ci.indexOf('\n  perf:\n'), ci.indexOf('\n  deploy-pages:\n'));
    const image = playwrightImage(installedPlaywrightVersion());
    expect(job).toContain(`      image: ${image}\n`);
    expect(job).toContain(`      PERF_IMAGE: ${image}\n`);
    expect(perfDockerArgs({ image: 'img@sha256:1', cwd: '/w', commit: 'c', name: 'n' })).toEqual(expect.arrayContaining(['-e', 'PERF_IMAGE=img@sha256:1']));
  });

  it('the calibration of the 4x column is printed under the table, with both domains', () => {
    const calibration = { x1: loop(40, 41), x4: loop(42, 164) };
    const summary = renderSummary(checkOne(withExtra({ calibration }, { cpu4x: [90, 100, 110], cpu4xDomain: 'wall' })));
    expect(summary).toContain('- g: thread 40 -> 42 (1.05), wall 41 -> 164 (4.00)');
    // A loop that read 0 at x1 has no ratio.
    expect(renderSummary(checkOne(withExtra({ calibration: { x1: loop(0, 41), x4: loop(42, 164) } })))).toContain('- g: thread 0 -> 42 (-), wall 41 -> 164 (4.00)');
    expect(() => checkOne(withExtra({ calibration: { x1: loop(1, 1) } }))).toThrow(/"calibration" needs x1 and x4/);
    expect(() => checkOne(withExtra({ calibration: { x1: loop(1, 1), x4: loop(-1, 1) } }))).toThrow(/"calibration" needs x1 and x4/);
  });

  it('the declared 4x domain agrees with the recorded calibration', () => {
    // The same range as the harness.
    expect(SCRIPT_SCALE_RANGE).toEqual([...SCALE_RANGE]);
    const declared = (domain, x1, x4, more = {}) => () => checkOne(withExtra({ calibration: { x1, x4 } }, { cpu4xDomain: domain, ...more }));
    const thread4x = { cpu4x: [40, 40, 40] };
    // x1 thread 10, wall 30: each domain is divided by its own x1 value.
    for (const [domain, x4, more] of [
      ['thread', loop(40, 30), thread4x],
      ['thread', loop(30, 30), thread4x],
      ['thread', loop(50, 30), thread4x],
      ['thread', loop(40, 120), thread4x],
      ['wall', loop(10, 120), thread4x],
      ['wall', loop(10, 90), thread4x],
      ['wall', loop(10, 150), thread4x],
      ['not scaled', loop(10, 30), {}],
      ['not scaled', loop(29.9, 150.1), {}],
      ['not scaled', loop(120, 40), {}],
    ]) {
      expect(declared(domain, loop(10, 30), x4, more), `${domain} ${JSON.stringify(x4)}`).not.toThrow();
    }
    for (const [domain, x4, more, pattern] of [
      ['thread', loop(29.9, 30), thread4x, /"cpu4xDomain" is "thread" but the calibration's thread ratio is outside \[3, 5\]/],
      ['thread', loop(50.1, 30), thread4x, /"cpu4xDomain" is "thread" but the calibration's thread ratio is outside/],
      // The wall ratio is 4, the thread ratio is 1: the label must be the domain that scaled.
      ['thread', loop(10, 120), thread4x, /"cpu4xDomain" is "thread" but the calibration's thread ratio is outside/],
      ['thread', loop(120, 40), thread4x, /"cpu4xDomain" is "thread" but the calibration's thread ratio is outside/],
      ['wall', loop(40, 30), thread4x, /"cpu4xDomain" is "wall" but the calibration's wall ratio is outside/],
      ['wall', loop(10, 89.9), thread4x, /"cpu4xDomain" is "wall" but the calibration's wall ratio is outside/],
      ['wall', loop(10, 150.1), thread4x, /"cpu4xDomain" is "wall" but the calibration's wall ratio is outside/],
      ['not scaled', loop(40, 30), {}, /"cpu4xDomain" is "not scaled" but the calibration scales in thread time/],
      ['not scaled', loop(10, 120), {}, /"cpu4xDomain" is "not scaled" but the calibration scales in wall time/],
      ['not scaled', loop(40, 120), {}, /"cpu4xDomain" is "not scaled" but the calibration scales in thread and wall time/],
    ]) {
      expect(declared(domain, loop(10, 30), x4, more), `${domain} ${JSON.stringify(x4)}`).toThrow(pattern);
    }
    // A loop that read 0 at x1 scales in no domain.
    expect(declared('not scaled', loop(0, 0), loop(40, 120))).not.toThrow();
    expect(declared('thread', loop(0, 30), loop(40, 120), thread4x)).toThrow(/"cpu4xDomain" is "thread" but/);
    // Without a calibration, or without a domain, there is nothing to compare.
    expect(() => checkOne(withExtra({}, { cpu4xDomain: 'wall', ...thread4x }))).not.toThrow();
    expect(() => checkOne(withExtra({ calibration: { x1: loop(10, 30), x4: loop(10, 30) } }))).not.toThrow();
    // The command line refuses it as invalid input, in check and in propose.
    const dir = mkdtempSync(join(tmpdir(), 'perf-domain-'));
    try {
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line() })));
      const file = join(dir, 'r.json');
      writeFileSync(file, JSON.stringify({ environment: runEnv(true), gestures: { g: withExtra({ calibration: { x1: loop(10, 30), x4: loop(10, 30) } }, { cpu4xDomain: 'thread', ...thread4x }) } }));
      for (const args of [['check', '--results', file, '--budget', budget], ['propose', '--results', file, '--budget', budget, '--out', join(dir, 'p.json')]]) {
        const r = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
        expect(r.status, args[0]).toBe(2);
        expect(r.stderr, args[0]).toContain('"cpu4xDomain" is "thread" but the calibration\'s thread ratio is outside [3, 5]');
      }
      expect(existsSync(join(dir, 'p.json'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an empty PERF_IMAGE, a digest followed by more text and a blank CPU or Chromium are not a run environment', () => {
    const machine = (inContainer) => ({ cpuinfo: () => 'model name\t: Test CPU\n', cores: () => 4, inContainer: () => inContainer });
    // An empty PERF_IMAGE is not given: "unknown" inside a container, "not in a container" outside, and the file is valid.
    expect(environment({ PERF_IMAGE: '' }, '140', machine(true)).image).toBe('unknown');
    expect(environment({ PERF_IMAGE: '' }, '140', machine(false)).image).toBe(NOT_IN_CONTAINER);
    expect(() => validateResults({ environment: environment({ PERF_IMAGE: '' }, '140', machine(true)), gestures: {} })).not.toThrow();
    // A CPU model line made only of blanks is not a model.
    expect(environment({}, '140', { ...machine(false), cpuinfo: () => 'model name\t:   \n' }).cpu).toBe('unknown');
    const good = runEnv(true);
    const digest = `mcr.microsoft.com/playwright:v1.64.1-noble@sha256:${'a'.repeat(64)}`;
    expect(() => validateResults({ environment: { ...good, image: digest }, gestures: {} })).not.toThrow();
    for (const [change, pattern] of [
      [{ image: `${digest}a` }, /"image" must be an image pinned by digest/],
      [{ image: `${digest} (local)` }, /"image" must be an image pinned by digest/],
      [{ image: `${digest}\n` }, /"image" must be an image pinned by digest/],
      [{ cpu: '   ' }, /"cpu" must be the CPU model/],
      [{ chromium: ' \t' }, /"chromium" must be the browser version/],
    ]) {
      expect(() => validateResults({ environment: { ...good, ...change }, gestures: {} }), JSON.stringify(change)).toThrow(pattern);
    }
  });

  it('results stamped as the CI job without a complete environment are refused by check and propose', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perf-ci-env-'));
    try {
      const budget = join(dir, 'b.json');
      writeFileSync(budget, JSON.stringify(budgetOf({ g: line(100, 100, 900, false) })));
      const full = runEnv(true);
      const partial = [
        [{ ci: true }, /environment: "cpu" must be the CPU model/],
        [{ ci: true, cpu: full.cpu, cores: full.cores, chromium: full.chromium }, /environment: "image" must be an image pinned by digest/],
        [{ ci: true, cpu: full.cpu, cores: full.cores, image: full.image }, /environment: "chromium" must be the browser version/],
        [{ ci: true, cpu: full.cpu, image: full.image, chromium: full.chromium }, /environment: "cores" must be a positive integer/],
      ];
      const out = join(dir, 'p.json');
      for (const [environment, pattern] of partial) {
        const file = join(dir, 'r.json');
        writeFileSync(file, JSON.stringify({ environment, gestures: { g: result(90, [90, 90], [500, 500, 500, 500, 500]) } }));
        for (const args of [['check', '--results', file, '--budget', budget], ['propose', '--results', file, '--budget', budget, '--out', out]]) {
          const r = spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
          expect(r.status, `${args[0]} ${JSON.stringify(environment)}`).toBe(2);
          expect(r.stderr, `${args[0]} ${JSON.stringify(environment)}`).toMatch(pattern);
        }
        // The times of a half-known machine never become a threshold.
        expect(existsSync(out)).toBe(false);
      }
      // The complete stamp passes both.
      const file = join(dir, 'ok.json');
      writeFileSync(file, JSON.stringify({ environment: full, gestures: { g: result(90, [90, 90], [500, 500, 500, 500, 500]) } }));
      expect(run(['check', '--results', file, '--budget', budget], {}).code).toBe(0);
      expect(run(['propose', '--results', file, '--budget', budget, '--out', out]).code).toBe(0);
      expect(JSON.parse(readFileSync(out, 'utf8')).gestures.g.time).toEqual({ threshold: 650 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// #1112, part 0d: the verdict file of `check` and the trace run that reads it.
describe('the verdict file and the trace run', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'perf-verdict-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name, value) => {
    const path = join(dir, name);
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    return path;
  };
  const ten = (ms) => ({ samples: [ms, ms, ms, ms, ms], samplesSecond: [ms, ms, ms, ms, ms] });

  // Every kind of outcome, in budget order. Only `counter-only` and `both` are over budget.
  const BUDGET = budgetOf({
    fine: line(100, 100),
    'at-limit': line(100, 100),
    'counter-only': line(100, 100),
    both: line(100, 500),
    'non-deterministic': line(100, 100),
    'not-attached': line(100, 100),
    'second-series': line(100, 100),
    'time-passes-on-ten': line(100, 100),
    'not-measured': line(100, 100),
  });
  const RESULTS = {
    gestures: {
      fine: result(100),
      'at-limit': result(110, [110, 110]),
      // A counter over budget with a time well under its threshold: traced (the trace shows what renders).
      'counter-only': result(150, [100, 100], [10, 10, 10, 10, 10]),
      // A counter and a time over: the overrun is the larger ratio (nodes 1000 / 510, time 300 / 200).
      both: result(100, [1000, 1000], undefined, ten(300)),
      'non-deterministic': result([300, 301]),
      'not-attached': result(0, [0, 0]),
      'second-series': result(100, [100, 100], [300, 300, 300, 300, 300]),
      'time-passes-on-ten': result(100, [100, 100], [300, 300, 300, 10, 10], { samplesSecond: [10, 10, 10, 10, 10] }),
      'no-budget-line': result(900),
    },
  };

  it('the verdict file lists the gestures over budget and only those', () => {
    const verdict = join(dir, 'verdict.json');
    const outcome = run(['check', '--results', write('results.json', RESULTS), '--budget', write('budget.json', BUDGET), '--verdict', verdict], {});
    expect(outcome.code).toBe(1);
    expect(JSON.parse(readFileSync(verdict, 'utf8'))).toEqual({
      version: 1,
      ok: false,
      overBudget: [
        { gesture: 'counter-only', lines: ['components'], overrun: 150 / 110 },
        { gesture: 'both', lines: ['nodes', 'time'], overrun: 1000 / 510 },
      ],
    });
    // A time over its threshold on the median of ten, alone, enters the list with its ratio.
    const timeOnly = join(dir, 'time.json');
    run(['check', '--results', write('r-time.json', { gestures: { t: result(100, [100, 100], undefined, ten(250)) } }), '--budget', write('b-time.json', budgetOf({ t: line() })), '--verdict', timeOnly], {});
    expect(JSON.parse(readFileSync(timeOnly, 'utf8')).overBudget).toEqual([{ gesture: 't', lines: ['time'], overrun: 250 / 200 }]);
    // Nothing over budget: the file is written, with an empty list (and a failed check still says so).
    const green = join(dir, 'green.json');
    expect(run(['check', '--results', write('r-ok.json', { gestures: { fine: result(100) } }), '--budget', write('b-ok.json', budgetOf({ fine: line() })), '--verdict', green], {}).code).toBe(0);
    expect(JSON.parse(readFileSync(green, 'utf8'))).toEqual({ version: 1, ok: true, overBudget: [] });
    const redNotOver = join(dir, 'red.json');
    run(['check', '--results', write('r-nd.json', { gestures: { g: result([1, 2]) } }), '--budget', write('b-nd.json', budgetOf({ g: line() })), '--verdict', redNotOver], {});
    expect(JSON.parse(readFileSync(redNotOver, 'utf8'))).toEqual({ version: 1, ok: false, overBudget: [] });
    // Invalid input (exit code 2): no verdict file.
    const invalid = join(dir, 'invalid.json');
    const cli = spawnSync(process.execPath, [SCRIPT, 'check', '--results', write('bad.json', '{nope'), '--budget', write('b-bad.json', BUDGET), '--verdict', invalid], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
    expect(cli.status).toBe(2);
    expect(existsSync(invalid)).toBe(false);
    // An option of check only.
    expect(() => run(['summary', '--results', write('r2.json', RESULTS), '--budget', write('b2.json', BUDGET), '--verdict', join(dir, 'v.json')], {})).toThrow(PerfInputError);
    expect(existsSync(join(dir, 'v.json'))).toBe(false);
  });

  it('the verdict option changes neither the exit code nor the summary', () => {
    const cases = [
      [RESULTS, BUDGET],
      [{ gestures: { fine: result(100) } }, budgetOf({ fine: line() })],
      [{ gestures: { g: result([1, 2]) } }, budgetOf({ g: line() })],
    ];
    for (const [i, [results, budget]] of cases.entries()) {
      const args = ['check', '--results', write(`r${i}.json`, results), '--budget', write(`b${i}.json`, budget), '--base', write(`base${i}.json`, budget)];
      const plain = join(dir, `plain${i}.md`);
      const withVerdict = join(dir, `verdict${i}.md`);
      const a = run(args, { GITHUB_STEP_SUMMARY: plain });
      const b = run([...args, '--verdict', join(dir, `v${i}.json`)], { GITHUB_STEP_SUMMARY: withVerdict });
      expect(b).toEqual(a);
      expect(readFileSync(withVerdict, 'utf8')).toBe(readFileSync(plain, 'utf8'));
      // The CLI too: same exit code, same console output.
      const cli = (extra) => spawnSync(process.execPath, [SCRIPT, ...args, ...extra], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
      const [c, d] = [cli([]), cli(['--verdict', join(dir, `cli${i}.json`)])];
      expect([d.status, d.stdout, d.stderr]).toEqual([c.status, c.stdout, c.stderr]);
    }
  });

  const loadConfig = async (env) => {
    const saved = { ...process.env };
    Object.assign(process.env, env);
    try {
      vi.resetModules();
      return (await import('../playwright.config.ts')).default;
    } finally {
      for (const key of Object.keys(env)) if (saved[key] === undefined) delete process.env[key];
      Object.assign(process.env, saved);
    }
  };
  const listTests = (env, extra = []) => {
    const r = spawnSync('npx', ['playwright', 'test', '--list', '--reporter=json', ...extra], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, E2E_BLOB: '', ...env },
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.status !== 0) throw new Error(r.stderr);
    return collectTests(JSON.parse(r.stdout));
  };

  it('the measuring run never traces and the trace project is in no other run', async () => {
    const config = await loadConfig({ E2E_EXCLUDE_VISUAL: '' });
    const perf = config.projects.find((p) => p.name === 'perf');
    const trace = config.projects.find((p) => p.name === 'perf-trace');
    // Its own project: no retries (a self-test passing on a retry would hide a broken diagnosis), one worker (one
    // recording per browser), nothing of Playwright's own in the page, a timeout for five capped gestures.
    expect(trace).toMatchObject({ testDir: './e2e/perf-trace', retries: 0, workers: 1, fullyParallel: false });
    expect(trace.timeout).toBeGreaterThanOrEqual(TRACE_LIMIT * GESTURE_CAP_MS);
    // The page of the measure: the same object, not a copy.
    expect(trace.use).toBe(perf.use);
    expect(trace.use).toMatchObject({ trace: 'off', video: 'off', screenshot: 'off' });
    // No other project reaches e2e/perf-trace/, by its file path.
    for (const p of config.projects.filter((x) => x.name !== 'perf-trace')) {
      const ignored = (p.testDir !== undefined && p.testDir !== './e2e') || (p.testIgnore instanceof RegExp && p.testIgnore.test('perf-trace/trace.spec.ts'));
      expect(ignored, p.name).toBe(true);
    }
    expect((await loadConfig({ E2E_EXCLUDE_VISUAL: '1' })).projects.map((p) => p.name)).not.toContain('perf-trace');
    // No file of the measure calls the tracing API.
    for (const file of ['e2e/perf/gestures.spec.ts', 'e2e/perf/gestures.ts', 'e2e/perf/harness.spec.ts', 'e2e/helpers/perf.ts']) {
      expect(readFileSync(join(ROOT, file), 'utf8'), file).not.toMatch(/startTracing|stopTracing/);
    }
    // The list of test:e2e and of the shard plan (the env of scripts/e2e-shard.mjs): no test whose file is under
    // e2e/perf-trace/, whatever its project.
    const listed = listTests({ E2E_EXCLUDE_VISUAL: '1' });
    expect(listed.length).toBeGreaterThan(100);
    expect(listed.filter((t) => t.file.startsWith('perf-trace/') || t.project === 'perf-trace')).toEqual([]);
    // Not vacuous: the trace project lists its specs, and only them.
    const traced = listTests({}, ['--project=perf-trace']);
    expect(traced.length).toBeGreaterThanOrEqual(5);
    expect(traced.every((t) => t.project === 'perf-trace' && t.file.startsWith('perf-trace/'))).toBe(true);
  }, 120_000);

  it('perf:trace goes through the machine queue and runs the trace project in the pinned image', () => {
    const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts;
    expect(scripts['perf:trace']).toBe('scripts/heavy.sh --class e2e node scripts/perf-run.mjs trace');
    const args = perfDockerArgs({ image: 'img', cwd: '/w', uid: 1, gid: 2, commit: 'abc', name: 'n', ...traceRun(['list-200-full', 'list-20-simple']) });
    expect(args).toEqual(expect.arrayContaining([`PLAYWRIGHT_PORT=${PERF_PORT}`, 'VISUAL_PREBUILT=1', 'PERF_TRACE_GESTURES=list-200-full,list-20-simple', '--project=perf-trace', '--workers=1']));
    expect(args).not.toContain('--project=perf');
    expect(args.slice(0, 3)).toEqual(['run', '--rm', '--init']);
    expect(localDockerArgs('c', 'n', traceRun(['g']))).toContain(playwrightImage(installedPlaywrightVersion()));
    // The measure is unchanged.
    expect(perfDockerArgs({ image: 'img', cwd: '/w', commit: 'abc', name: 'n' })).toContain('--project=perf');
    // The gesture names are the budget lines; an unknown one fails with the list of known names, before any build.
    const known = Object.keys(JSON.parse(readFileSync(join(ROOT, 'perf-budget.json'), 'utf8')).gestures);
    expect(traceGestures('list-200-full, list-20-simple')).toEqual(['list-200-full', 'list-20-simple']);
    expect(() => traceGestures('list-200-full,nope')).toThrow(`unknown gesture nope. Known gestures: ${known.join(', ')}`);
    expect(() => traceGestures('')).toThrow(/Usage: npm run perf:trace/);
    const r = spawnSync(process.execPath, [join(ROOT, 'scripts/perf-run.mjs'), 'trace', 'nope'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('Known gestures: list-20-simple');
    // Built and stamped like test:perf: the same code path, only the docker arguments differ.
    const source = readFileSync(join(ROOT, 'scripts/perf-run.mjs'), 'utf8');
    expect(source.match(/'build-storybook'/g)).toHaveLength(1);
    expect(source).toMatch(/localDockerArgs\(commit, name, trace \? traceRun\(names\) : \{\}\)/);
  });

  it('the README names the trace artefact and how to open it', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const perf = readme.slice(readme.indexOf('Performance: the `perf` CI job'));
    expect(perf).toMatch(/`perf-traces-\*` artefact/);
    expect(perf).toMatch(/Chrome DevTools, Performance panel, "Load profile"/);
    expect(perf).toMatch(/inflated by the\s+recording/);
    expect(perf).toMatch(/npm run perf:trace -- <gesture>/);
  });
});

// #1112, part 0e: the browser console of the measured pages.
describe('browser console', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  const entry = (type, phase, text, count = 1) => ({ type, phase, text, count });
  const logOf = (entries, omitted = 0) => ({ entries, omitted });
  const withConsole = (log, res = result(100)) => ({ ...res, console: log });
  const section = (summary) => summary.split('### Browser console')[1]?.split('### Failures')[0] ?? '';
  const PAGE_ERROR = 'TypeError: Cannot read properties of undefined (reading \'rows\')';
  const REACT_ERROR = `${REACT_PRODUCTION_ERROR}418; visit https://react.dev/errors/418 for the full message`;
  const RO_LOOP = 'Error: ResizeObserver loop completed with undelivered notifications.';

  it('the console entries of the results are validated', () => {
    const valid = (log) => validateResults({ gestures: { g: withConsole(log) } });
    const invalid = (log, message) => expect(() => valid(log), message).toThrow(PerfInputError);
    expect(() => valid(logOf([entry('error', 'load', 'a', 1), entry('warning', 'gesture', '', 7), entry('pageerror', 'gesture', 'b', 2)]))).not.toThrow();
    expect(() => valid(logOf([], 3))).not.toThrow();
    // A results file without `console` is valid (a run before part 0e, or a gesture recorded without it).
    expect(() => validateResults({ gestures: { g: result(100) } })).not.toThrow();
    for (const type of ['log', 'info', 'Error', undefined]) invalid(logOf([entry(type, 'load', 'a')]), `type ${type}`);
    for (const phase of ['measure', 'Load', undefined]) invalid(logOf([entry('error', phase, 'a')]), `phase ${phase}`);
    for (const text of [undefined, 42, null]) invalid(logOf([entry('error', 'load', text)]), `text ${text}`);
    for (const count of [0, -1, 1.5, '2', undefined]) invalid(logOf([{ type: 'error', phase: 'load', text: 'a', count }]), `count ${count}`);
    for (const omitted of [-1, 1.5, '0', undefined]) invalid({ entries: [], omitted }, `omitted ${omitted}`);
    invalid({ omitted: 0 }, 'no entries');
    // A `console` that is present is an object, whatever its value: null, 0, false or "" is not "not recorded".
    for (const value of [null, 0, false, '']) invalid(value, `console ${JSON.stringify(value)}`);
    invalid([], 'an array');
    invalid(logOf([null]), 'a null entry');
    expect(() => valid(logOf([entry('error', 'load', 'a', 1)], 0))).not.toThrow();
    expect(() => valid(logOf([entry('error', 'load', 'a', 1)]))).not.toThrow();
    expect(() => valid(logOf([entry('error', 'gesture', 'x', 0)]))).toThrow('a console entry\'s "count" must be a positive integer, got 0');
    expect(() => valid(logOf([entry('log', 'gesture', 'x')]))).toThrow('a console entry\'s "type" must be error, warning, pageerror, got "log"');
    // The summary of a file without `console` says so.
    const summary = renderSummary(checkOne(result(100)));
    expect(section(summary).trim()).toBe('Console not recorded.');
    // Nor does a results file without any gesture: no console was recorded.
    expect(section(renderSummary(checkResults({ gestures: {} }, budgetOf({})))).trim()).toBe('Console not recorded.');
  });

  it('a page error or a React production error fails the gesture', () => {
    // Counters and times within budget: only the console entry fails the gesture, in either phase.
    const cases = [
      [entry('pageerror', 'gesture', PAGE_ERROR, 3), `g: page error during the measure (gesture): ${PAGE_ERROR}`],
      [entry('pageerror', 'load', PAGE_ERROR), `g: page error during the measure (load): ${PAGE_ERROR}`],
      [entry('error', 'load', REACT_ERROR), `g: page error during the measure (load): ${REACT_ERROR}`],
      [entry('error', 'gesture', `Uncaught Error: ${REACT_ERROR}`), `g: page error during the measure (gesture): Uncaught Error: ${REACT_ERROR}`],
    ];
    for (const [e, message] of cases) {
      const report = checkOne(withConsole(logOf([entry('warning', 'load', 'w'), e])));
      expect(report.ok, message).toBe(false);
      expect(report.failures).toEqual([message]);
      expect(report.rows[0].verdict).toBe('FAIL');
      // A page error is not a cost: the gesture is not over budget, so the diagnosis does not trace it.
      expect(report.overBudget).toEqual([]);
    }
    expect(['pageerror', 'error'].map((type) => blocksGesture(entry(type, 'load', REACT_ERROR)))).toEqual([true, true]);
    // The React pattern on a warning, or without its "#", does not block.
    expect(checkOne(withConsole(logOf([entry('warning', 'gesture', REACT_ERROR)]))).ok).toBe(true);
    expect(checkOne(withConsole(logOf([entry('error', 'gesture', 'Minified React error 418')]))).ok).toBe(true);
    // A line break in the text stays on one line in the failure.
    const multi = checkOne(withConsole(logOf([entry('pageerror', 'gesture', 'Error: first\n    at second\r\nthird')])));
    expect(multi.failures).toEqual(['g: page error during the measure (gesture): Error: first at second third']);
    // On top of a counter over its limit: both failures, and the gesture is over budget for the counter only.
    const both = checkOne(withConsole(logOf([entry('pageerror', 'gesture', PAGE_ERROR)]), result(500)));
    expect(both.failures).toEqual([expect.stringContaining('g: components: measured 500 is above the limit 110'), `g: page error during the measure (gesture): ${PAGE_ERROR}`]);
    expect(both.overBudget).toEqual([{ gesture: 'g', lines: ['components'], overrun: 500 / 110 }]);
    // With a time that asks for a second series, the verdict is FAIL (not "second series").
    const second = checkOne(withConsole(logOf([entry('pageerror', 'load', PAGE_ERROR)]), result(100, [100, 100], [300, 300, 300, 300, 300])));
    expect(second.rows[0].verdict).toBe('FAIL');
    // A gesture without a budget line fails on its page error too.
    const unbudgeted = checkResults({ gestures: { g: withConsole(logOf([entry('pageerror', 'gesture', PAGE_ERROR)])) } }, budgetOf({}));
    expect(unbudgeted.failures).toContain(`g: page error during the measure (gesture): ${PAGE_ERROR}`);
    // The command line prints the same failure (npm run perf:check).
    const dir = mkdtempSync(join(tmpdir(), 'perf-console-'));
    try {
      writeFileSync(join(dir, 'r.json'), JSON.stringify({ gestures: { 'list-20-simple': withConsole(logOf([entry('pageerror', 'gesture', PAGE_ERROR)])) } }));
      writeFileSync(join(dir, 'b.json'), JSON.stringify(budgetOf({ 'list-20-simple': line() })));
      const out = run(['check', '--results', join(dir, 'r.json'), '--budget', join(dir, 'b.json')], {});
      expect(out.code).toBe(1);
      expect(out.err).toEqual([`FAIL list-20-simple: page error during the measure (gesture): ${PAGE_ERROR}`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('other console errors and warnings are reported, never blocking', () => {
    const log = logOf([
      entry('error', 'load', 'Failed to load resource: the server responded with a status of 404 (Not Found)', 11),
      entry('warning', 'load', 'Storybook preview: a warning', 3),
      entry('error', 'gesture', 'Some | piped\nerror <b>&</b>', 2),
    ]);
    const report = checkResults({ gestures: { a: withConsole(log), b: withConsole(logOf([])) } }, budgetOf({ a: line(), b: line() }));
    expect(report.ok).toBe(true);
    expect(report.failures).toEqual([]);
    const summary = renderSummary(report, compareBudgets(budgetOf({ a: line(), b: line() }), budgetOf({ a: line(), b: line() })));
    // The section comes after the raised and lowered lines.
    expect(summary.indexOf('### Browser console')).toBeGreaterThan(summary.indexOf('### Lowered budget lines'));
    expect(section(summary).trim().split('\n')).toEqual([
      '| Gesture | Type | Phase | Count | Blocking | Text |',
      '| --- | --- | --- | --- | --- | --- |',
      '| a | error | load | 11 | no | Failed to load resource: the server responded with a status of 404 (Not Found) |',
      '| a | warning | load | 3 | no | Storybook preview: a warning |',
      '| a | error | gesture | 2 | no | Some \\| piped<br>error &lt;b&gt;&amp;&lt;/b&gt; |',
    ]);
    // Every gesture recorded and empty: one line.
    expect(section(renderSummary(checkOne(withConsole(logOf([]))))).trim()).toBe('No console entry.');
    // Groups left out and gestures without a recorded console are named.
    const mixed = checkResults({ gestures: { a: withConsole(logOf([entry('warning', 'gesture', 'w')], 4)), b: result(100) } }, budgetOf({ a: line(), b: line() }));
    const lines = section(renderSummary(mixed));
    expect(lines).toContain('| a | warning | gesture | 1 | no | w |');
    expect(lines).toContain(`- a: 4 more groups left out (at most ${CONSOLE_GROUP_LIMIT} per gesture)`);
    expect(lines).toContain('Console not recorded: b.');
    expect(lines).not.toContain('- b:');
    // Exactly one group left out (21 groups) is named too.
    expect(section(renderSummary(checkOne(withConsole(logOf([entry('warning', 'gesture', 'w')], 1)))))).toContain(
      `- g: 1 more groups left out (at most ${CONSOLE_GROUP_LIMIT} per gesture)`,
    );
  });

  it('a ResizeObserver loop notification is reported, not blocking', () => {
    for (const text of [RO_LOOP, 'ResizeObserver loop limit exceeded']) {
      const report = checkOne(withConsole(logOf([entry('pageerror', 'gesture', text, 2)])));
      expect(report.ok, text).toBe(true);
      expect(section(renderSummary(report))).toContain(`| g | pageerror | gesture | 2 | no | ${text} |`);
    }
    // Only Chromium's notification: another page error that names a ResizeObserver blocks.
    expect(blocksGesture(entry('pageerror', 'gesture', 'TypeError: ResizeObserver callback failed'))).toBe(true);
    expect(blocksGesture(entry('pageerror', 'gesture', 'Error: ResizeObserver loop in my code'))).toBe(true);
    expect(RESIZE_OBSERVER_LOOP.test(RO_LOOP)).toBe(true);
  });

  it('an exception the Playwright clock reports from a timer callback is a page error', () => {
    // Where the clock of the fixed date calls console.error(thrown) when a timer callback throws (Playwright 1.64.1;
    // pinned by e2e/perf/harness.spec.ts), and the text that call delivers: the stack of an Error, or the value.
    expect(CLOCK_CONSOLE_CALL).toEqual({ url: '', lineNumber: 167, columnNumber: 82 });
    const clock = { ...CLOCK_CONSOLE_CALL };
    const bundle = { url: 'http://localhost:6007/assets/PerfFixtures.stories-x.js', lineNumber: 0, columnNumber: 58 };
    const stack = (head, frames) => [head, ...frames.map((f) => `    at ${f}`)].join('\n');
    const clockFrames = ['http://localhost:6007/assets/PerfFixtures.stories-x.js:1:2345', 'ClockController._callFirstTimer (<anonymous>:285:20)', 'ClockController._runTo (<anonymous>:120:33)'];
    const thrown = 'Error: Perf proof: thrown after the rows render';
    const recorded = entry('error', 'gesture', stack(thrown, clockFrames), 2);
    expect(fromClockTimer(recorded, clock)).toEqual(entry('pageerror', 'gesture', thrown, 2));
    // The reclassification is what fails the gesture: the console error alone is not blocking.
    expect([blocksGesture(recorded), blocksGesture(fromClockTimer(recorded, clock))]).toEqual([false, true]);
    const report = checkOne(withConsole(logOf([fromClockTimer(recorded, clock)])));
    expect(report.failures).toEqual([`g: page error during the measure (gesture): ${thrown}`]);
    // From the clock's call, whatever the text: an error created outside the timer and rethrown in it, or thrown deep
    // below the callback (no clock frame in either stack), a thrown string or object (no stack: the text as it came, a
    // line of it that looks like a frame included), a text of frames only; the head keeps every line of a message,
    // even a line that starts with "at" but is not indented as a frame; Windows line breaks are line breaks.
    const deep = Array.from({ length: 10 }, (_, i) => `throwDeep (http://localhost:6007/a.js:1:${i + 1})`);
    const fromClock = [
      [stack('Error: rethrown', ['onOpen (http://localhost:6007/a.js:1:1)', 'HTMLButtonElement.dispatch (a.js:2:2)']), 'Error: rethrown'],
      [stack('Error: deep', deep), 'Error: deep'],
      ['Perf proof: a thrown string', 'Perf proof: a thrown string'],
      ['{code: 42}', '{code: 42}'],
      ['    at only (a.js:1:1)\n    at frames (a.js:2:2)', '    at only (a.js:1:1)\n    at frames (a.js:2:2)'],
      [stack('TypeError: one\nlooked at two', clockFrames), 'TypeError: one\nlooked at two'],
      [stack('Error: x\nat home', clockFrames), 'Error: x\nat home'],
      [stack('Error: crlf', clockFrames).replace(/\n/g, '\r\n'), 'Error: crlf'],
    ];
    for (const [text, head] of fromClock) expect(fromClockTimer(entry('error', 'load', text), clock), text).toEqual(entry('pageerror', 'load', head));
    // Unchanged: a call from anywhere else. The page logging a caught error from inside a timer (its stack runs through
    // the clock), a script without a URL at another line or column (eval, new Function, an init script), the clock's
    // line and column in a script with a URL, a warning from the clock's call, and a page error.
    const elsewhere = [
      [entry('error', 'gesture', stack(thrown, clockFrames)), bundle],
      [entry('error', 'gesture', stack(thrown, clockFrames)), { url: '', lineNumber: 0, columnNumber: 8 }],
      [entry('error', 'gesture', stack(thrown, clockFrames)), { url: '', lineNumber: 1, columnNumber: 82 }],
      [entry('error', 'gesture', stack(thrown, clockFrames)), { url: '', lineNumber: 167, columnNumber: 54 }],
      [entry('error', 'gesture', stack(thrown, clockFrames)), { url: '', lineNumber: 168, columnNumber: 82 }],
      [entry('error', 'gesture', stack(thrown, clockFrames)), { url: '', lineNumber: 167, columnNumber: 83 }],
      [entry('error', 'gesture', stack(thrown, clockFrames)), { ...bundle, lineNumber: 167, columnNumber: 82 }],
      [entry('error', 'gesture', 'Perf proof: a logged string'), bundle],
      [entry('warning', 'gesture', stack(thrown, clockFrames)), clock],
      [entry('pageerror', 'gesture', thrown), clock],
    ];
    for (const [e, at] of elsewhere) expect(fromClockTimer(e, at), `${e.type} at ${JSON.stringify(at)}`).toEqual(e);
  });

  it('the console of a gesture that was not measured is still in the summary', () => {
    // The harness records a failed measure with its console only (e2e/perf/gestures.spec.ts).
    const report = checkOne({ console: logOf([entry('pageerror', 'gesture', PAGE_ERROR), entry('warning', 'load', 'w', 5)]) });
    expect(report.failures).toEqual([
      'g: components: counter not measured',
      'g: nodes: counter not measured',
      'g: time: not measured',
      `g: page error during the measure (gesture): ${PAGE_ERROR}`,
    ]);
    expect(report.overBudget).toEqual([]);
    const summary = renderSummary(report);
    expect(section(summary)).toContain(`| g | pageerror | gesture | 1 | yes | ${PAGE_ERROR.replace(/\|/g, '\\|')} |`);
    expect(section(summary)).toContain('| g | warning | load | 5 | no | w |');
    expect(summary.split('### Failures')[1]).toContain('- g: time: not measured');
    // The section sits between the budget lines and the failures.
    expect(summary.indexOf('### Browser console')).toBeLessThan(summary.indexOf('### Failures'));
  });

  it('console entries are grouped by type, phase and text, bounded, the blocking ones first', () => {
    const raw = (type, phase, text) => ({ type, phase, text });
    // Distinct counts per group, in the order they first came; type and phase split a text.
    const grouped = groupConsole([
      raw('warning', 'load', 'w'),
      raw('error', 'gesture', 'e'),
      raw('warning', 'load', 'w'),
      raw('error', 'load', 'e'),
      raw('warning', 'load', 'w'),
      raw('warning', 'gesture', 'e'),
      raw('error', 'gesture', 'e'),
    ]);
    expect(grouped).toEqual({ entries: [entry('warning', 'load', 'w', 3), entry('error', 'gesture', 'e', 2), entry('error', 'load', 'e', 1), entry('warning', 'gesture', 'e', 1)], omitted: 0 });
    // Text: exactly CONSOLE_TEXT_LIMIT characters kept whole, one more cut; two texts equal up to the limit are one group.
    expect(CONSOLE_TEXT_LIMIT).toBe(500);
    const at = 'a'.repeat(499) + 'b';
    const over = `${at}c`;
    expect(groupConsole([raw('error', 'load', at)]).entries[0].text).toBe(at);
    expect(groupConsole([raw('error', 'load', over), raw('error', 'load', `${at}d`)]).entries).toEqual([entry('error', 'load', at, 2)]);
    // A character outside the BMP is never split in half by the cut.
    expect(groupConsole([raw('error', 'load', `${'a'.repeat(499)}😀z`)]).entries[0].text).toBe(`${'a'.repeat(499)}😀`);
    // Groups: exactly CONSOLE_GROUP_LIMIT kept with none left out; one more is counted as left out.
    expect(CONSOLE_GROUP_LIMIT).toBe(20);
    const many = (n) => Array.from({ length: n }, (_, i) => raw('warning', 'load', `w${i}`));
    expect(groupConsole(many(20))).toEqual({ entries: many(20).map((r) => ({ ...r, count: 1 })), omitted: 0 });
    const capped = groupConsole([...many(21), ...many(21)]);
    expect(capped.entries.map((e) => [e.text, e.count])).toEqual(many(20).map((r) => [r.text, 2]));
    expect(capped.omitted).toBe(1);
    // A blocking entry that came last is kept ahead of the others, so the bound never hides it from the check.
    const late = groupConsole([...many(25), raw('error', 'gesture', 'not blocking'), raw('pageerror', 'gesture', PAGE_ERROR), raw('error', 'load', REACT_ERROR)]);
    expect(late.entries.slice(0, 2)).toEqual([entry('pageerror', 'gesture', PAGE_ERROR), entry('error', 'load', REACT_ERROR)]);
    expect(late.entries.slice(2).map((e) => e.text)).toEqual(many(18).map((r) => r.text));
    expect(late.omitted).toBe(8);
    expect(checkOne(withConsole(late)).failures).toHaveLength(2);
    expect(groupConsole([])).toEqual({ entries: [], omitted: 0 });
  });

  it("the README states the console rule of the script", () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const perf = readme.slice(readme.indexOf('Performance: the `perf` CI job'), readme.indexOf('## ', readme.indexOf('Performance: the `perf` CI job')));
    expect(perf).toContain('"Browser console" section');
    expect(perf).toContain(`"${REACT_PRODUCTION_ERROR}"`);
    expect(perf).toContain('"ResizeObserver loop"');
    for (const type of CONSOLE_TYPES) expect(perf).toContain(`\`${type}\``);
    for (const phase of CONSOLE_PHASES) expect(perf).toContain(`\`${phase}\``);
    expect(perf).toContain(`text cut at ${CONSOLE_TEXT_LIMIT} characters, at most ${CONSOLE_GROUP_LIMIT} groups per gesture`);
    expect(perf).toMatch(/fails the gesture in either phase/);
    expect(perf).toMatch(/every other entry is listed and never fails/);
    expect(perf).toMatch(/An exception thrown in\s+a timer callback is a `pageerror` too/);
  });
});

// #1112, part 6b: DOM nodes and class bytes per data row of the list gestures, budgeted as exact counters.
describe('per-row counters', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  const rowLine = (nodesPerRow, classBytesPerRow) => ({
    counters: { components: 100, nodes: 100, nodesPerRow, classBytesPerRow },
    time: { threshold: 200, fixed: true },
  });
  const rowResult = (nodesPerRow, classBytesPerRow) => ({
    counters: { components: [100, 100], nodes: [100, 100], nodesPerRow: [nodesPerRow, nodesPerRow], classBytesPerRow: [classBytesPerRow, classBytesPerRow] },
    samples: [10, 10, 10, 10, 10],
  });
  const checkRows = (res, bud) => checkResults({ gestures: { 'list-200-full': res } }, budgetOf({ 'list-200-full': bud }));

  it('are the two optional counters of a line, next to the required ones', () => {
    expect(ROW_COUNTERS).toEqual(['nodesPerRow', 'classBytesPerRow']);
    expect(() => validateBudget(budgetOf({ g: rowLine(38, 2931) }))).not.toThrow();
    expect(() => validateBudget(budgetOf({ g: line() }))).not.toThrow();
    expect(() => validateBudget(budgetOf({ g: { ...line(), counters: { components: 1, nodes: 1, cellsPerRow: 4 } } }))).toThrow(/unknown counter "cellsPerRow"/);
    expect(() => validateBudget(budgetOf({ g: rowLine(38, 2931.5) }))).toThrow(/counter "classBytesPerRow" must be a non-negative integer/);
    expect(() => validateBudget(budgetOf({ g: { counters: { nodesPerRow: 38, classBytesPerRow: 2931 }, time: { threshold: 200, fixed: true } } }))).toThrow(/counter "components" is missing/);
  });

  it('a per-row counter above budget + 1% (at least +10) fails and names the gesture and the counter; at or below it passes', () => {
    // classBytesPerRow 2,931: limit 2,960 (1%); nodesPerRow 38: limit 48 (the +10 floor).
    expect(limitFor(2931)).toBe(2960);
    expect(limitFor(38)).toBe(48);
    for (const bytes of [2900, 2931, 2960]) expect(checkRows(rowResult(38, bytes), rowLine(38, 2931)).ok, `${bytes}`).toBe(true);
    for (const nodes of [37, 38, 48]) expect(checkRows(rowResult(nodes, 2931), rowLine(38, 2931)).ok, `${nodes}`).toBe(true);
    const bytes = checkRows(rowResult(38, 2961), rowLine(38, 2931));
    expect(bytes.ok).toBe(false);
    expect(bytes.failures).toEqual(['list-200-full: classBytesPerRow: measured 2961 is above the limit 2960 (budget 2931)']);
    expect(bytes.overBudget).toEqual([{ gesture: 'list-200-full', lines: ['classBytesPerRow'], overrun: 2961 / 2960 }]);
    const nodes = checkRows(rowResult(49, 2931), rowLine(38, 2931));
    expect(nodes.failures).toEqual(['list-200-full: nodesPerRow: measured 49 is above the limit 48 (budget 38)']);
    expect(checkRows(rowResult(49, 2931), rowLine(38, 2931)).rows[0].counters.nodesPerRow).toEqual({ value: 49, budget: 38, limit: 48 });
  });

  it('the committed lines of the full list (#1112, part 6c): 3,353 class bytes and 38 nodes per row; one byte over the limit fails', () => {
    const committed = JSON.parse(readFileSync(join(ROOT, 'perf-budget.json'), 'utf8'));
    for (const name of ['list-20-full', 'list-50-full', 'list-200-full']) {
      const bud = committed.gestures[name];
      expect(bud.counters.classBytesPerRow, name).toBe(3353);
      expect(bud.counters.nodesPerRow, name).toBe(38);
      // Measured by the perf job after the change: 3,353 (limit 3,386). Below and at the limit pass; above it, the 3,738
      // of the first slice of this part and the 4,512 of main fail.
      expect(limitFor(3353)).toBe(3386);
      // The line also budgets the first frame (part 5a): the results carry it at its budget.
      const measured = (bytes) => {
        const res = rowResult(38, bytes);
        res.counters.firstFrame = [bud.counters.firstFrame, bud.counters.firstFrame];
        return res;
      };
      for (const bytes of [3300, 3353, 3386]) expect(checkRows(measured(bytes), bud).ok, `${name} ${bytes}`).toBe(true);
      for (const bytes of [3387, 3738, 4512]) expect(checkRows(measured(bytes), bud).failures, `${name} ${bytes}`).toEqual([`list-200-full: classBytesPerRow: measured ${bytes} is above the limit 3386 (budget 3353)`]);
    }
  });

  it('two different readings of a per-row counter fail as non-deterministic, a zero one as not attached', () => {
    const res = rowResult(38, 2931);
    res.counters.classBytesPerRow = [2931, 2932];
    expect(checkRows(res, rowLine(38, 2931)).failures).toEqual(['list-200-full: classBytesPerRow: non-deterministic counter, readings 2931, 2932']);
    expect(checkRows(rowResult(0, 2931), rowLine(38, 2931)).failures).toEqual(['list-200-full: nodesPerRow: measure not attached (read 0, budget 38)']);
  });

  it('a budgeted per-row counter that the results do not carry fails as not measured', () => {
    const res = rowResult(38, 2931);
    delete res.counters.nodesPerRow;
    expect(checkRows(res, rowLine(38, 2931)).failures).toEqual(['list-200-full: nodesPerRow: counter not measured']);
  });

  it('a measured per-row counter without a budget line fails; one the gesture does not measure needs none', () => {
    const r = checkRows(rowResult(38, 2931), { ...line(), counters: { components: 100, nodes: 100, nodesPerRow: 38 } });
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['list-200-full: classBytesPerRow: measured counter without a budget line (add it to perf-budget.json)']);
    // The symmetric case: a line with the class bytes but no node count.
    const noNodes = checkRows(rowResult(38, 2931), { ...line(), counters: { components: 100, nodes: 100, classBytesPerRow: 2931 } });
    expect(noNodes.ok).toBe(false);
    expect(noNodes.failures).toEqual(['list-200-full: nodesPerRow: measured counter without a budget line (add it to perf-budget.json)']);
    // A gesture without rows (a showcase gesture, say) reports no per-row counter and needs no line for one.
    expect(checkRows(result(100), line()).ok).toBe(true);
    // An unknown counter in the results is not ignored any more (#1112, part 5a): no line can budget it.
    const unknown = checkRows({ ...result(100), counters: { ...result(100).counters, cellsPerRow: [4, 4] } }, line());
    expect(unknown.failures).toEqual(['list-200-full: cellsPerRow: measured counter without a budget line (not a counter of the gate)']);
  });

  it('a per-row counter removed from a line is a raised line; a lowered one is a lowered line', () => {
    const base = budgetOf({ g: rowLine(38, 10528) });
    const removed = budgetOf({ g: { ...line(), counters: { components: 100, nodes: 100, nodesPerRow: 38 } } });
    expect(compareBudgets(base, removed).raised).toEqual([{ label: 'g classBytesPerRow', before: 10528, after: null }]);
    expect(compareBudgets(base, budgetOf({ g: rowLine(38, 2931) }))).toMatchObject({ raised: [], lowered: [{ label: 'g classBytesPerRow', before: 10528, after: 2931 }] });
    expect(compareBudgets(base, budgetOf({ g: rowLine(39, 10528) })).raised).toEqual([{ label: 'g nodesPerRow', before: 38, after: 39 }]);
    expect(renderSummary(checkResults({ gestures: {} }, budgetOf({})), compareBudgets(base, removed))).toContain('g classBytesPerRow: 10528 -> removed');
    // Adding a per-row counter to an existing line is neither: it only adds a check.
    expect(compareBudgets(budgetOf({ g: line() }), base)).toMatchObject({ raised: [], lowered: [] });
  });

  it('propose writes the per-row counters it measured and never raises one', () => {
    const { proposed, wouldRaise } = proposeBudget({ gestures: { g: rowResult(38, 2931) } }, budgetOf({ g: line() }));
    expect(proposed.gestures.g.counters).toEqual({ components: 100, nodes: 100, nodesPerRow: 38, classBytesPerRow: 2931 });
    expect(wouldRaise).toEqual([]);
    const raise = proposeBudget({ gestures: { g: rowResult(38, 3000) } }, budgetOf({ g: rowLine(38, 2931) }));
    expect(raise.proposed.gestures.g.counters.classBytesPerRow).toBe(2931);
    expect(raise.wouldRaise).toEqual([{ label: 'g classBytesPerRow', current: 2931, proposed: 3000 }]);
  });

  it('propose gives a new gesture its per-row counters, class bytes and nodes both', () => {
    const { proposed, wouldRaise } = proposeBudget({ gestures: { fresh: rowResult(38, 2931) } }, budgetOf({}));
    expect(proposed.gestures.fresh.counters).toEqual({ components: 100, nodes: 100, nodesPerRow: 38, classBytesPerRow: 2931 });
    expect(wouldRaise).toEqual([]);
  });

  it('the harness gives whole per-row values as counters and refuses a fraction', () => {
    expect(rowCounters([{ nodesPerRow: 38, classBytesPerRow: 2931 }, { nodesPerRow: 38, classBytesPerRow: 2931 }])).toEqual({ nodesPerRow: [38, 38], classBytesPerRow: [2931, 2931] });
    expect(() => rowCounters([{ nodesPerRow: 38, classBytesPerRow: 7305.7 }, { nodesPerRow: 38, classBytesPerRow: 7305.7 }])).toThrow(/class bytes per row is not a whole number \(7305.7\)/);
    expect(() => rowCounters([{ nodesPerRow: 32.5, classBytesPerRow: 10 }, { nodesPerRow: 32.5, classBytesPerRow: 10 }])).toThrow(/nodes per row is not a whole number/);
    expect(() => rowCounters([{ nodesPerRow: null, classBytesPerRow: 10 }, { nodesPerRow: 38, classBytesPerRow: 10 }])).toThrow(/nodes per row is not a whole number \(null\)/);
  });

  it('the list gestures, and only they, budget their per-row counters', async () => {
    const { GESTURES } = await import('../e2e/perf/gestures.ts');
    const budget = JSON.parse(readFileSync(join(ROOT, 'perf-budget.json'), 'utf8'));
    const lists = GESTURES.filter((g) => OPENS_A_LIST.test(g.name)).map((g) => g.name);
    expect(lists.length).toBe(6);
    expect(GESTURES.filter((g) => g.rowCounters).map((g) => g.name)).toEqual(lists);
    // The first-frame counter (part 5a) comes after the per-row counters.
    for (const name of lists) expect(Object.keys(budget.gestures[name].counters), name).toEqual(['components', 'nodes', ...ROW_COUNTERS, ...FRAME_COUNTERS]);
    for (const [name, gesture] of Object.entries(budget.gestures)) {
      // A line that lists its counters (`counted`, part 7) has those, and no per-row counter either.
      if (!lists.includes(name)) expect(Object.keys(gesture.counters), name).toEqual(gesture.counted ?? ['components', 'nodes']);
    }
  });

  it('the budget lines with a "counted" list are exactly the gestures that declare their counters, with the same list', async () => {
    const { GESTURES } = await import('../e2e/perf/gestures.ts');
    const budget = JSON.parse(readFileSync(join(ROOT, 'perf-budget.json'), 'utf8'));
    const declared = GESTURES.filter((g) => g.counters).map((g) => [g.name, [...g.counters]]);
    // Part 7: the Docs page load counts its DOM nodes only (not a vacuous comparison of two empty lists).
    expect(declared).toEqual([['showcase-docs-load', ['nodes']]]);
    expect(Object.entries(budget.gestures).filter(([, l]) => l.counted).map(([n, l]) => [n, l.counted])).toEqual(declared);
  });
});

// #1112, part 5a: the components rendered before the first frame of a list gesture.
describe('the first-frame counter', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  const framed = (firstFrame = 101, components = 111) => ({
    ...result(components),
    counters: { ...result(components).counters, firstFrame: Array.isArray(firstFrame) ? firstFrame : [firstFrame, firstFrame] },
  });
  const framedLine = (firstFrame = 101, components = 111) => ({ ...line(components), counters: { components, nodes: 100, firstFrame } });

  it('firstFrame is an optional counter of a budget line', () => {
    expect(FRAME_COUNTERS).toEqual(['firstFrame']);
    expect(KNOWN_COUNTERS).toEqual(['components', 'nodes', ...ROW_COUNTERS, 'firstFrame']);
    expect(() => validateBudget(budgetOf({ g: framedLine() }))).not.toThrow();
    // Without it, as every line that is not a list gesture.
    expect(() => validateBudget(budgetOf({ g: line() }))).not.toThrow();
    // `components` and `nodes` stay required next to it.
    expect(() => validateBudget(budgetOf({ g: { ...line(), counters: { nodes: 1, firstFrame: 1 } } }))).toThrow(/gesture "g": counter "components" is missing/);
    expect(() => validateBudget(budgetOf({ g: { ...line(), counters: { components: 1, firstFrame: 1 } } }))).toThrow(/gesture "g": counter "nodes" is missing/);
    // Any other name is refused, a near miss too.
    for (const bad of ['firstframe', 'firstFrameMs', 'secondFrame']) {
      expect(() => validateBudget(budgetOf({ g: { ...line(), counters: { components: 1, nodes: 1, [bad]: 1 } } })), bad).toThrow(new RegExp(`unknown counter "${bad}"`));
    }
    expect(() => validateBudget(budgetOf({ g: framedLine(101.5) }))).toThrow(/counter "firstFrame" must be a non-negative integer/);
    // It is not one of the counters a `counted` list names (part 7).
    expect(() => validateBudget(budgetOf({ g: { counted: ['firstFrame'], counters: { firstFrame: 1 }, time: { threshold: 200, fixed: true } } }))).toThrow(/"counted" must list some/);
    // The committed budget: the lines that are not list gestures have none, and are valid.
    const committed = JSON.parse(readFileSync(join(ROOT, 'perf-budget.json'), 'utf8'));
    expect(() => validateBudget(committed)).not.toThrow();
    expect(Object.keys(committed.gestures).filter((n) => !OPENS_A_LIST.test(n)).length).toBeGreaterThan(0);
    for (const [name, l] of Object.entries(committed.gestures)) expect(Object.hasOwn(l.counters, 'firstFrame'), name).toBe(OPENS_A_LIST.test(name));
  });

  it('is judged with the counter rules: exact, two equal readings, +1% at least +10, a zero read on a budget above 0 is not attached', () => {
    const one = (res, bud = framedLine()) => checkResults({ gestures: { g: res } }, budgetOf({ g: bud }));
    for (const v of [100, 101, 111]) expect(one(framed(v)).ok, `${v}`).toBe(true);
    const over = one(framed(112));
    expect(over.failures).toEqual(['g: firstFrame: measured 112 is above the limit 111 (budget 101)']);
    expect(over.overBudget).toEqual([{ gesture: 'g', lines: ['firstFrame'], overrun: 112 / 111 }]);
    expect(over.rows[0].counters.firstFrame).toEqual({ value: 112, budget: 101, limit: 111 });
    expect(one(framed([101, 102])).failures).toEqual(['g: firstFrame: non-deterministic counter, readings 101, 102']);
    expect(one(framed(0)).failures).toEqual(['g: firstFrame: measure not attached (read 0, budget 101)']);
    const missing = framed();
    delete missing.counters.firstFrame;
    expect(one(missing).failures).toEqual(['g: firstFrame: counter not measured']);
  });

  it('a measured counter without a budget fails and is proposed', () => {
    const r = checkResults({ gestures: { g: framed() } }, budgetOf({ g: line(111) }));
    expect(r.ok).toBe(false);
    expect(r.failures).toEqual(['g: firstFrame: measured counter without a budget line (add it to perf-budget.json)']);
    expect(r.rows[0].verdict).toBe('FAIL');
    // Not an overrun: no trace is asked for it (part 0d).
    expect(r.overBudget).toEqual([]);
    // A gesture that does not measure it needs no line for it.
    expect(checkResults({ gestures: { g: result(111) } }, budgetOf({ g: line(111) })).ok).toBe(true);
    // `propose` adds it to the line, next to the counters the line already has, and to a new gesture's line.
    const { proposed, wouldRaise } = proposeBudget({ gestures: { g: framed(), fresh: framed(20, 20) } }, budgetOf({ g: line(111) }));
    expect(proposed.gestures.g.counters).toEqual({ components: 111, nodes: 100, firstFrame: 101 });
    expect(proposed.gestures.fresh.counters).toEqual({ components: 20, nodes: 100, firstFrame: 20 });
    expect(wouldRaise).toEqual([]);
    expect(checkResults({ gestures: { g: framed() } }, budgetOf({ g: proposed.gestures.g })).ok).toBe(true);
    // A counter no line can hold is left out of the proposal (which stays a valid budget), and `check` keeps failing on it.
    const unknown = { ...framed(), counters: { ...framed().counters, cellsPerRow: [4, 4] } };
    const left = proposeBudget({ gestures: { g: unknown } }, budgetOf({ g: line(111) })).proposed;
    expect(left.gestures.g.counters).toEqual({ components: 111, nodes: 100, firstFrame: 101 });
    expect(checkResults({ gestures: { g: unknown } }, left).failures).toEqual(['g: cellsPerRow: measured counter without a budget line (not a counter of the gate)']);
    // Never raised by `propose`, and kept when the results do not carry it.
    const raise = proposeBudget({ gestures: { g: framed(150) } }, budgetOf({ g: framedLine() }));
    expect(raise.proposed.gestures.g.counters.firstFrame).toBe(101);
    expect(raise.wouldRaise).toEqual([{ label: 'g firstFrame', current: 101, proposed: 150 }]);
    expect(proposeBudget({ gestures: { g: result(111) } }, budgetOf({ g: framedLine() })).proposed.gestures.g.counters.firstFrame).toBe(101);
    // Removing it from a line is a raised line; lowering it is a lowered one.
    expect(compareBudgets(budgetOf({ g: framedLine() }), budgetOf({ g: line(111) })).raised).toEqual([{ label: 'g firstFrame', before: 101, after: null }]);
    expect(compareBudgets(budgetOf({ g: framedLine() }), budgetOf({ g: framedLine(90) })).lowered).toEqual([{ label: 'g firstFrame', before: 101, after: 90 }]);
  });

  it('the list gestures, and only they, read it on the click', async () => {
    const { GESTURES } = await import('../e2e/perf/gestures.ts');
    const lists = GESTURES.filter((g) => OPENS_A_LIST.test(g.name)).map((g) => g.name);
    expect(lists).toHaveLength(6);
    expect(GESTURES.filter((g) => g.firstFrame).map((g) => [g.name, g.firstFrame])).toEqual(lists.map((n) => [n, 'click']));
  });

  it("the documented counters match the script's counters", () => {
    const spec = readFileSync(join(ROOT, 'docs/planning/design-system-spec.md'), 'utf8');
    const gate = spec.slice(spec.indexOf('**Performance gate on real gestures**'), spec.indexOf('### 1.12'));
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    for (const [name, text] of [['spec §1.11', gate], ['README', readme]]) {
      expect(text, name).toMatch(/React components rendered/);
      expect(text, name).toMatch(/DOM nodes/);
      for (const counter of FRAME_COUNTERS) expect(text, `${name}: ${counter}`).toContain(`\`${counter}\``);
      // What it measures, in the words of the script (line breaks anywhere).
      const words = 'components rendered between the event that starts a list gesture and the first animation frame after it'.split(' ');
      expect(text, name).toMatch(new RegExp(words.join('\\s+')));
    }
  });
});

// #1112, part 7: a line that counts the DOM nodes only, for a gesture that declares it (a whole page load).
describe('a line that counts only some counters', () => {
  const nodesLine = (nodes = 100) => ({ counted: ['nodes'], counters: { nodes }, time: { threshold: 200, fixed: true } });
  const nodesResult = (nodes = [100, 100]) => ({ counted: ['nodes'], counters: { nodes }, samples: [10, 10, 10, 10, 10] });

  it('is valid with its "counted" list; without one both counters stay required', () => {
    expect(() => validateBudget(budgetOf({ g: nodesLine() }))).not.toThrow();
    expect(() => validateBudget(budgetOf({ g: { ...line(), counted: ['components', 'nodes'] } }))).not.toThrow();
    const cases = [
      [{ counters: { nodes: 1 }, time: { threshold: 200, fixed: true } }, /gesture "g": counter "components" is missing/],
      [{ ...nodesLine(), counters: { components: 1, nodes: 1 } }, /counter "components" is not in "counted"/],
      [{ ...nodesLine(), counted: ['nodes'], counters: {} }, /counter "nodes" is missing/],
      [{ ...nodesLine(), counted: [] }, /"counted" must list some of components, nodes, each once/],
      [{ ...nodesLine(), counted: ['nodes', 'nodes'] }, /"counted" must list some/],
      [{ ...nodesLine(), counted: ['nodesPerRow'] }, /"counted" must list some/],
      [{ ...nodesLine(), counted: 'nodes' }, /"counted" must list some/],
    ];
    for (const [bad, pattern] of cases) expect(() => validateBudget(budgetOf({ g: bad })), pattern.source).toThrow(pattern);
  });

  it('a gesture declares it in the results: its readings are the counted ones', () => {
    expect(() => validateResults({ gestures: { g: nodesResult() } })).not.toThrow();
    expect(() => validateResults({ gestures: { g: { ...nodesResult(), counters: { components: [5, 5], nodes: [1, 1] } } } })).toThrow(/gesture "g": counter "components" is not in "counted"/);
    expect(() => validateResults({ gestures: { g: { ...nodesResult(), counted: ['widgets'] } } })).toThrow(/"counted" must list some/);
    expect(() => validateResults({ gestures: { g: { ...nodesResult(), counted: [] } } })).toThrow(/"counted" must list some/);
  });

  it('a nodes-only line passes only for a gesture that declares it, and is judged on its nodes', () => {
    const ok = checkResults({ gestures: { g: nodesResult() } }, budgetOf({ g: nodesLine() }));
    expect(ok.ok).toBe(true);
    expect(ok.rows[0].counters).toEqual({ nodes: { value: 100, budget: 100, limit: 110 } });
    const over = checkResults({ gestures: { g: nodesResult([111, 111]) } }, budgetOf({ g: nodesLine() }));
    expect(over.failures).toEqual(['g: nodes: measured 111 is above the limit 110 (budget 100)']);
    // A gesture that counts both (no declaration): the nodes-only line is refused, even with the components in range.
    const normal = checkResults({ gestures: { g: result(100) } }, budgetOf({ g: nodesLine() }));
    expect(normal.ok).toBe(false);
    expect(normal.failures).toEqual(['g: the budget line counts nodes, the gesture counts components, nodes']);
    // And the other way: a gesture that declares the nodes only, against a line of both.
    const both = checkResults({ gestures: { g: nodesResult() } }, budgetOf({ g: line() }));
    expect(both.failures).toEqual(['g: the budget line counts components, nodes, the gesture counts nodes', 'g: components: counter not measured']);
    // Lists of the same length are compared counter by counter.
    const other = { counted: ['components'], counters: { components: 100 }, time: { threshold: 200, fixed: true } };
    expect(checkResults({ gestures: { g: nodesResult() } }, budgetOf({ g: other })).failures[0]).toBe('g: the budget line counts components, the gesture counts nodes');
    // A gesture whose measure failed (its console only) is judged on what is missing, not on its declaration.
    expect(checkResults({ gestures: { g: { console: { entries: [], omitted: 0 } } } }, budgetOf({ g: nodesLine() })).failures).toEqual(['g: nodes: counter not measured', 'g: time: not measured']);
  });

  it('a line without components for a gesture that does not declare it is refused (invalid budget, as before)', () => {
    const bad = budgetOf({ g: { counters: { nodes: 100 }, time: { threshold: 200, fixed: true } } });
    expect(() => checkResults({ gestures: { g: result(100) } }, bad)).toThrow(/invalid budget: gesture "g": counter "components" is missing/);
    expect(() => checkResults({ gestures: { g: nodesResult() } }, bad)).toThrow(/counter "components" is missing/);
  });

  it('propose writes the nodes-only line of a gesture that declares it, and both counters for the others', () => {
    const { proposed, wouldRaise } = proposeBudget({ gestures: { fresh: nodesResult([47044, 47044]), other: result(90) } }, budgetOf({}));
    expect(proposed.gestures.fresh).toEqual({ counted: ['nodes'], counters: { nodes: 47044 }, time: { threshold: 200, fixed: true } });
    expect(proposed.gestures.other.counters).toEqual({ components: 90, nodes: 100 });
    expect(proposed.gestures.other.counted).toBeUndefined();
    expect(wouldRaise).toEqual([]);
    expect(() => validateBudget(proposed)).not.toThrow();
    // An existing nodes-only line keeps its list; a line of both that the gesture now declares nodes-only drops the
    // components (compareBudgets shows that removal as a raised line).
    expect(proposeBudget({ gestures: { g: nodesResult([90, 90]) } }, budgetOf({ g: nodesLine() })).proposed.gestures.g).toEqual(nodesLine(90));
    const dropped = proposeBudget({ gestures: { g: nodesResult([90, 90]) } }, budgetOf({ g: line() })).proposed;
    expect(dropped.gestures.g.counters).toEqual({ nodes: 90 });
    expect(compareBudgets(budgetOf({ g: line() }), dropped).raised).toEqual([{ label: 'g components', before: 100, after: null }]);
    // A per-row counter of the current line the results do not carry is kept, as before.
    const rows = { ...nodesLine(), counters: { nodes: 100, nodesPerRow: 9 } };
    expect(proposeBudget({ gestures: { g: nodesResult([90, 90]) } }, budgetOf({ g: rows })).proposed.gestures.g.counters).toEqual({ nodes: 90, nodesPerRow: 9 });
    // Not measured this time (console only): the current line, with its list, is kept.
    expect(proposeBudget({ gestures: { g: { console: { entries: [], omitted: 0 } } } }, budgetOf({ g: nodesLine() })).proposed.gestures.g).toEqual(nodesLine());
  });
});

// #1112, part 0f: the function list of a traced gesture (scripts/perf-profile.mjs) and the source maps it reads.
describe('the function list of a trace', () => {
  const ROOT = resolve(dirname(SCRIPT), '..');
  const code = (text) => text.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

  it('source maps are built only for the perf job', async () => {
    const ci = code(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'));
    // Once in the workflow, on the perf job's build step.
    expect(ci.match(/PERF_SOURCEMAPS/g)).toHaveLength(1);
    const lines = ci.split('\n');
    const job = lines.slice(lines.indexOf('  perf:'), lines.findIndex((l, i) => i > lines.indexOf('  perf:') && /^ {2}\S/.test(l))).join('\n');
    const build = job.split(/\n(?= {6}- )/).find((s) => /build-storybook/.test(s)) ?? '';
    expect(build).toMatch(/id: build\n/);
    expect(build).toMatch(/\n {8}env:\n {10}PERF_SOURCEMAPS: '1'/);
    // No other workflow and no npm script builds them.
    expect(readFileSync(join(ROOT, '.github/workflows/tanstack-compat.yml'), 'utf8')).not.toContain('PERF_SOURCEMAPS');
    expect(readFileSync(join(ROOT, 'package.json'), 'utf8')).not.toContain('PERF_SOURCEMAPS');
    // The local perf run builds like the job.
    expect(readFileSync(join(ROOT, 'scripts/perf-run.mjs'), 'utf8')).toMatch(
      /execFileSync\('npm', \['run', 'build-storybook'\], \{[^}]*env: \{ \.\.\.process\.env, PERF_SOURCEMAPS: '1' \}/,
    );
    // Storybook's build: hidden maps (written, referenced by no script) with the variable only, the rest of `build` kept.
    const saved = process.env.PERF_SOURCEMAPS;
    try {
      const { default: config } = await import('../.storybook/main.ts');
      const run = (value) => {
        if (value === undefined) delete process.env.PERF_SOURCEMAPS;
        else process.env.PERF_SOURCEMAPS = value;
        return config.viteFinal({ build: { outDir: 'o' }, plugins: [] }, { configType: 'PRODUCTION' });
      };
      expect((await run('1')).build).toEqual({ outDir: 'o', sourcemap: 'hidden' });
      for (const value of [undefined, '', '0', 'true']) expect((await run(value)).build, String(value)).toEqual({ outDir: 'o' });
    } finally {
      if (saved === undefined) delete process.env.PERF_SOURCEMAPS;
      else process.env.PERF_SOURCEMAPS = saved;
    }
  });

  it('the README names the function list and its limits', () => {
    const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
    const perf = readme.slice(readme.indexOf('Performance: the `perf` CI job'));
    expect(perf).toMatch(new RegExp(`lists the ${TOP_FUNCTIONS} functions and the ${TOP_FILES} source\\s+files or packages with the most sampled self time`));
    expect(perf).toMatch(/hidden\s+source maps that only the `perf` build writes and no served script points to/);
    expect(perf).toMatch(/It is a sample, not a measure/);
    expect(perf).toMatch(/inlined shows its time under its caller/);
    expect(perf).toContain(`fewer than ${MIN_SAMPLES} non-idle samples`);
    expect(MIN_MAPPED_SHARE).toBe(0.5);
    expect(perf).toMatch(/less than half of the time in scripts mapped/);
    expect(perf).toMatch(/and native code are listed with their time but have no script to map: they count\s+on neither side of that share/);
    expect(perf).toMatch(/An `\(injected script\)` is a script with no URL[^.]*: it has no file and no map, so it counts as unmapped, as\s+does a script of the build without a map/);
    expect(perf).toMatch(/Each sample owns the time until the next\s+sample, as in the DevTools flame chart; the last one of the window stops at the end mark/);
    expect(perf).toMatch(/in a `\*\.stories\.tsx` file, whose map Storybook's story\s+transform makes coarser, it can be approximate, or missing \(the function then counts as unmapped\)/);
  });
});
