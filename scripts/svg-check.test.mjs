// The SVG check (#813): svgo.config.mjs keeps what the components rely on, and scripts/svg-check.mjs reports, in
// check mode only, the .svg files and inline JSX <svg> that SVGO can still optimise.
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { inlineSvgs, jsxAttributeName, optimiseMarkup, run, svgAttributeName, toJsx } from './svg-check.mjs';
import svgoConfig, { protectAttributes, restoreAttributes } from '../svgo.config.mjs';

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
    ['a <title id> named by an aria-labelledby outside the SVG', '<svg viewBox="0 0 24 24"><title id="close-title">Close</title><path d="M1 1h2"/></svg>', '<title id="close-title">Close</title>'],
    ['a sprite <symbol id> that no <use> of the file references', '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="icon-close" viewBox="0 0 24 24"><path d="M1 1h2"/></symbol></svg>', '<symbol id="icon-close" viewBox="0 0 24 24"><path d="M1 1h2"/></symbol>'],
    ['a gradient used as url(#g) from a class outside the SVG', '<svg viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><path class="a" d="M1 1h2"/></svg>', '<linearGradient id="g">'],
    ['a gradient referenced with href="#g"', '<svg viewBox="0 0 24 24"><defs><linearGradient id="base"><stop offset="0" stop-color="red"/></linearGradient><linearGradient id="g" href="#base"/></defs><rect fill="url(#g)" width="2" height="2"/></svg>', 'href="#base"'],
    ['a <g> with transform, class and id (an animation target)', '<svg viewBox="0 0 24 24"><g id="mark" class="rop-mark" transform="rotate(45 12 12)"><path d="M1 1h2"/></g></svg>', '<g id="mark" class="rop-mark" transform="rotate(45 12 12)">'],
    ['a class matched by a <style> rule (no inlineStyles)', '<svg viewBox="0 0 24 24"><style>.a{fill:red}</style><path class="a" d="M1 1h2"/></svg>', 'class="a"'],
    ['stroke-width="1", an inherited default', '<svg viewBox="0 0 24 24" stroke-width="1"><path d="M1 1h2"/></svg>', 'stroke-width="1"'],
    ['fill="#000", an inherited default', '<svg viewBox="0 0 24 24"><path fill="#000" d="M1 1h2"/></svg>', 'fill="#000"'],
    ['opacity="1", a default', '<svg viewBox="0 0 24 24"><path opacity="1" d="M1 1h2"/></svg>', 'opacity="1"'],
  ];
  it.each(kept)('keeps %s', (_, markup, expected) => {
    expect(optimised(markup)).toContain(expected);
  });

  it('keeps an externally referenced id under its own name (a minifying cleanupIds would break it)', () => {
    const markup = '<svg viewBox="0 0 24 24"><title id="close-title">Close</title><path d="M1 1h2"/></svg>';
    expect(optimised(markup)).toContain('id="close-title"');
    const preset = svgoConfig.plugins.find((p) => p.name === 'preset-default');
    expect(preset.params.overrides).toMatchObject({ cleanupIds: false, removeHiddenElems: false, removeUselessDefs: false, collapseGroups: false, inlineStyles: false });
  });

  it('puts the protected attributes back even after a plugin removed them (pathLength, aria-*, data-*, role, focusable, id)', () => {
    const stripAll = { name: 'stripAll', fn: () => ({ element: { enter(node) { for (const name of Object.keys(node.attributes)) delete node.attributes[name]; } } }) };
    const config = { ...svgoConfig, multipass: false, plugins: [protectAttributes, stripAll, restoreAttributes] };
    const markup = '<svg viewBox="0 0 24 24" role="img" aria-label="Close" focusable="false" data-rop-icon="x"><path id="p" pathLength="1" aria-hidden="true" d="M1 1h2"/></svg>';
    expect(optimiseMarkup(markup, config).optimised.trim()).toBe(
      '<svg viewBox="0 0 24 24" role="img" aria-label="Close" focusable="false" data-rop-icon="x"><path id="p" pathLength="1" aria-hidden="true"/></svg>',
    );
  });

  it('keeps a transform as an attribute (never baked into the path data)', () => {
    expect(optimised('<svg viewBox="0 0 4 4"><path transform="translate(1 1)" d="M0 0h1"/></svg>')).toContain('transform="translate(1 1)"');
  });

  it('does not move the shared attributes of children onto their group', () => {
    const markup = '<svg viewBox="0 0 4 4"><g><path fill="red" d="M0 0h1"/><path fill="red" d="M0 1h1"/></g></svg>';
    expect(optimised(markup)).toContain('<g><path');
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
    expect(optimised('<svg viewBox="0 0 24 24"><rect x="0" width="2" height="2"/></svg>')).not.toContain('x="0"');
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
    // SVGO keeps a `<path>` whose `d` is set aside (no plugin drops it), so it is checked with a placeholder.
    const [kept] = inlineSvgs('export const a = <svg viewBox="0 0 16 16"><path d={pathFor(x)} /><path d="m6 6 2 2" /></svg>;');
    expect(kept.skipped.map((s) => s.what)).toEqual(['attribute d={pathFor(x)}']);
    expect(optimiseMarkup(kept.markup).changed).toBe(false);
    // An empty `<g {...rest} />` would be dropped as an empty container: it is left out, and said so.
    const [svg] = inlineSvgs('export const a = <svg viewBox="0 0 16 16"><g {...rest} /><path d="M6 6L8 8" /></svg>;');
    expect(svg.skipped.map((s) => s.what)).toContain('element <g> (an expression attribute it needs is set aside)');
    expect(svg.markup).toBe('<svg viewBox="0 0 16 16"><path d="M6 6L8 8"/></svg>');
  });

  it('also checks SVG markup written as a string (a data:image/svg+xml URL built from literals)', () => {
    const [svg] = inlineSvgs("const PHOTO = `data:image/svg+xml,${encodeURIComponent(\n  '<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 2 2\">' +\n    '<path d=\"M0 0L1 0\"/></svg>',\n)}`;");
    expect(svg).toMatchObject({ line: 2, string: true, markup: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0L1 0"/></svg>' });
    expect(optimiseMarkup(svg.markup).changed).toBe(true);
  });

  it('reads a data URL written whole: utf8, URL-encoded or base64', () => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0L1 0"/></svg>';
    const b64 = Buffer.from(markup).toString('base64');
    const svgs = inlineSvgs(
      `const a = 'data:image/svg+xml;utf8,${markup}';\nconst b = 'data:image/svg+xml,${encodeURIComponent(markup)}';\nconst c = 'data:image/svg+xml;base64,${b64}';`,
    );
    expect(svgs.map((s) => [s.line, s.markup])).toEqual([[1, markup], [2, markup], [3, markup]]);
    expect(svgs.every((s) => optimiseMarkup(s.markup).changed)).toBe(true);
  });

  it('turns markup that is not SVG into an explicit finding, never a crash', () => {
    expect(optimiseMarkup('<svg> files are not accepted').error).toBeTruthy();
    const root = tree({
      'packages/x/src/A.tsx': "export const message = '<svg> files are not accepted';\n",
      'site-root/broken.svg': '<svg><path d="M0 0"></svg>\n',
    });
    const result = run({ root });
    expect(result.ok).toBe(false);
    expect(result.findings.map((f) => `${f.file}:${f.line} ${f.message}`)).toEqual([
      'site-root/broken.svg:1 is not valid SVG markup:',
      'packages/x/src/A.tsx:1 SVG string is not valid SVG markup:',
    ]);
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
    // Spawns a Node process that loads ESLint or SVGO: seconds on a loaded machine, not the 5 s default.
  }, 30_000);
});
