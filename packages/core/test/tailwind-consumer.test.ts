// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDerivedTokens } from '../src/utils/token-scale';
import { customProperties, hoverRules } from './helpers/css-analysis';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixtureDir = join(packageDir, 'test/fixtures/tailwind-consumer');
const local = join(packageDir, 'node_modules/.bin/tailwindcss');
const bin = existsSync(local) ? local : resolve(packageDir, '../../node_modules/.bin/tailwindcss');

function compile(input: string): string {
  const out = mkdtempSync(join(tmpdir(), 'rop-consumer-'));
  try {
    execFileSync(bin, ['-i', join(fixtureDir, input), '-o', join(out, 'out.css')], {
      cwd: fixtureDir,
      stdio: 'pipe',
    });
    return readFileSync(join(out, 'out.css'), 'utf8');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

const GUARD = '@media (hover: hover) and (pointer: fine)';
const squash = (css: string): string => css.replace(/\s+/g, ' ');

describe('a Tailwind v4 consumer (theme.css + @source), requires a prior build', () => {
  it('generates the token utilities with the token values', () => {
    const css = squash(compile('input.css'));
    expect(css).toMatch(/\.z-rop-popover \{ z-index: var\(--z-index-rop-popover\); \}/);
    expect(css).toMatch(/--z-index-rop-popover: 40;/);
    expect(css).toMatch(/\.font-rop-mono \{ font-family: var\(--font-rop-mono\); \}/);
    expect(css).toMatch(/--font-rop-mono: [^;]*monospace;/);
    expect(css).toMatch(/\.text-rop-error \{ color: var\(--color-rop-error\); \}/);
  });

  it('the rop-hover variant keeps the hover guard even when the consumer redefines `hover`', () => {
    const rules = hoverRules(compile('override-hover.css'));
    const library = rules.filter((r) => r.selector.includes('rop-hover'));
    expect(library.length).toBeGreaterThan(0);
    for (const r of library) expect(r.media, r.selector).toContain(GUARD);
    // The consumer's own `hover:` is the unguarded one it asked for: the override really applied.
    const own = rules.find((r) => r.selector.includes('hover\\:underline') && !r.selector.includes('rop-hover'));
    expect(own).toBeDefined();
    expect(own?.media ?? []).not.toContain(GUARD);
  });

  it('the derived tokens are unset there too: no declaration, the formula lives in the utilities', () => {
    const css = compile('input.css');
    const declared = customProperties(css);
    const derived = parseDerivedTokens(readFileSync(join(packageDir, 'dist/theme.css'), 'utf8'));
    expect(derived.size).toBeGreaterThan(0);
    for (const [name, value] of derived) {
      expect(declared.has(name), name).toBe(false);
      // Public, and no component reads it (see styles.test.ts).
      if (name !== '--color-rop-primary-muted') expect(css, name).toContain(`var(${name}, ${value})`);
    }
    expect(declared.has('--color-rop-primary')).toBe(true);
  });

  it('--theme(<token>) keeps the override, --theme(<token> inline) gives the bare formula (documented)', () => {
    const css = squash(compile('theme-function.css'));
    const formula = 'color-mix(in srgb, var(--color-rop-primary) 80%, black)';
    expect(css).toContain(`background-color: var(--color-rop-primary-hover, ${formula});`);
    expect(css).toContain(`background-color: ${formula};`);
  });

  it('a build-time @theme redefinition of a derived token replaces the slot', () => {
    const css = squash(compile('override-derived.css'));
    expect(css).toMatch(/--color-rop-primary-hover: #123456;/);
    expect(css).toMatch(/\{ background-color: var\(--color-rop-primary-hover\); \}/);
  });

  it('control text size: a consumer `@theme` override of both tokens reaches the utility, on every screen', () => {
    const css = squash(compile('override-control.css'));
    // Declared once each, with the consumer's value: the library never redefines them under a media query
    // (inside a layer that would beat the consumer's `@theme` on a phone or a touch screen).
    expect(css.match(/--text-rop-control: [^;]*;/g)).toEqual(['--text-rop-control: 1.25rem;']);
    expect(css.match(/--text-rop-control-touch: [^;]*;/g)).toEqual(['--text-rop-control-touch: 1.5rem;']);
    expect(css).toMatch(
      /\.text-rop-control-responsive \{[^}]*font-size: var\(--text-rop-control\);[^}]*@media \(max-width: 767\.98px\), \(pointer: coarse\) \{ font-size: var\(--text-rop-control-touch\); \}/,
    );
    // The line height is fixed: no token of the touch size carries one.
    expect(css).toContain('line-height: var(--text-rop-control--line-height)');
  });

  it('control text size: the compiled styles.css declares each token once, in the theme layer, outside any media query', () => {
    const css = readFileSync(join(packageDir, 'dist/styles.css'), 'utf8');
    for (const name of ['--text-rop-control', '--text-rop-control-touch']) {
      const declarations = css.match(new RegExp(`${name}:`, 'g')) ?? [];
      expect(declarations, name).toHaveLength(1);
    }
    const theme = /@layer rop\.theme \{[\s\S]*?\n\}/.exec(css)?.[0] ?? '';
    expect(theme).toContain('--text-rop-control: 0.875rem;');
    expect(theme).toContain('--text-rop-control-touch: 1rem;');
  });

  it('generates every component class the sources name (theme.css), with the selectors of their utilities', () => {
    // #1112, parts 6, 6b and 6c: the classes are defined in theme.css and named by the built sources, so the consumer's
    // build generates them; without the definitions a table cell would lose its focus line, and a Button its hover,
    // pressed and disabled states.
    const defined = (file: string) =>
      [...readFileSync(join(packageDir, 'src/styles', file), 'utf8').matchAll(/@utility ([\w-]+)/g)].map((m) => m[1]!);
    const cells = defined('focus-ring-cells.css');
    const controls = defined('controls.css');
    // Part 6c: the focus lines of the controls join the cells' module, the state classes of the List Report cells join controls.css.
    expect(cells).toEqual([
      'rop-focus-cell',
      'rop-focus-cell-link',
      'rop-focus-cell-choice',
      'rop-focus-filled',
      'rop-focus-filled-xs',
      'rop-focus-content',
      'rop-focus-outset',
      'rop-focus-label',
      'rop-focus-label-after',
      'rop-focus-labelled-box',
      'rop-focus-inset',
      'rop-focus-disabled',
      'rop-focus-fill-link',
    ]);
    expect(controls).toHaveLength(17);
    const css = squash(compile('input.css'));
    for (const name of [...cells, ...controls]) expect(css, name).toMatch(new RegExp(String.raw`\.${name}[\s:.{\[]`));
    // The guarded hover of a variant, the tripled class of the pressed plate, the line of a focused cell.
    expect(css).toContain(
      '@media (hover: hover) and (pointer: fine) { .rop-btn-primary:not(:disabled):not([aria-disabled="true"]):hover:not(:active) { background-color: var(--color-rop-primary-hover',
    );
    expect(css).toContain(".rop-btn-plate.rop-btn-plate.rop-btn-plate:is(:active, [aria-haspopup][data-state='open']):not(:disabled, [aria-disabled='true'])");
    expect(css).toMatch(/\.rop-focus-cell:has\(:is\(:focus-visible\)\)::after \{ content: ''; position: absolute; inset: 1px; outline: var\(--focus-rop-width\) solid var\(--color-rop-focus\);/);
  });

  it('a consumer class with the same state chain as a component class comes after it, at the same specificity: it wins', () => {
    // #1112, part 6b: `cn` no longer drops the library's state utility (it is a declaration of a component class), so the
    // consumer's class wins through the cascade. In mode (b) both are in the consumer's own `utilities` layer, the
    // selectors have the same specificity (a class and an attribute or pseudo-class), and Tailwind sorts a candidate
    // with a variant after one without: the consumer's rule is later (packages/core/README.md, "Styles").
    const css = squash(compile('override-state.css'));
    const pairs: [string, string][] = [
      ['.rop-btn[aria-disabled="true"] { cursor: not-allowed; }', '.aria-disabled\\:cursor-wait[aria-disabled="true"] { cursor: wait; }'],
      ['.rop-btn:disabled { cursor: not-allowed; color: var(--color-rop-disabled-content); }', '.disabled\\:text-rop-error:disabled { color: var(--color-rop-error); }'],
      [
        '.rop-btn-unavailable-fill[aria-disabled="true"] { background-color: var(--color-rop-disabled-surface); }',
        '.aria-disabled\\:bg-rop-error[aria-disabled="true"] { background-color: var(--color-rop-error); }',
      ],
    ];
    for (const [library, consumer] of pairs) {
      expect(css, library).toContain(library);
      expect(css, consumer).toContain(consumer);
      expect(css.indexOf(consumer), consumer).toBeGreaterThan(css.indexOf(library));
    }
  });

  it('importing styles.css on top of theme.css is unsupported (duplication) but does not crash', () => {
    const css = compile('both.css');
    expect(css).toContain('.z-rop-popover');
  });
});
