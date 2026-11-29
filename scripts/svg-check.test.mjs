// The SVG check (#813): svgo.config.mjs keeps what the components rely on, and scripts/svg-check.mjs reports, in
// check mode only, the .svg files and inline JSX <svg> that SVGO can still optimise.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { inlineSvgs, jsxAttributeName, optimiseMarkup, run, svgAttributeName, toJsx } from './svg-check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const tree = (files) => {
  const root = mkdtempSync(join(tmpdir(), 'svg-check-'));
  dirs.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};
const optimised = (markup) => optimiseMarkup(markup).optimised;

describe('the shared SVGO configuration never removes what the components rely on', () => {
  const kept = [
    ['viewBox', '<svg viewBox="0 0 24 24"><path d="M1 1h2"/></svg>', 'viewBox="0 0 24 24"'],
    ['pathLength', '<svg viewBox="0 0 24 24"><path pathLength="1" d="M1 1h2"/></svg>', 'pathLength="1"'],
    ['aria-hidden', '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M1 1h2"/></svg>', 'aria-hidden="true"'],
    ['focusable', '<svg focusable="false" viewBox="0 0 24 24"><path d="M1 1h2"/></svg>', 'focusable="false"'],
    ['role', '<svg role="img" aria-label="x" viewBox="0 0 24 24"><path d="M1 1h2"/></svg>', 'role="img"'],
    ['stroke="currentColor"', '<svg viewBox="0 0 24 24" stroke="currentColor"><path stroke="currentColor" d="M1 1h2"/></svg>', '<path stroke="currentColor"'],
    ['fill="none"', '<svg viewBox="0 0 24 24" fill="none"><path fill="none" d="M1 1h2"/></svg>', '<path fill="none"'],
    ['stroke="none" (a default, but inherited from the HTML inline)', '<svg viewBox="0 0 24 24" stroke="none"><path d="M1 1h2"/></svg>', 'stroke="none"'],
    ['an empty data-* hook', '<svg data-rop-icon="" viewBox="0 0 24 24"><path d="M1 1h2"/></svg>', 'data-rop-icon=""'],
    ['an id referenced by aria-labelledby', '<svg aria-labelledby="t1" viewBox="0 0 24 24"><title id="t1">Close</title><path d="M1 1h2"/></svg>', 'id="t1"'],
  ];
  it.each(kept)('keeps %s', (_, markup, expected) => {
    expect(optimised(markup)).toContain(expected);
  });

  it('keeps the attributes in their original order (no sortAttrs)', () => {
    const markup = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"><path d="M1 1h2"/></svg>';
    expect(optimiseMarkup(markup).changed).toBe(false);
  });

  it('keeps stroke-width and a round-cap dot while stroke is set (the plugins still see the kept attributes)', () => {
    const markup = '<svg viewBox="0 0 24 24" fill="none"><path d="M12 7.5v.01" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
    expect(optimiseMarkup(markup).changed).toBe(false);
  });

  it('keeps two separate paths separate (no mergePaths)', () => {
    expect(optimised('<svg viewBox="0 0 24 24"><path d="M1 1h2"/><path d="M5 5h2"/></svg>').match(/<path/g)).toHaveLength(2);
  });

  it('optimises an unoptimised path, editor metadata, a default value and excess decimals', () => {
    expect(optimised('<svg viewBox="0 0 24 24"><path d="M6 6L18 18"/></svg>')).toContain('d="m6 6 12 12"');
    expect(optimised('<svg viewBox="0 0 24 24"><path d="M1.123456 1h2"/></svg>')).toContain('d="M1.123 1h2"');
    expect(optimiseMarkup('<svg viewBox="0 0 24 24"><rect width="2" height="2" fill-opacity="1"/></svg>').changed).toBe(true);
    const inkscape = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:version="1.0" viewBox="0 0 2 2"><path d="M0 0h1"/></svg>';
    expect(optimised(inkscape)).not.toContain('inkscape');
  });
});

describe('inline JSX <svg>', () => {
  it('maps the React attribute names to SVG and back', () => {
    expect(svgAttributeName('strokeWidth')).toBe('stroke-width');
    expect(svgAttributeName('className')).toBe('class');
    expect(svgAttributeName('viewBox')).toBe('viewBox');
    expect(svgAttributeName('pathLength')).toBe('pathLength');
    expect(svgAttributeName('aria-hidden')).toBe('aria-hidden');
    expect(jsxAttributeName('stroke-linecap')).toBe('strokeLinecap');
    expect(jsxAttributeName('class')).toBe('className');
    expect(jsxAttributeName('data-rop-x')).toBe('data-rop-x');
  });

  it('reads literal expressions as values and expands a spread of a module-level literal object', () => {
    const [svg] = inlineSvgs(`const stroke = { viewBox: '0 0 24 24', fill: 'none', strokeWidth: 2 } as const;
      export const a = <svg {...stroke} focusable={false}><path d="M6 6l12 12" /></svg>;`);
    expect(svg.markup).toBe('<svg viewBox="0 0 24 24" fill="none" stroke-width="2" focusable="false"><path d="M6 6l12 12"/></svg>');
    expect(svg.skipped).toEqual([]);
    expect(svg.line).toBe(2);
  });

  it('sets aside an expression attribute and reports it, and puts it back in the suggestion', () => {
    const [svg] = inlineSvgs('export const a = <svg viewBox="0 0 24 24" className={cn("a", b)}>{title}<path d="M6 6L18 18" /></svg>;');
    expect(svg.skipped.map((s) => s.what)).toEqual(['attribute className={cn("a", b)}', 'child {title}']);
    const { optimised: out, changed } = optimiseMarkup(svg.markup);
    expect(changed).toBe(true);
    expect(toJsx(out, svg.placeholders)).toBe('<svg viewBox="0 0 24 24" className={cn("a", b)}><path d="m6 6 12 12" /></svg>');
  });

  it('checks every literal branch of a conditional attribute', () => {
    const [svg] = inlineSvgs(`export const a = <svg viewBox="0 0 16 16"><path d={next ? 'm6 3 5 5-5 5' : 'M10 3L5 8l5 5'} /></svg>;`);
    expect(svg.variants).toHaveLength(2);
    expect(svg.variants.map((v) => optimiseMarkup(v).changed)).toEqual([false, true]);
  });

  it('leaves out an element whose needed attribute is an expression, instead of a false "remove it"', () => {
    const [svg] = inlineSvgs('export const a = <svg viewBox="0 0 16 16"><path d={pathFor(x)} /><path d="M6 6L8 8" /></svg>;');
    expect(svg.skipped.map((s) => s.what)).toContain('element <path> (an expression attribute it needs is set aside)');
    expect(svg.markup).toBe('<svg viewBox="0 0 16 16"><path d="M6 6L8 8"/></svg>');
  });

  it('takes the outermost <svg> only, and ignores <svg> written in comments', () => {
    const svgs = inlineSvgs('// <svg viewBox="0 0 1 1"/>\nexport const a = <svg viewBox="0 0 2 2"><g><path d="M0 0h1"/></g></svg>;');
    expect(svgs).toHaveLength(1);
  });
});

describe('scripts/svg-check.mjs', () => {
  const clean = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0h1"/></svg>\n';
  it('fails on an unoptimised .svg file with the fix command, and never rewrites it', () => {
    const dirty = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2">\n  <path d="M0 0L1 0" fill="#ffffff"/>\n</svg>\n';
    const root = tree({ 'site-root/a.svg': dirty, 'packages/x/src/b.svg': clean });
    const result = run({ root });
    expect(result.ok).toBe(false);
    expect(result.findings.map((f) => f.file)).toEqual(['site-root/a.svg']);
    expect(result.findings[0].message).toBe('not optimised. Fix: npx svgo --config svgo.config.mjs site-root/a.svg');
    expect(readFileSync(join(root, 'site-root/a.svg'), 'utf8')).toBe(dirty);
  });

  it('fails on an optimisable inline <svg> of a component, naming the file and the line; stories and tests excluded', () => {
    const component = 'export const A = () => (\n  <svg viewBox="0 0 24 24"><path d="M6 6L18 18" /></svg>\n);\n';
    const root = tree({
      'packages/x/src/A.tsx': component,
      'packages/x/src/A.stories.tsx': component,
      'packages/x/src/A.test.tsx': component,
      '.storybook/public/icon.svg': clean,
    });
    const result = run({ root });
    expect(result.findings.map((f) => `${f.file}:${f.line}`)).toEqual(['packages/x/src/A.tsx:2']);
    expect(result.findings[0].suggestion).toBe('<svg viewBox="0 0 24 24"><path d="m6 6 12 12" /></svg>');
    expect(result.counts).toEqual({ files: 1, inline: 1 });
  });

  it('lists the set-aside JSX expressions in the summary', () => {
    const root = tree({ 'packages/x/src/A.tsx': 'export const A = () => <svg viewBox="0 0 24 24" className={c}><path d="m6 6 12 12" /></svg>;\n' });
    const result = run({ root });
    expect(result.ok).toBe(true);
    expect(result.lines.join('\n')).toContain('1 JSX expression(s) set aside, not checked:\n    packages/x/src/A.tsx:1 attribute className={c}');
  });

  it('is green on this repository and runs in npm run lint (so in the CI lint job)', () => {
    const out = spawnSync('node', [join(ROOT, 'scripts/svg-check.mjs')], { encoding: 'utf8' });
    expect(out.stdout).toContain('svg-check: OK');
    expect(out.status).toBe(0);
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.lint).toBe('eslint . && node scripts/svg-check.mjs');
  });
});
