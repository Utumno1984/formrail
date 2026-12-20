// Diagnosis of a red `perf` gate (#1112, part 0d): which gestures to trace, how big a trace may be, what the "Traces"
// section of the job summary says, and what a trace must hold to open in the Performance panel of Chrome DevTools.
// Pure functions and the loop that calls a tracer; the tracing itself is e2e/perf-trace/trace.ts (Playwright), run by
// the `perf-trace` project AFTER `perf-budget.mjs check`, never during the measure (a trace slows the page down).
//
// Inputs of a trace run (env):
//   PERF_TRACE=<verdict file>          the CI job, only after a red check (perf-budget.mjs check --verdict <file>)
//   PERF_TRACE_GESTURES=<name>[,<name>] a local run (npm run perf:trace -- <name>[,<name>])
// Neither: the check was green, nothing is traced (the self-test still runs).
//
// Verdict file: { "version": 1, "ok": false, "overBudget": [{ "gesture": "<name>", "lines": ["components", "time"],
//                 "overrun": 1.04 }] } (the largest measured / limit ratio of the failed lines, always above 1).
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** At most this many gestures are traced in one run (the largest overruns). */
export const TRACE_LIMIT = 5;
export const MB = 1024 * 1024;
/** A trace above this size (bytes, before compression) is deleted; exactly this size is kept. */
export const TRACE_MAX_BYTES = 25 * MB;
/**
 * Each gesture of a trace run is stopped after this (ms), so five of them and the fixed ones fit the 4-minute limit of
 * the Diagnosis step (scripts/ci-timeouts.test.mjs). A gesture's own waits stop earlier (end state 15 s).
 */
export const GESTURE_CAP_MS = 20_000;
/**
 * Gestures every trace run opens whatever the verdict (e2e/perf-trace/trace.spec.ts): the two self-tests' ones (a usable
 * trace, part 0d; the function list, part 0f), and the three of the failing-gesture test that reach a page (the unknown
 * name fails before any page).
 */
export const FIXED_GESTURES = 5;
/** Playwright's start and the web server's start (the build is already made: the server only serves it), in ms. */
export const STEP_START_ALLOWANCE_MS = 40_000;
/** The categories of a DevTools Performance recording. */
export const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'v8.execute',
  'disabled-by-default-v8.cpu_profiler',
  'blink.user_timing',
  'latencyInfo',
];
/** A gesture name is a budget line name; it becomes a file name, so it holds no path separator. */
const GESTURE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const COUNTER_OR_TIME = /^(components|nodes|time)$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Checks a verdict file's content; a malformed one fails with its path. */
export function validateVerdict(verdict, path) {
  const fail = (msg) => {
    throw new Error(`malformed verdict file ${path}: ${msg}`);
  };
  if (!isObject(verdict)) fail('not an object');
  if (verdict.version !== 1) fail('version must be 1');
  if (typeof verdict.ok !== 'boolean') fail('"ok" must be a boolean');
  if (!Array.isArray(verdict.overBudget)) fail('"overBudget" must be an array');
  for (const [i, entry] of verdict.overBudget.entries()) {
    if (!isObject(entry)) fail(`entry ${i} is not an object`);
    if (typeof entry.gesture !== 'string' || !GESTURE_NAME.test(entry.gesture)) fail(`entry ${i}: "gesture" must be a gesture name, got ${JSON.stringify(entry.gesture)}`);
    if (!Array.isArray(entry.lines) || entry.lines.length === 0 || !entry.lines.every((l) => COUNTER_OR_TIME.test(l))) {
      fail(`entry ${i}: "lines" must list counter names or "time"`);
    }
    if (typeof entry.overrun !== 'number' || !Number.isFinite(entry.overrun) || entry.overrun <= 1) fail(`entry ${i}: "overrun" must be a number above 1`);
  }
  if (verdict.ok && verdict.overBudget.length) fail('"ok" is true with gestures over budget');
  return verdict;
}

/** The gestures to trace: the TRACE_LIMIT largest overruns, largest first (ties keep the verdict's order); the rest skipped. */
export function chooseGestures(overBudget) {
  const ranked = overBudget
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => (b.entry.overrun > a.entry.overrun ? 1 : b.entry.overrun < a.entry.overrun ? -1 : a.index - b.index))
    .map((x) => x.entry);
  return { traced: ranked.slice(0, TRACE_LIMIT), skipped: ranked.slice(TRACE_LIMIT) };
}

/**
 * What a trace run does, from its env: `clean` (no input: the check was green), `no-verdict` (the check ended without a
 * verdict file: invalid input), `empty` (nothing over budget; `ok` says whether the check passed), or `trace`.
 */
export function diagnosisPlan(env = process.env) {
  if (env.PERF_TRACE_GESTURES) {
    const names = env.PERF_TRACE_GESTURES.split(',').map((n) => n.trim()).filter(Boolean);
    const entries = names.map((gesture) => ({ gesture, lines: [], overrun: null }));
    return { kind: 'trace', traced: entries.slice(0, TRACE_LIMIT), skipped: entries.slice(TRACE_LIMIT) };
  }
  if (!env.PERF_TRACE) return { kind: 'clean' };
  if (!existsSync(env.PERF_TRACE)) return { kind: 'no-verdict' };
  let verdict;
  try {
    verdict = JSON.parse(readFileSync(env.PERF_TRACE, 'utf8'));
  } catch (error) {
    throw new Error(`malformed verdict file ${env.PERF_TRACE}: not valid JSON (${error.message})`);
  }
  validateVerdict(verdict, env.PERF_TRACE);
  if (verdict.overBudget.length === 0) return { kind: 'empty', ok: verdict.ok };
  return { kind: 'trace', ...chooseGestures(verdict.overBudget) };
}

/** The size decision: a trace of exactly TRACE_MAX_BYTES is kept. */
export const tooBig = (bytes) => bytes > TRACE_MAX_BYTES;

const mb = (bytes) => (bytes / MB).toFixed(1);

/** Deletes a trace above the size limit; returns its size and whether it was kept. */
export function settleTrace(file) {
  const bytes = statSync(file).size;
  if (tooBig(bytes)) {
    rmSync(file, { force: true });
    return { bytes, kept: false };
  }
  return { bytes, kept: true };
}

/** The section header: where the traces are and how to open one. */
export const SUMMARY_HEADER = [
  '',
  '### Traces',
  '',
  'Chromium performance traces of the gestures over budget, in the `perf-traces-<attempt>` artefact of this run: download it, then in Chrome DevTools open the Performance panel and use "Load profile". Times inside a trace are inflated by the recording; the verdict is the measure above.',
  '',
];

const linesOf = (entry) => (entry.lines.length ? `, over budget on ${entry.lines.join(', ')} (overrun x${entry.overrun.toFixed(3)})` : '');

/** One summary line per outcome. */
export const summaryLine = {
  kept: (entry, bytes) => `- ${entry.gesture}: \`traces/${entry.gesture}.json\`, ${mb(bytes)} MB${linesOf(entry)}`,
  dropped: (entry, bytes) => `- ${entry.gesture}: trace not kept: ${mb(bytes)} MB, above ${TRACE_MAX_BYTES / MB} MB`,
  failed: (entry, error) => `- ${entry.gesture}: no trace: ${String(error?.message ?? error).split('\n')[0]}`,
  skipped: (entry) => `- ${entry.gesture}: not traced (limit of ${TRACE_LIMIT})`,
  clean: '- nothing over budget',
  noVerdict: '- no verdict: nothing traced',
  emptyAfterFailure: '- nothing over budget to trace; the check failed for another reason (see above)',
};

/** An appender to the job summary (when set) and the console. */
export const summaryAppender = (env = process.env) => (line) => {
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
  console.log(line);
};

/**
 * Runs the plan: the header first, then one line per gesture as soon as it is traced (a step stopped by its time limit
 * still explains what it did), then the skipped ones. `trace(name, file)` writes the trace of one gesture; whatever it
 * throws is that gesture's line, the next gesture is still traced, and a partial file is never kept. `profile(file)`
 * (part 0f, scripts/perf-profile.mjs) gives the lines of its function list, read before a trace over the size limit
 * is deleted and printed under the gesture's line.
 */
export async function runDiagnosis(plan, { dir, trace, append, profile = () => [] }) {
  for (const line of SUMMARY_HEADER) append(line);
  if (plan.kind === 'clean') return append(summaryLine.clean);
  if (plan.kind === 'no-verdict') return append(summaryLine.noVerdict);
  if (plan.kind === 'empty') return append(plan.ok ? summaryLine.clean : summaryLine.emptyAfterFailure);
  for (const entry of plan.traced) {
    const file = join(dir, 'traces', `${entry.gesture}.json`);
    try {
      await trace(entry.gesture, file);
      const list = profile(file);
      const { bytes, kept } = settleTrace(file);
      append(kept ? summaryLine.kept(entry, bytes) : summaryLine.dropped(entry, bytes));
      for (const line of list) append(line);
    } catch (error) {
      rmSync(file, { force: true });
      append(summaryLine.failed(entry, error));
    }
  }
  for (const entry of plan.skipped) append(summaryLine.skipped(entry));
}

/** The events a DevTools Performance recording needs, or the reason it cannot be used. */
export function analyseTrace(trace) {
  const problems = [];
  const events = isObject(trace) && Array.isArray(trace.traceEvents) ? trace.traceEvents : null;
  if (!events) return { problems: ['no "traceEvents" array'] };
  const started = events.find((e) => e.name === 'TracingStartedInBrowser');
  const frame = started?.args?.data?.frames?.find((f) => typeof f.url === 'string' && f.url.includes('/iframe.html'));
  if (!started) problems.push('no TracingStartedInBrowser event');
  else if (!frame) problems.push('TracingStartedInBrowser names no story frame');
  const mainThread = events.find((e) => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && e.pid === frame?.processId);
  if (frame && !mainThread) problems.push(`no renderer main thread for process ${frame.processId}`);
  const onMain = (e) => mainThread && e.pid === mainThread.pid && e.tid === mainThread.tid;
  // The JS samples (ProfileChunk) are written by V8's profiler thread; they belong to the profile of the main thread
  // that has their id, in the same process.
  const profileIds = new Set(events.filter((e) => e.name === 'Profile' && onMain(e)).map((e) => e.id));
  const profiles = profileIds.size;
  const chunks = events.filter((e) => e.name === 'ProfileChunk' && e.pid === mainThread?.pid && profileIds.has(e.id)).length;
  if (mainThread && profiles === 0) problems.push('no Profile event on the renderer main thread');
  if (mainThread && chunks === 0) problems.push('no ProfileChunk event on the renderer main thread (no JS samples)');
  const inputs = events.filter((e) => e.name === 'EventDispatch' && ['click', 'keydown'].includes(e.args?.data?.type) && (!started || e.ts >= started.ts));
  if (inputs.length === 0) problems.push('no click or keydown EventDispatch in the recorded window');
  // Events of a page load: the window starts on a loaded, quiet page.
  const load = events.filter(
    (e) => ['ParseHTML', 'MarkDOMContent', 'MarkLoad', 'navigationStart'].includes(e.name) || (e.name === 'ResourceSendRequest' && String(e.args?.data?.url).includes('/iframe.html')),
  );
  if (load.length) problems.push(`page load events in the window: ${[...new Set(load.map((e) => e.name))].join(', ')}`);
  return { problems, frameUrl: frame?.url ?? null, profiles, chunks, inputs: inputs.map((e) => e.args.data.type), loadEvents: load.length };
}

/** Throws unless the trace is a usable DevTools recording. */
export function assertDevtoolsTrace(trace, file) {
  const { problems } = analyseTrace(trace);
  if (problems.length) throw new Error(`${file}: not a usable DevTools trace: ${problems.join('; ')}`);
}

/**
 * The self-test of the diagnosis: `trace(name, file)` traces `gesture` into a temporary directory under the OS one, the
 * trace must be usable, and the directory is always removed. Never caught: a broken diagnosis fails the run.
 */
export async function selfTest(trace, gesture = 'list-20-simple') {
  const dir = mkdtempSync(join(tmpdir(), 'perf-trace-self-'));
  try {
    const file = join(dir, 'traces', `${gesture}.json`);
    await trace(gesture, file);
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    assertDevtoolsTrace(parsed, file);
    return { dir, file, bytes: statSync(file).size, analysis: analyseTrace(parsed) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
