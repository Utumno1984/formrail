/**
 * Reads every theme token out of `tokens.css` (the single source of the values): name, semantic key,
 * default value and, for the derived tokens of the `@theme reference` block, the formula. It extends
 * the approach of `utils/token-scale.ts` (comments stripped, `parseDerivedTokens` failing loudly on a
 * malformed reference block) to every namespace, without changing the functions `cn()` uses.
 * Erasable TypeScript only, no extension on relative imports resolved by the bundler: the generator
 * (`scripts/theme-manifest.mjs`) runs this file with Node's type stripping.
 */
import { parseDerivedTokens, stripComments } from '../utils/token-scale';

export interface ParsedToken {
  /** `--color-rop-primary` */
  cssVar: string;
  /** Semantic key, `<group>.<name>` (`color.primary`, `text.body-line-height`). */
  key: string;
  /** The namespace (`color`, `text`, `z-index`, `font-weight`, ...). */
  group: string;
  /** The value declared in tokens.css (the formula itself for a derived token). */
  default: string;
  /** The formula of a derived token of the `@theme reference` block. */
  derivedFrom?: string;
}

export interface ParsedTokens {
  tokens: ParsedToken[];
  /** Custom properties declared more than once (one entry each in `tokens`). */
  duplicates: string[];
}

// `--<namespace>-rop-<name>`, whatever the namespace (a new `--shadow-rop-*` needs no code change). A
// variable of the `rop` namespace alone (`--rop-modal-from-scale`, set by a component) is not a token.
const TOKEN_NAME_RE = /^--([a-z][a-z-]*?)-rop-([a-z0-9][a-z0-9-]*)$/;
// A block opening (with its prelude), a block end, or a custom-property declaration.
const SCAN_RE = /([^{};]*)\{|\}|(--[a-z0-9-]+)\s*:\s*([^;{}]*)/g;
const VAR_RE = /var\(\s*(--[a-z0-9-]+)/g;

/** The group and the semantic key of a token name; `null` when the name is not a theme token. */
export function tokenIdentity(cssVar: string): { group: string; key: string } | null {
  const match = TOKEN_NAME_RE.exec(cssVar);
  if (match === null) return null;
  const [, group, name] = match as unknown as [string, string, string];
  // A companion variable (`--text-rop-body--line-height`) is a token of its own: `text.body-line-height`.
  return { group, key: `${group}.${name.replace(/--/g, '-')}` };
}

/** The theme tokens a value refers to with `var()` (`color-mix(in srgb, var(--color-rop-primary) 8%, white)`). */
export function referencedTokens(value: string): string[] {
  return [...value.matchAll(VAR_RE)].map((match) => match[1] as string).filter((name) => tokenIdentity(name) !== null);
}

/**
 * Every `--<namespace>-rop-*` declaration of the source, in file order, one entry per name. A name
 * declared twice keeps the value of its `@theme` (non-reference) declaration and is listed in
 * `duplicates`. Throws as `parseDerivedTokens` does on a malformed `@theme reference` block.
 */
export function parseThemeTokens(css: string): ParsedTokens {
  const derived = parseDerivedTokens(css);
  const byName = new Map<string, { token: ParsedToken; fromTheme: boolean }>();
  const duplicates: string[] = [];
  const blocks: string[] = [];
  for (const match of stripComments(css).matchAll(SCAN_RE)) {
    if (match[0] === '}') {
      blocks.pop();
      continue;
    }
    if (match[2] === undefined) {
      blocks.push((match[1] as string).trim());
      continue;
    }
    const cssVar = match[2];
    const identity = tokenIdentity(cssVar);
    if (identity === null) continue;
    const value = (match[3] as string).trim();
    const outer = blocks[0] ?? '';
    const fromTheme = /^@theme\b/.test(outer) && !/\breference\b/.test(outer);
    const seen = byName.get(cssVar);
    if (seen !== undefined) {
      duplicates.push(cssVar);
      if (fromTheme && !seen.fromTheme) Object.assign(seen, { fromTheme, token: { ...seen.token, default: value } });
      continue;
    }
    const formula = derived.get(cssVar);
    byName.set(cssVar, { fromTheme, token: { cssVar, ...identity, default: value, ...(formula === undefined ? {} : { derivedFrom: formula }) } });
  }
  return { tokens: [...byName.values()].map((seen) => seen.token), duplicates };
}
