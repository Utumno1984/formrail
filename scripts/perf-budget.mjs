#!/usr/bin/env node
// Budget of the `perf` CI gate (ticket #1112, part 0a): compares the cost of real gestures measured by the harness
// (counters of rendered components / DOM nodes, main-thread time) with the versioned `perf-budget.json`.
//
//   node scripts/perf-budget.mjs check   --results <file> [--budget <file>] [--base <file> | --base-git <ref>] [--verdict <file>]
//   node scripts/perf-budget.mjs propose --results <file> [--budget <file>] [--out <file>] [--allow-local-times]
//   node scripts/perf-budget.mjs summary --results <file> [--budget <file>] [--base <file>]
//
// `check` NEVER writes the budget; `propose` writes only `--out` (default perf-budget.proposed.json) and never raises
// a line by itself. Exit codes: 0 ok, 1 failed budget (or a time that still needs a second series), 2 invalid input
// or usage. `check` appends its summary to $GITHUB_STEP_SUMMARY when set. `--base` is the budget of the base branch:
// lines that differ from it are reported as raised or lowered; `--base-git <ref>` reads it from a git ref (the CI job).
// `--verdict <file>` (part 0d) also writes the gestures over budget, for the trace run (scripts/perf-trace.mjs), on
// every outcome of `check` (exit code 0 or 1) and never on invalid input; it changes nothing else.
// `propose` takes time thresholds only from results whose `environment.ci` is true (the CI job, part 0b); the times
// of a local run are dropped unless `--allow-local-times` is given.
//
// Budget file:  { "version": 1, "gestures": { "<name>": { "counters": { "components": 100, "nodes": 50 },
//                                                         "time": { "threshold": 200, "fixed": true } } } }
// `components` and `nodes` are required on every line, unless the line lists the ones it counts in `"counted"` (part 7:
// `"counted": ["nodes"]` for a gesture whose component count is not deterministic, a whole page load). Such a line is
// valid only for a gesture that declares the same list (the results' `"counted"`, written by the harness from the
// gesture's `counters`); a line without `"counted"` needs both, as before. The per-row counters (`ROW_COUNTERS`, part 6b: DOM nodes and
// bytes of class attributes per data row of a list gesture) are optional, with the same rules (exact readings, limit
// `limitFor`). So is `firstFrame` (`FRAME_COUNTERS`, part 5a: the React components rendered between the event that starts a
// list gesture and the first animation frame after it). Any other counter name is refused. A counter the results measure
// must be on the gesture's budget line ("measured counter without a budget"), and removing one is a raised line.
// Results file: { "environment": { "ci": true, "cpu": "<model>", "cores": 4, "image": "<ref@sha256:…>", "chromium": "<version>" },
//                 "gestures": { "<name>": { "counters": { "components": [100, 100], "nodes": [50, 50] }, "counted": [optional],
//                                            "samples": [5 ms values], "samplesSecond": [5 more, optional],
//                                            "cpu4x": [ms values, optional], "cpu4xDomain": "thread" | "wall" | "not scaled",
//                                            "extra": { "eventMs": 24 | "below threshold" | "not measured",
//                                                       "longestTaskMs": (same), "calibration": { "x1": …, "x4": … } },
//                                            "console": { "entries": [{ "type": "error" | "warning" | "pageerror",
//                                                                       "phase": "load" | "gesture", "text": "…", "count": 2 }],
//                                                         "omitted": 0 } } } }
// A counter has one reading per run of the gesture; readings of the same counter must be equal. A time series whose
// samples are all zero is a broken measurement (refused). 4x samples need the domain they were read in (thread or
// wall time, the one a fixed loop proved to scale); "not scaled" carries no 4x number. With a calibration, the
// declared domain's x4 / x1 ratio is within SCALE_RANGE, and "not scaled" means it is in neither domain. `environment`
// is optional (a file without it is a local run for `propose`); when present every field is required. The harness
// writes all of it (e2e/helpers/perf.ts). `console` (part 0e, optional: "console not recorded") holds what the browser
// reported on the measured pages of a gesture, grouped; a page error or a React production error fails the gesture
// (`blocksGesture`), every other entry is only listed. An exception thrown in a timer callback is a page error too,
// although the Playwright clock reports it as a console error (`fromClockTimer`, from the location of the call). A
// gesture whose measure failed has only its `console`.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const COUNTERS = ['components', 'nodes'];
/** Per-row counters of the list gestures (#1112, part 6b): optional on a line, judged like the others once budgeted. */
export const ROW_COUNTERS = ['nodesPerRow', 'classBytesPerRow'];
/** Components rendered before the first frame of a list gesture (#1112, part 5a): optional, judged like the others. */
export const FRAME_COUNTERS = ['firstFrame'];
/** Every counter a budget line may hold, in the order of the summary's counters cell. */
export const KNOWN_COUNTERS = [...COUNTERS, ...ROW_COUNTERS, ...FRAME_COUNTERS];
/** The counters (of COUNTERS) a budget line or a measured gesture counts: its `counted`, else all of them. */
const countedOf = (x) => x?.counted ?? COUNTERS;
/** A `counted` list: some of COUNTERS, each once. */
const isCountedList = (v) => Array.isArray(v) && v.length > 0 && v.every((c) => COUNTERS.includes(c)) && new Set(v).size === v.length;
const sameCounted = (a, b) => countedOf(a).length === countedOf(b).length && countedOf(a).every((c) => countedOf(b).includes(c));
export const SERIES_SIZE = 5;
export const FIXED_THRESHOLD_MS = 200;
export const TIME_MARGIN = 1.3;
/** Event Timing / Long Tasks: no entry above the observer's threshold, or no such observer in the browser. */
export const BELOW = 'below threshold';
export const NOT_MEASURED = 'not measured';
export const NOT_SCALED = 'not scaled';
export const DOMAINS = ['thread', 'wall'];
/** The calibration loop scales in a domain when its x4 / x1 ratio is within this range, inclusive (e2e/helpers/perf.ts). */
export const SCALE_RANGE = [3, 5];
export const NOT_IN_CONTAINER = 'not in a container';
/** A container image as the CI job and scripts/perf-run.mjs give it: a reference pinned by digest. */
const PINNED_IMAGE = /@sha256:[0-9a-f]{64}$/;

/** Console entries of the measured pages (part 0e). The harness groups them with these bounds (e2e/helpers/perf.ts). */
export const CONSOLE_TYPES = ['error', 'warning', 'pageerror'];
export const CONSOLE_PHASES = ['load', 'gesture'];
export const CONSOLE_TEXT_LIMIT = 500;
export const CONSOLE_GROUP_LIMIT = 20;
/** A console error carrying it is a React production error: the render stopped, its counters can be below the real cost. */
export const REACT_PRODUCTION_ERROR = 'Minified React error #';
/** Chromium's notification of a layout loop, reported as a page error: not an exception thrown by the code. */
export const RESIZE_OBSERVER_LOOP = /ResizeObserver loop (completed with undelivered notifications|limit exceeded)/;

/** A line of a V8 stack that is a frame (indented, as V8 writes a stack). */
const STACK_FRAME = /^\s+at /;
/**
 * Where the Playwright clock (Playwright 1.64.1) calls `console.error` to report what a timer callback threw: its
 * injected script, which has no URL, at this line and column (0-based, as `ConsoleMessage.location()` gives them). The
 * clock runs setTimeout, setInterval, requestAnimationFrame and requestIdleCallback of a page with `page.clock` (the
 * fixed date of the measured pages). The URL alone is not enough: code run by `eval` or `new Function` and init scripts
 * have no URL either, and they are told apart by the line and column of the call.
 */
export const CLOCK_CONSOLE_CALL = Object.freeze({ url: '', lineNumber: 167, columnNumber: 82 });

/** Whether a console call comes from the Playwright clock's report of a timer exception (`CLOCK_CONSOLE_CALL`). */
const isClockCall = (location) =>
  location.url === CLOCK_CONSOLE_CALL.url && location.lineNumber === CLOCK_CONSOLE_CALL.lineNumber && location.columnNumber === CLOCK_CONSOLE_CALL.columnNumber;

/**
 * The Playwright clock catches what a timer callback throws and reports it with `console.error(thrown)`, so the browser
 * delivers an uncaught exception of the page as a console `error`. This returns such an entry as the `pageerror` it is
 * and any other entry unchanged. The clock is recognised by who calls `console.error`, the location of the call
 * (`CLOCK_CONSOLE_CALL`), never by the text: a page that logs a caught error from inside a timer calls it from its own
 * script and stays an `error`, while a thrown string or object, an error created elsewhere and rethrown in a timer, or
 * one thrown deep below the callback are all reported from the clock's call. The text is the stack's head (`Name:
 * message`, as the harness writes a page error) when it has a stack, otherwise the text that arrived. If a Playwright
 * update moves the call or changes the delivery, the harness test "an exception thrown in a timer during the gesture
 * is a page error of the gesture" (e2e/perf/harness.spec.ts) goes red. Limits of the clock itself: it reports only
 * the first exception of each advance of its time, and nothing when the thrown value is falsy (`throw null`).
 */
export function fromClockTimer(entry, location) {
  if (entry.type !== 'error' || !isClockCall(location)) return entry;
  const lines = entry.text.split(/\r?\n/);
  const head = lines.findIndex((line) => STACK_FRAME.test(line));
  return { ...entry, type: 'pageerror', text: head < 1 ? entry.text : lines.slice(0, head).join('\n') };
}

/** Whether a console entry fails its gesture, in any phase: a page error (not a ResizeObserver loop) or a React production error. */
export function blocksGesture(entry) {
  if (entry.type === 'pageerror') return !RESIZE_OBSERVER_LOOP.test(entry.text);
  return entry.type === 'error' && entry.text.includes(REACT_PRODUCTION_ERROR);
}

/** Invalid input or usage (exit code 2), as opposed to a failed budget (exit code 1). */
export class PerfInputError extends Error {}

const isCount = (n) => Number.isInteger(n) && n >= 0;
const isTime = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';

/** Median; for an even count the mean of the two middle values. */
export function median(values) {
  if (values.length === 0) throw new PerfInputError('median of no values');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Highest counter value that passes: budget + 1% (integer arithmetic), and at least budget + 10. */
export function limitFor(budget) {
  return Math.max(Math.floor((budget * 101) / 100), budget + 10);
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
    for (const key of Object.keys(line)) if (key !== 'counters' && key !== 'time' && key !== 'counted') fail(`gesture "${name}": unknown key "${key}"`);
    if (!isObject(line.counters)) fail(`gesture "${name}": missing "counters"`);
    if (line.counted !== undefined && !isCountedList(line.counted)) fail(`gesture "${name}": "counted" must list some of ${COUNTERS.join(', ')}, each once`);
    for (const counter of COUNTERS) {
      const counted = countedOf(line).includes(counter);
      if (counted && !Object.hasOwn(line.counters, counter)) fail(`gesture "${name}": counter "${counter}" is missing`);
      if (!counted && Object.hasOwn(line.counters, counter)) fail(`gesture "${name}": counter "${counter}" is not in "counted"`);
    }
    for (const [counter, value] of Object.entries(line.counters)) {
      if (!KNOWN_COUNTERS.includes(counter)) fail(`gesture "${name}": unknown counter "${counter}"`);
      if (!isCount(value)) fail(`gesture "${name}": counter "${counter}" must be a non-negative integer, got ${JSON.stringify(value)}`);
    }
    if (!isObject(line.time)) fail(`gesture "${name}": missing "time"`);
    for (const key of Object.keys(line.time)) if (key !== 'threshold' && key !== 'fixed') fail(`gesture "${name}": unknown time key "${key}"`);
    const { threshold, fixed } = line.time;
    if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0) fail(`gesture "${name}": time needs a positive "threshold"`);
    if (fixed !== undefined && typeof fixed !== 'boolean') fail(`gesture "${name}": "fixed" must be a boolean`);
    if (fixed !== true && threshold < FIXED_THRESHOLD_MS) fail(`gesture "${name}": a threshold under ${FIXED_THRESHOLD_MS} ms must be fixed`);
    if (fixed === true && threshold !== FIXED_THRESHOLD_MS) fail(`gesture "${name}": a fixed threshold is ${FIXED_THRESHOLD_MS} ms, got ${threshold}`);
  }
  return budget;
}

export function validateResults(results) {
  const fail = (msg) => {
    throw new PerfInputError(`invalid results: ${msg}`);
  };
  if (!isObject(results) || !isObject(results.gestures)) fail('"gestures" must be an object');
  if (results.environment !== undefined) validateEnvironment(results.environment, fail);
  const series = (name, key, value, size) => {
    if (!Array.isArray(value) || !value.every(isTime)) fail(`gesture "${name}": "${key}" must be an array of non-negative numbers`);
    if (size !== undefined && value.length !== size) fail(`gesture "${name}": "${key}" needs ${size} samples, got ${value.length}`);
    if (value.length > 0 && value.every((v) => v === 0)) fail(`gesture "${name}": "${key}" samples are all zero: a broken measurement`);
  };
  const observer = (name, key, value) => {
    if (value === BELOW || value === NOT_MEASURED) return;
    if (!isTime(value) || value === 0) fail(`gesture "${name}": "${key}" must be a positive number, "${BELOW}" or "${NOT_MEASURED}", got ${JSON.stringify(value)}`);
  };
  const consoleLog = (name, log) => {
    if (!isObject(log) || !Array.isArray(log.entries)) fail(`gesture "${name}": "console" needs an "entries" array`);
    if (!isCount(log.omitted)) fail(`gesture "${name}": console "omitted" must be a non-negative integer, got ${JSON.stringify(log.omitted)}`);
    for (const entry of log.entries) {
      if (!isObject(entry) || !CONSOLE_TYPES.includes(entry.type)) fail(`gesture "${name}": a console entry's "type" must be ${CONSOLE_TYPES.join(', ')}, got ${JSON.stringify(entry?.type)}`);
      if (!CONSOLE_PHASES.includes(entry.phase)) fail(`gesture "${name}": a console entry's "phase" must be ${CONSOLE_PHASES.join(' or ')}, got ${JSON.stringify(entry.phase)}`);
      if (typeof entry.text !== 'string') fail(`gesture "${name}": a console entry's "text" must be a string`);
      if (!Number.isInteger(entry.count) || entry.count < 1) fail(`gesture "${name}": a console entry's "count" must be a positive integer, got ${JSON.stringify(entry.count)}`);
    }
  };
  for (const [name, gesture] of Object.entries(results.gestures)) {
    if (!isObject(gesture)) fail(`gesture "${name}" is not an object`);
    if (gesture.console !== undefined) consoleLog(name, gesture.console);
    if (gesture.counted !== undefined && !isCountedList(gesture.counted)) fail(`gesture "${name}": "counted" must list some of ${COUNTERS.join(', ')}, each once`);
    if (gesture.counters !== undefined) {
      if (!isObject(gesture.counters)) fail(`gesture "${name}": "counters" must be an object`);
      for (const counter of COUNTERS) {
        if (!countedOf(gesture).includes(counter) && Object.hasOwn(gesture.counters, counter)) fail(`gesture "${name}": counter "${counter}" is not in "counted"`);
      }
      for (const [counter, readings] of Object.entries(gesture.counters)) {
        if (!Array.isArray(readings) || readings.length < 2 || !readings.every(isCount)) {
          fail(`gesture "${name}": counter "${counter}" needs at least 2 non-negative integer readings`);
        }
      }
    }
    if (gesture.samples !== undefined) series(name, 'samples', gesture.samples, SERIES_SIZE);
    if (gesture.samplesSecond !== undefined) series(name, 'samplesSecond', gesture.samplesSecond, SERIES_SIZE);
    if (gesture.cpu4x !== undefined) series(name, 'cpu4x', gesture.cpu4x);
    const domain = gesture.cpu4xDomain;
    if (domain !== undefined && domain !== NOT_SCALED && !DOMAINS.includes(domain)) {
      fail(`gesture "${name}": "cpu4xDomain" must be "thread", "wall" or "${NOT_SCALED}", got ${JSON.stringify(domain)}`);
    }
    if (gesture.cpu4x?.length && !DOMAINS.includes(domain)) fail(`gesture "${name}": 4x samples need the domain that scaled ("thread" or "wall"), got ${JSON.stringify(domain)}`);
    if (gesture.extra !== undefined) {
      if (!isObject(gesture.extra)) fail(`gesture "${name}": "extra" must be an object`);
      for (const key of ['eventMs', 'longestTaskMs']) if (gesture.extra[key] !== undefined) observer(name, key, gesture.extra[key]);
      const cal = gesture.extra.calibration;
      if (cal !== undefined && !(isObject(cal) && [cal.x1, cal.x4].every((t) => isObject(t) && isTime(t.threadMs) && isTime(t.wallMs)))) {
        fail(`gesture "${name}": "calibration" needs x1 and x4, each with threadMs and wallMs`);
      }
      // The declared domain must be one the recorded calibration scales in; "not scaled" only when neither does.
      if (cal !== undefined && domain !== undefined) {
        const scales = (d) => {
          const r = cal.x4[`${d}Ms`] / cal.x1[`${d}Ms`];
          return r >= SCALE_RANGE[0] && r <= SCALE_RANGE[1];
        };
        if (DOMAINS.includes(domain) && !scales(domain)) {
          fail(`gesture "${name}": "cpu4xDomain" is "${domain}" but the calibration's ${domain} ratio is outside [${SCALE_RANGE.join(', ')}]`);
        }
        if (domain === NOT_SCALED && DOMAINS.some(scales)) fail(`gesture "${name}": "cpu4xDomain" is "${NOT_SCALED}" but the calibration scales in ${DOMAINS.filter(scales).join(' and ')} time`);
      }
    }
  }
  return results;
}

/** The environment of the run: every field required, so a summary never shows a half-known machine. */
function validateEnvironment(env, fail) {
  if (!isObject(env)) fail('"environment" must be an object');
  if (typeof env.ci !== 'boolean') fail('environment: "ci" must be a boolean');
  if (!isText(env.cpu)) fail('environment: "cpu" must be the CPU model');
  if (!Number.isInteger(env.cores) || env.cores < 1) fail(`environment: "cores" must be a positive integer, got ${JSON.stringify(env.cores)}`);
  if (!(env.image === NOT_IN_CONTAINER || env.image === 'unknown' || (typeof env.image === 'string' && PINNED_IMAGE.test(env.image)))) {
    fail(`environment: "image" must be an image pinned by digest, "unknown" or "${NOT_IN_CONTAINER}", got ${JSON.stringify(env.image)}`);
  }
  if (!isText(env.chromium)) fail('environment: "chromium" must be the browser version');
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
  const overBudget = [];
  for (const name of Object.keys(results.gestures)) {
    if (!Object.hasOwn(budget.gestures, name)) {
      failures.push(`${name}: gesture without a budget line (add it to perf-budget.json)`, ...pageErrors(name, results.gestures[name]));
      rows.push({ name, counters: {}, median: null, threshold: '-', verdict: 'no budget line', ...reported(results.gestures[name]) });
    }
  }
  for (const [name, line] of Object.entries(budget.gestures)) {
    const gesture = Object.hasOwn(results.gestures, name) ? results.gestures[name] : undefined;
    if (!gesture) {
      failures.push(`${name}: budgeted gesture not measured`);
      rows.push({ name, counters: {}, median: null, threshold: line.time.threshold, verdict: 'not measured', ...reported(undefined) });
      continue;
    }
    const problems = [];
    const counters = {};
    // The lines over their limit (`overBudget`): a counter above its limit, a time that fails on the median of ten.
    const over = [];
    // A line that counts only some counters is valid for a gesture that declares the same ones (and a line that counts
    // them all, for a gesture that counts them all).
    if (gesture.counters !== undefined && !sameCounted(line, gesture)) {
      problems.push(`${name}: the budget line counts ${countedOf(line).join(', ')}, the gesture counts ${countedOf(gesture).join(', ')}`);
    }
    for (const [counter, budgetValue] of Object.entries(line.counters)) {
      const readings = gesture.counters?.[counter];
      if (!readings) {
        problems.push(`${name}: ${counter}: counter not measured`);
        continue;
      }
      const verdict = judgeCounter(name, counter, readings, budgetValue);
      counters[counter] = { value: verdict.value, budget: budgetValue, limit: limitFor(budgetValue) };
      if (!verdict.ok) problems.push(verdict.message);
      // Only a failure that carries its limit is an overrun (non-deterministic and not attached have none).
      if (!verdict.ok && verdict.limit !== undefined) over.push({ line: counter, ratio: verdict.value / verdict.limit });
    }
    // Every counter the harness measured is budgeted: a line that drops one would leave it unchecked (the components and
    // the nodes are compared above, through `counted`).
    for (const counter of Object.keys(gesture.counters ?? {})) {
      if (COUNTERS.includes(counter) || Object.hasOwn(line.counters, counter)) continue;
      const hint = KNOWN_COUNTERS.includes(counter) ? 'add it to perf-budget.json' : 'not a counter of the gate';
      problems.push(`${name}: ${counter}: measured counter without a budget line (${hint})`);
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
      } else if (time.status === 'fail') {
        problems.push(time.message);
        over.push({ line: 'time', ratio: time.median / line.time.threshold });
      }
    }
    // A page error is not a cost: it fails the gesture but does not put it in `overBudget` (no trace of it, part 0d).
    problems.push(...pageErrors(name, gesture));
    if (over.length) overBudget.push({ gesture: name, lines: over.map((o) => o.line), overrun: Math.max(...over.map((o) => o.ratio)) });
    failures.push(...problems);
    rows.push({
      name,
      counters,
      median: medianMs,
      threshold: line.time.threshold,
      verdict: problems.length === 0 ? 'pass' : secondSeries && problems.length === 1 ? 'second series' : 'FAIL',
      ...reported(gesture),
    });
  }
  const consoleLogs = Object.entries(results.gestures).map(([name, gesture]) => ({ gesture: name, log: gesture.console ?? null }));
  return { ok: failures.length === 0, failures, rows, needsSecondSeries, overBudget, environment: results.environment ?? null, consoleLogs };
}

/** The failures of the blocking console entries of a gesture (`blocksGesture`), one per group, on one line each. */
function pageErrors(name, gesture) {
  return (gesture.console?.entries ?? [])
    .filter(blocksGesture)
    .map((entry) => `${name}: page error during the measure (${entry.phase}): ${entry.text.replace(/\s*[\r\n]+\s*/g, ' ')}`);
}

/** What a row only reports (never part of a verdict): the 4x median and its domain, the observers, the calibration. */
function reported(gesture) {
  return {
    cpu4x: gesture?.cpu4x?.length ? median(gesture.cpu4x) : null,
    cpu4xDomain: gesture?.cpu4xDomain ?? null,
    eventMs: gesture?.extra?.eventMs ?? NOT_MEASURED,
    longestTaskMs: gesture?.extra?.longestTaskMs ?? NOT_MEASURED,
    calibration: gesture?.extra?.calibration ?? null,
  };
}

/**
 * Lines of `current` above (raised) or below (lowered) the same line of `base`. Removing a counter, a whole line
 * or `fixed` raises it (`after` is null for a removal). New gestures are `added`. Without a base (`null`: the base
 * branch has no budget yet) every line is new.
 */
export function compareBudgets(base, current) {
  validateBudget(current);
  if (base === null) return { raised: [], lowered: [], added: Object.keys(current.gestures), noBase: true };
  validateBudget(base);
  const raised = [];
  const lowered = [];
  const added = [];
  const note = (label, before, after) => {
    if (after > before) raised.push({ label, before, after });
    else if (after < before) lowered.push({ label, before, after });
  };
  for (const [name, old] of Object.entries(base.gestures)) {
    const line = Object.hasOwn(current.gestures, name) ? current.gestures[name] : undefined;
    if (!line) {
      raised.push({ label: `${name} (whole line)`, before: 'present', after: null });
      continue;
    }
    for (const counter of Object.keys(old.counters)) {
      // `components` and `nodes` are required (validateBudget refuses a line without them); a removed optional counter
      // (per row, first frame) is no longer checked, so it is raised.
      if (!Object.hasOwn(line.counters, counter)) raised.push({ label: `${name} ${counter}`, before: old.counters[counter], after: null });
      else note(`${name} ${counter}`, old.counters[counter], line.counters[counter]);
    }
    note(`${name} time (ms)`, old.time.threshold, line.time.threshold);
    if (old.time.fixed && !line.time.fixed) raised.push({ label: `${name} fixed`, before: true, after: false });
  }
  for (const name of Object.keys(current.gestures)) if (!Object.hasOwn(base.gestures, name)) added.push(name);
  return { raised, lowered, added };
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
    const current = Object.hasOwn(budget.gestures, name) ? budget.gestures[name] : undefined;
    const counters = {};
    for (const [counter, readings] of Object.entries(gesture.counters ?? {})) {
      if (!KNOWN_COUNTERS.includes(counter)) continue;
      const budgeted = current?.counters[counter];
      const verdict = judgeCounter(name, counter, readings, budgeted ?? 0);
      if (verdict.value === null || (verdict.value === 0 && budgeted > 0)) throw new PerfInputError(verdict.message);
      if (budgeted !== undefined && verdict.value > budgeted) {
        counters[counter] = budgeted;
        wouldRaise.push({ label: `${name} ${counter}`, current: budgeted, proposed: verdict.value });
      } else counters[counter] = verdict.value;
    }
    // What the line counts: what the gesture declares when it was measured, else what the current line counts.
    const counted = gesture.counters !== undefined ? gesture.counted : current?.counted;
    for (const [counter, value] of Object.entries(current?.counters ?? {})) {
      if (counters[counter] === undefined && (!COUNTERS.includes(counter) || countedOf({ counted }).includes(counter))) counters[counter] = value;
    }
    let time = current?.time;
    if (gesture.samples) {
      // A fixed line holds 200 ms, so a slower measure always lands in the "raise" branch and keeps the line.
      const m = median([...gesture.samples, ...(gesture.samplesSecond ?? [])]);
      const candidate = m < FIXED_THRESHOLD_MS ? { threshold: FIXED_THRESHOLD_MS, fixed: true } : { threshold: Math.ceil(m * TIME_MARGIN) };
      if (current && candidate.threshold > current.time.threshold) {
        time = current.time;
        wouldRaise.push({ label: `${name} time (ms)`, current: current.time.threshold, proposed: candidate.threshold });
      } else time = candidate;
    }
    if (!time) throw new PerfInputError(`${name}: no time samples and no current budget line to propose from`);
    proposed.gestures[name] = { ...(counted ? { counted: [...counted] } : {}), counters, time };
  }
  for (const [name, line] of Object.entries(budget.gestures)) if (!Object.hasOwn(proposed.gestures, name)) proposed.gestures[name] = line;
  // A proposal that `check` would refuse is never written: a new gesture must measure every counter.
  try {
    validateBudget(proposed);
  } catch (error) {
    throw new PerfInputError(`cannot propose a budget line: ${error.message}`);
  }
  return { proposed, wouldRaise };
}

/**
 * The verdict file of `--verdict` (read by scripts/perf-trace.mjs): whether the check passed, and the gestures over
 * budget in budget order, each with its failed lines (counter names or `time`) and its overrun, the largest
 * measured / limit ratio of those lines.
 */
export const verdictOf = (report) => ({ version: 1, ok: report.ok, overBudget: report.overBudget });

const cell = (s) => String(s).replace(/\|/g, '\\|');
/** A text of the page in a table cell: HTML escaped, `|` escaped, line breaks as `<br>`. */
const textCell = (s) => cell(String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).replace(/\r\n|\r|\n/g, '<br>');

/** The "Browser console" section: every recorded group, the groups left out, the gestures without a recorded console. */
function consoleLines(logs) {
  if (logs.every((l) => l.log === null)) return ['Console not recorded.'];
  const rows = logs.flatMap(({ gesture, log }) =>
    (log?.entries ?? []).map((e) => `| ${cell(gesture)} | ${e.type} | ${e.phase} | ${e.count} | ${blocksGesture(e) ? 'yes' : 'no'} | ${textCell(e.text)} |`),
  );
  const lines = rows.length ? ['| Gesture | Type | Phase | Count | Blocking | Text |', '| --- | --- | --- | --- | --- | --- |', ...rows] : ['No console entry.'];
  const omitted = logs.filter((l) => l.log?.omitted > 0);
  if (omitted.length) lines.push('', ...omitted.map((l) => `- ${cell(l.gesture)}: ${l.log.omitted} more groups left out (at most ${CONSOLE_GROUP_LIMIT} per gesture)`));
  const missing = logs.filter((l) => l.log === null).map((l) => cell(l.gesture));
  if (missing.length) lines.push('', `Console not recorded: ${missing.join(', ')}.`);
  return lines;
}

/** The run environment, above the table. */
function environmentLines(env) {
  if (!env) return ['Environment: not recorded.'];
  return [
    `- Run: ${env.ci ? 'CI job' : 'local'}`,
    `- CPU: ${cell(env.cpu)} (${env.cores} cores)`,
    `- Container image: ${cell(env.image)}`,
    `- Chromium: ${cell(env.chromium)}`,
  ];
}

/** x4 / x1 of the calibration loop in one domain. */
const ratio = (cal, d) => (cal.x1[d] > 0 ? (cal.x4[d] / cal.x1[d]).toFixed(2) : '-');

/** Markdown summary: the environment, one row per gesture, then the raised and the lowered budget lines in their own sections. */
export function renderSummary(report, changes) {
  const lines = ['## Performance budget', '', ...environmentLines(report.environment), ''];
  lines.push(
    '| Gesture | Counters | x1 median (ms) | Threshold (ms) | Verdict | x4 median (ms) | x4 domain | Event (ms) | Longest task (ms) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const row of report.rows) {
    const counters =
      Object.entries(row.counters)
        .sort(([a], [b]) => KNOWN_COUNTERS.indexOf(a) - KNOWN_COUNTERS.indexOf(b))
        .map(([k, c]) => `${k} ${c.value}/${c.budget} (limit ${c.limit})`)
        .join(', ') || '-';
    // "not scaled": the 4x rate showed in neither domain, so there is no number to report.
    const x4 = row.cpu4xDomain === NOT_SCALED ? NOT_SCALED : (row.cpu4x ?? '-');
    lines.push(`| ${cell(row.name)} | ${counters} | ${row.median ?? '-'} | ${row.threshold} | ${row.verdict} | ${x4} | ${row.cpu4xDomain ?? '-'} | ${row.eventMs} | ${row.longestTaskMs} |`);
  }
  const calibrated = report.rows.filter((row) => row.calibration);
  if (calibrated.length) {
    lines.push('', '### CPU 4x calibration (fixed loop, ms: x1 -> x4, ratio)', '');
    for (const { name, calibration: c } of calibrated) {
      lines.push(`- ${cell(name)}: thread ${c.x1.threadMs} -> ${c.x4.threadMs} (${ratio(c, 'threadMs')}), wall ${c.x1.wallMs} -> ${c.x4.wallMs} (${ratio(c, 'wallMs')})`);
    }
  }
  if (changes) {
    if (changes.noBase) lines.push('', 'No base budget: every line is considered new.');
    if (changes.warning) lines.push('', `Warning: ${changes.warning}`);
    lines.push('', '### Raised budget lines', '');
    lines.push(...(changes.raised.length ? changes.raised.map((c) => `- ${c.label}: ${c.before} -> ${c.after ?? 'removed'}`) : ['None.']));
    lines.push('', '### Lowered budget lines', '');
    lines.push(...(changes.lowered.length ? changes.lowered.map((c) => `- ${c.label}: ${c.before} -> ${c.after}`) : ['None.']));
  }
  lines.push('', '### Browser console', '', ...consoleLines(report.consoleLogs ?? []));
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
    if (key === '--allow-local-times') {
      opts.allowLocalTimes = true;
      i--;
      continue;
    }
    if (!['--results', '--budget', '--base', '--base-git', '--out', '--verdict'].includes(key) || !args[i + 1]) throw new PerfInputError(`bad argument ${key}`);
    opts[key.slice(2)] = key === '--base-git' ? args[i + 1] : resolve(args[i + 1]);
  }
  if (opts.base && opts['base-git']) throw new PerfInputError('--base and --base-git are exclusive');
  return opts;
}

/**
 * The budget of a git ref (`--base-git`, the CI job: the base branch, fetched): `null` when the ref has no
 * perf-budget.json yet (the first budget), an error when the ref itself is unknown (a base that was not fetched must
 * not pass as "no base budget": once the base has a budget, raised lines are always reported).
 */
export function readBaseFromGit(ref, cwd = process.cwd()) {
  const shown = spawnSync('git', ['show', `${ref}:perf-budget.json`], { cwd, encoding: 'utf8' });
  if (shown.status === 0) {
    try {
      return JSON.parse(shown.stdout);
    } catch (error) {
      throw new PerfInputError(`base budget of ${ref} is not valid JSON (${error.message})`);
    }
  }
  const known = spawnSync('git', ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, encoding: 'utf8' });
  if (known.status !== 0) throw new PerfInputError(`base ref not found: ${ref} (fetch it before the check)`);
  return null;
}

/** Results with every time removed: the times of a run that is not the CI job never become thresholds. */
const withoutTimes = (results) => ({
  ...results,
  gestures: Object.fromEntries(
    Object.entries(results.gestures).map(([name, gesture]) => {
      const rest = { ...gesture };
      for (const key of ['samples', 'samplesSecond', 'cpu4x']) delete rest[key];
      return [name, rest];
    }),
  ),
});

export function run(argv, env = process.env) {
  const [command, ...rest] = argv;
  if (!['check', 'propose', 'summary'].includes(command)) throw new PerfInputError('Usage: perf-budget.mjs <check|propose|summary> --results <file> [--budget <file>] [--base <file> | --base-git <ref>] [--out <file>] [--allow-local-times]');
  const opts = parseArgs(rest);
  if (opts.verdict && command !== 'check') throw new PerfInputError('--verdict is an option of check only');
  if (!opts.results) throw new PerfInputError('--results <file> is required');
  const budgetPath = opts.budget ?? DEFAULT_BUDGET;
  const results = readJson(opts.results, 'results');
  const budget = readJson(budgetPath, 'budget');
  const out = [];
  if (command === 'propose') {
    const ciTimes = results.environment?.ci === true || opts.allowLocalTimes === true;
    const { proposed, wouldRaise } = proposeBudget(ciTimes ? results : withoutTimes(validateResults(results)), budget);
    const target = opts.out ?? resolve('perf-budget.proposed.json');
    const same = (a, b) => a === b || (existsSync(a) && existsSync(b) && realpathSync(a) === realpathSync(b));
    if (same(target, budgetPath) || same(target, DEFAULT_BUDGET)) throw new PerfInputError('--out must not be a budget file: raising a line is a manual, explained edit');
    writeFileSync(target, `${JSON.stringify(proposed, null, 2)}\n`);
    out.push(`Proposed budget written to ${target}`);
    if (!ciTimes) out.push('Local results: every time threshold is kept from the current budget (--allow-local-times overrides it; say so in the PR).');
    if (wouldRaise.length) {
      out.push('Would raise (kept at the current value):');
      for (const w of wouldRaise) out.push(`  ${w.label}: ${w.current} -> ${w.proposed}`);
    }
    return { code: 0, out, err: [] };
  }
  const report = checkResults(results, budget);
  const baseMissing = opts.base && !existsSync(opts.base);
  const gitBase = opts['base-git'] ? readBaseFromGit(opts['base-git']) : undefined;
  const changes = opts.base
    ? compareBudgets(baseMissing ? null : readJson(opts.base, 'base budget'), budget)
    : gitBase !== undefined
      ? compareBudgets(gitBase, budget)
      : undefined;
  if (baseMissing) changes.warning = `the base budget file was not found (${opts.base}): check the --base path`;
  if (gitBase === null) changes.warning = `${opts['base-git']} has no perf-budget.json yet: every line is new`;
  const summary = renderSummary(report, changes);
  if (command === 'summary') return { code: 0, out: [summary], err: [] };
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
  if (opts.verdict) writeFileSync(opts.verdict, `${JSON.stringify(verdictOf(report), null, 2)}\n`);
  for (const row of report.rows) if (row.verdict === 'pass') out.push(`ok   ${row.name}`);
  return { code: report.ok ? 0 : 1, out, err: [...(changes?.warning ? [`WARN ${changes.warning}`] : []), ...report.failures.map((f) => `FAIL ${f}`)] };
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
