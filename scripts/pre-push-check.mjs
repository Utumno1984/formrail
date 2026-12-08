#!/usr/bin/env node
// pre-push-check.mjs: lint, typecheck and tests of the files a branch touches, before a push (#985).
//
// Usage: node scripts/pre-push-check.mjs [--base <ref>] [--dry-run] [--e2e]
//
// The touched files are the committed work of the branch: `git diff --name-only --diff-filter=d` from the merge base
// with `--base` (default origin/main) to HEAD, like scripts/check-coupled-files.mjs. Uncommitted files are never in
// the set; the first line of the output says so. The steps, in series, each in its own process group:
//   - lint: `npx eslint --no-warn-ignored <touched files eslint checks>`; `node scripts/svg-check.mjs` for an `.svg`,
//     `svgo.config.mjs`, `scripts/svg-check.mjs` itself
//     or a component `.tsx` under a `src` directory of `packages/` (stories and tests excluded: the inline SVG it lints);
//   - typecheck: `npm run typecheck -w <workspace>` per workspace with a touched or deleted TypeScript file; `npx tsc
//     -p tsconfig.e2e.json` for a touched or deleted TypeScript file that configuration includes (e2e/, ...);
//   - tests: every touched Vitest file, run from its package, and the owner test of a touched or deleted
//     `__snapshots__/*.snap` (of a deleted one, while that test file still exists); `vitest related` per workspace with
//     touched sources; for every other touched file (`.md`, scripts, data) and for
//     the code under a workspace's `scripts/`, the `scripts/*.test.mjs` whose source names it; the same for a deleted
//     file, TypeScript or not (the tests that still name it). A listed
//     test file that runs no test is red; `vitest related` finding no test is green. Playwright specs are left to CI,
//     or run with `--e2e` through `scripts/heavy.sh --class e2e`. Every Vitest step runs with `--update none`, as
//     in CI: a missing or mismatched snapshot fails, and no snapshot file is ever written. Every step, Vitest or not,
//     gets the environment of the run unchanged (`CI` included: the tests that read it see the developer's value).
// A touched file that changes how the checks themselves run (package.json, a tsconfig, a tool configuration, a CI
// workflow) stops everything before any step: the full check is needed instead.
//
// The last line of the output is exactly one of (exit code in brackets):
//   PRE-PUSH: GREEN (<n> steps) [0]           PRE-PUSH: RED (<first failed step>) [1]
//   PRE-PUSH: FULL CHECK REQUIRED (<file>) [4] PRE-PUSH: NOTHING TO CHECK [0]
//   PRE-PUSH: DRY RUN (<n> steps) [0]          PRE-PUSH: RED (interrupted) [130 SIGINT, 143 SIGTERM, 129 SIGHUP]
// A usage or git error exits 2 with no PRE-PUSH line. Every step's output goes to a log file, named on the first line.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { groupAlive, killGroup } from './process-groups.mjs';

/** Files that change how the checks run: touching one (or deleting it) requires the full check. */
export const REFUSAL = [
  /(?:^|\/)package\.json$/,
  /(?:^|\/)package-lock\.json$/,
  /(?:^|\/)tsconfig[^/]*\.json$/,
  /(?:^|\/)eslint\.config\.[^/]+$/,
  /(?:^|\/)vitest\.config\.[^/]+$/,
  /(?:^|\/)playwright\.config\.[^/]+$/,
  /(?:^|\/)tsup\.config\.[^/]+$/,
  /^\.github\/workflows\//,
];
const LINTED = /\.(?:js|jsx|mjs|cjs|ts|tsx|mts|cts|css)$/; // the code and stylesheet files eslint.config.js covers
const CODE = /\.(?:js|jsx|mjs|cjs|ts|tsx|mts|cts)$/;
const TYPESCRIPT = /\.(?:ts|tsx|mts|cts)$/;
const VITEST_FILE = /\.test\.(?:js|jsx|mjs|cjs|ts|tsx|mts|cts)$/;
const PLAYWRIGHT_SPEC = /^e2e\/.*\.spec\.(?:ts|tsx|js|mjs)$/;
/** The files `scripts/svg-check.mjs` checks, or reads to check them (its configuration, itself). */
const SVG_CHECKED = [/\.svg$/, /^svgo\.config\.mjs$/, /^scripts\/svg-check\.mjs$/, /^packages\/(?:.*\/)?src\/.*(?<!\.stories|\.test)\.tsx$/];
const SNAPSHOT = /^((?:.*\/)?)__snapshots__\/([^/]+)\.snap$/; // `<dir>/__snapshots__/<test file>.snap` → `<dir>/<test file>`
/** The option of every Vitest step: Vitest never writes a snapshot and fails on a missing or mismatched one. */
export const NO_SNAPSHOT_UPDATE = Object.freeze(['--update', 'none']);
/** The TypeScript files tsconfig.e2e.json includes. */
const E2E_TYPED = [/^e2e\//, /^\.storybook\/[^/]+$/, /^packages\/core\/src\/types\/[^/]+\.d\.ts$/, /^playwright\.site\.config\.ts$/];
export const EXIT = Object.freeze({ OK: 0, RED: 1, USAGE: 2, FULL: 4, SIGINT: 130, SIGTERM: 143, SIGHUP: 129 });
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']; // a closed terminal (SIGHUP) stops a run like Ctrl-C
const USAGE = 'usage: node scripts/pre-push-check.mjs [--base <ref>] [--dry-run] [--e2e]';

export const refusedFile = (files) => files.find((file) => REFUSAL.some((re) => re.test(file))) ?? null;

/** The workspace (`packages/core`, `tests/react-18`) a file belongs to, from its first two path segments, or null. */
export function workspaceOf(file, workspaces) {
  const dir = file.split('/').slice(0, 2).join('/');
  return workspaces.has(dir) ? dir : null;
}

const unique = (items) => [...new Set(items)].sort();
/** The test file that owns a Vitest snapshot (`<dir>/__snapshots__/<test file>.snap`), or null. */
function snapshotOwner(file) {
  const match = SNAPSHOT.exec(file);
  return match && VITEST_FILE.test(match[2]) ? match[1] + match[2] : null;
}
const inside = (ws, file) => file.slice(ws.length + 1);

/**
 * The steps for a set of touched files. `workspaces`: Map of workspace dir → { typecheck: boolean }; `scan(name)`:
 * the scripts tests whose source names a file name; `exists(file)`: whether a file is in the checkout; `deleted`: the
 * files deleted on the branch (their importers are typechecked, the owner test of a deleted snapshot runs while it
 * exists, and the scripts tests that name another deleted file run). Returns { steps, ciSpecs,
 * unnamed }: each step is { name, cwd, cmd, anyTests } (`anyTests`: a run of zero test files is still green).
 */
export function buildPlan(files, { workspaces, scan, exists, e2e = false, deleted = [] }) {
  const steps = [];
  const ws = (file) => workspaceOf(file, workspaces);
  const isTest = (file) => VITEST_FILE.test(file) || PLAYWRIGHT_SPEC.test(file);
  const add = (name, cwd, cmd, anyTests = true) => steps.push({ name, cwd, cmd, anyTests });

  const linted = files.filter((file) => LINTED.test(file));
  if (linted.length > 0) add('lint', '.', ['npx', 'eslint', '--no-warn-ignored', ...linted]);
  if (files.some((file) => SVG_CHECKED.some((re) => re.test(file)))) add('svg-check', '.', ['node', 'scripts/svg-check.mjs']);

  const typed = [...files, ...deleted].filter((file) => TYPESCRIPT.test(file)); // a deleted module breaks its importers
  for (const dir of unique(typed.map(ws).filter(Boolean))) {
    if (workspaces.get(dir).typecheck) add(`typecheck ${dir}`, '.', ['npm', 'run', 'typecheck', '-w', dir]);
  }
  if (typed.some((file) => E2E_TYPED.some((re) => re.test(file)))) {
    add('typecheck e2e', '.', ['npx', 'tsc', '-p', 'tsconfig.e2e.json']);
  }

  const listed = files.filter((file) => VITEST_FILE.test(file)); // never a Playwright spec: those end in `.spec.*`
  const unnamed = [];
  // Every touched file `vitest related` cannot follow (not code of a workspace, or code under a workspace's scripts/,
  // which the root scripts tests check): the scripts tests that name it. A snapshot: the test file that owns it.
  const related = (f) => ws(f) && CODE.test(f) && !inside(ws(f), f).startsWith('scripts/');
  for (const file of files.filter((f) => !isTest(f) && !related(f))) {
    const owner = snapshotOwner(file);
    if (owner !== null) {
      listed.push(owner);
      continue;
    }
    const named = scan(basename(file));
    if (named.length === 0) unnamed.push(file);
    listed.push(...named);
  }
  // A deleted file: a snapshot, the test file that owns it while that file exists (with `--update none` it now fails
  // on the snapshots it no longer finds); any other file, TypeScript included (its typecheck runs too), the scripts
  // tests that still name it, which import or read it and now fail without it.
  for (const file of deleted) {
    const owner = snapshotOwner(file);
    if (owner === null) listed.push(...scan(basename(file)));
    else if (exists(owner)) listed.push(owner);
  }
  for (const file of unique(listed)) {
    const dir = ws(file);
    if (dir) add(`test ${file}`, dir, ['npx', 'vitest', 'run', ...NO_SNAPSHOT_UPDATE, inside(dir, file)], false);
    else add(`test ${file}`, '.', ['npx', 'vitest', 'run', ...NO_SNAPSHOT_UPDATE, '--config', 'vitest.config.mjs', file], false);
  }

  const sources = files.filter((file) => ws(file) && !isTest(file) && (CODE.test(file) || file.endsWith('.css')));
  for (const dir of unique(sources.map(ws))) {
    const mine = sources.filter((file) => ws(file) === dir).map((file) => inside(dir, file));
    add(`related ${dir}`, dir, ['npx', 'vitest', 'related', '--run', ...NO_SNAPSHOT_UPDATE, '--passWithNoTests', ...mine]);
  }

  const specs = files.filter((file) => PLAYWRIGHT_SPEC.test(file));
  if (e2e && specs.length > 0) add('e2e', '.', ['scripts/heavy.sh', '--class', 'e2e', 'npx', 'playwright', 'test', ...specs]);
  return { steps, ciSpecs: e2e ? [] : specs, unnamed };
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

/** How many test files a Vitest run reports (`Test Files  2 passed (2)` → 2); 0 without a summary line. */
export function testFileCount(output) {
  const summary = [...output.replace(ANSI, '').matchAll(/^\s*Test Files\s.*\((\d+)\)\s*$/gm)].at(-1);
  return summary ? Number(summary[1]) : 0;
}

/** Why a finished step is red, or null when it is green. */
export function stepFailure(step, code, output) {
  if (code !== 0) return `exit ${code}`;
  if (!step.anyTests && testFileCount(output) === 0) return 'no test file ran';
  return null;
}

/** Parses the options; throws a usage message on an unknown option or a missing value. */
export function parseOptions(argv) {
  const options = { base: 'origin/main', dryRun: false, e2e: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--e2e') options.e2e = true;
    else if (arg === '--base' || arg.startsWith('--base=')) {
      const value = arg === '--base' ? argv[(i += 1)] : arg.slice('--base='.length);
      if (!value || value.startsWith('-')) throw new Error(`--base needs a git ref\n${USAGE}`);
      options.base = value;
    } else throw new Error(`unknown option: ${arg}\n${USAGE}`);
  }
  return options;
}

const show = (cmd) => cmd.map((arg) => (/[\s'"]/.test(arg) ? JSON.stringify(arg) : arg)).join(' ');
const split0 = (text) => text.split('\0').filter(Boolean);

function readWorkspaces(root) {
  const workspaces = new Map();
  for (const glob of JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).workspaces ?? []) {
    if (!/^[^*/]+\/\*$/.test(glob)) throw new Error(`unsupported workspaces glob: ${glob}`);
    const parent = glob.slice(0, -2);
    if (!existsSync(join(root, parent))) continue;
    for (const name of readdirSync(join(root, parent))) {
      const manifest = join(root, parent, name, 'package.json');
      if (!existsSync(manifest)) continue;
      const scripts = JSON.parse(readFileSync(manifest, 'utf8')).scripts ?? {};
      workspaces.set(`${parent}/${name}`, { typecheck: typeof scripts.typecheck === 'string' });
    }
  }
  return workspaces;
}

/** The repository context of a plan: its workspaces, the scanner of the tracked scripts tests and a file check. */
export function repoContext(root, e2e = false) {
  const scan = (name) => {
    try {
      const out = execFileSync('git', ['grep', '-l', '-F', '-e', name, '--', 'scripts/*.test.mjs'], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return out.split('\n').filter(Boolean);
    } catch {
      return []; // exit 1: no file names it
    }
  };
  return { workspaces: readWorkspaces(root), scan, exists: (file) => existsSync(join(root, file)), e2e };
}

/** Runs the steps in series; resolves with the last line and the exit code. Stops at SIGINT/SIGTERM/SIGHUP. */
async function runSteps(steps, root, logFile) {
  let current = null;
  let interrupted = null;
  const onSignal = (signal) => {
    if (interrupted !== null) return;
    interrupted = signal;
    if (current === null) return; // a step whose spawn failed has no group: never signal group 0, our own
    const pid = current;
    killGroup(pid, signal); // the step's group gets the signal itself
    setTimeout(() => killGroup(pid, 'SIGKILL'), 3000).unref(); // and is not waited for forever
  };
  const handlers = SIGNALS.map((signal) => [signal, () => onSignal(signal)]);
  for (const [signal, handler] of handlers) process.on(signal, handler);

  let firstFailed = null;
  for (const [index, step] of steps.entries()) {
    const cwd = join(root, step.cwd);
    const from = readFileSync(logFile).length;
    appendFileSync(logFile, `\n=== ${step.name}: ${show(step.cmd)} (in ${step.cwd}) ===\n`);
    const fd = openSync(logFile, 'a');
    const [command, ...args] = step.cmd;
    const code = await new Promise((done) => {
      const child = spawn(command, args, { cwd, stdio: ['ignore', fd, fd], detached: true });
      current = child.pid ?? null;
      child.once('error', () => done(127));
      child.once('close', (exit, signal) => done(exit ?? (signal ? 128 : 1)));
    });
    closeSync(fd);
    const pid = current;
    current = null;
    if (pid !== null && groupAlive(pid)) killGroup(pid, 'SIGKILL'); // nothing of a step outlives it
    if (interrupted !== null) break;
    const failure = stepFailure(step, code, readFileSync(logFile, 'utf8').slice(from));
    console.log(`pre-push-check: step ${index + 1}/${steps.length} ${step.name}: ${failure === null ? 'passed' : `FAILED (${failure})`}`);
    if (failure !== null && firstFailed === null) firstFailed = step.name;
  }
  for (const [signal, handler] of handlers) process.off(signal, handler);
  if (interrupted !== null) return { line: 'PRE-PUSH: RED (interrupted)', code: EXIT[interrupted] };
  if (firstFailed !== null) return { line: `PRE-PUSH: RED (${firstFailed})`, code: EXIT.RED };
  return { line: `PRE-PUSH: GREEN (${steps.length} steps)`, code: EXIT.OK };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  let options;
  let root;
  let base;
  let touched;
  let deleted;
  let uncommitted;
  try {
    options = parseOptions(argv);
    const git = (args) => execFileSync('git', args, { cwd: root ?? process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    root = git(['rev-parse', '--show-toplevel']).trim();
    base = git(['merge-base', options.base, 'HEAD']).trim();
    const diff = (filter) => split0(git(['diff', '--name-only', '--no-renames', `--diff-filter=${filter}`, '-z', base, 'HEAD']));
    touched = diff('d');
    deleted = diff('D');
    uncommitted = split0(git(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'])).map((e) => e.slice(3));
  } catch (error) {
    console.error(`pre-push-check: ${String(error.stderr || error.message).trim()}`);
    return EXIT.USAGE;
  }
  // One log per checkout, emptied at the start of every run that is not a dry run: the file named on the first line
  // is always this run's, whatever the result.
  const logDir = join(env.PRE_PUSH_LOG_DIR ?? join(tmpdir(), 'pre-push-check'), createHash('sha1').update(root).digest('hex').slice(0, 12));
  const logFile = join(logDir, 'pre-push.log');
  if (!options.dryRun) {
    mkdirSync(logDir, { recursive: true });
    writeFileSync(logFile, '');
  }
  const end = (line, code) => {
    if (!options.dryRun) appendFileSync(logFile, `\n${line}\n`);
    console.log(line);
    return code;
  };
  const where = options.dryRun ? 'dry run, nothing runs' : `full log in ${logFile}`;
  console.log(`pre-push-check: checks committed work only (${options.base}...HEAD, merge base ${base.slice(0, 12)}); ${where}`);
  if (uncommitted.length > 0) {
    console.log(`pre-push-check: ${uncommitted.length} uncommitted file(s) not checked: ${uncommitted.join(', ')}`);
  }
  if (deleted.length > 0) {
    console.log(`pre-push-check: deleted on the branch, not checked: ${deleted.join(', ')} (a deleted TypeScript file still gets the typecheck of its workspace, a deleted snapshot the test file that owns it, any deleted file the scripts tests that name it, a TypeScript one included; its other importers are tested only through the other touched files)`);
  }
  const refused = refusedFile([...touched, ...deleted].sort());
  if (refused !== null) return end(`PRE-PUSH: FULL CHECK REQUIRED (${refused})`, EXIT.FULL);

  const { steps, ciSpecs, unnamed } = buildPlan(touched, { ...repoContext(root, options.e2e), deleted });
  if (unnamed.length > 0) console.log(`pre-push-check: no scripts test names: ${unnamed.join(', ')}`);
  if (ciSpecs.length > 0) console.log(`pre-push-check: Playwright specs left to CI (--e2e runs them): ${ciSpecs.join(', ')}`);
  for (const [index, step] of steps.entries()) {
    console.log(`pre-push-check: plan ${index + 1}/${steps.length} ${step.name}: ${show(step.cmd)} (in ${step.cwd})`);
  }
  if (steps.length === 0) return end('PRE-PUSH: NOTHING TO CHECK', EXIT.OK);
  if (options.dryRun) return end(`PRE-PUSH: DRY RUN (${steps.length} steps)`, EXIT.OK);

  const result = await runSteps(steps, root, logFile);
  return end(result.line, result.code);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.log(`pre-push-check: internal error: ${error.stack ?? error}`);
      console.log('PRE-PUSH: RED (internal error)');
      process.exit(EXIT.RED);
    },
  );
}
