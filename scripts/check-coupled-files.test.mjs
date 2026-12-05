import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BUDGET_FILE_RE,
  CN_BUDGET_FILE,
  INTRODUCTION_BASELINES,
  UPDATE_COMMAND,
  evaluateCoupledFiles,
  formatBytes,
  printedChanges,
  printedSizes,
} from './check-coupled-files.mjs';
import { BUDGET_FILES, formatBytes as pageFormatBytes, sizeSummary } from '../.storybook/free-and-pro.ts';

// Ticket #885: a printed size of a bundle-budget*.json changes only together with the introduction--docs baselines.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(ROOT, 'scripts', 'check-coupled-files.mjs');
const CORE = 'packages/core/bundle-budget.json';
const ENGINE = 'packages/pro/bundle-budget.engine.json';
const [DESKTOP, TABLET, MOBILE] = INTRODUCTION_BASELINES;

/** A budget file text: `{ name: baseline }` -> the committed JSON shape (limit = baseline + 10 %). */
const budget = (sizes, extra = {}) =>
  `${JSON.stringify(
    {
      $comment: 'Minified+gzip bytes per public import.',
      version: 1,
      ...extra,
      exports: Object.fromEntries(Object.entries(sizes).map(([name, b]) => [name, { baseline: b, limit: Math.round(b * 1.1) }])),
    },
    null,
    2,
  )}\n`;

const CORE_BASE = { Button: 12000, cn: 10812, Accordion: 18424, Tooltip: 30100 };
const ENGINE_BASE = { computeRebase: 3800, inferSegmentLabel: 246, useFormRebase: 6120 };

/** Readers over two `{ path: text }` maps (a missing path reads as null, like `git show` of an absent file). */
const readers = (base, head) => [(p) => head[p] ?? null, (p) => base[p] ?? null];

const evaluate = (files, base, head) => evaluateCoupledFiles(files, ...readers(base, head));
const modified = (path) => ({ status: 'M', path });

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [246, '246 B'],
    [999, '999 B'],
    [1000, '1.0 kB'],
    [10812, '10.8 kB'],
    [18449, '18.4 kB'],
    [18450, '18.4 kB'],
    [18451, '18.5 kB'],
  ])('%i prints as %s, exactly as the Introduction does', (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
    expect(pageFormatBytes(bytes)).toBe(text);
  });
});

describe('printedSizes', () => {
  it('prints the count, the smallest and the largest import of a budget file', () => {
    expect(printedSizes(ENGINE, budget(ENGINE_BASE))).toEqual({
      count: '3',
      smallest: 'inferSegmentLabel 246 B',
      largest: 'useFormRebase 6.1 kB',
    });
  });

  it('adds the cn size only for the core file', () => {
    expect(printedSizes(CORE, budget(CORE_BASE))).toEqual({
      count: '4',
      smallest: 'cn 10.8 kB',
      largest: 'Tooltip 30.1 kB',
      cn: '10.8 kB',
    });
    expect(printedSizes('packages/pro/bundle-budget.json', budget(CORE_BASE))).not.toHaveProperty('cn');
  });

  it('marks a core file without cn', () => {
    expect(printedSizes(CORE, budget({ Button: 12000 })).cn).toBe('absent');
  });

  it('breaks a size tie by name, as sizeSummary does', () => {
    expect(printedSizes(ENGINE, budget({ b: 500, a: 500, d: 900, c: 900 }))).toEqual({
      count: '4',
      smallest: 'a 500 B',
      largest: 'd 900 B',
    });
  });

  it.each([
    ['null (absent on that side)', null, 'absent'],
    ['undefined', undefined, 'absent'],
    ['not JSON', '{ nope', 'unreadable'],
    ['JSON null', 'null', 'unreadable'],
    ['no exports', '{"version":1}', 'unreadable'],
    ['exports as an array', '{"exports":[]}', 'unreadable'],
    ['exports as a string', '{"exports":"x"}', 'unreadable'],
    ['exports as a number', '{"exports":5}', 'unreadable'],
    ['exports null', '{"exports":null}', 'unreadable'],
    ['an entry without baseline', '{"exports":{"a":{"limit":3}}}', 'unreadable'],
    ['an entry that is null', '{"exports":{"a":null}}', 'unreadable'],
    ['a baseline as a string', '{"exports":{"a":{"baseline":"12"}}}', 'unreadable'],
    ['an empty exports object', '{"exports":{}}', 'no import'],
  ])('collapses %s to a single state', (_label, text, state) => {
    expect(printedSizes(CORE, text)).toEqual({ file: state });
  });
});

describe('printedChanges', () => {
  it('ignores the limit, version and $comment fields', () => {
    const base = budget(ENGINE_BASE);
    const head = budget(ENGINE_BASE, { version: 2, $comment: 'other' }).replace('"limit": 4180', '"limit": 9999');
    expect(head).not.toBe(base);
    expect(printedChanges(ENGINE, base, head)).toEqual([]);
  });

  it('ignores a size whose printed text does not change', () => {
    expect(printedChanges(ENGINE, budget(ENGINE_BASE), budget({ ...ENGINE_BASE, useFormRebase: 6149 }))).toEqual([]);
  });

  it('ignores a change of an import that is neither the smallest nor the largest (its row is in a closed <details>)', () => {
    expect(printedChanges(ENGINE, budget(ENGINE_BASE), budget({ ...ENGINE_BASE, computeRebase: 5000 }))).toEqual([]);
  });

  it('ignores the order of the exports', () => {
    const reversed = Object.fromEntries(Object.entries(ENGINE_BASE).reverse());
    expect(printedChanges(ENGINE, budget(ENGINE_BASE), budget(reversed))).toEqual([]);
  });

  it('names every printed field that changes, with its before and after text', () => {
    expect(printedChanges(CORE, budget(CORE_BASE), budget({ ...CORE_BASE, cn: 11020, Tooltip: 31000 }))).toEqual([
      `${CORE}: smallest cn 10.8 kB → cn 11.0 kB`,
      `${CORE}: largest Tooltip 30.1 kB → Tooltip 31.0 kB`,
      `${CORE}: cn 10.8 kB → 11.0 kB`,
    ]);
  });

  it('sees a new import through the count', () => {
    expect(printedChanges(ENGINE, budget(ENGINE_BASE), budget({ ...ENGINE_BASE, newHook: 3000 }))).toEqual([`${ENGINE}: count 3 → 4`]);
  });

  it('sees an added file and a deleted file', () => {
    expect(printedChanges(ENGINE, null, budget({ a: 10 }))).toEqual([
      `${ENGINE}: file absent → (none)`,
      `${ENGINE}: count (none) → 1`,
      `${ENGINE}: smallest (none) → a 10 B`,
      `${ENGINE}: largest (none) → a 10 B`,
    ]);
    expect(printedChanges(ENGINE, budget({ a: 10 }), null)[0]).toBe(`${ENGINE}: count 1 → (none)`);
  });

  it('sees a file that becomes unreadable', () => {
    expect(printedChanges(ENGINE, budget(ENGINE_BASE), '{ broken')).toContain(`${ENGINE}: file (none) → unreadable`);
  });

  it('finds no change between two identical unreadable sides', () => {
    expect(printedChanges(ENGINE, '{ broken', '{ also broken')).toEqual([]);
  });
});

describe('evaluateCoupledFiles', () => {
  const base = { [CORE]: budget(CORE_BASE), [ENGINE]: budget(ENGINE_BASE) };
  const printedHead = { ...base, [CORE]: budget({ ...CORE_BASE, cn: 11020 }) };

  it('passes when a printed size changes together with the three introduction--docs baselines', () => {
    const r = evaluate([modified(CORE), modified(DESKTOP), modified(TABLET), modified(MOBILE)], base, printedHead);
    expect(r.ok).toBe(true);
    expect(r.missing).toEqual([]);
    expect(r.message).toContain(`${CORE}: cn 10.8 kB → 11.0 kB`);
    expect(r.message).not.toContain('Not regenerated');
  });

  it('fails when a printed size changes and no baseline does, naming the change, the missing baselines and the command', () => {
    const r = evaluate([modified(CORE), modified('scripts/other.mjs')], base, printedHead);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(INTRODUCTION_BASELINES);
    expect(r.changes).toEqual([`${CORE}: smallest cn 10.8 kB → cn 11.0 kB`, `${CORE}: cn 10.8 kB → 11.0 kB`]);
    for (const path of INTRODUCTION_BASELINES) expect(r.message).toContain(`  - ${path}`);
    expect(r.message).toContain(`  - ${CORE}: cn 10.8 kB → 11.0 kB`);
    expect(r.message).toContain(UPDATE_COMMAND);
  });

  it('fails when the only baseline change is a deletion', () => {
    const r = evaluate([modified(CORE), { status: 'D', path: DESKTOP }], base, printedHead);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(INTRODUCTION_BASELINES);
  });

  it.each([
    ['T', 'a type change, e.g. the baseline replaced by a symlink'],
    ['U', 'an unmerged path'],
  ])('fails when the only baseline change has status %s (%s)', (status) => {
    const r = evaluate([modified(CORE), { status, path: DESKTOP }], base, printedHead);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(INTRODUCTION_BASELINES);
  });

  it('counts only an added or modified baseline, whatever other status git reports', () => {
    const r = evaluate(
      [modified(CORE), { status: 'T', path: DESKTOP }, { status: 'U', path: TABLET }, { status: 'D', path: MOBILE }],
      base,
      printedHead,
    );
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(INTRODUCTION_BASELINES);
  });

  it('passes on an added baseline (a string entry counts as added)', () => {
    expect(evaluate([modified(CORE), DESKTOP], base, printedHead).ok).toBe(true);
    expect(evaluate([modified(CORE), { status: 'A', path: MOBILE }], base, printedHead).ok).toBe(true);
  });

  it('counts an entry without a status as added', () => {
    expect(evaluate([modified(CORE), { path: TABLET }], base, printedHead).ok).toBe(true);
  });

  it('does not count another story baseline', () => {
    const other = 'e2e/visual/__screenshots__/visual-desktop/introduction--other.png';
    expect(evaluate([modified(CORE), modified(other)], base, printedHead).ok).toBe(false);
  });

  it('passes with some baselines regenerated, naming the ones that were not', () => {
    const r = evaluate([modified(CORE), modified(DESKTOP), modified(TABLET)], base, printedHead);
    expect(r.ok).toBe(true);
    expect(r.missing).toEqual([MOBILE]);
    expect(r.message).toContain('Not regenerated');
    expect(r.message).toContain(`  - ${MOBILE}`);
  });

  it('passes on an unrelated change', () => {
    const r = evaluate([modified('packages/core/src/button/Button.tsx'), modified('docs/a.md')], base, base);
    expect(r).toEqual({
      ok: true,
      message: 'No bundle-budget*.json changed: the introduction--docs baselines are not required.',
      changes: [],
      missing: [],
    });
  });

  it('passes when a budget file changes only in fields the page does not print', () => {
    const head = { ...base, [ENGINE]: budget({ ...ENGINE_BASE, computeRebase: 3900 }) };
    const r = evaluate([modified(ENGINE)], base, head);
    expect(r.ok).toBe(true);
    expect(r.message).toContain(`bundle-budget*.json changed (${ENGINE}), but no size the Introduction prints did`);
  });

  it('checks every bundle-budget*.json of every package, not only the core one', () => {
    const head = { ...base, [ENGINE]: budget({ ...ENGINE_BASE, useFormRebase: 7000 }) };
    const r = evaluate([modified(ENGINE)], base, head);
    expect(r.ok).toBe(false);
    expect(r.changes).toEqual([`${ENGINE}: largest useFormRebase 6.1 kB → useFormRebase 7.0 kB`]);
  });

  it('fails when a budget file is deleted', () => {
    expect(evaluate([{ status: 'D', path: ENGINE }], base, { [CORE]: base[CORE] }).ok).toBe(false);
  });

  it('ignores a JSON file that is not a bundle budget', () => {
    const files = ['packages/core/package.json', 'packages/core/bundle-budget.json.bak', 'bundle-budget.json', 'packages/core/src/bundle-budget.json'];
    const head = Object.fromEntries(files.map((f) => [f, budget({ a: 1 })]));
    expect(evaluate(files, {}, head).ok).toBe(true);
  });
});

describe('BUDGET_FILE_RE', () => {
  it.each([
    [CORE, true],
    [ENGINE, true],
    ['packages/pro/bundle-budget.react-hook-form.json', true],
    ['packages/core/bundle-budget.json.bak', false],
    ['packages/core/bundle-budgets.json', false],
    ['packages/core/src/bundle-budget.json', false],
    ['bundle-budget.json', false],
    ['xpackages/core/bundle-budget.json', false],
  ])('%s -> %s', (path, matches) => {
    expect(BUDGET_FILE_RE.test(path)).toBe(matches);
  });
});

// The script mirrors the page's computation because the CI job that runs it has no node_modules. These tests keep
// the mirror and the coupling it assumes in line with the Introduction.
describe('agreement with the Introduction', () => {
  const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
  const onDisk = readdirSync(join(ROOT, 'packages')).flatMap((pkg) =>
    readdirSync(join(ROOT, 'packages', pkg))
      .map((name) => `packages/${pkg}/${name}`)
      .filter((p) => BUDGET_FILE_RE.test(p)),
  );

  it('every bundle-budget*.json the script checks is a file the Introduction prints, and the other way round', () => {
    expect(onDisk.sort()).toEqual(BUDGET_FILES.map((entry) => entry.file).sort());
  });

  it('prints, for every committed budget file, what sizeSummary computes', () => {
    const summary = sizeSummary(BUDGET_FILES.map(({ specifier, file }) => ({ specifier, budget: JSON.parse(read(file)) })));
    for (const [i, { file }] of BUDGET_FILES.entries()) {
      const { count, smallest, largest } = printedSizes(file, read(file));
      const entry = summary[i];
      expect({ count, smallest, largest }).toEqual({
        count: String(entry.count),
        smallest: `${entry.smallest.name} ${pageFormatBytes(entry.smallest.bytes)}`,
        largest: `${entry.largest.name} ${pageFormatBytes(entry.largest.bytes)}`,
      });
    }
  });

  it('agrees with sizeSummary on ties and on a single import', () => {
    for (const sizes of [{ b: 500, a: 500, d: 900, c: 900 }, { only: 42 }, { Z: 7, a: 7 }]) {
      const [entry] = sizeSummary([{ specifier: 'x', budget: JSON.parse(budget(sizes)) }]);
      expect(printedSizes(ENGINE, budget(sizes))).toEqual({
        count: String(entry.count),
        smallest: `${entry.smallest.name} ${pageFormatBytes(entry.smallest.bytes)}`,
        largest: `${entry.largest.name} ${pageFormatBytes(entry.largest.bytes)}`,
      });
    }
  });

  it('breaks a tie with the English collation of sizeSummary, whatever the locale of the process', () => {
    // Swedish sorts `ä` after `z`; English sorts it with `a`, as the page (`localeCompare(…, 'en')`) does.
    const code = `import { printedSizes } from ${JSON.stringify(script)};
console.log(JSON.stringify(printedSizes('x', JSON.stringify({ exports: { zeta: { baseline: 7 }, 'äpple': { baseline: 7 } } }))));`;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      encoding: 'utf8',
      env: { ...process.env, LC_ALL: 'sv_SE.UTF-8', LANG: 'sv_SE.UTF-8' },
    });
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual({ count: '2', smallest: 'äpple 7 B', largest: 'zeta 7 B' });
    const [entry] = sizeSummary([{ specifier: 'x', budget: { exports: { zeta: { baseline: 7, limit: 8 }, äpple: { baseline: 7, limit: 8 } } } }]);
    expect(entry.smallest.name).toBe('äpple');
  });

  it('the Introduction prints the cn size from the core budget file', () => {
    const blocks = read('.storybook/free-and-pro-blocks.tsx');
    expect(blocks).toContain(`import coreBudget from '../${CN_BUDGET_FILE}';`);
    expect(blocks).toContain('const cn = coreBudget.exports.cn;');
    expect(read('.storybook/Introduction.mdx')).toContain('<CnSize />');
  });

  it('the per-import rows are in a <details> that the page renders closed', () => {
    expect(read('.storybook/free-and-pro-blocks.tsx')).toContain('<details data-testid="size-every-import">');
  });

  it('the three introduction--docs baselines exist', () => {
    expect(INTRODUCTION_BASELINES).toHaveLength(3);
    for (const path of INTRODUCTION_BASELINES) expect(existsSync(join(ROOT, path))).toBe(true);
  });
});

describe('CLI (real git repository)', () => {
  let dir;
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  const write = (rel, content) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), content);
  };
  const commit = (message) => {
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };
  const run = (baseRef = 'main') =>
    spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', env: { ...process.env, BASE_REF: baseRef } });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'coupled-files-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 'T');
    git('config', 'commit.gpgsign', 'false');
    write(CORE, budget(CORE_BASE));
    write(ENGINE, budget(ENGINE_BASE));
    for (const path of INTRODUCTION_BASELINES) write(path, 'png v1\n');
    commit('base');
    git('switch', '-q', '-c', 'feature');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('coupled change present: passes', () => {
    write(CORE, budget({ ...CORE_BASE, cn: 11020 }));
    for (const path of INTRODUCTION_BASELINES) write(path, 'png v2\n');
    commit('budget and baselines');
    const r = run();
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`${CORE}: cn 10.8 kB → 11.0 kB`);
    expect(r.stdout).toContain('..HEAD (committed changes only)');
  });

  it('baseline missing: fails and names the missing baselines', () => {
    write(CORE, budget({ ...CORE_BASE, cn: 11020 }));
    commit('budget only');
    const r = run();
    expect(r.status).toBe(1);
    for (const path of INTRODUCTION_BASELINES) expect(r.stderr).toContain(path);
    expect(r.stderr).toContain('..HEAD (committed changes only)');
  });

  it('a budget file added by the PR is a printed change, reported without a git error on stderr', () => {
    write('packages/pro/bundle-budget.new-entry.json', budget({ a: 10 }));
    commit('new budget file');
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('packages/pro/bundle-budget.new-entry.json: file absent → (none)');
    expect(r.stderr).not.toContain('fatal:');
  });

  it('unrelated change: passes', () => {
    write('packages/core/src/button.tsx', 'export {};\n');
    write(ENGINE, budget({ ...ENGINE_BASE, computeRebase: 3900 }));
    commit('unrelated');
    expect(run().status).toBe(0);
  });

  it('reads only committed changes: an uncommitted budget edit is not seen', () => {
    write(CORE, budget({ ...CORE_BASE, cn: 11020 }));
    expect(run().status).toBe(0);
  });

  it('diffs against the merge-base: a printed change on the base branch alone does not count', () => {
    write('docs/a.md', 'a\n');
    commit('feature');
    git('switch', '-q', 'main');
    write(CORE, budget({ ...CORE_BASE, cn: 11020 }));
    commit('main moves on');
    git('switch', '-q', 'feature');
    expect(run().status).toBe(0);
  });

  it('diffs against origin/main when BASE_REF is not set', () => {
    const env = { ...process.env };
    delete env.BASE_REF;
    const missing = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', env });
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain('Cannot compute the merge-base with origin/main');
    git('update-ref', 'refs/remotes/origin/main', 'main');
    write(CORE, budget({ ...CORE_BASE, cn: 11020 }));
    commit('budget only');
    const failed = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8', env });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain(MOBILE);
  });

  it('exits with code 2 when BASE_REF does not exist', () => {
    const r = run('origin/does-not-exist');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('Cannot compute the merge-base with origin/does-not-exist');
  });
});
