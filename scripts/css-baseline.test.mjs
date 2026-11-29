// The CSS Baseline check (spec §1.13.6, #813): the shared configuration (scripts/css-baseline-config.mjs), the
// reviewed allowlist and the compiled-CSS script (scripts/css-baseline.mjs).
import { afterEach, describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CSS_BASELINE_ALLOWLIST } from './css-baseline.allowlist.mjs';
import { ruleOptions } from './css-baseline-config.mjs';
import { checkAllowlist, compiledStylesheets, enclosingClass, lintCss, run, unusedEntries } from './css-baseline.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts/css-baseline.mjs');
const TAILWIND = join(ROOT, 'node_modules/.bin/tailwindcss');
const dirs = [];
const tempDir = (prefix) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const messagesOf = async (code, options) => (await lintCss(code, options)).map((m) => m.message);

describe('the configuration: css/use-baseline at "widely" plus formrail-css/baseline-gaps', () => {
  it('fails on animation-timeline outside @supports and names the feature', async () => {
    const messages = await messagesOf('.a { animation-timeline: scroll(); }');
    expect(messages).toEqual(["Property 'animation-timeline' is not a widely available baseline feature."]);
  });

  it('passes with the same declaration inside @supports (animation-timeline: scroll())', async () => {
    expect(await messagesOf('@supports (animation-timeline: scroll()) { .a { animation-timeline: scroll(); } }')).toEqual([]);
  });

  it('passes on Widely available features: color-mix(), @container, @layer, nesting', async () => {
    const css = `@layer x { .a { color: color-mix(in srgb, red 50%, white); & .b { color: red; } } }
      @container (width > 20rem) { .a { display: grid; } }`;
    expect(await messagesOf(css)).toEqual([]);
  });

  it('treats the negative branch of @supports not (...) as the fallback: it is not a guard', async () => {
    const messages = await messagesOf('@supports not (animation-timeline: scroll()) { .a { animation-timeline: scroll(); } }');
    expect(messages).toEqual(["Property 'animation-timeline' is not a widely available baseline feature."]);
  });

  it('counts both features of @supports (a) and (b) as guarded', async () => {
    const css = `@supports (animation-timeline: scroll()) and (view-transition-name: x) {
      .a { animation-timeline: scroll(); view-transition-name: x; } }`;
    expect(await messagesOf(css)).toEqual([]);
    // Each alone guards only itself.
    const one = await messagesOf('@supports (animation-timeline: scroll()) { .a { view-transition-name: x; } }');
    expect(one).toEqual(["Property 'view-transition-name' is not a widely available baseline feature."]);
  });

  it('reports a feature guarded by a different feature (a proxy test), unless an "ignorable" entry allows it', async () => {
    const css = '@supports (transition-behavior: allow-discrete) { .a { @starting-style { opacity: 0; } } }';
    expect(await messagesOf(css)).toEqual(["At-rule '@starting-style' is not a widely available baseline feature."]);
    const ignorable = [{ list: 'ignorable', kind: 'atRule', name: 'starting-style', probe: '', reason: 'fixture' }];
    expect(await messagesOf(css, { entries: ignorable })).toEqual([]);
  });

  it('reports nothing for @media (prefers-reduced-motion: reduce)', async () => {
    expect(await messagesOf('@media (prefers-reduced-motion: reduce) { .a { transition: none; animation: none; } }')).toEqual([]);
  });

  it('checks declarations directly inside an at-rule nested in a rule (how Tailwind compiles variants)', async () => {
    for (const css of [
      '.a { @media (width >= 40rem) { animation-timeline: scroll(); } }',
      '.a { @container (width > 1px) { animation-timeline: scroll(); } }',
      '.a { &:hover { animation-timeline: scroll(); } }',
    ]) {
      expect(await messagesOf(css), css).toEqual(["Property 'animation-timeline' is not a widely available baseline feature."]);
    }
    expect(await messagesOf('.a { @supports (animation-timeline: scroll()) { animation-timeline: scroll(); } }')).toEqual([]);
    expect(await messagesOf('.a { @supports not (animation-timeline: scroll()) { animation-timeline: scroll(); } }')).toHaveLength(1);
  });

  it('checks functions nested inside another function, honouring @supports', async () => {
    expect(await messagesOf('.a { width: min(10rem, anchor-size(width)); }')).toEqual([
      "Function 'anchor-size' is not a widely available baseline feature.",
    ]);
    expect(await messagesOf('.a { color: color-mix(in oklab, light-dark(red, blue) 50%, white); }')).toEqual([
      "Function 'light-dark' is not a widely available baseline feature.",
    ]);
    expect(await messagesOf('@supports (width: anchor-size(width)) { .a { width: min(10rem, anchor-size(width)); } }')).toEqual([]);
    // A not-Widely property is reported once, not again for its nested parts.
    expect(await messagesOf('.a { animation-timeline: view(block calc(1px + anchor-size(width))); }')).toHaveLength(1);
  });

  describe('vendor-prefixed names: treated per the data, never allowed silently', () => {
    it('reports a prefixed property, value or selector that the data does not know', async () => {
      const messages = await messagesOf('.a { -webkit-mask-composite: xor; display: -webkit-inline-box; } .a::-webkit-slider-thumb { color: red; }');
      expect(messages).toEqual([
        expect.stringContaining("Vendor-prefixed property '-webkit-mask-composite'"),
        expect.stringContaining("Vendor-prefixed value '-webkit-inline-box' of property 'display'"),
        expect.stringContaining("Vendor-prefixed selector '::-webkit-slider-thumb'"),
      ]);
    });

    it('also reports a prefixed at-rule and a prefixed function', async () => {
      const messages = await messagesOf('@-webkit-keyframes x { to { opacity: 0; } } .a { background-image: -webkit-image-set(url(a.png) 1x); }');
      expect(messages).toEqual([
        expect.stringContaining("Vendor-prefixed at-rule '@-webkit-keyframes'"),
        expect.stringContaining("Vendor-prefixed function '-webkit-image-set()'"),
      ]);
    });

    it('applies the data to a prefixed name it knows (-webkit-text-fill-color is Widely available)', async () => {
      expect(await messagesOf('.a { -webkit-text-fill-color: red; }')).toEqual([]);
    });

    it('accepts a prefixed name guarded by @supports or listed in the allowlist', async () => {
      expect(await messagesOf('@supports (-webkit-mask-composite: xor) { .a { -webkit-mask-composite: xor; } }')).toEqual([]);
      expect(await messagesOf('@supports selector(::-webkit-slider-thumb) { .a::-webkit-slider-thumb { color: red; } }')).toEqual([]);
      expect(await messagesOf('.a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }')).toEqual([]);
      expect(await messagesOf('.a { -webkit-line-clamp: 2; }', { entries: [] })).toHaveLength(1);
    });

    it('does not read the property names of transition-property as values', async () => {
      expect(await messagesOf('.a { transition-property: opacity, -webkit-backdrop-filter, backdrop-filter; }')).toEqual([]);
    });
  });

  it('allows fit-content() only in the grid track lists of its entry', async () => {
    expect(await messagesOf('.a { grid-template-columns: fit-content(40%) minmax(0, 1fr); }')).toEqual([]);
    expect(await messagesOf('.a { width: fit-content(40%); }')).toEqual([
      "Function 'fit-content()' is allowlisted only in grid-template-columns, grid-template-rows, not in 'width' (scripts/css-baseline.allowlist.mjs).",
    ]);
    expect(await messagesOf('.a { grid-template-columns: repeat(2, fit-content(10rem)); }')).toEqual([]);
  });

  it('parses the Tailwind v4 syntax (@theme, @utility, @source, @custom-variant, @apply) without errors', async () => {
    const css = `@source '../';
      @source not '../**/*.stories.*';
      @custom-variant rop-hover (&:hover);
      @theme { --color-rop-x: #fff; --spacing-rop-y: 1rem; }
      @utility rop-z { color: var(--color-rop-x); }
      .a { @apply flex items-center; }`;
    // Strict parsing: nothing is recovered as raw text.
    expect(await lintCss(css, { tolerant: false })).toEqual([]);
    // And the rule still sees the declarations around them.
    expect(await messagesOf(`${css} @utility rop-t { animation-timeline: scroll(); }`)).toHaveLength(1);
  });

  it('recovers, in the sources, what the Tailwind syntax cannot read, and checks the rest of the file', async () => {
    const css = `@import 'tailwindcss/theme.css' layer(rop.theme) theme(inline);
      @theme { --x: 1px; @keyframes rop-k { to { opacity: 0; } } }
      .a { @apply @container min-w-0 [overflow-wrap:anywhere]; }
      .b { animation-timeline: scroll(); }`;
    expect((await lintCss(css, { tolerant: false })).some((m) => m.fatal)).toBe(true);
    // The sources are linted tolerant (eslint.config.js): no parse error, and the feature after them is reported.
    expect(await messagesOf(css, { tolerant: true })).toEqual(["Property 'animation-timeline' is not a widely available baseline feature."]);
  });

  it('applies to packages/*/src/**/*.css from eslint.config.js, with the same options as the compiled check', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    for (const file of ['packages/core/src/styles/tokens.css', 'packages/pro/src/styles/index.css']) {
      const config = await eslint.calculateConfigForFile(join(ROOT, file));
      const options = ruleOptions();
      expect(config.rules['css/use-baseline']).toEqual([2, { ...options.useBaseline, allowMediaConditions: [], allowUnits: [] }]);
      expect(config.rules['formrail-css/baseline-gaps']).toEqual([2, options.gaps]);
      expect(config.rules['css/use-baseline'][1].available).toBe('widely');
      // The JS/TS rules are scoped to code files: none of them runs on a stylesheet.
      expect(config.rules['no-unused-vars']).toBeUndefined();
    }
    expect(await eslint.isPathIgnored(join(ROOT, 'packages/core/dist/styles.css'))).toBe(true);
  });
});

describe('the allowlist', () => {
  it('has a list, a kind, a probe and a reason for every entry, and no problem in the pinned data', async () => {
    for (const entry of CSS_BASELINE_ALLOWLIST) {
      expect(['tailwind', 'ignorable', 'interoperable'], entry.name).toContain(entry.list);
      expect(entry.reason.length, entry.name).toBeGreaterThan(40);
      expect(entry.probe, entry.name).toBeTruthy();
    }
    expect((await checkAllowlist()).problems).toEqual([]);
  });

  it('fails on an entry that is now Widely available, asking for its removal', async () => {
    const entries = [{ list: 'ignorable', kind: 'property', name: 'aspect-ratio', probe: '.a { aspect-ratio: 1; }', reason: 'A fixture entry for a feature that is Widely available.' }];
    const { problems } = await checkAllowlist(entries);
    expect(problems).toEqual([expect.stringContaining('property "aspect-ratio" is now Widely available in the pinned Baseline data')]);
    expect(problems[0]).toContain('remove the entry');
  });

  it('fails on an entry without a reason, or whose probe it does not cover', async () => {
    const noReason = [{ list: 'ignorable', kind: 'property', name: 'resize', probe: '.a { resize: none; }', reason: '' }];
    expect((await checkAllowlist(noReason)).problems).toEqual([expect.stringContaining('property "resize" has no reason')]);
    const notCovering = [
      { list: 'ignorable', kind: 'property', name: 'resize', probe: '.a { resize: none; scrollbar-width: none; }', reason: 'A fixture entry whose probe needs two entries.' },
    ];
    expect((await checkAllowlist(notCovering)).problems).toEqual([expect.stringContaining('property "resize" does not cover its probe')]);
  });

  it('reports an entry that no stylesheet uses any more', async () => {
    const dir = tempDir('css-baseline-usage-');
    writeFileSync(join(dir, 'a.css'), '.a { resize: none; }');
    const entries = CSS_BASELINE_ALLOWLIST.filter((e) => e.name === 'resize' || e.name === 'scrollbar-width');
    const { signatures } = await checkAllowlist(entries);
    const unused = await unusedEntries(signatures, [{ file: join(dir, 'a.css'), tolerant: false }]);
    expect(unused.map((e) => e.name)).toEqual(['scrollbar-width']);
  });
});

describe('scripts/css-baseline.mjs on compiled CSS', () => {
  it('finds the compiled stylesheets of core and pro in this repository (theme.css is a copy of a source)', () => {
    const { packages, problems, notes } = compiledStylesheets(ROOT);
    expect(problems).toEqual([]);
    const compiled = packages.flatMap((p) => p.compiled.map((f) => f.slice(ROOT.length + 1)));
    expect(compiled).toEqual(expect.arrayContaining(['packages/core/dist/styles.css', 'packages/pro/dist/styles.css']));
    expect(compiled).not.toContain('packages/core/dist/theme.css');
    expect(notes).toContain('packages/core/dist/theme.css: copy of a source stylesheet, checked by `npm run lint`.');
  });

  /** A one-package tree (`packages/fixture`) whose `src` holds `classes`, compiled like build-css.mjs does. */
  function compiledFixture(classes) {
    const root = tempDir('css-baseline-tw-');
    const pkg = join(root, 'packages/fixture');
    mkdirSync(join(pkg, 'src/styles'), { recursive: true });
    mkdirSync(join(pkg, 'dist'));
    writeFileSync(join(pkg, 'package.json'), '{ "name": "fixture", "private": true }\n');
    writeFileSync(join(pkg, 'src/Scratch.tsx'), `export const scratchClass =\n  '${classes}';\n`);
    const utilities = join(ROOT, 'node_modules/tailwindcss/utilities.css');
    writeFileSync(join(pkg, 'src/styles/index.css'), `@import '${utilities}' source(none);\n@source '../';\n@source not '../**/*.css';\n`);
    execFileSync(TAILWIND, ['-i', join(pkg, 'src/styles/index.css'), '-o', join(pkg, 'dist/styles.css')], { cwd: pkg, stdio: 'pipe' });
    return root;
  }

  it('fails on a scratch [animation-timeline:scroll()] utility in a class string, with the source hint', async () => {
    const root = compiledFixture(
      'flex [animation-timeline:scroll()] hover:[animation-timeline:scroll()] bg-[light-dark(#f00,#00f)]/50 ' +
        'supports-[animation-timeline:scroll()]:[animation-timeline:scroll()]',
    );
    expect(readFileSync(join(root, 'packages/fixture/dist/styles.css'), 'utf8')).toContain('animation-timeline: scroll();');
    const result = await run({ root, checkUsage: false });
    expect(result.ok).toBe(false);
    // In the order of the compiled file; the supports-[...] utility is guarded and not reported.
    expect(result.violations.map((v) => [v.file, v.message, v.className, v.hints])).toEqual([
      ['packages/fixture/dist/styles.css', "Function 'light-dark' is not a widely available baseline feature.", 'bg-[light-dark(#f00,#00f)]/50', ['packages/fixture/src/Scratch.tsx:2']],
      ['packages/fixture/dist/styles.css', "Property 'animation-timeline' is not a widely available baseline feature.", '[animation-timeline:scroll()]', ['packages/fixture/src/Scratch.tsx:2']],
      ['packages/fixture/dist/styles.css', "Property 'animation-timeline' is not a widely available baseline feature.", 'hover:[animation-timeline:scroll()]', ['packages/fixture/src/Scratch.tsx:2']],
    ]);
    const report = result.lines.join('\n');
    expect(report).toContain('packages/fixture/dist/styles.css:');
    expect(report).toContain('source: packages/fixture/src/Scratch.tsx:2 (class "[animation-timeline:scroll()]")');
    expect(report).toContain('css-baseline: FAILED');
  });

  it('passes when the same feature comes only through the supports-[...] variant', async () => {
    const root = compiledFixture('flex supports-[animation-timeline:scroll()]:[animation-timeline:scroll()]');
    const result = await run({ root, checkUsage: false });
    expect(result.violations).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('exits non-zero from the command line, printing the file, the feature and the source', () => {
    const root = compiledFixture('[animation-timeline:scroll()]');
    const out = spawnSync('node', [SCRIPT, '--root', root], { encoding: 'utf8' });
    expect(out.status).toBe(1);
    expect(out.stdout).toContain("packages/fixture/dist/styles.css:3:3  Property 'animation-timeline' is not a widely available baseline feature.");
    expect(out.stdout).toContain('source: packages/fixture/src/Scratch.tsx:2');
  });

  it('fails with a clear message when dist/ is missing (the build was not run)', () => {
    const root = tempDir('css-baseline-nodist-');
    mkdirSync(join(root, 'packages/core/src'), { recursive: true });
    writeFileSync(join(root, 'packages/core/package.json'), '{}');
    const out = spawnSync('node', [SCRIPT, '--root', root], { encoding: 'utf8' });
    expect(out.status).toBe(1);
    expect(out.stdout).toContain('packages/core/dist is missing: run `npm run build` first');
  });

  it('says so for a package built without CSS output and checks only what exists', async () => {
    const root = compiledFixture('flex');
    mkdirSync(join(root, 'packages/pro/dist'), { recursive: true });
    writeFileSync(join(root, 'packages/pro/package.json'), '{}');
    writeFileSync(join(root, 'packages/pro/dist/index.js'), 'export {};\n');
    const result = await run({ root, checkUsage: false });
    expect(result.ok).toBe(true);
    expect(result.notes).toContain('packages/pro/dist: no compiled CSS output, nothing to check for this package.');
    expect(result.lines[0]).toBe('css-baseline: 1 compiled stylesheet(s) checked: packages/fixture/dist/styles.css.');
  });

  it('fails when no package has compiled CSS at all', async () => {
    const root = tempDir('css-baseline-nocss-');
    mkdirSync(join(root, 'packages/core/dist'), { recursive: true });
    writeFileSync(join(root, 'packages/core/package.json'), '{}');
    const result = await run({ root, checkUsage: false });
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([expect.stringContaining('no compiled stylesheet found')]);
  });

  it('parses the compiled CSS strictly: an unreadable stylesheet is an error, not a silent skip', async () => {
    const root = compiledFixture('flex');
    writeFileSync(join(root, 'packages/fixture/dist/styles.css'), '.a { color: red; }\n.b { color: }}} @@\n');
    const result = await run({ root, checkUsage: false });
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.rule === 'parse')).toBe(true);
  });

  it('skips a dist stylesheet that is a byte copy of a source stylesheet', async () => {
    const root = compiledFixture('flex');
    const pkg = join(root, 'packages/fixture');
    writeFileSync(join(pkg, 'src/styles/tokens.css'), '@theme { --color-x: red; }\n');
    copyFileSync(join(pkg, 'src/styles/tokens.css'), join(pkg, 'dist/theme.css'));
    const result = await run({ root, checkUsage: false });
    expect(result.ok).toBe(true);
    expect(result.notes).toContain('packages/fixture/dist/theme.css: copy of a source stylesheet, checked by `npm run lint`.');
  });
});

describe('enclosingClass (the source hint of a compiled violation)', () => {
  const lines = [
    '@layer rop.utilities {',
    '  .\\32 xl\\:\\[animation-timeline\\:scroll\\(\\)\\] {',
    '    &:hover {',
    '      @media (hover: hover) {',
    '        animation-timeline: scroll();',
    '      }',
    '    }',
    '  }',
    '}',
    '@property --tw-x {',
    '  syntax: "*";',
    '}',
  ];
  it('unescapes the class of the nearest rule above, through nested & and at-rules', () => {
    expect(enclosingClass(lines, 5)).toBe('2xl:[animation-timeline:scroll()]');
  });
  it('returns null inside a top-level at-rule with no class rule around it', () => {
    expect(enclosingClass(lines, 11)).toBeNull();
  });
});

it('the check runs in npm run check and in the CI build job (no new job)', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  expect(pkg.scripts.check).toMatch(/&& node scripts\/css-baseline\.mjs$/);
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const build = ci.slice(ci.indexOf('\n  build:\n'), ci.indexOf('\n  unit-test:\n'));
  expect(build).toMatch(/- run: npm run build\n\s+(#[^\n]*\n\s+)*- run: node scripts\/css-baseline\.mjs/);
  expect(existsSync(SCRIPT)).toBe(true);
});
