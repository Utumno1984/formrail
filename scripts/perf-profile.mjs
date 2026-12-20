// The most expensive functions of a traced gesture (#1112, part 0f): reads the JS samples of a Chromium trace written by
// the diagnosis (scripts/perf-trace.mjs), keeps those of the renderer main thread of the measured frame between the
// user timing marks MARK_START and MARK_END, gives each sample's time to the function on top of its stack (self time),
// and names the minified frames from the hidden source maps of the `perf` build (PERF_SOURCEMAPS=1,
// .storybook/main.ts). The list is sampled, not a measure: printed only when it is reliable, otherwise the line says why.
import { existsSync, readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { join } from 'node:path';

/** The user timing marks the trace run places around the gesture (e2e/perf-trace/trace.ts). */
export const MARK_START = 'formrail-perf:start';
export const MARK_END = 'formrail-perf:end';
/** Below this many non-idle samples in the window, no list. */
export const MIN_SAMPLES = 20;
/** Below this share of the self time in scripts on mapped frames, no list (VM frames and native code count on neither side). */
export const MIN_MAPPED_SHARE = 0.5;
export const TOP_FUNCTIONS = 10;
export const TOP_FILES = 5;
/** Frames of the VM itself: no script, they keep their names. */
const VM_FRAMES = new Set(['(program)', '(garbage collector)', '(root)']);
const IDLE = '(idle)';

/** The main thread of the renderer of the story frame (`/iframe.html`), or null. */
export function measuredThread(events) {
  const started = events.find((e) => e.name === 'TracingStartedInBrowser');
  const frame = started?.args?.data?.frames?.find((f) => typeof f.url === 'string' && f.url.includes('/iframe.html'));
  const main = frame && events.find((e) => e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain' && e.pid === frame.processId);
  return main ? { pid: main.pid, tid: main.tid } : null;
}

/**
 * The samples of `thread`: one `{ ts, next, frame }` per sample, `ts` in the trace clock (µs), `next` the ts of the next
 * sample of its profile (Infinity for the last one). A profile starts with its `Profile` event (startTime) and goes on in
 * `ProfileChunk` events of the same id, which add nodes and samples.
 */
export function threadSamples(events, thread) {
  const onThread = (e) => e.pid === thread.pid && e.tid === thread.tid;
  const samples = [];
  for (const profile of events.filter((e) => e.name === 'Profile' && onThread(e))) {
    const nodes = new Map();
    const own = [];
    let ts = profile.args?.data?.startTime ?? profile.ts;
    // The chunks are written by V8's profiler thread: same process and profile id, not the same thread.
    for (const chunk of events.filter((e) => e.name === 'ProfileChunk' && e.pid === thread.pid && e.id === profile.id)) {
      const data = chunk.args?.data ?? {};
      for (const node of data.cpuProfile?.nodes ?? []) nodes.set(node.id, node.callFrame);
      const ids = data.cpuProfile?.samples ?? [];
      const deltas = data.timeDeltas ?? [];
      ids.forEach((id, i) => {
        ts += deltas[i] ?? 0;
        own.push({ ts, frame: nodes.get(id) });
      });
    }
    // V8 writes some samples out of order (a negative delta): in time order, as the DevTools flame chart (a stable sort).
    own.sort((a, b) => a.ts - b.ts);
    own.forEach((sample, i) => samples.push({ ...sample, next: own[i + 1]?.ts ?? Infinity }));
  }
  return samples;
}

/** The ts of the first MARK_START on `thread` and of the first MARK_END after it, or null. */
export function markWindow(events, thread) {
  const marks = (name) => events.filter((e) => e.name === name && e.pid === thread.pid && e.tid === thread.tid).map((e) => e.ts);
  const start = Math.min(...marks(MARK_START));
  const end = Math.min(...marks(MARK_END).filter((ts) => ts >= start));
  return Number.isFinite(start) && Number.isFinite(end) ? { start, end } : null;
}

const NAME_TAIL = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*$/u;
/** Words that come before a parameter list or a value without naming a function. */
const NOT_NAMES = new Set(['function', 'async', 'return', 'typeof', 'void', 'await', 'yield', 'new', 'in', 'of', 'case', 'if', 'while', 'for', 'switch', 'catch', 'null', 'true', 'false', 'this']);

/**
 * The name of the function that V8 places at `column` of a line of generated (minified) code, with its column, or null.
 * V8 places a function at its parameter list: `(` (`function y(e)`, `gammaWork(e)`, `n=(e)=>`) or the parameter of
 * `e=>`. The name is the identifier right before the `(`, or the binding before an `=` (`n=e=>`) or the key before a `:`
 * in an object (`{a:(e)=>`); null for an anonymous function (`function(`, `map(e=>`, `c?x:e=>`).
 */
export function functionName(code, column) {
  let head = code.slice(0, column).trimEnd();
  const tail = () => {
    const name = NAME_TAIL.exec(head)?.[0];
    return name && !NOT_NAMES.has(name) ? { column: head.length - name.length, name } : null;
  };
  if (code[column] === '(') {
    const named = tail();
    if (named) return named;
    if (head.endsWith('async')) head = head.slice(0, -'async'.length).trimEnd();
  }
  const binding = /(?:^|[^=!<>])=$/.test(head);
  if (!binding && !head.endsWith(':')) return null;
  head = head.slice(0, -1).trimEnd();
  const named = tail();
  // A key, not the branch of a conditional: `{a:` or `,a:`.
  if (!binding && !/[{,]\s*$/.test(head.slice(0, named?.column ?? 0))) return null;
  return named;
}

/** How a source of a map is shown: `packages/…` for this repository's packages, the package name for a dependency. */
export function displayFile(source) {
  const deps = [...source.matchAll(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)/g)];
  if (deps.length) return deps[deps.length - 1][1];
  const own = /(?:^|\/)(packages\/[^/]+\/src\/.*)$/.exec(source);
  if (own) return own[1];
  return source.replace(/^(?:\.\.?\/)+/, '');
}

/** The label of a frame of a script with no URL (one the page or the test tool evaluated: an init script, `evaluate`). */
export const INJECTED = '(injected script)';

/**
 * A frame resolver: `resolve(callFrame)` gives `{ name, file, line, script, mapped }`: `script` false for a frame with no
 * script (the VM's own frames and native code, never mapped), `mapped` true for a frame of a script named from a map. A
 * script of the served build is found at `<staticDir><path of its URL>`, its map next to it (`.map`); each map is read
 * once, each frame resolved once.
 */
export function frameResolver(staticDir) {
  const maps = new Map();
  const resolved = new Map();
  const mapOf = (url) => {
    let path;
    try {
      path = join(staticDir, decodeURIComponent(new URL(url).pathname));
    } catch {
      return null;
    }
    if (!maps.has(path)) {
      const found = existsSync(`${path}.map`) && existsSync(path);
      maps.set(path, found && { map: new SourceMap(JSON.parse(readFileSync(`${path}.map`, 'utf8'))), lines: readFileSync(path, 'utf8').split('\n') });
    }
    return maps.get(path);
  };
  const resolve = (frame) => {
    const minified = frame.functionName || '(anonymous)';
    // VM frames, and native code (a built-in, a host function: no URL, script id 0): no script to map, they keep their names.
    if (VM_FRAMES.has(frame.functionName) || (!frame.url && String(frame.scriptId ?? 0) === '0')) return { name: minified, file: '(native)', line: 0, script: false, mapped: false };
    // A script with no URL has no file and no map: its time is script time, unmapped.
    if (!frame.url) return { name: minified, file: INJECTED, line: frame.lineNumber + 1, script: true, mapped: false };
    const unmapped = { name: minified, file: `${frame.url} (unmapped)`, line: frame.lineNumber + 1, script: true, mapped: false };
    const entry = mapOf(frame.url);
    if (!entry) return unmapped;
    // The trace's positions and findEntry's are 0-based. findEntry, not findOrigin: findOrigin moves the column by the
    // distance from the start of the mapping, and the name it gives is the identifier's at that place, never the
    // function's. The name of a function is the map's name of its name in the generated code (a minified identifier's
    // original name), or that identifier itself when the build kept it.
    const origin = entry.map.findEntry(frame.lineNumber, frame.columnNumber);
    if (!origin.originalSource) return unmapped;
    const named = functionName(entry.lines[frame.lineNumber] ?? '', frame.columnNumber);
    // findEntry gives the mapping that covers a column, which may start before it: only one that starts at the name's
    // column is the name's (its original name and place), otherwise the name is the generated one at the frame's place.
    const at = named && entry.map.findEntry(frame.lineNumber, named.column);
    const own = at && at.generatedColumn === named.column && at.originalSource ? at : null;
    const place = own ?? origin;
    const name = named ? own?.name || named.name : minified;
    return { name, file: displayFile(place.originalSource), source: place.originalSource, line: place.originalLine + 1, script: true, mapped: true };
  };
  return (frame) => {
    const key = `${frame.functionName}\0${frame.url}\0${frame.scriptId}\0${frame.lineNumber}\0${frame.columnNumber}`;
    if (!resolved.has(key)) resolved.set(key, resolve(frame));
    return resolved.get(key);
  };
}

/** Adds `time` (µs) and one sample to the entry of `key`. */
function add(table, key, entry, time) {
  const row = table.get(key) ?? { ...entry, ms: 0, samples: 0 };
  row.ms += time / 1000;
  row.samples += 1;
  table.set(key, row);
}

const byTime = (a, b) => b.ms - a.ms || b.samples - a.samples;

/**
 * The self-time profile of a parsed trace: `{ reason }` when there is no list to print, otherwise the top functions and
 * files with the totals. `resolve` names a call frame (frameResolver). A sample owns the time until the next sample, as in
 * the DevTools flame chart; the last one of the window stops at the end mark. The mapped share is that of the time in
 * scripts: the VM's frames and native code have no script to map, and count on neither side.
 */
export function selfTimeProfile(trace, resolve) {
  const events = Array.isArray(trace?.traceEvents) ? trace.traceEvents : [];
  const thread = measuredThread(events);
  const all = thread ? threadSamples(events, thread) : [];
  if (all.length === 0) return { reason: 'no JS samples in the trace' };
  const window = markWindow(events, thread);
  if (!window) return { reason: `no ${MARK_START} and ${MARK_END} marks in the trace` };
  const functions = new Map();
  const files = new Map();
  let total = 0;
  let scriptTime = 0;
  let mappedTime = 0;
  let samples = 0;
  for (const { ts, next, frame } of all) {
    if (ts < window.start || ts > window.end || !frame || frame.functionName === IDLE) continue;
    const r = resolve(frame);
    const time = Math.min(next, window.end) - ts;
    total += time;
    samples += 1;
    add(functions, `${r.name}\0${r.source ?? r.file}\0${r.line}`, { name: r.name, file: r.file, line: r.line }, time);
    if (!r.script) continue;
    scriptTime += time;
    if (r.mapped) mappedTime += time;
    add(files, r.file, { file: r.file }, time);
  }
  if (samples < MIN_SAMPLES) return { reason: `too few samples (${samples})` };
  const share = scriptTime > 0 ? mappedTime / scriptTime : 0;
  if (share < MIN_MAPPED_SHARE) return { reason: `not reliable: ${Math.floor(share * 100)}% mapped` };
  return {
    samples,
    totalMs: total / 1000,
    mappedShare: share,
    functions: [...functions.values()].sort(byTime).slice(0, TOP_FUNCTIONS),
    files: [...files.values()].sort(byTime).slice(0, TOP_FILES),
  };
}

const pct = (ms, totalMs) => `${((ms / totalMs) * 100).toFixed(1)}%`;

/** The summary lines of a profile, nested under the gesture's line of the "Traces" section. */
export function profileLines(profile) {
  if (profile.reason) return [`  - functions: ${profile.reason}`];
  const { samples, totalMs, mappedShare, functions, files } = profile;
  const where = (f) => (f.file === '(native)' ? f.file : `${f.file}:${f.line}`);
  return [
    `  - self time, sampled (${samples} samples, ${totalMs.toFixed(1)} ms not idle, ${Math.floor(mappedShare * 100)}% mapped):`,
    ...functions.map((f, i) => `    ${i + 1}. \`${f.name}\` ${where(f)}: ${f.ms.toFixed(1)} ms (${pct(f.ms, totalMs)}), ${f.samples} samples`),
    `  - files: ${files.map((f) => `${f.file} ${f.ms.toFixed(1)} ms (${pct(f.ms, totalMs)}, ${f.samples} samples)`).join('; ')}`,
  ];
}

/** The summary lines of a trace file, its frames named by `resolve` (frameResolver); never throws (a list that cannot be computed says why). */
export function traceProfileLines(file, resolve) {
  try {
    return profileLines(selfTimeProfile(JSON.parse(readFileSync(file, 'utf8')), resolve));
  } catch (error) {
    return [`  - functions: not computed: ${String(error?.message ?? error).split('\n')[0]}`];
  }
}
