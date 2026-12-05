#!/usr/bin/env node
// mutation-probe.mjs: targeted, hand-picked mutations, one at a time, with the file always restored (spec §1.13.2).
//
// Usage:
//   node scripts/mutation-probe.mjs --spec <file.json> [--timeout <seconds>]
//   node scripts/mutation-probe.mjs --file <file> --find <text> --replace <text> --test <test file>
//                                   [--note <text>] [--timeout <seconds>]
// A value that starts with a dash is written as `--find=-1`. A full round runs through
// `scripts/heavy.sh --class build node scripts/mutation-probe.mjs --spec <file.json>`.
//
// Spec file: a JSON array of mutations, each
//   { "file": "...", "find": "...", "replace": "...", "test": "...", "note": "...", "command": ["..."] }
// `note` and `command` are optional. Relative paths resolve against the current directory. `find` is plain text
// (never a regular expression, it may span several lines) and must occur exactly once in `file`, counting
// overlapping occurrences; `replace` may be empty (a removed guard).
//
// What it does, in order:
//   1. If a previous run was killed while a mutation was applied (SIGKILL, power loss), it restores that file from
//      the journal it keeps under the git directory (`git rev-parse --git-path mutation-probe`, so every worktree has
//      its own) before anything else, and says so. A journal that points to a file changed since is never applied:
//      the probe reports it and stops (exit 3), keeping the original bytes next to the journal.
//   2. It validates every mutation; an invalid one (missing file or test file, `find` absent or ambiguous, `find`
//      equal to `replace`, unknown key) is reported with its reason and never touches a file; the others still run.
//   3. Baseline: it runs every distinct test command once on the unmutated tree. A red baseline stops the probe
//      before any mutation (exit 2): verdicts on a red baseline are meaningless.
//   4. For each valid mutation: it writes the journal, applies the mutation, runs only the indicated test file,
//      restores the original bytes (checked by hash) and removes the journal, whatever the outcome: test passed,
//      failed or timed out, an error inside the probe, SIGINT, SIGTERM or SIGHUP. A file that is no longer the
//      mutated content at that point (another process saved it during the run) is never overwritten: the probe
//      reports it and stops (exit 3), keeping the journal and the original bytes.
//   5. It compares every touched file with its hash at start and `git status --porcelain` with its output at start.
//      The tree may be dirty at start (the probe runs on uncommitted work); it must be identical at the end.
//
// Runner: by default `vitest run <test file>` (the `vitest` of the nearest `node_modules/.bin`), from the directory
// of the nearest `package.json` above the test file, with no timeout, retry or threshold flag. A mutation may set
// `"command"` (an array): the test file path, relative to that directory, is appended to it.
// Verdict: test exit code non-zero = killed (the code is shown); exit 0 = SURVIVED; a run longer than the timeout
// (default 300 seconds, `--timeout`) is stopped (its whole process group) and reported as `killed (timeout)`.
//
// Exit codes:
//   0    every valid mutation was killed
//   1    at least one mutation SURVIVED
//   2    unusable input (bad arguments, empty spec, no valid mutation, another probe running in this worktree)
//        or a red baseline
//   3    restore failure: a file or `git status` differs from the start, or a journal could not be applied
//   130 / 143 / 129   interrupted by SIGINT / SIGTERM / SIGHUP after restoring (3 if the restore failed)
//
// Node built-ins only: no dependency.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const EXIT = Object.freeze({ ALL_KILLED: 0, SURVIVED: 1, UNUSABLE: 2, RESTORE_FAILURE: 3 });
export const SIGNAL_EXIT = Object.freeze({ SIGINT: 130, SIGTERM: 143, SIGHUP: 129 });
export const DEFAULT_TIMEOUT_SECONDS = 300;
export const MAX_TIMEOUT_SECONDS = 2_147_483; // setTimeout takes at most 2^31 - 1 ms
export const STOP_WAIT_MS = 5000; // after a signal: how long to wait for the killed runner to exit
export const LOCK_ATTEMPTS = 50; // taking the lock: attempts, LOCK_RETRY_MS apart, while another start breaks a stale lock
export const LOCK_RETRY_MS = 20;
const KEYS = new Set(['file', 'find', 'replace', 'test', 'note', 'command']);
const OUTPUT_TAIL = 64 * 1024;

export const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

/** Occurrences of `needle` in `haystack` (Buffers), overlapping ones included, and the index of the first. */
export function occurrences(haystack, needle) {
  let count = 0;
  let first = -1;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    if (first === -1) first = at;
    count += 1;
  }
  return { count, first };
}

/** 1-based line of a byte index. */
export function lineOf(buffer, index) {
  let line = 1;
  for (let at = buffer.indexOf(10); at !== -1 && at < index; at = buffer.indexOf(10, at + 1)) line += 1;
  return line;
}

/** A Markdown code span safe inside a table cell: one line, `|` escaped, enough backticks. */
export function codeSpan(text) {
  const flat = text.replace(/\r/g, '\\r').replace(/\n/g, '\\n').replace(/\|/g, '\\|');
  if (flat === '') return '(empty)';
  const fence = flat.includes('`') ? '``' : '`';
  return fence === '`' ? `\`${flat}\`` : `\`\` ${flat} \`\``;
}

/** The directory of the nearest `package.json` at or above `start`, or `fallback` when there is none. */
export function nearestPackageDir(start, fallback) {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) return dir;
    if (dirname(dir) === dir) return fallback;
  }
}

/** The nearest `node_modules/.bin/vitest` at or above `start`, or null. */
export function findVitest(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    const bin = join(dir, 'node_modules', '.bin', 'vitest');
    if (existsSync(bin)) return bin;
    if (dirname(dir) === dir) return null;
  }
}

/** How a test file is run: `{ cwd, argv }`, or `{ error }`. */
export function resolveRunner(testFile, command, repoRoot) {
  const cwd = nearestPackageDir(dirname(testFile), repoRoot);
  const rel = relative(cwd, testFile);
  if (command) return { cwd, argv: [...command, rel] };
  const vitest = findVitest(cwd);
  if (!vitest) return { error: `no node_modules/.bin/vitest found from ${cwd}` };
  return { cwd, argv: [vitest, 'run', rel] };
}

const isFile = (path) => existsSync(path) && statSync(path).isFile();

/**
 * Validates one raw mutation. Returns `{ valid: false, reason, label }` or the resolved mutation
 * `{ valid: true, file, find, replace, test, note, runner, line }`. Reads files, never writes.
 */
export function validateMutation(raw, cwd, repoRoot) {
  const label = { file: typeof raw?.file === 'string' ? raw.file : '?', find: typeof raw?.find === 'string' ? raw.find : '', replace: typeof raw?.replace === 'string' ? raw.replace : '' };
  const invalid = (reason) => ({ valid: false, reason, label, note: typeof raw?.note === 'string' ? raw.note : undefined });
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return invalid('a mutation must be an object');
  const unknown = Object.keys(raw).filter((key) => !KEYS.has(key));
  if (unknown.length > 0) return invalid(`unknown key ${unknown.map((k) => `"${k}"`).join(', ')}`);
  for (const key of ['file', 'find', 'replace', 'test']) {
    if (typeof raw[key] !== 'string') return invalid(`"${key}" must be a string`);
  }
  if (raw.note !== undefined && typeof raw.note !== 'string') return invalid('"note" must be a string');
  if (raw.command !== undefined && (!Array.isArray(raw.command) || raw.command.length === 0 || raw.command.some((p) => typeof p !== 'string'))) {
    return invalid('"command" must be a non-empty array of strings');
  }
  if (raw.find === '') return invalid('"find" is empty');
  if (raw.find === raw.replace) return invalid('"find" equals "replace"');
  const file = resolve(cwd, raw.file);
  if (!isFile(file)) return invalid(`file not found: ${raw.file}`);
  const test = resolve(cwd, raw.test);
  if (!isFile(test)) return invalid(`test file not found: ${raw.test}`);
  const content = readFileSync(file);
  const { count, first } = occurrences(content, Buffer.from(raw.find));
  if (count !== 1) return invalid(`"find" has ${count} occurrences in ${raw.file}, expected exactly 1`);
  const runner = resolveRunner(test, raw.command, repoRoot);
  if (runner.error) return invalid(runner.error);
  return { valid: true, file, find: raw.find, replace: raw.replace, test, note: raw.note, runner, line: lineOf(content, first), label };
}

/** The mutated bytes of `original`: the single occurrence of `find` replaced, every other byte untouched. */
export function mutate(original, find, replace) {
  const needle = Buffer.from(find);
  const { count, first } = occurrences(original, needle);
  if (count !== 1) throw new Error(`"find" has ${count} occurrences, expected exactly 1`);
  return Buffer.concat([original.subarray(0, first), Buffer.from(replace), original.subarray(first + needle.length)]);
}

/**
 * Runs one test command; resolves `{ code, signal, timedOut, output, error }`. The child gets its own process group,
 * killed as a whole on timeout and after the leader exits (no worker left behind). `track.child` is the running child.
 */
export function runTest(runner, timeoutMs, track = {}) {
  return new Promise((done) => {
    let output = '';
    const keep = (chunk) => {
      output = (output + chunk).slice(-OUTPUT_TAIL);
    };
    let child;
    try {
      child = spawn(runner.argv[0], runner.argv.slice(1), { cwd: runner.cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      done({ code: null, signal: null, timedOut: false, output, error });
      return;
    }
    track.child = child;
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      track.child = undefined;
      done({ code: null, signal: null, timedOut: false, output, error });
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      killGroup(child);
      track.child = undefined;
      done({ code, signal, timedOut, output });
    });
  });
}

/**
 * Kills the runner's process group, then calls `then` once the runner has exited and this process has reaped it, or
 * after `limitMs` if the exit never comes. `then` runs inside the runner's 'exit' event, before any promise
 * continuation, so a run interrupted by a signal cannot move on to its next step while it waits.
 */
export function stopRunner(child, limitMs, then) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    then();
    return;
  }
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    then();
  };
  const timer = setTimeout(finish, limitMs);
  child.once('exit', finish);
  killGroup(child);
}

function killGroup(child) {
  if (!child?.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // the group is already gone
  }
}

/** True when a test run counts as a pass. */
export const passed = (result) => !result.error && !result.timedOut && result.code === 0;

// ---- journal and lock, under the git directory --------------------------------------------------------------------

export function statePaths(dir) {
  return { dir, journal: join(dir, 'journal.json'), original: join(dir, 'original'), lock: join(dir, 'lock') };
}

function writeDurable(path, data) {
  const fd = openSync(path, 'w');
  try {
    writeSync(fd, data);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Records the original bytes of `file` before it is mutated: the original first, then the journal (atomic rename). */
export function writeJournal(paths, file, original, mutated) {
  mkdirSync(paths.dir, { recursive: true });
  writeDurable(paths.original, original);
  const entry = { version: 1, pid: process.pid, file, originalSha256: sha256(original), mutatedSha256: sha256(mutated) };
  writeDurable(`${paths.journal}.tmp`, `${JSON.stringify(entry, null, 2)}\n`);
  renameSync(`${paths.journal}.tmp`, paths.journal);
}

export function clearJournal(paths) {
  rmSync(paths.journal, { force: true });
  rmSync(paths.original, { force: true });
}

/** Writes `original` back to `file` and checks it by hash. Throws when the bytes on disk differ afterwards. */
export function restoreFile(file, original) {
  writeFileSync(file, original);
  if (sha256(readFileSync(file)) !== sha256(original)) throw new Error(`${file} still differs from its original after the restore`);
}

/**
 * Applies a journal left by an interrupted run. Returns `{ status: 'none' | 'restored' | 'intact' | 'refused', message }`.
 * The journal is removed only after a successful restore (or when the file is already intact).
 */
export function recoverJournal(paths) {
  if (!existsSync(paths.journal)) return { status: 'none' };
  let entry;
  let original;
  try {
    entry = JSON.parse(readFileSync(paths.journal, 'utf8'));
    original = readFileSync(paths.original);
  } catch (error) {
    return { status: 'refused', message: `the journal ${paths.journal} of an interrupted run cannot be read (${error.message}); restore the file by hand, then delete ${paths.dir}` };
  }
  if (typeof entry?.file !== 'string' || sha256(original) !== entry.originalSha256) {
    return { status: 'refused', message: `the journal ${paths.journal} of an interrupted run is inconsistent; restore the file by hand, then delete ${paths.dir}` };
  }
  const current = existsSync(entry.file) ? sha256(readFileSync(entry.file)) : null;
  if (current === entry.originalSha256) {
    clearJournal(paths);
    return { status: 'intact', message: `journal of an interrupted run found: ${entry.file} was already intact, journal removed` };
  }
  if (current !== entry.mutatedSha256) {
    return {
      status: 'refused',
      message:
        `journal of an interrupted run found, but ${entry.file} was changed since the mutation (it is neither the original nor the mutated content): ` +
        `not overwritten. The original bytes are in ${paths.original}; compare, restore by hand, then delete ${paths.journal}`,
    };
  }
  try {
    restoreFile(entry.file, original);
  } catch (error) {
    return { status: 'refused', message: `journal of an interrupted run found, but restoring ${entry.file} failed: ${error.message}` };
  }
  clearJournal(paths);
  return { status: 'restored', message: `restored ${entry.file} from the journal of an interrupted run (pid ${entry.pid})` };
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The pid written in a lock file: a number (NaN when the content is not one), or undefined when the file is gone. */
function lockHolder(path) {
  try {
    return Number.parseInt(readFileSync(path, 'utf8'), 10);
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

const liveHolder = (pid) => Number.isInteger(pid) && pid > 0 && alive(pid);

/** `linkSync(from, to)`: true when `to` was created, false when it already exists. Never replaces `to`. */
function linkNew(from, to) {
  try {
    linkSync(from, to);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  }
}

/**
 * Removes a stale lock, holding `<lock>.break` so only one start at a time can remove it: a start that reads the lock
 * as stale and then removes it must not remove the lock another start has just taken. The lock is read again under
 * `<lock>.break`, where nothing but its (dead) holder could remove it and nothing can replace it. Returns true when
 * the lock is gone, false when another start is breaking it (retry later), or an error message.
 */
export function breakStaleLock(paths, mine) {
  const breaker = `${paths.lock}.break`;
  if (!linkNew(mine, breaker)) {
    const pid = lockHolder(breaker);
    if (pid !== undefined && !liveHolder(pid)) {
      return `a takeover of a stale lock was interrupted (pid ${pid}); if no mutation probe is running in this worktree, delete ${breaker} and ${paths.lock}`;
    }
    return false;
  }
  try {
    const pid = lockHolder(paths.lock);
    if (pid !== undefined && !liveHolder(pid)) rmSync(paths.lock, { force: true });
    return true;
  } finally {
    rmSync(breaker, { force: true });
  }
}

/**
 * Takes the per-worktree lock; returns an error message when a live probe holds it. A stale lock (dead pid) is taken
 * over. The lock is created only by `linkSync` from a file that already holds this pid, so it is never seen empty and
 * never replaced; a lock that disappears while it is read is retried, at most LOCK_ATTEMPTS times.
 */
export function acquireLock(paths) {
  mkdirSync(paths.dir, { recursive: true });
  const mine = join(paths.dir, `lock.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  writeDurable(mine, `${process.pid}\n`);
  try {
    for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
      if (linkNew(mine, paths.lock)) return null;
      const pid = lockHolder(paths.lock);
      if (pid === undefined) continue;
      if (liveHolder(pid)) return `another mutation probe is running in this worktree (pid ${pid}); if none is, delete ${paths.lock}`;
      const broken = breakStaleLock(paths, mine);
      if (typeof broken === 'string') return broken;
      if (!broken) pause(LOCK_RETRY_MS);
    }
    return `cannot take the lock ${paths.lock} after ${LOCK_ATTEMPTS} attempts`;
  } finally {
    rmSync(mine, { force: true });
  }
}

export function releaseLock(paths) {
  try {
    if (Number.parseInt(readFileSync(paths.lock, 'utf8'), 10) === process.pid) rmSync(paths.lock, { force: true });
  } catch {
    // no lock
  }
}

// ---- the run --------------------------------------------------------------------------------------------------------

const git = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8' });

/** `git status --porcelain` of the repository, or throws. */
function porcelain(repoRoot) {
  const status = git(repoRoot, ['status', '--porcelain', '--untracked-files=all']);
  if (status.status !== 0) throw new Error(`git status failed: ${status.stderr.trim()}`);
  return status.stdout;
}

/** The differences between the start and now: touched files by hash, `git status --porcelain` by line. */
export function treeDifferences(ctx) {
  const differences = [];
  for (const [file, hash] of ctx.startHashes) {
    const now = existsSync(file) ? sha256(readFileSync(file)) : null;
    if (now !== hash) differences.push(`${relative(ctx.repoRoot, file)} differs from its content at start`);
  }
  const before = ctx.startStatus.split('\n').filter(Boolean);
  const after = porcelain(ctx.repoRoot).split('\n').filter(Boolean);
  for (const line of after) if (!before.includes(line)) differences.push(`git status: new line "${line}"`);
  for (const line of before) if (!after.includes(line)) differences.push(`git status: missing line "${line}"`);
  return differences;
}

/**
 * Restores the mutation being applied, if any, then removes its journal. Throws when the restore fails, and when the
 * file on disk is no longer the mutated content (another process saved it during the run): then it is not
 * overwritten, and the journal and the original bytes are kept. A file already back to its original bytes is left as
 * it is.
 */
export function restoreActive(ctx) {
  const active = ctx.active;
  if (!active) return false;
  const current = existsSync(active.file) ? sha256(readFileSync(active.file)) : null;
  if (current !== sha256(active.original)) {
    if (current !== active.mutatedSha256) {
      throw new Error(
        `${active.file} was changed during the run (it is neither the original nor the mutated content): not overwritten. ` +
          `The original bytes are in ${ctx.paths.original}; compare, restore by hand, then delete ${ctx.paths.journal}`,
      );
    }
    restoreFile(active.file, active.original);
  }
  clearJournal(ctx.paths);
  ctx.active = null;
  return true;
}

/**
 * Applies one valid mutation, runs its test and restores the file whatever happens (pass, fail, timeout, a throw
 * inside `run`). Returns the test result.
 */
export async function probeMutation(mutation, ctx, run = runTest) {
  const original = readFileSync(mutation.file);
  if (sha256(original) !== ctx.startHashes.get(mutation.file)) {
    throw new RestoreError(`${relative(ctx.repoRoot, mutation.file)} changed during the run: stopped before mutating it`);
  }
  const mutated = mutate(original, mutation.find, mutation.replace);
  writeJournal(ctx.paths, mutation.file, original, mutated);
  ctx.active = { file: mutation.file, original, mutatedSha256: sha256(mutated) };
  try {
    writeFileSync(mutation.file, mutated);
    return await run(mutation.runner, ctx.timeoutMs, ctx.track);
  } finally {
    try {
      restoreActive(ctx);
    } catch (error) {
      // eslint-disable-next-line no-unsafe-finally -- a failed restore must win over any other outcome
      throw new RestoreError(error.message);
    }
  }
}

export class RestoreError extends Error {}

/** The verdict cell of a result. */
export function verdict(result, testLabel, timeoutSeconds) {
  if (result.timedOut) return `killed (timeout) by ${testLabel}, after ${timeoutSeconds} s`;
  if (passed(result)) return 'SURVIVED';
  return `killed by ${testLabel} (${result.signal ? `signal ${result.signal}` : `exit ${result.code}`})`;
}

export function formatTable(rows) {
  const lines = ['| file:line | mutation | test that kills it / SURVIVED |', '| --- | --- | --- |'];
  for (const row of rows) {
    const mutation = `${codeSpan(row.find)} → ${codeSpan(row.replace)}${row.note ? ` (${row.note.replace(/\|/g, '\\|').replace(/\n/g, ' ')})` : ''}`;
    lines.push(`| ${row.where} | ${mutation} | ${row.result} |`);
  }
  return lines.join('\n');
}

const USAGE = `Usage:
  node scripts/mutation-probe.mjs --spec <file.json> [--timeout <seconds>]
  node scripts/mutation-probe.mjs --file <file> --find <text> --replace <text> --test <test file> [--note <text>] [--timeout <seconds>]
Exit codes: 0 every valid mutation killed, 1 at least one survived, 2 unusable input or red baseline, 3 restore failure.
  130 / 143 / 129 interrupted by SIGINT / SIGTERM / SIGHUP after restoring (3 if the restore failed).`;

class UsageError extends Error {}

/** Parses the command line into `{ mutations, timeoutSeconds }`; throws UsageError. */
export function parseCommandLine(args, cwd) {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      options: {
        spec: { type: 'string' },
        file: { type: 'string' },
        find: { type: 'string' },
        replace: { type: 'string' },
        test: { type: 'string' },
        note: { type: 'string' },
        timeout: { type: 'string' },
        help: { type: 'boolean' },
      },
      strict: true,
      allowPositionals: false,
    }));
  } catch (error) {
    throw new UsageError(error.message);
  }
  if (values.help) return { help: true };
  let timeoutSeconds = DEFAULT_TIMEOUT_SECONDS;
  if (values.timeout !== undefined) {
    timeoutSeconds = Number(values.timeout);
    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) throw new UsageError(`--timeout must be a positive number of seconds, got "${values.timeout}"`);
    // Above this, setTimeout overflows and fires at once: every mutation would be a false "killed (timeout)".
    if (timeoutSeconds > MAX_TIMEOUT_SECONDS) throw new UsageError(`--timeout must be at most ${MAX_TIMEOUT_SECONDS} seconds, got "${values.timeout}"`);
  }
  const single = ['file', 'find', 'replace', 'test', 'note'].filter((key) => values[key] !== undefined);
  if (values.spec !== undefined) {
    if (single.length > 0) throw new UsageError(`--spec cannot be combined with --${single.join(', --')}`);
    let mutations;
    try {
      mutations = JSON.parse(readFileSync(resolve(cwd, values.spec), 'utf8'));
    } catch (error) {
      throw new UsageError(`cannot read the spec ${values.spec}: ${error.message}`);
    }
    if (!Array.isArray(mutations)) throw new UsageError(`the spec ${values.spec} must be a JSON array of mutations`);
    if (mutations.length === 0) throw new UsageError(`the spec ${values.spec} is an empty array: nothing to probe`);
    return { mutations, timeoutSeconds };
  }
  const missing = ['file', 'find', 'replace', 'test'].filter((key) => values[key] === undefined);
  if (missing.length > 0) throw new UsageError(`missing --${missing.join(', --')} (or use --spec)`);
  const mutation = { file: values.file, find: values.find, replace: values.replace, test: values.test };
  if (values.note !== undefined) mutation.note = values.note;
  return { mutations: [mutation], timeoutSeconds };
}

/** The whole run. `io` = `{ out, err }` line writers. Returns the exit code. */
export async function main(args, { cwd = process.cwd(), io = { out: console.log, err: console.error } } = {}) {
  const { out, err } = io;
  let parsed;
  try {
    parsed = parseCommandLine(args, cwd);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    err(`mutation-probe: ${error.message}\n${USAGE}`);
    return EXIT.UNUSABLE;
  }
  if (parsed.help) {
    out(USAGE);
    return EXIT.ALL_KILLED;
  }

  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  const gitPath = git(cwd, ['rev-parse', '--git-path', 'mutation-probe']);
  if (top.status !== 0 || gitPath.status !== 0) {
    err('mutation-probe: not inside a git repository (the journal lives under the git directory)');
    return EXIT.UNUSABLE;
  }
  const repoRoot = top.stdout.trim();
  const paths = statePaths(resolve(cwd, gitPath.stdout.trim()));
  let lockError;
  try {
    lockError = acquireLock(paths);
  } catch (error) {
    err(`mutation-probe: cannot take the lock ${paths.lock}: ${error.message}`);
    return EXIT.UNUSABLE;
  }
  if (lockError) {
    err(`mutation-probe: ${lockError}`);
    return EXIT.UNUSABLE;
  }

  const ctx = { repoRoot, paths, active: null, track: {}, timeoutMs: parsed.timeoutSeconds * 1000, startHashes: new Map(), startStatus: null };
  let stopping = false;
  const onSignal = (signal) => {
    if (stopping) return;
    stopping = true;
    stopRunner(ctx.track.child, STOP_WAIT_MS, () => finishInterrupted(signal));
  };
  const finishInterrupted = (signal) => {
    let code = SIGNAL_EXIT[signal];
    let restored = false;
    try {
      restored = restoreActive(ctx);
      err(`mutation-probe: interrupted by ${signal}; ${restored ? 'the mutated file was restored' : 'no mutation was applied'}`);
      const differences = ctx.startStatus === null ? [] : treeDifferences(ctx);
      if (differences.length > 0) {
        for (const line of differences) err(`  ${line}`);
        out('working tree: CHANGED');
        code = EXIT.RESTORE_FAILURE;
      } else if (ctx.startStatus !== null) {
        out('working tree: unchanged');
      }
    } catch (error) {
      err(`mutation-probe: interrupted by ${signal}; RESTORE FAILED: ${error.message} (journal kept in ${paths.journal})`);
      code = EXIT.RESTORE_FAILURE;
    }
    releaseLock(paths);
    process.exit(code);
  };
  const signals = Object.keys(SIGNAL_EXIT);
  for (const signal of signals) process.on(signal, onSignal);

  try {
    return await run(parsed, ctx, cwd, io);
  } catch (error) {
    // Unexpected (EACCES, a corrupt git index, ...): never exit 1, which means "a mutation survived".
    err(`mutation-probe: unexpected error: ${error.message}${ctx.active ? ` (a mutation may still be applied; journal in ${paths.journal})` : ''}`);
    return ctx.active ? EXIT.RESTORE_FAILURE : EXIT.UNUSABLE;
  } finally {
    for (const signal of signals) process.off(signal, onSignal);
    releaseLock(paths);
  }
}

async function run(parsed, ctx, cwd, { out, err }) {
  const recovery = recoverJournal(ctx.paths);
  if (recovery.status === 'refused') {
    err(`mutation-probe: ${recovery.message}`);
    return EXIT.RESTORE_FAILURE;
  }
  if (recovery.status !== 'none') err(`mutation-probe: ${recovery.message}`);

  const mutations = parsed.mutations.map((raw) => validateMutation(raw, cwd, ctx.repoRoot));
  const valid = mutations.filter((m) => m.valid);
  const rel = (file) => relative(ctx.repoRoot, file);

  ctx.startStatus = porcelain(ctx.repoRoot);
  for (const m of valid) if (!ctx.startHashes.has(m.file)) ctx.startHashes.set(m.file, sha256(readFileSync(m.file)));

  const rows = mutations.map((m) =>
    m.valid
      ? { where: `${rel(m.file)}:${m.line}`, find: m.find, replace: m.replace, note: m.note, result: null }
      : { where: `${m.label.file}:-`, find: m.label.find, replace: m.label.replace, note: m.note, result: `INVALID: ${m.reason}` },
  );

  if (valid.length === 0) {
    out(formatTable(rows));
    out(`killed 0, survived 0, invalid ${mutations.length}`);
    err('mutation-probe: no valid mutation to run');
    return EXIT.UNUSABLE;
  }

  // Baseline: every distinct test command, once, before any mutation.
  const baselines = new Map();
  for (const m of valid) baselines.set(JSON.stringify([m.runner.cwd, m.runner.argv]), m);
  for (const m of baselines.values()) {
    err(`mutation-probe: baseline ${rel(m.test)} ...`);
    const result = await runTest(m.runner, ctx.timeoutMs, ctx.track);
    if (!passed(result)) {
      const why = result.error ? result.error.message : result.timedOut ? `timed out after ${ctx.timeoutMs / 1000} s` : `exit ${result.code ?? `signal ${result.signal}`}`;
      err(`mutation-probe: the baseline run of ${rel(m.test)} fails (${why}) before any mutation: fix it first, verdicts on a red baseline are meaningless. Nothing was mutated.`);
      if (result.output.trim()) err(result.output.trimEnd().split('\n').slice(-30).join('\n'));
      return EXIT.UNUSABLE;
    }
  }

  let killed = 0;
  let survived = 0;
  for (const [index, m] of mutations.entries()) {
    if (!m.valid) continue;
    err(`mutation-probe: [${index + 1}/${mutations.length}] ${rows[index].where} ...`);
    let result;
    try {
      result = await probeMutation(m, ctx);
    } catch (error) {
      err(`mutation-probe: ${error instanceof RestoreError ? 'RESTORE FAILED' : 'error'} on ${rows[index].where}: ${error.message}`);
      const differences = safeDifferences(ctx);
      for (const line of differences) err(`  ${line}`);
      out(`working tree: ${differences.length === 0 ? 'unchanged' : 'CHANGED'}`);
      return error instanceof RestoreError || differences.length > 0 ? EXIT.RESTORE_FAILURE : EXIT.UNUSABLE;
    }
    rows[index].result = verdict(result, rel(m.test), ctx.timeoutMs / 1000);
    if (passed(result)) survived += 1;
    else killed += 1;
  }

  out(formatTable(rows));
  out(`killed ${killed}, survived ${survived}, invalid ${mutations.length - valid.length}`);
  const differences = safeDifferences(ctx);
  if (differences.length > 0) {
    for (const line of differences) err(`  ${line}`);
    out('working tree: CHANGED');
    return EXIT.RESTORE_FAILURE;
  }
  out('working tree: unchanged');
  return survived > 0 ? EXIT.SURVIVED : EXIT.ALL_KILLED;
}

function safeDifferences(ctx) {
  try {
    return treeDifferences(ctx);
  } catch (error) {
    return [`cannot compare the working tree: ${error.message}`];
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}

