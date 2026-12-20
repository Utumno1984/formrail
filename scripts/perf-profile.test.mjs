import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { transformSync } from 'esbuild';
import {
  MARK_END,
  MARK_START,
  MIN_SAMPLES,
  displayFile,
  frameResolver,
  functionName,
  markWindow,
  measuredThread,
  profileLines,
  selfTimeProfile,
  traceProfileLines,
} from './perf-profile.mjs';
import { TRACE_MAX_BYTES, runDiagnosis } from './perf-trace.mjs';

// #1112, part 0f: the function list of a traced gesture. Every trace here is built in the test, with distinct values,
// so a sum, a window or a thread taken wrongly gives another number.

const PID = 10;
const MAIN = 1;
const PROFILER = 7;
const STORY = 'http://localhost:6107/iframe.html?id=x--y&viewMode=story';
const frame = (functionName, url = '', lineNumber = 0, columnNumber = 0) => ({ functionName, url, lineNumber, columnNumber, scriptId: '1' });
const tmp = () => mkdtempSync(join(tmpdir(), 'perf-profile-test-'));

/**
 * A trace of the measured frame's main thread. `nodes`: { id: [callFrame, parentId] }; `samples`: [nodeId, delta µs]
 * in order, split into two chunks (a profile goes on across chunks). The profile starts at ts 1000.
 */
function traceOf({ nodes, samples, marks = [], extra = [], pid = PID, tid = MAIN, chunks = true }) {
  const cpuNodes = Object.entries(nodes).map(([id, [callFrame, parent]]) => ({ id: Number(id), callFrame, ...(parent ? { parent } : {}) }));
  const half = Math.ceil(samples.length / 2);
  const chunk = (from, to, withNodes) => ({
    name: 'ProfileChunk',
    ph: 'P',
    pid,
    tid: PROFILER,
    id: '0x1',
    ts: 0,
    args: { data: { cpuProfile: { nodes: withNodes ? cpuNodes : [], samples: samples.slice(from, to).map((s) => s[0]) }, timeDeltas: samples.slice(from, to).map((s) => s[1]) } },
  });
  return {
    traceEvents: [
      { name: 'TracingStartedInBrowser', ph: 'I', pid: 1, tid: 1, ts: 0, args: { data: { frames: [{ url: STORY, processId: PID }] } } },
      { name: 'thread_name', ph: 'M', pid: PID, tid: MAIN, args: { name: 'CrRendererMain' } },
      { name: 'Profile', ph: 'P', pid, tid, id: '0x1', ts: 900, args: { data: { startTime: 1000 } } },
      // Events of other threads first: a sample taken from them would land in the window.
      ...extra,
      ...(chunks ? [chunk(0, half, true), chunk(half, samples.length, false)] : []),
      ...marks.map(([name, ts]) => ({ name, ph: 'R', cat: 'blink.user_timing', pid: PID, tid: MAIN, ts })),
    ],
  };
}

/** A resolver for traces whose frames are already named: a URL that holds "nomap" is unmapped. */
const named = (f) =>
  !f.url ? { name: f.functionName, file: '(native)', line: 0, mapped: true } : { name: f.functionName, file: f.url, line: f.lineNumber + 1, mapped: !f.url.includes('nomap') };
const repeat = (n, sample) => Array.from({ length: n }, () => sample);
const ms = (entries) => Object.fromEntries(entries.map((e) => [e.name ?? e.file, Number(e.ms.toFixed(3))]));

describe('the window and the self time', () => {
  it('self time is the sum of the deltas of the samples on top of the stack, inside the marks only', () => {
    const nodes = {
      1: [frame('(root)')],
      2: [frame('outer', 'a.js', 4, 0), 1],
      3: [frame('inner', 'a.js', 9, 0), 2],
      4: [frame('early', 'a.js', 20, 0), 1],
      5: [frame('late', 'a.js', 30, 0), 1],
      6: [frame('(idle)'), 1],
      7: [frame('(program)'), 1],
    };
    const samples = [
      ...repeat(3, [4, 300]), // ts 1300 1600 1900: before the start mark
      ...repeat(15, [3, 130]), // inner on top of outer: 1950 µs, ts 2030 .. 3850
      ...repeat(6, [2, 70]), // outer on top: 420 µs, ts 3920 .. 4270
      ...repeat(5, [6, 50]), // idle: left out, ts .. 4520
      ...repeat(2, [7, 11]), // (program): 22 µs, ts 4531 4542
      ...repeat(4, [5, 1000]), // ts 5542 ..: after the end mark
    ];
    const marks = [
      [MARK_START, 2000],
      [MARK_END, 5000],
    ];
    // A worker of the same process (its own thread and profile), and the main thread of another renderer: never counted.
    const worker = [
      { name: 'thread_name', ph: 'M', pid: PID, tid: 3, args: { name: 'DedicatedWorker thread' } },
      { name: 'Profile', ph: 'P', pid: PID, tid: 3, id: '0x2', ts: 900, args: { data: { startTime: 1000 } } },
      { name: 'ProfileChunk', ph: 'P', pid: PID, tid: PROFILER, id: '0x2', ts: 0, args: { data: { cpuProfile: { nodes: [{ id: 1, callFrame: frame('workerBusy', 'w.js', 1, 0) }], samples: [1, 1, 1] }, timeDeltas: [1500, 10, 10] } } },
      { name: 'thread_name', ph: 'M', pid: 20, tid: MAIN, args: { name: 'CrRendererMain' } },
      { name: 'Profile', ph: 'P', pid: 20, tid: MAIN, id: '0x1', ts: 900, args: { data: { startTime: 1000 } } },
      { name: 'ProfileChunk', ph: 'P', pid: 20, tid: PROFILER, id: '0x1', ts: 0, args: { data: { cpuProfile: { nodes: [{ id: 1, callFrame: frame('otherRenderer', 'o.js', 1, 0) }], samples: [1, 1] }, timeDeltas: [1500, 10] } } },
      // A mark of another thread before the window would widen it if it were read.
      { name: MARK_START, ph: 'R', cat: 'blink.user_timing', pid: PID, tid: 3, ts: 1100 },
    ];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks, extra: worker }), named);
    expect(profile.reason).toBeUndefined();
    expect(profile.samples).toBe(23);
    expect(profile.totalMs).toBeCloseTo(2.392, 6);
    expect(ms(profile.functions)).toEqual({ inner: 1.95, outer: 0.42, '(program)': 0.022 });
    expect(profile.functions.map((f) => f.samples)).toEqual([15, 6, 2]);
    expect(ms(profile.files)).toEqual({ 'a.js': 2.37 });
  });

  it('the window is the first start mark and the first end mark after it, bounds included', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('work', 'a.js', 1, 0), 1], 3: [frame('edge', 'b.js', 1, 0), 1] };
    // ts: 1100, 1200, ... one sample every 100 µs; `edge` sits exactly on both marks.
    const samples = [[2, 100], [3, 100], ...repeat(20, [2, 100]), [3, 100], [2, 100]];
    const marks = [
      [MARK_END, 1050], // an end mark before the start mark is not the end of the window
      [MARK_START, 1200],
      [MARK_END, 3300],
      [MARK_START, 3350], // a later start mark does not move the window
      [MARK_END, 3400],
    ];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks }), named);
    expect(profile.functions.map((f) => [f.name, f.samples])).toEqual([
      ['work', 20],
      ['edge', 2],
    ]);
    expect(selfTimeProfile(traceOf({ nodes, samples, marks: [[MARK_START, 1200]] }), named)).toEqual({
      reason: `no ${MARK_START} and ${MARK_END} marks in the trace`,
    });
  });
});

describe('the measured thread and the window of marks', () => {
  it('the thread is the renderer main thread of the story frame, not of another frame or process', () => {
    // Another frame (and its renderer) listed first: the story's iframe is chosen by its URL, its renderer by its process.
    const events = [
      { name: 'TracingStartedInBrowser', ph: 'I', pid: 1, tid: 1, ts: 0, args: { data: { frames: [{ url: 'http://localhost:6107/other.html', processId: 20 }, { url: STORY, processId: PID }] } } },
      { name: 'thread_name', ph: 'M', pid: 20, tid: 5, args: { name: 'CrRendererMain' } },
      { name: 'thread_name', ph: 'M', pid: PID, tid: MAIN, args: { name: 'CrRendererMain' } },
    ];
    expect(measuredThread(events)).toEqual({ pid: PID, tid: MAIN });
    // The story's renderer has no main thread record: none, the other process's thread is not taken in its place.
    expect(measuredThread(events.filter((e) => e.pid !== PID))).toBeNull();
  });

  it('a start mark and an end mark at the same time are a window of no length', () => {
    const marks = [
      { name: MARK_START, pid: PID, tid: MAIN, ts: 1500 },
      { name: MARK_END, pid: PID, tid: MAIN, ts: 1500 },
    ];
    expect(markWindow(marks, { pid: PID, tid: MAIN })).toEqual({ start: 1500, end: 1500 });
  });
});

/** A script of the served build and its hidden map, built with esbuild, under `<dir>/assets/`. */
function servedScript(dir, source, sourcefile) {
  const out = transformSync(source, { minify: true, sourcemap: 'external', sourcefile, sourcesContent: true, loader: 'ts', format: 'esm' });
  const file = join(dir, 'assets', 'chunk-x1.js');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, out.code);
  writeFileSync(`${file}.map`, out.map);
  return out.code;
}

describe('the mapping of a frame', () => {
  it('frames are mapped to their original function and file', () => {
    const dir = tmp();
    try {
      const source = [
        'export function alphaWork(n: number) {',
        '  return n * 7001;',
        '}',
        'export const betaWork = (n: number) => n * 7002;',
        'export const table = {',
        '  gammaWork(n: number) {',
        '    return n * 7003;',
        '  },',
        '};',
        'export const pick = [',
        '  (x: number) => x * 7004,',
        '  (y: number) => y * 7005,',
        '];',
        '',
      ].join('\n');
      const code = servedScript(dir, source, '../../packages/core/src/list-report/work.ts');
      // V8 places a function at its parameter list: the last "(" (or the parameter) before the function's constant.
      const at = (constant, single = false) => {
        const i = code.indexOf(constant);
        return single ? code.lastIndexOf('=>', i) - 1 : code.lastIndexOf('(', i);
      };
      const url = 'http://localhost:6107/assets/chunk-x1.js';
      const resolve = frameResolver(dir);
      // The minified names V8 gives: none for the anonymous functions.
      const of = (col, v8Name = 'm') => resolve(frame(v8Name, url, 0, col));
      const file = 'packages/core/src/list-report/work.ts';
      expect(of(at('7001'))).toMatchObject({ name: 'alphaWork', file, line: 1, mapped: true });
      expect(of(at('7002', true))).toMatchObject({ name: 'betaWork', file, line: 4, mapped: true });
      expect(of(at('7003'))).toMatchObject({ name: 'gammaWork', file, line: 6, mapped: true });
      // An anonymous function: its original place, and no name (not its parameter's, which the map holds).
      expect(of(at('7004', true), '')).toMatchObject({ name: '(anonymous)', file, line: 11, mapped: true });
      expect(of(at('7005', true), '')).toMatchObject({ name: '(anonymous)', file, line: 12, mapped: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a function is named by findEntry on its name in the generated code, not by findOrigin at the frame', () => {
    // findOrigin (1-based) at the place V8 gives a function names the identifier there (a parameter, or nothing), and
    // moves the column by the distance from the start of its mapping: going back to it loses every function name.
    const dir = tmp();
    try {
      const source = [
        'export const betaWork = (size: number) => size * 7002;',
        'export const table = {',
        '  gammaWork(depth: number) {',
        '    return depth * 7003;',
        '  },',
        '};',
        '',
      ].join('\n');
      const code = servedScript(dir, source, '../../packages/core/src/work.ts');
      const map = new SourceMap(JSON.parse(readFileSync(join(dir, 'assets', 'chunk-x1.js.map'), 'utf8')));
      const resolve = frameResolver(dir);
      const url = 'http://localhost:6107/assets/chunk-x1.js';
      // V8's places: the parameter of `r=>`, the "(" of the method.
      const beta = code.lastIndexOf('=>', code.indexOf('7002')) - 1;
      const gamma = code.lastIndexOf('(', code.indexOf('7003'));
      expect(map.findOrigin(1, beta + 1).name).toBe('size');
      expect(map.findOrigin(1, gamma + 1).name).toBeUndefined();
      expect(resolve(frame('t', url, 0, beta))).toMatchObject({ name: 'betaWork', line: 1, mapped: true });
      expect(resolve(frame('gammaWork', url, 0, gamma))).toMatchObject({ name: 'gammaWork', line: 3, mapped: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a position before the first mapping of its line is unmapped, and a name is read at its own column', () => {
    // A hand-made map: line 0 has a mapping at column 9 (named `orig`, line 0 of the source) and one at column 10 (line 5).
    const dir = tmp();
    try {
      const file = join(dir, 'assets', 'chunk-x1.js');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, 'function ab(e){}');
      writeFileSync(`${file}.map`, JSON.stringify({ version: 3, sources: ['../../packages/core/src/w.ts'], names: ['orig'], mappings: 'SAAAA,CAKA' }));
      const url = 'http://localhost:6107/assets/chunk-x1.js';
      const resolve = frameResolver(dir);
      // Column 8 is before the first mapping: no source, unmapped (column 9 is inside the map).
      expect(resolve(frame('f', url, 0, 8))).toMatchObject({ file: `${url} (unmapped)`, mapped: false });
      expect(resolve(frame('f', url, 0, 9))).toMatchObject({ mapped: true });
      // V8's place is the "(" at column 11; the name `ab` is at column 9, and the map's name and line are that column's.
      expect(resolve(frame('f', url, 0, 11))).toMatchObject({ name: 'orig', file: 'packages/core/src/w.ts', line: 1, mapped: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('VM and native frames with a name of their own count as mapped, a script without a map does not', () => {
    const resolve = frameResolver(join(tmpdir(), 'perf-profile-no-build'));
    // (idle) is left out of the list before any resolution (see the window test).
    for (const name of ['(program)', '(garbage collector)']) expect(resolve(frame(name))).toEqual({ name, file: '(native)', line: 0, mapped: true });
    expect(resolve(frame('sqrt'))).toEqual({ name: 'sqrt', file: '(native)', line: 0, mapped: true });
    // A script with no map (an inline script of the page) and a URL that cannot be read: unmapped.
    expect(resolve(frame('i', 'http://localhost:6107/iframe.html?id=x', 3, 2))).toEqual({ name: 'i', file: 'http://localhost:6107/iframe.html?id=x (unmapped)', line: 4, mapped: false });
    expect(resolve(frame('', 'not a url', 0, 0))).toMatchObject({ name: '(anonymous)', mapped: false });
  });

  it('two functions with the same name in different files are two entries', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('render', 'a.js', 1, 0), 1], 3: [frame('render', 'b.js', 1, 0), 1] };
    const samples = [...repeat(12, [2, 100]), ...repeat(10, [3, 90])];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: [[MARK_START, 1000], [MARK_END, 9000]] }), named);
    expect(profile.functions.map((f) => [f.name, f.file, f.samples])).toEqual([
      ['render', 'a.js', 12],
      ['render', 'b.js', 10],
    ]);
  });

  it('a source is shown from packages/ or as its package name', () => {
    expect(displayFile('../../packages/core/src/list-report/ListReport.tsx')).toBe('packages/core/src/list-report/ListReport.tsx');
    expect(displayFile('../../node_modules/react-dom/cjs/react-dom-client.production.js')).toBe('react-dom');
    expect(displayFile('../../node_modules/@radix-ui/react-popover/dist/index.mjs')).toBe('@radix-ui/react-popover');
    expect(displayFile('../../node_modules/a/node_modules/scheduler/index.js')).toBe('scheduler');
    expect(displayFile('../../.storybook/preview.tsx')).toBe('.storybook/preview.tsx');
  });

  it('the name of a function is the identifier before its parameter list in the generated code', () => {
    // [code, column V8 gives (the parameter list), expected name or null]
    const cases = [
      ['function y(e){}', 10, 'y'],
      ['function y (e){}', 11, 'y'],
      ['x={gammaWork(e){}}', 12, 'gammaWork'],
      ['const n=(e)=>e', 8, 'n'],
      ['const n = async (e)=>e', 16, 'n'],
      ['let n=e=>e', 6, 'n'],
      ['o={a:(e)=>e,b:e=>e}', 5, 'a'],
      ['o={a:(e)=>e,b:e=>e}', 14, 'b'],
      ['x.onClick=e=>e', 10, 'onClick'],
      ['[1].map(function(e){})', 16, null],
      ['[1].map(e=>e)', 8, null],
      ['[1].map((e)=>e)', 8, null],
      ['c?x:e=>e', 4, null],
      ['c?x:(e)=>e', 4, null],
      ['a==(e)=>e', 3, null],
      ['f=e=>t=>t', 5, null],
      ['return(e)', 6, null],
      ['async(e)=>e', 5, null],
    ];
    expect(cases.map(([code, col]) => functionName(code, col)?.name ?? null)).toEqual(cases.map((c) => c[2]));
    expect(functionName('function y(e){}', 10)).toEqual({ name: 'y', column: 9 });
    expect(functionName('let n = e=>e', 8)).toEqual({ name: 'n', column: 4 });
  });
});

describe('the summary of a profile', () => {
  it('the summary lists the top functions and files with their share', () => {
    // Twelve functions in six files, distinct times: the ten largest functions and the five largest files are listed.
    const nodes = { 1: [frame('(root)')] };
    const samples = [];
    for (let i = 0; i < 12; i++) {
      nodes[i + 2] = [frame(`fn${i}`, `f${i % 6}.js`, i, 0), 1];
      samples.push(...repeat(i + 1, [i + 2, 100 * (i + 1)]));
    }
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: [[MARK_START, 1000], [MARK_END, 1e9]] }), named);
    // Total: sum over i of (i+1)^2 * 100 µs = 650 * 100 µs = 65 ms.
    expect(profile.totalMs).toBeCloseTo(65, 6);
    const lines = profileLines(profile);
    expect(lines[0]).toBe('  - self time, sampled (78 samples, 65.0 ms not idle, 100% mapped):');
    expect(lines.slice(1, 11)).toHaveLength(10);
    expect(lines[1]).toBe('    1. `fn11` f5.js:12: 14.4 ms (22.2%), 12 samples');
    expect(lines[2]).toBe('    2. `fn10` f4.js:11: 12.1 ms (18.6%), 11 samples');
    expect(lines[10]).toBe('    10. `fn2` f2.js:3: 0.9 ms (1.4%), 3 samples');
    // Files: f5 = fn5 + fn11 = 36 + 144 = 18 ms, f4 = 25 + 121 = 14.6 ms, f3 = 16 + 100, f2 = 9 + 81, f1 = 4 + 64; f0 left out.
    expect(lines[11]).toBe(
      '  - files: f5.js 18.0 ms (27.7%, 18 samples); f4.js 14.6 ms (22.5%, 16 samples); f3.js 11.6 ms (17.8%, 14 samples); f2.js 9.0 ms (13.8%, 12 samples); f1.js 6.8 ms (10.5%, 10 samples)',
    );
    expect(lines).toHaveLength(12);
    // Native frames are named in the list with no line, and are no file.
    const native = selfTimeProfile(traceOf({ nodes: { 1: [frame('(garbage collector)')], 2: [frame('w', 'a.js', 0, 0)] }, samples: [...repeat(20, [1, 10]), [2, 10]], marks: [[MARK_START, 0], [MARK_END, 1e9]] }), named);
    expect(profileLines(native).slice(1)).toEqual(['    1. `(garbage collector)` (native): 0.2 ms (95.2%), 20 samples', '    2. `w` a.js:1: 0.0 ms (4.8%), 1 samples', '  - files: a.js 0.0 ms (4.8%, 1 samples)']);
  });

  it('the share of mapped time in the header is rounded down', () => {
    const profile = { samples: 30, totalMs: 10, mappedShare: 0.996, functions: [], files: [] };
    expect(profileLines(profile)[0]).toBe('  - self time, sampled (30 samples, 10.0 ms not idle, 99% mapped):');
  });

  it('an unreliable profile prints no list and says why: under 20 non-idle samples, or under half of the non-idle time mapped', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('named', 'a.js', 1, 0), 1], 3: [frame('x', 'nomap.js', 1, 0), 1], 4: [frame('(idle)'), 1] };
    const marks = [
      [MARK_START, 1000],
      [MARK_END, 1e9],
    ];
    const run = (samples) => selfTimeProfile(traceOf({ nodes, samples, marks }), named);
    // Exactly 50% of the non-idle time mapped (idle samples do not count): a list.
    const half = run([...repeat(10, [2, 100]), ...repeat(10, [3, 100]), ...repeat(30, [4, 500])]);
    expect(half.reason).toBeUndefined();
    expect(half.mappedShare).toBe(0.5);
    // 49.5%: no list, and the share rounded down.
    const below = run([...repeat(10, [2, 99]), ...repeat(10, [3, 101])]);
    expect(below).toEqual({ reason: 'not reliable: 49% mapped' });
    expect(profileLines(below)).toEqual(['  - functions: not reliable: 49% mapped']);
    // The sample floor: 20 non-idle samples give a list, 19 do not (the idle ones never count).
    expect(MIN_SAMPLES).toBe(20);
    expect(run(repeat(20, [2, 100])).reason).toBeUndefined();
    const few = run([...repeat(19, [2, 100]), ...repeat(40, [4, 100])]);
    expect(few).toEqual({ reason: 'too few samples (19)' });
    expect(profileLines(few)).toEqual(['  - functions: too few samples (19)']);
  });

  it('a trace without samples says so', async () => {
    const nodes = { 1: [frame('(root)')] };
    const marks = [
      [MARK_START, 1000],
      [MARK_END, 2000],
    ];
    const none = { reason: 'no JS samples in the trace' };
    // No chunk, chunks with no sample, no profile on the measured thread, no measured thread at all.
    expect(selfTimeProfile(traceOf({ nodes, samples: [], marks, chunks: false }), named)).toEqual(none);
    expect(selfTimeProfile(traceOf({ nodes, samples: [], marks }), named)).toEqual(none);
    expect(selfTimeProfile(traceOf({ nodes, samples: [[1, 10]], marks, tid: 3 }), named)).toEqual(none);
    expect(selfTimeProfile({ traceEvents: [] }, named)).toEqual(none);
    expect(selfTimeProfile({}, named)).toEqual(none);
    // Samples outside the window only: there are samples, too few of them.
    expect(selfTimeProfile(traceOf({ nodes, samples: [[1, 5000]], marks }), named)).toEqual({ reason: 'too few samples (0)' });
    // A file that cannot be read gives a line, never an exception.
    expect(traceProfileLines('/no/such/trace.json', named)).toEqual([expect.stringMatching(/^ {2}- functions: not computed: ENOENT/)]);

    // A trace over the size limit of part 0d: its list is computed from the file before the file is deleted.
    const dir = tmp();
    const lines = [];
    try {
      const busy = traceOf({ nodes: { 1: [frame('(root)')], 2: [frame('heavy', 'a.js', 1, 0), 1] }, samples: repeat(25, [2, 400]), marks: [[MARK_START, 1000], [MARK_END, 1e9]] });
      busy.traceEvents.push({ name: 'Padding', ph: 'I', pid: 1, tid: 1, ts: 0, args: { pad: 'x'.repeat(TRACE_MAX_BYTES) } });
      const seen = [];
      await runDiagnosis(
        { kind: 'trace', traced: [{ gesture: 'big', lines: [], overrun: null }], skipped: [] },
        {
          dir,
          trace: async (_name, file) => (mkdirSync(dirname(file), { recursive: true }), writeFileSync(file, JSON.stringify(busy))),
          append: (l) => lines.push(l),
          profile: (file) => (seen.push(existsSync(file)), traceProfileLines(file, named)),
        },
      );
      expect(seen).toEqual([true]);
      expect(existsSync(join(dir, 'traces', 'big.json'))).toBe(false);
      const at = lines.findIndex((l) => l.startsWith('- big: trace not kept'));
      expect(at).toBeGreaterThan(-1);
      expect(lines.slice(at + 1)).toEqual([
        '  - self time, sampled (25 samples, 10.0 ms not idle, 100% mapped):',
        '    1. `heavy` a.js:2: 10.0 ms (100.0%), 25 samples',
        '  - files: a.js 10.0 ms (100.0%, 25 samples)',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
