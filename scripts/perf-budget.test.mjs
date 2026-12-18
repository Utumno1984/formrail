import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PerfInputError,
  checkResults,
  compareBudgets,
  judgeTime,
  limitFor,
  median,
  proposeBudget,
  renderSummary,
  run,
  validateBudget,
} from './perf-budget.mjs';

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

describe('limitFor and the counter comparison', () => {
  it('a counter above budget + 5% (at least +10) fails and names the gesture', () => {
    for (const [budget, pass, fail] of [[100, 110, 111], [1000, 1050, 1051]]) {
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
      const model = value <= Math.max(Math.floor(budget * 1.05 + 1e-9), budget + 10);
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
    // Above 200 and a fixed current line: the fixed threshold stays and the line is not reported as raised.
    const fixed = proposeBudget({ gestures: { g: result(100, [100, 100], samples(500)) } }, budgetOf({ g: line(100, 100, 200, true) }));
    expect(fixed.proposed.gestures.g.time).toEqual({ threshold: 200, fixed: true });
    expect(fixed.wouldRaise).toEqual([]);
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
    const r = checkOne(result(100, [100, 100], [10, 10, 10, 10, 10], { cpu4x: [5000, 6000, 7000] }));
    expect(r.ok).toBe(true);
    expect(r.rows[0].cpu4x).toBe(6000);
    expect(renderSummary(r)).toContain('6000');
    // Samples that fail the time threshold only through 4x samples must not change a failing verdict either.
    const bad = checkOne(result(100, [100, 100], [900, 900, 900, 900, 900], { samplesSecond: [900, 900, 900, 900, 900], cpu4x: [1, 1, 1] }));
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
      [budgetOf({ g: { counters: { widgets: 1 }, time: { threshold: 1 } } }), /unknown counter "widgets"/],
      [budgetOf({ g: { counters: { components: -1 }, time: { threshold: 1 } } }), /counter "components" must be a non-negative integer/],
      [budgetOf({ g: { counters: { components: 1.5 }, time: { threshold: 1 } } }), /counter "components" must be a non-negative integer/],
      [budgetOf({ g: { counters: { components: 1 }, time: {} } }), /needs a positive "threshold"/],
      [budgetOf({ g: { counters: { components: 1 } } }), /missing "time"/],
      [budgetOf({ g: { time: { threshold: 1 } } }), /missing "counters"/],
      [{ version: 2, gestures: {} }, /version must be 1/],
    ];
    for (const [bad, pattern] of cases) {
      expect(() => validateBudget(bad)).toThrow(PerfInputError);
      expect(() => checkResults({ gestures: {} }, bad)).toThrow(pattern);
    }
  });

  it('a gesture whose counter or time is missing fails, unknown fields in the results are ignored', () => {
    const r = checkResults({ gestures: { g: { counters: { components: [100, 100] }, samples: [1, 1, 1, 1, 1], future: 1 } } }, budgetOf({ g: line() }));
    expect(r.failures).toEqual(['g: nodes: counter not measured']);
    const noTime = checkResults({ gestures: { g: { counters: { components: [100], nodes: [100] } } } }, budgetOf({ g: line() }));
    expect(noTime.failures).toEqual(['g: time: not measured']);
    expect(checkOne({ ...result(100), future: { x: 1 } }).ok).toBe(true);
  });

  it('malformed results are invalid input', () => {
    for (const bad of [{}, { gestures: { g: { samples: [1, 2] } } }, { gestures: { g: { counters: { components: [] } } } }, { gestures: { g: { counters: { components: [1.5] } } } }, { gestures: { g: { cpu4x: ['x'] } } }]) {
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
      { gestures: { a: result(100), b: result(500), c: result(100, [100, 100], [300, 300, 300, 300, 300], { cpu4x: [800] }) } },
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
    const resultsPath = write('results.json', { gestures: {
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
