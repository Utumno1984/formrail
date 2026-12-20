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
// A frame with no URL has script id 0 (the VM, native code), as in a real trace, unless the test gives one (an injected script).
const frame = (functionName, url = '', lineNumber = 0, columnNumber = 0, scriptId = url ? 1 : 0) => ({ functionName, url, lineNumber, columnNumber, scriptId });
const tmp = () => mkdtempSync(join(tmpdir(), 'perf-profile-test-'));

/**
 * A trace of the measured frame's main thread. `nodes`: { id: [callFrame, parentId] }; `samples`: [nodeId, delta µs]
 * in order, split into two chunks (a profile goes on across chunks). The profile starts at ts 1000. A sample owns the
 * time until the next one, so the delta of a sample is the time of the sample BEFORE it.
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

/** A resolver for traces whose frames are already named: no URL is no script, a URL that holds "nomap" is unmapped. */
const named = (f) =>
  !f.url
    ? { name: f.functionName, file: '(native)', line: 0, script: false, mapped: false }
    : { name: f.functionName, file: f.url, line: f.lineNumber + 1, script: true, mapped: !f.url.includes('nomap') };
const repeat = (n, sample) => Array.from({ length: n }, () => sample);
/** The ts `tail` µs after the last of `samples` (traceOf): an end mark that gives the last sample `tail` µs. */
const endAfter = (samples, tail) => 1000 + samples.reduce((ts, [, delta]) => ts + delta, 0) + tail;
const ms = (entries) => Object.fromEntries(entries.map((e) => [e.name ?? e.file, Number(e.ms.toFixed(3))]));

describe('the window and the self time', () => {
  it('self time is the time from each sample on top of the stack to the next one, inside the marks only', () => {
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
      ...repeat(3, [4, 300]), // ts 1300 1600 1900: before the start mark (the one at 1900 owns 1900 .. 2030, not counted)
      ...repeat(15, [3, 130]), // inner on top of outer, ts 2030 .. 3850: 14 × 130 + 70 (to the first outer) = 1890 µs
      ...repeat(6, [2, 70]), // outer on top, ts 3920 .. 4270: 5 × 70 + 50 (to the first idle) = 400 µs
      ...repeat(5, [6, 50]), // idle: left out, ts .. 4520
      ...repeat(2, [7, 11]), // (program), ts 4531 4542: 11 + 458 (the last sample of the window stops at the end mark) = 469 µs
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
    expect(profile.totalMs).toBeCloseTo(2.759, 6);
    expect(ms(profile.functions)).toEqual({ inner: 1.89, '(program)': 0.469, outer: 0.4 });
    expect(profile.functions.map((f) => [f.name, f.samples])).toEqual([
      ['inner', 15],
      ['(program)', 2],
      ['outer', 6],
    ]);
    // (program) has no script: no file, and on neither side of the mapped share.
    expect(ms(profile.files)).toEqual({ 'a.js': 2.29 });
    expect(profile.mappedShare).toBe(1);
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

  it('VM and native frames keep their names and are no script, a script with no URL is injected, a script without a map is unmapped', () => {
    const resolve = frameResolver(join(tmpdir(), 'perf-profile-no-build'));
    // (idle) is left out of the list before any resolution (see the window test).
    for (const name of ['(program)', '(garbage collector)']) expect(resolve(frame(name))).toEqual({ name, file: '(native)', line: 0, script: false, mapped: false });
    // A VM frame is known by its name, whatever its script id.
    expect(resolve(frame('(program)', '', 0, 0, 5))).toMatchObject({ file: '(native)', script: false });
    // Native code: no URL and script id 0, a number in a trace (a string in the DevTools protocol).
    expect(resolve(frame('sqrt'))).toEqual({ name: 'sqrt', file: '(native)', line: 0, script: false, mapped: false });
    expect(resolve(frame('sqrt', '', 0, 0, '0'))).toMatchObject({ file: '(native)', script: false });
    // No URL and a script id: a script the page or the test tool evaluated (an init script, `evaluate`), unmapped.
    expect(resolve(frame('query', '', 6, 3, 47))).toEqual({ name: 'query', file: '(injected script)', line: 7, script: true, mapped: false });
    expect(resolve(frame('', '', 0, 0, '8'))).toEqual({ name: '(anonymous)', file: '(injected script)', line: 1, script: true, mapped: false });
    // Each frame is resolved once: a native function and an injected one of the same name and place are two frames.
    expect(resolve(frame('sqrt', '', 0, 0, 9))).toMatchObject({ file: '(injected script)', script: true });
    // A script with no map (an inline script of the page) and a URL that cannot be read: unmapped.
    expect(resolve(frame('i', 'http://localhost:6107/iframe.html?id=x', 3, 2))).toEqual({ name: 'i', file: 'http://localhost:6107/iframe.html?id=x (unmapped)', line: 4, script: true, mapped: false });
    expect(resolve(frame('', 'not a url', 0, 0))).toMatchObject({ name: '(anonymous)', script: true, mapped: false });
  });

  it('two functions with the same name in different files are two entries', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('render', 'a.js', 1, 0), 1], 3: [frame('render', 'b.js', 1, 0), 1] };
    const samples = [...repeat(12, [2, 100]), ...repeat(10, [3, 90])];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: [[MARK_START, 1000], [MARK_END, endAfter(samples, 90)]] }), named);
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
    // The last sample (of fn11) owns 1200 µs up to the end mark.
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: [[MARK_START, 1000], [MARK_END, endAfter(samples, 1200)]] }), named);
    // fn_i: i samples of 100 (i+1) µs, and its last one owns the first delta of fn_(i+1), 100 (i+2): 100 ((i+1)^2 + 1) µs;
    // fn11: 12 × 1200 µs. Total: 650 × 100 + 11 × 100 = 66.1 ms.
    expect(profile.totalMs).toBeCloseTo(66.1, 6);
    const lines = profileLines(profile);
    expect(lines[0]).toBe('  - self time, sampled (78 samples, 66.1 ms not idle, 100% mapped):');
    expect(lines.slice(1, 11)).toHaveLength(10);
    expect(lines[1]).toBe('    1. `fn11` f5.js:12: 14.4 ms (21.8%), 12 samples');
    expect(lines[2]).toBe('    2. `fn10` f4.js:11: 12.2 ms (18.5%), 11 samples');
    expect(lines[10]).toBe('    10. `fn2` f2.js:3: 1.0 ms (1.5%), 3 samples');
    // Files: f5 = fn5 + fn11 = 3.7 + 14.4 = 18.1 ms, f4 = 2.6 + 12.2, f3 = 1.7 + 10.1, f2 = 1.0 + 8.2, f1 = 0.5 + 6.5; f0 left out.
    expect(lines[11]).toBe(
      '  - files: f5.js 18.1 ms (27.4%, 18 samples); f4.js 14.8 ms (22.4%, 16 samples); f3.js 11.8 ms (17.9%, 14 samples); f2.js 9.2 ms (13.9%, 12 samples); f1.js 7.0 ms (10.6%, 10 samples)',
    );
    expect(lines).toHaveLength(12);
    // Native frames are named in the list with no line, and are no file.
    const gcSamples = [...repeat(20, [1, 10]), [2, 10]];
    const native = selfTimeProfile(traceOf({ nodes: { 1: [frame('(garbage collector)')], 2: [frame('w', 'a.js', 0, 0)] }, samples: gcSamples, marks: [[MARK_START, 0], [MARK_END, endAfter(gcSamples, 10)]] }), named);
    expect(profileLines(native).slice(1)).toEqual(['    1. `(garbage collector)` (native): 0.2 ms (95.2%), 20 samples', '    2. `w` a.js:1: 0.0 ms (4.8%), 1 samples', '  - files: a.js 0.0 ms (4.8%, 1 samples)']);
  });

  it('the share of mapped time in the header is rounded down', () => {
    const profile = { samples: 30, totalMs: 10, mappedShare: 0.996, functions: [], files: [] };
    expect(profileLines(profile)[0]).toBe('  - self time, sampled (30 samples, 10.0 ms not idle, 99% mapped):');
  });

  it('an unreliable profile prints no list and says why: under 20 non-idle samples, or under half of the time in scripts mapped', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('named', 'a.js', 1, 0), 1], 3: [frame('x', 'nomap.js', 1, 0), 1], 4: [frame('(idle)'), 1] };
    // The last sample owns `tail` µs, up to the end mark.
    const run = (samples, tail = 100) => selfTimeProfile(traceOf({ nodes, samples, marks: [[MARK_START, 1000], [MARK_END, endAfter(samples, tail)]] }), named);
    // Exactly 50% of the time mapped (idle samples do not count): a list.
    const half = run([...repeat(30, [4, 500]), ...repeat(10, [2, 100]), ...repeat(10, [3, 100])]);
    expect(half.reason).toBeUndefined();
    expect(half.mappedShare).toBe(0.5);
    // 49.55% (named: 9 × 99 + 101, x: 10 × 101): no list, and the share rounded down.
    const below = run([...repeat(10, [2, 99]), ...repeat(10, [3, 101])], 101);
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
      const busySamples = repeat(25, [2, 400]);
      const busy = traceOf({ nodes: { 1: [frame('(root)')], 2: [frame('heavy', 'a.js', 1, 0), 1] }, samples: busySamples, marks: [[MARK_START, 1000], [MARK_END, endAfter(busySamples, 400)]] });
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

describe('the mapped share and the time of a sample', () => {
  const window = (samples, tail) => [
    [MARK_START, 1000],
    [MARK_END, endAfter(samples, tail)],
  ];

  it('the mapped share is that of the time in scripts: (program) and native code count on neither side', () => {
    // A build with no map at all: every script frame is unmapped, whatever the share of (program) and native code.
    const resolve = frameResolver(join(tmpdir(), 'perf-profile-no-build'));
    const nodes = { 1: [frame('(root)')], 2: [frame('(program)'), 1], 3: [frame('sqrt'), 1], 4: [frame('work', 'http://localhost:6107/assets/chunk-x1.js', 0, 9), 1] };
    // (program) 70%, native 10%, script 20% of the time: nothing of the script mapped.
    const samples = [...repeat(70, [2, 100]), ...repeat(10, [3, 100]), ...repeat(20, [4, 100])];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: window(samples, 100) }), resolve);
    expect(profile).toEqual({ reason: 'not reliable: 0% mapped' });

    // Over and under the threshold, with 80% of the time in (program) and native code (which used to count as mapped).
    const mixed = { 1: [frame('(root)')], 2: [frame('(program)'), 1], 3: [frame('sqrt'), 1], 4: [frame('named', 'a.js', 1, 0), 1], 5: [frame('x', 'nomap.js', 1, 0), 1] };
    const run = (scriptSamples) => {
      const all = [...repeat(60, [2, 100]), ...repeat(20, [3, 100]), ...scriptSamples];
      return selfTimeProfile(traceOf({ nodes: mixed, samples: all, marks: window(all, scriptSamples.at(-1)[1]) }), named);
    };
    // named 10 × 100 (the first owns the 100 µs after it: same delta), x 10 × 100: 50% of the script time.
    const at = run([...repeat(10, [4, 100]), ...repeat(10, [5, 100])]);
    expect(at.reason).toBeUndefined();
    expect(at.mappedShare).toBe(0.5);
    // The total and the list still hold (program) and native code, with their time.
    expect(at.totalMs).toBeCloseTo(10, 6);
    expect(ms(at.functions)).toEqual({ '(program)': 6, sqrt: 2, named: 1, x: 1 });
    expect(ms(at.files)).toEqual({ 'a.js': 1, 'nomap.js': 1 });
    // named 9 × 99 + 101, x 10 × 101: 49.55% of the script time (89.9% of all the time, counted the old way).
    const under = run([...repeat(10, [4, 99]), ...repeat(10, [5, 101])]);
    expect(under).toEqual({ reason: 'not reliable: 49% mapped' });
  });

  it('a script with no URL is listed as an injected script and counts as unmapped', () => {
    const resolve = frameResolver(join(tmpdir(), 'perf-profile-no-build'));
    const nodes = { 1: [frame('(root)')], 2: [frame('query', '', 46, 3, 47), 1], 3: [frame('(program)'), 1] };
    const samples = [...repeat(30, [3, 100]), ...repeat(20, [2, 100])];
    expect(selfTimeProfile(traceOf({ nodes, samples, marks: window(samples, 100) }), resolve)).toEqual({ reason: 'not reliable: 0% mapped' });
    // Next to a mapped script of the same time: listed with its line, as a file of its own.
    const mapped = (f) => (f.url ? { name: f.functionName, file: 'a.js', line: 1, script: true, mapped: true } : resolve(f));
    const both = { ...nodes, 4: [frame('work', 'a.js', 0, 0), 1] };
    const half = [...repeat(20, [2, 100]), ...repeat(20, [4, 100])];
    const lines = profileLines(selfTimeProfile(traceOf({ nodes: both, samples: half, marks: window(half, 100) }), mapped));
    expect(lines).toEqual([
      '  - self time, sampled (40 samples, 4.0 ms not idle, 50% mapped):',
      '    1. `query` (injected script):47: 2.0 ms (50.0%), 20 samples',
      '    2. `work` a.js:1: 2.0 ms (50.0%), 20 samples',
      '  - files: (injected script) 2.0 ms (50.0%, 20 samples); a.js 2.0 ms (50.0%, 20 samples)',
    ]);
  });

  it('a sample owns the time until the next sample, not the time since the previous one', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('before', 'a.js', 1, 0), 1], 3: [frame('after', 'b.js', 1, 0), 1] };
    // `before` at ts 1100, then a jump of 5000 µs to the first `after`, then 20 × `after` every 100 µs.
    const samples = [[2, 100], [3, 5000], ...repeat(19, [3, 100])];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: window(samples, 100) }), named);
    // The jump is `before`'s: the time since the previous sample would give it 100 µs and `after` 6900 µs.
    expect(ms(profile.functions)).toEqual({ before: 5, after: 2 });
    expect(profile.totalMs).toBeCloseTo(7, 6);
  });

  it('samples written out of order are taken in time order', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('a', 'a.js', 1, 0), 1], 3: [frame('b', 'b.js', 1, 0), 1], 4: [frame('c', 'c.js', 1, 0), 1], 5: [frame('pad', 'p.js', 1, 0), 1] };
    // ts: a 1100, b 1300, c 1200 (a negative delta), then pad from 1400 on. In time order: a 1100 → c 1200 → b 1300 → pad.
    const samples = [[2, 100], [3, 200], [4, -100], [5, 200], ...repeat(19, [5, 100])];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: window(samples, 100) }), named);
    // In write order, a would own 200, b -100 and c 200.
    expect(ms(profile.functions.filter((f) => f.name !== 'pad'))).toEqual({ a: 0.1, c: 0.1, b: 0.1 });
    expect(profile.totalMs).toBeCloseTo(2.3, 6);
  });

  it('a sample of a node the profile does not hold is skipped, and the rest still makes a list', () => {
    const nodes = { 1: [frame('(root)')], 2: [frame('work', 'a.js', 1, 0), 1] };
    const samples = [...repeat(10, [2, 100]), [99, 100], ...repeat(10, [2, 100])];
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: window(samples, 100) }), named);
    expect(profile.samples).toBe(20);
    // The skipped sample's own interval is nobody's.
    expect(ms(profile.functions)).toEqual({ work: 2 });
  });

  it('samples of no time give a share of 0, not a list', () => {
    // At least 20 samples, all at the same ts as the end mark: no time anywhere.
    const nodes = { 1: [frame('(root)')], 2: [frame('work', 'a.js', 1, 0), 1] };
    const samples = repeat(25, [2, 0]);
    const profile = selfTimeProfile(traceOf({ nodes, samples, marks: window(samples, 0) }), named);
    expect(profile).toEqual({ reason: 'not reliable: 0% mapped' });
    expect(profileLines(profile)).toEqual(['  - functions: not reliable: 0% mapped']);
  });
});

describe('the files of a frame', () => {
  it('a map whose script is missing leaves the frame unmapped, without an exception', () => {
    const dir = tmp();
    try {
      const file = join(dir, 'assets', 'chunk-x1.js');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.map`, JSON.stringify({ version: 3, sources: ['../../packages/core/src/w.ts'], names: [], mappings: 'AAAA' }));
      const url = 'http://localhost:6107/assets/chunk-x1.js';
      expect(frameResolver(dir)(frame('f', url, 0, 0))).toEqual({ name: 'f', file: `${url} (unmapped)`, line: 1, script: true, mapped: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a name is taken from the mapping that starts at its column only, not from one that starts before it', () => {
    // A hand-made map of `x=foo();n=e=>1`: one mapping at column 0 (a.ts, named `otherThing`), one at column 10 (b.ts).
    // V8 places `n` at its parameter (column 10), its name is at column 8, where no mapping starts.
    const dir = tmp();
    try {
      const file = join(dir, 'assets', 'chunk-x1.js');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, 'x=foo();n=e=>1');
      writeFileSync(`${file}.map`, JSON.stringify({ version: 3, sources: ['../../packages/core/src/a.ts', '../../packages/core/src/b.ts'], names: ['otherThing'], mappings: 'AAAAA,UCAA' }));
      const url = 'http://localhost:6107/assets/chunk-x1.js';
      expect(frameResolver(dir)(frame('n', url, 0, 10))).toEqual({
        name: 'n',
        file: 'packages/core/src/b.ts',
        source: '../../packages/core/src/b.ts',
        line: 1,
        script: true,
        mapped: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a one-field mapping at the name\'s column gives no name: the name and file are the frame\'s origin, without an exception', () => {
    // `AAAAA,Q,CCAA`: a mapping at column 0, then a one-field segment at column 8 (where `n` is: no source), then column 10 (b.ts).
    const dir = tmp();
    try {
      const file = join(dir, 'assets', 'chunk-x1.js');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, 'x=foo();n=e=>1');
      writeFileSync(`${file}.map`, JSON.stringify({ version: 3, sources: ['../../packages/core/src/a.ts', '../../packages/core/src/b.ts'], names: ['otherThing'], mappings: 'AAAAA,Q,CCAA' }));
      const url = 'http://localhost:6107/assets/chunk-x1.js';
      expect(frameResolver(dir)(frame('n', url, 0, 10))).toEqual({
        name: 'n',
        file: 'packages/core/src/b.ts',
        source: '../../packages/core/src/b.ts',
        line: 1,
        script: true,
        mapped: true,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a frame with no URL and no script id is native code', () => {
    const dir = tmp();
    try {
      expect(frameResolver(dir)({ functionName: 'sqrt', url: '', lineNumber: 0, columnNumber: 0 })).toEqual({ name: 'sqrt', file: '(native)', line: 0, script: false, mapped: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
