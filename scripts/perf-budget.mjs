#!/usr/bin/env node
// Budget of the `perf` CI gate (ticket #1112, part 0a): compares the cost of real gestures measured by the harness
// (counters of rendered components / DOM nodes, main-thread time) with the versioned `perf-budget.json`.
//
//   node scripts/perf-budget.mjs check   --results <file> [--budget <file>] [--base <file>]
//   node scripts/perf-budget.mjs propose --results <file> [--budget <file>] [--out <file>]
//   node scripts/perf-budget.mjs summary --results <file> [--budget <file>] [--base <file>]
//
// `check` NEVER writes the budget; `propose` writes only `--out` (default perf-budget.proposed.json) and never raises
// a line by itself. Exit codes: 0 ok, 1 failed budget (or a time that still needs a second series), 2 invalid input
// or usage. `check` appends its summary to $GITHUB_STEP_SUMMARY when set. `--base` is the budget of the base branch:
// lines that differ from it are reported as raised or lowered.
//
// Budget file:  { "version": 1, "gestures": { "<name>": { "counters": { "components": 100, "nodes": 50 },
//                                                         "time": { "threshold": 200, "fixed": true } } } }
// Results file: { "gestures": { "<name>": { "counters": { "components": [100, 100], "nodes": [50, 50] },
//                                            "samples": [5 ms values], "samplesSecond": [5 more, optional],
//                                            "cpu4x": [ms values, optional] } } }
// A counter has one reading per run of the gesture; readings of the same counter must be equal.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COUNTERS = ['components', 'nodes'];
export const SERIES_SIZE = 5;
export const FIXED_THRESHOLD_MS = 200;
const TIME_MARGIN = 1.3;

/** Invalid input or usage (exit code 2), as opposed to a failed budget (exit code 1). */
export class PerfInputError extends Error {}

const isCount = (n) => Number.isInteger(n) && n >= 0;
const isTime = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Median; for an even count the mean of the two middle values. */
export function median(values) {
  if (values.length === 0) throw new PerfInputError('median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Highest counter value that passes: budget + 5% (integer arithmetic), and at least budget + 10. */
export function limitFor(budget) {
  return Math.max(Math.floor((budget * 105) / 100), budget + 10);
}

export function validateBudget(budget) {
  const fail = (msg) => {
    throw new PerfInputError(`invalid budget: ${msg}`);
  };
  if (!isObject(budget)) fail('not an object');
  for (const key of Object.keys(budget)) if (key !== 'version' && key !== 'gestures') fail(`unknown key "${key}"`);
  if (budget.version !== 1) fail('version must be 1');
  if (!isObject(budget.gestures)) fail('"gestures" must be an object');
  for (const [name, line] of Object.entries(budget.gestures)) {
    if (!isObject(line)) fail(`gesture "${name}" is not an object`);
    for (const key of Object.keys(line)) if (key !== 'counters' && key !== 'time') fail(`gesture "${name}": unknown key "${key}"`);
    if (!isObject(line.counters)) fail(`gesture "${name}": missing "counters"`);
    for (const [counter, value] of Object.entries(line.counters)) {
      if (!COUNTERS.includes(counter)) fail(`gesture "${name}": unknown counter "${counter}"`);
      if (!isCount(value)) fail(`gesture "${name}": counter "${counter}" must be a non-negative integer, got ${JSON.stringify(value)}`);
    }
    if (!isObject(line.time)) fail(`gesture "${name}": missing "time"`);
    for (const key of Object.keys(line.time)) if (key !== 'threshold' && key !== 'fixed') fail(`gesture "${name}": unknown time key "${key}"`);
    const { threshold, fixed } = line.time;
    if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0) fail(`gesture "${name}": time needs a positive "threshold"`);
    if (fixed !== undefined && typeof fixed !== 'boolean') fail(`gesture "${name}": "fixed" must be a boolean`);
  }
  return budget;
}

export function validateResults(results) {
  const fail = (msg) => {
    throw new PerfInputError(`invalid results: ${msg}`);
  };
  if (!isObject(results) || !isObject(results.gestures)) fail('"gestures" must be an object');
  const series = (name, key, value, size) => {
    if (!Array.isArray(value) || !value.every(isTime)) fail(`gesture "${name}": "${key}" must be an array of non-negative numbers`);
    if (size !== undefined && value.length !== size) fail(`gesture "${name}": "${key}" needs ${size} samples, got ${value.length}`);
  };
  for (const [name, gesture] of Object.entries(results.gestures)) {
    if (!isObject(gesture)) fail(`gesture "${name}" is not an object`);
    if (gesture.counters !== undefined) {
      if (!isObject(gesture.counters)) fail(`gesture "${name}": "counters" must be an object`);
      for (const [counter, readings] of Object.entries(gesture.counters)) {
        if (!Array.isArray(readings) || readings.length === 0 || !readings.every(isCount)) {
          fail(`gesture "${name}": counter "${counter}" needs a non-empty array of non-negative integer readings`);
        }
      }
    }
    if (gesture.samples !== undefined) series(name, 'samples', gesture.samples, SERIES_SIZE);
    if (gesture.samplesSecond !== undefined) series(name, 'samplesSecond', gesture.samplesSecond, SERIES_SIZE);
    if (gesture.cpu4x !== undefined) series(name, 'cpu4x', gesture.cpu4x);
  }
  return results;
}

/** Verdict of one counter: ok, or the message that explains the failure. */
export function judgeCounter(gesture, counter, readings, budget) {
  if (readings.some((r) => r !== readings[0])) {
    return { ok: false, value: null, message: `${gesture}: ${counter}: non-deterministic counter, readings ${readings.join(', ')}` };
  }
  const value = readings[0];
  if (value === 0 && budget > 0) {
    return { ok: false, value, message: `${gesture}: ${counter}: measure not attached (read 0, budget ${budget})` };
  }
  const limit = limitFor(budget);
  if (value > limit) {
    return { ok: false, value, limit, message: `${gesture}: ${counter}: measured ${value} is above the limit ${limit} (budget ${budget})` };
  }
  return { ok: true, value, limit };
}

/**
 * Verdict of a time: the median of the first series of five; above the threshold it asks for a second series, and
 * the verdict is then the median of all ten (never the first five alone, never the minimum).
 */
export function judgeTime(gesture, first, second, threshold) {
  const firstMedian = median(first);
  if (firstMedian <= threshold) return { status: 'pass', median: firstMedian };
  if (second === undefined) {
    return { status: 'second-series', median: firstMedian, message: `${gesture}: time: median ${firstMedian} ms is above ${threshold} ms, a second series of ${SERIES_SIZE} is needed` };
  }
  const all = median([...first, ...second]);
  if (all <= threshold) return { status: 'pass', median: all };
  return { status: 'fail', median: all, message: `${gesture}: time: median of ten ${all} ms is above the threshold ${threshold} ms` };
}

/** Compares results with the budget. Throws PerfInputError on invalid input; failed lines are in `failures`. */
export function checkResults(results, budget) {
  validateBudget(budget);
  validateResults(results);
  const rows = [];
  const failures = [];
  const needsSecondSeries = [];
  for (const name of Object.keys(results.gestures)) {
    if (!budget.gestures[name]) failures.push(`${name}: gesture without a budget line (add it to perf-budget.json)`);
  }
  for (const [name, line] of Object.entries(budget.gestures)) {
    const gesture = results.gestures[name];
    if (!gesture) {
      failures.push(`${name}: budgeted gesture not measured`);
      rows.push({ name, counters: {}, median: null, threshold: line.time.threshold, verdict: 'not measured', cpu4x: null });
      continue;
    }
    const problems = [];
    const counters = {};
    for (const [counter, budgetValue] of Object.entries(line.counters)) {
      const readings = gesture.counters?.[counter];
      if (!readings) {
        problems.push(`${name}: ${counter}: counter not measured`);
        continue;
      }
      const verdict = judgeCounter(name, counter, readings, budgetValue);
      counters[counter] = { value: verdict.value, budget: budgetValue, limit: limitFor(budgetValue) };
      if (!verdict.ok) problems.push(verdict.message);
    }
    let medianMs = null;
    let secondSeries = false;
    if (!gesture.samples) {
      problems.push(`${name}: time: not measured`);
    } else {
      const time = judgeTime(name, gesture.samples, gesture.samplesSecond, line.time.threshold);
      medianMs = time.median;
      if (time.status === 'second-series') {
        needsSecondSeries.push(name);
        secondSeries = true;
        problems.push(time.message);
      } else if (time.status === 'fail') problems.push(time.message);
    }
    failures.push(...problems);
    rows.push({
      name,
      counters,
      median: medianMs,
      threshold: line.time.threshold,
      verdict: problems.length === 0 ? 'pass' : secondSeries && problems.length === 1 ? 'second series' : 'FAIL',
      // The 4x samples are only reported: they never reach a verdict.
      cpu4x: gesture.cpu4x?.length ? median(gesture.cpu4x) : null,
    });
  }
  return { ok: failures.length === 0, failures, rows, needsSecondSeries };
}

/** Lines of `current` above (raised) or below (lowered) the same line of `base`; new lines are neither. */
export function compareBudgets(base, current) {
  validateBudget(base);
  validateBudget(current);
  const raised = [];
  const lowered = [];
  const note = (label, before, after) => {
    if (after > before) raised.push({ label, before, after });
    else if (after < before) lowered.push({ label, before, after });
  };
  for (const [name, line] of Object.entries(current.gestures)) {
    const old = base.gestures[name];
    if (!old) continue;
    for (const [counter, value] of Object.entries(line.counters)) {
      if (old.counters[counter] !== undefined) note(`${name} ${counter}`, old.counters[counter], value);
    }
    note(`${name} time (ms)`, old.time.threshold, line.time.threshold);
  }
  return { raised, lowered };
}

/**
 * Proposed budget from runner results. Time: median of all samples x 1.3 rounded up, or a fixed 200 ms when the
 * median is below 200. A proposal above the current line is never applied (`wouldRaise`); a fixed threshold stays.
 */
export function proposeBudget(results, budget) {
  validateBudget(budget);
  validateResults(results);
  const proposed = { version: 1, gestures: {} };
  const wouldRaise = [];
  for (const [name, gesture] of Object.entries(results.gestures)) {
    const current = budget.gestures[name];
    const counters = {};
    for (const [counter, readings] of Object.entries(gesture.counters ?? {})) {
      if (!COUNTERS.includes(counter)) continue;
      const budgeted = current?.counters[counter];
      const verdict = judgeCounter(name, counter, readings, budgeted ?? 0);
      if (verdict.value === null || (verdict.value === 0 && budgeted > 0)) throw new PerfInputError(verdict.message);
      if (budgeted !== undefined && verdict.value > budgeted) {
        counters[counter] = budgeted;
        wouldRaise.push({ label: `${name} ${counter}`, current: budgeted, proposed: verdict.value });
      } else counters[counter] = verdict.value;
    }
    for (const [counter, value] of Object.entries(current?.counters ?? {})) if (counters[counter] === undefined) counters[counter] = value;
    let time = current?.time;
    if (gesture.samples) {
      const m = median([...gesture.samples, ...(gesture.samplesSecond ?? [])]);
      const candidate = m < FIXED_THRESHOLD_MS ? { threshold: FIXED_THRESHOLD_MS, fixed: true } : { threshold: Math.ceil(m * TIME_MARGIN) };
      if (current?.time.fixed) time = current.time;
      else if (current && candidate.threshold > current.time.threshold) {
        time = current.time;
        wouldRaise.push({ label: `${name} time (ms)`, current: current.time.threshold, proposed: candidate.threshold });
      } else time = candidate;
    }
    if (!time) throw new PerfInputError(`${name}: no time samples and no current budget line to propose from`);
    proposed.gestures[name] = { counters, time };
  }
  for (const [name, line] of Object.entries(budget.gestures)) if (!proposed.gestures[name]) proposed.gestures[name] = line;
  return { proposed, wouldRaise };
}

const cell = (s) => String(s).replace(/\|/g, '\\|');

/** Markdown summary: one row per gesture, then the raised and the lowered budget lines in their own sections. */
export function renderSummary(report, changes) {
  const lines = ['## Performance budget', '', '| Gesture | Counters | x1 median (ms) | Threshold (ms) | Verdict | x4 median (ms) |', '| --- | --- | --- | --- | --- | --- |'];
  for (const row of report.rows) {
    const counters = Object.entries(row.counters).map(([k, c]) => `${k} ${c.value}/${c.budget} (limit ${c.limit})`).join(', ') || '-';
    lines.push(`| ${cell(row.name)} | ${counters} | ${row.median ?? '-'} | ${row.threshold} | ${row.verdict} | ${row.cpu4x ?? '-'} |`);
  }
  if (changes) {
    lines.push('', '### Raised budget lines', '');
    lines.push(...(changes.raised.length ? changes.raised.map((c) => `- ${c.label}: ${c.before} -> ${c.after}`) : ['None.']));
    lines.push('', '### Lowered budget lines', '');
    lines.push(...(changes.lowered.length ? changes.lowered.map((c) => `- ${c.label}: ${c.before} -> ${c.after}`) : ['None.']));
  }
  if (report.failures.length) lines.push('', '### Failures', '', ...report.failures.map((f) => `- ${f}`));
  return `${lines.join('\n')}\n`;
}

const DEFAULT_BUDGET = resolve(fileURLToPath(import.meta.url), '../../perf-budget.json');

function readJson(path, what) {
  if (!existsSync(path)) throw new PerfInputError(`${what} not found: ${path}`);
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new PerfInputError(`${what} is not valid JSON: ${path} (${error.message})`);
  }
}

function parseArgs(args) {
  const opts = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!['--results', '--budget', '--base', '--out'].includes(key) || !args[i + 1]) throw new PerfInputError(`bad argument ${key}`);
    opts[key.slice(2)] = resolve(args[i + 1]);
  }
  return opts;
}

export function run(argv, env = process.env) {
  const [command, ...rest] = argv;
  if (!['check', 'propose', 'summary'].includes(command)) throw new PerfInputError('Usage: perf-budget.mjs <check|propose|summary> --results <file> [--budget <file>] [--base <file>] [--out <file>]');
  const opts = parseArgs(rest);
  if (!opts.results) throw new PerfInputError('--results <file> is required');
  const budgetPath = opts.budget ?? DEFAULT_BUDGET;
  const results = readJson(opts.results, 'results');
  const budget = readJson(budgetPath, 'budget');
  const out = [];
  if (command === 'propose') {
    const { proposed, wouldRaise } = proposeBudget(results, budget);
    const target = opts.out ?? resolve('perf-budget.proposed.json');
    if (target === budgetPath) throw new PerfInputError('--out must not be the budget file: raising a line is a manual, explained edit');
    writeFileSync(target, `${JSON.stringify(proposed, null, 2)}\n`);
    out.push(`Proposed budget written to ${target}`);
    if (wouldRaise.length) {
      out.push('Would raise (kept at the current value):');
      for (const w of wouldRaise) out.push(`  ${w.label}: ${w.current} -> ${w.proposed}`);
    }
    return { code: 0, out, err: [] };
  }
  const report = checkResults(results, budget);
  const changes = opts.base ? compareBudgets(readJson(opts.base, 'base budget'), budget) : undefined;
  const summary = renderSummary(report, changes);
  if (command === 'summary') return { code: 0, out: [summary], err: [] };
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  for (const row of report.rows) if (row.verdict === 'pass') out.push(`ok   ${row.name}`);
  return { code: report.ok ? 0 : 1, out, err: report.failures.map((f) => `FAIL ${f}`) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { code, out, err } = run(process.argv.slice(2));
    for (const line of out) console.log(line);
    for (const line of err) console.error(line);
    process.exit(code);
  } catch (error) {
    console.error(error.message ?? error);
    process.exit(2);
  }
}
