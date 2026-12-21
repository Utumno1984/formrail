// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Static guard on the keyboard focus ring (#863). Every ring comes from internal/focus-ring.ts, so a colour or geometry
// change is made in one place. Three rules, each with a failing fixture below:
//   (a) no literal `outline: 2px solid`, or of the width token, outside focus-ring.ts;
//   (b) `--color-rop-primary` never inside an outline declaration (the ring is the focus token);
//   (c) no `outline-none` / `outline-hidden` (its Tailwind v4 name) / `outline-0` / `outline: none` unless the file is in OUTLINE_NONE_ALLOWLIST, which names the
//       element that draws the indicator instead;
//   (d) in forced colours, a colour the library sets on the focus line is `!important`: a class token with a
//       `forced-colors:` variant and a focus state in its variants (`focus-visible`, `data-rop-key-active`) that sets the
//       outline colour (`[outline-color:...]`, `[outline:...]`, `outline-[...]`, `outline-(...)`, `outline-<colour>`) carries
//       the `!` of Tailwind v4, and an `outline`/`outline-color` declaration inside `@media (forced-colors: active)` of a
//       stylesheet carries `!important`. The component classes of the ring declare `Highlight !important` there, so a
//       library colour set on top of one of them (the `HighlightText` of a selected filter pill) loses to the class unless
//       it is `!important` too, and then wins on order; a consumer colour emitted after the class never wins.
// Two baselines only shrink: the allowlist and the files that still use FOCUS_RING_OUTSET (the geometry of the family
// tickets replaces it). An entry that is no longer needed fails the guard, and so does a new one.
// Comments are ignored; the 1px contours of StatusBadge / Avatar / Skeleton / ProgressBar are not a 2px ring.

const srcDir = fileURLToPath(new URL('..', import.meta.url));

/** Shipped sources: not tests, stories, copy-paste examples, nor the ring module itself. */
function shippedFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return shippedFiles(path);
    return /\.(ts|tsx|css)$/.test(entry.name) && !/\.(test|stories|example)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

/** Block and line comments replaced by spaces (strings are not parsed: a `//` inside a class string never occurs). */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\w])\/\/[^\n]*/g, (m, p1: string) => p1 + ' '.repeat(m.length - p1.length));
}

interface Finding {
  rule: 'literal-ring' | 'primary-in-outline' | 'outline-none';
  text: string;
}

const LITERAL_RING = /outline\s*:\s*["'`]?(?:2px|var\(--focus-rop-[^)]*\))[\s_]+solid/g;
// An outline declaration (`outline: ...`, `outline-color: ...`, `[outline:...]`) or an outline colour utility that names the primary:
// the theme utility, the arbitrary value `outline-[...]` and the variable shorthand `outline-(--x)`, with or without a type hint
// (`outline-(color:--x)`). Variants, `!` and an opacity modifier (`/50`) sit outside the matched text.
const PRIMARY_IN_OUTLINE = /outline(?:-color)?\s*:[^;'"`\n]*--color-rop-primary(?![\w-])|(?<![\w-])outline-rop-primary(?![\w-])|outline-\[[^\]\n]*--color-rop-primary(?![\w-])|outline-\((?:[\w-]+:)?--color-rop-primary(?![\w-])/g;
const OUTLINE_NONE = /(?<![\w-])outline-(?:none|hidden|0)(?![\w.-])|outline\s*:\s*(?:none|0)(?![\w.-])|outline-style\s*:\s*none(?![\w-])|outline-width\s*:\s*0(?![\w.-])/g;

/** A focus state among the variants of a class token: the element, a box over it, an item reached from the keyboard. */
const FOCUS_STATE = /focus-visible|rop-key-active/;
/** The utility of a class token that sets the outline colour: not its width, style or offset. */
const OUTLINE_COLOUR_UTILITY = /^!?(?:\[outline(?:-color)?:|outline-(?:\[(?![\d.])|\((?!(?:length|number):)|(?!(?:offset|width|style|none|hidden|solid|dashed|dotted|double)(?:[-!/]|$)|\d)[a-z]))/i;

/** The variants and the utility of a class token: split on the last colon outside brackets and parentheses. */
function splitToken(token: string): { variants: string; utility: string } {
  let depth = 0;
  let last = -1;
  for (let i = 0; i < token.length; i++) {
    const c = token[i];
    if (c === '[' || c === '(') depth++;
    else if (c === ']' || c === ')') depth--;
    else if (c === ':' && depth === 0) last = i;
  }
  return { variants: token.slice(0, last + 1), utility: token.slice(last + 1) };
}

interface ForcedColour {
  text: string;
  important: boolean;
}

/** Rule (d): every colour of a focus line in forced colours, as a class token or as a stylesheet declaration. */
function forcedFocusColours(source: string): ForcedColour[] {
  const text = stripComments(source);
  const found: ForcedColour[] = [];
  for (const token of text.split(/[\s'"`;]+/)) {
    const { variants, utility } = splitToken(token);
    if (!variants.includes('forced-colors:') || !FOCUS_STATE.test(variants) || !OUTLINE_COLOUR_UTILITY.test(utility)) continue;
    found.push({ text: token, important: utility.startsWith('!') || utility.endsWith('!') });
  }
  // A plain stylesheet: the declarations inside each `@media (forced-colors: active)` block, nested rules included.
  for (const m of text.matchAll(/@media\s*\(\s*forced-colors\s*:\s*active\s*\)\s*\{/g)) {
    let depth = 1;
    let end = m.index + m[0].length;
    while (depth > 0 && end < text.length) {
      if (text[end] === '{') depth++;
      else if (text[end] === '}') depth--;
      end++;
    }
    const block = text.slice(m.index + m[0].length, end - 1);
    for (const d of block.matchAll(/(?<![\w-])outline(?:-color)?\s*:\s*([^;{}]+)/g)) {
      found.push({ text: d[0].trim(), important: /!\s*important\s*$/.test(d[1]!) });
    }
  }
  return found;
}

function scan(source: string, options: { ringModule?: boolean } = {}): Finding[] {
  const text = stripComments(source);
  const found: Finding[] = [];
  if (!options.ringModule) for (const m of text.matchAll(LITERAL_RING)) found.push({ rule: 'literal-ring', text: m[0] });
  for (const m of text.matchAll(PRIMARY_IN_OUTLINE)) found.push({ rule: 'primary-in-outline', text: m[0] });
  for (const m of text.matchAll(OUTLINE_NONE)) found.push({ rule: 'outline-none', text: m[0] });
  return found;
}

// File (relative to src) -> number of `outline-none` it may hold, and the element that draws the indicator instead.
const OUTLINE_NONE_ALLOWLIST: Record<string, { count: number; reason: string }> = {
  'internal/focus-ring.ts': { count: 2, reason: 'FOCUS_RING_INSET_DEEP, a tab: its own ::after draws the ring; FOCUS_RING_INSET_CHILD, the child of a box with FOCUS_RING_INSET_OVER_CHILD' },
  'styles/focus-ring-cells.css': { count: 3, reason: 'FOCUS_RING_CELL and FOCUS_RING_CELL_LINK (component classes of the ring module, #1112): the control of a cell whose ::after draws the ring; FOCUS_RING_LABELLED_BOX (rop-focus-labelled-box), the box of a labelled Checkbox, Radio or Switch: its label draws the ring through :has() (FOCUS_RING_LABEL, FOCUS_RING_LABEL_AFTER)' },
  'internal/listbox-styles.ts': { count: 1, reason: 'listbox option under the pointer: its highlighted background; from the keyboard the option has its fill and its bar (FOCUS_RING_ITEM)' },
  'internal/multi-select-styles.ts': { count: 1, reason: 'MultiSelect inner input: the wrapper draws the ring through :has(input:focus-visible)' },
  'tabs/Tabs.tsx': { count: 1, reason: 'a tab focused by a click (data-rop-pointer): a pointer leaves no line' },
  'page-info/page-info-styles.ts': { count: 1, reason: 'PageInfo cards scroller: the root draws its line on its ::after (FOCUS_RING_INSET_OVER_CHILD), above the edge shades' },
  'menu/Menu.tsx': { count: 3, reason: 'Menu content (focus is moved to the items); Menu item, under the pointer (its highlighted background; from the keyboard it has its fill and its bar, FOCUS_RING_ITEM); the item that closes the panel, under the pointer (its highlighted background)' },
};

// Files that still draw today's outside ring (FOCUS_RING_OUTSET; its _WITHIN variant was removed in #1034,
// the pattern still catches it). The family tickets remove them.
const OUTSET_BASELINE = [
  'checkbox/Checkbox.tsx',
  'radio-group/RadioGroup.tsx',
  'switch/Switch.tsx',
];

const USES_OUTSET = /\bFOCUS_RING_OUTSET(?:_WITHIN)?\b(?!_)/;

/** The allowlist against the `outline-none` counts found: a file not listed, an entry whose count drifted (or whose file
 * no longer removes the outline: a shrinking baseline), an entry without a reason. */
function allowlistDrift(counts: Map<string, number>, allowlist: Record<string, { count: number; reason: string }>) {
  return {
    unlisted: [...counts.keys()].filter((p) => !(p in allowlist)),
    stale: Object.entries(allowlist).filter(([p, e]) => counts.get(p) !== e.count).map(([p]) => p),
    unexplained: Object.entries(allowlist).filter(([, e]) => e.reason.trim().length < 20).map(([p]) => p),
  };
}

/** The files that use the outside ring against the baseline: a new user, and a listed file that no longer uses it. */
function baselineDrift(users: string[], baseline: string[]) {
  return { added: users.filter((p) => !baseline.includes(p)).sort(), gone: baseline.filter((p) => !users.includes(p)) };
}

/**
 * The files named by the rows of the focus contract (e2e/helpers/focus-contract.ts), read from its source: the literal
 * lists of `files: [...]`.
 */
function contractFiles(source: string): string[] {
  const lists = [...stripComments(source).matchAll(/\bfiles:\s*\[([^\]]*)\]/g)].map((m) => m[1]!).join(',');
  return [...new Set([...lists.matchAll(/'([^']+)'/g)].map((m) => m[1]!))];
}

const USES_RING = /from\s+'[^']*\/focus-ring'/;

/** The ring module: the constants, and the stylesheet of the component classes some of them name (#1112). */
const RING_MODULE = ['internal/focus-ring.ts', 'styles/focus-ring-cells.css'];

/** Rule (a) over a set of files: only the ring module may hold the literal ring. */
function literalRingOffenders(list: { path: string; text: string }[]): string[] {
  return list.flatMap((f) =>
    scan(f.text, { ringModule: RING_MODULE.includes(f.path) })
      .filter((x) => x.rule === 'literal-ring')
      .map((x) => `${f.path}: ${x.text}`),
  );
}

const rel = (file: string) => file.slice(srcDir.length).split('\\').join('/');

describe('focus ring guard: the shipped sources', () => {
  const files = shippedFiles(srcDir).map((file) => ({ path: rel(file), text: readFileSync(file, 'utf8') }));

  it('scans the package (a broken glob would pass vacuously)', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((f) => f.path === 'internal/focus-ring.ts')).toBe(true);
  });

  it('scans the stylesheets too (tokens.css is among the files)', () => {
    expect(files.some((f) => f.path === 'styles/tokens.css')).toBe(true);
  });

  it('the exemption of rule (a) is limited to the ring module: without it every exported constant is a literal ring', () => {
    const ring = files.find((f) => f.path === 'internal/focus-ring.ts')!;
    // Every constant but the ones joined to another (no `outline: 2px solid` of their own; DISABLED is colour only, #876)
    // and the ones that name a component class (the cells, #1112, the controls, INSET and FILL_LINK, part 6c), whose rings are in the
    // stylesheet (below).
    const constants = [...stripComments(ring.text).matchAll(/export const FOCUS_(?:RING|FILL)_(?!INVALID(?:_WITHIN)?\b|DISABLED(?:_DEEP)?\b|INSET_CLEAR\b|CELL(?:_LINK|_CHOICE)?\b|FILLED(?:_XS)?\b|CONTENT\b|OUTSET\b|LABEL(?:_AFTER)?\b|LABELLED_BOX\b|INSET\b|LINK\b)\w+/g)].length;
    expect(constants).toBeGreaterThan(5);
    expect(scan(ring.text).filter((x) => x.rule === 'literal-ring')).toHaveLength(constants);
    // The findings left are the entries of the rule (c) allowlist.
    expect(scan(ring.text, { ringModule: true })).toEqual(
      Array.from({ length: OUTLINE_NONE_ALLOWLIST['internal/focus-ring.ts']!.count }, () => ({ rule: 'outline-none', text: 'outline-style:none' })),
    );
    // The stylesheet: one literal ring per class that draws a line (CELL, CELL_LINK, the seven classes of the controls, INSET
    // and FILL_LINK, whose transparent contour is there for forced colours),
    // and its rule (c) entries: the two cell rules, then the box of a labelled choice control.
    const sheet = files.find((f) => f.path === 'styles/focus-ring-cells.css')!;
    expect(scan(sheet.text).filter((x) => x.rule === 'literal-ring')).toHaveLength(11);
    expect(scan(sheet.text, { ringModule: true })).toEqual([
      ...Array.from({ length: OUTLINE_NONE_ALLOWLIST['styles/focus-ring-cells.css']!.count - 1 }, () => ({ rule: 'outline-none', text: 'outline-style: none' })),
      { rule: 'outline-none', text: 'outline-style:none' },
    ]);
  });

  it('(a) no literal outline: 2px solid outside the ring module', () => {
    expect(literalRingOffenders(files)).toEqual([]);
  });

  it('(b) no --color-rop-primary inside an outline declaration', () => {
    const offenders = files.flatMap((f) => scan(f.text).filter((x) => x.rule === 'primary-in-outline').map((x) => `${f.path}: ${x.text}`));
    expect(offenders).toEqual([]);
  });

  it('(c) outline: none only where the allowlist names the element that draws the indicator', () => {
    const counts = new Map<string, number>();
    for (const f of files) {
      const n = scan(f.text).filter((x) => x.rule === 'outline-none').length;
      if (n) counts.set(f.path, n);
    }
    const { unlisted, stale, unexplained } = allowlistDrift(counts, OUTLINE_NONE_ALLOWLIST);
    expect(unlisted, 'outline-none without an allowlist entry (name the element that draws the indicator)').toEqual([]);
    expect(stale, 'allowlist entry whose count no longer matches the file: update or remove it').toEqual([]);
    expect(unexplained, 'allowlist entry without a reason').toEqual([]);
  });

  it('(d) in forced colours every colour the library sets on a focus line is !important', () => {
    const all = files.flatMap((f) => forcedFocusColours(f.text).map((x) => ({ ...x, path: f.path })));
    // Not vacuous: the constants, the component classes, the pressed plate of a Button, the selected filter pill.
    expect(all.length).toBeGreaterThan(20);
    for (const path of ['internal/focus-ring.ts', 'styles/focus-ring-cells.css', 'styles/controls.css', 'list-report/list-report-filter-bar-styles.ts']) {
      expect(all.some((x) => x.path === path), path).toBe(true);
    }
    expect(all.filter((x) => !x.important).map((x) => `${x.path}: ${x.text}`)).toEqual([]);
  });

  it('the files using FOCUS_RING_OUTSET are exactly the shrinking baseline', () => {
    const users = files.filter((f) => f.path !== 'internal/focus-ring.ts' && USES_OUTSET.test(stripComments(f.text))).map((f) => f.path);
    const { added, gone } = baselineDrift(users, OUTSET_BASELINE);
    expect(added, 'new use of FOCUS_RING_OUTSET: use the inset family (principle 6)').toEqual([]);
    expect(gone, 'no longer uses FOCUS_RING_OUTSET: remove it from OUTSET_BASELINE').toEqual([]);
  });
});

describe('focus contract: a row for every file with a focus indicator', () => {
  const contract = contractFiles(readFileSync(join(srcDir, '../../../e2e/helpers/focus-contract.ts'), 'utf8'));
  const files = shippedFiles(srcDir).map((file) => ({ path: rel(file), text: stripComments(readFileSync(file, 'utf8')) }));
  const users = files.filter((f) => USES_RING.test(f.text)).map((f) => f.path);

  it('every shipped file that uses a focus constant is in the `files` of a row', () => {
    expect(users.length).toBeGreaterThan(15);
    const missing = users.filter((p) => !contract.includes(p));
    expect(missing, 'add a row to e2e/helpers/focus-contract.ts').toEqual([]);
  });

  it('a row names only shipped files', () => {
    expect(contract.filter((p) => !files.some((f) => f.path === p))).toEqual([]);
  });

  it('reads the literal lists only: not a comment, not another field', () => {
    expect(contractFiles("// files: ['a/A.tsx']\nconst r = { files: ['b/B.tsx', 'c/c.ts'], story: 'd/D.tsx' }; const q = { files: ['b/B.tsx'] };")).toEqual(['b/B.tsx', 'c/c.ts']);
    expect(contractFiles("const r = { story: 'x' };")).toEqual([]);
    expect(USES_RING.test("import { A } from '../internal/focus-ring';")).toBe(true);
    expect(USES_RING.test("import { A } from '../internal/focus';")).toBe(false);
  });
});

describe('focus ring guard: failing fixtures', () => {
  const rules = (source: string, options?: { ringModule?: boolean }) => scan(source, options).map((f) => f.rule);

  it.each([
    ["const c = 'focus-visible:[outline:2px_solid_red]';", 'tailwind arbitrary declaration'],
    ["const c = 'focus-visible:[outline:2px_solid_var(--color-rop-focus)]';", 'even with the focus token'],
    ['.a:focus-visible { outline: 2px solid var(--color-rop-focus); }', 'plain CSS'],
    ['.a { outline:2px solid #000 }', 'no space'],
    ["const c = 'focus-visible:[outline:var(--focus-rop-width)_solid_var(--color-rop-focus)]';", 'the width token'],
    ['.a:focus-visible { outline: var(--focus-rop-width, 2px) solid var(--color-rop-focus); }', 'the width token in plain CSS'],
    ["const s = { outline: '2px solid red' };", 'a style object with quotes'],
    ['const s = { outline: `2px solid red` };', 'a style object with a template'],
  ])('(a) flags a literal ring: %s (%s)', (source) => {
    expect(rules(source)).toContain('literal-ring');
  });

  it('(a) the exemption is the ring module only: the same literal anywhere else is an offender', () => {
    const literal = "export const X = 'focus-visible:[outline:2px_solid_var(--color-rop-focus)]';";
    expect(literalRingOffenders([{ path: 'internal/focus-ring.ts', text: literal }])).toEqual([]);
    expect(
      literalRingOffenders([
        { path: 'button/Button.tsx', text: literal },
        { path: 'internal/other.ts', text: literal },
        { path: 'other/focus-ring.ts', text: literal },
        { path: 'internal/focus-ring.tsx', text: literal },
      ]),
    ).toHaveLength(4);
  });

  it('(a) the ring module itself may hold the literals', () => {
    expect(rules("export const X = 'focus-visible:[outline:2px_solid_var(--color-rop-focus)]';", { ringModule: true })).toEqual([]);
  });

  it.each([
    "const c = 'focus-visible:[outline:1px_solid_var(--color-rop-primary)]';",
    "const c = 'focus-visible:[outline-color:var(--color-rop-primary)]';",
    'a { outline-color: var(--color-rop-primary); }',
    "const c = 'focus-visible:outline-rop-primary';",
    "const c = 'focus-visible:outline-(--color-rop-primary)';",
    "const c = 'focus-visible:outline-[var(--color-rop-primary)]';",
    "const c = 'focus-visible:outline-[color:var(--color-rop-primary)]';",
    "const c = 'outline-[var(--color-rop-primary)]';",
    "const c = 'focus-visible:outline-(color:--color-rop-primary)';",
    "const c = 'outline-(any:--color-rop-primary)';",
    "const c = 'focus-visible:!outline-(color:--color-rop-primary)/50';",
    "const c = 'outline-(color:--color-rop-primary,red)!';",
    "const c = 'outline-rop-primary/50';",
    "const c = '!outline-[color:var(--color-rop-primary)]';",
  ])('(b) flags the primary in an outline: %s', (source) => {
    expect(rules(source)).toContain('primary-in-outline');
  });

  it.each(["const c = 'outline-none';", "const c = 'focus-visible:outline-0';", "const c = 'outline-hidden';", "const c = 'focus-visible:outline-hidden';",
    "const c = 'focus-visible:!outline-hidden';", "const c = 'outline-hidden!';", "const c = 'focus-visible:outline-none!';", "const c = 'focus-visible:[outline-style:none]';", 'a { outline: none; }', 'a { outline:0 }', 'a { outline-style: none }', 'a { outline-width: 0 }'])(
    '(c) flags an outline removal: %s',
    (source) => {
      expect(rules(source)).toContain('outline-none');
    },
  );

  it('(b) does not flag a longer token name, in any outline form', () => {
    expect(rules("const c = 'focus-visible:outline-[var(--color-rop-primary-contrast)]';")).toEqual([]);
    expect(rules("const c = 'focus-visible:outline-(--color-rop-primary-contrast)';")).toEqual([]);
    expect(rules('a { outline-color: var(--color-rop-primary-contrast); }')).toEqual([]);
    expect(rules("const c = 'focus-visible:outline-(color:--color-rop-primary-contrast)';")).toEqual([]);
  });

  it('(b) an arbitrary outline value ends at its bracket: a primary in a later class is not in the outline', () => {
    expect(rules("const c = 'focus-visible:outline-[var(--color-rop-focus)] bg-[var(--color-rop-primary)]';")).toEqual([]);
  });

  it('(c) does not flag a longer value or a non-zero width', () => {
    expect(rules('a { outline-width: 0.5px; outline-style: none-x; outline-width: 1px }')).toEqual([]);
  });

  it('does not flag comments, the 1px contours, the other uses of the primary, or longer names', () => {
    expect(rules('/* outline: 2px solid red; outline-none; --color-rop-primary outline: */')).toEqual([]);
    expect(rules('// outline-none and outline: 2px solid\nconst a = 1;')).toEqual([]);
    expect(rules("const badge = 'outline outline-1 -outline-offset-1 outline-rop-info/40';")).toEqual([]);
    expect(rules("const a = 'bg-rop-primary text-rop-primary border-rop-primary';")).toEqual([]);
    expect(rules("const a = 'outline-offset-2 outline-0.5 outline-none-x outline-hidden-x';")).toEqual([]);
    expect(rules('a { outline-color: var(--color-rop-focus); outline: 1px solid currentColor; }')).toEqual([]);
  });
  const notImportant = (source: string) => forcedFocusColours(source).filter((x) => !x.important).map((x) => x.text);

  it.each([
    ["const c = 'forced-colors:aria-checked:focus-visible:[outline-color:HighlightText]';", 'a colour on top of a focus class'],
    ["const c = 'forced-colors:focus-visible:[outline-color:Highlight] x';", 'the element'],
    ["const c = 'forced-colors:focus-visible:after:[outline-color:Highlight]';", 'its ::after'],
    ["const c = 'forced-colors:has-[input:focus-visible]:[outline-color:Highlight]';", 'a box over its input'],
    ["const c = 'forced-colors:[&:is(:focus-visible,[data-rop-key-active]):not([data-rop-pointer]_*)]:[outline-color:Highlight]';", 'an item from the keyboard'],
    ["const c = 'forced-colors:data-[rop-key-active]:[outline-color:Highlight]';", 'an item marked active from the keyboard, without the focus'],
    ["const c = 'forced-colors:focus-visible:[outline:2px_solid_Highlight]';", 'the shorthand'],
    ["const c = 'forced-colors:focus-visible:outline-[Highlight]';", 'an arbitrary value'],
    ["const c = 'forced-colors:focus-visible:outline-(--x)';", 'a variable'],
    ["const c = 'forced-colors:focus-visible:outline-rop-focus';", 'a theme colour'],
    ["  @apply forced-colors:focus-visible:[outline-color:Highlight];", 'an @apply list'],
    ['@media (forced-colors: active) { .a:focus-visible { outline-color: Highlight; } }', 'a stylesheet'],
    ['.a:focus-visible { @media (forced-colors: active) { outline: 2px solid Highlight; } }', 'a nested stylesheet block'],
  ])('(d) flags a forced-colours focus colour without !: %s (%s)', (source) => {
    expect(notImportant(source)).toHaveLength(1);
  });

  it('(d) the important forms, the other outline properties, a contour without focus and comments are not flagged', () => {
    expect(notImportant("const c = 'forced-colors:aria-checked:focus-visible:[outline-color:HighlightText]!';")).toEqual([]);
    expect(notImportant("const c = 'forced-colors:focus-visible:![outline-color:Highlight]';")).toEqual([]);
    expect(notImportant("const c = 'forced-colors:focus-visible:outline-[Highlight]!';")).toEqual([]);
    expect(notImportant('@media (forced-colors: active) { .a:focus-visible { outline-color: Highlight !important; } }')).toEqual([]);
    expect(forcedFocusColours('@media (forced-colors: active) { .a:focus-visible { outline-color: Highlight !important; } }')).toHaveLength(1);
    const others = "const c = 'forced-colors:focus-visible:[outline-width:2px] forced-colors:focus-visible:-outline-offset-3 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-[3px] forced-colors:focus-visible:[outline-style:none] forced-colors:focus-visible:after:hidden';";
    expect(forcedFocusColours(others)).toEqual([]);
    // The 1px contour of a ProgressBar or a Skeleton is not a focus line, and a focus colour outside forced colours is not this rule's.
    expect(forcedFocusColours("const c = 'forced-colors:[outline-color:CanvasText] forced-colors:[outline:1px_solid_CanvasText] focus-visible:[outline-color:var(--color-rop-focus)]';")).toEqual([]);
    expect(forcedFocusColours('.a:focus-visible { outline-color: red; } @media (forced-colors: active) { .b { inset: 2px; } }')).toEqual([]);
    expect(forcedFocusColours("/* forced-colors:focus-visible:[outline-color:Highlight] */ // forced-colors:focus-visible:[outline-color:Highlight]\nconst a = 1;")).toEqual([]);
  });

  it('(c) shrinking allowlist: a file not listed, a count that drifted, a file that no longer needs it, a missing reason', () => {
    const reason = 'the wrapper draws the indicator through :has(:focus-visible)';
    const list = { 'a.ts': { count: 1, reason }, 'b.ts': { count: 2, reason }, 'c.ts': { count: 1, reason }, 'd.ts': { count: 1, reason: ' ' } };
    const drift = allowlistDrift(new Map([['a.ts', 1], ['b.ts', 1], ['d.ts', 1], ['new.ts', 1]]), list);
    expect(drift).toEqual({ unlisted: ['new.ts'], stale: ['b.ts', 'c.ts'], unexplained: ['d.ts'] });
    expect(allowlistDrift(new Map([['a.ts', 1]]), { 'a.ts': { count: 1, reason } })).toEqual({ unlisted: [], stale: [], unexplained: [] });
  });

  it('shrinking FOCUS_RING_OUTSET baseline: a new user and a file that no longer uses it both fail', () => {
    expect(baselineDrift(['a.tsx', 'new.tsx'], ['a.tsx', 'gone.tsx'])).toEqual({ added: ['new.tsx'], gone: ['gone.tsx'] });
    expect(baselineDrift(['a.tsx'], ['a.tsx'])).toEqual({ added: [], gone: [] });
  });

  it('the OUTSET usage pattern matches both outside constants (the removed _WITHIN too) and nothing longer', () => {
    expect(USES_OUTSET.test('cn(FOCUS_RING_OUTSET, x)')).toBe(true);
    expect(USES_OUTSET.test('cn(FOCUS_RING_OUTSET_WITHIN)')).toBe(true);
    expect(USES_OUTSET.test('cn(FOCUS_RING_OUTSET_OTHER)')).toBe(false);
    expect(USES_OUTSET.test('cn(FOCUS_RING_INSET)')).toBe(false);
  });
});
