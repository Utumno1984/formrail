// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Static guard on the disabled look (#876): a disabled control is drawn with the disabled tokens
// (`--color-rop-disabled-content`, `--color-rop-disabled-surface`), never as the same control at a lower opacity.
// Three rules, each with a failing fixture below, over the shipped sources of `packages/core/src` and
// `packages/pro/src` (`.ts`, `.tsx`, `.css`; tests, stories and copy-paste examples excluded):
//   (a) an opacity utility under a disabled variant (`disabled:`, `aria-disabled:`, `data-[disabled]:`,
//       `has-[:disabled]:`, `group-disabled:`, `peer-disabled:`, their `not-` and stacked forms, and the `unavailable`
//       marks of the controls that stay focusable);
//   (b) a conditional class that adds an opacity when a disabled value is truthy (`disabled && 'opacity-50'`,
//       `app.disabled && 'opacity-60'`, `disabled ? 'opacity-50' : ''`);
//   (c) a CSS rule whose selector names `disabled` and declares `opacity`.
// No allowlist: the opacities that are not about the disabled state (edge shades, the skeleton pulse, the overlay
// keyframes, the skip link, the idle sort icon) match none of the rules.

const coreSrc = fileURLToPath(new URL('..', import.meta.url));
const proSrc = fileURLToPath(new URL('../../../pro/src', import.meta.url));

function shippedFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__snapshots__' ? [] : shippedFiles(path);
    return /\.(ts|tsx|css)$/.test(entry.name) && !/\.(test|stories|example)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

/** Block and line comments replaced by spaces, so a comment that explains the rule is never a finding. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\w])\/\/[^\n]*/g, (m, p1: string) => p1 + ' '.repeat(m.length - p1.length));
}

type Rule = 'variant' | 'conditional' | 'css-rule';
interface Finding {
  rule: Rule;
  text: string;
}

const DISABLED_WORD = /disabled|unavailable/i;
/** An opacity utility at the end of a class token (`opacity-50`, `opacity-[.4]`, `!opacity-50`, `opacity-50!`). */
const OPACITY_UTILITY = /(?:^|:)!?opacity-[^\s:]+$/;
/** `<something disabled> && '…opacity-…'` or `<something disabled> ? '…opacity-…'`. */
const CONDITIONAL = /[\w.?]*(?:disabled|unavailable)\w*\s*(?:&&|\?)\s*(['"`])[^'"`]*?(?<![\w-])opacity-[^'"`\s]*/gi;
/** A CSS rule: its selector (no braces in it) and the first declarations of its block. */
const CSS_RULE = /([^{}]*)\{([^{}]*)\}/g;

function scan(source: string, kind: 'script' | 'css'): Finding[] {
  const text = stripComments(source);
  const found: Finding[] = [];
  for (const token of text.split(/[\s'"`]+/)) {
    if (!OPACITY_UTILITY.test(token)) continue;
    const variants = token.slice(0, token.lastIndexOf('opacity-'));
    if (DISABLED_WORD.test(variants)) found.push({ rule: 'variant', text: token });
  }
  for (const m of text.matchAll(CONDITIONAL)) found.push({ rule: 'conditional', text: m[0] });
  if (kind === 'css') {
    for (const m of text.matchAll(CSS_RULE)) {
      if (/disabled/i.test(m[1]!) && /(?:^|[;\s])opacity\s*:/.test(m[2]!)) found.push({ rule: 'css-rule', text: `${m[1]!.trim()} { … }` });
    }
  }
  return found;
}

describe('disabled look guard (#876)', () => {
  it('no shipped source of core or pro draws the disabled state with an opacity', () => {
    const findings = [coreSrc, proSrc].flatMap((root) =>
      shippedFiles(root).flatMap((file) =>
        scan(readFileSync(file, 'utf8'), file.endsWith('.css') ? 'css' : 'script').map(
          (f) => `${relative(join(coreSrc, '..', '..'), file)}: ${f.rule}: ${f.text}`,
        ),
      ),
    );
    expect(findings).toEqual([]);
  });

  it('the scan really reads the sources (both packages, a known file of each kind)', () => {
    const files = [...shippedFiles(coreSrc), ...shippedFiles(proSrc)].map((f) => f.replaceAll('\\', '/'));
    expect(files.some((f) => f.endsWith('core/src/button/Button.tsx'))).toBe(true);
    expect(files.some((f) => f.endsWith('core/src/styles/tokens.css'))).toBe(true);
    expect(files.some((f) => f.includes('/pro/src/'))).toBe(true);
    expect(files.some((f) => /\.(test|stories)\./.test(f))).toBe(false);
  });

  // Input -> expected verdict: every rule has at least one failing case, and the opacities of the library that are
  // not about the disabled state pass.
  const cases: [string, string, 'script' | 'css', Rule[]][] = [
    ['disabled variant', "'disabled:cursor-not-allowed disabled:opacity-50'", 'script', ['variant']],
    ['aria-disabled variant', "'aria-disabled:opacity-50'", 'script', ['variant']],
    ['data-[disabled] variant', "'data-[disabled]:opacity-50'", 'script', ['variant']],
    ['has-[:disabled] variant', "'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50'", 'script', ['variant']],
    ['group-disabled variant', "'group-disabled:opacity-40'", 'script', ['variant']],
    ['peer-disabled variant', "'peer-disabled:opacity-40'", 'script', ['variant']],
    ['not- form', "'not-disabled:opacity-100'", 'script', ['variant']],
    ['stacked form', "'forced-colors:aria-disabled:hover:opacity-[.4]'", 'script', ['variant']],
    ['important form', "'aria-disabled:!opacity-50'", 'script', ['variant']],
    ['unavailable mark on the children', "'data-[rop-unavailable]:[&>*]:opacity-60'", 'script', ['variant']],
    ['conditional &&', "cn(ROOT, disabled && 'opacity-50')", 'script', ['conditional']],
    ['conditional on a member', "cn(ICON, app.disabled && 'opacity-60')", 'script', ['conditional']],
    ['conditional ternary', 'className={isDisabled ? `opacity-50 cursor-not-allowed` : undefined}', 'script', ['conditional']],
    ['css rule', '.x:disabled { color: red; opacity: 0.5; }', 'css', ['css-rule']],
    ['css rule, attribute selector', '[aria-disabled="true"] .icon {opacity:.4}', 'css', ['css-rule']],
    // Not about the disabled state: no finding.
    ['the grey of the tokens', "'disabled:text-rop-disabled-content aria-disabled:bg-rop-disabled-surface'", 'script', []],
    ['idle sort icon', "export const sortIconIdleClass = 'opacity-0';", 'script', []],
    ['skip link', "'opacity-0 focus:pointer-events-auto focus:opacity-100'", 'script', []],
    ['edge shade fallback', "'not-supports-[color:color-mix(in_srgb,red,blue)]:before:opacity-24'", 'script', []],
    ['edge shade shown', "'[&:is([data-rop-overflow-start]>*>*)]:visible [&:is([data-rop-overflow-start]>*>*)]:opacity-100'", 'script', []],
    ['a comment that names the old look', "// was: disabled:opacity-50\nconst A = 'block';", 'script', []],
    ['skeleton keyframes', '@keyframes rop-skeleton-pulse { 50% { opacity: 0.5; } }', 'css', []],
    ['a disabled rule without opacity', '.x:disabled { color: GrayText; }', 'css', []],
    ['opacity next to a disabled value, not under it', "cn(A, disabled && 'text-rop-disabled-content', 'opacity-0')", 'script', []],
  ];
  it.each(cases)('%s', (_name, source, kind, expected) => {
    expect(scan(source, kind).map((f) => f.rule)).toEqual(expected);
  });
});
