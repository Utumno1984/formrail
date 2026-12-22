import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { measureOnce } from '../e2e/helpers/perf.ts';
import { traceGesture } from '../e2e/perf-trace/trace.ts';
import { MARK_END, MARK_START } from './perf-profile.mjs';
import {
  MB,
  SUMMARY_HEADER,
  TRACE_LIMIT,
  TRACE_MAX_BYTES,
  analyseTrace,
  assertDevtoolsTrace,
  chooseGestures,
  diagnosisPlan,
  runDiagnosis,
  selfTest,
  settleTrace,
  validateVerdict,
} from './perf-trace.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'perf-trace-test-'));
const entry = (gesture, overrun, lines = ['components']) => ({ gesture, lines, overrun });
const verdictFile = (dir, verdict) => {
  const file = join(dir, 'verdict.json');
  writeFileSync(file, typeof verdict === 'string' ? verdict : JSON.stringify(verdict));
  return file;
};

/**
 * A recording fake of a Playwright context, page and CDP session: every call the harness makes, in order. The page
 * functions are told apart by what they do (their source), the way the harness passes them to `evaluate`.
 */
function fakeContext() {
  const calls = [];
  // The mode each init script was installed with (kept apart from `calls`: the measure's call order is pinned there).
  const hookModes = [];
  // The page functions the harness passed, to be run for real by a test (the calls above only name them).
  const initScripts = [];
  const markFns = [];
  let metrics = 0;
  const evaluateName = (fn) => {
    const src = String(fn);
    if (fn.name === 'readPage') return 'readPage';
    if (fn.name === 'endStateInPage') return 'endState';
    if (fn.name === 'waitForEndState') return 'waitFor';
    if (src.includes('document.fonts.ready')) return 'waitQuiet';
    if (src.includes('bundleTypes')) return 'hook';
    if (src.includes('supportedEntryTypes')) return 'observers';
    if (src.includes('takeRecords')) return 'start';
    if (src.includes('.mark(name)')) return 'mark';
    return 'other';
  };
  const evaluated = {
    readPage: { rendered: 1, mounted: 1, commits: 1, nodes: 1, rowCount: 0, nodesPerRow: null, classBytesPerRow: null, wallMs: 1, longestTaskMs: 'below threshold', eventMs: 'below threshold' },
    hook: { mode: 'time', bundleTypes: [0] },
    start: 0,
  };
  const page = {
    clock: { setFixedTime: async () => void calls.push('clock.setFixedTime') },
    addInitScript: async (fn, mode) => void (calls.push('addInitScript'), hookModes.push(mode)),
    goto: async () => void calls.push('goto'),
    evaluate: async (fn, arg) => {
      const name = evaluateName(fn);
      calls.push(name === 'mark' ? `evaluate:mark(${arg})` : `evaluate:${name}`);
      if (name === 'mark') markFns.push([fn, arg]);
      // The end state, checked in the page: false before the gesture, true after it.
      if (name === 'endState') return done;
      if (name === 'waitFor') return { reached: done, checks: 1 };
      return evaluated[name];
    },
    waitForTimeout: async () => void calls.push('waitForTimeout'),
    close: async () => void calls.push('page.close'),
  };
  const cdp = {
    send: async (method, params) => {
      calls.push(`cdp:${method}${method === 'Emulation.setCPUThrottlingRate' ? `(${params.rate})` : ''}`);
      if (method === 'Performance.getMetrics') return { metrics: [{ name: 'TaskDuration', value: (metrics += 0.01) }] };
      return {};
    },
  };
  const browser = {
    startTracing: async () => void calls.push('browser.startTracing'),
    stopTracing: async () => void calls.push('browser.stopTracing'),
  };
  const context = {
    // Part 0f: the init script of the context that keeps the browser's `performance` for the marks (the clock, installed
    // once per context, runs before the scripts of a page: a page-level script would keep the fake one).
    addInitScript: async (fn) => void (calls.push(`context.addInitScript:${fn.name}`), initScripts.push(fn)),
    newPage: async () => (calls.push('newPage'), page),
    newCDPSession: async () => (calls.push('newCDPSession'), cdp),
    browser: () => browser,
  };
  let done = false;
  const gesture = {
    name: 'fake',
    story: 'fake--story',
    prepare: async () => (calls.push('gesture.prepare'), { x: 1, y: 1 }),
    act: async () => {
      calls.push('gesture.act');
      done = true;
    },
    // Checked in the page (helpers/perf.ts `endState`): the fake page answers it.
    done: { source: '() => true', arg: undefined },
  };
  return { calls, context, gesture, hookModes, initScripts, markFns };
}

const MAIN_ORDER = [
  'newPage',
  'newCDPSession',
  'cdp:Emulation.setCPUThrottlingRate(1)',
  'clock.setFixedTime',
  'addInitScript',
  'cdp:Performance.enable',
  'goto',
  'gesture.prepare',
  'evaluate:hook',
  'evaluate:waitQuiet',
  'evaluate:endState',
  'evaluate:observers',
  'evaluate:start',
  'cdp:Performance.getMetrics',
  'gesture.act',
  'evaluate:waitFor',
  'evaluate:waitQuiet',
  'cdp:Performance.getMetrics',
  'evaluate:readPage',
  'page.close',
];

describe('the measure is unchanged by the trace run', () => {
  // The order of `measureOnce` on main (8362132c) before part 0d, with the end state checked in the page since part 5c
  // (one `evaluate` before the gesture, one `evaluate` that waits for it): the page set-up shared with the trace run must
  // not add, drop or move any call, above all between the two thread-time readings.

  it('measureOnce makes the calls of main, in the same order, and never traces', async () => {
    const { calls, context, gesture } = fakeContext();
    await measureOnce(context, gesture, 'time');
    expect(calls).toEqual(MAIN_ORDER);
    const first = calls.indexOf('cdp:Performance.getMetrics');
    const second = calls.lastIndexOf('cdp:Performance.getMetrics');
    expect(calls.slice(first + 1, second)).toEqual(['gesture.act', 'evaluate:waitFor', 'evaluate:waitQuiet']);
    expect(calls.filter((c) => c.startsWith('browser.'))).toEqual([]);
  });
});

describe('the trace run records the same page as a time sample', () => {
  it('uses the hook in time mode and records start, gesture, end state, quiet page, stop, in that order', async () => {
    // Part 0f: the user timing marks of the function list's window go right around the gesture and its quiet page.
    const { calls, context, gesture, hookModes } = fakeContext();
    await traceGesture(context, gesture, join(tmp(), 'fake.json'));
    expect(hookModes).toEqual(['time']);
    const from = calls.indexOf('browser.startTracing');
    expect(calls.slice(from)).toEqual([
      'browser.startTracing',
      `evaluate:mark(${MARK_START})`,
      'gesture.act',
      'evaluate:waitFor',
      'evaluate:waitQuiet',
      `evaluate:mark(${MARK_END})`,
      'browser.stopTracing',
      'page.close',
    ]);
    // Nothing of the page set-up is recorded: tracing starts after the quiet page and the end-state check. The set-up is
    // the measure's, after the init script that keeps the browser's `performance` (before the clock, which fakes it).
    const setUp = MAIN_ORDER.slice(0, MAIN_ORDER.indexOf('evaluate:waitQuiet') + 2);
    expect(calls.slice(0, from)).toEqual([...setUp.slice(0, 2), 'context.addInitScript:keepPerformance', ...setUp.slice(2)]);
    expect(calls.indexOf('context.addInitScript:keepPerformance')).toBeLessThan(calls.indexOf('clock.setFixedTime'));
  });
});

describe('the marks reach the browser\'s own performance', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('runs the page functions: the saved performance receives both marks, the clock\'s fake one none', async () => {
    // The page functions are run for real, in a fake page: `window.performance` is the browser's own when the init script
    // runs, and the global `performance` the clock's fake (a different object) when the marks are placed.
    const { context, gesture, initScripts, markFns } = fakeContext();
    await traceGesture(context, gesture, join(tmp(), 'fake.json'));
    expect(initScripts).toHaveLength(1);
    expect(markFns.map(([, arg]) => arg)).toEqual([MARK_START, MARK_END]);
    const placed = [];
    const real = { mark: (name) => void placed.push(['real', name]) };
    const fake = { mark: (name) => void placed.push(['fake', name]) };
    const win = { performance: real };
    vi.stubGlobal('window', win);
    initScripts[0]();
    // The clock replaces the page's `performance`; the saved one is what the marks must use.
    win.performance = fake;
    vi.stubGlobal('performance', fake);
    for (const [fn, arg] of markFns) fn(arg);
    expect(win.__formrailPerformance).toBe(real);
    expect(placed).toEqual([['real', MARK_START], ['real', MARK_END]]);
  });

  it('keeps the first performance it sees: a run after the clock does not replace it', async () => {
    // A context's init scripts run for every page; the clock's own (installed once) runs before the next page's, and this
    // script runs again after it, when `window.performance` is already the fake.
    const { context, gesture, initScripts } = fakeContext();
    await traceGesture(context, gesture, join(tmp(), 'fake.json'));
    const real = { mark() {} };
    const win = { performance: real };
    vi.stubGlobal('window', win);
    initScripts[0]();
    win.performance = { mark() {} };
    initScripts[0]();
    expect(win.__formrailPerformance).toBe(real);
  });

  it('falls back on the global performance when none was saved', async () => {
    const { context, gesture, markFns } = fakeContext();
    await traceGesture(context, gesture, join(tmp(), 'fake.json'));
    const placed = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('performance', { mark: (name) => void placed.push(name) });
    markFns[0][0](markFns[0][1]);
    expect(placed).toEqual([MARK_START]);
  });
});

describe('which gestures are traced', () => {
  it('the five largest overruns are traced, the others are named', async () => {
    // Seven gestures in verdict order, with distinct overruns and one tie (b and e at 1.30).
    const verdict = [entry('a', 1.1), entry('b', 1.3), entry('c', 1.05), entry('d', 2.0), entry('e', 1.3), entry('f', 1.02), entry('g', 1.5)];
    const { traced, skipped } = chooseGestures(verdict);
    expect(TRACE_LIMIT).toBe(5);
    // Largest first; the tie keeps the verdict's order (b before e).
    expect(traced.map((e) => e.gesture)).toEqual(['d', 'g', 'b', 'e', 'a']);
    expect(skipped.map((e) => e.gesture)).toEqual(['c', 'f']);
    // A tie in the other order of the verdict keeps that order too.
    expect(chooseGestures([entry('e', 1.3), entry('b', 1.3)]).traced.map((e) => e.gesture)).toEqual(['e', 'b']);
    // Exactly five: none skipped.
    expect(chooseGestures(verdict.slice(0, 5)).skipped).toEqual([]);
    // The summary names the skipped ones, after the traced ones.
    const dir = tmp();
    const lines = [];
    try {
      await runDiagnosis(
        { kind: 'trace', traced, skipped },
        { dir, trace: async (_name, file) => (mkdirSync(dirname(file), { recursive: true }), writeFileSync(file, '{}')), append: (l) => lines.push(l) },
      );
      const body = lines.filter((l) => l.startsWith('- '));
      expect(body.slice(0, 5).map((l) => l.split(':')[0])).toEqual(['- d', '- g', '- b', '- e', '- a']);
      expect(body.slice(5)).toEqual(['- c: not traced (limit of 5)', '- f: not traced (limit of 5)']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a local run traces the named gestures in their order, five at most', () => {
    const plan = diagnosisPlan({ PERF_TRACE_GESTURES: 'a, b,c,d,e,f' });
    expect(plan.kind).toBe('trace');
    expect(plan.traced.map((e) => e.gesture)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(plan.skipped.map((e) => e.gesture)).toEqual(['f']);
  });
});

describe('which input wins', () => {
  it('named gestures win over a verdict file, also an unreadable one', () => {
    const plan = diagnosisPlan({ PERF_TRACE_GESTURES: 'a', PERF_TRACE: '/nonexistent/verdict.json' });
    expect(plan).toEqual({ kind: 'trace', traced: [{ gesture: 'a', lines: [], overrun: null }], skipped: [] });
  });
});

describe('the size limit', () => {
  it('a trace above the size limit is dropped and named', async () => {
    expect(TRACE_MAX_BYTES).toBe(25 * MB);
    const dir = tmp();
    const lines = [];
    // Sparse files: exactly 25 MB is kept, one byte more is deleted.
    const sizes = { exact: TRACE_MAX_BYTES, over: TRACE_MAX_BYTES + 1, big: 31 * MB };
    try {
      await runDiagnosis(
        { kind: 'trace', traced: [entry('exact', 1.2), entry('over', 1.1), entry('big', 1.05, ['time'])], skipped: [] },
        {
          dir,
          trace: async (name, file) => {
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, '');
            truncateSync(file, sizes[name]);
          },
          append: (l) => lines.push(l),
        },
      );
      const body = lines.filter((l) => l.startsWith('- '));
      expect(body).toEqual([
        '- exact: `traces/exact.json`, 25.0 MB, over budget on components (overrun x1.200)',
        '- over: trace not kept: 25.0 MB, above 25 MB',
        '- big: trace not kept: 31.0 MB, above 25 MB',
      ]);
      expect(existsSync(join(dir, 'traces', 'exact.json'))).toBe(true);
      expect(existsSync(join(dir, 'traces', 'over.json'))).toBe(false);
      expect(existsSync(join(dir, 'traces', 'big.json'))).toBe(false);
      expect(settleTrace(join(dir, 'traces', 'exact.json'))).toEqual({ bytes: TRACE_MAX_BYTES, kept: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('what the trace run says without a gesture to trace', () => {
  const linesOf = async (plan) => {
    const lines = [];
    let traced = 0;
    await runDiagnosis(plan, { dir: '/nonexistent', trace: async () => void traced++, append: (l) => lines.push(l) });
    return { lines, traced };
  };

  it('no verdict and an empty verdict trace nothing and say why', async () => {
    const dir = tmp();
    try {
      // The check ended on invalid input (exit code 2): it wrote no verdict file.
      const none = diagnosisPlan({ PERF_TRACE: join(dir, 'verdict.json') });
      expect(none).toEqual({ kind: 'no-verdict' });
      expect(await linesOf(none)).toEqual({ lines: [...SUMMARY_HEADER, '- no verdict: nothing traced'], traced: 0 });
      // A green check: an empty list.
      const green = diagnosisPlan({ PERF_TRACE: verdictFile(dir, { version: 1, ok: true, overBudget: [] }) });
      expect(await linesOf(green)).toEqual({ lines: [...SUMMARY_HEADER, '- nothing over budget'], traced: 0 });
      // No input at all, and the empty string the CI job really passes after a green check (`PERF_TRACE: `).
      expect(await linesOf(diagnosisPlan({}))).toEqual({ lines: [...SUMMARY_HEADER, '- nothing over budget'], traced: 0 });
      expect(diagnosisPlan({ PERF_TRACE: '' })).toEqual({ kind: 'clean' });
      expect(await linesOf(diagnosisPlan({ PERF_TRACE: '' }))).toEqual({ lines: [...SUMMARY_HEADER, '- nothing over budget'], traced: 0 });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an empty verdict of a failed check never reads as "nothing over budget"', async () => {
    const dir = tmp();
    try {
      const plan = diagnosisPlan({ PERF_TRACE: verdictFile(dir, { version: 1, ok: false, overBudget: [] }) });
      expect(plan).toEqual({ kind: 'empty', ok: false });
      const { lines, traced } = await linesOf(plan);
      expect(traced).toBe(0);
      expect(lines.at(-1)).toBe('- nothing over budget to trace; the check failed for another reason (see above)');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the verdict file', () => {
  it('a malformed verdict file is refused with its path', () => {
    const dir = tmp();
    try {
      const bad = [
        ['not json', '{'],
        ['no version', { ok: false, overBudget: [] }],
        ['ok not boolean', { version: 1, ok: 'no', overBudget: [] }],
        ['no list', { version: 1, ok: false }],
        ['a path as gesture name', { version: 1, ok: false, overBudget: [entry('../x', 1.2)] }],
        ['no lines', { version: 1, ok: false, overBudget: [entry('g', 1.2, [])] }],
        ['unknown line', { version: 1, ok: false, overBudget: [entry('g', 1.2, ['bytes'])] }],
        ['overrun of 1', { version: 1, ok: false, overBudget: [entry('g', 1)] }],
        ['overrun not a number', { version: 1, ok: false, overBudget: [entry('g', '1.2')] }],
        ['ok with gestures over budget', { version: 1, ok: true, overBudget: [entry('g', 1.2)] }],
      ];
      for (const [what, content] of bad) {
        const file = verdictFile(dir, content);
        expect(() => diagnosisPlan({ PERF_TRACE: file }), what).toThrow(`malformed verdict file ${file}`);
      }
      expect(validateVerdict({ version: 1, ok: false, overBudget: [entry('list-20-simple', 1.001, ['components', 'time'])] }, 'f').overBudget).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the verdict written by the check is the one the trace run reads', () => {
    const dir = tmp();
    try {
      const verdict = { version: 1, ok: false, overBudget: [entry('g', 1.04, ['components']), entry('h', 1.4, ['nodes', 'time'])] };
      const plan = diagnosisPlan({ PERF_TRACE: verdictFile(dir, verdict) });
      expect(plan).toEqual({ kind: 'trace', traced: [verdict.overBudget[1], verdict.overBudget[0]], skipped: [] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the run goes on and reports as it goes', () => {
  it('the Traces section is written as each gesture finishes, not at the end', async () => {
    const dir = tmp();
    const lines = [];
    const seen = [];
    try {
      await runDiagnosis(
        { kind: 'trace', traced: [entry('a', 1.5), entry('b', 1.2), entry('c', 1.1)], skipped: [] },
        {
          dir,
          trace: async (name, file) => {
            // What the summary already holds when this gesture starts.
            seen.push([name, lines.filter((l) => l.startsWith('- ')).length, lines.includes('### Traces')]);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, 'partial');
            if (name === 'b') throw new Error('end state not reached\nstack line');
          },
          append: (l) => lines.push(l),
        },
      );
      expect(seen).toEqual([
        ['a', 0, true],
        ['b', 1, true],
        ['c', 2, true],
      ]);
      expect(lines.filter((l) => l.startsWith('- '))[1]).toBe('- b: no trace: end state not reached');
      // A failed gesture leaves no partial file; the next one is still traced.
      expect(existsSync(join(dir, 'traces', 'b.json'))).toBe(false);
      expect(existsSync(join(dir, 'traces', 'c.json'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/** A minimal DevTools recording: what the Performance panel needs to show the gesture on the main thread. */
function devtoolsTrace({ chunks = true, profile = true, input = 'click', inputTs = 110, load = false, frame = true } = {}) {
  const main = { pid: 7, tid: 1 };
  return {
    traceEvents: [
      { name: 'TracingStartedInBrowser', ph: 'I', ts: 100, pid: 1, tid: 1, args: { data: { frames: frame ? [{ url: 'http://localhost:6007/iframe.html?id=internal-perf-fixtures--list-simple', processId: 7 }] : [] } } },
      { name: 'thread_name', ph: 'M', ...main, args: { name: 'CrRendererMain' } },
      { name: 'thread_name', ph: 'M', pid: 7, tid: 2, args: { name: 'Compositor' } },
      ...(profile ? [{ name: 'Profile', ph: 'P', id: '0x1', ts: 101, ...main, args: { data: { startTime: 101 } } }] : []),
      // The samples come from V8's profiler thread, with the id of the main thread's profile (as Chromium writes them).
      ...(chunks ? [{ name: 'ProfileChunk', ph: 'P', id: '0x1', ts: 102, pid: 7, tid: 3, args: { data: { cpuProfile: { nodes: [] } } } }] : []),
      // The samples of another profile (another thread's), or of another process, do not count.
      { name: 'Profile', ph: 'P', id: '0x2', ts: 101, pid: 7, tid: 2, args: {} },
      { name: 'ProfileChunk', ph: 'P', id: '0x2', ts: 102, pid: 7, tid: 3, args: {} },
      { name: 'ProfileChunk', ph: 'P', id: '0x1', ts: 102, pid: 8, tid: 3, args: {} },
      ...(input ? [{ name: 'EventDispatch', ph: 'X', ts: inputTs, ...main, args: { data: { type: input } } }] : []),
      ...(load ? [{ name: 'MarkLoad', ph: 'I', ts: 120, ...main, args: {} }] : []),
    ],
  };
}

describe('a usable trace', () => {
  it('a recording with the frame, the JS samples of its main thread and the input event is usable', () => {
    expect(analyseTrace(devtoolsTrace())).toMatchObject({ problems: [], profiles: 1, chunks: 1, inputs: ['click'], loadEvents: 0 });
    expect(analyseTrace(devtoolsTrace({ input: 'keydown' })).problems).toEqual([]);
  });

  it('each missing part is named', () => {
    expect(analyseTrace({}).problems).toEqual(['no "traceEvents" array']);
    expect(analyseTrace(devtoolsTrace({ chunks: false })).problems).toEqual(['no ProfileChunk event on the renderer main thread (no JS samples)']);
    // Without the main thread's profile, the samples of the profiler thread belong to no one.
    expect(analyseTrace(devtoolsTrace({ profile: false })).problems).toEqual([
      'no Profile event on the renderer main thread',
      'no ProfileChunk event on the renderer main thread (no JS samples)',
    ]);
    expect(analyseTrace(devtoolsTrace({ input: 'mousemove' })).problems).toEqual(['no click or keydown EventDispatch in the recorded window']);
    // An input event from before the recording started is not the gesture's.
    expect(analyseTrace(devtoolsTrace({ inputTs: 99 })).problems).toEqual(['no click or keydown EventDispatch in the recorded window']);
    expect(analyseTrace(devtoolsTrace({ load: true })).problems).toEqual(['page load events in the window: MarkLoad']);
    expect(analyseTrace(devtoolsTrace({ frame: false })).problems[0]).toBe('TracingStartedInBrowser names no story frame');
  });

  it('the self-test fails on a trace without JS samples, uncaught, and keeps nothing', async () => {
    let dir;
    const broken = async (_name, file) => {
      dir = dirname(dirname(file));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(devtoolsTrace({ chunks: false })));
    };
    await expect(selfTest(broken)).rejects.toThrow(/not a usable DevTools trace: no ProfileChunk/);
    expect(dir.startsWith(tmpdir())).toBe(true);
    expect(existsSync(dir)).toBe(false);
    // A usable one passes, and is gone too.
    const usable = async (_name, file) => {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(devtoolsTrace()));
    };
    const ok = await selfTest(usable);
    expect(ok.file).toBe(join(ok.dir, 'traces', 'list-20-simple.json'));
    expect(existsSync(ok.dir)).toBe(false);
    expect(() => assertDevtoolsTrace(devtoolsTrace({ chunks: false }), 'f.json')).toThrow('f.json: not a usable DevTools trace');
  });

  it('the self-test in the trace spec is not wrapped in a catch', () => {
    const spec = readFileSync(new URL('../e2e/perf-trace/trace.spec.ts', import.meta.url), 'utf8');
    const body = spec.slice(spec.indexOf("test('self-test:"), spec.indexOf("test('a traced gesture"));
    expect(body).toMatch(/self = await selfTest\(/);
    expect(body).not.toMatch(/catch|try \{|\.skip|test\.fail|expect\.soft/);
  });
});
