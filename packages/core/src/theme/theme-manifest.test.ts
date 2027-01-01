import tokensCss from '../styles/tokens.css?raw';
import { stripComments } from '../utils/token-scale';
import { GENERATED_TOKENS } from './theme-manifest.generated';
import { THEME_MANIFEST, buildThemeManifest, checkCoverage, staleTokens } from './theme-manifest';
import { parseThemeTokens, type ParsedToken } from './theme-parse';
import { THEME_TIERS, type ThemeConstraint, type ThemeTierEntry } from './theme-tiers';

const REGENERATE = 'tokens.css changed: run `npm -w @formrail/core run theme-manifest` and commit the generated file';

/** An oracle independent of the parser: every custom property declared in the source, outside the bare `rop` namespace. */
const declaredNames = (css: string): string[] =>
  [...new Set([...stripComments(css).matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1] as string))].filter(
    (name) => name.includes('-rop-') && !name.startsWith('--rop-'),
  );

describe('theme token manifest', () => {
  it('the manifest lists every token of tokens.css', () => {
    const names = declaredNames(tokensCss);
    expect(names.length).toBeGreaterThan(80);
    expect(parseThemeTokens(tokensCss).tokens.map((token) => token.cssVar).sort()).toEqual([...names].sort());
    expect(THEME_MANIFEST.map((entry) => entry.cssVar).sort()).toEqual([...names].sort());
    const groups = new Set(THEME_MANIFEST.map((entry) => entry.group));
    for (const group of ['color', 'text', 'font', 'icon', 'space', 'radius', 'focus', 'container', 'z-index', 'motion', 'animate']) {
      expect(groups, group).toContain(group);
    }
    const keys = THEME_MANIFEST.map((entry) => entry.key);
    expect(keys).toEqual(expect.arrayContaining(['color.primary-hover', 'color.readonly-indicator', 'color.blue-50', 'text.title-lg', 'text.body-line-height']));
    // The hand-written utility is not a custom property.
    expect(keys).not.toContain('text.control-responsive');
  });

  it('parses namespaces it has never seen, names with digits and companion variables, with no code change', () => {
    const css = `@theme static {
      --shadow-rop-card: 0 1px 2px rgb(0 0 0 / 0.2);
      --font-weight-rop-semibold: 600;
      --border-width-rop-control: 1px;
      --color-rop-blue-50: #eef;
      --text-rop-title-lg: 1.5rem;
      --text-rop-title-lg--line-height: 2rem;
      --rop-modal-from-scale: 0.95;
    }
    @theme reference { --color-rop-x: var(--color-rop-blue-50); }
    @utility text-rop-big { font-size: var(--text-rop-title-lg); }`;
    expect(parseThemeTokens(css).tokens.map(({ cssVar, key, group }) => [cssVar, key, group])).toEqual([
      ['--shadow-rop-card', 'shadow.card', 'shadow'],
      ['--font-weight-rop-semibold', 'font-weight.semibold', 'font-weight'],
      ['--border-width-rop-control', 'border-width.control', 'border-width'],
      ['--color-rop-blue-50', 'color.blue-50', 'color'],
      ['--text-rop-title-lg', 'text.title-lg', 'text'],
      ['--text-rop-title-lg--line-height', 'text.title-lg-line-height', 'text'],
      ['--color-rop-x', 'color.x', 'color'],
    ]);
  });

  it('a token declared twice is one entry with its @theme value, and the duplicate is reported', () => {
    for (const css of [
      '@theme static { --color-rop-a: #111; } :root { --color-rop-a: #222; }',
      ':root { --color-rop-a: #222; } @theme static { --color-rop-a: #111; }',
    ]) {
      const parsed = parseThemeTokens(`${css} @theme reference { --color-rop-b: var(--color-rop-a); }`);
      expect(parsed.tokens.filter((token) => token.cssVar === '--color-rop-a')).toEqual([
        { cssVar: '--color-rop-a', key: 'color.a', group: 'color', default: '#111' },
      ]);
      expect(parsed.duplicates).toEqual(['--color-rop-a']);
      expect(checkCoverage(parsed, { 'color.a': { tier: 'advanced', type: 'color' }, 'color.b': { tier: 'advanced', type: 'color' } })).toEqual([
        '--color-rop-a is declared more than once in tokens.css',
      ]);
    }
    // Declared first in the reference block, then in @theme static: the static value is the default.
    const parsed = parseThemeTokens('@theme reference { --color-rop-a: var(--color-rop-c); } @theme static { --color-rop-c: #333; --color-rop-a: #111; }');
    expect(parsed.tokens.find((token) => token.cssVar === '--color-rop-a')?.default).toBe('#111');
    expect(parsed.duplicates).toEqual(['--color-rop-a']);
    // Neither declaration in @theme: the first one is kept, a later override never replaces it.
    const outside = parseThemeTokens(':root { --color-rop-a: #222; } .dark { --color-rop-a: #333; } @theme reference { --color-rop-b: #444; }');
    expect(outside.tokens.find((token) => token.cssVar === '--color-rop-a')?.default).toBe('#222');
  });

  it('a malformed @theme reference block fails loudly', () => {
    expect(() => parseThemeTokens('@theme reference { @media print { --color-rop-a: red; } }')).toThrow(/nested rule/);
  });

  it('every entry is complete and every key is unique', () => {
    const types = ['color', 'length', 'number', 'font-family', 'font-weight', 'duration', 'easing', 'z-index', 'shadow', 'animation'];
    const derived = parseThemeTokens(tokensCss).tokens.filter((token) => token.derivedFrom !== undefined);
    expect(derived.map((token) => token.key)).toHaveLength(15);
    for (const entry of THEME_MANIFEST) {
      expect(entry.key, entry.cssVar).toMatch(/^[a-z][a-z-]*\.[a-z0-9][a-z0-9-]*$/);
      expect(entry.key.startsWith(`${entry.group}.`), entry.cssVar).toBe(true);
      expect(['primary', 'advanced', 'fixed'], entry.cssVar).toContain(entry.tier);
      expect(types, entry.cssVar).toContain(entry.type);
      expect(entry.default, entry.cssVar).not.toBe('');
      expect(Array.isArray(entry.constraints), entry.cssVar).toBe(true);
      expect(entry.derivedFrom !== null, entry.cssVar).toBe(derived.some((token) => token.cssVar === entry.cssVar));
      if (entry.derivedFrom !== null) expect(entry.derivedFrom).toBe(entry.default);
      expect(entry.runtime, entry.cssVar).toBe(entry.group !== 'container');
      expect(entry.scope, entry.cssVar).toBe(entry.group === 'animate' || /^color\.blue-\d+$/.test(entry.key) ? 'root' : 'element');
      expect(entry.reason !== null, entry.cssVar).toBe(entry.tier === 'fixed');
    }
    expect(new Set(THEME_MANIFEST.map((entry) => entry.key)).size).toBe(THEME_MANIFEST.length);
    expect(THEME_MANIFEST.find((entry) => entry.key === 'color.primary-hover')).toMatchObject({
      tier: 'advanced',
      derivedFrom: 'color-mix(in srgb, var(--color-rop-primary) 80%, black)',
    });
    // Text in the primary colour (#1134): three advanced entries; the rest one is checked on the surface.
    const textEntry = (suffix: string) => THEME_MANIFEST.find((entry) => entry.key === `color.primary-text${suffix}`);
    expect(textEntry('')).toMatchObject({
      tier: 'advanced',
      derivedFrom: 'var(--color-rop-primary)',
      constraints: [{ kind: 'contrast', on: 'color.surface', min: 4.5 }],
    });
    expect(textEntry('-hover')).toMatchObject({ tier: 'advanced', constraints: [] });
    expect(textEntry('-active')).toMatchObject({ tier: 'advanced', constraints: [] });
    expect(THEME_MANIFEST.find((entry) => entry.key === 'text.control-touch')).toMatchObject({
      tier: 'fixed',
      constraints: [{ kind: 'range', min: 16, unit: 'px' }],
    });
  });

  it('tokens.css and theme-tiers.ts agree (coverage on the real files)', () => {
    expect(checkCoverage(parseThemeTokens(tokensCss), THEME_TIERS)).toEqual([]);
  });

  it('the primary parameters are the agreed ones', () => {
    expect(THEME_MANIFEST.filter((entry) => entry.tier === 'primary').map((entry) => entry.key)).toEqual([
      'color.text',
      'color.text-muted',
      'color.surface',
      'color.surface-subtle',
      'color.border',
      'color.border-subtle',
      'color.primary',
      'color.primary-contrast',
      'color.focus',
      'color.info',
      'color.success',
      'color.warning',
      'color.error',
      'font.sans',
    ]);
    const z = THEME_MANIFEST.filter((entry) => entry.group === 'z-index' || entry.group === 'container' || entry.group === 'animate');
    expect(z.every((entry) => entry.tier === 'fixed')).toBe(true);
  });

  it('the ranges are the agreed ones', () => {
    const ranges = Object.fromEntries(
      THEME_MANIFEST.flatMap((entry) => entry.constraints.filter((constraint) => constraint.kind === 'range').map((constraint) => [entry.key, constraint])),
    );
    expect(ranges).toEqual({
      'text.control': { kind: 'range', min: 12, max: 20, unit: 'px' },
      'text.control-touch': { kind: 'range', min: 16, unit: 'px' },
      'icon.xs': { kind: 'range', min: 6, max: 18, unit: 'px' },
      'icon.sm': { kind: 'range', min: 8, max: 24, unit: 'px' },
      'icon.md': { kind: 'range', min: 10, max: 30, unit: 'px' },
      'icon.lg': { kind: 'range', min: 12, max: 36, unit: 'px' },
      'icon.xl': { kind: 'range', min: 16, max: 48, unit: 'px' },
    });
    // The strictly increasing order of the icon scale stays recorded next to the ranges.
    expect(THEME_MANIFEST.find((entry) => entry.key === 'icon.sm')?.constraints).toEqual(
      expect.arrayContaining([
        { kind: 'order', relation: 'larger-than', than: 'icon.xs' },
        { kind: 'order', relation: 'smaller-than', than: 'icon.md' },
      ]),
    );
  });

  it('the contrast and ordering constraints of the primary parameters are the agreed ones', () => {
    const constraints = Object.fromEntries(
      THEME_MANIFEST.filter((entry) => entry.tier === 'primary').map((entry) => [
        entry.key,
        entry.constraints.filter((constraint) => constraint.kind !== 'range'),
      ]),
    );
    const on = (target: string, min: number) => ({ kind: 'contrast', on: target, min });
    expect(constraints).toEqual({
      'color.primary': [on('color.surface', 3)],
      'color.primary-contrast': [on('color.primary', 4.5)],
      'color.focus': [on('color.surface', 3), on('color.surface-subtle', 3), on('color.primary-subtle', 3)],
      'color.surface': [],
      'color.surface-subtle': [],
      'color.text': [on('color.surface', 4.5), on('color.surface-subtle', 4.5)],
      'color.text-muted': [on('color.surface', 4.5), on('color.surface-subtle', 4.5)],
      'color.border': [on('color.surface', 3)],
      'color.border-subtle': [{ kind: 'order', relation: 'lighter-than', than: 'color.border' }],
      'color.info': [on('color.surface', 4.5)],
      'color.success': [on('color.surface', 4.5)],
      'color.warning': [on('color.surface', 4.5)],
      'color.error': [on('color.surface', 4.5)],
      'font.sans': [],
    });
  });

  describe('coverage: negative proofs', () => {
    const BASE_CSS = `@theme static {
      --color-rop-surface: #ffffff;
      --color-rop-text: #1d2d3e;
      --text-rop-a: 1rem;
    }
    @theme reference { --color-rop-text-hover: color-mix(in srgb, var(--color-rop-text) 80%, black); }`;
    const BASE_TIERS: Record<string, ThemeTierEntry> = {
      'color.surface': { tier: 'primary', type: 'color' },
      'color.text': { tier: 'primary', type: 'color', constraints: [{ kind: 'contrast', on: 'color.surface', min: 4.5 }] },
      'color.text-hover': { tier: 'advanced', type: 'color' },
      'text.a': { tier: 'fixed', type: 'length', reason: 'a reason' },
    };
    const ranged = (constraint: ThemeConstraint): Record<string, ThemeTierEntry> => ({
      ...BASE_TIERS,
      'text.a': { tier: 'advanced', type: 'length', constraints: [constraint] },
    });
    const declare = (css: string, extra: string): string => css.replace('@theme static {', `@theme static {\n${extra}`);
    const rows: Array<{ name: string; css?: string; tiers?: Record<string, ThemeTierEntry>; expected: string[] }> = [
      { name: 'a consistent pair passes (a primary colour used only as a background counts)', expected: [] },
      {
        name: 'a token in the CSS and not in theme-tiers.ts',
        css: declare(BASE_CSS, '--color-rop-sample: #123456;'),
        expected: ['--color-rop-sample is not classified in theme-tiers.ts (key color.sample)'],
      },
      {
        name: 'an entry of theme-tiers.ts the CSS does not declare',
        tiers: { ...BASE_TIERS, 'color.gone': { tier: 'advanced', type: 'color' } },
        expected: ['color.gone is classified in theme-tiers.ts but tokens.css does not declare it'],
      },
      {
        name: 'a primary colour of theme-tiers.ts the CSS does not declare (a renamed token)',
        tiers: { ...BASE_TIERS, 'color.divider': { tier: 'primary', type: 'color', constraints: [{ kind: 'order', relation: 'lighter-than', than: 'color.surface' }] } },
        expected: ['color.divider is classified in theme-tiers.ts but tokens.css does not declare it'],
      },
      {
        name: 'a range on an entry the CSS does not declare',
        tiers: { ...BASE_TIERS, 'text.gone': { tier: 'advanced', type: 'length', constraints: [{ kind: 'range', min: 1, max: 2, unit: 'px' }] } },
        expected: ['text.gone is classified in theme-tiers.ts but tokens.css does not declare it'],
      },
      {
        name: 'a primary colour in no constraint',
        tiers: { ...BASE_TIERS, 'color.text': { tier: 'primary', type: 'color', constraints: [{ kind: 'range', min: 1 }] } },
        expected: [
          'color.surface is a primary colour that appears in no contrast or ordering constraint',
          'color.text is a primary colour that appears in no contrast or ordering constraint',
          // A range on a value that is not a number is a problem of its own.
          'color.text default #1d2d3e is outside its range 1..',
        ],
      },
      {
        name: 'primary colours constrained only by an ordering pass (subject and target)',
        tiers: { ...BASE_TIERS, 'color.text': { tier: 'primary', type: 'color', constraints: [{ kind: 'order', relation: 'lighter-than', than: 'color.surface' }] } },
        expected: [],
      },
      {
        name: 'a var() that is not a theme token is not a missing reference',
        css: declare(BASE_CSS, '--text-rop-b: calc(var(--rop-modal-from-scale, 1) * var(--radix-x, 1rem));'),
        tiers: { ...BASE_TIERS, 'text.b': { tier: 'advanced', type: 'length' } },
        expected: [],
      },
      {
        name: 'a fixed entry without a reason',
        tiers: { ...BASE_TIERS, 'text.a': { tier: 'fixed', type: 'length' } },
        expected: ['text.a is fixed without a reason'],
      },
      {
        name: 'a fixed entry with a blank reason',
        tiers: { ...BASE_TIERS, 'text.a': { tier: 'fixed', type: 'length', reason: '  ' } },
        expected: ['text.a is fixed without a reason'],
      },
      {
        name: 'a derived token classified primary',
        tiers: { ...BASE_TIERS, 'color.text-hover': { tier: 'primary', type: 'color', constraints: [{ kind: 'contrast', on: 'color.surface', min: 3 }] } },
        expected: ['color.text-hover is a derived token classified primary'],
      },
      {
        name: 'two tokens with the same key',
        css: declare(BASE_CSS, '--text-rop-a--line-height: 1rem; --text-rop-a-line-height: 2rem;'),
        tiers: { ...BASE_TIERS, 'text.a-line-height': { tier: 'advanced', type: 'length' } },
        expected: ['key text.a-line-height is shared by --text-rop-a--line-height and --text-rop-a-line-height'],
      },
      {
        name: 'a derived formula that refers to a token missing from the manifest',
        css: BASE_CSS.replace('var(--color-rop-text)', 'var(--color-rop-missing)'),
        expected: ['--color-rop-text-hover refers to --color-rop-missing, which tokens.css does not declare'],
      },
      {
        name: 'a constraint on a key theme-tiers.ts does not classify',
        tiers: { ...BASE_TIERS, 'text.a': { tier: 'advanced', type: 'length', constraints: [{ kind: 'order', relation: 'larger-than', than: 'text.nope' }] } },
        expected: ['text.a has a constraint on text.nope, which theme-tiers.ts does not classify'],
      },
      // Ranges (inclusive; a rem default is read at 16px). `text.a` is 1rem.
      { name: 'a rem default inside a px range passes', tiers: ranged({ kind: 'range', min: 12, max: 20, unit: 'px' }), expected: [] },
      { name: 'a default equal to both bounds passes', tiers: ranged({ kind: 'range', min: 16, max: 16, unit: 'px' }), expected: [] },
      {
        name: 'a default below the minimum',
        tiers: ranged({ kind: 'range', min: 17, max: 20, unit: 'px' }),
        expected: ['text.a default 1rem is outside its range 17..20px'],
      },
      {
        name: 'a default above the maximum',
        tiers: ranged({ kind: 'range', min: 12, max: 15, unit: 'px' }),
        expected: ['text.a default 1rem is outside its range 12..15px'],
      },
      {
        name: 'a px default outside its range',
        css: declare(BASE_CSS, '--icon-rop-a: 12px;'),
        tiers: { ...BASE_TIERS, 'icon.a': { tier: 'advanced', type: 'length', constraints: [{ kind: 'range', min: 13, max: 18, unit: 'px' }] } },
        expected: ['icon.a default 12px is outside its range 13..18px'],
      },
      {
        name: 'a unitless default inside a unitless range passes',
        css: declare(BASE_CSS, '--font-weight-rop-a: 600;'),
        tiers: { ...BASE_TIERS, 'font-weight.a': { tier: 'advanced', type: 'font-weight', constraints: [{ kind: 'range', min: 500, max: 800 }] } },
        expected: [],
      },
      {
        name: 'a unitless default against a px range',
        css: declare(BASE_CSS, '--font-weight-rop-a: 600;'),
        tiers: { ...BASE_TIERS, 'font-weight.a': { tier: 'advanced', type: 'font-weight', constraints: [{ kind: 'range', min: 500, max: 800, unit: 'px' }] } },
        expected: ['font-weight.a default 600 is outside its range 500..800px'],
      },
      { name: 'a length default against a unitless range', tiers: ranged({ kind: 'range', min: 0, max: 100 }), expected: ['text.a default 1rem is outside its range 0..100'] },
    ];
    it.each(rows)('$name', ({ css = BASE_CSS, tiers = BASE_TIERS, expected }) => {
      expect(checkCoverage(parseThemeTokens(css), tiers)).toEqual(expected);
    });

    it('an unclassified token is left out of the joined manifest, never given a made-up tier', () => {
      const parsed = parseThemeTokens(declare(BASE_CSS, '--color-rop-sample: #123456;'));
      expect(buildThemeManifest(parsed.tokens, BASE_TIERS).map((entry) => entry.key)).toEqual(['color.surface', 'color.text', 'text.a', 'color.text-hover']);
    });
  });

  describe('the generated manifest is up to date with tokens.css', () => {
    it('the committed file matches a fresh parse', () => {
      expect(staleTokens(GENERATED_TOKENS, parseThemeTokens(tokensCss).tokens), REGENERATE).toEqual([]);
    });

    const fresh: ParsedToken[] = [
      { cssVar: '--color-rop-a', key: 'color.a', group: 'color', default: '#111111' },
      { cssVar: '--color-rop-b', key: 'color.b', group: 'color', default: 'var(--color-rop-a)', derivedFrom: 'var(--color-rop-a)' },
    ];
    it.each([
      { name: 'a fresh file', committed: fresh, expected: [] },
      { name: 'a changed default', committed: [{ ...fresh[0]!, default: '#222222' }, fresh[1]!], expected: ['--color-rop-a'] },
      { name: 'a changed key', committed: [{ ...fresh[0]!, key: 'color.zzz' }, fresh[1]!], expected: ['--color-rop-a'] },
      { name: 'a changed group', committed: [{ ...fresh[0]!, group: 'zzz' }, fresh[1]!], expected: ['--color-rop-a'] },
      { name: 'a changed formula', committed: [fresh[0]!, { ...fresh[1]!, derivedFrom: 'var(--color-rop-c)' }], expected: ['--color-rop-b'] },
      { name: 'a token that became derived', committed: [fresh[0]!, { ...fresh[1]!, derivedFrom: undefined }], expected: ['--color-rop-b'] },
      { name: 'a token added to tokens.css', committed: [fresh[0]!], expected: ['--color-rop-b'] },
      { name: 'a token removed from tokens.css', committed: [...fresh, { ...fresh[0]!, cssVar: '--color-rop-z', key: 'color.z' }], expected: ['--color-rop-z'] },
    ])('$name', ({ committed, expected }) => {
      expect(staleTokens(committed as ParsedToken[], fresh)).toEqual(expected);
    });
  });
});
