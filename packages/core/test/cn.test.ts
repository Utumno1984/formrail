// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { cssRaw, tokenNamesCss } from '../scripts/css-raw-plugin';
import { cn } from '../src/index';
import { parseTokenScale, type TokenGroup } from '../src/utils/token-scale';

describe('cn', () => {
  it('keeps the last of two conflicting utilities', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4');
  });

  it('knows the z-index tokens: the last one wins', () => {
    expect(cn('z-rop-modal', 'z-rop-popover')).toBe('z-rop-popover');
    expect(cn('z-rop-tooltip', 'z-rop-sticky')).toBe('z-rop-sticky');
  });

  it('knows the font-family tokens: only the last one stays', () => {
    expect(cn('font-rop-mono', 'font-rop-sans')).toBe('font-rop-sans');
  });

  it('keeps a token font size AND a token text color (they are different groups)', () => {
    expect(cn('text-rop-body', 'text-rop-error')).toBe('text-rop-body text-rop-error');
    expect(cn('text-rop-error', 'text-rop-body')).toBe('text-rop-error text-rop-body');
  });

  it('keeps only the last of two token font sizes, and the last of two token colors', () => {
    expect(cn('text-rop-body', 'text-rop-title-lg')).toBe('text-rop-title-lg');
    expect(cn('text-rop-error', 'text-rop-success')).toBe('text-rop-success');
    expect(cn('bg-rop-surface', 'bg-rop-primary')).toBe('bg-rop-primary');
  });

  it('knows the derived color tokens (their own block in tokens.css): they conflict as any other color', () => {
    expect(cn('bg-rop-primary', 'bg-rop-primary-hover')).toBe('bg-rop-primary-hover');
    expect(cn('bg-rop-primary-hover', 'bg-rop-surface-pressed')).toBe('bg-rop-surface-pressed');
    expect(cn('bg-rop-error-active', 'bg-rop-readonly-surface')).toBe('bg-rop-readonly-surface');
    expect(cn('text-rop-primary-active', 'text-rop-readonly-indicator')).toBe('text-rop-readonly-indicator');
    expect(cn('text-rop-body', 'text-rop-primary-hover')).toBe('text-rop-body text-rop-primary-hover');
  });

  it('does not let a color token conflict with a size token that shares a word', () => {
    // `rop-text-muted` is a color, `rop-title-sm` is a size.
    expect(cn('text-rop-text-muted', 'text-rop-title-sm')).toBe('text-rop-text-muted text-rop-title-sm');
  });

  it('knows the radius tokens', () => {
    expect(cn('rounded-rop-sm', 'rounded-rop-lg')).toBe('rounded-rop-lg');
  });

  it('respects variants: a class without variant does not remove one with a variant', () => {
    expect(cn('hover:px-2', 'hover:px-4')).toBe('hover:px-4');
    expect(cn('md:z-rop-modal', 'z-rop-popover')).toBe('md:z-rop-modal z-rop-popover');
    expect(cn('z-rop-popover', 'md:z-rop-modal')).toBe('z-rop-popover md:z-rop-modal');
  });

  it('arbitrary values and tokens conflict: the last one wins', () => {
    expect(cn('z-[5]', 'z-rop-modal')).toBe('z-rop-modal');
    expect(cn('z-rop-modal', 'z-[5]')).toBe('z-[5]');
  });

  it('accepts undefined, null, false, arrays and conditional objects (clsx)', () => {
    expect(cn('a', undefined, null, false, 'b')).toBe('a b');
    expect(cn(['a', ['b', false]], { c: true, d: false })).toBe('a b c');
    expect(cn()).toBe('');
    expect(cn(undefined, null, false)).toBe('');
    expect(cn('a', undefined)).not.toContain('undefined');
    expect(cn('  a  ', '', 'b')).not.toMatch(/\s{2,}/);
  });
});

const packageDir = resolve(import.meta.dirname, '..');
const tokensCss = readFileSync(join(packageDir, 'src/styles/tokens.css'), 'utf8');
const scale = parseTokenScale(tokensCss);
const GROUPS = Object.keys(scale) as TokenGroup[];

describe('the embedded token names', () => {
  it('the embedded token names give the same scale', () => {
    const embedded = parseTokenScale(tokenNamesCss(tokensCss));
    for (const group of GROUPS) {
      expect(scale[group], group).not.toEqual([]);
      expect(embedded[group], group).toEqual(scale[group]);
    }
    // A size written as an `@utility`, not as a token.
    expect(embedded.text).toContain('rop-control-responsive');
  });

  it('holds names only: no value, rule or comment of the stylesheet', () => {
    expect(tokenNamesCss(tokensCss)).toMatch(/^(--(color|text|font|radius|z-index)-rop-[a-z0-9-]+:)+$/);
  });

  const SHEET = `
    /* A note (with parentheses) naming --color-rop-ghost: and @utility text-rop-ghost { } */
    @theme static {
      --color-rop-a: #fff; --color-rop-b: color-mix(in srgb, var(--color-rop-a) 8%, white);
      --text-rop-s: 1rem; --text-rop-s--line-height: 1rem; --font-rop-f: serif; --radius-rop-r: 1px; --z-index-rop-z: 1;
    }
    @utility text-rop-u { font-size: 1px; }`;

  it('takes a new token with no further edit, and nothing from a comment', () => {
    expect(parseTokenScale(tokenNamesCss(`${SHEET} @theme { --radius-rop-new: 2px; }`))).toEqual({
      color: ['rop-a', 'rop-b'],
      text: ['rop-s', 'rop-u'],
      font: ['rop-f'],
      radius: ['rop-r', 'rop-new'],
      'z-index': ['rop-z'],
    });
  });

  it.each(GROUPS)('fails when the %s group is empty', (group) => {
    const without = SHEET.replace(new RegExp(`--${group}-rop-`, 'g'), '--other-').replace(
      group === 'text' ? '@utility text-rop-u' : /(?!)/,
      '',
    );
    expect(() => tokenNamesCss(without)).toThrow(`no ${group} token name`);
  });
});

describe('the css-raw build plugin', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'css-raw-'));
    mkdirSync(join(dir, 'utils'));
    mkdirSync(join(dir, 'styles'));
    for (const file of ['utils/cn.ts', 'utils/other.ts']) {
      writeFileSync(join(dir, file), "export { default } from '../styles/tokens.css?raw';\n");
    }
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const bundle = async (entry: string): Promise<string> => {
    const result = await build({
      entryPoints: [join(dir, entry)],
      bundle: true,
      format: 'esm',
      write: false,
      plugins: [cssRaw],
      logLevel: 'silent',
    });
    return (result.outputFiles[0] as { text: string }).text;
  };

  it('gives cn() the names and every other importer the whole text without comments', async () => {
    writeFileSync(join(dir, 'styles/tokens.css'), tokensCss);
    const names = await bundle('utils/cn.ts');
    expect(names).toContain(tokenNamesCss(tokensCss));
    expect(names).not.toContain('@theme');
    const whole = await bundle('utils/other.ts');
    expect(whole).toContain('@theme static');
    expect(whole).toContain('--color-rop-blue-600: #0a6ed1;');
    expect(whole).not.toContain('Single source of truth');
  });

  it('fails the build when a group is empty', async () => {
    writeFileSync(join(dir, 'styles/tokens.css'), '@theme { --color-rop-a: red; }');
    await expect(bundle('utils/cn.ts')).rejects.toThrow('no text token name');
  });
});

describe('cn() from dist (requires a prior `npm run build`)', () => {
  const PREFIX: Record<TokenGroup, string> = { color: 'bg-', text: 'text-', font: 'font-', radius: 'rounded-', 'z-index': 'z-' };
  const dist = join(packageDir, 'dist');

  // Every token class against the next one of its group and against one of each other group.
  const pairs = GROUPS.flatMap((group) =>
    scale[group].flatMap((name, index) => [
      [`${PREFIX[group]}${name}`, `${PREFIX[group]}${scale[group][(index + 1) % scale[group].length]}`],
      ...GROUPS.map((other) => [`${PREFIX[group]}${name}`, `${PREFIX[other]}${scale[other][0]}`]),
      [`text-${scale.color[0]}`, `${PREFIX[group]}${name}`],
    ]),
  );
  pairs.push(['text-rop-control-responsive', 'text-rop-body'], ['text-rop-body', 'text-rop-control-responsive']);
  pairs.push(['text-rop-text', 'text-rop-control-responsive']);

  it.each(['index.js', 'index.cjs'])('resolves the same conflicts as the sources (%s)', async (entry) => {
    const path = join(dist, entry);
    const built = entry.endsWith('.cjs')
      ? (createRequire(import.meta.url)(path) as { cn: typeof cn })
      : ((await import(/* @vite-ignore */ path)) as { cn: typeof cn });
    expect(pairs.map((pair) => built.cn(...pair))).toEqual(pairs.map((pair) => cn(...pair)));
    expect(built.cn('text-rop-control-responsive', 'text-rop-body')).toBe('text-rop-body');
  });

  it('publishes no token value inside its JavaScript or source maps', () => {
    const files = readdirSync(dist).filter((file) => /\.(js|cjs)(\.map)?$/.test(file));
    const embedding = files.filter((file) => readFileSync(join(dist, file), 'utf8').includes('--z-index-rop-modal:'));
    expect(embedding.length).toBeGreaterThanOrEqual(4);
    for (const file of embedding) {
      const text = readFileSync(join(dist, file), 'utf8');
      expect(text, file).not.toMatch(/@theme static|@keyframes rop-spinner|--z-index-rop-modal: *30/);
    }
  });
});
