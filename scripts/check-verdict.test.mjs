// `scripts/check-verdict.sh`: the local verdict of `npm run check`. `npm` is replaced by a stub on PATH that replays
// canned logs and exit codes and records the arguments it receives; the steps the script runs itself (the ones that
// are not Vitest) are real commands of a fixture package that write a marker file. The most important property is
// that a red run is never reported as green, so most cases check a RED outcome and what was (not) executed.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { classify, buildPlan, commandName, parseSections, parseVitest, splitChain, stripAnsi } from './check-verdict.mjs';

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
if (rule.hang) {
  const child = spawn('sleep', ['60'], { stdio: 'ignore' });
  fs.writeFileSync(process.env.STUB_PIDS, process.pid + ' ' + child.pid);
  if (rule.ignoreTerm) process.on('SIGTERM', () => {});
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
function fixture(overrides = {}) {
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
    write(`${ws}/package.json`, JSON.stringify({ name: `@fx/${ws.split('/')[1]}`, version: '1.0.0', scripts: { test: 'vitest run' } }));
    write(`${ws}/src/a.test.ts`, '');
    write(`${ws}/src/b.test.ts`, '');
  }
  return dir;
}

// The fixture root has no version, like the real monorepo root: npm then prints `> script` without name@version.
const banner = (pkg, name, cmd) => (pkg === 'fx' ? `> ${name}\n> ${cmd}\n\n` : `> ${pkg}@1.0.0 ${name}\n> ${cmd}\n\n`);
const top = banner('fx', 'check', 'npm run lint && ...');
const ok = (n = 4) => ` Test Files  ${n} passed (${n})\n      Tests  9 passed (9)\n`;
const fail = (files, passed = 3) =>
  files.map((f) => ` FAIL  ${f} > suite > does a thing\nAssertionError: x\n`).join('') +
  ` Test Files  ${files.length} failed | ${passed} passed (${files.length + passed})\n`;
const ws = (name, body) => banner(`@fx/${name}`, 'test', 'vitest run') + body;
const prefix = top + banner('fx', 'lint', 'x') + banner('fx', 'typecheck', 'x') + banner('fx', 'build', 'x') + banner('fx', 'test:unit', 'npm run test --workspaces');
const allWorkspaces = (overrides = {}) =>
  ['core', 'pro', 'react-18', 'pro-engine-no-core'].map((n) => ws(n, overrides[n] ?? ok())).join('');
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

function exec(scenario) {
  const ctx = run(scenario);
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
  ])('%s during the run (stub ignores SIGTERM: %s) stops the whole tree and ends RED (interrupted)', async (signal, ignoreTerm) => {
    const ctx = run({ rules: [{ when: 'run check', hang: true, ignoreTerm }] });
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
    expect(code).not.toBe(0);
    expect(out.trim().split('\n').at(-1)).toBe('VERDICT: RED (interrupted)');
    await new Promise((r) => setTimeout(r, 200));
    for (const pid of pids) expect(alive(pid)).toBe(false);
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
    expect([...sections.keys()]).toEqual(['@a/b|test', 'root|lint', '|check']);
    expect(sections.get('@a/b|test')).toContain('hello');
    // a command with a single word is not mistaken for a banner: it is the second line of one
    expect(sections.get('|check')).toBe('y\n\n');
    // a lone line starting with "> " (quoted output) is plain text of the current section
    expect(parseSections('> check\n> x\n> quoted\nmore\n').get('|check')).toContain('> quoted');
  });

  test('buildPlan follows the real repository chain, including the workspaces', () => {
    const { leaves } = buildPlan(join(import.meta.dirname, '..'));
    const names = leaves.map((l) => l.name);
    expect(names.slice(0, 2)).toEqual(['lint', 'lint']);
    expect(names).toContain('legacy-demo:check');
    expect(names).toContain('tests/react-18:test');
    expect(names).toContain('tests/pro-engine-no-core:test');
    expect(names.at(-1)).toBe('css-baseline');
    expect(leaves.filter((l) => l.vitest).length).toBeGreaterThanOrEqual(3);
    expect(classify('', leaves)).toEqual({ kind: 'red', what: 'unclassified' });
    // the banners of the real root package (no version): a lint failure seen in a real run
    const lint = '> check\n> npm run lint && npm run typecheck\n\n> lint\n> eslint . && node scripts/svg-check.mjs\n\n1 problem\n';
    expect(classify(lint, leaves)).toEqual({ kind: 'red', what: 'lint' });
  });
});
