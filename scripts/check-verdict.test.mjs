// `scripts/check-verdict.sh`: the local verdict of `npm run check`. `npm` is replaced by a stub on PATH that replays
// canned logs and exit codes and records the arguments it receives; the steps the script runs itself (the ones that
// are not Vitest) are real commands of a fixture package that write a marker file. The most important property is
// that a red run is never reported as green, so most cases check a RED outcome and what was (not) executed.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { buildPlan, classify, commandName, parseSections, parseVitest, splitChain, stripAnsi } from './check-verdict.mjs';

const script = join(import.meta.dirname, 'check-verdict.sh');
const created = [];
afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

const STUB = `#!/usr/bin/env node
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_RECORD, JSON.stringify({ args, cwd: process.cwd() }) + '\\n');
const rules = JSON.parse(fs.readFileSync(process.env.STUB_SCENARIO, 'utf8'));
const line = args.join(' ');
const rule = rules.find((r) => line.includes(r.when));
if (!rule) {
  console.error('stub npm: no rule for: ' + line);
  process.exit(99);
}
if (rule.selfKill) process.kill(process.pid, 'SIGKILL');
if (rule.hang) {
  const child = spawn('sleep', ['60'], { stdio: 'ignore' });
  const pids = [process.pid, child.pid];
  if (rule.grandchildIgnoresTerm) {
    const g = spawn('sh', ['-c', 'trap "" TERM; exec sleep 60'], { stdio: 'ignore' });
    pids.push(g.pid);
  }
  fs.writeFileSync(process.env.STUB_PIDS, pids.join(' '));
  process.on('SIGTERM', () => {
    fs.appendFileSync(process.env.STUB_SIGNALS, 'SIGTERM\\n');
    if (!rule.ignoreTerm) process.exit(143);
  });
  setInterval(() => {}, 1000);
} else {
  if (rule.output) process.stdout.write(rule.output);
  process.exit(rule.code ?? 0);
}
`;

const MARK = `const fs = require('node:fs');
fs.appendFileSync(process.env.MARK_FILE, process.argv[2] + '\\n');
process.exit(process.env.MARK_FAIL === process.argv[2] ? 1 : 0);
`;

/** A fixture repository with the same shape as the real one: root chain, two workspace groups, root vitest config. */
function fixture(overrides = {}, workspaceScripts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'check-verdict-'));
  created.push(dir);
  const write = (file, content) => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
  };
  const scripts = {
    check: 'npm run lint && npm run typecheck && npm run build && npm run test:unit && node scripts/css-baseline.mjs',
    lint: 'node mark.cjs lint-cmd',
    typecheck: 'node mark.cjs typecheck-cmd',
    build: 'node mark.cjs build-cmd',
    'test:unit': 'npm run test --workspaces --if-present && npm run test:scripts',
    'test:scripts': 'vitest run --config vitest.config.mjs && npm run legacy-demo:check',
    'legacy-demo:check': 'node mark.cjs legacy',
    ...overrides,
  };
  write('package.json', JSON.stringify({ name: 'fx', workspaces: ['packages/*', 'tests/*'], scripts }));
  write('mark.cjs', MARK);
  write('scripts/css-baseline.mjs', "import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.MARK_FILE, 'css\\n');\nprocess.exit(process.env.MARK_FAIL === 'css' ? 1 : 0);\n");
  for (const ws of ['packages/core', 'packages/pro', 'tests/react-18', 'tests/pro-engine-no-core']) {
    // Like the real repository: the packages have a version, the tests/* workspaces do not (npm then prints `> test`).
    const version = ws.startsWith('packages/') ? { version: '1.0.0' } : {};
    write(`${ws}/package.json`, JSON.stringify({ name: `@fx/${ws.split('/')[1]}`, ...version, scripts: { test: 'vitest run', ...workspaceScripts } }));
    write(`${ws}/src/a.test.ts`, '');
    write(`${ws}/src/b.test.ts`, '');
  }
  write('scripts/x.test.mjs', '');
  return dir;
}

const versionless = new Set(['fx', '@fx/react-18', '@fx/pro-engine-no-core']);
// The fixture root has no version, like the real monorepo root: npm then prints `> script` without name@version.
const banner = (pkg, name, cmd) => (versionless.has(pkg) ? `> ${name}\n> ${cmd}\n\n` : `> ${pkg}@1.0.0 ${name}\n> ${cmd}\n\n`);
const top = banner('fx', 'check', 'npm run lint && ...');
const ok = (n = 4) => ` Test Files  ${n} passed (${n})\n      Tests  9 passed (9)\n`;
const fail = (files, passed = 3) =>
  files.map((f) => ` FAIL  ${f} > suite > does a thing\nAssertionError: x\n`).join('') +
  ` Test Files  ${files.length} failed | ${passed} passed (${files.length + passed})\n`;
const ws = (name, body) => banner(`@fx/${name}`, 'test', 'vitest run') + body;
const prefix = top + banner('fx', 'lint', 'x') + banner('fx', 'typecheck', 'x') + banner('fx', 'build', 'x') + banner('fx', 'test:unit', 'npm run test --workspaces');
const allWorkspaces = (overrides = {}) =>
  ['core', 'pro', 'pro-engine-no-core', 'react-18'].map((n) => ws(n, overrides[n] ?? ok())).join('');
const scriptsPart = banner('fx', 'test:scripts', 'vitest run --config vitest.config.mjs') + ok(2) + banner('fx', 'legacy-demo:check', 'node x');

/** Runs the script against a fixture with a scenario of stub rules. Returns what it printed and what was recorded. */
function run({ rules, env = {}, root = fixture() }) {
  const work = mkdtempSync(join(tmpdir(), 'check-verdict-run-'));
  created.push(work);
  const bin = join(work, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'npm'), STUB);
  chmodSync(join(bin, 'npm'), 0o755);
  writeFileSync(join(work, 'scenario.json'), JSON.stringify(rules));
  const full = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    CHECK_VERDICT_ROOT: root,
    CHECK_VERDICT_LOG_DIR: work,
    STUB_SCENARIO: join(work, 'scenario.json'),
    STUB_RECORD: join(work, 'record.jsonl'),
    STUB_PIDS: join(work, 'pids'),
    STUB_SIGNALS: join(work, 'signals'),
    MARK_FILE: join(work, 'marks'),
    ...env,
  };
  return { work, root, env: full, read: () => readOutcome(work) };
}

const readOutcome = (work) => ({
  records: existsSync(join(work, 'record.jsonl'))
    ? readFileSync(join(work, 'record.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [],
  marks: existsSync(join(work, 'marks')) ? readFileSync(join(work, 'marks'), 'utf8').trim().split('\n') : [],
});

function exec(scenario, existing) {
  const ctx = existing ?? run(scenario);
  const result = spawnSync('bash', [script], { env: ctx.env, encoding: 'utf8' });
  const lines = result.stdout.trim().split('\n');
  return { ...ctx.read(), code: result.status, lines, last: lines.at(-1), first: lines[0], stdout: result.stdout, work: ctx.work };
}

const firstRun = (output, code) => ({ when: 'run check', output, code });
const RERUN = 'exec -- vitest run --no-file-parallelism';
const reruns = (records) => records.filter((r) => r.args[0] === 'exec');

describe('GREEN', () => {
  test('npm run check exits 0: the last line is VERDICT: GREEN, exit 0, the log path is printed first', () => {
    const r = exec({ rules: [firstRun('everything passed\n', 0)] });
    expect(r.last).toBe('VERDICT: GREEN');
    expect(r.code).toBe(0);
    expect(r.records).toEqual([{ args: ['run', 'check'], cwd: r.records[0].cwd }]);
    const logPath = r.first.replace('check-verdict: full log in ', '');
    expect(logPath).toContain(r.work);
    expect(readFileSync(logPath, 'utf8')).toContain('everything passed');
  });

  test('banners of a root package that has a name and a version (`> name@version script`) are understood too', () => {
    const versioned = fixture();
    const pkgFile = join(versioned, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
    writeFileSync(pkgFile, JSON.stringify({ ...pkg, name: 'fx', version: '1.0.0' }));
    const log = '> fx@1.0.0 check\n> npm run lint\n\n> fx@1.0.0 lint\n> x\n\nerror\n';
    expect(exec({ root: versioned, rules: [firstRun(log, 1)] }).last).toBe('VERDICT: RED (lint)');
  });

  test('the exit code is what counts: exit 0 is GREEN even if the log mentions a failure', () => {
    const r = exec({ rules: [firstRun(` FAIL  src/a.test.ts > x\n Test Files  1 failed (1)\n`, 0)] });
    expect(r.last).toBe('VERDICT: GREEN');
  });
});

describe('a step other than the Vitest files is red: no retry', () => {
  test.each(['lint', 'typecheck', 'build'])('%s red', (step) => {
    const steps = ['lint', 'typecheck', 'build'];
    const log = top + steps.slice(0, steps.indexOf(step) + 1).map((s) => banner('fx', s, 'x')).join('') + 'error TS1: boom\n';
    const r = exec({ rules: [firstRun(log, 2)] });
    expect(r.last).toBe(`VERDICT: RED (${step})`);
    expect(r.code).not.toBe(0);
    expect(r.records).toHaveLength(1);
    expect(r.marks).toEqual([]);
  });

  test('the non-Vitest part of the unit step is red, without retry and without running anything else', () => {
    const r = exec({ rules: [firstRun(prefix + allWorkspaces() + scriptsPart + 'drift\n', 1)] });
    expect(r.last).toBe('VERDICT: RED (legacy-demo:check or css-baseline)');
    expect(r.code).not.toBe(0);
    expect(r.records).toHaveLength(1);
    expect(r.marks).toEqual([]);
  });

  test('a Vitest-only failure is not assumed when every Vitest section is clean and no step is identifiable', () => {
    const r = exec({ rules: [firstRun(prefix + ws('core', ok()), 1)] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.records).toHaveLength(1);
  });
});

describe('unit files failed: one serial re-run of only those files', () => {
  const failing = prefix + allWorkspaces({ core: fail(['src/a.test.ts', 'src/b.test.ts']) });

  test('serial green: runs the failed files only, then the steps never reached, and ends GREEN-AFTER-SERIAL', () => {
    const r = exec({
      rules: [
        firstRun(failing, 1),
        { when: RERUN, output: ok(2), code: 0 },
        { when: 'exec -- vitest run --config vitest.config.mjs', output: ok(2), code: 0 },
      ],
    });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (packages/core/src/a.test.ts, packages/core/src/b.test.ts)');
    expect(r.code).toBe(0);
    const rerun = reruns(r.records);
    expect(rerun[0]).toEqual({
      args: ['exec', '--', 'vitest', 'run', '--no-file-parallelism', 'src/a.test.ts', 'src/b.test.ts'],
      cwd: expect.stringMatching(/packages\/core$/),
    });
    const flags = rerun.flatMap((x) => x.args).filter((a) => a.startsWith('-') && a !== '--' && a !== '--no-file-parallelism' && a !== '--config');
    expect(flags).toEqual([]);
    expect(rerun.map((x) => x.args.join(' ')).join('\n')).not.toMatch(/timeout|retry|threshold/i);
    // the steps never reached (the root Vitest run of test:scripts, legacy-demo:check, css-baseline) ran, in order
    expect(rerun.at(-1).args).toEqual(['exec', '--', 'vitest', 'run', '--config', 'vitest.config.mjs']);
    expect(r.marks).toEqual(['legacy', 'css']);
    expect(r.records.filter((x) => x.args[0] === 'run')).toHaveLength(1);
  });

  test('the same file name failing in two workspaces: both re-run, each in its own workspace', () => {
    const r = exec({
      rules: [
        firstRun(prefix + allWorkspaces({ core: fail(['src/a.test.ts']), pro: fail(['src/a.test.ts']) }), 1),
        { when: RERUN, output: ok(1), code: 0 },
        { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
      ],
    });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (packages/core/src/a.test.ts, packages/pro/src/a.test.ts)');
    const cwds = reruns(r.records).filter((x) => x.args.includes('--no-file-parallelism')).map((x) => x.cwd);
    expect(cwds).toHaveLength(2);
    expect(cwds[0]).toMatch(/packages\/core$/);
    expect(cwds[1]).toMatch(/packages\/pro$/);
  });

  test.each(['tests/react-18', 'tests/pro-engine-no-core'])('a failure in %s is re-run in that workspace', (dir) => {
    const name = dir.split('/')[1];
    const r = exec({
      rules: [
        firstRun(prefix + allWorkspaces({ [name]: fail(['src/b.test.ts']) }), 1),
        { when: RERUN, output: ok(1), code: 0 },
        { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
      ],
    });
    expect(r.last).toBe(`VERDICT: GREEN-AFTER-SERIAL (${dir}/src/b.test.ts)`);
    expect(reruns(r.records)[0].cwd).toMatch(new RegExp(`${dir}$`));
  });

  test('a log with ANSI colour codes is parsed', () => {
    const colored = failing.replace(/FAIL/g, '\u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m').replace(/Test Files/g, '\u001b[2mTest Files\u001b[22m');
    const r = exec({
      rules: [
        firstRun(colored, 1),
        { when: RERUN, output: ok(2), code: 0 },
        { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
      ],
    });
    expect(r.last).toMatch(/^VERDICT: GREEN-AFTER-SERIAL \(packages\/core\/src\/a\.test\.ts/);
  });

  test('the file still fails in series: RED with the file and no second retry', () => {
    const r = exec({
      rules: [firstRun(failing, 1), { when: RERUN, output: fail(['src/b.test.ts']), code: 1 }],
    });
    expect(r.last).toBe('VERDICT: RED (packages/core/src/b.test.ts)');
    expect(r.code).not.toBe(0);
    expect(reruns(r.records)).toHaveLength(1);
    expect(r.marks).toEqual([]);
  });

  test('the serial re-run fails without a recognisable file: RED names the files that were re-run', () => {
    const r = exec({ rules: [firstRun(failing, 1), { when: RERUN, output: 'segfault\n', code: 139 }] });
    expect(r.last).toBe('VERDICT: RED (packages/core/src/a.test.ts, packages/core/src/b.test.ts)');
    expect(r.code).not.toBe(0);
  });

  test('a failed file that no longer exists at re-run time: RED, nothing is run', () => {
    const r = exec({ rules: [firstRun(prefix + allWorkspaces({ core: fail(['src/gone.test.ts']) }), 1)] });
    expect(r.last).toBe('VERDICT: RED (packages/core/src/gone.test.ts, missing)');
    expect(r.records).toHaveLength(1);
  });

  test('a step after the unit step is red after a green serial re-run: RED (<step>)', () => {
    const rules = [
      firstRun(failing, 1),
      { when: RERUN, output: ok(2), code: 0 },
      { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
    ];
    const css = exec({ rules, env: { MARK_FAIL: 'css' } });
    expect(css.last).toBe('VERDICT: RED (css-baseline)');
    expect(css.code).not.toBe(0);
    expect(css.marks).toEqual(['legacy', 'css']);
    const legacy = exec({ rules, env: { MARK_FAIL: 'legacy' } });
    expect(legacy.last).toBe('VERDICT: RED (legacy-demo:check)');
    expect(legacy.marks).toEqual(['legacy']);
  });

  test('the root Vitest step never reached fails when run: RED with its file', () => {
    const r = exec({
      rules: [
        firstRun(failing, 1),
        { when: RERUN, output: ok(2), code: 0 },
        { when: 'exec -- vitest run --config', output: fail(['scripts/x.test.mjs']), code: 1 },
      ],
    });
    expect(r.last).toBe('VERDICT: RED (scripts/x.test.mjs)');
    expect(r.marks).toEqual([]);
  });

  test('a workspace the first run never reached is run as it is', () => {
    const log = prefix + ws('core', fail(['src/a.test.ts'])) + ws('pro', ok());
    const r = exec({
      rules: [
        firstRun(log, 1),
        { when: RERUN, output: ok(1), code: 0 },
        { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
        { when: 'exec -- vitest run', output: ok(2), code: 0 },
      ],
    });
    expect(r.last).toMatch(/^VERDICT: GREEN-AFTER-SERIAL \(packages\/core\/src\/a\.test\.ts\)$/);
    const full = reruns(r.records).filter((x) => x.args.join(' ') === 'exec -- vitest run').map((x) => x.cwd);
    // the two workspaces missing from the first log (react-18 and pro-engine-no-core) ran in full, in their own directory
    expect(full).toHaveLength(2);
    expect(full[0]).toMatch(/tests\/pro-engine-no-core$/);
    expect(full[1]).toMatch(/tests\/react-18$/);
  });
});

describe('the chain is read from package.json at run time', () => {
  test('a fixture with an extra step after the unit step and a different unit chain: the remaining steps follow it', () => {
    const root = fixture({
      check: 'npm run lint && npm run test:unit && npm run extra && node scripts/css-baseline.mjs',
      'test:unit': 'npm run test --workspaces --if-present && node mark.cjs tail-of-unit',
      extra: 'node mark.cjs extra',
    });
    const log = top + banner('fx', 'lint', 'x') + banner('fx', 'test:unit', 'x') + allWorkspaces({ core: fail(['src/a.test.ts']) });
    const r = exec({ root, rules: [firstRun(log, 1), { when: RERUN, output: ok(1), code: 0 }] });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (packages/core/src/a.test.ts)');
    expect(r.marks).toEqual(['tail-of-unit', 'extra', 'css']);
    // test:scripts is not part of this fixture chain: it must not be run
    expect(reruns(r.records).some((x) => x.args.includes('--config'))).toBe(false);
  });

  test('a step added to the fixture chain that fails is reported by its name', () => {
    const root = fixture({
      check: 'npm run lint && npm run test:unit && npm run extra',
      'test:unit': 'npm run test --workspaces --if-present',
      extra: 'node mark.cjs extra',
    });
    const log = top + banner('fx', 'lint', 'x') + banner('fx', 'test:unit', 'x') + allWorkspaces({ pro: fail(['src/b.test.ts']) });
    const r = exec({ root, env: { MARK_FAIL: 'extra' }, rules: [firstRun(log, 1), { when: RERUN, output: ok(1), code: 0 }] });
    expect(r.last).toBe('VERDICT: RED (extra)');
  });
});

describe('unclassified failures are RED, never retried on a guess', () => {
  test('an unhandled error with no failed file', () => {
    const log = prefix + allWorkspaces({ core: `${ok()} Errors  1 error\n⎯⎯ Unhandled Errors ⎯⎯\nError: boom\n` });
    const r = exec({ rules: [firstRun(log, 1)] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.code).not.toBe(0);
    expect(r.records).toHaveLength(1);
  });

  test('failed files together with an unhandled error', () => {
    const log = prefix + allWorkspaces({ core: `${fail(['src/a.test.ts'])} Errors  1 error\n` });
    const r = exec({ rules: [firstRun(log, 1)] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.records).toHaveLength(1);
  });

  test('the summary counts more failed files than the log names', () => {
    const log = prefix + allWorkspaces({ core: ` FAIL  src/a.test.ts > x\n Test Files  2 failed | 3 passed (5)\n` });
    expect(exec({ rules: [firstRun(log, 1)] }).last).toBe('VERDICT: RED (test:unit, unclassified)');
  });

  test('the log names a failed file but the summary says nothing failed', () => {
    const log = prefix + allWorkspaces({ core: ` FAIL  src/a.test.ts > x\n Test Files  4 passed (4)\n` });
    expect(exec({ rules: [firstRun(log, 1)] }).last).toBe('VERDICT: RED (test:unit, unclassified)');
  });

  test('a Vitest run that died without a summary', () => {
    const log = prefix + ws('core', 'Killed\n');
    const r = exec({ rules: [firstRun(log, 137)] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.records).toHaveLength(1);
  });

  test('a clean workspace next to a crashed one is not enough to retry the failed one', () => {
    const log = prefix + ws('core', fail(['src/a.test.ts'])) + ws('pro', 'Killed\n');
    expect(exec({ rules: [firstRun(log, 1)] }).last).toBe('VERDICT: RED (test:unit, unclassified)');
  });

  test('a non-zero exit with no npm banner in the log (npm failed to start)', () => {
    const r = exec({ rules: [firstRun('sh: 1: npm: not found\n', 127)] });
    expect(r.last).toBe('VERDICT: RED (unclassified)');
    expect(r.code).not.toBe(0);
  });

  test('a non-zero exit and an empty log', () => {
    expect(exec({ rules: [firstRun('', 1)] }).last).toBe('VERDICT: RED (unclassified)');
  });

  test('an exit code that is not 0 with an all-green log is never GREEN', () => {
    const log = prefix + allWorkspaces() + scriptsPart + 'ok\n' + banner('fx', 'css', 'x');
    const r = exec({ rules: [firstRun(log, 3)], env: {} });
    expect(r.last).toMatch(/^VERDICT: RED \(/);
    expect(r.code).not.toBe(0);
  });

  test('a fixture the script cannot read: RED, never GREEN', () => {
    const root = fixture({ check: 'npm run missing-script' });
    const r = exec({ root, rules: [firstRun(top + prefix, 1)] });
    expect(r.last).toBe('VERDICT: RED (unclassified)');
  });
});

describe('workspaces without a version share the banner `> test`', () => {
  const rerunOk = [
    { when: RERUN, output: ok(1), code: 0 },
    { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
  ];

  test('one workspace times out and the other one dies before its summary: RED, never GREEN-AFTER-SERIAL', () => {
    const log = prefix + allWorkspaces({ core: fail(['src/a.test.ts']), 'react-18': 'Killed\n' });
    const r = exec({ rules: [firstRun(log, 1), ...rerunOk] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.code).not.toBe(0);
    expect(reruns(r.records)).toHaveLength(0);
  });

  test('only tests/react-18 has a file that times out: it is re-run in its own workspace', () => {
    const log = prefix + allWorkspaces({ 'react-18': fail(['src/a.test.ts']) });
    const r = exec({ rules: [firstRun(log, 1), ...rerunOk] });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (tests/react-18/src/a.test.ts)');
    expect(reruns(r.records)[0].cwd).toMatch(/tests\/react-18$/);
  });

  test('only tests/react-18 dies before its summary: RED', () => {
    const r = exec({ rules: [firstRun(prefix + allWorkspaces({ 'react-18': 'Killed\n' }), 1)] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
  });

  test('the failure of the first versionless workspace is not read from the second one', () => {
    const log = prefix + allWorkspaces({ 'pro-engine-no-core': fail(['src/b.test.ts']) });
    const r = exec({ rules: [firstRun(log, 1), ...rerunOk] });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (tests/pro-engine-no-core/src/b.test.ts)');
    expect(reruns(r.records)[0].cwd).toMatch(/tests\/pro-engine-no-core$/);
  });

  test('a workspace npm declares failed, with nothing to retry in its section, is run whole: green only if it passes', () => {
    const declared = (root) => `npm error Lifecycle script \`test\` failed with error:\nnpm error code 1\nnpm error path ${root}/tests/react-18\nnpm error workspace @fx/react-18\n`;
    const root = fixture();
    const log = prefix + allWorkspaces({ core: fail(['src/a.test.ts']) }) + declared(root);
    const green = exec({ root, rules: [firstRun(log, 1), { when: 'exec -- vitest run --no-file-parallelism', output: ok(1), code: 0 }, { when: 'exec -- vitest run', output: ok(2), code: 0 }, ...rerunOk] });
    expect(green.last).toBe('VERDICT: GREEN-AFTER-SERIAL (packages/core/src/a.test.ts)');
    expect(reruns(green.records).some((x) => x.cwd.endsWith('tests/react-18') && x.args.join(' ') === 'exec -- vitest run')).toBe(true);
    expect(green.lines).toContain('check-verdict: running again in full the step npm reported failed without a file to re-run: tests/react-18:test');
    expect(green.stdout).not.toContain('did not reach: tests/react-18:test');
    const red = exec({
      root,
      rules: [firstRun(log, 1), { when: 'exec -- vitest run --no-file-parallelism', output: ok(1), code: 0 }, { when: 'exec -- vitest run', output: fail(['src/a.test.ts']), code: 1 }, ...rerunOk],
    });
    expect(red.last).toBe('VERDICT: RED (tests/react-18/src/a.test.ts)');
  });

  test('a failed workspace npm names that has no failed file in the log is RED when nothing else explains the failure', () => {
    const root = fixture();
    const log = prefix + allWorkspaces() + scriptsPart + `npm error path ${root}/tests/react-18\n`;
    expect(exec({ root, rules: [firstRun(log, 1)] }).last).toBe('VERDICT: RED (test:unit, unclassified)');
  });

  test('a Vitest workspace npm declares failed (Lifecycle block) with a clean section and nothing else failing: RED, unclassified', () => {
    const root = fixture();
    const block = `npm error Lifecycle script \`test\` failed with error:\nnpm error code 1\nnpm error path ${root}/tests/react-18\nnpm error workspace @fx/react-18\n`;
    const r = exec({ root, rules: [firstRun(prefix + allWorkspaces() + block, 1), ...rerunOk, { when: 'exec -- vitest run', output: ok(2), code: 0 }] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.records).toHaveLength(1);
  });

  test('fewer sections than workspaces that share a banner: RED (the log cannot be matched to the plan)', () => {
    const log = prefix + ws('core', ok()) + ws('pro', ok()) + banner('@fx/react-18', 'test', 'vitest run') + fail(['src/a.test.ts']);
    expect(exec({ rules: [firstRun(log, 1)] }).last).toBe('VERDICT: RED (test:unit, unclassified)');
  });

  test('fewer sections than workspaces that share a banner, next to a file that failed in core: RED, nothing re-run', () => {
    const log = prefix + ws('core', fail(['src/a.test.ts'])) + ws('pro', ok()) + banner('@fx/react-18', 'test', 'vitest run') + ok();
    const r = exec({ rules: [firstRun(log, 1), ...rerunOk, { when: 'exec -- vitest run', output: ok(2), code: 0 }] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.code).not.toBe(0);
    expect(reruns(r.records)).toEqual([]);
    expect(r.marks).toEqual([]);
  });

  test('more sections than workspaces that share a banner (a `> test` pair printed after the last summary): RED', () => {
    const log = prefix + allWorkspaces({ core: fail(['src/a.test.ts']) }) + '> test\n> vitest run\n' + ok();
    const r = exec({ rules: [firstRun(log, 1), ...rerunOk, { when: 'exec -- vitest run', output: ok(2), code: 0 }] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(reruns(r.records)).toEqual([]);
  });

  test('a root script with the same name as the versionless workspace script: its banner comes first and is matched first', () => {
    const root = fixture({
      check: 'npm run lint && npm run test && node scripts/css-baseline.mjs',
      test: 'npm run test --workspaces --if-present && npm run legacy-demo:check',
    });
    const log = top + banner('fx', 'lint', 'x') + banner('fx', 'test', 'npm run test --workspaces') + allWorkspaces({ 'react-18': fail(['src/a.test.ts']) });
    const r = exec({ root, rules: [firstRun(log, 1), { when: RERUN, output: ok(1), code: 0 }] });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (tests/react-18/src/a.test.ts)');
    expect(reruns(r.records)).toHaveLength(1);
    expect(reruns(r.records)[0].cwd).toMatch(/tests\/react-18$/);
    expect(r.marks).toEqual(['legacy', 'css']);
  });
});

describe('npm declares a workspace script failed: only that script, never the other scripts of the workspace', () => {
  // Like the real repository: typecheck and build run in every workspace before the unit step.
  const root = fixture(
    {
      typecheck: 'npm run typecheck --workspaces --if-present && node mark.cjs typecheck-cmd',
      build: 'npm run build --workspaces --if-present',
    },
    { typecheck: 'node ../../mark.cjs ws-typecheck', build: 'node ../../mark.cjs ws-build' },
  );
  const names = ['core', 'pro', 'pro-engine-no-core', 'react-18'];
  const dirs = { core: 'packages/core', pro: 'packages/pro', 'pro-engine-no-core': 'tests/pro-engine-no-core', 'react-18': 'tests/react-18' };
  const wsBanner = (name, script) => banner(`@fx/${name}`, script, 'x');
  const lifecycle = (script, name) =>
    `npm error Lifecycle script \`${script}\` failed with error:\nnpm error code 1\nnpm error path ${root}/${dirs[name]}\nnpm error workspace @fx/${name}\nnpm error location ${root}/${dirs[name]}\nnpm error command failed\nnpm error command sh -c x\n`;
  const greenUpToUnit =
    top +
    banner('fx', 'lint', 'x') +
    banner('fx', 'typecheck', 'npm run typecheck --workspaces') +
    names.map((n) => wsBanner(n, 'typecheck')).join('') +
    banner('fx', 'build', 'npm run build --workspaces') +
    names.map((n) => wsBanner(n, 'build')).join('') +
    banner('fx', 'test:unit', 'npm run test --workspaces');
  const rules = [
    { when: RERUN, output: ok(1), code: 0 },
    { when: 'exec -- vitest run --config', output: ok(2), code: 0 },
    { when: 'exec -- vitest run', output: ok(2), code: 0 },
  ];
  const notReached = ['test:scripts', 'legacy-demo:check', 'css-baseline'].map((n) => `check-verdict: running the step the first run did not reach: ${n}`);

  test.each(['core', 'react-18'])('a file failed in %s: that file re-runs in series, typecheck and build do not run again', (name) => {
    const log = greenUpToUnit + allWorkspaces({ [name]: fail(['src/a.test.ts']) }) + lifecycle('test', name);
    const r = exec({ root, rules: [firstRun(log, 1), ...rules] });
    expect(r.last).toBe(`VERDICT: GREEN-AFTER-SERIAL (${dirs[name]}/src/a.test.ts)`);
    expect(r.code).toBe(0);
    // the failed file once, in series, in its workspace; the workspace is not run again whole
    const vitest = reruns(r.records);
    expect(vitest.map((x) => [x.args.slice(2).join(' '), x.cwd.slice(root.length + 1) || '.'])).toEqual([
      ['vitest run --no-file-parallelism src/a.test.ts', dirs[name]],
      ['vitest run --config vitest.config.mjs', '.'],
    ]);
    // typecheck and build of the workspace (and of the root) passed in the first run: they are not run again
    expect(r.marks).toEqual(['legacy', 'css']);
    // the steps the first run really did not reach still run, and only they are announced as not reached
    expect(r.lines.filter((l) => l.startsWith('check-verdict: running'))).toEqual(notReached);
    expect(r.stdout).not.toMatch(/typecheck|build/);
  });

  test('a workspace typecheck npm declares failed is RED with its name, nothing is retried', () => {
    const log =
      top +
      banner('fx', 'lint', 'x') +
      banner('fx', 'typecheck', 'npm run typecheck --workspaces') +
      names.map((n) => wsBanner(n, 'typecheck') + (n === 'core' ? 'src/a.ts(1,1): error TS2322: boom\n' : '')).join('') +
      lifecycle('typecheck', 'core');
    const r = exec({ root, rules: [firstRun(log, 2), ...rules] });
    expect(r.last).toBe('VERDICT: RED (packages/core:typecheck)');
    expect(r.code).not.toBe(0);
    expect(r.records).toHaveLength(1);
    expect(r.marks).toEqual([]);
  });

  test.each([
    ['alone', ''],
    ['after the block of another failure', 'core'],
  ])('an `npm error path` line with no `Lifecycle script` line right before it (%s): RED, nothing is retried', (_name, before) => {
    const failures = { core: fail(['src/a.test.ts']), 'react-18': fail(['src/a.test.ts']) };
    const log = greenUpToUnit + allWorkspaces(failures) + (before ? lifecycle('test', before) : '') + `npm error path ${root}/tests/react-18\n`;
    const r = exec({ root, rules: [firstRun(log, 1), ...rules] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.records).toHaveLength(1);
  });

  test('a script npm declares failed that is not in the plan: RED, nothing is retried', () => {
    const log = greenUpToUnit + allWorkspaces({ core: fail(['src/a.test.ts']) }) + lifecycle('test', 'core') + lifecycle('lint', 'core');
    const r = exec({ root, rules: [firstRun(log, 1), ...rules] });
    expect(r.last).toBe('VERDICT: RED (test:unit, unclassified)');
    expect(r.records).toHaveLength(1);
  });
});

describe('the failing step is the root Vitest step of test:scripts', () => {
  const failingRoot = prefix + allWorkspaces() + banner('fx', 'test:scripts', 'vitest run --config vitest.config.mjs') + fail(['scripts/x.test.mjs'], 2);
  const rerunRule = { when: 'exec -- vitest run --config vitest.config.mjs --no-file-parallelism scripts/x.test.mjs', output: ok(1), code: 0 };

  test('after a green re-run, legacy-demo:check and css-baseline run, in order', () => {
    const r = exec({ rules: [firstRun(failingRoot, 1), rerunRule] });
    expect(r.last).toBe('VERDICT: GREEN-AFTER-SERIAL (scripts/x.test.mjs)');
    expect(r.marks).toEqual(['legacy', 'css']);
    expect(reruns(r.records)[0].cwd).not.toMatch(/packages|tests/);
  });

  test('a red legacy-demo:check right after it is RED', () => {
    const r = exec({ rules: [firstRun(failingRoot, 1), rerunRule], env: { MARK_FAIL: 'legacy' } });
    expect(r.last).toBe('VERDICT: RED (legacy-demo:check)');
    expect(r.marks).toEqual(['legacy']);
  });

  test('a red css-baseline after a green legacy-demo:check is RED', () => {
    const r = exec({ rules: [firstRun(failingRoot, 1), rerunRule], env: { MARK_FAIL: 'css' } });
    expect(r.last).toBe('VERDICT: RED (css-baseline)');
  });
});

describe('the process of npm dies or cannot start', () => {
  test('npm killed by SIGKILL is RED, never GREEN', () => {
    const r = exec({ rules: [{ when: 'run check', selfKill: true }] });
    expect(r.last).toMatch(/^VERDICT: RED \(/);
    expect(r.code).not.toBe(0);
  });

  test('npm missing from PATH ends with a RED verdict line, not a crash', () => {
    const work = mkdtempSync(join(tmpdir(), 'check-verdict-nonpm-'));
    created.push(work);
    mkdirSync(join(work, 'bin'));
    symlinkSync(process.execPath, join(work, 'bin', 'node'));
    const result = spawnSync('/bin/bash', [script], {
      env: { PATH: `${join(work, 'bin')}:/usr/bin:/bin`, CHECK_VERDICT_ROOT: fixture(), CHECK_VERDICT_LOG_DIR: work },
      encoding: 'utf8',
    });
    expect(result.stdout.trim().split('\n').at(-1)).toBe('VERDICT: RED (unclassified)');
    expect(result.status).not.toBe(0);
  });
});

describe('the plan refuses what it cannot follow', () => {
  test('an npm run flag that is not supported', () => {
    expect(() => buildPlan(fixture({ 'test:unit': 'npm run test --workspaces --silent' }))).toThrow(/unsupported npm run flag/);
  });

  test('a workspace script that is missing without --if-present', () => {
    expect(() => buildPlan(fixture({ 'test:unit': 'npm run nothere --workspaces' }))).toThrow(/has no script nothere/);
  });

  test('a script of the root that does not exist', () => {
    expect(() => buildPlan(fixture({ 'test:unit': 'npm run nothere' }))).toThrow(/missing script nothere/);
  });

  test('a workspace script that runs npm run itself', () => {
    expect(() => buildPlan(fixture({}, { test: 'vitest run && npm run x' }))).toThrow(/nested npm run in workspace script @fx\/core:test/);
  });

  test('a Vitest command after an npm run in the same root script (its output would land in another section)', () => {
    expect(() => buildPlan(fixture({ 'test:scripts': 'npm run legacy-demo:check && vitest run --config vitest.config.mjs' }))).toThrow(
      /vitest after an npm run in script test:scripts/,
    );
  });

  test('-ws is the same as --workspaces', () => {
    const { leaves } = buildPlan(fixture({ 'test:unit': 'npm run test -ws --if-present && npm run test:scripts' }));
    expect(leaves.filter((l) => l.vitest).map((l) => l.name)).toEqual([
      'packages/core:test',
      'packages/pro:test',
      'tests/pro-engine-no-core:test',
      'tests/react-18:test',
      'test:scripts',
    ]);
  });

  test('the banners are in the order npm prints them: a root script before the scripts it runs', () => {
    const { units } = buildPlan(fixture({ typecheck: 'npm run typecheck --workspaces --if-present && tsc -p x.json' }, { typecheck: 'tsc' }));
    expect(units.slice(0, 7).map((u) => u.id)).toEqual([
      '|lint',
      '|typecheck',
      'packages/core|typecheck',
      'packages/pro|typecheck',
      'tests/pro-engine-no-core|typecheck',
      'tests/react-18|typecheck',
      '|build',
    ]);
    expect(units[1].key).toBe('|typecheck');
    expect(units[2].key).toBe('@fx/core|typecheck');
  });

  test('a plan that cannot be built is RED (unclassified), never GREEN', () => {
    const root = fixture({ 'test:unit': 'npm run test --workspaces --silent' });
    const r = exec({ root, rules: [firstRun(prefix + allWorkspaces({ core: fail(['src/a.test.ts']) }), 1)] });
    expect(r.last).toBe('VERDICT: RED (unclassified)');
  });
});

describe('the log file', () => {
  test('is the same file at every run of a checkout: nothing accumulates', () => {
    const ctx = run({ rules: [firstRun('ok\n', 0)] });
    const first = exec(null, ctx);
    const second = exec(null, ctx);
    expect(second.first).toBe(first.first);
    const top1 = readdirSync(ctx.work).filter((e) => !['bin', 'scenario.json', 'record.jsonl', 'marks', 'pids'].includes(e));
    expect(top1).toHaveLength(1);
    expect(readdirSync(join(ctx.work, top1[0]))).toEqual(['check.log']);
    // overwritten, not appended: one run of the stub, one "ok"
    expect(readFileSync(second.first.replace('check-verdict: full log in ', ''), 'utf8').match(/ok\n/g)).toHaveLength(1);
  });
});

describe('interruption', () => {
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };

  test.each([
    ['SIGTERM', false],
    ['SIGINT', false],
    ['SIGTERM', true],
    ['SIGTERM', 'grandchild'],
    ['SIGINT', 'grandchild'],
  ])('%s during the run (stub ignores SIGTERM: %s) stops the whole tree and ends RED (interrupted)', async (signal, ignoreTerm) => {
    const ctx = run({ rules: [{ when: 'run check', hang: true, ignoreTerm: ignoreTerm === true, grandchildIgnoresTerm: ignoreTerm === 'grandchild' }] });
    const child = spawn('bash', [script], { env: ctx.env, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    const pidsFile = join(ctx.work, 'pids');
    for (let i = 0; i < 100 && !existsSync(pidsFile); i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(pidsFile)).toBe(true);
    const pids = readFileSync(pidsFile, 'utf8').trim().split(' ').map(Number);
    child.kill(signal);
    const code = await exited;
    expect(code).toBe(signal === 'SIGINT' ? 130 : 143);
    expect(out.trim().split('\n').at(-1)).toBe('VERDICT: RED (interrupted)');
    await new Promise((r) => setTimeout(r, 200));
    for (const pid of pids) expect(alive(pid)).toBe(false);
    // the tree was asked to stop with SIGTERM first (SIGKILL cannot be observed, so the stub records SIGTERM)
    expect(readFileSync(join(ctx.work, 'signals'), 'utf8')).toBe('SIGTERM\n');
  }, 20000);

  test('a second, different signal does not change the exit code of the first one', async () => {
    const ctx = run({ rules: [{ when: 'run check', hang: true, ignoreTerm: true }] });
    const child = spawn('bash', [script], { env: ctx.env, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));
    const pidsFile = join(ctx.work, 'pids');
    for (let i = 0; i < 100 && !existsSync(pidsFile); i += 1) await new Promise((r) => setTimeout(r, 50));
    expect(existsSync(pidsFile)).toBe(true);
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    child.kill('SIGINT');
    expect(await exited).toBe(143);
    expect(out.trim().split('\n').at(-1)).toBe('VERDICT: RED (interrupted)');
    // one SIGTERM to the tree, not one per signal received
    expect(readFileSync(join(ctx.work, 'signals'), 'utf8')).toBe('SIGTERM\n');
  }, 20000);
});

describe('pure helpers', () => {
  test('stripAnsi removes colour codes and carriage-return progress', () => {
    expect(stripAnsi('\u001b[31mred\u001b[39m ok\r\nnext')).toBe('red ok\nnext');
    expect(stripAnsi('a\rb')).toBe('a\nb');
  });

  test('splitChain splits on && outside quotes only', () => {
    expect(splitChain('a && b "c && d" && e')).toEqual(['a', 'b "c && d"', 'e']);
    expect(splitChain('one')).toEqual(['one']);
  });

  test('commandName', () => {
    expect(commandName('node scripts/css-baseline.mjs')).toBe('css-baseline');
    expect(commandName('eslint .')).toBe('eslint');
  });

  test('parseVitest reads failed files from FAIL lines, once each, and ignores things that are not files', () => {
    const out = ` FAIL  |unit| src/a.test.tsx > one\n FAIL  src/a.test.tsx > two\n FAIL  src/b.test.ts [ src/b.test.ts ]\n FAIL  --evil\n Test Files  2 failed | 1 passed (3)\n`;
    expect(parseVitest(out)).toEqual({ hasSummary: true, failedCount: 2, failedFiles: ['src/a.test.tsx', 'src/b.test.ts'], hasErrors: false });
    expect(parseVitest('nothing').hasSummary).toBe(false);
    expect(parseVitest(' Errors  1 error\n').hasErrors).toBe(true);
  });

  test('parseSections groups the text under each npm banner by package and script', () => {
    const sections = parseSections(`> @a/b@1.2.3-beta.1 test\n> vitest run\nhello\n> root@1.0.0 lint\n> eslint .\nx\n> check\n> tsc\ny\n`);
    expect(sections.map((x) => x.key)).toEqual(['@a/b|test', 'root|lint', '|check']);
    expect(sections[0].text).toContain('hello');
    // a command with a single word is not mistaken for a banner: it is the second line of one
    expect(sections[2].text).toBe('y\n\n');
    // a lone line starting with "> " (quoted output) is plain text of the current section
    expect(parseSections('> check\n> x\n> quoted\nmore\n')[0].text).toContain('> quoted');
    // two packages without a version keep two separate sections
    expect(parseSections('> test\n> vitest run\na\n> test\n> vitest run\nb\n').map((x) => x.text)).toEqual(['a\n', 'b\n\n']);
  });

  test('buildPlan follows the real repository chain, including the workspaces', () => {
    const plan = buildPlan(join(import.meta.dirname, '..'));
    const { leaves } = plan;
    const names = leaves.map((l) => l.name);
    expect(names.slice(0, 2)).toEqual(['lint', 'lint']);
    expect(names).toContain('legacy-demo:check');
    expect(names).toContain('tests/react-18:test');
    expect(names).toContain('tests/pro-engine-no-core:test');
    expect(names.at(-1)).toBe('css-baseline');
    expect(leaves.filter((l) => l.vitest).length).toBeGreaterThanOrEqual(3);
    expect(classify('', plan)).toEqual({ kind: 'red', what: 'unclassified' });
    // the banners of the real root package (no version): a lint failure seen in a real run
    const lint = '> check\n> npm run lint && npm run typecheck\n\n> lint\n> eslint . && node scripts/svg-check.mjs\n\n1 problem\n';
    expect(classify(lint, plan)).toEqual({ kind: 'red', what: 'lint' });
  });
});
