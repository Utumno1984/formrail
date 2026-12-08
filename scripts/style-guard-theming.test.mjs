// #990: the theming rules of the style-guard engine (color-alpha-modifier, palette-scale, system-color) and its shrinking
// baseline (parseBaseline, applyBaseline, lowerBaseline, `baselinePath`). The configuration of the core is separate.
// The fixture trees are written at run time in a temporary folder: a file named like a test inside scripts/ is a Vitest file.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { countViolations, createGuard, lowerBaseline, parseBaseline } from './style-guard/engine.mjs';

const ALPHA = 'color-alpha-modifier';
const RULES = ['color-literal', 'named-color', 'radius-literal', 'unknown-token', ALPHA, 'palette-scale', 'system-color'];
const guard = createGuard({ name: 'theming', roots: ['src'], rules: RULES, allowlistPath: 'cfg/allowlist.json', tokensPath: 'tokens.css', baselinePath: 'cfg/baseline.json' });
const TOKENS = new Set(['--color-rop-info', '--color-rop-text', '--color-rop-border-subtle', '--color-rop-primary-subtle', '--color-rop-blue-50', '--color-rop-blue-500']);
const found = (file, source, tokens = TOKENS) => guard.checkSource(file, source, tokens).map((v) => `${v.file}:${v.line} [${v.rule}]`);
const ext = (source) => (/^[.@:]/.test(source) ? 'css' : 'tsx');

const roots = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
/** A throwaway repository: the files given, the tokens file, and the baseline (an object, raw text, or none when undefined). */
function tree(files, baseline) {
  const root = mkdtempSync(join(tmpdir(), 'style-guard-theming-'));
  roots.push(root);
  const all = { 'tokens.css': ':root { --color-rop-info: currentColor; }\n', ...files };
  if (baseline !== undefined) all['cfg/baseline.json'] = typeof baseline === 'string' ? baseline : JSON.stringify(baseline);
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

describe('the theming rules', () => {
  // input -> verdict: each line alone, on line 2 of its file, reports exactly its rule (the other rules are enabled).
  it.each([
    [ALPHA, 'utility', "const c = 'bg-rop-info/10';"],
    [ALPHA, 'utility with a variant', "const c = 'hover:border-rop-border-subtle/30';"],
    [ALPHA, 'text utility', "const c = 'text-rop-text/80';"],
    [ALPHA, 'arbitrary alpha', "const c = 'bg-rop-info/[0.1]';"],
    [ALPHA, 'arbitrary value', "const c = 'bg-[var(--color-rop-info)]/10';"],
    [ALPHA, 'arbitrary value, short form', "const c = 'bg-(--color-rop-info)/[0.1]';"],
    [ALPHA, 'CSS @apply', '.a { @apply bg-rop-info/10; }'],
    ['palette-scale', 'utility', "const c = 'bg-rop-blue-50';"],
    ['palette-scale', 'arbitrary value', "const c = 'bg-[var(--color-rop-blue-500)]';"],
    ['palette-scale', 'CSS declaration', '.a { color: var(--color-rop-blue-500); }'],
    ['palette-scale', 'TS style object', "const s = { color: 'var(--color-rop-blue-500)' };"],
    ['system-color', 'arbitrary value', "const c = 'bg-[Highlight]';"],
    ['system-color', 'another variant', "const c = 'hover:bg-[Highlight]';"],
    ['system-color', 'a variant ending in forced-colors', "const c = 'no-forced-colors:bg-[Highlight]';"],
    ['system-color', 'arbitrary property', "const c = '[color:GrayText]';"],
    ['system-color', 'CSS declaration', '.a { color: GrayText; }'],
    ['system-color', 'CSS outline', '.a { outline-color: Highlight; }'],
    ['system-color', 'another media block', '@media (prefers-contrast: more) { .a { color: CanvasText; } }'],
    ['system-color', 'after a forced-colors block', '@media (forced-colors: active) { .a { color: GrayText; } } .b { color: GrayText; }'],
    ['system-color', 'a class after a forced-colors class', "const c = 'forced-colors:p-0 text-[GrayText]';"],
    ['system-color', 'forced-colors: none', '@media (forced-colors: none) { .a { color: GrayText; } }'],
    ['system-color', 'TS style object', "const s = { color: 'CanvasText' };"],
    ['system-color', 'TS outline', "const s = { outlineColor: 'Highlight' };"],
    ['system-color', 'TS outline shorthand', "const s = { outline: '1px solid Highlight' };"],
    ['system-color', 'inside color-mix(), seen by two scans', "const c = 'bg-[color-mix(in_srgb,Canvas,transparent)]';"],
  ])('negative proofs, one row per rule and form: %s, %s', (rule, _form, line) => {
    const file = `src/X.${ext(line)}`;
    expect(found(file, `\n${line}\n`)).toEqual([`${file}:2 [${rule}]`]);
  });

  it.each([
    ['colour tokens', "const c = 'bg-rop-info bg-rop-primary-subtle';"],
    ['forced-colors: variant', "const c = 'forced-colors:bg-[Highlight]';"],
    ['forced-colors: stacked first', "const c = 'forced-colors:hover:bg-[Highlight]';"],
    ['forced-colors: stacked after', "const c = 'hover:forced-colors:bg-[ButtonText]';"],
    ['forced-colors: arbitrary property', "const c = 'forced-colors:focus-visible:[outline-color:Highlight]';"],
    ['@media (forced-colors: active)', '@media (forced-colors: active) { .a { color: GrayText; } .b { color: Canvas; } }'],
    ['nested @media (forced-colors: active)', '.a { @media (forced-colors: active) { border-color: ButtonBorder; } }'],
    ['a class that only ends like an alpha utility', "const c = 'xbg-rop-info/10';"],
    ['a class that only ends like a palette utility', "const c = 'xbg-rop-blue-50';"],
    ['a spaced declaration of a palette token', ':root { --color-rop-blue-50 : currentColor; }'],
    ['a font size with its line height', "const c = 'text-rop-body/6';"],
    ['a blue scale declaration', ':root { --color-rop-blue-50: currentColor; }'],
    ['a keyword inside a word', "const c = 'bg-[MarkTextarea] [color:Fieldset] bg-[MyCanvas]';"],
    ['a keyword that is not a value', "const f = <Field label=\"Highlight\" highlight />; const s = { highlight: 'Mark' };"],
    ['a keyword in another case', '.a { color: highlight; }'],
    ['a keyword in a condition of an outline value', "const s = { outlineColor: 'Highlight' === mode ? 'currentColor' : 'transparent' };"],
    ['comments', "// bg-rop-info/10 bg-rop-blue-50\n/* color: GrayText */\nconst c = 'p-4';"],
  ])('accepted forms: %s', (_name, source) => {
    expect(found(`src/X.${ext(source)}`, source)).toEqual([]);
  });

  // input -> verdict: the prelude of the block around `color: GrayText`; only a top-level `and` conjunction that includes
  // `(forced-colors: active)` is exempt.
  it.each([
    ['@media (forced-colors: active)', true],
    ['@media screen and (forced-colors: active)', true],
    ['@media (forced-colors: active) and (min-width: 0px)', true],
    ['@media (forced-colors:active)and(min-width: 0px)', true],
    ['@media not (forced-colors: active)', false],
    ['@media not(forced-colors: active)', false],
    ['@media (forced-colors: active), (min-width: 0px)', false],
    ['@media (min-width: 0px), (forced-colors: active)', false],
    ['@media (forced-colors: active) or (min-width: 0px)', false],
    ['@media (forced-colors: none)', false],
    ['@media not print and (forced-colors: active)', false],
    ['@media ((forced-colors: active) or (min-width: 0px))', false],
    ['@media (not (forced-colors: active))', false],
    ['@media (min-width: 0px)', false],
    // the case of the keywords and of the feature, the spaces inside the group, any whitespace between the words
    ['@media NOT (forced-colors: active)', false],
    ['@media OR (forced-colors: active)', false],
    ['@media (FORCED-COLORS: ACTIVE)', true],
    ['@media ( forced-colors : active )', true],
    ['@media not\tscreen and (forced-colors: active)', false],
    ['@media screen and\nnot (forced-colors: active)', false],
    ['@media screen\nand (forced-colors: active)', true],
    ['@media (forced-colors: active) and (min-resolution: 1.5dppx)', true],
    // only media query characters: anything else is not a prelude the guard trusts (a false positive at worst)
    ['@media (forced-colors: active); .b', false],
    ['@media (forced-colors: active) and (width = 0px)', false],
    ['@media (forced-colors: active) and [x]', false],
    ['@media (forced-colors: active) and x]', false],
    ["@media (forced-colors: active) and 'x'", false],
    ['@media (forced-colors: active) @x', false],
  ])('the exemption of %s is %s', (prelude, exempt) => {
    const line = prelude.split('\n').length; // the line of `color: GrayText`
    expect(found('src/A.css', `${prelude} { .a { color: GrayText; } }`)).toEqual(exempt ? [] : [`src/A.css:${line} [system-color]`]);
  });

  // input -> verdict: in TS an `@media` prelude never leaves its string, and its block never leaves it either; the lines
  // expected to report `system-color` (an empty list: the colour is exempt).
  it.each([
    ['a class beside an arbitrary @media variant', '<div className="[@media(forced-colors:active)]:p-0 text-[GrayText]" onClick={f} />', [1]],
    ['a child under an arbitrary @media variant', '<div className="[@media(forced-colors:active)]:p-0">\n  <span style={{ color: "GrayText" }} />\n</div>', [2]],
    ['a negated arbitrary @media variant (`_` is a space)', '<div className="[@media_not_(forced-colors:active)]:bg-[Highlight]" onClick={f} />', [1]],
    ['an arbitrary @media variant on the colour itself', 'const c = "[@media(forced-colors:active)]:bg-[Highlight]";', [1]],
    ['an arbitrary @media variant before a brace in the same string', "const c = '[@media(forced-colors:active)]:p-0 {color: GrayText}';", [1]],
    ['a function after a query string, no semicolon', "const q = '@media (forced-colors: active)'\nexport function A() {\n  return <div className=\"text-[GrayText]\" />\n}", [3]],
    ['a function after a query string', "const q = '@media (forced-colors: active)';\nfunction f() { return 'text-[GrayText]'; }", [2]],
    ["a block opened in a '...' string and closed in another", "const a = '@media (forced-colors: active) {';\nconst s = { color: 'GrayText' };\nconst e = '}';", [2]],
    ['a block opened in a "..." string and closed in another', 'const a = "@media (forced-colors: active) {";\nconst s = "text-[GrayText]";\nconst e = "}";', [2]],
    ['a block opened in a template and closed in another', 'const a = `@media (forced-colors: active) {`;\nconst s = `text-[GrayText]`;\nconst e = `}`;', [2]],
    ['a prelude across lines in a template', 'const c = `@media (forced-colors: active)\n{ .a { color: GrayText; } }`;', [2]],
    ['a block in a string, then code', "const c = '@media (forced-colors: active) { .a { color: GrayText; } }';\nconst d = 'text-[GrayText]';", [2]],
    ['a block in a string', "const c = '@media (forced-colors: active) { .a { color: GrayText; } }';", []],
    ['a block in a string, a tab in the prelude', "const c = '@media\t(forced-colors: active) { .a { color: GrayText; } }';", []],
    ['a block in a template across lines', 'const c = `\n@media (forced-colors: active) {\n  .a { color: GrayText; }\n}`;', []],
    ['a block with a decimal in the prelude, in a string', "const c = '@media (forced-colors: active) and (min-resolution: 1.5dppx) { .a { color: GrayText; } }';", []],
    ['an unclosed block at the end of the file, no final newline', "export default '@media (forced-colors: active) { .a { color: GrayText; }'", [1]],
  ])('an @media in TS code: %s', (_name, source, lines) => {
    expect(found('src/A.tsx', source)).toEqual(lines.map((l) => `src/A.tsx:${l} [system-color]`));
  });

  it('a quote inside an @media (forced-colors: active) block in a CSS file stays exempt', () => {
    expect(found('src/A.css', '@media (forced-colors: active) { .a::before { content: "x"; color: GrayText; } }')).toEqual([]);
  });

  it('an @media (forced-colors: active) block across lines in a CSS file stays exempt', () => {
    expect(found('src/A.css', '@media (forced-colors: active) {\n  .a { color: GrayText; }\n  .b { border-color: ButtonBorder; }\n}\n.c { color: GrayText; }')).toEqual(['src/A.css:5 [system-color]']);
  });

  it('two rules on the same line are both counted, one per rule', () => {
    expect(found('src/A.tsx', "const c = 'bg-rop-blue-50/40';").sort()).toEqual(['src/A.tsx:1 [color-alpha-modifier]', 'src/A.tsx:1 [palette-scale]']);
  });

  it('system colours are reported in source order, whatever the scan that found them', () => {
    expect(found('src/A.css', '.a { color: GrayText; }\n.b { outline-color: Highlight; }')).toEqual(['src/A.css:1 [system-color]', 'src/A.css:2 [system-color]']);
  });

  it('without the tokens, every opacity modifier on a rop utility is judged', () => {
    expect(guard.checkSource('src/A.tsx', "const c = 'text-rop-body/6';").map((v) => v.rule)).toEqual([ALPHA]);
  });

  it('every message names its rule, the value and the token family', () => {
    const source = "const c = 'bg-rop-info/10 bg-rop-blue-50 bg-[Highlight]';";
    for (const v of guard.checkSource('src/A.tsx', source, TOKENS)) {
      expect(v.message, v.rule).toContain(v.value);
      expect(v.message, v.rule).toContain('--color-rop-*');
    }
    expect(guard.checkSource('src/A.tsx', source, TOKENS).map((v) => v.rule).sort()).toEqual([ALPHA, 'palette-scale', 'system-color']);
  });

  it('a permanent exception such as a feature query is an allowlist entry, one per value', () => {
    const line = "const q = 'not-supports-[color:color-mix(in_srgb,red,blue)]:x';";
    const source = `${line}\n${line}\n`;
    const entry = (value) => ({ file: 'src/A.ts', rule: 'named-color', value, context: 'not-supports-[color:color-mix(in_srgb,red,blue)]', count: 2, reason: 'a feature query, not a rendered colour' });
    expect(guard.checkSource('src/A.ts', source, TOKENS).map((v) => v.value)).toEqual(['red', 'blue', 'red', 'blue']);
    expect(guard.applyAllowlist(guard.checkSource('src/A.ts', source, TOKENS), [entry('red'), entry('blue')])).toEqual({ violations: [], problems: [] });
  });
});

describe('the shrinking baseline', () => {
  const F = 'src/A.tsx';
  const TWO = "const a = 'bg-rop-info/10';\nconst b = 'bg-rop-info/20';\n";
  const occurrence = (line, value) => `  ${F}:${line} [${ALPHA}] opacity modifier "${value}" on a colour token: use an opaque --color-rop-* token (a *-subtle tint)`;
  const listed = `${occurrence(1, 'bg-rop-info/10')}\n${occurrence(2, 'bg-rop-info/20')}`;
  const stale = 'src/gone/Gone.tsx';
  it.each([
    ['more occurrences than the count', { [F]: { [ALPHA]: 1 } }, [`${F} [${ALPHA}]: 2 occurrence(s), the baseline allows 1: use a token (the baseline only shrinks)\n${listed}`]],
    ['as many occurrences as the count', { [F]: { [ALPHA]: 2 } }, []],
    ['fewer occurrences', { [F]: { [ALPHA]: 3 } }, [`${F} [${ALPHA}]: 2 occurrence(s), the baseline says 3: lower the baseline to 2 (--lower)`]],
    ['a file absent from the baseline', {}, [`${F} [${ALPHA}]: 2 occurrence(s), not in the baseline: use a token (the baseline only shrinks)\n${listed}`]],
    ['a count of 0, and an entry of a rule with no occurrence', { [F]: { 'named-color': 0, [ALPHA]: 2, 'palette-scale': 1 } }, [`${F} [named-color]: a count of 0 in the baseline: remove the entry (--lower does)`, `${F} [palette-scale]: 0 occurrence(s), the baseline says 1: lower the baseline to 0 (--lower)`]],
    ['an entry for a file that no longer exists', { [F]: { [ALPHA]: 2 }, [stale]: { [ALPHA]: 1 } }, [`${stale}: in the baseline but not scanned (removed, renamed or out of scope): remove its entry; for a rename, move the entry to the new path by hand (--lower cannot move it)`]],
  ])('the baseline can only shrink: %s', (_name, baseline, messages) => {
    expect(guard.runGuard(tree({ [F]: TWO }, baseline))).toEqual(messages);
  });

  it('a rule the file has no entry for fails, listing only that rule\'s occurrences', () => {
    const root = tree({ [F]: `${TWO}const s = { color: 'red' };\n` }, { [F]: { [ALPHA]: 2 } });
    expect(guard.runGuard(root)).toEqual([`${F} [named-color]: 1 occurrence(s), not in the baseline: use a token (the baseline only shrinks)\n  ${F}:3 [named-color] named colour "red": use a --color-rop-* token`]);
  });

  it('each message lists only the occurrences of its own file', () => {
    const B = 'src/B.tsx';
    const root = tree({ [F]: "const a = 'bg-rop-info/10';\n", [B]: "\n\nconst b = 'bg-rop-info/20';\n" }, {});
    const messages = guard.runGuard(root);
    expect(messages).toEqual([
      `${B} [${ALPHA}]: 1 occurrence(s), not in the baseline: use a token (the baseline only shrinks)\n${occurrence(3, 'bg-rop-info/20').replace(F, B)}`,
      `${F} [${ALPHA}]: 1 occurrence(s), not in the baseline: use a token (the baseline only shrinks)\n${occurrence(1, 'bg-rop-info/10')}`,
    ].sort());
  });

  it('allowlist problems are reported alongside a baseline', () => {
    const root = tree({ [F]: TWO, 'cfg/allowlist.json': JSON.stringify([
      { file: F, rule: 'named-color', value: 'red', context: 'x', reason: '' },
      { file: F, rule: 'named-color', value: 'blue', context: 'nowhere', reason: 'a long enough reason' },
    ]) }, { [F]: { [ALPHA]: 2 } });
    const messages = guard.runGuard(root);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('has no reason');
    expect(messages[1]).toContain('matches nothing any more');
  });

  it.each([
    ['an empty file', '', /is not valid JSON/],
    ['not JSON', '{', /is not valid JSON/],
    ['an array', '[]', /must be an object/],
    ['null', 'null', /must be an object/],
    ['a file entry that is not an object of rules', `{"${F}": 1}`, /the entry of .* must be an object/],
    ['a file entry that is an array', `{"${F}": [1]}`, /the entry of .* must be an object/],
    ['a negative count', `{"${F}": {"${ALPHA}": -1}}`, /has the count -1: a count is a non-negative integer/],
    ['a non-integer count', `{"${F}": {"${ALPHA}": 1.5}}`, /has the count 1.5/],
    ['a string count', `{"${F}": {"${ALPHA}": "2"}}`, /has the count "2"/],
  ])('an invalid baseline fails, naming the file: %s', (_name, text, reason) => {
    expect(() => parseBaseline(text, 'cfg/baseline.json')).toThrow(new RegExp(`^cfg/baseline\\.json.*${reason.source}`));
    expect(() => guard.runGuard(tree({ [F]: TWO }, text))).toThrow(new RegExp(`^cfg/baseline\\.json.*${reason.source}`));
  });

  it('a valid baseline parses as is, a count of 0 included; a missing one fails and names --init', () => {
    expect(parseBaseline(`{"${F}": {"${ALPHA}": 0, "palette-scale": 3}}`, 'b.json')).toEqual({ [F]: { [ALPHA]: 0, 'palette-scale': 3 } });
    expect(() => guard.runGuard(tree({ [F]: TWO }))).toThrow('cfg/baseline.json does not exist: create it once with --init');
  });

  it('countViolations counts per file and rule, keys sorted', () => {
    const v = [{ file: 'b', rule: 'x' }, { file: 'a', rule: 'y' }, { file: 'a', rule: 'x' }, { file: 'b', rule: 'x' }];
    expect(JSON.stringify(countViolations(v))).toBe('{"a":{"x":1,"y":1},"b":{"x":2}}');
  });
});

describe('lowerBaseline never raises a count', () => {
  const counts = { a: { x: 2 } };
  it('it lowers, keeps equal counts and drops zero and stale entries', () => {
    expect(lowerBaseline({ a: { x: 3, y: 0 }, gone: { x: 1 } }, counts)).toEqual({ refused: [], baseline: { a: { x: 2 } } });
    expect(lowerBaseline({ a: { x: 2 } }, counts)).toEqual({ refused: [], baseline: { a: { x: 2 } } });
  });
  it.each([
    ['a count would rise', { a: { x: 1 } }, 'a [x]: 2 occurrence(s), the baseline allows 1'],
    ['a new rule entry would appear', { a: { y: 1 } }, 'a [x]: 2 occurrence(s), not in the baseline'],
    ['a renamed file (the entry cannot move)', { old: { x: 2 } }, 'a [x]: 2 occurrence(s), not in the baseline'],
  ])('it refuses, writing nothing, when %s', (_name, baseline, entry) => {
    expect(lowerBaseline(baseline, counts)).toEqual({ refused: [entry], baseline: undefined });
  });
});
