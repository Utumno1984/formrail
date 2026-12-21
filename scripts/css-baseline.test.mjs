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
import { MESSAGE_HINT, ruleOptions } from './css-baseline-config.mjs';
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
    expect(messages).toEqual([`Property 'animation-timeline' is not a widely available baseline feature.${MESSAGE_HINT}`]);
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
    expect(messages).toEqual([`Property 'animation-timeline' is not a widely available baseline feature.${MESSAGE_HINT}`]);
  });

  it('counts both features of @supports (a) and (b) as guarded', async () => {
    const css = `@supports (animation-timeline: scroll()) and (view-transition-name: x) {
      .a { animation-timeline: scroll(); view-transition-name: x; } }`;
    expect(await messagesOf(css)).toEqual([]);
    // Each alone guards only itself.
    const one = await messagesOf('@supports (animation-timeline: scroll()) { .a { view-transition-name: x; } }');
    expect(one).toEqual([`Property 'view-transition-name' is not a widely available baseline feature.${MESSAGE_HINT}`]);
  });

  it('reports a feature guarded by a different feature (a proxy test), unless an "ignorable" entry allows it', async () => {
    const css = '@supports (transition-behavior: allow-discrete) { .a { @starting-style { opacity: 0; } } }';
    expect(await messagesOf(css)).toEqual([`At-rule '@starting-style' is not a widely available baseline feature.${MESSAGE_HINT}`]);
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
      expect(await messagesOf(css), css).toEqual([`Property 'animation-timeline' is not a widely available baseline feature.${MESSAGE_HINT}`]);
    }
    expect(await messagesOf('.a { @supports (animation-timeline: scroll()) { animation-timeline: scroll(); } }')).toEqual([]);
    expect(await messagesOf('.a { @supports not (animation-timeline: scroll()) { animation-timeline: scroll(); } }')).toHaveLength(1);
  });

  it('checks functions nested inside another function, honouring @supports', async () => {
    expect(await messagesOf('.a { width: min(10rem, anchor-size(width)); }')).toEqual([
      `Function 'anchor-size' is not a widely available baseline feature.${MESSAGE_HINT}`,
    ]);
    expect(await messagesOf('.a { color: color-mix(in oklab, light-dark(red, blue) 50%, white); }')).toEqual([
      `Function 'light-dark' is not a widely available baseline feature.${MESSAGE_HINT}`,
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

  it('says, in a source stylesheet too, what to do about a report', async () => {
    const [message] = await messagesOf('.a { animation-timeline: scroll(); }');
    expect(message).toContain('Use @supports or a reviewed allowlist entry (scripts/css-baseline.allowlist.mjs, spec §1.13.6).');
  });

  describe('guards: only a test of the same feature counts', () => {
    it('does not accept a proxy guard for a vendor value: the same value of the same property must be tested', async () => {
      const vendor = (name, property) => expect.stringContaining(`Vendor-prefixed value '${name}' of property '${property}'`);
      expect(await messagesOf('@supports (display: grid) { .a { display: -webkit-box; } }', { entries: [] })).toEqual([vendor('-webkit-box', 'display')]);
      expect(await messagesOf('@supports (width: 1px) { .a { width: -moz-available; } }')).toEqual([vendor('-moz-available', 'width')]);
      expect(await messagesOf('@supports (display: -webkit-box) { .a { display: -webkit-box; } }', { entries: [] })).toEqual([]);
      expect(await messagesOf('@supports (width: -moz-available) { .a { width: -moz-available; } }')).toEqual([]);
    });

    it('does not accept the same vendor value tested on another property', async () => {
      const css = '@supports (width: -webkit-box) { .a { display: -webkit-box; } }';
      expect(await messagesOf(css, { entries: [] })).toEqual([expect.stringContaining("Vendor-prefixed value '-webkit-box' of property 'display'")]);
    });

    it('registers no guard at all from an @supports ... or ...: raw values inside stay unguarded', async () => {
      const fn = '@supports (color: light-dark(red, blue)) or (display: grid) { :root { --c: light-dark(red, blue); } }';
      expect(await messagesOf(fn)).toEqual([`Function 'light-dark' is not a widely available baseline feature.${MESSAGE_HINT}`]);
      const unit = '@supports (width: 1rcap) or (display: grid) { :root { --g: 1rcap; } }';
      expect(await messagesOf(unit)).toEqual([`Unit 'rcap' is not a widely available baseline feature.${MESSAGE_HINT}`]);
    });

    it('treats a vendor property after `not` as unguarded', async () => {
      const css = '@supports not (-webkit-box-orient: vertical) { .a { -webkit-box-orient: vertical; } }';
      expect(await messagesOf(css, { entries: [] })).toEqual([expect.stringContaining("Vendor-prefixed property '-webkit-box-orient'")]);
    });

    it('does not let a guard leak past the end of its @supports block', async () => {
      const css = '@supports (-webkit-mask-composite: xor) { .a { -webkit-mask-composite: xor; } } .b { -webkit-mask-composite: xor; }';
      expect(await messagesOf(css)).toEqual([expect.stringContaining("Vendor-prefixed property '-webkit-mask-composite'")]);
      const values = '@supports (width: -moz-available) { .a { width: -moz-available; } } .b { width: -moz-available; }';
      expect(await messagesOf(values)).toHaveLength(1);
      const raw = '@supports (color: light-dark(red, blue)) { :root { --x: light-dark(red, blue); } } :root { --y: light-dark(red, blue); }';
      expect(await messagesOf(raw)).toHaveLength(1);
    });

    it('reports an @supports (a) or (b) around real declarations, not Tailwind\'s custom-property fallback block', async () => {
      const css = '@supports (animation-timeline: scroll()) or (view-transition-name: x) { .a { animation-timeline: scroll(); } }';
      expect(await messagesOf(css)).toEqual([expect.stringContaining('@supports with `or` is not a guard')]);
      const nested = '.a { @supports (animation-timeline: scroll()) or (top: 1cap) { animation-timeline: scroll(); } }';
      expect(await messagesOf(nested)).toEqual([expect.stringContaining('@supports with `or` is not a guard')]);
      const tailwind = `@layer properties {
        @supports ((-webkit-hyphens: none) and (not (margin-trim: inline))) or ((-moz-orient: inline) and (not (color:rgb(from red r g b)))) {
          *, ::before, ::after, ::backdrop { --tw-border-style: solid; --tw-content: ""; }
        }
      }`;
      expect(await messagesOf(tailwind)).toEqual([]);
    });

    it('reports a vendor-prefixed media feature that the data does not know', async () => {
      expect(await messagesOf('@media (-webkit-foo: 2) { .a { color: red; } }')).toEqual([
        expect.stringContaining("Vendor-prefixed media feature '-webkit-foo'"),
      ]);
      expect(await messagesOf('@media (-webkit-min-device-pixel-ratio: 2) { .a { color: red; } }')).toEqual([]);
    });
  });

  describe('custom property values and var() fallbacks (raw text for the parser)', () => {
    it('checks the functions and units of a custom property value', async () => {
      expect(await messagesOf(':root { --color-rop-probe: light-dark(red, blue); }')).toEqual([`Function 'light-dark' is not a widely available baseline feature.${MESSAGE_HINT}`]);
      expect(await messagesOf(':root { --rop-gap: calc(1rcap + 2px); }')).toEqual([`Unit 'rcap' is not a widely available baseline feature.${MESSAGE_HINT}`]);
      expect(await messagesOf(':root { --rop-ok: color-mix(in srgb, red 50%, white); --rop-len: min(20rem, 40dvh); }')).toEqual([]);
    });

    it('checks a custom property in a Tailwind @theme block (source CSS)', async () => {
      expect(await messagesOf('@theme { --color-rop-probe: light-dark(red, blue); }', { tolerant: true })).toHaveLength(1);
    });

    it('checks the fallback of var(), at any depth', async () => {
      expect(await messagesOf('.a { width: var(--w, anchor-size(width)); }')).toEqual([`Function 'anchor-size' is not a widely available baseline feature.${MESSAGE_HINT}`]);
      expect(await messagesOf('.a { width: calc(var(--w, var(--v, anchor-size(width))) + 1px); }')).toHaveLength(1);
      expect(await messagesOf('.a { width: var(--w, 10rem); }')).toEqual([]);
    });

    it('checks the keywords of raw values: vendor keywords, and property/value pairs in a var() fallback', async () => {
      const vendor = expect.stringContaining("Vendor-prefixed value '-moz-available'");
      expect(await messagesOf('.a { width: var(--w, -moz-available); }')).toEqual([vendor]);
      expect(await messagesOf('.a { --w: -moz-available; width: var(--w); }')).toEqual([vendor]);
      expect(await messagesOf('@theme { --w: -moz-available; }', { tolerant: true })).toEqual([vendor]);
      expect(await messagesOf('.a { text-wrap: var(--x, pretty); }')).toEqual([
        `Value 'pretty' of property 'text-wrap' is not a widely available baseline feature.${MESSAGE_HINT}`,
      ]);
      expect(await messagesOf('.a { text-wrap: var(--x, wrap); width: var(--w, auto); }')).toEqual([]);
    });

    it('honours the same guards and allowlist for raw keywords', async () => {
      expect(await messagesOf('@supports (width: -moz-available) { .a { --w: -moz-available; width: var(--w, -moz-available); } }')).toEqual([]);
      expect(await messagesOf('@supports (text-wrap: pretty) { .a { text-wrap: var(--x, pretty); } }')).toEqual([]);
      // An allowlisted value whose entry needs a companion declaration cannot be judged in a custom property.
      expect(await messagesOf(':root { --d: -webkit-box; }')).toEqual([expect.stringContaining("Vendor-prefixed value '-webkit-box'")]);
      // Font family names are names, not keywords; a vendor name in a custom property is allowlisted per token.
      expect(await messagesOf('.a { font-family: var(--f, -apple-system, sans-serif); }')).toEqual([]);
      expect(await messagesOf(':root { --font-rop-sans: -apple-system, sans-serif; }')).toEqual([]);
      expect(await messagesOf(':root { --font-x: -apple-system, sans-serif; }')).toEqual([expect.stringContaining("'-apple-system'")]);
    });

    it('reports a vendor function in a raw value, and keeps the allowlist and the unit guards for raw values', async () => {
      expect(await messagesOf(':root { --x: -webkit-gradient(linear, left top, left bottom, from(red), to(blue)); }')).toEqual([
        expect.stringContaining("Vendor-prefixed function '-webkit-gradient()'"),
      ]);
      expect(await messagesOf('.a { grid-template-columns: var(--c, fit-content(10rem)); }')).toEqual([]);
      expect(await messagesOf('@supports (width: 1rcap) { :root { --g: 1rcap; } }')).toEqual([]);
    });

    it('honours @supports for raw values too, and the scope of an allowlisted function', async () => {
      expect(await messagesOf('@supports (color: light-dark(red, blue)) { :root { --x: light-dark(red, blue); } }')).toEqual([]);
      expect(await messagesOf('@supports (--x: light-dark(red, blue)) { :root { --x: light-dark(red, blue); } }')).toHaveLength(1);
      expect(await messagesOf(':root { --cols: fit-content(40%) 1fr; }')).toEqual([expect.stringContaining("Function 'fit-content()' is allowlisted only in")]);
    });
  });

  it('allows display: -webkit-box only in a rule that also sets -webkit-line-clamp', async () => {
    expect(await messagesOf('.a { display: -webkit-box; }')).toEqual([expect.stringContaining("'display: -webkit-box' is allowlisted only next to '-webkit-line-clamp'")]);
    expect(await messagesOf('.a { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }')).toEqual([]);
  });

  it('looks for the companion declaration in the same rule, not in an enclosing one', async () => {
    const css = '.a { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; & .b { -webkit-line-clamp: 2; } }';
    expect(await messagesOf(css)).toEqual([expect.stringContaining("'-webkit-line-clamp' is allowlisted only next to 'display: -webkit-box'")]);
  });

  it('allows the -webkit-line-clamp trio only in a rule that also sets display: -webkit-box', async () => {
    expect(await messagesOf('.a { -webkit-line-clamp: 2; }')).toEqual([expect.stringContaining("'-webkit-line-clamp' is allowlisted only next to 'display: -webkit-box'")]);
    expect(await messagesOf('.a { -webkit-box-orient: vertical; }')).toEqual([expect.stringContaining("'-webkit-box-orient' is allowlisted only next to 'display: -webkit-box'")]);
    expect(await messagesOf('.a { overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }')).toEqual([]);
  });

  it('rejects an onlyIn on an entry that is not a function, and a withDeclaration on one that is not a vendor property', () => {
    expect(() => ruleOptions([{ kind: 'property', name: 'resize', onlyIn: ['textarea'] }])).toThrow('"onlyIn" is supported for functions only');
    expect(() => ruleOptions([{ kind: 'property', name: 'resize', withDeclaration: { property: 'display', value: 'x' } }])).toThrow(
      '"withDeclaration" is supported for vendor properties and values only',
    );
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
    expect(await messagesOf(css, { tolerant: true })).toEqual([`Property 'animation-timeline' is not a widely available baseline feature.${MESSAGE_HINT}`]);
  });

  it('applies to packages/*/src/**/*.css from eslint.config.js, with the same options as the compiled check', async () => {
    const eslint = new ESLint({ cwd: ROOT });
    for (const file of ['packages/core/src/styles/tokens.css', 'packages/pro/src/styles/index.css', 'site-root/landing.css']) {
      const config = await eslint.calculateConfigForFile(join(ROOT, file));
      const options = ruleOptions();
      expect(config.rules['css/use-baseline']).toEqual([2, { ...options.useBaseline, allowMediaConditions: [], allowUnits: [] }]);
      expect(config.rules['formrail-css/baseline-gaps']).toEqual([2, options.gaps]);
      expect(config.rules['css/use-baseline'][1].available).toBe('widely');
      // The JS/TS rules are scoped to code files: none of them runs on a stylesheet.
      expect(config.rules['no-unused-vars']).toBeUndefined();
    }
    expect(await eslint.isPathIgnored(join(ROOT, 'packages/core/dist/styles.css'))).toBe(true);
    // A fresh ESLint instance loads the whole configuration and its plugins (1.4-2.4 s measured at a load average of
    // 8-13, test green): 30 s covers that time under load, not a limit loosened for a failing test.
  }, 30_000);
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

  it('fails on an entry listed twice, and on a probe that does not parse', async () => {
    const entry = { list: 'ignorable', kind: 'property', name: 'resize', probe: '.a { resize: none; }', reason: 'A fixture entry, listed twice on purpose.' };
    expect((await checkAllowlist([entry, { ...entry }])).problems).toEqual([expect.stringContaining('property "resize" is listed twice')]);
    const broken = [{ ...entry, probe: '.a { resize: none; ' }];
    expect((await checkAllowlist(broken)).problems).toEqual([expect.stringContaining('the probe of property "resize" does not parse')]);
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

// Every test of this block that builds a fixture runs the Tailwind CLI in a child process, and two spawn
// `node scripts/css-baseline.mjs` (a Node process that loads ESLint or SVGO): seconds on a loaded machine, not the 5 s
// default. Measured with every test green: 0.3-2.0 s per fixture test and 1.1-4.8 s per spawned script at a load
// average of 8-13 on 6 cores. 30 s covers that time under load; it is not a limit loosened for a failing test.
describe('scripts/css-baseline.mjs on compiled CSS', { timeout: 30_000 }, () => {
  it('finds the compiled stylesheets of core and pro in this repository (theme.css is the concatenation of sources)', () => {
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
      ['packages/fixture/dist/styles.css', `Function 'light-dark' is not a widely available baseline feature.${MESSAGE_HINT}`, 'bg-[light-dark(#f00,#00f)]/50', ['packages/fixture/src/Scratch.tsx:2']],
      ['packages/fixture/dist/styles.css', `Property 'animation-timeline' is not a widely available baseline feature.${MESSAGE_HINT}`, '[animation-timeline:scroll()]', ['packages/fixture/src/Scratch.tsx:2']],
      ['packages/fixture/dist/styles.css', `Property 'animation-timeline' is not a widely available baseline feature.${MESSAGE_HINT}`, 'hover:[animation-timeline:scroll()]', ['packages/fixture/src/Scratch.tsx:2']],
    ]);
    const report = result.lines.join('\n');
    expect(report).toContain('packages/fixture/dist/styles.css:');
    expect(report).toContain('source: packages/fixture/src/Scratch.tsx:2 (class "[animation-timeline:scroll()]")');
    expect(report).toContain('css-baseline: FAILED');
  });

  it('does not take a proxy supports-[...] variant as a guard for a vendor value', async () => {
    const root = compiledFixture('supports-[width:1px]:[width:-moz-available] supports-[width:-moz-available]:[width:-moz-available]');
    const result = await run({ root, checkUsage: false });
    expect(result.violations.map((v) => [v.message.split(':')[0], v.className])).toEqual([
      ["Vendor-prefixed value '-moz-available' of property 'width' has no Baseline data", 'supports-[width:1px]:[width:-moz-available]'],
    ]);
  });

  it('checks custom property values and var() fallbacks written in class strings', async () => {
    const root = compiledFixture('[--x:light-dark(red,blue)] w-[var(--w,anchor-size(width))]');
    const result = await run({ root, checkUsage: false });
    expect(result.violations.map((v) => [v.message.split(' is ')[0], v.className])).toEqual([
      ["Function 'anchor-size'", 'w-[var(--w,anchor-size(width))]'],
      ["Function 'light-dark'", '[--x:light-dark(red,blue)]'],
    ]);
  });

  it('reports the iOS height hack written as a custom property in class strings', async () => {
    const root = compiledFixture('[--h:-webkit-fill-available] h-(--h)');
    const result = await run({ root, checkUsage: false });
    expect(result.violations.map((v) => [v.message.split(' has ')[0], v.className])).toEqual([
      ["Vendor-prefixed value '-webkit-fill-available' of property '--h'", '[--h:-webkit-fill-available]'],
    ]);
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

  /** A fixture whose build concatenates two sources into dist/theme.css, as packages/core/scripts/build-css.mjs does. */
  function concatFixture(themeCss, parts = ['a.css', 'b.css']) {
    const root = compiledFixture('flex');
    const pkg = join(root, 'packages/fixture');
    mkdirSync(join(pkg, 'scripts'), { recursive: true });
    writeFileSync(join(pkg, 'scripts/theme-parts.json'), JSON.stringify({ dir: 'src/styles', separator: '\n', parts }));
    writeFileSync(join(pkg, 'src/styles/a.css'), '@theme { --color-a: red; }\n');
    writeFileSync(join(pkg, 'src/styles/b.css'), '.b { color: blue; }\n');
    writeFileSync(join(pkg, 'dist/theme.css'), themeCss);
    return root;
  }
  const COPY_NOTE = 'packages/fixture/dist/theme.css: copy of a source stylesheet, checked by `npm run lint`.';

  it('skips a dist stylesheet that is the exact concatenation of sources, in the order and with the separator of the build', async () => {
    const root = concatFixture('@theme { --color-a: red; }\n\n.b { color: blue; }\n');
    const result = await run({ root, checkUsage: false });
    expect(result.ok).toBe(true);
    expect(result.notes).toContain(COPY_NOTE);
  });

  it('checks a concatenation with one byte more as compiled CSS', async () => {
    const root = concatFixture('@theme { --color-a: red; }\n\n.b { color: blue; }\n ');
    const result = await run({ root, checkUsage: false });
    expect(result.notes).not.toContain(COPY_NOTE);
    expect(compiledStylesheets(root).packages[0].compiled.map((f) => f.slice(root.length + 1))).toContain('packages/fixture/dist/theme.css');
  });

  it('checks the sources in another order as compiled CSS', async () => {
    const root = concatFixture('.b { color: blue; }\n\n@theme { --color-a: red; }\n');
    expect(compiledStylesheets(root).notes).not.toContain(COPY_NOTE);
  });

  it('still reports a Baseline violation hidden in a concatenation that differs by a byte', async () => {
    const root = concatFixture('@theme { --color-a: red; }\n\n.b { color: blue; animation-timeline: scroll(); }\n');
    const result = await run({ root, checkUsage: false });
    expect(result.violations.some((v) => v.file === 'packages/fixture/dist/theme.css')).toBe(true);
  });

  it('treats theme.css as compiled CSS when theme-parts.json names a part that does not exist', async () => {
    const root = concatFixture('@theme { --color-a: red; }\n\n.b { color: blue; }\n', ['a.css', 'missing.css']);
    expect(compiledStylesheets(root).notes).not.toContain(COPY_NOTE);
    expect(compiledStylesheets(root).packages[0].compiled.map((f) => f.slice(root.length + 1))).toContain('packages/fixture/dist/theme.css');
  });

  it('refuses a theme-parts.json that reaches outside the package sources', () => {
    const escaping = concatFixture('x', ['a.css', '../../outside.css']);
    expect(() => compiledStylesheets(escaping)).toThrow(/theme-parts\.json: part "\.\.\/\.\.\/outside\.css" resolves outside src\//);
    const absolute = concatFixture('x', ['/etc/hostname']);
    expect(() => compiledStylesheets(absolute)).toThrow(/theme-parts\.json: part "\/etc\/hostname" resolves outside src\//);
    const dir = concatFixture('x');
    const file = join(dir, 'packages/fixture/scripts/theme-parts.json');
    writeFileSync(file, JSON.stringify({ dir: '../elsewhere', separator: '\n', parts: ['a.css'] }));
    expect(() => compiledStylesheets(dir)).toThrow(/theme-parts\.json: dir "\.\.\/elsewhere" resolves outside src\//);
    // `src/` itself is not a source file either.
    expect(() => compiledStylesheets(concatFixture('x', ['..']))).toThrow(/part "\.\." resolves outside src\//);
    // Just inside the boundary: a part in a subfolder of src/ is fine.
    const inside = concatFixture('x', ['../styles/a.css', 'b.css']);
    expect(() => compiledStylesheets(inside)).not.toThrow();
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
