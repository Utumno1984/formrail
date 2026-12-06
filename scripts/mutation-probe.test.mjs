// `scripts/mutation-probe.mjs` (#899): every fixture is a temporary git repository; the runner is overridden with a
// tiny `node <test file>` command (the test file exits non-zero when the module misbehaves), so the cases stay fast.
// The property that matters most is that the mutated file is always restored, byte for byte, and that the tree is
// left as it was: most cases check the bytes on disk and `git status --porcelain` after the run.
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, describe, expect, test } from 'vitest';
import {
  acquireLock,
  breakStaleLock,
  DEFAULT_TIMEOUT_SECONDS,
  LOCK_ATTEMPTS,
  main,
  EXIT,
  codeSpan,
  lineOf,
  MAX_TIMEOUT_SECONDS,
  mutate,
  nearestPackageDir,
  occurrences,
  probeMutation,
  recoverJournal,
  restoreFile,
  resolveRunner,
  runTest,
  sha256,
  STOP_WAIT_MS,
  statePaths,
  stopRunner,
  writeJournal,
} from './mutation-probe.mjs';

const script = join(import.meta.dirname, 'mutation-probe.mjs');
const NODE = [process.execPath];
const SLOW = 60_000;
const created = [];
const background = [];
// A background probe left running by a failed assertion is stopped here (SIGTERM: it restores and kills its runner).
afterEach(() => {
  for (const child of background.splice(0)) if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
});
afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

const MODULE = `// less-than, the engine under probe
module.exports = (a, b) => a < b;
`;
// Exits 1 when the comparison is wrong; does not check the boundary (a mutation to <= survives).
const TEST = `const lt = require('./m.cjs');
process.exit(lt(1, 2) === true && lt(3, 2) === false ? 0 : 1);
`;

/** A committed temporary git repository: `{ dir, write, read, git, status }`. */
function repo(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-'));
  created.push(dir);
  const write = (file, content) => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
  };
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  git('init', '-q');
  git('config', 'user.email', 'probe@example.invalid');
  git('config', 'user.name', 'probe');
  git('config', 'commit.gpgsign', 'false');
  write('.git/info/exclude', 'hang.marker\nhang.pid\n');
  for (const [file, content] of Object.entries({ 'package.json': '{"name":"fx","private":true}\n', 'm.cjs': MODULE, 't.cjs': TEST, ...files })) {
    write(file, content);
  }
  git('add', '-A');
  git('commit', '-qm', 'fixture');
  return {
    dir,
    write,
    read: (file) => readFileSync(join(dir, file)),
    git,
    status: () => git('status', '--porcelain', '--untracked-files=all'),
    gitPath: (p) => resolve(dir, git('rev-parse', '--git-path', p).trim()),
  };
}

const m = (find, replace, extra = {}) => ({ file: 'm.cjs', find, replace, test: 't.cjs', command: NODE, ...extra });

function probe(fx, args, options = {}) {
  const r = spawnSync(process.execPath, [script, ...args], { cwd: options.cwd ?? fx.dir, encoding: 'utf8', timeout: SLOW });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, all: r.stdout + r.stderr };
}

function probeSpec(fx, mutations, extraArgs = []) {
  writeFileSync(join(fx.dir, '..', `${fx.dir.split('/').pop()}.spec.json`), JSON.stringify(mutations));
  return probe(fx, ['--spec', join(fx.dir, '..', `${fx.dir.split('/').pop()}.spec.json`), ...extraArgs]);
}

/** Runs the probe in the background; resolves when `marker` exists in the fixture. */
function startProbe(fx, mutations, marker) {
  const specFile = join(fx.dir, '..', `${fx.dir.split('/').pop()}.spec.json`);
  writeFileSync(specFile, JSON.stringify(mutations));
  const child = spawn(process.execPath, [script, '--spec', specFile], { cwd: fx.dir, stdio: ['ignore', 'pipe', 'pipe'] });
  background.push(child);
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const exited = new Promise((done) => child.on('exit', (code, signal) => done({ code, signal, output: () => output })));
  const ready = new Promise((done, fail) => {
    const started = Date.now();
    const poll = setInterval(() => {
      if (existsSync(join(fx.dir, marker))) {
        clearInterval(poll);
        done();
      } else if (Date.now() - started > SLOW / 2) {
        clearInterval(poll);
        fail(new Error(`marker ${marker} never appeared: ${output}`));
      }
    }, 20);
  });
  return { child, exited, ready };
}

/** The state letter in /proc/<pid>/stat (R, S, Z, ...), or null when the pid is gone. */
function procState(pid) {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
  } catch {
    return null;
  }
}

/**
 * For a grandchild of the probe: once its parent is killed it is reparented to init (or a subreaper), which reaps it
 * on its own schedule, so the probe cannot wait for it. Dead means gone or a zombie (state Z), within `limitMs`.
 */
async function deadWithin(pid, limitMs) {
  const started = Date.now();
  for (;;) {
    const state = procState(pid);
    if (state === null || state === 'Z') return true;
    if (Date.now() - started > limitMs) return false;
    await new Promise((done) => setTimeout(done, 10));
  }
}

/**
 * Inserted by a mutation: the test process starts a `sleep` grandchild, writes `hang.marker` ("<leader pid> <sleep pid>")
 * and blocks (synchronously, without using the CPU). Both files are excluded from git status in every fixture.
 */
const HANG = `require('node:fs').writeFileSync(__dirname + '/hang.pid', process.pid + ' ' + require('node:child_process').spawn('sleep', ['60'], { stdio: 'ignore' }).pid); require('node:fs').renameSync(__dirname + '/hang.pid', __dirname + '/hang.marker'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000);`;
const readdirLeftovers = (dir) => readdirSync(dir).sort();
const hangPids = (fx) => fx.read('hang.marker').toString().split(' ').map(Number);

describe('pure helpers', () => {
  test('occurrences counts plain text, overlapping matches included, never as a regular expression', () => {
    expect(occurrences(Buffer.from('x.y xzy'), Buffer.from('x.y'))).toEqual({ count: 1, first: 0 });
    expect(occurrences(Buffer.from('aaa'), Buffer.from('aa'))).toEqual({ count: 2, first: 0 });
    expect(occurrences(Buffer.from('abc'), Buffer.from('d'))).toEqual({ count: 0, first: -1 });
    expect(occurrences(Buffer.from('b a(b) a(b)'), Buffer.from('a(b)'))).toEqual({ count: 2, first: 2 });
  });

  test('lineOf is 1-based and counts the newline bytes before the index', () => {
    const text = Buffer.from('one\ntwo\r\nthree');
    expect(lineOf(text, 0)).toBe(1);
    expect(lineOf(text, 3)).toBe(1);
    expect(lineOf(text, 4)).toBe(2);
    expect(lineOf(text, text.indexOf('three'))).toBe(3);
  });

  test('mutate replaces the single occurrence and keeps every other byte (CRLF, no trailing newline)', () => {
    const original = Buffer.from('a\r\nb < c\r\nend');
    expect(mutate(original, 'b < c', 'b <= c').toString()).toBe('a\r\nb <= c\r\nend');
    expect(mutate(original, '\r\nb < c', '').toString()).toBe('a\r\nend');
    expect(() => mutate(Buffer.from('aa'), 'a', 'b')).toThrow('2 occurrences');
  });

  test('codeSpan keeps a table cell on one line and escapes pipes and backticks', () => {
    expect(codeSpan('a || b')).toBe('`a \\|\\| b`');
    expect(codeSpan('x\ny\r\n')).toBe('`x\\ny\\r\\n`');
    expect(codeSpan('`t`')).toBe('`` `t` ``');
    expect(codeSpan('')).toBe('(empty)');
  });

  test('the documented default timeout is 300 seconds', () => {
    expect(DEFAULT_TIMEOUT_SECONDS).toBe(300);
    expect(readFileSync(script, 'utf8')).toContain('(default 300 seconds, `--timeout`)');
  });

  test('exit codes are the documented ones', () => {
    expect(EXIT).toEqual({ ALL_KILLED: 0, SURVIVED: 1, UNUSABLE: 2, RESTORE_FAILURE: 3 });
    const doc = readFileSync(script, 'utf8');
    for (const line of ['//   0    every valid mutation was killed', '//   1    at least one mutation SURVIVED', '//   2    unusable input', '//   3    restore failure']) {
      expect(doc).toContain(line);
    }
  });

  test('uses Node built-ins only', () => {
    const source = readFileSync(script, 'utf8');
    const specifiers = [...source.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)].map((match) => match[1]);
    expect(specifiers.length).toBeGreaterThan(0);
    for (const specifier of specifiers) expect(specifier).toMatch(/^node:/);
    expect(source).not.toMatch(/\brequire\(|import\(/);
  });
});

describe('the default runner: vitest run <file> from the nearest package.json', () => {
  test('resolveRunner uses the nearest package.json directory and appends only the relative test path', () => {
    const fx = repo({ 'packages/a/package.json': '{}', 'packages/a/src/x.test.ts': '', 'node_modules/.bin/vitest': '', 'scripts/y.test.mjs': '' });
    expect(resolveRunner(join(fx.dir, 'packages/a/src/x.test.ts'), undefined, fx.dir)).toEqual({
      cwd: join(fx.dir, 'packages/a'),
      argv: [join(fx.dir, 'node_modules/.bin/vitest'), 'run', join('src', 'x.test.ts')],
    });
    expect(resolveRunner(join(fx.dir, 'scripts/y.test.mjs'), undefined, fx.dir)).toEqual({
      cwd: fx.dir,
      argv: [join(fx.dir, 'node_modules/.bin/vitest'), 'run', join('scripts', 'y.test.mjs')],
    });
    expect(resolveRunner(join(fx.dir, 'scripts/y.test.mjs'), ['node', '--x'], fx.dir)).toEqual({ cwd: fx.dir, argv: ['node', '--x', join('scripts', 'y.test.mjs')] });
  });

  test(
    'the probe runs the vitest binary with exactly `run <file>`, from the package directory, with no other flag',
    () => {
      const record = 'vitest-calls.jsonl';
      const fake = `#!/usr/bin/env node
const fs = require('node:fs');
fs.appendFileSync(require('node:path').join(process.env.FX_ROOT, ${JSON.stringify(record)}), JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + '\\n');
process.exit(require(require('node:path').join(process.cwd(), 'src/m.cjs'))(1, 2) ? 0 : 1);
`;
      const fx = repo({ 'node_modules/.bin/vitest': fake, 'pkg/package.json': '{}', 'pkg/src/m.cjs': 'module.exports = (a, b) => a < b;\n', 'pkg/src/m.test.ts': '', '.gitignore': `node_modules\n${record}\n` });
      spawnSync('chmod', ['+x', join(fx.dir, 'node_modules/.bin/vitest')]);
      const r = spawnSync(process.execPath, [script, '--file', 'pkg/src/m.cjs', '--find', 'a < b', '--replace', 'a > b', '--test', 'pkg/src/m.test.ts'], {
        cwd: fx.dir,
        encoding: 'utf8',
        env: { ...process.env, FX_ROOT: fx.dir },
        timeout: SLOW,
      });
      expect(r.status, r.stdout + r.stderr).toBe(EXIT.ALL_KILLED);
      const calls = readFileSync(join(fx.dir, record), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      expect(calls).toEqual([
        { args: ['run', join('src', 'm.test.ts')], cwd: join(fx.dir, 'pkg') },
        { args: ['run', join('src', 'm.test.ts')], cwd: join(fx.dir, 'pkg') },
      ]);
    },
    SLOW,
  );
});

describe('verdicts and the table', () => {
  test(
    'a kill, a survivor and an equivalent comment edit: table, summary, exit 1, tree unchanged',
    () => {
      const fx = repo();
      const before = fx.status();
      const r = probeSpec(fx, [m('a < b', 'a > b', { note: 'inverted' }), m('a < b', 'a <= b'), m('less-than', 'less than')]);
      expect(r.code, r.all).toBe(EXIT.SURVIVED);
      expect(r.stdout).toContain('| file:line | mutation | test that kills it / SURVIVED |');
      expect(r.stdout).toContain('| m.cjs:2 | `a < b` → `a > b` (inverted) | killed by t.cjs (exit 1) |');
      expect(r.stdout).toContain('| m.cjs:2 | `a < b` → `a <= b` | SURVIVED |');
      expect(r.stdout).toContain('| m.cjs:1 | `less-than` → `less than` | SURVIVED |');
      expect(r.stdout).toContain('killed 1, survived 2, invalid 0');
      expect(r.stdout.trimEnd().split('\n').at(-1)).toBe('working tree: unchanged');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );

  test(
    'every valid mutation killed: exit 0',
    () => {
      const fx = repo();
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('(a, b) => a', '(a, b) => b')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toContain('killed 2, survived 0, invalid 0');
    },
    SLOW,
  );

  test(
    'a single mutation given as arguments, with a value that starts with a dash',
    () => {
      // The single-argument form has no "command": the vitest runner is replaced through a fixture node_modules/.bin.
      const fx = repo({
        'n.cjs': 'module.exports = 1 + -1;\n',
        'nt.cjs': "process.exit(require('./n.cjs') === 0 ? 0 : 1);\n",
        'node_modules/.bin/vitest': `#!/bin/sh\nexec ${process.execPath} "$2"\n`,
        '.gitignore': 'node_modules\n',
      });
      spawnSync('chmod', ['+x', join(fx.dir, 'node_modules/.bin/vitest')]);
      const before = fx.status();
      const r = probe(fx, ['--file', 'n.cjs', '--find=-1', '--replace=-2', '--test', 'nt.cjs', '--note', 'constant']);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toContain('| n.cjs:1 | `-1` → `-2` (constant) | killed by nt.cjs (exit 1) |');
      expect(fx.read('n.cjs').toString()).toBe('module.exports = 1 + -1;\n');
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );

  test(
    'a mutation that makes the module fail to parse is killed, with the runner exit code visible',
    () => {
      const fx = repo();
      const r = probeSpec(fx, [m('a < b;', 'a < b;;)(')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toMatch(/\| m\.cjs:2 \| .* \| killed by t\.cjs \(exit 1\) \|/);
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );

  test(
    'a run longer than --timeout is stopped with its process group and reported as killed (timeout)',
    async () => {
      const fx = repo();
      const r = probeSpec(fx, [m('module.exports', `${HANG}\nmodule.exports`), m('a < b', 'a > b')], ['--timeout', '1']);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toContain('| killed (timeout) by t.cjs, after 1 s |');
      expect(r.stdout).toContain('killed by t.cjs (exit 1)');
      expect(r.stdout).toContain('killed 2, survived 0, invalid 0');
      const [leader, grandchild] = hangPids(fx);
      // The leader is the probe's own child: reaped before the probe moved on, so gone from /proc, not even a zombie.
      expect(procState(leader)).toBe(null);
      expect(await deadWithin(grandchild, STOP_WAIT_MS)).toBe(true);
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );

  test(
    'find spanning several lines, with regex metacharacters, matched as plain text',
    () => {
      const source = 'const r = /a.b(c)?/;\nconst s = "aXb";\nmodule.exports = (a, b) => a < b;\n';
      const fx = repo({ 'm.cjs': source });
      const r = probeSpec(fx, [m('/a.b(c)?/;\nconst s', '/a.b(c)?/;\nlet s'), m('a.b', 'a+b'), m('(a, b) => a < b', '(a, b) => a > b')]);
      expect(r.code, r.all).toBe(EXIT.SURVIVED);
      expect(r.stdout).toContain('| m.cjs:1 | `/a.b(c)?/;\\nconst s` → `/a.b(c)?/;\\nlet s` | SURVIVED |');
      expect(r.stdout).toContain('| m.cjs:1 | `a.b` → `a+b` | SURVIVED |');
      expect(r.stdout).toContain('killed by t.cjs (exit 1)');
      expect(fx.read('m.cjs').toString()).toBe(source);
    },
    SLOW,
  );
});

describe('invalid mutations', () => {
  test(
    'each invalid mutation is reported with its reason, touches nothing, and the others still run',
    () => {
      const fx = repo({ 'm.cjs': `${MODULE}// a < b twice: a < b\n` });
      const before = fx.read('m.cjs');
      const r = probeSpec(fx, [
        m('a < b;', 'a > b;'),
        m('not there', 'x'),
        m('a < b', 'a > b'),
        m('a < b;', 'a < b;'),
        m('x', 'y', { file: 'missing.cjs' }),
        m('a < b;', 'a >= b;', { test: 'missing.test.cjs' }),
        m('aa', 'b', { file: 'aaa.txt' }),
        { ...m('a < b;', 'a <= b;'), comand: ['node'] },
      ]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toContain('| m.cjs:- | `not there` → `x` | INVALID: "find" has 0 occurrences in m.cjs, expected exactly 1 |');
      expect(r.stdout).toContain('| m.cjs:- | `a < b` → `a > b` | INVALID: "find" has 3 occurrences in m.cjs, expected exactly 1 |');
      expect(r.stdout).toContain('INVALID: "find" equals "replace"');
      expect(r.stdout).toContain('| missing.cjs:- | `x` → `y` | INVALID: file not found: missing.cjs |');
      expect(r.stdout).toContain('INVALID: test file not found: missing.test.cjs');
      expect(r.stdout).toContain('INVALID: file not found: aaa.txt');
      expect(r.stdout).toContain('INVALID: unknown key "comand"');
      expect(r.stdout).toContain('killed 1, survived 0, invalid 7');
      expect(fx.read('m.cjs').equals(before)).toBe(true);
    },
    SLOW,
  );

  test(
    'a find text that appears twice is invalid with "2 occurrences"; overlapping matches count',
    () => {
      const fx = repo({ 'aaa.txt': 'aaa\n' });
      const r = probeSpec(fx, [m('aa', 'b', { file: 'aaa.txt' }), m('a < b', 'a > b')]);
      expect(r.stdout).toContain('INVALID: "find" has 2 occurrences in aaa.txt, expected exactly 1');
      expect(r.stdout).toContain('killed 1, survived 0, invalid 1');
      expect(fx.read('aaa.txt').toString()).toBe('aaa\n');
    },
    SLOW,
  );

  test.each([
    ['an empty find', { find: '' }, '"find" is empty'],
    ['a non-string replace', { replace: 1 }, '"replace" must be a string'],
    ['an empty command', { command: [] }, '"command" must be a non-empty array of strings'],
    ['a non-string note', { note: 3 }, '"note" must be a string'],
  ])('%s is invalid', (_name, override, reason) => {
    const fx = repo();
    const r = probeSpec(fx, [{ ...m('a < b', 'a > b'), ...override }, m('a < b', 'a > b')]);
    expect(r.stdout).toContain(`INVALID: ${reason}`);
    expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
  }, SLOW);

  test('a spec entry that is not an object is invalid', () => {
    const fx = repo();
    const r = probeSpec(fx, ['x', m('a < b', 'a > b')]);
    expect(r.stdout).toContain('INVALID: a mutation must be an object');
    expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
  }, SLOW);

  test('only invalid mutations: exit 2', () => {
    const fx = repo();
    const r = probeSpec(fx, [m('nope', 'x')]);
    expect(r.code, r.all).toBe(EXIT.UNUSABLE);
    expect(r.stdout).toContain('killed 0, survived 0, invalid 1');
    expect(r.stderr).toContain('no valid mutation to run');
  }, SLOW);
});

describe('unusable input: exit 2', () => {
  test('an empty spec array', () => {
    const fx = repo();
    const r = probeSpec(fx, []);
    expect(r.code).toBe(EXIT.UNUSABLE);
    expect(r.stderr).toContain('is an empty array: nothing to probe');
  }, SLOW);

  test.each([
    ['a spec that is not an array', (fx) => ['--spec', join(fx.dir, 'package.json')], 'must be a JSON array of mutations'],
    ['a spec that does not exist', () => ['--spec', '/nonexistent/spec.json'], 'cannot read the spec'],
    ['--spec combined with --file', () => ['--spec', 'x.json', '--file', 'm.cjs'], '--spec cannot be combined with --file'],
    ['a missing argument', () => ['--file', 'm.cjs', '--find', 'a'], 'missing --replace, --test'],
    ['an unknown option', () => ['--bogus'], "Unknown option '--bogus'"],
    ['a bad timeout', () => ['--file', 'm.cjs', '--find', 'a', '--replace', 'b', '--test', 't.cjs', '--timeout', '0'], '--timeout must be a positive number of seconds'],
    ['a non-numeric timeout', () => ['--file', 'm.cjs', '--find', 'a', '--replace', 'b', '--test', 't.cjs', '--timeout', 'soon'], '--timeout must be a positive number of seconds'],
    ['a timeout that would overflow setTimeout', () => ['--file', 'm.cjs', '--find', 'a', '--replace', 'b', '--test', 't.cjs', '--timeout', '2147484'], '--timeout must be at most 2147483 seconds'],
  ])('%s', (_name, args, message) => {
    const fx = repo();
    const r = probe(fx, args(fx));
    expect(r.code, r.all).toBe(EXIT.UNUSABLE);
    expect(r.stderr).toContain(message);
    expect(fx.read('m.cjs').toString()).toBe(MODULE);
  }, SLOW);

  test('outside a git repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-nogit-'));
    created.push(dir);
    const r = spawnSync(process.execPath, [script, '--file', 'm.cjs', '--find', 'a', '--replace', 'b', '--test', 't.cjs'], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() },
    });
    expect(r.status).toBe(EXIT.UNUSABLE);
    expect(r.stderr).toContain('not inside a git repository');
  });

  test('--help prints the usage and the exit codes', () => {
    const fx = repo();
    const r = probe(fx, ['--help']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Exit codes: 0 every valid mutation killed, 1 at least one survived, 2 unusable input or red baseline, 3 restore failure.');
    expect(r.stdout).toContain('130 / 143 / 129 interrupted by SIGINT / SIGTERM / SIGHUP after restoring (3 if the restore failed).');
  });

  test(
    'an unexpected error during the run (a corrupt git index) exits 2, never 1',
    () => {
      const fx = repo();
      writeFileSync(join(fx.dir, '.git', 'index'), 'not an index');
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain('mutation-probe: unexpected error: git status failed');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );

  test(
    'an unexpected error while a mutation is still applied exits 3',
    async () => {
      const fx = repo({ 't.cjs': `if (require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b')) require('node:fs').writeFileSync(__dirname + '/m.cjs', 'saved\\n');\n${TEST}` });
      const specFile = join(fx.dir, '..', `${fx.dir.split('/').pop()}.spec.json`);
      writeFileSync(specFile, JSON.stringify([m('a < b', 'a > b')]));
      const lines = [];
      // The report of the refused restore cannot be written (a closed pipe, say): the error escapes the run.
      const err = (line) => {
        if (line.includes('RESTORE FAILED')) throw new Error('write EPIPE');
        lines.push(line);
      };
      expect(await main(['--spec', specFile], { cwd: fx.dir, io: { out: () => {}, err } })).toBe(EXIT.RESTORE_FAILURE);
      expect(lines.at(-1)).toBe(`mutation-probe: unexpected error: write EPIPE (a mutation may still be applied; journal in ${fx.gitPath('mutation-probe/journal.json')})`);
      expect(fx.read('m.cjs').toString()).toBe('saved\n');
    },
    SLOW,
  );

  test('a lock that cannot be created (the state directory is a file) exits 2, never 1', () => {
    const fx = repo();
    writeFileSync(fx.gitPath('mutation-probe'), 'not a directory');
    const r = probeSpec(fx, [m('a < b', 'a > b')]);
    expect(r.code, r.all).toBe(EXIT.UNUSABLE);
    expect(r.stderr).toContain(`mutation-probe: cannot take the lock ${join(fx.gitPath('mutation-probe'), 'lock')}:`);
    expect(fx.read('m.cjs').toString()).toBe(MODULE);
  }, SLOW);

  test(
    'a red baseline stops the probe before any mutation',
    () => {
      const fx = repo({ 't.cjs': "require('node:fs').appendFileSync(__dirname + '/runs.log', require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8') + '---\\n');\nprocess.exit(1);\n", '.gitignore': 'runs.log\n' });
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('a < b;', 'a <= b;')]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain('the baseline run of t.cjs fails (exit 1) before any mutation');
      expect(r.stderr).toContain('Nothing was mutated.');
      expect(r.stdout).not.toContain('| file:line |');
      expect(fx.read('runs.log').toString()).toBe(`${MODULE}---\n`);
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );

  test(
    'the baseline runs once per distinct test command: a red test on the same file as a green one stops the probe',
    () => {
      const record = "require('node:fs').appendFileSync(__dirname + '/runs.log', require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8') + '---\\n');\n";
      const fx = repo({ 'red.cjs': `${record}process.exit(1);\n`, '.gitignore': 'runs.log\n' });
      // The red test comes first: a baseline keyed by the mutated file would run only the last (green) test.
      const r = probeSpec(fx, [m('a < b', 'a > b', { test: 'red.cjs' }), m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain('the baseline run of red.cjs fails (exit 1) before any mutation');
      expect(r.stdout).not.toContain('| file:line |');
      expect(fx.read('runs.log').toString()).toBe(`${MODULE}---\n`);
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );

  test(
    'a baseline whose runner cannot start is red too',
    () => {
      const fx = repo();
      const r = probeSpec(fx, [m('a < b', 'a > b', { command: ['/nonexistent/runner'] })]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain('the baseline run of t.cjs fails (spawn /nonexistent/runner ENOENT)');
    },
    SLOW,
  );

  test(
    'a baseline that times out is red',
    () => {
      const fx = repo({ 't.cjs': 'setInterval(() => {}, 1000);\n' });
      const r = probeSpec(fx, [m('a < b', 'a > b')], ['--timeout', '0.5']);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain('fails (timed out after 0.5 s)');
    },
    SLOW,
  );

  test(
    'another probe running in the same worktree (live pid in the lock): exit 2, nothing touched',
    () => {
      const fx = repo();
      mkdirSync(fx.gitPath('mutation-probe'), { recursive: true });
      writeFileSync(join(fx.gitPath('mutation-probe'), 'lock'), `${process.pid}\n`);
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain(`another mutation probe is running in this worktree (pid ${process.pid})`);
      expect(existsSync(join(fx.gitPath('mutation-probe'), 'lock'))).toBe(true);
    },
    SLOW,
  );

  test(
    'a stale lock (dead pid) is taken over and released at the end',
    () => {
      const fx = repo();
      const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout;
      mkdirSync(fx.gitPath('mutation-probe'), { recursive: true });
      writeFileSync(join(fx.gitPath('mutation-probe'), 'lock'), `${dead}\n`);
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(existsSync(join(fx.gitPath('mutation-probe'), 'lock'))).toBe(false);
    },
    SLOW,
  );
});

describe('the file is always restored', () => {
  test(
    'two mutations on the same file and two on different files, in sequence',
    () => {
      const fx = repo({ 'o.cjs': 'module.exports = (x) => x + 1;\n', 'ot.cjs': "process.exit(require('./o.cjs')(1) === 2 ? 0 : 1);\n" });
      const before = fx.status();
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('x + 1', 'x - 1', { file: 'o.cjs', test: 'ot.cjs' }), m('a < b', 'a <= b'), m('x + 1', 'x + 0', { file: 'o.cjs', test: 'ot.cjs' })]);
      expect(r.code, r.all).toBe(EXIT.SURVIVED);
      expect(r.stdout).toContain('killed 3, survived 1, invalid 0');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
      expect(fx.read('o.cjs').toString()).toBe('module.exports = (x) => x + 1;\n');
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );

  test(
    'CRLF line endings and no trailing newline: the mutated content keeps every other byte and the restore is exact',
    () => {
      const source = '// crlf\r\nmodule.exports = (a, b) => a < b;\r\n// end';
      const capture = "require('node:fs').appendFileSync(__dirname + '/seen.bin', require('node:fs').readFileSync(__dirname + '/m.cjs'));\n";
      const fx = repo({ 'm.cjs': source, 't.cjs': capture + TEST, '.gitattributes': '* -text\n', '.gitignore': 'seen.bin\n' });
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(fx.read('seen.bin').toString()).toBe(source + source.replace('a < b', 'a > b'));
      expect(fx.read('m.cjs').equals(Buffer.from(source))).toBe(true);
    },
    SLOW,
  );

  test(
    'a working tree already dirty at start is left identical',
    () => {
      const fx = repo();
      fx.write('m.cjs', `${MODULE}// uncommitted work\n`);
      fx.write('untracked.txt', 'draft\n');
      const before = fx.status();
      expect(before).toContain(' M m.cjs');
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('// uncommitted work', '// edited')]);
      expect(r.code, r.all).toBe(EXIT.SURVIVED);
      expect(r.stdout).toContain('working tree: unchanged');
      expect(fx.read('m.cjs').toString()).toBe(`${MODULE}// uncommitted work\n`);
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );

  test(
    'a test run that leaves a stray file: reported, exit 3',
    () => {
      const fx = repo({ 't.cjs': `if (require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b')) require('node:fs').writeFileSync(__dirname + '/stray.txt', 'x');\n${TEST}` });
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
      expect(r.stderr).toContain('git status: new line "?? stray.txt"');
      expect(r.stdout).toContain('working tree: CHANGED');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );

  test(
    'a test run that edits another touched file: reported, exit 3',
    () => {
      const fx = repo({
        'o.cjs': 'module.exports = 1;\n',
        't.cjs': `if (require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b')) require('node:fs').writeFileSync(__dirname + '/o.cjs', 'module.exports = 2;\\n');\n${TEST}`,
        'ot.cjs': 'process.exit(0);\n',
      });
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('= 1', '= 3', { file: 'o.cjs', test: 'ot.cjs' })]);
      expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
      expect(r.stderr).toContain('RESTORE FAILED on o.cjs:1: o.cjs changed during the run: stopped before mutating it');
      expect(r.stderr).toContain('o.cjs differs from its content at start');
    },
    SLOW,
  );

  test(
    'a file saved by another process during the run is not overwritten: exit 3, journal and original kept',
    () => {
      const saved = 'saved by another process during the run\n';
      const fx = repo({ 't.cjs': `if (require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b')) require('node:fs').writeFileSync(__dirname + '/m.cjs', ${JSON.stringify(saved)});\n${TEST}` });
      const paths = statePaths(fx.gitPath('mutation-probe'));
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('a < b;', 'a <= b;')]);
      expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
      expect(r.stderr).toContain(`RESTORE FAILED on m.cjs:2: ${join(fx.dir, 'm.cjs')} was changed during the run (it is neither the original nor the mutated content): not overwritten.`);
      expect(r.stderr).toContain(`The original bytes are in ${paths.original}`);
      expect(r.stdout).toContain('working tree: CHANGED');
      expect(r.stdout).not.toContain('working tree: unchanged');
      expect(fx.read('m.cjs').toString()).toBe(saved);
      expect(existsSync(paths.journal)).toBe(true);
      expect(readFileSync(paths.original, 'utf8')).toBe(MODULE);
      expect(existsSync(paths.lock)).toBe(false);
    },
    SLOW,
  );

  test(
    'SIGINT after another process saved the mutated file: not overwritten, exit 3, journal kept',
    async () => {
      const fx = repo();
      const paths = statePaths(fx.gitPath('mutation-probe'));
      const run = startProbe(fx, [m('module.exports', `${HANG}\nmodule.exports`)], 'hang.marker');
      await run.ready;
      fx.write('m.cjs', 'saved during the run\n');
      run.child.kill('SIGINT');
      const end = await run.exited;
      expect(end.code, end.output()).toBe(EXIT.RESTORE_FAILURE);
      expect(end.output()).toContain('interrupted by SIGINT; RESTORE FAILED:');
      expect(end.output()).toContain('was changed during the run (it is neither the original nor the mutated content): not overwritten');
      expect(end.output()).not.toContain('working tree: unchanged');
      expect(fx.read('m.cjs').toString()).toBe('saved during the run\n');
      expect(existsSync(paths.journal)).toBe(true);
      expect(readFileSync(paths.original, 'utf8')).toBe(MODULE);
    },
    SLOW,
  );

  test('probeMutation: a file deleted during the run is not recreated, a file already back to the original is left as it is', async () => {
    const fx = repo();
    const file = join(fx.dir, 'm.cjs');
    const paths = statePaths(fx.gitPath('mutation-probe'));
    const ctx = { repoRoot: fx.dir, paths, active: null, track: {}, timeoutMs: 1000, startHashes: new Map([[file, sha256(Buffer.from(MODULE))]]) };
    const result = { code: 1, signal: null, timedOut: false, output: '' };
    const putBack = async () => (writeFileSync(file, MODULE), result);
    expect(await probeMutation({ file, find: 'a < b', replace: 'a > b', runner: {} }, ctx, putBack)).toBe(result);
    expect(existsSync(paths.journal)).toBe(false);
    expect(ctx.active).toBe(null);
    const remove = async () => (rmSync(file), result);
    await expect(probeMutation({ file, find: 'a < b', replace: 'a > b', runner: {} }, ctx, remove)).rejects.toThrow('not overwritten');
    expect(existsSync(file)).toBe(false);
    expect(existsSync(paths.journal)).toBe(true);
  });

  test(
    'a dirty file changed again by the run keeps the same git status line: the hash comparison reports it, exit 3',
    () => {
      const fx = repo({
        'o.cjs': 'module.exports = 1;\n',
        'ot.cjs': `if (require('node:fs').readFileSync(__dirname + '/o.cjs', 'utf8').includes('= 3')) require('node:fs').appendFileSync(__dirname + '/m.cjs', '// again\\n');\nprocess.exit(require('./o.cjs') === 1 ? 0 : 1);\n`,
      });
      fx.write('m.cjs', `${MODULE}// uncommitted\n`);
      const before = fx.status();
      const r = probeSpec(fx, [m('a < b', 'a > b'), m('= 1', '= 3', { file: 'o.cjs', test: 'ot.cjs' })]);
      expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
      expect(fx.status()).toBe(before);
      expect(r.stderr).toContain('m.cjs differs from its content at start');
      expect(r.stderr).not.toContain('git status:');
      expect(r.stdout).toContain('killed 2, survived 0, invalid 0');
      expect(r.stdout.trimEnd().split('\n').at(-1)).toBe('working tree: CHANGED');
    },
    SLOW,
  );

  test('probeMutation restores the file when the runner throws, and removes the journal', async () => {
    const fx = repo();
    const file = join(fx.dir, 'm.cjs');
    const paths = statePaths(fx.gitPath('mutation-probe'));
    const ctx = { repoRoot: fx.dir, paths, active: null, track: {}, timeoutMs: 1000, startHashes: new Map([[file, sha256(Buffer.from(MODULE))]]) };
    let seen;
    const throwing = async () => {
      seen = readFileSync(file, 'utf8');
      expect(existsSync(paths.journal)).toBe(true);
      throw new Error('boom inside the probe');
    };
    await expect(probeMutation({ file, find: 'a < b', replace: 'a > b', runner: {} }, ctx, throwing)).rejects.toThrow('boom inside the probe');
    expect(seen).toBe(MODULE.replace('a < b', 'a > b'));
    expect(fx.read('m.cjs').toString()).toBe(MODULE);
    expect(existsSync(paths.journal)).toBe(false);
    expect(existsSync(paths.original)).toBe(false);
    expect(ctx.active).toBe(null);
  });

  test('probeMutation restores the file after a pass and after a fail', async () => {
    const fx = repo();
    const file = join(fx.dir, 'm.cjs');
    const paths = statePaths(fx.gitPath('mutation-probe'));
    const ctx = { repoRoot: fx.dir, paths, active: null, track: {}, timeoutMs: 1000, startHashes: new Map([[file, sha256(Buffer.from(MODULE))]]) };
    for (const code of [0, 1]) {
      const result = await probeMutation({ file, find: 'a < b', replace: 'a > b', runner: {} }, ctx, async () => ({ code, signal: null, timedOut: false, output: '' }));
      expect(result.code).toBe(code);
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
      expect(existsSync(paths.journal)).toBe(false);
    }
  });

  test.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ])(
    '%s during a mutation: the file is restored, the test process group is killed, exit %i',
    async (signal, code) => {
      const fx = repo();
      const before = fx.status();
      const run = startProbe(fx, [m('a < b', 'a > b'), m('module.exports', `${HANG}\nmodule.exports`), m('a < b;', 'a <= b;')], 'hang.marker');
      await run.ready;
      expect(fx.read('m.cjs').toString()).toContain('Atomics.wait');
      run.child.kill(signal);
      const end = await run.exited;
      expect(end.code, end.output()).toBe(code);
      expect(end.output()).toContain(`interrupted by ${signal}; the mutated file was restored`);
      expect(end.output()).toContain('working tree: unchanged');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
      expect(existsSync(fx.gitPath('mutation-probe/journal.json'))).toBe(false);
      expect(existsSync(fx.gitPath('mutation-probe/lock'))).toBe(false);
      const [leader, grandchild] = hangPids(fx);
      // The probe exits only after reaping its runner: the leader is gone from /proc, not left as a zombie.
      expect(procState(leader)).toBe(null);
      expect(await deadWithin(grandchild, STOP_WAIT_MS)).toBe(true);
      expect(end.output()).not.toContain('| file:line |');
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );
});

describe('cases found by probing the probe', () => {
  test('the largest accepted --timeout still fits setTimeout, and is accepted', () => {
    expect(MAX_TIMEOUT_SECONDS * 1000).toBeLessThanOrEqual(2 ** 31 - 1);
    expect((MAX_TIMEOUT_SECONDS + 1) * 1000).toBeGreaterThan(2 ** 31 - 1);
    const fx = repo();
    const r = probeSpec(fx, [m('a < b', 'a > b')], ['--timeout', String(MAX_TIMEOUT_SECONDS)]);
    expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
    expect(r.stdout).toContain('| killed by t.cjs (exit 1) |');
  }, SLOW);

  test('nearestPackageDir falls back when there is no package.json up to the filesystem root', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-nopkg-'));
    created.push(dir);
    expect(existsSync(join(tmpdir(), 'package.json'))).toBe(false);
    expect(existsSync('/package.json')).toBe(false);
    expect(nearestPackageDir(join(dir), 'FALLBACK')).toBe('FALLBACK');
  });

  test(
    'no vitest binary for the default runner: the mutation is invalid',
    () => {
      const fx = repo();
      const r = probeSpec(fx, [{ file: 'm.cjs', find: 'a < b', replace: 'a > b', test: 't.cjs' }]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stdout).toContain(`INVALID: no node_modules/.bin/vitest found from ${fx.dir}`);
    },
    SLOW,
  );

  test.each([
    ['an array entry', [], 'a mutation must be an object'],
    ['a directory as the file', { ...m('a', 'b'), file: 'sub' }, 'file not found: sub'],
    ['a directory as the test file', { ...m('a < b', 'a > b'), test: 'sub' }, 'test file not found: sub'],
    ['a command with a non-string entry', { ...m('a < b', 'a > b'), command: ['node', 1] }, '"command" must be a non-empty array of strings'],
  ])('%s is invalid', (_name, entry, reason) => {
    const fx = repo({ 'sub/keep.txt': '' });
    const r = probeSpec(fx, [entry, m('a < b', 'a > b')]);
    expect(r.stdout).toContain(`INVALID: ${reason} |`);
    expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
  }, SLOW);

  test('one missing option is named', () => {
    const fx = repo();
    const r = probe(fx, ['--file', 'm.cjs', '--find', 'a', '--replace', 'b']);
    expect(r.code).toBe(EXIT.UNUSABLE);
    expect(r.stderr).toContain('missing --test (or use --spec)');
  }, SLOW);

  test(
    'a process left by a test run that exited normally is killed with its group',
    async () => {
      const spawner = `if (require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b')) {
  const child = require('node:child_process').spawn('sleep', ['60'], { stdio: 'ignore' });
  require('node:fs').writeFileSync(__dirname + '/hang.marker', String(child.pid));
  child.unref();
  process.exit(1);
}
process.exit(0);
`;
      const fx = repo({ 't.cjs': spawner });
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      const pid = Number(fx.read('hang.marker').toString());
      expect(pid).toBeGreaterThan(0);
      expect(await deadWithin(pid, STOP_WAIT_MS)).toBe(true);
    },
    SLOW,
  );

  test(
    'a test process killed by a signal is reported with the signal',
    () => {
      const fx = repo();
      const r = probeSpec(fx, [m('module.exports', "process.kill(process.pid, 'SIGKILL');\nmodule.exports")]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toContain('| killed by t.cjs (signal SIGKILL) |');
    },
    SLOW,
  );

  test(
    'a lock held by a pid that cannot be signalled (EPERM) counts as a live probe',
    () => {
      const fx = repo();
      mkdirSync(fx.gitPath('mutation-probe'), { recursive: true });
      writeFileSync(join(fx.gitPath('mutation-probe'), 'lock'), '1\n');
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.UNUSABLE);
      expect(r.stderr).toContain('another mutation probe is running in this worktree (pid 1)');
    },
    SLOW,
  );

  test(
    'a status line that disappears during the run is reported, exit 3',
    () => {
      const fx = repo({ 't.cjs': `if (require('node:fs').readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b')) require('node:fs').rmSync(__dirname + '/gone.txt', { force: true });\n${TEST}` });
      fx.write('gone.txt', 'untracked\n');
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
      expect(r.stderr).toContain('git status: missing line "?? gone.txt"');
      expect(r.stdout).toContain('working tree: CHANGED');
    },
    SLOW,
  );

  test(
    'SIGINT during the baseline: nothing was mutated, the runner group is killed, exit 130',
    async () => {
      const fx = repo({ 't.cjs': `${HANG}\n` });
      const before = fx.status();
      const run = startProbe(fx, [m('a < b', 'a > b')], 'hang.marker');
      await run.ready;
      run.child.kill('SIGINT');
      const end = await run.exited;
      expect(end.code, end.output()).toBe(130);
      expect(end.output()).toContain('interrupted by SIGINT; no mutation was applied');
      expect(end.output()).toContain('working tree: unchanged');
      const [leader, grandchild] = hangPids(fx);
      // The probe exits only after reaping its runner: the leader is gone from /proc, not left as a zombie.
      expect(procState(leader)).toBe(null);
      expect(await deadWithin(grandchild, STOP_WAIT_MS)).toBe(true);
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );

  test(
    'SIGINT after the test run changed the tree: restored, the change reported, exit 3',
    async () => {
      const fx = repo();
      const run = startProbe(fx, [m('module.exports', `require('node:fs').writeFileSync(__dirname + '/stray.txt', 'x');\n${HANG}\nmodule.exports`)], 'hang.marker');
      await run.ready;
      run.child.kill('SIGINT');
      const end = await run.exited;
      expect(end.code, end.output()).toBe(EXIT.RESTORE_FAILURE);
      expect(end.output()).toContain('interrupted by SIGINT; the mutated file was restored');
      expect(end.output()).toContain('git status: new line "?? stray.txt"');
      expect(end.output()).toContain('working tree: CHANGED');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
    },
    SLOW,
  );
});

describe('the journal of a run killed with SIGKILL', () => {
  test(
    'the next run restores the file from the journal first, says so, then proceeds; the tree ends unchanged',
    async () => {
      const fx = repo();
      const before = fx.status();
      const run = startProbe(fx, [m('module.exports', `${HANG}\nmodule.exports`)], 'hang.marker');
      await run.ready;
      run.child.kill('SIGKILL');
      await run.exited;
      // The killed probe could not stop its test process group (the leader is the node running t.cjs): do it here.
      const [leader] = hangPids(fx);
      process.kill(-leader, 'SIGKILL');
      expect(fx.read('m.cjs').toString()).not.toBe(MODULE);
      expect(existsSync(fx.gitPath('mutation-probe/journal.json'))).toBe(true);
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(r.stderr.split('\n')[0]).toBe(`mutation-probe: restored ${join(fx.dir, 'm.cjs')} from the journal of an interrupted run (pid ${run.child.pid})`);
      expect(r.stdout).toContain('working tree: unchanged');
      expect(fx.read('m.cjs').toString()).toBe(MODULE);
      expect(existsSync(fx.gitPath('mutation-probe/journal.json'))).toBe(false);
      expect(existsSync(fx.gitPath('mutation-probe/original'))).toBe(false);
      expect(fx.status()).toBe(before);
    },
    SLOW,
  );

  test('a journal pointing to a file changed since: reported, not overwritten, journal kept, exit 3', () => {
    const fx = repo();
    const file = join(fx.dir, 'm.cjs');
    const paths = statePaths(fx.gitPath('mutation-probe'));
    writeJournal(paths, file, Buffer.from(MODULE), Buffer.from(MODULE.replace('a < b', 'a > b')));
    fx.write('m.cjs', 'edited by hand since\n');
    const r = probeSpec(fx, [m('edited', 'x')]);
    expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
    expect(r.stderr).toContain(`${file} was changed since the mutation (it is neither the original nor the mutated content): not overwritten`);
    expect(r.stderr).toContain(`The original bytes are in ${paths.original}`);
    expect(fx.read('m.cjs').toString()).toBe('edited by hand since\n');
    expect(existsSync(paths.journal)).toBe(true);
    expect(readFileSync(paths.original, 'utf8')).toBe(MODULE);
  }, SLOW);

  test('a journal whose file is still the original (killed before the mutation was written) is removed', () => {
    const fx = repo();
    const paths = statePaths(fx.gitPath('mutation-probe'));
    writeJournal(paths, join(fx.dir, 'm.cjs'), Buffer.from(MODULE), Buffer.from('mutated'));
    expect(recoverJournal(paths).status).toBe('intact');
    expect(existsSync(paths.journal)).toBe(false);
    expect(existsSync(paths.original)).toBe(false);
    expect(fx.read('m.cjs').toString()).toBe(MODULE);
    // The probe says so on stderr before anything else, then proceeds.
    writeJournal(paths, join(fx.dir, 'm.cjs'), Buffer.from(MODULE), Buffer.from('mutated'));
    const r = probeSpec(fx, [m('a < b', 'a > b')]);
    expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
    expect(r.stderr.split('\n')[0]).toBe(`mutation-probe: journal of an interrupted run found: ${join(fx.dir, 'm.cjs')} was already intact, journal removed`);
    expect(existsSync(paths.journal)).toBe(false);
  }, SLOW);

  test('a journal whose file was deleted after the crash: reported, not recreated, journal kept, exit 3', () => {
    const fx = repo({ 'o.cjs': 'module.exports = 1;\n' });
    const file = join(fx.dir, 'm.cjs');
    const paths = statePaths(fx.gitPath('mutation-probe'));
    writeJournal(paths, file, Buffer.from(MODULE), Buffer.from(MODULE.replace('a < b', 'a > b')));
    rmSync(file);
    const r = probeSpec(fx, [m('= 1', '= 2', { file: 'o.cjs' })]);
    expect(r.code, r.all).toBe(EXIT.RESTORE_FAILURE);
    expect(r.stderr).toContain(`${file} was changed since the mutation (it is neither the original nor the mutated content): not overwritten`);
    expect(existsSync(file)).toBe(false);
    expect(existsSync(paths.journal)).toBe(true);
    expect(readFileSync(paths.original, 'utf8')).toBe(MODULE);
    expect(fx.read('o.cjs').toString()).toBe('module.exports = 1;\n');
  }, SLOW);

  test('a journal whose original copy does not match its hash is refused', () => {
    const fx = repo();
    const paths = statePaths(fx.gitPath('mutation-probe'));
    const mutated = Buffer.from(MODULE.replace('a < b', 'a > b'));
    writeJournal(paths, join(fx.dir, 'm.cjs'), Buffer.from(MODULE), mutated);
    writeFileSync(join(fx.dir, 'm.cjs'), mutated);
    writeFileSync(paths.original, 'corrupted');
    expect(recoverJournal(paths)).toMatchObject({ status: 'refused' });
    expect(fx.read('m.cjs').equals(mutated)).toBe(true);
    expect(existsSync(paths.journal)).toBe(true);
  });

  test('an unreadable journal is refused', () => {
    const fx = repo();
    const paths = statePaths(fx.gitPath('mutation-probe'));
    mkdirSync(paths.dir, { recursive: true });
    writeFileSync(paths.journal, '{ not json');
    expect(recoverJournal(paths)).toMatchObject({ status: 'refused' });
    expect(existsSync(paths.journal)).toBe(true);
  });

  test(
    'stopRunner calls back as soon as the killed runner has exited and was reaped, at once when it already exited',
    async () => {
      const fx = repo({ 't.cjs': `${HANG}\n` });
      const track = {};
      const result = runTest({ argv: [process.execPath, 't.cjs'], cwd: fx.dir }, SLOW, track);
      await new Promise((done) => {
        const poll = setInterval(() => existsSync(join(fx.dir, 'hang.marker')) && (clearInterval(poll), done()), 20);
      });
      const [leader, grandchild] = hangPids(fx);
      const child = track.child;
      // A limit longer than the test: a stopRunner that only called back on the limit would time the test out.
      const stateAtCallback = await new Promise((done) => stopRunner(child, 10 * SLOW, () => done(procState(leader))));
      expect(stateAtCallback).toBe(null);
      expect(await result).toMatchObject({ code: null, signal: 'SIGKILL' });
      expect(await deadWithin(grandchild, STOP_WAIT_MS)).toBe(true);
      let calls = 0;
      stopRunner(child, 10 * SLOW, () => (calls += 1));
      expect(calls).toBe(1);
    },
    SLOW,
  );

  test('stopRunner calls back at once with no runner, and once after the limit when the exit never comes', async () => {
    let calls = 0;
    stopRunner(undefined, STOP_WAIT_MS, () => (calls += 1));
    expect(calls).toBe(1);
    const exitedNormally = Object.assign(new EventEmitter(), { exitCode: 0, signalCode: null, pid: undefined });
    stopRunner(exitedNormally, 10 * SLOW, () => (calls += 1));
    expect(calls).toBe(2);
    // The limit leaves a killed runner time to exit and be reaped, even on a loaded machine.
    expect(STOP_WAIT_MS).toBeGreaterThanOrEqual(1000);
    const silent = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, pid: undefined });
    let late = 0;
    await new Promise((done) => stopRunner(silent, 50, () => ((late += 1), done())));
    expect(late).toBe(1);
    silent.emit('exit', 0, null);
    expect(late).toBe(1);
  });

  test('no journal: nothing to recover', () => {
    const fx = repo();
    expect(recoverJournal(statePaths(fx.gitPath('mutation-probe')))).toEqual({ status: 'none' });
  });

  test('a successful restore from the journal removes the journal and the original copy at once', () => {
    const fx = repo();
    const file = join(fx.dir, 'm.cjs');
    const paths = statePaths(fx.gitPath('mutation-probe'));
    const mutated = Buffer.from(MODULE.replace('a < b', 'a > b'));
    writeJournal(paths, file, Buffer.from(MODULE), mutated);
    writeFileSync(file, mutated);
    expect(recoverJournal(paths)).toMatchObject({ status: 'restored' });
    expect(fx.read('m.cjs').toString()).toBe(MODULE);
    expect(existsSync(paths.journal)).toBe(false);
    expect(existsSync(paths.original)).toBe(false);
  });

  test('restoreFile fails loudly when the bytes read back differ from the original', () => {
    expect(() => restoreFile('/dev/null', Buffer.from('original'))).toThrow('still differs from its original after the restore');
  });

  test.each(['0', '-1', 'garbage'])(
    'a lock holding "%s" instead of a pid is stale: taken over',
    (content) => {
      const fx = repo();
      mkdirSync(fx.gitPath('mutation-probe'), { recursive: true });
      writeFileSync(join(fx.gitPath('mutation-probe'), 'lock'), `${content}\n`);
      const r = probeSpec(fx, [m('a < b', 'a > b')]);
      expect(r.code, r.all).toBe(EXIT.ALL_KILLED);
      expect(existsSync(join(fx.gitPath('mutation-probe'), 'lock'))).toBe(false);
    },
    SLOW,
  );

  test(
    'the journal lives under the git directory of the worktree it runs in',
    () => {
      const fx = repo({
        'wt.cjs': "const fs = require('node:fs');\nconst mutated = fs.readFileSync(__dirname + '/m.cjs', 'utf8').includes('a > b');\nprocess.exit(mutated && fs.existsSync(process.env.JOURNAL) && !fs.existsSync(process.env.MAIN_JOURNAL) ? 1 : 0);\n",
      });
      const worktree = `${fx.dir}-wt`;
      created.push(worktree);
      fx.git('worktree', 'add', '-q', worktree);
      const own = resolve(worktree, spawnSync('git', ['rev-parse', '--git-path', 'mutation-probe'], { cwd: worktree, encoding: 'utf8' }).stdout.trim());
      expect(own).toContain(join('.git', 'worktrees'));
      const specFile = `${worktree}.spec.json`;
      created.push(specFile);
      writeFileSync(specFile, JSON.stringify([m('a < b', 'a > b', { test: 'wt.cjs' })]));
      const r = spawnSync(process.execPath, [script, '--spec', specFile], {
        cwd: worktree,
        encoding: 'utf8',
        timeout: SLOW,
        env: { ...process.env, JOURNAL: join(own, 'journal.json'), MAIN_JOURNAL: fx.gitPath('mutation-probe/journal.json') },
      });
      // Killed only if, while the mutation was applied, the journal was under the worktree's own git directory.
      expect(r.status, r.stdout + r.stderr).toBe(EXIT.ALL_KILLED);
      expect(r.stdout).toContain('| m.cjs:2 | `a < b` → `a > b` | killed by wt.cjs (exit 1) |');
      expect(existsSync(join(own, 'journal.json'))).toBe(false);
    },
    SLOW,
  );
});

// A child that takes the lock of `dir` when its stdin says "go". `stale`: one attempt, then it holds the lock until its
// stdin ends. `churn`: <iterations> take/release cycles; inside each it creates `inside` exclusively, so two holders at
// once show up as OVERLAP.
const LOCK_CHILD = `import { acquireLock, releaseLock, statePaths } from ${JSON.stringify(pathToFileURL(script).href)};
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [dir, mode, iterations] = process.argv.slice(2);
const paths = statePaths(dir);
const busy = 'another mutation probe is running in this worktree';
process.stdin.once('data', () => {
  if (mode === 'stale') {
    const error = acquireLock(paths);
    process.stdout.write((error === null ? 'HELD' : 'NO ' + error) + '\\n');
    return;
  }
  let held = 0;
  const problems = [];
  for (let i = 0; i < Number(iterations); i += 1) {
    const error = acquireLock(paths);
    if (error !== null) {
      if (!error.startsWith(busy)) problems.push(error);
      continue;
    }
    held += 1;
    try {
      writeFileSync(join(dir, 'inside'), String(process.pid), { flag: 'wx' });
    } catch {
      problems.push('OVERLAP');
    }
    rmSync(join(dir, 'inside'), { force: true });
    releaseLock(paths);
  }
  process.stdout.write('DONE ' + held + ' ' + JSON.stringify(problems) + '\\n');
});
process.stdin.on('end', () => process.exit(0));
process.stdout.write('ready\\n');
`;

/** Starts `n` lock children on `dir`, releases them together, returns their result lines and exit codes. */
async function contend(childFile, dir, n, mode, iterations = 0) {
  const children = Array.from({ length: n }, () => spawn(process.execPath, [childFile, dir, mode, String(iterations)], { stdio: ['pipe', 'pipe', 'pipe'] }));
  const texts = children.map(() => '');
  const exits = children.map(
    (child, i) =>
      new Promise((done) => {
        background.push(child);
        child.stdin.on('error', () => {});
        child.stdout.on('data', (d) => (texts[i] += d));
        child.stderr.on('data', (d) => (texts[i] += d));
        child.on('exit', (code) => done(code));
      }),
  );
  const linesAtLeast = (count) =>
    new Promise((done, fail) => {
      const started = Date.now();
      const poll = setInterval(() => {
        if (texts.every((t) => t.split('\n').length > count)) {
          clearInterval(poll);
          done();
        } else if (Date.now() - started > SLOW / 2) {
          clearInterval(poll);
          fail(new Error(`lock children never wrote ${count} lines: ${JSON.stringify(texts)}`));
        }
      }, 5);
    });
  await linesAtLeast(1);
  for (const child of children) child.stdin.write('go\n');
  await linesAtLeast(2);
  for (const child of children) child.stdin.end();
  return { codes: await Promise.all(exits), results: texts.map((t) => t.split('\n')[1]), texts };
}

describe('the per-worktree lock under concurrent starts', () => {
  const N = 6;
  const STALE_ROUNDS = 25;

  test(
    `${N} probes started together on a stale lock: exactly one holds it, the others are told a probe is running (${STALE_ROUNDS} rounds)`,
    async () => {
      const base = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
      created.push(base);
      const childFile = join(base, 'child.mjs');
      writeFileSync(childFile, LOCK_CHILD);
      const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
      const holders = [];
      for (let round = 0; round < STALE_ROUNDS; round += 1) {
        const dir = join(base, `round-${round}`);
        mkdirSync(dir);
        writeFileSync(statePaths(dir).lock, `${dead}\n`);
        const { codes, results, texts } = await contend(childFile, dir, N, 'stale');
        expect(codes, JSON.stringify(texts)).toEqual(Array(N).fill(0));
        holders.push(results.filter((line) => line === 'HELD').length);
        for (const line of results.filter((l) => l !== 'HELD')) expect(line).toMatch(/^NO another mutation probe is running in this worktree \(pid \d+\)/);
      }
      expect(holders).toEqual(Array(STALE_ROUNDS).fill(1));
    },
    4 * SLOW,
  );

  test(
    `${N} probes taking and releasing the lock in a loop: never two holders at once, never a crash`,
    async () => {
      const base = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
      created.push(base);
      const childFile = join(base, 'child.mjs');
      writeFileSync(childFile, LOCK_CHILD);
      const { codes, results, texts } = await contend(childFile, base, N, 'churn', 300);
      expect(codes, JSON.stringify(texts)).toEqual(Array(N).fill(0));
      for (const line of results) expect(line).toMatch(/^DONE \d+ \[\]$/);
      expect(results.reduce((sum, line) => sum + Number(line.split(' ')[1]), 0)).toBeGreaterThan(0);
      expect(existsSync(statePaths(base).lock)).toBe(false);
      expect(readdirLeftovers(base)).toEqual(['child.mjs']);
    },
    2 * SLOW,
  );

  test('acquireLock leaves no temporary file, and reports a takeover interrupted by a dead process', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
    created.push(dir);
    const paths = statePaths(dir);
    const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
    writeFileSync(paths.lock, `${dead}\n`);
    writeFileSync(`${paths.lock}.break`, `${dead}\n`);
    expect(acquireLock(paths)).toBe(`a takeover of a stale lock was interrupted (pid ${dead}); if no mutation probe is running in this worktree, delete ${paths.lock}.break and ${paths.lock}`);
    expect(readFileSync(paths.lock, 'utf8')).toBe(`${dead}\n`);
    rmSync(`${paths.lock}.break`);
    expect(acquireLock(paths)).toBe(null);
    expect(readFileSync(paths.lock, 'utf8')).toBe(`${process.pid}\n`);
    expect(readdirLeftovers(dir)).toEqual(['lock']);
  });
  test('a lock that cannot be read (it vanishes at every attempt) is retried a bounded number of times, never taken', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
    created.push(dir);
    const paths = statePaths(dir);
    // A dangling symlink: link() sees it (EEXIST), reading it gives ENOENT, like a lock released between the two.
    symlinkSync(join(dir, 'nowhere'), paths.lock);
    expect(acquireLock(paths)).toBe(`cannot take the lock ${paths.lock} after ${LOCK_ATTEMPTS} attempts`);
    expect(lstatSync(paths.lock).isSymbolicLink()).toBe(true);
    expect(readdirLeftovers(dir)).toEqual(['lock']);
  });

  test('under the break lock, a lock that is not there when read again is not removed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
    created.push(dir);
    const paths = statePaths(dir);
    const mine = join(dir, 'mine.tmp');
    writeFileSync(mine, `${process.pid}\n`);
    // Stands for a lock linked by another start right after the read: whatever is there then is not touched.
    symlinkSync(join(dir, 'nowhere'), paths.lock);
    expect(breakStaleLock(paths, mine)).toBe(true);
    expect(lstatSync(paths.lock).isSymbolicLink()).toBe(true);
    expect(existsSync(`${paths.lock}.break`)).toBe(false);
  });

  test('an error other than a missing or existing lock is raised, not mistaken for a free or vanished lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
    created.push(dir);
    const paths = statePaths(dir);
    // A lock that is a directory: reading it fails with EISDIR, which is not "the lock vanished".
    mkdirSync(paths.lock);
    expect(() => acquireLock(paths)).toThrow('EISDIR');
    rmSync(paths.lock, { recursive: true });
    // A link that fails for another reason than EEXIST (here a missing source) is not "the break lock is taken".
    expect(() => breakStaleLock(paths, join(dir, 'missing.tmp'))).toThrow('ENOENT');
  });

  test.each([
    ['held by a live start', (breaker) => writeFileSync(breaker, `${process.pid}\n`)],
    ['that cannot be read', (breaker, dir) => symlinkSync(join(dir, 'nowhere'), breaker)],
  ])('a break lock %s is waited for, never reported as an interrupted takeover', (_name, makeBreaker) => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
    created.push(dir);
    const paths = statePaths(dir);
    const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
    writeFileSync(paths.lock, `${dead}\n`);
    makeBreaker(`${paths.lock}.break`, dir);
    expect(acquireLock(paths)).toBe(`cannot take the lock ${paths.lock} after ${LOCK_ATTEMPTS} attempts`);
    expect(readFileSync(paths.lock, 'utf8')).toBe(`${dead}\n`);
  });

  test('a stale lock being broken by another live start is waited for between attempts, then taken', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mutation-probe-lock-'));
    created.push(dir);
    const paths = statePaths(dir);
    const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
    writeFileSync(paths.lock, `${dead}\n`);
    // A live start that holds the break lock, then (like the takeover does) removes the stale lock and the break lock after ~200 ms.
    const breaker = `${paths.lock}.break`;
    const child = spawn(process.execPath, [
      '-e',
      `const fs = require('fs');
       fs.writeFileSync(${JSON.stringify(breaker)}, process.pid + '\\n');
       setTimeout(() => { fs.rmSync(${JSON.stringify(paths.lock)}); fs.rmSync(${JSON.stringify(breaker)}); }, 200);`,
    ]);
    try {
      const started = Date.now();
      while (!existsSync(breaker)) {
        if (Date.now() - started > SLOW / 2) throw new Error('the break lock never appeared');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
      }
      // Without a pause between attempts the attempts run out in a few milliseconds, well before the 200 ms are over.
      expect(acquireLock(paths)).toBe(null);
      expect(readFileSync(paths.lock, 'utf8')).toBe(`${process.pid}\n`);
    } finally {
      child.kill('SIGKILL');
    }
  });
});
