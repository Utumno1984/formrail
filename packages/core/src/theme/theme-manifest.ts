/**
 * The theme token manifest: the generated part (names, keys, defaults, formulas, read from tokens.css)
 * joined with the hand-written classification of `theme-tiers.ts`. Internal: not exported from
 * `src/index.ts` (the bundle budget is unchanged); the theme schema and the Theme Builder consume it.
 */
import { GENERATED_TOKENS } from './theme-manifest.generated';
import { referencedTokens, type ParsedToken, type ParsedTokens } from './theme-parse';
import { THEME_TIERS, type ThemeConstraint, type ThemeTier, type ThemeTierEntry, type ThemeTokenType } from './theme-tiers';

export interface ThemeTokenEntry {
  cssVar: string;
  key: string;
  tier: ThemeTier;
  group: string;
  type: ThemeTokenType;
  /** The value in tokens.css (the formula, for a derived token). */
  default: string;
  /** The formula of a derived token; `null` for a base token. */
  derivedFrom: string | null;
  constraints: readonly ThemeConstraint[];
  /** `false` when the value is compiled into the CSS. */
  runtime: boolean;
  /** `root` when the value is resolved on `:root` only. */
  scope: 'element' | 'root';
  /** Why a `fixed` token is not themable. */
  reason: string | null;
}

/** Joins the parsed tokens with their classification; an unclassified token is left out (see `checkCoverage`). */
export function buildThemeManifest(tokens: readonly ParsedToken[], tiers: Readonly<Record<string, ThemeTierEntry>>): ThemeTokenEntry[] {
  return tokens.flatMap((token) => {
    const tier = Object.hasOwn(tiers, token.key) ? tiers[token.key] : undefined;
    if (tier === undefined) return [];
    return [
      {
        cssVar: token.cssVar,
        key: token.key,
        tier: tier.tier,
        group: token.group,
        type: tier.type,
        default: token.default,
        derivedFrom: token.derivedFrom ?? null,
        constraints: tier.constraints ?? [],
        runtime: tier.runtime ?? true,
        scope: tier.scope ?? 'element',
        reason: tier.reason ?? null,
      },
    ];
  });
}

/** The keys a constraint refers to. */
const constraintTargets = (constraint: ThemeConstraint): string[] =>
  constraint.kind === 'contrast' ? [constraint.on] : constraint.kind === 'order' ? [constraint.than] : [];

/**
 * A default as a number in the unit of its range: px for a `px` range (a `rem` value read at 16px), a plain
 * number for a range without a unit; `null` when the default is anything else (`var()`, `calc()`, a colour).
 */
function rangeValue(value: string, unit: 'px' | undefined): number | null {
  const match = /^(-?\d*\.?\d+)(px|rem)?$/.exec(value);
  if (match === null || (match[2] === undefined) !== (unit === undefined)) return null;
  return Number(match[1]) * (match[2] === 'rem' ? 16 : 1);
}

/**
 * Every way tokens.css and `theme-tiers.ts` disagree, as messages naming the token; empty when they agree.
 */
export function checkCoverage(parsed: ParsedTokens, tiers: Readonly<Record<string, ThemeTierEntry>>): string[] {
  const problems: string[] = [];
  const byKey = new Map<string, ParsedToken>();
  const names = new Set(parsed.tokens.map((token) => token.cssVar));
  for (const name of new Set(parsed.duplicates)) problems.push(`${name} is declared more than once in tokens.css`);
  for (const token of parsed.tokens) {
    const other = byKey.get(token.key);
    if (other !== undefined) problems.push(`key ${token.key} is shared by ${other.cssVar} and ${token.cssVar}`);
    byKey.set(token.key, token);
    if (!Object.hasOwn(tiers, token.key)) problems.push(`${token.cssVar} is not classified in theme-tiers.ts (key ${token.key})`);
    for (const name of referencedTokens(token.default)) {
      if (!names.has(name)) problems.push(`${token.cssVar} refers to ${name}, which tokens.css does not declare`);
    }
  }
  const constrained = new Set<string>();
  for (const [key, entry] of Object.entries(tiers)) {
    for (const constraint of entry.constraints ?? []) {
      const targets = constraintTargets(constraint);
      if (targets.length > 0) constrained.add(key);
      for (const target of targets) {
        constrained.add(target);
        if (!Object.hasOwn(tiers, target)) problems.push(`${key} has a constraint on ${target}, which theme-tiers.ts does not classify`);
      }
    }
  }
  for (const [key, entry] of Object.entries(tiers)) {
    const token = byKey.get(key);
    if (token === undefined) problems.push(`${key} is classified in theme-tiers.ts but tokens.css does not declare it`);
    if (entry.tier === 'fixed' && !entry.reason?.trim()) problems.push(`${key} is fixed without a reason`);
    if (entry.tier === 'primary' && token?.derivedFrom !== undefined) problems.push(`${key} is a derived token classified primary`);
    if (entry.tier === 'primary' && entry.type === 'color' && !constrained.has(key)) {
      problems.push(`${key} is a primary colour that appears in no contrast or ordering constraint`);
    }
    for (const constraint of entry.constraints ?? []) {
      if (constraint.kind !== 'range' || token === undefined) continue;
      const value = rangeValue(token.default, constraint.unit);
      if (value === null || value < (constraint.min ?? -Infinity) || value > (constraint.max ?? Infinity)) {
        problems.push(`${key} default ${token.default} is outside its range ${constraint.min ?? ''}..${constraint.max ?? ''}${constraint.unit ?? ''}`);
      }
    }
  }
  return problems;
}

/**
 * The tokens whose committed generated entry differs from a fresh parse of tokens.css (name, key,
 * default or formula), plus the ones added or removed since; empty when the generated file is fresh.
 */
export function staleTokens(committed: readonly ParsedToken[], fresh: readonly ParsedToken[]): string[] {
  const serialise = (token: ParsedToken): string => JSON.stringify([token.key, token.group, token.default, token.derivedFrom ?? null]);
  const before = new Map(committed.map((token) => [token.cssVar, serialise(token)]));
  const after = new Map(fresh.map((token) => [token.cssVar, serialise(token)]));
  const names = [...new Set([...before.keys(), ...after.keys()])];
  return names.filter((name) => before.get(name) !== after.get(name));
}

export const THEME_MANIFEST: readonly ThemeTokenEntry[] = buildThemeManifest(GENERATED_TOKENS, THEME_TIERS);
