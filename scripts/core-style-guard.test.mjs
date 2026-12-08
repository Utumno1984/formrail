// #990: the core style guard (scripts/core-style-guard.mjs) and its shrinking baseline. The fixture trees are written at
// run time in a temporary folder: a file named like a test inside scripts/ would be run as a Vitest file (#989).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CORE_STYLE_GUARD, cli } from './core-style-guard.mjs';
import { declaredTokens } from './style-guard/engine.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TOKENS = declaredTokens(readFileSync(join(ROOT, 'packages/core/src/styles/tokens.css'), 'utf8'));
const SRC = 'packages/core/src';
const BASELINE = 'scripts/core-style-guard.baseline.json';
const F = `${SRC}/a/A.tsx`;
const ALPHA = 'color-alpha-modifier';
const TWO = "const a = 'bg-rop-info/10';\nconst b = 'bg-rop-info/20';\n";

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
const occurrence = (line, value) => `  ${F}:${line} [${ALPHA}] opacity modifier "${value}" on a colour token: use an opaque --color-rop-* token (a *-subtle tint)`;

describe('core style guard: rules', () => {
  // input -> verdict: each line alone, on line 2 of its file, reports exactly its rule.
  it.each([
    ['color-literal', 'utility', 'tsx', "const c = 'bg-[#fff]';"],
    ['color-literal', 'CSS declaration', 'css', '.a { color: #fff; }'],
    ['color-literal', 'TS style object', 'tsx', "const s = { color: 'rgb(0 0 0)' };"],
    ['named-color', 'arbitrary value', 'tsx', "const c = 'bg-[red]';"],
    ['named-color', 'CSS declaration', 'css', '.a { color: red; }'],
    ['named-color', 'TS style object', 'tsx', "const s = { color: 'red' };"],
    ['radius-literal', 'arbitrary value', 'tsx', "const c = 'rounded-[3px]';"],
    ['radius-literal', 'CSS declaration', 'css', '.a { border-radius: 3px; }'],
    ['radius-literal', 'TS style object', 'tsx', 'const s = { borderRadius: 3 };'],
    ['unknown-token', 'arbitrary value', 'tsx', "const c = 'bg-[var(--color-rop-nope)]';"],
    ['unknown-token', 'CSS declaration', 'css', '.a { color: var(--color-rop-nope); }'],
    ['unknown-token', 'TS style object', 'tsx', "const s = { color: 'var(--color-rop-nope)' };"],
    [ALPHA, 'utility', 'tsx', "const c = 'bg-rop-info/10';"],
    [ALPHA, 'utility with a variant', 'tsx', "const c = 'hover:border-rop-border-subtle/30';"],
    [ALPHA, 'text utility', 'tsx', "const c = 'text-rop-text/80';"],
    [ALPHA, 'arbitrary value', 'tsx', "const c = 'bg-[var(--color-rop-info)]/10';"],
    [ALPHA, 'arbitrary value, short form', 'tsx', "const c = 'bg-(--color-rop-info)/[0.1]';"],
    [ALPHA, 'CSS @apply', 'css', '.a { @apply bg-rop-info/10; }'],
    ['palette-scale', 'utility', 'tsx', "const c = 'bg-rop-blue-50';"],
    ['palette-scale', 'arbitrary value', 'tsx', "const c = 'bg-[var(--color-rop-blue-500)]';"],
    ['palette-scale', 'CSS declaration', 'css', '.a { color: var(--color-rop-blue-500); }'],
    ['palette-scale', 'TS style object', 'tsx', "const s = { color: 'var(--color-rop-blue-500)' };"],
    ['system-color', 'arbitrary value', 'tsx', "const c = 'bg-[Highlight]';"],
    ['system-color', 'another variant', 'tsx', "const c = 'hover:bg-[Highlight]';"],
    ['system-color', 'arbitrary property', 'tsx', "const c = '[color:GrayText]';"],
    ['system-color', 'CSS declaration', 'css', '.a { color: GrayText; }'],
    ['system-color', 'CSS outline', 'css', '.a { outline-color: Highlight; }'],
    ['system-color', 'another media block', 'css', '@media (prefers-contrast: more) { .a { color: CanvasText; } }'],
    ['system-color', 'after a forced-colors block', 'css', '@media (forced-colors: active) { .a { color: GrayText; } } .b { color: GrayText; }'],
    ['system-color', 'TS style object', 'tsx', "const s = { color: 'CanvasText' };"],
    ['system-color', 'TS outline', 'tsx', "const s = { outlineColor: 'Highlight' };"],
  ])('negative proofs, one row per rule and form: %s, %s', (rule, _form, ext, line) => {
    const file = `${SRC}/x/X.${ext}`;
    expect(found(file, `\n${line}\n`)).toEqual([`${file}:2 [${rule}]`]);
  });

  it.each([
    ['a colour token', "const c = 'bg-rop-info bg-rop-primary-subtle';"],
    ['forced-colors: variant', "const c = 'forced-colors:bg-[Highlight]';"],
    ['forced-colors: stacked first', "const c = 'forced-colors:hover:bg-[Highlight]';"],
    ['forced-colors: stacked after', "const c = 'hover:forced-colors:bg-[ButtonText]';"],
    ['forced-colors: arbitrary property', "const c = 'forced-colors:focus-visible:[outline-color:Highlight]';"],
    ['@media (forced-colors: active)', '@media (forced-colors: active) { .a { color: GrayText; } }'],
    ['nested @media (forced-colors: active)', '.a { @media (forced-colors: active) { border-color: ButtonBorder; } }'],
    ['a font size with its line height', "const c = 'text-rop-body/6';"],
    ['a keyword inside a word', "const c = 'bg-[MarkTextarea] [color:Fieldset]';"],
    ['a keyword that is not a value', "const f = <Field label=\"Highlight\" highlight />; const s = { highlight: 'Mark' };"],
    ['a keyword in another case', '.a { color: highlight; }'],
    ['comments', "// bg-rop-info/10 bg-rop-blue-50\n/* color: GrayText */\nconst c = 'p-4';"],
  ])('accepted forms: %s', (_name, source) => {
    expect(found(`${SRC}/x/X.${source.startsWith('.') || source.startsWith('@') ? 'css' : 'tsx'}`, source)).toEqual([]);
  });

  it('two rules on the same line are both counted, one per rule', () => {
    expect(found(F, "const c = 'bg-rop-blue-50/40';").sort()).toEqual([`${F}:1 [${ALPHA}]`, `${F}:1 [palette-scale]`]);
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
    const skipped = ['a/A.stories.tsx', 'a/A.test.tsx', 'a/A.ssr.test.tsx', 'a/A.test.ts', 'a/A.example.tsx', 'a/A.test-kit.ts', 'a/A.stories-data.ts', 'a/types.d.ts', 'showcase/S.tsx', 'internal/demo-data/D.ts', 'test/T.tsx'];
    const root = tree({ [F]: v, ...Object.fromEntries(skipped.map((p) => [`${SRC}/${p}`, v])), [`${SRC}/a/B.tsx`]: `// ${v}/* color: GrayText */\n` });
    expect(CORE_STYLE_GUARD.scan(root).violations.map((x) => x.file)).toEqual([F]);
  });
});

describe('core style guard: the baseline', () => {
  const stale = `${SRC}/gone/Gone.tsx`;
  it.each([
    ['more occurrences than the count', { [F]: { [ALPHA]: 1 } }, [`${F} [${ALPHA}]: 2 occurrence(s), the baseline allows 1: use a token (the baseline only shrinks)\n${occurrence(1, 'bg-rop-info/10')}\n${occurrence(2, 'bg-rop-info/20')}`]],
    ['as many occurrences as the count', { [F]: { [ALPHA]: 2 } }, []],
    ['fewer occurrences', { [F]: { [ALPHA]: 3 } }, [`${F} [${ALPHA}]: 2 occurrence(s), the baseline says 3: lower the baseline to 2 (--lower)`]],
    ['a file absent from the baseline', {}, [`${F} [${ALPHA}]: 2 occurrence(s), not in the baseline: use a token (the baseline only shrinks)\n${occurrence(1, 'bg-rop-info/10')}\n${occurrence(2, 'bg-rop-info/20')}`]],
    ['a rule absent from the baseline', { [F]: { 'named-color': 0, [ALPHA]: 2, 'palette-scale': 1 } }, [`${F} [named-color]: a count of 0 in the baseline: remove the entry (--lower does)`, `${F} [palette-scale]: 0 occurrence(s), the baseline says 1: lower the baseline to 0 (--lower)`]],
    ['an entry for a file that no longer exists', { [F]: { [ALPHA]: 2 }, [stale]: { [ALPHA]: 1 } }, [`${stale}: in the baseline but not scanned (removed, renamed or out of scope): remove its entry; for a rename, move the entry to the new path by hand (--lower cannot move it)`]],
  ])('the baseline can only shrink: %s', (_name, baseline, messages) => {
    expect(CORE_STYLE_GUARD.runGuard(tree({ [F]: TWO }, baseline))).toEqual(messages);
  });

  it('the baseline can only shrink: an occurrence of a rule the file has no entry for fails', () => {
    const root = tree({ [F]: `${TWO}const s = { color: 'red' };\n` }, { [F]: { [ALPHA]: 2 } });
    expect(CORE_STYLE_GUARD.runGuard(root)).toEqual([expect.stringMatching(new RegExp(`^${F} \\[named-color\\]: 1 occurrence\\(s\\), not in the baseline: .*\\n  ${F}:3 \\[named-color\\]`))]);
  });

  it.each([
    ['an empty file', '', /is not valid JSON/],
    ['not JSON', '{', /is not valid JSON/],
    ['an array', '[]', /must be an object/],
    ['a count that is not an object of rules', `{"${F}": 1}`, /the entry of .* must be an object/],
    ['a negative count', `{"${F}": {"${ALPHA}": -1}}`, /has the count -1: a count is a non-negative integer/],
    ['a non-integer count', `{"${F}": {"${ALPHA}": 1.5}}`, /has the count 1.5/],
    ['a string count', `{"${F}": {"${ALPHA}": "2"}}`, /has the count "2"/],
  ])('an invalid baseline fails, naming the file: %s', (_name, text, reason) => {
    const root = tree({ [F]: TWO }, text);
    expect(() => CORE_STYLE_GUARD.runGuard(root)).toThrow(new RegExp(`^${BASELINE}.*${reason.source}`));
    expect(cli([], root)).toMatchObject({ code: 1, err: [expect.stringMatching(new RegExp(`^core-style-guard: ${BASELINE}`))] });
  });

  it('a missing baseline fails and names --init', () => {
    expect(cli([], tree({ [F]: TWO }))).toEqual({ code: 1, out: [], err: [`core-style-guard: ${BASELINE} does not exist: create it once with --init`] });
  });
});

describe('core style guard: the command line', () => {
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

  it('--init refuses an existing baseline, and creates a missing one from the current counts', () => {
    const existing = tree({ [F]: TWO }, {});
    expect(cli(['--init'], existing)).toEqual({ code: 1, out: [], err: [`core-style-guard: ${BASELINE} already exists: --init runs once, use --lower`] });
    expect(readBaseline(existing)).toBe('{}');
    const fresh = tree({ [F]: TWO });
    expect(cli(['--init'], fresh)).toEqual({ code: 0, out: [`core-style-guard: ${BASELINE} created`], err: [] });
    expect(JSON.parse(readBaseline(fresh))).toEqual({ [F]: { [ALPHA]: 2 } });
    expect(cli([], fresh).code).toBe(0);
  });

  it.each([[['--bogus']], [['--lower', '--init']], [['--init', '--init']], [['lower']]])('an unknown or extra argument is a usage error, nothing written: %j', (argv) => {
    const root = tree({ [F]: TWO });
    expect(cli(argv, root)).toEqual({ code: 2, out: [], err: ['usage: node scripts/core-style-guard.mjs [--lower | --init]'] });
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
    const run = spawnSync(process.execPath, [join(ROOT, 'scripts/core-style-guard.mjs')], { cwd: tmpdir(), encoding: 'utf8' });
    expect({ code: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ code: 0, stdout: 'core-style-guard: ok\n', stderr: '' });
  }, 60_000);
});
