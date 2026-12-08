// `scripts/pre-push-check.mjs`: the plan of the checks for the touched files of a branch, and their run. Every case
// builds a small git repository with the shape of the real one (workspaces under packages/ and tests/, scripts tests
// at the root), commits a change on a branch and runs the script against `--base main`. `npx` and `npm` are stubs on
// PATH that record their calls and answer from a scenario: no real lint, typecheck or test runs here.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import { groupAlive, killGroup, parseStat, trackProcessGroups } from './process-groups.mjs';
import { isInlineSvgSource } from './svg-check.mjs';
import { buildPlan, parseOptions, refusedFile, repoContext, stepFailure, testFileCount, workspaceOf } from './pre-push-check.mjs';

const script = join(import.meta.dirname, 'pre-push-check.mjs');
const repoRoot = join(import.meta.dirname, '..');
const created = [];
const groups = trackProcessGroups();

/** `parseStat` of the process `pid`, or null when it is gone. */
const statOf = (pid) => {
  try {
    return parseStat(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return null;
  }
};

/**
 * The process groups of the steps the stubs run. The script starts each step as the leader of its own group, out of
 * reach of `groups`: when a test reads the pids of a step, each one is recorded with its group and start time, and the
 * group gets SIGKILL after every test, after the last one, at exit and on a SIGINT/SIGTERM of the runner, while one of
 * those processes is still the same one in that group (a reused group id never gets a signal). The stubs also end
 * on their own when their script is gone (see STUB), so a failed test or a killed run leaves no stub behind either.
 */
const stepGroups = new Map(); // group id → [{ pid, startTime }]
function trackStep(pids) {
  for (const stat of pids.map(statOf).filter(Boolean)) stepGroups.set(stat.pgrp, [...(stepGroups.get(stat.pgrp) ?? []), stat]);
}
function killSteps() {
  for (const [id, members] of stepGroups) {
    const ours = members.some((m) => statOf(m.pid)?.startTime === m.startTime && statOf(m.pid)?.pgrp === id);
    if (ours) killGroup(id, 'SIGKILL');
  }
  stepGroups.clear();
}
function onRunnerSignal(signal) {
  killSteps();
  for (const s of ['SIGINT', 'SIGTERM']) process.off(s, onRunnerSignal);
  if (process.listenerCount(signal) === 0) process.kill(process.pid, signal); // end the way the signal would have
}
process.on('SIGINT', onRunnerSignal);
process.on('SIGTERM', onRunnerSignal);
process.on('exit', killSteps);
afterEach(killSteps);
afterAll(() => {
  groups.close();
  killSteps();
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

const STUB = `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const tool = path.basename(process.argv[1]);
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_RECORD, JSON.stringify({ tool, args, cwd: process.cwd(), ci: process.env.CI ?? null }) + '\\n');
const line = [tool, ...args].join(' ');
const rule = JSON.parse(fs.readFileSync(process.env.STUB_SCENARIO, 'utf8')).find((r) => line.includes(r.when)) ?? {};
const writePids = (pids) => {
  fs.writeFileSync(process.env.STUB_PIDS + '.tmp', pids.join(' '));
  fs.renameSync(process.env.STUB_PIDS + '.tmp', process.env.STUB_PIDS); // never read half written
};
if (rule.hang) {
  // A hanging stub never outlives its run: 1 s after its script is gone (killed with SIGKILL, as \`groups\` does on a
  // signal of the runner or after the last test), or after 30 s, it kills its own group (the script starts it as the
  // group leader). STUB_ORPHAN_WATCH=off leaves only the 30 s, for the test of the test file's own clean-up.
  const parent = process.ppid;
  const started = Date.now();
  let orphanSince = null;
  const end = () => {
    try {
      process.kill(-process.pid, 'SIGKILL');
    } finally {
      process.exit(1);
    }
  };
  process.on('uncaughtException', end); // its fixture removed under it, for one
  setInterval(() => {
    if (process.env.STUB_ORPHAN_WATCH !== 'off' && process.ppid !== parent) orphanSince ??= Date.now();
    if ((orphanSince !== null && Date.now() - orphanSince >= 1000) || Date.now() - started >= 30000) end();
  }, 100);
  const grandchild = rule.ignore
    ? spawn('sh', ['-c', 'trap "" INT TERM HUP; exec sleep 30'], { stdio: 'ignore' })
    : spawn('sleep', ['30'], { stdio: 'ignore' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      fs.appendFileSync(process.env.STUB_SIGNALS, signal + '\\n');
      if (!rule.ignore) process.exit(1);
    });
  }
  writePids([process.pid, grandchild.pid]);
} else {
  if (rule.selfKill) process.kill(process.pid, 'SIGKILL'); // ends on a signal: no exit code
  if (rule.orphan) {
    const left = spawn('sleep', ['30'], { stdio: 'ignore' }); // same group, still running when this step exits
    writePids([left.pid]);
  }
  process.stdout.write(rule.output ?? ' Test Files  1 passed (1)\\n      Tests  3 passed (3)\\n');
  process.exit(rule.code ?? 0);
}
`;

const BASE_FILES = {
  'package.json': JSON.stringify({ name: 'fx', workspaces: ['packages/*', 'tests/*', 'apps/*'] }), // no apps/ dir
  'packages/empty/.keep': '', // a directory of packages/ without a package.json is not a workspace
  'packages/core/package.json': JSON.stringify({ name: '@fx/core', scripts: { typecheck: 'tsc', test: 'vitest run' } }),
  'packages/pro/package.json': JSON.stringify({ name: '@fx/pro', scripts: { typecheck: 'tsc', test: 'vitest run' } }),
  'packages/plain/package.json': JSON.stringify({ name: '@fx/plain', scripts: { test: 'vitest run' } }),
  'tests/react-18/package.json': JSON.stringify({ name: '@fx/react-18', scripts: { typecheck: 'tsc', test: 'vitest run' } }),
  'packages/core/src/old.ts': 'export const old = 1;\n',
  'packages/core/src/before.ts': 'export const before = 1;\n',
  'vitest.config.mjs': 'export default {};\n',
  'scripts/agent-rules.test.mjs': "const rules = ['CLAUDE.md'];\n",
  'scripts/lane.test.mjs': "import './lane.mjs';\n",
  'scripts/docs.test.mjs': "const doc = 'docs/named.md';\n",
  'scripts/tokens.test.mjs': "const sheet = 'packages/core/src/tokens.css';\n",
  'scripts/shard.test.mjs': "const spec = 'e2e/x.spec.ts';\n", // a test file named by a scripts test is not scanned
  'scripts/pro-build-css.test.mjs': "const build = 'packages/pro/scripts/build-css.mjs';\n",
  'scripts/pair.test.mjs': "const gone = 'packages/core/src/named.ts';\nconst doc = 'docs/pair.md';\n", // names a deleted file and a touched one
  'scripts/src-names.test.mjs': "const source = 'packages/core/src/named.ts';\n", // vitest related covers src/
  'packages/plain/src/old.ts': 'export const old = 1;\n',
  'e2e/helpers/old.ts': 'export const old = 1;\n',
  'docs/old.md': 'old\n',
  'packages/core/src/old.css': '.old {}\n',
  'scripts/old-sheet.test.mjs': "const sheet = 'packages/core/src/old.css';\n",
  'packages/core/src/named.ts': 'export const named = 1;\n',
  'packages/core/src/Avatar/Gone.tsx': 'export const Gone = 1;\n',
  '.storybook/preview.tsx': 'export const preview = 1;\n',
  'scripts/storybook-preview.test.mjs': "const preview = '.storybook/preview.tsx';\n", // a scripts test that names a .tsx
  'scripts/site-config.mjs': 'export const site = 1;\n',
  'scripts/site.test.mjs': "import './site-config.mjs';\n",
  'scripts/build-site.test.mjs': "const config = 'scripts/site-config.mjs';\n",
  'scripts/svg-check.mjs':
    "import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.STUB_RECORD, JSON.stringify({ tool: 'svg-check', args: [], cwd: process.cwd(), ci: process.env.CI ?? null }) + '\\n');\n",
  'scripts/heavy.sh': '#!/bin/sh\nshift 2\nexec "$@"\n',
  'packages/core/src/Snap.test.tsx': 'x\n', // a test file with snapshots
  'packages/core/src/__snapshots__/Snap.test.tsx.snap': 'x\n',
  'packages/core/src/__snapshots__/Gone.test.tsx.snap': 'x\n', // a snapshot whose test file is gone already
};

/**
 * A fixture repository: BASE_FILES committed on `main`, then on branch `work` the files of `change` written (a null
 * content deletes the file, `{ from }` renames one) and committed. Returns the run helpers.
 */
function fixture(change = {}, { commit = true, base = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pre-push-check-'));
  created.push(dir);
  const repo = join(dir, 'repo');
  const work = join(dir, 'work');
  mkdirSync(join(work, 'bin'), { recursive: true });
  for (const tool of ['npx', 'npm']) {
    writeFileSync(join(work, 'bin', tool), STUB);
    chmodSync(join(work, 'bin', tool), 0o755);
  }
  const write = (file, content) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), content);
  };
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
      cwd: repo,
      encoding: 'utf8',
    });
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  for (const [file, content] of Object.entries({ ...BASE_FILES, ...base })) write(file, content);
  chmodSync(join(repo, 'scripts/heavy.sh'), 0o755);
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('switch', '-q', '-c', 'work');
  for (const [file, content] of Object.entries(change)) {
    if (content === null) unlinkSync(join(repo, file));
    else if (typeof content === 'object') git('mv', content.from, file);
    else write(file, content);
  }
  if (commit && Object.keys(change).length > 0) {
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
  }
  const env = (scenario = []) => {
    writeFileSync(join(work, 'scenario.json'), JSON.stringify(scenario));
    const outer = { ...process.env };
    delete outer.CI; // CI unset, as on a developer's machine, whatever runs this file
    return {
      ...outer,
      PATH: `${join(work, 'bin')}:${process.env.PATH}`,
      PRE_PUSH_LOG_DIR: join(work, 'logs'),
      STUB_SCENARIO: join(work, 'scenario.json'),
      STUB_RECORD: join(work, 'record.jsonl'),
      STUB_PIDS: join(work, 'pids'),
      STUB_SIGNALS: join(work, 'signals'),
    };
  };
  const records = () =>
    existsSync(join(work, 'record.jsonl'))
      ? readFileSync(join(work, 'record.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
      : [];
  return { repo, work, write, git, env, records };
}

/** The result line of an output: asserts there is exactly one `PRE-PUSH:` line and that it is the last line. */
function resultLine(stdout) {
  const lines = stdout.trimEnd().split('\n');
  const results = lines.filter((line) => line.startsWith('PRE-PUSH:'));
  expect(results, 'exactly one PRE-PUSH line, last').toHaveLength(1);
  expect(lines.at(-1), 'exactly one PRE-PUSH line, last').toBe(results[0]);
  return results[0];
}

function runIn(ctx, args = ['--base', 'main'], scenario = []) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: ctx.repo, env: ctx.env(scenario), encoding: 'utf8' });
  const lines = result.stdout.trimEnd().split('\n');
  const steps = lines.filter((l) => l.startsWith('pre-push-check: plan ')).map((l) => l.replace(/^pre-push-check: plan \d+\/\d+ /, ''));
  return { ...result, code: result.status, lines, steps, records: ctx.records() };
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Waits (at most 5 s) for the pids a stub writes, records their group for the clean-up and returns them. */
async function stepPids(ctx) {
  const pidsFile = join(ctx.work, 'pids');
  for (let i = 0; i < 200 && !existsSync(pidsFile); i += 1) await new Promise((r) => setTimeout(r, 25));
  const pids = readFileSync(pidsFile, 'utf8').trim().split(' ').map(Number);
  trackStep(pids);
  return pids;
}

const dryRun = (change, extra = []) => runIn(fixture(change), ['--base', 'main', '--dry-run', ...extra]);
const LINT = 'lint: npx eslint --no-warn-ignored';

describe('plan (--dry-run)', () => {
  test.each([
    ['docs/x.md (named by no test)', { 'docs/x.md': 'x' }, []],
    ['docs/named.md', { 'docs/named.md': 'x' }, ['test scripts/docs.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/docs.test.mjs (in .)']],
    ['CLAUDE.md', { 'CLAUDE.md': 'x' }, ['test scripts/agent-rules.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/agent-rules.test.mjs (in .)']],
    [
      'packages/core/src/Button.tsx',
      { 'packages/core/src/Button.tsx': 'x' },
      [
        `${LINT} packages/core/src/Button.tsx (in .)`,
        'svg-check: node scripts/svg-check.mjs (in .)',
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/Button.tsx (in packages/core)',
      ],
    ],
    [
      'packages/core/src/Button.test.tsx',
      { 'packages/core/src/Button.test.tsx': 'x' },
      [
        `${LINT} packages/core/src/Button.test.tsx (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'test packages/core/src/Button.test.tsx: npx vitest run --update none src/Button.test.tsx (in packages/core)',
      ],
    ],
    ['e2e/x.spec.ts', { 'e2e/x.spec.ts': 'x' }, [`${LINT} e2e/x.spec.ts (in .)`, 'typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)']],
    [
      'scripts/lane.mjs',
      { 'scripts/lane.mjs': 'x' },
      [`${LINT} scripts/lane.mjs (in .)`, 'test scripts/lane.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/lane.test.mjs (in .)'],
    ],
    ['an .svg', { 'packages/core/src/icon.svg': '<svg/>' }, ['svg-check: node scripts/svg-check.mjs (in .)']],
    [
      'a file of packages/pro (its own workspace)',
      { 'packages/pro/src/engine.ts': 'x' },
      [
        `${LINT} packages/pro/src/engine.ts (in .)`,
        'typecheck packages/pro: npm run typecheck -w packages/pro (in .)',
        'related packages/pro: npx vitest related --run --update none --passWithNoTests src/engine.ts (in packages/pro)',
      ],
    ],
    [
      'a test of tests/react-18 (its own workspace and configuration)',
      { 'tests/react-18/smoke.test.tsx': 'x' },
      [
        `${LINT} tests/react-18/smoke.test.tsx (in .)`,
        'typecheck tests/react-18: npm run typecheck -w tests/react-18 (in .)',
        'test tests/react-18/smoke.test.tsx: npx vitest run --update none smoke.test.tsx (in tests/react-18)',
      ],
    ],
    [
      'a workspace without a typecheck script (no typecheck step)',
      { 'packages/plain/src/a.ts': 'x' },
      [`${LINT} packages/plain/src/a.ts (in .)`, 'related packages/plain: npx vitest related --run --update none --passWithNoTests src/a.ts (in packages/plain)'],
    ],
    [
      'a stylesheet of a workspace (lint, the scripts tests that name it and related, no typecheck)',
      { 'packages/core/src/tokens.css': 'x' },
      [
        `${LINT} packages/core/src/tokens.css (in .)`,
        'test scripts/tokens.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/tokens.test.mjs (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/tokens.css (in packages/core)',
      ],
    ],
    [
      'CLAUDE.md with the test that names it (one run of that test)',
      { 'CLAUDE.md': 'x', 'scripts/agent-rules.test.mjs': "const rules = ['CLAUDE.md', 'AGENTS.md'];\n" }, // still names CLAUDE.md
      [
        `${LINT} scripts/agent-rules.test.mjs (in .)`,
        'test scripts/agent-rules.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/agent-rules.test.mjs (in .)',
      ],
    ],
    [
      'a type declaration tsconfig.e2e.json includes',
      { 'packages/core/src/types/x.d.ts': 'x' },
      [
        `${LINT} packages/core/src/types/x.d.ts (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/types/x.d.ts (in packages/core)',
      ],
    ],
    ['playwright.site.config.ts', { 'playwright.site.config.ts': 'x' }, [`${LINT} playwright.site.config.ts (in .)`, 'typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)']],
    [
      'a .spec.ts outside e2e/ (not a Playwright spec)',
      { 'packages/core/src/a.spec.ts': 'x' },
      [
        `${LINT} packages/core/src/a.spec.ts (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/a.spec.ts (in packages/core)',
      ],
    ],
    ['a .md inside a workspace (no typecheck, no related)', { 'packages/core/README.md': 'x' }, []],
    [
      'a .storybook TypeScript file (the scripts test that names it)',
      { '.storybook/preview.tsx': 'x' },
      [
        `${LINT} .storybook/preview.tsx (in .)`,
        'typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)',
        'test scripts/storybook-preview.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/storybook-preview.test.mjs (in .)',
      ],
    ],
    [
      'a deleted .storybook TypeScript file (its typecheck and the scripts test that names it)',
      { '.storybook/preview.tsx': null },
      [
        'typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)',
        'test scripts/storybook-preview.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/storybook-preview.test.mjs (in .)',
      ],
    ],
    ['an e2e helper (not a spec)', { 'e2e/helpers/geo.ts': 'x' }, [`${LINT} e2e/helpers/geo.ts (in .)`, 'typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)']],
    ['an e2e screenshot (no typecheck)', { 'e2e/visual/x.png': 'x' }, []],
    ['a root text file', { 'notes.txt': 'x' }, []],
    [
      'a path with spaces',
      { 'packages/core/src/my file.tsx': 'x' },
      [
        `${LINT} "packages/core/src/my file.tsx" (in .)`,
        'svg-check: node scripts/svg-check.mjs (in .)',
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests "src/my file.tsx" (in packages/core)',
      ],
    ],
    [
      'a script of a workspace (related, and the scripts tests that name it)',
      { 'packages/pro/scripts/build-css.mjs': 'x' },
      [
        `${LINT} packages/pro/scripts/build-css.mjs (in .)`,
        'test scripts/pro-build-css.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/pro-build-css.test.mjs (in .)',
        'related packages/pro: npx vitest related --run --update none --passWithNoTests scripts/build-css.mjs (in packages/pro)',
      ],
    ],
    [
      'a source of a workspace named by a scripts test (related only, not scanned)',
      { 'packages/core/src/named.ts': 'x' },
      [
        `${LINT} packages/core/src/named.ts (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/named.ts (in packages/core)',
      ],
    ],
    ['a deleted TypeScript module only (the typecheck of its workspace)', { 'packages/core/src/old.ts': null }, ['typecheck packages/core: npm run typecheck -w packages/core (in .)']],
    ['a deleted e2e helper only (the e2e typecheck)', { 'e2e/helpers/old.ts': null }, ['typecheck e2e: npx tsc -p tsconfig.e2e.json (in .)']],
    ['a deleted module of a workspace without a typecheck script', { 'packages/plain/src/old.ts': null }, []],
    ['a deleted .md (named by no test)', { 'docs/old.md': null }, []],
    [
      'a deleted stylesheet of a workspace with a typecheck script (the scripts test that names it, no typecheck)',
      { 'packages/core/src/old.css': null },
      ['test scripts/old-sheet.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/old-sheet.test.mjs (in .)'],
    ],
    [
      'a deleted root script (the scripts tests that still name it)',
      { 'scripts/site-config.mjs': null },
      [
        'test scripts/build-site.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/build-site.test.mjs (in .)',
        'test scripts/site.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/site.test.mjs (in .)',
      ],
    ],
    [
      'a deleted root script and one of the tests that name it (the test still there)',
      { 'scripts/site-config.mjs': null, 'scripts/site.test.mjs': null },
      ['test scripts/build-site.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/build-site.test.mjs (in .)'],
    ],
    [
      'a deleted TypeScript module named by a scripts test (its typecheck and the scripts tests that name it)',
      { 'packages/core/src/named.ts': null },
      [
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'test scripts/pair.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/pair.test.mjs (in .)',
        'test scripts/src-names.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/src-names.test.mjs (in .)',
      ],
    ],
    [
      'a deleted .ts and a touched file named by the same scripts test (listed once)',
      { 'packages/core/src/named.ts': null, 'docs/pair.md': 'x' },
      [
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'test scripts/pair.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/pair.test.mjs (in .)',
        'test scripts/src-names.test.mjs: npx vitest run --update none --config vitest.config.mjs scripts/src-names.test.mjs (in .)',
      ],
    ],
    [
      'a component .tsx (svg-check)',
      { 'packages/core/src/Avatar/Avatar.tsx': 'x' },
      [
        `${LINT} packages/core/src/Avatar/Avatar.tsx (in .)`,
        'svg-check: node scripts/svg-check.mjs (in .)',
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/Avatar/Avatar.tsx (in packages/core)',
      ],
    ],
    [
      'internal/icons.tsx (svg-check)',
      { 'packages/core/src/internal/icons.tsx': 'x' },
      [
        `${LINT} packages/core/src/internal/icons.tsx (in .)`,
        'svg-check: node scripts/svg-check.mjs (in .)',
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/internal/icons.tsx (in packages/core)',
      ],
    ],
    [
      'a .tsx of packages/pro (same rule as core)',
      { 'packages/pro/src/Chart.tsx': 'x' },
      [
        `${LINT} packages/pro/src/Chart.tsx (in .)`,
        'svg-check: node scripts/svg-check.mjs (in .)',
        'typecheck packages/pro: npm run typecheck -w packages/pro (in .)',
        'related packages/pro: npx vitest related --run --update none --passWithNoTests src/Chart.tsx (in packages/pro)',
      ],
    ],
    [
      'a deleted component .tsx (its typecheck, no svg-check: the file is gone)',
      { 'packages/core/src/Avatar/Gone.tsx': null },
      ['typecheck packages/core: npm run typecheck -w packages/core (in .)'],
    ],
    ['svgo.config.mjs (the svg-check configuration)', { 'svgo.config.mjs': 'x' }, [`${LINT} svgo.config.mjs (in .)`, 'svg-check: node scripts/svg-check.mjs (in .)']],
    ['scripts/svg-check.mjs (the svg-check itself)', { 'scripts/svg-check.mjs': 'x' }, [`${LINT} scripts/svg-check.mjs (in .)`, 'svg-check: node scripts/svg-check.mjs (in .)']],
    [
      'a svgo.config.mjs of a workspace (not the svg-check configuration)',
      { 'packages/core/svgo.config.mjs': 'x' },
      [`${LINT} packages/core/svgo.config.mjs (in .)`, 'related packages/core: npx vitest related --run --update none --passWithNoTests svgo.config.mjs (in packages/core)'],
    ],
    ['a svg-check.mjs outside the root scripts/ (not the svg-check)', { 'tools/scripts/svg-check.mjs': 'x' }, [`${LINT} tools/scripts/svg-check.mjs (in .)`]],
    [
      'a Vitest snapshot (the test file that owns it)',
      { 'packages/core/src/__snapshots__/Button.test.tsx.snap': 'x' },
      ['test packages/core/src/Button.test.tsx: npx vitest run --update none src/Button.test.tsx (in packages/core)'],
    ],
    ['a .snap whose name is no test file (scanned like a text file)', { 'packages/core/src/__snapshots__/notes.snap': 'x' }, []],
    ['a .snap outside __snapshots__', { 'packages/core/src/Button.test.tsx.snap': 'x' }, []],
    ['a snapshot backup, __snapshots__/<test file>.snap.orig (not a snapshot)', { 'packages/core/src/__snapshots__/Button.test.tsx.snap.orig': 'x' }, []],
    ['a snapshot backup, __snapshots__/<test file>.snap.bak (not a snapshot)', { 'packages/core/src/__snapshots__/Snap.test.tsx.snap.bak': 'x' }, []],
    [
      'a deleted Vitest snapshot (the test file that owns it, still there)',
      { 'packages/core/src/__snapshots__/Snap.test.tsx.snap': null },
      ['test packages/core/src/Snap.test.tsx: npx vitest run --update none src/Snap.test.tsx (in packages/core)'],
    ],
    [
      'a deleted Vitest snapshot and its test file (the typecheck, no test)',
      { 'packages/core/src/__snapshots__/Snap.test.tsx.snap': null, 'packages/core/src/Snap.test.tsx': null },
      ['typecheck packages/core: npm run typecheck -w packages/core (in .)'],
    ],
    ['a deleted Vitest snapshot whose test file is gone already (no test)', { 'packages/core/src/__snapshots__/Gone.test.tsx.snap': null }, []],
    [
      'a test file with snapshots renamed with its snapshot (the test under its new name)',
      {
        'packages/core/src/Renamed.test.tsx': { from: 'packages/core/src/Snap.test.tsx' },
        'packages/core/src/__snapshots__/Renamed.test.tsx.snap': { from: 'packages/core/src/__snapshots__/Snap.test.tsx.snap' },
      },
      [
        `${LINT} packages/core/src/Renamed.test.tsx (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'test packages/core/src/Renamed.test.tsx: npx vitest run --update none src/Renamed.test.tsx (in packages/core)',
      ],
    ],
    [
      'a test file with snapshots renamed without its snapshot (the test under its new name, which CI mode fails)',
      { 'packages/core/src/Renamed.test.tsx': { from: 'packages/core/src/Snap.test.tsx' } },
      [
        `${LINT} packages/core/src/Renamed.test.tsx (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'test packages/core/src/Renamed.test.tsx: npx vitest run --update none src/Renamed.test.tsx (in packages/core)',
      ],
    ],
    ['svgo.config.mjs.bak (not the svg-check configuration)', { 'svgo.config.mjs.bak': 'x' }, []],
    ['scripts/svg-check.mjs.orig (not the svg-check)', { 'scripts/svg-check.mjs.orig': 'x' }, []],
    ['docs/icon.svg.md (not an .svg)', { 'docs/icon.svg.md': 'x' }, []],
    [
      'two workspaces',
      { 'packages/core/src/a.ts': 'x', 'packages/pro/src/b.ts': 'x' },
      [
        `${LINT} packages/core/src/a.ts packages/pro/src/b.ts (in .)`,
        'typecheck packages/core: npm run typecheck -w packages/core (in .)',
        'typecheck packages/pro: npm run typecheck -w packages/pro (in .)',
        'related packages/core: npx vitest related --run --update none --passWithNoTests src/a.ts (in packages/core)',
        'related packages/pro: npx vitest related --run --update none --passWithNoTests src/b.ts (in packages/pro)',
      ],
    ],
  ])('the plan for %s is %j', (_name, change, expected) => {
    const out = dryRun(change);
    expect(out.code).toBe(0);
    expect(out.steps).toEqual(expected);
    expect(out.records).toEqual([]); // a dry run runs nothing
    expect(resultLine(out.stdout)).toBe(expected.length === 0 ? 'PRE-PUSH: NOTHING TO CHECK' : `PRE-PUSH: DRY RUN (${expected.length} steps)`);
  });

  test('a touched Playwright spec is listed for CI, or planned through the e2e queue with --e2e', () => {
    const listed = dryRun({ 'e2e/x.spec.ts': 'x' });
    expect(listed.lines).toContain('pre-push-check: Playwright specs left to CI (--e2e runs them): e2e/x.spec.ts');
    expect(listed.steps.some((s) => s.includes('playwright'))).toBe(false);
    resultLine(listed.stdout);
    const run = dryRun({ 'e2e/x.spec.ts': 'x' }, ['--e2e']);
    expect(run.steps.at(-1)).toBe('e2e: scripts/heavy.sh --class e2e npx playwright test e2e/x.spec.ts (in .)');
    expect(run.lines.some((l) => l.includes('left to CI'))).toBe(false);
    expect(resultLine(run.stdout)).toBe('PRE-PUSH: DRY RUN (3 steps)');
    // an e2e helper is not a spec: nothing is listed for CI
    expect(dryRun({ 'e2e/helpers/geo.ts': 'x' }).lines.some((l) => l.includes('left to CI'))).toBe(false);
    // --e2e without a touched spec plans no e2e step
    expect(dryRun({ 'packages/core/src/Button.tsx': 'x' }, ['--e2e']).steps.some((s) => s.startsWith('e2e:'))).toBe(false);
  });

  test('a .md named by no test is said in the output', () => {
    const out = dryRun({ 'docs/x.md': 'x', 'docs/named.md': 'x', 'packages/core/src/__snapshots__/Button.test.tsx.snap': 'x' });
    expect(out.lines).toContain('pre-push-check: no scripts test names: docs/x.md'); // a snapshot has its owner test
    resultLine(out.stdout);
  });

  test('a file deleted on the branch is not checked, and the output says so', () => {
    const out = dryRun({ 'packages/core/src/old.ts': null, 'packages/core/src/a.ts': 'x' });
    expect(out.steps.join('\n')).not.toContain('old.ts');
    expect(out.steps).toContain('related packages/core: npx vitest related --run --update none --passWithNoTests src/a.ts (in packages/core)');
    expect(out.lines.some((l) => l.startsWith('pre-push-check: deleted on the branch, not checked: packages/core/src/old.ts'))).toBe(true);
    resultLine(out.stdout);
  });

  test('the line printed for a deleted TypeScript file names its typecheck and the scripts tests that name it', () => {
    const out = dryRun({ 'packages/core/src/named.ts': null });
    const line = out.lines.find((l) => l.startsWith('pre-push-check: deleted on the branch, not checked: packages/core/src/named.ts'));
    expect(line).toContain('a deleted TypeScript file still gets the typecheck of its workspace');
    expect(line).toContain('any deleted file the scripts tests that name it, a TypeScript one included');
    resultLine(out.stdout);
  });

  test('a renamed file is checked under its new name', () => {
    const out = dryRun({ 'packages/core/src/after.ts': { from: 'packages/core/src/before.ts' } });
    expect(out.steps).toEqual([
      `${LINT} packages/core/src/after.ts (in .)`,
      'typecheck packages/core: npm run typecheck -w packages/core (in .)',
      'related packages/core: npx vitest related --run --update none --passWithNoTests src/after.ts (in packages/core)',
    ]);
    expect(out.lines.some((l) => l.startsWith('pre-push-check: deleted on the branch, not checked: packages/core/src/before.ts'))).toBe(true);
    resultLine(out.stdout);
  });

  test('a deleted snapshot backup (__snapshots__/<test file>.snap.bak) is not a snapshot: no owner test', () => {
    const ctx = fixture({ 'packages/core/src/__snapshots__/Snap.test.tsx.snap.bak': null }, { base: { 'packages/core/src/__snapshots__/Snap.test.tsx.snap.bak': 'x\n' } });
    const out = runIn(ctx, ['--base', 'main', '--dry-run']);
    expect(out.steps).toEqual([]); // its name `Snap.test.tsx`, whose test file exists, is never derived from it
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: NOTHING TO CHECK');
  });

  test('a deleted Vitest snapshot plans its owner test from a subdirectory of the repository too', () => {
    const ctx = fixture({ 'packages/core/src/__snapshots__/Snap.test.tsx.snap': null });
    const result = spawnSync(process.execPath, [script, '--base', 'main', '--dry-run'], {
      cwd: join(ctx.repo, 'packages/core'), // the owner test is looked for in the checkout, not from the current directory
      env: ctx.env(),
      encoding: 'utf8',
    });
    expect(result.stdout).toContain('pre-push-check: plan 1/1 test packages/core/src/Snap.test.tsx: npx vitest run --update none src/Snap.test.tsx (in packages/core)\n');
    expect(resultLine(result.stdout)).toBe('PRE-PUSH: DRY RUN (1 steps)');
  });

  test('work committed on the base after the branch point is not in the touched set', () => {
    const ctx = fixture({ 'packages/core/src/Button.ts': 'x' });
    ctx.git('switch', '-q', 'main');
    ctx.write('packages/pro/src/later.ts', 'x'); // added on main only
    ctx.write('packages/core/src/old.ts', 'changed on main only');
    ctx.git('add', '-A');
    ctx.git('commit', '-q', '-m', 'later on main');
    ctx.git('switch', '-q', 'work');
    const out = runIn(ctx, ['--base', 'main', '--dry-run']);
    expect(out.steps.join('\n')).not.toMatch(/later\.ts|old\.ts/);
    expect(out.lines.some((l) => l.includes('deleted on the branch'))).toBe(false);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: DRY RUN (3 steps)');
  });

  test('an unsupported workspaces glob is an error, never a silent skip', () => {
    const ctx = fixture({ 'packages/core/src/Button.ts': 'x' }, { base: { 'package.json': JSON.stringify({ workspaces: ['packages/*', 'tools'] }) } });
    const out = runIn(ctx, ['--base', 'main', '--dry-run']);
    expect(out.code).toBe(1);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: RED (internal error)');
  });
});

describe('full check required', () => {
  const CONFIGS = [
    'package.json',
    'packages/core/package.json',
    'package-lock.json',
    'tsconfig.base.json',
    'packages/core/tsconfig.test.json',
    'eslint.config.js',
    'vitest.config.mjs',
    'packages/core/vitest.config.ts',
    'playwright.config.ts',
    'packages/core/tsup.config.ts',
    '.github/workflows/ci.yml',
  ];
  test.each(CONFIGS.flatMap((file) => [[file, 'alone'], [file, 'with other files']]))('touching %s requires the full check (%s)', (file, how) => {
    const change = { [file]: '{}' };
    if (how !== 'alone') Object.assign(change, { 'packages/core/src/Button.ts': 'x', 'CLAUDE.md': 'x' });
    const ctx = fixture(change);
    const out = runIn(ctx);
    expect(out.code).toBe(4);
    expect(resultLine(out.stdout)).toBe(`PRE-PUSH: FULL CHECK REQUIRED (${file})`);
    expect(out.records).toEqual([]); // nothing ran
    expect(out.steps).toEqual([]);
    // the log named on the first line holds this run's result
    const log = out.lines[0].match(/full log in (.+)$/)[1];
    expect(readFileSync(log, 'utf8')).toBe(`\nPRE-PUSH: FULL CHECK REQUIRED (${file})\n`);
  });

  test('the log named on the first line is emptied by every run, so a refused run never shows an older run', () => {
    const ctx = fixture({ 'packages/core/src/Button.ts': 'x' });
    const first = runIn(ctx);
    expect(resultLine(first.stdout)).toBe('PRE-PUSH: GREEN (3 steps)');
    ctx.write('package.json', '{}');
    ctx.git('commit', '-q', '-am', 'touch package.json');
    const second = runIn(ctx);
    expect(second.lines[0]).toBe(first.lines[0]); // the same log file
    const log = second.lines[0].match(/full log in (.+)$/)[1];
    expect(readFileSync(log, 'utf8')).toBe('\nPRE-PUSH: FULL CHECK REQUIRED (package.json)\n');
  });

  test('deleting a configuration file requires the full check too', () => {
    const out = runIn(fixture({ 'vitest.config.mjs': null }));
    expect(out.code).toBe(4);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: FULL CHECK REQUIRED (vitest.config.mjs)');
  });

  test.each(['docs/my-package.json', 'scripts/vitest-config.mjs', 'docs/tsconfig-notes.md', '.github/workflow-notes.md', 'docs/eslint.config.md/x.txt'])(
    'a file that only looks like a configuration, %s, does not require the full check',
    (file) => {
      expect(refusedFile([file])).toBeNull();
      const out = dryRun({ [file]: 'x' });
      expect(out.code).toBe(0);
      expect(resultLine(out.stdout)).not.toContain('FULL CHECK');
    },
  );
});

describe('run', () => {
  const button = { 'packages/core/src/Button.ts': 'x' };
  const tools = (records) => records.map((r) => `${r.tool} ${r.args.slice(0, 3).join(' ')}`);

  test('every step passing is green, each run from its directory', () => {
    const ctx = fixture({ ...button, 'packages/core/src/icon.svg': '<svg/>' });
    const out = runIn(ctx);
    expect(out.code).toBe(0);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: GREEN (4 steps)');
    expect(tools(out.records)).toEqual(['npx eslint --no-warn-ignored packages/core/src/Button.ts', 'svg-check ', 'npm run typecheck -w', 'npx vitest related --run']);
    expect(out.records.at(-1).cwd).toBe(join(ctx.repo, 'packages/core'));
    // the output of every step is in the log named on the first line
    const log = out.lines[0].match(/full log in (.+)$/)[1];
    expect(readFileSync(log, 'utf8')).toContain('=== typecheck packages/core: npm run typecheck -w packages/core (in .) ===');
  });

  test.each([
    ['the second step', [{ when: 'npm run typecheck', code: 2 }], 'exit 2'],
    ['the second and the third step', [{ when: 'npm run typecheck', code: 2 }, { when: 'vitest related', code: 1 }], 'exit 2'],
    ['the second step, killed by a signal of its own (no exit code)', [{ when: 'npm run typecheck', selfKill: true }], 'exit 128'],
  ])('a failed step makes the result red and the other steps still run (%s failing)', (_name, scenario, failure) => {
    const out = runIn(fixture(button), ['--base', 'main'], scenario);
    expect(out.code).toBe(1);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: RED (typecheck packages/core)');
    expect(tools(out.records)).toEqual(['npx eslint --no-warn-ignored packages/core/src/Button.ts', 'npm run typecheck -w', 'npx vitest related --run']);
    expect(out.lines).toContain(`pre-push-check: step 2/3 typecheck packages/core: FAILED (${failure})`);
  });

  test.each([
    ['is not executable', (file) => chmodSync(file, 0o644)],
    ['is missing', (file) => unlinkSync(file)],
  ])('a step whose command cannot start is red (scripts/heavy.sh of --e2e %s)', (_name, breakIt) => {
    const ctx = fixture({ 'e2e/x.spec.ts': 'x' });
    breakIt(join(ctx.repo, 'scripts/heavy.sh')); // uncommitted: the e2e step still runs it
    const out = runIn(ctx, ['--base', 'main', '--e2e']);
    expect(out.code).toBe(1);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: RED (e2e)');
    expect(out.lines).toContain('pre-push-check: step 3/3 e2e: FAILED (exit 127)');
    expect(tools(out.records)).toEqual(['npx eslint --no-warn-ignored e2e/x.spec.ts', 'npx tsc -p tsconfig.e2e.json']); // the steps before it ran
  });

  test.each([
    ['unset', undefined, null],
    ['false', 'false', 'false'],
  ])(
    'every Vitest step runs with --update none (no snapshot written), and every step gets CI as the run has it (%s)',
    (_name, outerCI, recorded) => {
      const ctx = fixture({
        ...button,
        'packages/core/src/Button.test.tsx': 'x',
        'packages/core/src/icon.svg': '<svg/>',
        'CLAUDE.md': 'x',
        'e2e/x.spec.ts': 'x',
      });
      const env = ctx.env();
      if (outerCI !== undefined) env.CI = outerCI; // the value of the shell that runs the check
      const result = spawnSync(process.execPath, [script, '--base', 'main', '--e2e'], { cwd: ctx.repo, env, encoding: 'utf8' });
      expect(resultLine(result.stdout)).toBe('PRE-PUSH: GREEN (8 steps)');
      const updateOf = (args) => {
        const at = args.indexOf('--update');
        return at === -1 ? null : args.slice(at, at + 2).join(' ');
      };
      expect(ctx.records().map((r) => `${r.tool} ${r.args.slice(0, 2).join(' ')}: CI=${r.ci} update=${updateOf(r.args)}`)).toEqual([
        `npx eslint --no-warn-ignored: CI=${recorded} update=null`,
        `svg-check : CI=${recorded} update=null`,
        `npm run typecheck: CI=${recorded} update=null`,
        `npx tsc -p: CI=${recorded} update=null`,
        `npx vitest run: CI=${recorded} update=--update none`, // the root scripts test of CLAUDE.md
        `npx vitest run: CI=${recorded} update=--update none`, // the workspace test file
        `npx vitest related: CI=${recorded} update=--update none`,
        `npx playwright test: CI=${recorded} update=null`, // the e2e step, through scripts/heavy.sh
      ]);
    },
    20000, // eight steps, each a node process: the budget of the other multi-process cases of this file
  );

  test('a process a step leaves in its group does not outlive the step', async () => {
    const ctx = fixture(button);
    const out = runIn(ctx, ['--base', 'main'], [{ when: 'eslint', orphan: true }]);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: GREEN (3 steps)');
    const [pid] = await stepPids(ctx);
    await new Promise((r) => setTimeout(r, 100));
    expect(alive(pid)).toBe(false);
  });

  test.each([
    ['a listed test file', { 'packages/core/src/Button.test.tsx': 'x' }, 'vitest run', 'No test files found, exiting with code 0\n', 'PRE-PUSH: RED (test packages/core/src/Button.test.tsx)'],
    ['a listed scripts test', { 'CLAUDE.md': 'x' }, 'vitest run', ' Test Files  0 passed (0)\n', 'PRE-PUSH: RED (test scripts/agent-rules.test.mjs)'],
    ['vitest related', button, 'vitest related', 'No affected test files found, exiting with code 0\n', 'PRE-PUSH: GREEN (3 steps)'],
    ['a listed test file that runs one', { 'packages/core/src/Button.test.tsx': 'x' }, 'vitest run', ' Test Files  1 passed (1)\n', 'PRE-PUSH: GREEN (3 steps)'],
  ])('a listed test file that runs no test is red; %s reporting %j ends %s', (_name, change, when, output, expected) => {
    const out = runIn(fixture(change), ['--base', 'main'], [{ when, output, code: 0 }]);
    expect(resultLine(out.stdout)).toBe(expected);
    expect(out.code).toBe(expected.includes('GREEN') ? 0 : 1);
  });

  test('an empty diff checks nothing', () => {
    for (const args of [['--base', 'main'], ['--base', 'main', '--dry-run']]) {
      const out = runIn(fixture(), args);
      expect(out.code).toBe(0);
      expect(resultLine(out.stdout)).toBe('PRE-PUSH: NOTHING TO CHECK');
      expect(out.records).toEqual([]);
    }
  });

  test('uncommitted files are not checked and the output says so', () => {
    const ctx = fixture(button);
    ctx.write('packages/pro/src/engine.ts', 'uncommitted, untracked');
    ctx.write('packages/core/src/old.ts', 'uncommitted change');
    const out = runIn(ctx, ['--base', 'main', '--dry-run']);
    expect(out.lines[0]).toMatch(/^pre-push-check: checks committed work only \(main\.\.\.HEAD/);
    expect(out.lines[1]).toBe('pre-push-check: 2 uncommitted file(s) not checked: packages/core/src/old.ts, packages/pro/src/engine.ts');
    expect(out.steps.join('\n')).not.toMatch(/pro|old\.ts/);
    expect(resultLine(out.stdout)).toBe('PRE-PUSH: DRY RUN (3 steps)');
    // uncommitted work alone is nothing to check
    const only = fixture({ 'packages/core/src/Button.ts': 'x' }, { commit: false });
    const none = runIn(only);
    expect(none.lines[1]).toBe('pre-push-check: 1 uncommitted file(s) not checked: packages/core/src/Button.ts');
    expect(resultLine(none.stdout)).toBe('PRE-PUSH: NOTHING TO CHECK');
    expect(none.records).toEqual([]);
  });

  test.each([
    ['an unknown option', ['--bogus']],
    ['--base without a value', ['--base']],
    ['--base followed by an option', ['--base', '--dry-run']],
    ['an empty --base=', ['--base=']],
    ['a --base git cannot resolve', ['--base', 'no-such-ref']],
    ['a --base= git cannot resolve', ['--base=no-such-ref', '--dry-run']],
  ])('usage error: %s exits 2', (_name, args) => {
    const out = runIn(fixture(button), args);
    expect(out.code).toBe(2);
    expect(out.stdout).not.toContain('PRE-PUSH:');
    expect(out.stderr).toMatch(/^pre-push-check: /);
    expect(out.records).toEqual([]);
  });

  test('usage error: outside a git repository exits 2', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pre-push-check-nogit-'));
    created.push(dir);
    const result = spawnSync(process.execPath, [script, '--dry-run'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: dir } });
    expect(result.status).toBe(2);
    expect(result.stdout).not.toContain('PRE-PUSH:');
  });

  test.each([
    ['SIGINT', false, 130],
    ['SIGTERM', false, 143],
    ['SIGINT', true, 130],
    ['SIGTERM', true, 143],
    ['SIGHUP', false, 129],
    ['SIGHUP', true, 129],
  ])('an interrupted run stops its step and is red (%s, step ignores it: %s)', async (signal, ignore, exitCode) => {
    const ctx = fixture(button);
    const child = spawn(process.execPath, [script, '--base', 'main'], {
      cwd: ctx.repo,
      env: ctx.env([{ when: 'eslint', hang: true, ignore }]),
      stdio: ['ignore', 'pipe', 'ignore'],
      detached: true,
    });
    groups.add(child);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    const pids = await stepPids(ctx);
    child.kill(signal); // the script only: the step runs in its own process group
    expect(await exited).toBe(exitCode);
    expect(resultLine(out)).toBe('PRE-PUSH: RED (interrupted)');
    expect(readFileSync(join(ctx.work, 'signals'), 'utf8')).toBe(`${signal}\n`); // the step's group got the signal
    await new Promise((r) => setTimeout(r, 100));
    for (const pid of pids) expect(alive(pid), `pid ${pid} of the step`).toBe(false);
    expect(ctx.records().map((r) => r.tool)).toEqual(['npx']); // no later step started
    expect(out).not.toContain('FAILED'); // the interrupted step is not reported as a failed step
  }, 20000);

  test('a signal after a failed step ends the run interrupted, not red for that step', async () => {
    const ctx = fixture(button);
    const child = spawn(process.execPath, [script, '--base', 'main'], {
      cwd: ctx.repo,
      env: ctx.env([{ when: 'eslint', code: 1 }, { when: 'npm run typecheck', hang: true }]),
      stdio: ['ignore', 'pipe', 'ignore'],
      detached: true,
    });
    groups.add(child);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    await stepPids(ctx); // the second step runs: the first one has failed
    child.kill('SIGINT');
    expect(await exited).toBe(130);
    expect(out).toContain('pre-push-check: step 1/3 lint: FAILED (exit 1)\n');
    expect(resultLine(out)).toBe('PRE-PUSH: RED (interrupted)');
    expect(ctx.records().map((r) => r.tool)).toEqual(['npx', 'npm']); // no later step started
  }, 20000);

  test('a second, different signal does not change the result of the first one', async () => {
    const ctx = fixture(button);
    const child = spawn(process.execPath, [script, '--base', 'main'], {
      cwd: ctx.repo,
      env: ctx.env([{ when: 'eslint', hang: true, ignore: true }]),
      stdio: ['ignore', 'pipe', 'ignore'],
      detached: true,
    });
    groups.add(child);
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    await stepPids(ctx);
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    child.kill('SIGINT');
    expect(await exited).toBe(143);
    expect(resultLine(out)).toBe('PRE-PUSH: RED (interrupted)');
    expect(readFileSync(join(ctx.work, 'signals'), 'utf8')).toBe('SIGTERM\n'); // forwarded once
  }, 20000);

  /** The pids of every process (from /proc) whose environment holds the entry `entry`. */
  const processesWith = (entry) =>
    readdirSync('/proc')
      .filter((name) => /^\d+$/.test(name))
      .filter((pid) => {
        try {
          return readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(entry);
        } catch {
          return false; // gone meanwhile, or not ours
        }
      })
      .map(Number);

  let leftRunning = null; // the step group the next test expects gone
  test('a test that ends with its step still running (its script lives until the last test)', async () => {
    const ctx = fixture(button);
    const child = spawn(process.execPath, [script, '--base', 'main'], {
      cwd: ctx.repo,
      env: ctx.env([{ when: 'eslint', hang: true, ignore: true }]),
      stdio: 'ignore',
      detached: true,
    });
    groups.add(child);
    [leftRunning] = await stepPids(ctx);
    expect(groupAlive(leftRunning)).toBe(true);
  });

  test('the step a test leaves running is killed after that test', async () => {
    expect(leftRunning).not.toBeNull();
    // its script (alive) reaps the killed stub; the stub's own watch would wait for the script to be gone
    for (let i = 0; i < 40 && groupAlive(leftRunning); i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(groupAlive(leftRunning), 'the step group of the previous test').toBe(false);
  });

  test('a stub whose script is killed (as the clean-up of this file does) ends with its whole group', async () => {
    const ctx = fixture(button);
    const child = spawn(process.execPath, [script, '--base', 'main'], {
      cwd: ctx.repo,
      env: ctx.env([{ when: 'eslint', hang: true, ignore: true }]),
      stdio: 'ignore',
      detached: true,
    });
    groups.add(child);
    const [stub] = await stepPids(ctx);
    stepGroups.clear(); // only the stub's own watch may end it here
    const exited = new Promise((resolve) => child.once('exit', resolve));
    killGroup(child.pid, 'SIGKILL'); // what `groups` does on a signal of the runner and after the last test
    await exited;
    for (let i = 0; i < 100 && groupAlive(stub); i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(groupAlive(stub), 'the group of the stub, 5 s after its script was killed').toBe(false);
  }, 20000);

  /** The parent pid of `pid` (from /proc), or null when it is gone. */
  const parentOf = (pid) => {
    try {
      return Number(/^PPid:\s+(\d+)$/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]);
    } catch {
      return null;
    }
  };

  test.each([['its whole process group'], ['its test worker only']])('an interrupted run of this test file leaves no stub process behind (SIGTERM to %s)', async (target) => {
    // A nested Vitest run of one interruption test, whose stubs end on their own only after 30 s
    // (STUB_ORPHAN_WATCH=off), gets SIGTERM while the stub of the step still runs (it ignores the signal its script
    // forwarded for 3 s). Every process of the nested run has its own TMPDIR in its environment, so /proc tells which
    // ones are left. A worker that gets SIGTERM alone still ends: the clean-up raises the signal again.
    const tmp = mkdtempSync(join(tmpdir(), 'pre-push-check-nested-'));
    created.push(tmp);
    const name = 'an interrupted run stops its step and is red \\(SIGTERM, step ignores it: true\\)';
    const runner = spawn(
      process.execPath,
      [join(repoRoot, 'node_modules/vitest/vitest.mjs'), 'run', '--config', 'vitest.config.mjs', 'scripts/pre-push-check.test.mjs', '-t', name],
      { cwd: repoRoot, env: { ...process.env, TMPDIR: tmp, STUB_ORPHAN_WATCH: 'off' }, stdio: 'ignore', detached: true },
    );
    groups.add(runner);
    const exited = new Promise((resolve) => runner.once('exit', resolve));
    const marker = `TMPDIR=${tmp}`;
    try {
      // the nested test has read the pids of the step (and recorded its group) once it signalled the script
      let signalled = null;
      for (let i = 0; i < 1200 && signalled === null; i += 1) {
        await new Promise((r) => setTimeout(r, 50));
        const work = readdirSync(tmp).map((d) => join(tmp, d, 'work'));
        signalled = work.find((w) => existsSync(join(w, 'signals'))) ?? null;
      }
      expect(signalled, 'the nested test signalled its script').not.toBeNull();
      const [stub] = readFileSync(join(signalled, 'pids'), 'utf8').split(' ').map(Number);
      expect(groupAlive(stub), 'the step still runs when the nested run is interrupted').toBe(true);
      if (target === 'its test worker only') {
        const workers = processesWith(marker).filter((pid) => parentOf(pid) === runner.pid);
        expect(workers.length, 'the worker of the nested run').toBeGreaterThan(0);
        for (const pid of workers) process.kill(pid, 'SIGTERM');
        const gone = (pid) => [null, 'Z'].includes(statOf(pid)?.state ?? null);
        for (let i = 0; i < 100 && !workers.every(gone); i += 1) await new Promise((r) => setTimeout(r, 50));
        expect(workers.filter((pid) => !gone(pid)), 'workers still running 5 s after their SIGTERM').toEqual([]);
      }
      killGroup(runner.pid, 'SIGTERM'); // the runner and its workers, as a terminal or `timeout` would
      await exited;
      for (let i = 0; i < 100 && groupAlive(runner.pid); i += 1) await new Promise((r) => setTimeout(r, 50));
      for (let i = 0; i < 20 && groupAlive(stub); i += 1) await new Promise((r) => setTimeout(r, 50)); // reaped
      expect(groupAlive(stub), 'the group of the step').toBe(false);
      expect(processesWith(marker), 'processes of the nested run left behind').toEqual([]);
    } finally {
      killGroup(runner.pid, 'SIGKILL');
      for (const pid of processesWith(marker)) killGroup(statOf(pid)?.pgrp ?? pid, 'SIGKILL');
    }
  }, 90000);
});

describe('helpers', () => {
  test.each([
    [' Test Files  2 passed (2)\n      Tests  9 passed (9)\n', 2],
    ['\u001b[2m Test Files \u001b[22m \u001b[1m\u001b[32m1 passed\u001b[39m\u001b[22m\u001b[90m (1)\u001b[39m\n', 1],
    [' Test Files  1 failed | 3 passed (4)\n', 4],
    ['No test files found, exiting with code 0\n', 0],
    ['No affected test files found, exiting with code 0\n', 0],
    [' Test Files  0 passed (0)\n', 0],
    [' Test Files  3 passed (3)\n Test Files  1 passed (1)\n', 1], // the last summary is the run's own
    ['', 0],
  ])('testFileCount(%j) is %i', (output, count) => {
    expect(testFileCount(output)).toBe(count);
  });

  test.each([
    [{ anyTests: true }, 1, ' Test Files  1 passed (1)', 'exit 1'],
    [{ anyTests: false }, 0, 'No test files found', 'no test file ran'],
    [{ anyTests: false }, 0, ' Test Files  1 passed (1)', null],
    [{ anyTests: true }, 0, 'No affected test files found', null],
    [{ anyTests: true }, 0, '', null],
  ])('stepFailure(%j, %i, %j) is %j', (step, code, output, expected) => {
    expect(stepFailure(step, code, output)).toBe(expected);
  });

  test.each([
    ['packages/core/src/Button.tsx', 'packages/core'],
    ['tests/react-18/a.test.tsx', 'tests/react-18'],
    ['packages/core', 'packages/core'],
    ['packages/unknown/src/a.ts', null],
    ['scripts/lane.mjs', null],
    ['packages', null],
  ])('workspaceOf(%s) is %s', (file, expected) => {
    expect(workspaceOf(file, new Map([['packages/core', {}], ['tests/react-18', {}]]))).toBe(expected);
  });

  test.each([
    [['--base'], /^--base needs a git ref/],
    [['--base', '--e2e'], /^--base needs a git ref/],
    [['--base='], /^--base needs a git ref/],
    [['--dry-run', '-x'], /^unknown option: -x/],
  ])('parseOptions(%j) throws %s', (argv, message) => {
    expect(() => parseOptions(argv)).toThrow(message);
  });

  test.each([
    [[], { base: 'origin/main', dryRun: false, e2e: false }],
    [['--base', 'x', '--dry-run', '--e2e'], { base: 'x', dryRun: true, e2e: true }],
    [['--base=y'], { base: 'y', dryRun: false, e2e: false }],
  ])('parseOptions(%j)', (argv, expected) => {
    expect(parseOptions(argv)).toEqual(expected);
  });
});

describe('real merged pull requests get the expected plan', () => {
  // The non-deleted files of the merge commits of #962 and #959 against their first parent.
  const PR_962 = [
    '.claude/agents/adversarial-reviewer.md',
    '.claude/agents/developer.md',
    '.claude/agents/planner.md',
    '.claude/agents/tester.md',
    '.claude/skills/multi-agent-workflow.md',
    '.claude/skills/verify-and-merge.md',
    'CLAUDE.md',
    'scripts/agent-rules.test.mjs',
  ];
  const PR_959 = [
    '.changeset/focus-token-foundation.md',
    'docs/design-principles.md',
    'e2e/docs-examples-overlays.spec.ts',
    'e2e/focus-ring.spec.ts',
    'e2e/primitives-examples.spec.ts',
    'e2e/visual/__screenshots__/visual-desktop/foundations-focus--light-primary.png',
    'packages/core/README.md',
    'packages/core/src/button/Button.tsx',
    'packages/core/src/internal/focus-ring.guard.test.ts',
    'packages/core/src/internal/focus-ring.test.ts',
    'packages/core/src/internal/focus-ring.ts',
    'packages/core/src/list-report/__snapshots__/ListReport.selection.test.tsx.snap',
    'packages/core/src/styles/tokens.css',
    'packages/pro/src/styles/index.css',
    'scripts/pro-style-guard.allowlist.json',
    'scripts/pro-style-guard.mjs',
    'scripts/pro-style-guard.test.mjs',
  ];
  const ctx = repoContext(repoRoot);
  const names = (files) => buildPlan(files, ctx).steps.map((s) => s.name);

  test('#962: the agent rules test, and no workspace typecheck', () => {
    expect(refusedFile(PR_962)).toBeNull();
    expect(names(PR_962)).toContain('test scripts/agent-rules.test.mjs');
    expect(names(PR_962).filter((n) => n.startsWith('typecheck'))).toEqual([]);
    // the rule files alone reach the same test through the scripts tests that name them
    expect(names(['CLAUDE.md'])).toContain('test scripts/agent-rules.test.mjs');
  });

  test('#959: the packages/core typecheck and its related tests', () => {
    expect(refusedFile(PR_959)).toBeNull();
    const plan = names(PR_959);
    expect(plan).toContain('typecheck packages/core');
    expect(plan).toContain('related packages/core');
    expect(plan).toContain('test packages/core/src/internal/focus-ring.test.ts');
    expect(plan).toContain('test scripts/pro-style-guard.test.mjs');
    expect(plan).toContain('test packages/core/src/list-report/ListReport.selection.test.tsx'); // its touched .snap
    expect(plan).toContain('typecheck e2e');
    expect(plan).not.toContain('typecheck packages/pro'); // only a stylesheet of packages/pro is touched
  });
});

describe('svg-check planning for a component .tsx', () => {
  const workspaces = new Map([['packages/core', { typecheck: true }]]);
  const plans = (files) => buildPlan(files, { workspaces, scan: () => [], exists: () => true }).steps.some((s) => s.name === 'svg-check');

  test.each([
    ['packages/core/src/Avatar/Avatar.tsx', true],
    ['packages/pro/src/Chart.tsx', true],
    ['packages/core/src/internal/icons.tsx', true],
    ['packages/core/src/Avatar/Avatar.stories.tsx', false], // stories excluded
    ['packages/core/src/Avatar/Avatar.test.tsx', false], // tests excluded
    ['packages/core/src/Avatar/Avatar.ts', false], // not .tsx
    ['packages/core/Avatar.tsx', false], // not under src
    ['e2e/helpers/x.tsx', false], // outside packages
    ['docs/x.tsx', false], // outside packages
    ['e2e/src/x.tsx', false], // a src directory outside packages
    ['tests/x/packages/core/src/Y.tsx', false], // `packages/src` deeper in the path (the ^ of the ^packages/ anchor)
    ['e2e/packages/src/Y.tsx', false], // the same, one segment from the root
    ['tests/react-18/src/x.tsx', false], // a workspace that is not under packages/
    ['packages/core/src/Avatar/Avatar.tsx.md', false], // end anchor
    ['packages/core/test/fixtures/x/src/Y.tsx', true], // a src directory deeper than packages/<name>/src
    ['packages/src/x.tsx', true], // a src directory right under packages/
    ['packages/core/test/fixtures/x/Y.tsx', false], // deep, but not under a src directory
    ['packages/core/test/fixtures/x/src/Y.stories.tsx', false], // deep stories stay excluded
    ['packages/core/mysrc/Y.tsx', false], // `src` is a whole directory name
    ['packages/core/src.tsx', false], // a file named src, not a directory
    ['packages/core/srcY.tsx', false], // `src` needs its `/`
  ])('%s: svg-check planned is %s', (file, expected) => {
    expect(plans([file])).toBe(expected);
  });

  test('the plan agrees with the filter of scripts/svg-check.mjs on every tracked .tsx under packages/', () => {
    const tracked = execFileSync('git', ['ls-files', '-z', '--', 'packages/*.tsx'], { cwd: repoRoot, encoding: 'utf8' }).split('\0').filter(Boolean);
    expect(tracked.length).toBeGreaterThan(100);
    expect(tracked.some((f) => f.endsWith('.stories.tsx'))).toBe(true);
    expect(tracked.some((f) => f.endsWith('.test.tsx'))).toBe(true);
    expect(tracked.filter((f) => plans([f]) !== isInlineSvgSource(f))).toEqual([]);
  });

  test('the plan agrees with the filter of scripts/svg-check.mjs on a synthetic list of paths under packages/', () => {
    const paths = [
      'packages/core/src/A.tsx',
      'packages/core/src/A.stories.tsx',
      'packages/core/src/A.test.tsx',
      'packages/core/src/a/b/c/D.tsx',
      'packages/core/test/fixtures/x/src/Y.tsx',
      'packages/core/test/fixtures/x/Y.tsx',
      'packages/pro/test/fixtures/consumer/src/invoice-form.tsx',
      'packages/src/x.tsx',
      'packages/x.tsx',
      'packages/core/mysrc/Y.tsx',
      'packages/core/src.tsx',
      'packages/core/srcY.tsx',
      'packages/core/src/Y.ts',
      'packages/core/src/Y.tsx.md',
    ];
    expect(paths.filter((f) => plans([f]) !== isInlineSvgSource(f))).toEqual([]);
  });
});
