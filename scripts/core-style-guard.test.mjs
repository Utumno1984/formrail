// #990: the core configuration of the style guard (scripts/core-style-guard.mjs): its rules, its scope, its baseline file,
// its command line and the repository against the committed baseline. The rules themselves and the baseline logic
// (applyBaseline, lowerBaseline, parseBaseline) are proved on the engine, in style-guard-theming.test.mjs and
// style-guard-engine.test.mjs; this file proves only what the core configuration adds.
// The fixture trees are written at run time in a temporary folder: a file named like a test inside scripts/ would be run
// as a Vitest file (#989).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CORE_STYLE_GUARD, cli } from './core-style-guard.mjs';
import { declaredTokens } from './style-guard/engine.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CLI = join(ROOT, 'scripts/core-style-guard.mjs');
const TOKENS = declaredTokens(readFileSync(join(ROOT, 'packages/core/src/styles/tokens.css'), 'utf8'));
const SRC = 'packages/core/src';
const BASELINE = 'scripts/core-style-guard.baseline.json';
const F = `${SRC}/a/A.tsx`;
const ALPHA = 'color-alpha-modifier';
const TWO = "const a = 'bg-rop-info/10';\nconst b = 'bg-rop-info/20';\n";
const USAGE = 'usage: node scripts/core-style-guard.mjs [--lower | --init]';

const roots = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
/** A throwaway repository: the files given, a tokens file, and the baseline (an object, raw text, or none when undefined). */
function tree(files, baseline) {
  const root = mkdtempSync(join(tmpdir(), 'core-style-guard-'));
  roots.push(root);
  const all = { [`${SRC}/styles/tokens.css`]: ':root { --color-rop-info: currentColor; }\n', ...files };
  if (baseline !== undefined) all[BASELINE] = typeof baseline === 'string' ? baseline : JSON.stringify(baseline);
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const readBaseline = (root) => readFileSync(join(root, BASELINE), 'utf8');
const found = (file, source) => CORE_STYLE_GUARD.checkSource(file, source, TOKENS).map((v) => `${v.file}:${v.line} [${v.rule}]`);

describe('core style guard: rules', () => {
  // input -> verdict through the core configuration and the real core tokens: each line alone, on line 2 of its file,
  // reports exactly its rule. One row per enabled rule (the forms of each rule are proved on the engine); the last rows
  // are rules of the Pro configuration that the core does not enable.
  it.each([
    ['color-literal', "const c = 'bg-[#fff]';"],
    ['named-color', '.a { color: red; }'],
    ['radius-literal', "const c = 'rounded-[3px]';"],
    ['unknown-token', "const c = 'bg-[var(--color-rop-nope)]';"],
    [ALPHA, "const c = 'bg-rop-info/10';"],
    ['palette-scale', "const c = 'bg-rop-blue-50';"],
    ['system-color', "const c = 'hover:bg-[Highlight]';"],
    [null, "const c = 'p-[13px] outline-none';"],
    [null, '.a { outline: 2px solid; }'],
  ])('negative proofs, one row per rule: %s', (rule, line) => {
    const file = `${SRC}/x/X.${line.startsWith('.') ? 'css' : 'tsx'}`;
    expect(found(file, `\n${line}\n`)).toEqual(rule ? [`${file}:2 [${rule}]`] : []);
  });

  it('the core enables exactly the colour and radius rules and the three theming rules', () => {
    expect(CORE_STYLE_GUARD.config.rules).toEqual(['color-literal', 'named-color', 'radius-literal', 'unknown-token', ALPHA, 'palette-scale', 'system-color']);
  });

  it.each([
    ['bg-rop-info', "const c = 'bg-rop-info';"],
    ['bg-rop-primary-subtle, a token of the core', "const c = 'bg-rop-primary-subtle';"],
    ['forced-colors:bg-[Highlight]', "const c = 'forced-colors:bg-[Highlight]';"],
    ['@media (forced-colors: active) { color: GrayText }', '@media (forced-colors: active) { .a { color: GrayText; } }'],
  ])('accepted forms: %s', (_name, source) => {
    expect(found(`${SRC}/x/X.${source.startsWith('@') ? 'css' : 'tsx'}`, source)).toEqual([]);
  });

  it('every message names the rule and the token family', () => {
    const source = "const c = 'bg-[#fff] bg-[red] rounded-[3px] bg-[var(--color-rop-nope)] bg-rop-info/10 bg-rop-blue-50 bg-[Highlight]';";
    const root = tree({ [F]: source }, {});
    const lines = CORE_STYLE_GUARD.runGuard(root).flatMap((m) => m.split('\n').slice(1));
    const violations = CORE_STYLE_GUARD.checkSource(F, source, TOKENS);
    expect(violations.map((v) => v.rule).sort()).toEqual([...CORE_STYLE_GUARD.config.rules].sort());
    for (const v of violations) {
      expect(lines.find((l) => l.includes(`[${v.rule}] ${v.message}`)), v.rule).toBeDefined();
      expect(v.message, v.rule).toContain(v.value);
      expect(v.message, v.rule).toMatch(v.rule === 'radius-literal' ? /rounded-rop-\*/ : v.rule === 'unknown-token' ? /--color-rop-/ : /--color-rop-\*/);
    }
  });
});

describe('core style guard: scope', () => {
  it('the scope is the shipped core sources only', () => {
    const v = "export const c = 'bg-rop-info/10';\n";
    const skipped = ['a/A.stories.tsx', 'a/A.test.tsx', 'a/A.ssr.test.tsx', 'a/A.test.ts', 'a/A.example.tsx', 'a/A.test-kit.ts', 'a/A.stories-data.ts', 'a/types.d.ts', 'showcase/S.tsx', 'internal/demo-data/D.ts', 'test/T.tsx', 'node_modules/x/N.ts'];
    const shipped = [F, `${SRC}/a/A.css`, `${SRC}/a/A.ts`, `${SRC}/a/A.stories-helper.ts`, `${SRC}/a/A.test.ts-helper.ts`];
    const root = tree({ ...Object.fromEntries(shipped.map((p) => [p, p.endsWith('.css') ? '.a { @apply bg-rop-info/10; }\n' : v])), ...Object.fromEntries(skipped.map((p) => [`${SRC}/${p}`, v])), [`${SRC}/a/B.tsx`]: `// ${v}/* color: GrayText */\n` });
    expect(CORE_STYLE_GUARD.scan(root).violations.map((x) => x.file).sort()).toEqual([...shipped].sort());
  });
});

describe('core style guard: the baseline file', () => {
  // The four cases of a shrinking baseline are proved on the engine ("the baseline can only shrink" in
  // style-guard-theming.test.mjs); here: the core reads scripts/core-style-guard.baseline.json and applies it.
  it.each([
    ['as many occurrences as the count', { [F]: { [ALPHA]: 2 } }, []],
    ['fewer occurrences', { [F]: { [ALPHA]: 3 } }, [`${F} [${ALPHA}]: 2 occurrence(s), the baseline says 3: lower the baseline to 2 (--lower)`]],
    ['a file absent from the baseline', {}, [expect.stringMatching(new RegExp(`^${F} \\[${ALPHA}\\]: 2 occurrence\\(s\\), not in the baseline: .*\\n  ${F}:1 .*\\n  ${F}:2 `))]],
  ])('the core reads its baseline from scripts/core-style-guard.baseline.json: %s', (_name, baseline, messages) => {
    expect(CORE_STYLE_GUARD.runGuard(tree({ [F]: TWO }, baseline))).toEqual(messages);
  });

  it.each([
    ['not JSON', '{', /is not valid JSON/],
    ['a negative count', `{"${F}": {"${ALPHA}": -1}}`, /has the count -1: a count is a non-negative integer/],
  ])('an invalid baseline fails on the command line, naming the file: %s', (_name, text, reason) => {
    expect(cli([], tree({ [F]: TWO }, text))).toMatchObject({ code: 1, out: [], err: [expect.stringMatching(new RegExp(`^core-style-guard: ${BASELINE}.*${reason.source}`))] });
  });

  it('a missing baseline fails and names --init', () => {
    expect(cli([], tree({ [F]: TWO }))).toEqual({ code: 1, out: [], err: [`core-style-guard: ${BASELINE} does not exist: create it once with --init`] });
  });
});

describe('core style guard: the command line', () => {
  it('without arguments: ok, or the count of problems and the problems', () => {
    expect(cli([], tree({ [F]: TWO }, { [F]: { [ALPHA]: 2 } }))).toEqual({ code: 0, out: ['core-style-guard: ok'], err: [] });
    const failing = cli([], tree({ [F]: TWO }, { [F]: { [ALPHA]: 3 }, [`${SRC}/gone/Gone.tsx`]: { [ALPHA]: 1 } }));
    expect(failing).toMatchObject({ code: 1, out: [], err: ['core-style-guard: 2 problem(s)', expect.stringContaining('lower the baseline to 2'), expect.stringContaining('in the baseline but not scanned')] });
    const one = cli([], tree({ [F]: TWO }, { [F]: { [ALPHA]: 3 } }));
    expect(one).toEqual({ code: 1, out: [], err: ['core-style-guard: 1 problem(s)', `${F} [${ALPHA}]: 2 occurrence(s), the baseline says 3: lower the baseline to 2 (--lower)`] });
  });

  it('--lower never raises a count: it lowers, drops zero and stale entries, and the guard is green after it', () => {
    const root = tree({ [F]: TWO }, { [F]: { [ALPHA]: 3, 'palette-scale': 0 }, [`${SRC}/gone/Gone.tsx`]: { [ALPHA]: 1 } });
    expect(cli(['--lower'], root)).toEqual({ code: 0, out: [`core-style-guard: ${BASELINE} lowered`], err: [] });
    expect(readBaseline(root)).toBe(`{\n  "${F}": {\n    "${ALPHA}": 2\n  }\n}\n`);
    expect(cli([], root)).toEqual({ code: 0, out: ['core-style-guard: ok'], err: [] });
  });

  it.each([
    ['a count would rise', { [F]: { [ALPHA]: 1 } }, `${F} [${ALPHA}]: 2 occurrence(s), the baseline allows 1`],
    ['a new entry would appear', { [F]: { 'named-color': 1 } }, `${F} [${ALPHA}]: 2 occurrence(s), not in the baseline`],
    ['a renamed file (the entry cannot move)', { [`${SRC}/a/Old.tsx`]: { [ALPHA]: 2 } }, `${F} [${ALPHA}]: 2 occurrence(s), not in the baseline`],
  ])('--lower never raises a count: %s, nothing is written', (_name, baseline, entry) => {
    const root = tree({ [F]: TWO }, baseline);
    const before = readBaseline(root);
    expect(cli(['--lower'], root)).toEqual({ code: 1, out: [], err: ['core-style-guard: --lower never raises a count; nothing written:', entry] });
    expect(readBaseline(root)).toBe(before);
  });

  it('--lower on an invalid or missing baseline writes nothing and names the file', () => {
    const invalid = tree({ [F]: TWO }, '{');
    expect(cli(['--lower'], invalid)).toMatchObject({ code: 1, out: [], err: [expect.stringMatching(new RegExp(`^core-style-guard: ${BASELINE} is not valid JSON`))] });
    expect(readBaseline(invalid)).toBe('{');
    const missing = tree({ [F]: TWO });
    expect(cli(['--lower'], missing)).toEqual({ code: 1, out: [], err: [`core-style-guard: ${BASELINE} does not exist: create it once with --init`] });
    expect(existsSync(join(missing, BASELINE))).toBe(false);
  });

  it('--init refuses an existing baseline, and creates a missing one from the current counts', () => {
    const existing = tree({ [F]: TWO }, {});
    expect(cli(['--init'], existing)).toEqual({ code: 1, out: [], err: [`core-style-guard: ${BASELINE} already exists: --init runs once, use --lower`] });
    expect(readBaseline(existing)).toBe('{}');
    const fresh = tree({ [F]: TWO });
    expect(cli(['--init'], fresh)).toEqual({ code: 0, out: [`core-style-guard: ${BASELINE} created`], err: [] });
    expect(readBaseline(fresh)).toBe(`{\n  "${F}": {\n    "${ALPHA}": 2\n  }\n}\n`);
    expect(cli([], fresh).code).toBe(0);
  });

  it.each([[['--bogus']], [['--lower', '--init']], [['--init', '--init']], [['--lower', '--lower']], [['lower']]])('an unknown or extra argument is a usage error, nothing written: %j', (argv) => {
    const root = tree({ [F]: TWO });
    expect(cli(argv, root)).toEqual({ code: 2, out: [], err: [USAGE] });
    expect(existsSync(join(root, BASELINE))).toBe(false);
  });
});

describe('core style guard: the repository', () => {
  it('the core is green against its baseline', () => {
    expect(CORE_STYLE_GUARD.runGuard(ROOT)).toEqual([]);
    const baseline = JSON.parse(readFileSync(join(ROOT, BASELINE), 'utf8'));
    for (const file of ['message-strip/MessageStrip.tsx', 'status-badge/StatusBadge.tsx', 'list-report/list-report-table-styles.ts']) {
      expect(baseline[`${SRC}/${file}`]?.[ALPHA], file).toBeGreaterThan(0);
    }
    expect(baseline[`${SRC}/internal/modal.tsx`]).toEqual({ 'color-literal': 1 });
  });

  it('the CLI prints "core-style-guard: ok" from any folder', () => {
    const run = spawnSync(process.execPath, [CLI], { cwd: tmpdir(), encoding: 'utf8' });
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ code: 0, stdout: 'core-style-guard: ok\n', stderr: '' });
  }, 60_000);

  it('importing the module runs nothing, even with no script path in process.argv', () => {
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(pathToFileURL(CLI).href)}); console.log(typeof m.cli);`], { cwd: tmpdir(), encoding: 'utf8' });
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ code: 0, stdout: 'function\n', stderr: '' });
  }, 60_000);

  it('the CLI prints a usage error on stderr and exits with its code', () => {
    const run = spawnSync(process.execPath, [CLI, '--bogus'], { cwd: tmpdir(), encoding: 'utf8' });
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ code: 2, stdout: '', stderr: `${USAGE}\n` });
  }, 60_000);
});
