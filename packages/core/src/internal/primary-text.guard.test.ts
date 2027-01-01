// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Static guard (#1134): text and icons in the primary colour use `primary-text`, which a theme with a light primary
// sets to a dark shade. No `text-rop-primary`, `-hover` or `-active` utility in the component sources of core and Pro,
// in any spelling. Fills (`bg-`), indicators and control borders stay on the primary. Comments are ignored.

const coreSrc = fileURLToPath(new URL('..', import.meta.url));
const proSrc = fileURLToPath(new URL('../../../pro/src', import.meta.url));

/** Shipped sources: not tests, stories or copy-paste examples. */
function shippedFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return shippedFiles(path);
    return /\.(ts|tsx|css)$/.test(entry.name) && !/\.(test|stories|example)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

// `primary`, `primary-hover`, `primary-active` only: not `primary-text…`, `primary-contrast` or `primary-subtle`.
const TOKEN = '--color-rop-primary(?:-hover|-active)?(?![\\w-])';
const PRIMARY_TEXT = new RegExp(
  [
    '(?<![\\w-])text-rop-primary(?:-hover|-active)?(?![\\w-])',
    `(?<![\\w-])text-\\((?:color:)?${TOKEN}`,
    `(?<![\\w-])text-\\[[^\\]\\s]*${TOKEN}`,
    `\\[color:[^\\]\\s]*${TOKEN}`,
  ].join('|'),
  'g',
);

function offences(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\w])\/\/[^\n]*/g, '$1');
  return code.match(PRIMARY_TEXT) ?? [];
}

describe('primary text guard', () => {
  const files = [...shippedFiles(coreSrc), ...shippedFiles(proSrc)];

  it('scans the sources of core and Pro, stylesheets included', () => {
    expect(files.some((f) => f.startsWith(coreSrc) && f.endsWith('controls.css'))).toBe(true);
    expect(files.some((f) => f.startsWith(proSrc) && f.endsWith('.tsx'))).toBe(true);
  });

  it('no text utility of the primary fill colour is left', () => {
    expect(files.flatMap((f) => offences(readFileSync(f, 'utf8')).map((found) => `${f}: ${found}`))).toEqual([]);
  });

  it.each([
    "'text-rop-primary'",
    "'font-semibold text-rop-primary underline'",
    "'rop-hover:text-rop-primary-hover'",
    "'aria-checked:text-rop-primary-active'",
    "'!text-rop-primary'",
    "'text-rop-primary/80'",
    "'text-(--color-rop-primary)'",
    "'text-(color:--color-rop-primary-hover)'",
    "'text-[var(--color-rop-primary)]'",
    "'hover:[color:var(--color-rop-primary-active)]'",
    '.a { @apply active:text-rop-primary-active; }',
  ])('flags %s', (source) => {
    expect(offences(source)).toHaveLength(1);
  });

  it.each([
    "'text-rop-primary-text text-rop-primary-text-hover text-rop-primary-text-active'",
    "'text-rop-primary-contrast'",
    "'bg-rop-primary border-rop-primary bg-rop-primary-subtle'",
    "'text-(--color-rop-primary-text)'",
    "'text-[var(--color-rop-primary-contrast)]'",
    '// text-rop-primary in a line comment',
    '/* text-rop-primary in a block comment */',
  ])('accepts %s', (source) => {
    expect(offences(source)).toEqual([]);
  });
});
