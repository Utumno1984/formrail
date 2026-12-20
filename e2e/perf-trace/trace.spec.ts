import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { frameResolver, markWindow, measuredThread, profileLines, selfTimeProfile, traceProfileLines, type SelfTimeProfile } from '../../scripts/perf-profile.mjs';
import { FIXED_GESTURES, diagnosisPlan, runDiagnosis, selfTest, summaryAppender, summaryLine, type TraceAnalysis } from '../../scripts/perf-trace.mjs';
import { resultsDir, resultsFile, type Gesture } from '../helpers/perf';
import { CALIBRATION, GESTURES, calibration, openList } from '../perf/gestures';
import { gestureNamed, traceGesture } from './trace';

// #1112, part 0d: the diagnosis of a red `perf` gate. Runs in the `perf-trace` project only, AFTER the budget check
// (never during the measure: a trace slows the page down). The first test is the diagnosis itself (PERF_TRACE: the
// verdict of a red check; PERF_TRACE_GESTURES: a local run; neither: nothing to trace); the others prove, on every run,
// that the diagnosis still records a usable trace, so a change that breaks it is red on the pull request that makes it.

const hashOf = (file: string) => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : 'absent');
const watched = () => [resultsFile(), resolve('perf-budget.json')];
let before: string[] = [];
// Part 0f: the frames of a trace are named from the hidden source maps of the served build (PERF_SOURCEMAPS=1), read
// once for the whole run.
const resolveFrame = frameResolver(resolve('storybook-static'));
test.beforeAll(() => {
  before = watched().map(hashOf);
});

test('diagnosis: the gestures over budget', async ({ context }) => {
  await runDiagnosis(diagnosisPlan(process.env), {
    dir: resultsDir(),
    trace: (name, file) => traceGesture(context, gestureNamed(GESTURES, name), file),
    append: summaryAppender(process.env),
    profile: (file) => traceProfileLines(file, resolveFrame),
  });
});

// The self-test's trace, read by the tests after it (one worker, in file order): one recording for all of them. The
// gesture is the calibration story's "Open" burning 100 ms in `perfProbeBusy` (packages/core/src/internal/perf-probe.ts)
// before it renders, so the same trace proves the diagnosis records a usable trace (part 0d) and that its function list
// names that function first (part 0f), without a further gesture in the step's time budget (FIXED_GESTURES).
const SELF_TEST: Gesture = { ...calibration(), name: 'calibration-busy', args: 'busyMs:100' };
let self: { dir: string; file: string; analysis: TraceAnalysis } | undefined;
let selfProfile: SelfTimeProfile | undefined;

test('self-test: the diagnosis records a usable trace', async ({ context }) => {
  // Not caught: an unusable trace (no JS samples, no input event, a page load in the window) fails the run.
  self = await selfTest(async (name, file) => {
    await traceGesture(context, gestureNamed([SELF_TEST], name), file);
    // Read before selfTest deletes its directory.
    selfProfile = selfTimeProfile(JSON.parse(readFileSync(file, 'utf8')), resolveFrame);
  }, SELF_TEST.name);
  expect(self.dir.startsWith(tmpdir())).toBe(true);
  expect(existsSync(self.dir)).toBe(false);
});

test('a traced gesture leaves a trace of its own window', () => {
  expect(self, 'the self-test trace').toBeDefined();
  expect(self?.file).toBe(join(self?.dir ?? '', 'traces', `${SELF_TEST.name}.json`));
  // The one click of the gesture, and nothing of the page load before it.
  expect(self?.analysis.inputs).toEqual(['click']);
  expect(self?.analysis.loadEvents).toBe(0);
});

test('the trace holds what the DevTools Performance panel needs', () => {
  expect(self?.analysis.problems).toEqual([]);
  expect(self?.analysis.frameUrl).toContain(`id=${CALIBRATION}`);
  expect(self?.analysis.profiles).toBeGreaterThan(0);
  expect(self?.analysis.chunks).toBeGreaterThan(0);
});

test('self-test: a function that burns 100 ms is the first of the list', () => {
  // The list must name it first, with its original name and file, or the function list of a red gate means nothing.
  expect(selfProfile, 'the self-test function list').toBeDefined();
  const append = summaryAppender(process.env);
  append('- self-test, a function that burns 100 ms:');
  for (const line of profileLines(selfProfile!)) append(line);
  expect(selfProfile?.reason).toBeUndefined();
  expect(selfProfile?.functions?.[0]).toMatchObject({ name: 'perfProbeBusy', file: 'packages/core/src/internal/perf-probe.ts' });
  expect(selfProfile?.functions?.[0]?.ms).toBeGreaterThanOrEqual(50);
});

test('the marks of the window reach the trace of every gesture of a context, not only the first', async ({ context }) => {
  // The clock of a context is installed by its first gesture: the page of the next one must still keep the real `performance`.
  const dir = mkdtempSync(join(tmpdir(), 'perf-trace-marks-'));
  try {
    for (const name of ['first', 'second', 'third']) {
      const file = join(dir, `${name}.json`);
      await traceGesture(context, { ...SELF_TEST, args: 'busyMs:1' }, file);
      const events = JSON.parse(readFileSync(file, 'utf8')).traceEvents;
      const thread = measuredThread(events);
      expect(thread, `${name}: the measured thread`).not.toBeNull();
      expect(markWindow(events, thread!), `${name}: the marks of the window`).not.toBeNull();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a gesture that fails does not stop the other traces', async ({ context }) => {
  const base = openList(20, false);
  const fixtures: Gesture[] = [
    // Fails after tracing started: the recording must be stopped, or the next gesture cannot start its own.
    { ...base, name: 'act-throws', act: async () => Promise.reject(new Error('the gesture threw')) },
    // Fails in its own set-up, before tracing.
    { ...base, name: 'prepare-throws', prepare: async () => Promise.reject(new Error('the prepare threw')) },
    ...GESTURES,
  ];
  const dir = mkdtempSync(join(tmpdir(), 'perf-trace-fail-'));
  const lines: string[] = [];
  try {
    const entries = ['unknown-gesture', 'act-throws', 'prepare-throws', 'list-20-simple'].map((gesture) => ({ gesture, lines: [], overrun: null }));
    await runDiagnosis(
      { kind: 'trace', traced: entries, skipped: [] },
      { dir, trace: (name, file) => traceGesture(context, gestureNamed(fixtures, name), file), append: (l) => lines.push(l) },
    );
    const body = lines.filter((l) => l.startsWith('- '));
    expect(body).toHaveLength(4);
    // The step's time budget counts these three gestures that open a page, and the self-test's one.
    expect(entries.length - 1 + 1).toBe(FIXED_GESTURES);
    expect(body[0]).toMatch(/^- unknown-gesture: no trace: unknown gesture "unknown-gesture"/);
    expect(body[1]).toBe(summaryLine.failed(entries[1]!, new Error('the gesture threw')));
    expect(body[2]).toBe(summaryLine.failed(entries[2]!, new Error('the prepare threw')));
    expect(body[3]).toMatch(/^- list-20-simple: `traces\/list-20-simple\.json`, \d+\.\d MB$/);
    expect(existsSync(join(dir, 'traces', 'act-throws.json')), 'no partial trace of the failed gesture').toBe(false);
    expect(existsSync(join(dir, 'traces', 'list-20-simple.json'))).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the trace run leaves the results file unchanged', () => {
  expect(watched().map(hashOf)).toEqual(before);
});
