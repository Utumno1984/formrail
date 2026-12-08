// #989: the style-guard engine shared between packages (scripts/style-guard/engine.mjs). The Pro rules themselves are
// tested by scripts/pro-style-guard.test.mjs; this file tests what a configuration changes.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { RULE_IDS, createGuard, toRepoPath } from './style-guard/engine.mjs';
import { PRO_STYLE_GUARD } from './pro-style-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PRO_GUARD = join(HERE, 'pro-style-guard.mjs');
const FIXTURES = join(HERE, 'fixtures/style-guard');

const roots = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
/** A throwaway repository tree: `{ 'a/x.css': '...' }`. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'style-guard-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
// A spawned Node loads TypeScript and, for the repository runs, scans the whole of packages/pro/src: on a loaded machine
// that exceeds Vitest's 5-second default (seen at a load of 13), so these tests carry their own budget.
const SPAWN_TIMEOUT = 60_000;
const node = (args, cwd) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
const base = { name: 'test-guard', roots: ['src'], rules: ['color-literal'], allowlistPath: 'tools/test.allowlist.json' };

// One violation of every rule, one per line, in the order of RULE_IDS.
const EVERY_RULE = [
  '.a { color: #ff0000; }',
  '.b { border-radius: 3px; }',
  '.c { outline: 2px solid var(--color-rop-border); }',
  '.d { outline-color: var(--color-rop-primary); }',
  '.e { outline: none; }',
  '.f { outline: 1px dashed GrayText; }',
  '.g { background: red; }',
  '.h { @apply p-[13px]; }',
  '.i { color: var(--color-rop-nope); }',
  '.j { @apply bg-rop-border/10; }',
  '.k { @apply bg-rop-blue-50; }',
  '.l { color: GrayText; }',
].join('\n');
const TOKENS = new Set(['--color-rop-border', '--color-rop-primary']);

describe('the Pro configuration', () => {
  it('the Pro configuration reproduces the pre-extraction output on a fixture tree', () => {
    // The expected output is what `node scripts/pro-style-guard.mjs` printed on this tree before the extraction.
    const expected = JSON.parse(readFileSync(join(FIXTURES, 'pro-expected-output.json'), 'utf8'));
    // Files named like tests are not kept in the repository (the pre-push check would run them as Vitest files): they
    // are added to a copy of the tree, where the guard must skip them. Both hold a violation that would be reported.
    const copy = tree({});
    cpSync(join(FIXTURES, 'pro'), copy, { recursive: true });
    writeFileSync(join(copy, 'packages/pro/src/widget.test.ts'), "export const skipped = '#00ff00';\n");
    writeFileSync(join(copy, 'packages/pro/src/widget.test.tsx'), "export const Skipped = () => <div style={{ color: '#654321' }} />;\n");
    const code = `import { PRO_STYLE_GUARD } from ${JSON.stringify(pathToFileURL(PRO_GUARD).href)}; PRO_STYLE_GUARD.main(process.argv[1]);`;
    const run = node(['--input-type=module', '-e', code, copy], tmpdir());
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr.split('\n') }).toEqual(expected);
  }, SPAWN_TIMEOUT);

  it('the CLI resolves the repository from its own path, not from the working directory', () => {
    const run = node([PRO_GUARD], tmpdir());
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ code: 0, stdout: 'pro-style-guard: ok\n', stderr: '' });
  }, SPAWN_TIMEOUT);

  it('runGuard() with no argument resolves the repository from its own path, not from the working directory', () => {
    const code = `import { runGuard } from ${JSON.stringify(pathToFileURL(PRO_GUARD).href)}; console.log(JSON.stringify(runGuard()));`;
    expect(node(['--input-type=module', '-e', code], tmpdir()).stdout).toBe('[]\n');
  }, SPAWN_TIMEOUT);

  it('keeps its own rule list, scope and paths', () => {
    // The #990 rules (color-alpha-modifier, palette-scale, system-color) are not enabled for Pro.
    expect([...PRO_STYLE_GUARD.config.rules]).toEqual(['color-literal', 'radius-literal', 'outline-ring', 'outline-primary', 'outline-none', 'outline-color', 'named-color', 'spacing-literal', 'unknown-token']);
    expect(PRO_STYLE_GUARD.config).toMatchObject({ roots: ['packages/pro/src'], allowlistPath: 'scripts/pro-style-guard.allowlist.json', tokensPath: 'packages/core/src/styles/tokens.css' });
    expect([...PRO_STYLE_GUARD.config.skipDirs]).toEqual(['showcase', 'test', 'node_modules']);
  });
});

describe('a configuration', () => {
  it('only the enabled rules run', () => {
    const rulesOf = (rules) => [...new Set(createGuard({ ...base, rules, tokensPath: 't.css' }).checkSource('a.css', EVERY_RULE, TOKENS).map((v) => v.rule))];
    expect(rulesOf(RULE_IDS)).toEqual(RULE_IDS); // the source holds a violation of every rule
    expect(rulesOf(['color-literal', 'outline-none', 'unknown-token'])).toEqual(['color-literal', 'outline-none', 'unknown-token']);
    expect(rulesOf(['named-color'])).toEqual(['named-color']);
    expect(rulesOf([])).toEqual([]);
  });

  it('the configuration is a deep, frozen copy: neither the object given nor the one exposed can change it (#963)', () => {
    const input = { ...base, roots: ['src'], skipDirs: ['demo'], skipFile: /\.test\.ts$/g, rules: ['color-literal'] };
    const { config, runGuard } = createGuard(input);
    input.roots.push('other');
    input.skipDirs.push('src');
    input.rules.push('named-color');
    input.skipFile.compile('x');
    expect(config).toMatchObject({ roots: ['src'], skipDirs: ['demo'], rules: ['color-literal'] });
    for (const list of [config.roots, config.skipDirs, config.rules]) expect(() => list.push('x')).toThrow(TypeError);
    expect(() => { config.roots = []; }).toThrow(TypeError);
    expect(Object.isFrozen(config.skipFile)).toBe(true);
    // The g flag is dropped: a stateful lastIndex would skip every other match (and throw on a frozen RegExp).
    expect([config.skipFile.test('a.test.ts'), config.skipFile.test('b.test.ts'), config.skipFile.test('x')]).toEqual([true, true, false]);
    const root = tree({ 'src/x.css': '.x { color: red; }', 'other/x.css': '.x { color: #ff0000; }', 'src/x.test.ts': "export const x = '#ff0000';" });
    expect(runGuard(root)).toEqual([]);
  });

  it('a sticky skipFile loses its y flag too: it never depends on lastIndex', () => {
    const { config, runGuard } = createGuard({ ...base, roots: ['src'], skipFile: /\.test\.ts$/y, rules: ['color-literal'] });
    expect(config.skipFile.flags).toBe('');
    const root = tree({ 'src/a.test.ts': "export const a = '#ff0000';", 'src/b.test.ts': "export const b = '#ff0000';" });
    expect(runGuard(root)).toEqual([]);
  });

  it('an unknown rule id fails loudly', () => {
    // `roots` does not exist: a scan would throw ENOENT, not name the rule id.
    for (const rules of [['colour-literal'], ['color-literal', 'colour-literal']]) {
      expect(() => createGuard({ ...base, roots: ['does-not-exist'], rules })).toThrow(/^test-guard: unknown rule id\(s\) colour-literal \(known: color-literal,/);
    }
    expect(() => createGuard({ ...base, rules: ['allowlist'] })).toThrow(/unknown rule id\(s\) allowlist /);
  });

  it('configurations do not leak into each other', () => {
    const root = tree({
      'tokens-a.css': ':root { --color-rop-a: currentColor; }',
      'tokens-b.css': ':root { --color-rop-b: currentColor; }',
      'a/x.css': '.x { color: #aa0000; border-color: var(--color-rop-b); }',
      'a/demo/x.css': '.x { color: #ad0000; }',
      'a/showcase/x.css': '.x { color: #a50000; }',
      'b/x.css': '.x { color: #bb0000; border-color: var(--color-rop-a); }',
      'b/demo/x.css': '.x { color: #bd0000; }',
      'b/showcase/x.css': '.x { color: #b50000; }',
      'b/x.test.ts': "export const x = '#bb1111';",
      'cfg/a.allowlist.json': JSON.stringify([{ file: 'a/x.css', rule: 'color-literal', value: '#000', context: '#000', reason: 'stale entry of the a configuration' }]),
      'cfg/b.allowlist.json': JSON.stringify([{ file: 'b/x.css', rule: 'color-literal', value: '#000', context: '#000', reason: 'stale entry of the b configuration' }]),
    });
    const rules = ['color-literal', 'unknown-token'];
    const a = createGuard({ name: 'a', roots: ['a'], skipFile: /\.test\.ts$/, skipDirs: ['demo'], rules, allowlistPath: 'cfg/a.allowlist.json', tokensPath: 'tokens-a.css' });
    const b = createGuard({ name: 'b', roots: ['b'], skipDirs: ['showcase'], rules, allowlistPath: 'cfg/b.allowlist.json', tokensPath: 'tokens-b.css' });
    const literal = (file, hex) => `${file}:1 [color-literal] colour literal "${hex}": use a --color-rop-* token`;
    const unknown = (file, token, tokens) => `${file}:1 [unknown-token] ${token} is not declared by ${tokens}: token renamed or not a core token`;
    const stale = (path, file) => `${path}: entry 0 (${file} color-literal "#000") matches nothing any more: remove it`;
    expect(a.runGuard(root)).toEqual([
      literal('a/showcase/x.css', '#a50000'),
      literal('a/x.css', '#aa0000'),
      unknown('a/x.css', '--color-rop-b', 'tokens-a.css'),
      stale('cfg/a.allowlist.json', 'a/x.css'),
    ]);
    expect(b.runGuard(root)).toEqual([
      literal('b/demo/x.css', '#bd0000'),
      literal('b/x.css', '#bb0000'),
      unknown('b/x.css', '--color-rop-a', 'tokens-b.css'),
      literal('b/x.test.ts', '#bb1111'), // no skipFile in this configuration
      stale('cfg/b.allowlist.json', 'b/x.css'),
    ]);
    // Several roots in one configuration: all of them are scanned.
    const both = createGuard({ name: 'both', roots: ['a', 'b'], skipDirs: ['demo', 'showcase'], rules: ['color-literal'], allowlistPath: 'cfg/none.json' });
    expect(both.runGuard(root)).toEqual([literal('a/x.css', '#aa0000'), literal('b/x.css', '#bb0000'), literal('b/x.test.ts', '#bb1111')]);
  });

  it('the CLI with exactly one problem prints the count and the problem on stderr and exits 1', () => {
    const root = tree({ 'src/x.css': '.x { color: #ff0000; }' });
    const code = `import { createGuard } from ${JSON.stringify(pathToFileURL(join(HERE, 'style-guard/engine.mjs')).href)}; createGuard(${JSON.stringify(base)}).main(process.argv[1]);`;
    const run = node(['--input-type=module', '-e', code, root], tmpdir());
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({
      code: 1,
      stdout: '',
      stderr: 'test-guard: 1 problem(s)\nsrc/x.css:1 [color-literal] colour literal "#ff0000": use a --color-rop-* token\n',
    });
  }, SPAWN_TIMEOUT);

  it('a configuration without skipDirs skips no folder: showcase/, test/ and node_modules/ are reported', () => {
    const root = tree({ 'src/showcase/x.css': '.x { color: #a10000; }', 'src/test/x.css': '.x { color: #a20000; }', 'src/node_modules/x.css': '.x { color: #a30000; }', 'src/x.css': '.x { color: #a40000; }' });
    const literal = (file, hex) => `${file}:1 [color-literal] colour literal "${hex}": use a --color-rop-* token`;
    expect(createGuard(base).runGuard(root)).toEqual([
      literal('src/node_modules/x.css', '#a30000'),
      literal('src/showcase/x.css', '#a10000'),
      literal('src/test/x.css', '#a20000'),
      literal('src/x.css', '#a40000'),
    ]);
  });

  it('a missing allowlist file is an empty list; one that is not valid JSON fails with its path', () => {
    const root = tree({ 'src/x.css': '.x { color: #ff0000; }', 'tools/broken.json': '[{ "file": ' });
    expect(createGuard(base).runGuard(root)).toEqual(['src/x.css:1 [color-literal] colour literal "#ff0000": use a --color-rop-* token']);
    expect(() => createGuard({ ...base, allowlistPath: 'tools/broken.json' }).runGuard(root)).toThrow(/^tools\/broken\.json is not valid JSON: /);
  });

  it('the unknown-token rule fails loudly without its tokens file, never "no tokens, nothing unknown"', () => {
    const root = tree({ 'src/x.css': '.x { color: var(--color-rop-x); }' });
    const guard = createGuard({ ...base, rules: ['unknown-token'], tokensPath: 'missing/tokens.css' });
    expect(() => guard.runGuard(root)).toThrow('test-guard: the tokens file missing/tokens.css does not exist (rule unknown-token)');
    expect(() => createGuard({ ...base, rules: ['unknown-token'] })).toThrow('test-guard: the rule unknown-token needs a tokensPath');
    // Without the rule, the tokens file is not read.
    expect(createGuard({ ...base, tokensPath: 'missing/tokens.css' }).runGuard(root)).toEqual([]);
  });

  it('writes Windows-style relative paths with forward slashes', () => {
    expect(toRepoPath('packages\\pro\\src\\styles\\index.css')).toBe('packages/pro/src/styles/index.css');
    expect(toRepoPath('packages/pro/src/a.css')).toBe('packages/pro/src/a.css');
    // runGuard goes through it: on POSIX a backslash is a file-name character, standing in for a Windows separator here.
    const root = tree({ 'src/win\\dir/x.css': '.x { color: #ff0000; }' });
    expect(createGuard(base).runGuard(root)).toEqual(['src/win/dir/x.css:1 [color-literal] colour literal "#ff0000": use a --color-rop-* token']);
  });
});

describe('allowlist rules are the engine\'s, not the Pro\'s', () => {
  const other = createGuard({ ...base, rules: ['outline-color'], allowlistPath: 'tools/other.allowlist.json' });
  const line = '.x { outline: 1px solid CanvasText; }';
  const entry = { file: 'src/x.css', rule: 'outline-color', value: '1px solid CanvasText', context: line, reason: 'ten chars!' };
  const label = (path) => `${path}: entry 0 (src/x.css outline-color "1px solid CanvasText")`;
  // input -> verdict; one row per invalid entry, and the valid entry (10 characters of reason) as the positive control.
  const rows = [
    ['a valid entry', entry, null],
    ['no reason', { ...entry, reason: undefined }, 'has no reason (at least 10 characters)'],
    ['a reason of 9 characters once trimmed', { ...entry, reason: '  123456789  ' }, 'has no reason (at least 10 characters)'],
    ['a stale entry', { ...entry, context: 'outline: 1px solid Canvas;' }, 'matches nothing any more: remove it'],
    ['a count of 0', { ...entry, count: 0 }, 'is invalid: "count" must be a positive integer'],
    ['no context', { ...entry, context: undefined }, 'is invalid: "context" is required (an exact fragment of the source line)'],
  ];
  it.each(rows)('%s', (_, e, verdict) => {
    const run = (guard) => guard.applyAllowlist(guard.checkSource('src/x.css', line), [e]).problems;
    expect(run(other)).toEqual(verdict ? [`${label('tools/other.allowlist.json')} ${verdict}`] : []);
    expect(run(PRO_STYLE_GUARD)).toEqual(verdict ? [`${label('scripts/pro-style-guard.allowlist.json')} ${verdict}`] : []);
  });
});
