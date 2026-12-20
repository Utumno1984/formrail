import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXED_GESTURES, diagnosisPlan, runDiagnosis, selfTest, summaryAppender, summaryLine, type TraceAnalysis } from '../../scripts/perf-trace.mjs';
import { resultsDir, resultsFile, type Gesture } from '../helpers/perf';
import { GESTURES, LIST_SIMPLE, openList } from '../perf/gestures';
import { gestureNamed, traceGesture } from './trace';

// #1112, part 0d: the diagnosis of a red `perf` gate. Runs in the `perf-trace` project only, AFTER the budget check
// (never during the measure: a trace slows the page down). The first test is the diagnosis itself (PERF_TRACE: the
// verdict of a red check; PERF_TRACE_GESTURES: a local run; neither: nothing to trace); the others prove, on every run,
// that the diagnosis still records a usable trace, so a change that breaks it is red on the pull request that makes it.

const hashOf = (file: string) => (existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : 'absent');
const watched = () => [resultsFile(), resolve('perf-budget.json')];
let before: string[] = [];
test.beforeAll(() => {
  before = watched().map(hashOf);
});

test('diagnosis: the gestures over budget', async ({ context }) => {
  await runDiagnosis(diagnosisPlan(process.env), {
    dir: resultsDir(),
    trace: (name, file) => traceGesture(context, gestureNamed(GESTURES, name), file),
    append: summaryAppender(process.env),
  });
});

// The self-test's trace, read by the two tests after it (one worker, in file order): one recording for the three.
let self: { dir: string; file: string; analysis: TraceAnalysis } | undefined;

test('self-test: the diagnosis records a usable trace', async ({ context }) => {
  // Not caught: an unusable trace (no JS samples, no input event, a page load in the window) fails the run.
  self = await selfTest((name, file) => traceGesture(context, gestureNamed(GESTURES, name), file));
  expect(self.dir.startsWith(tmpdir())).toBe(true);
  expect(existsSync(self.dir)).toBe(false);
});

test('a traced gesture leaves a trace of its own window', () => {
  expect(self, 'the self-test trace').toBeDefined();
  expect(self?.file).toBe(join(self?.dir ?? '', 'traces', 'list-20-simple.json'));
  // The one click of the gesture, and nothing of the page load before it.
  expect(self?.analysis.inputs).toEqual(['click']);
  expect(self?.analysis.loadEvents).toBe(0);
});

test('the trace holds what the DevTools Performance panel needs', () => {
  expect(self?.analysis.problems).toEqual([]);
  expect(self?.analysis.frameUrl).toContain(`id=${LIST_SIMPLE}`);
  expect(self?.analysis.profiles).toBeGreaterThan(0);
  expect(self?.analysis.chunks).toBeGreaterThan(0);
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
