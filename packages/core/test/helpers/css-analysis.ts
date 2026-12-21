/** Minimal CSS analysis helpers for the tests on the compiled stylesheet. */
import { stripComments } from '../../src/utils/token-scale';

export { stripComments };

export interface CssBlock {
  /** Selector or at-rule prelude, e.g. `.px-2`, `@layer utilities`. */
  prelude: string;
  /** Raw text between the braces; empty for statements without a block. */
  body: string;
  /** True for `@layer a, b;`-like statements. */
  statement: boolean;
}

/** Splits a stylesheet (or a block body) into its direct children, honouring nesting. */
export function topLevel(css: string): CssBlock[] {
  const source = stripComments(css);
  const blocks: CssBlock[] = [];
  let depth = 0;
  let start = 0;
  let bodyStart = -1;
  let prelude = '';
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      if (depth === 0) {
        prelude = source.slice(start, i).trim();
        bodyStart = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        blocks.push({ prelude, body: source.slice(bodyStart, i), statement: false });
        start = i + 1;
      }
    } else if (ch === ';' && depth === 0) {
      const text = source.slice(start, i).trim();
      if (text) blocks.push({ prelude: text, body: '', statement: true });
      start = i + 1;
    }
  }
  return blocks;
}

/** Every rule selector (nested ones included), at-rule preludes excluded. */
function selectorsIn(blocks: CssBlock[]): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  for (const block of blocks) {
    if (block.statement) continue;
    // The frames of a `rop-` keyframes (`from`, `to`, `50%`) are not selectors.
    if (isRopKeyframes(block.prelude)) continue;
    if (block.prelude.startsWith('@')) {
      out.push(...selectorsIn(topLevel(block.body)));
    } else {
      out.push({ selector: block.prelude, body: block.body });
      out.push(...selectorsIn(topLevel(block.body)));
    }
  }
  return out;
}

/**
 * `@keyframes rop-*`: a keyframes rule cannot live inside `@layer` (Tailwind emits it at the top
 * level), so the only guarantee is the namespace: a name that cannot collide with the host's.
 */
export function isRopKeyframes(prelude: string): boolean {
  return /^@keyframes\s+rop-[a-z0-9-]+$/.test(prelude);
}

function declaresOnlyTailwindInternals(body: string): boolean {
  const decls = body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  return decls.length > 0 && decls.every((d) => d.startsWith('--tw-'));
}

/**
 * Splits a selector list at the commas that separate selectors: not the ones inside parentheses or brackets
 * (`:is(a, b)`, `:not(:empty, [hidden])`) and not an escaped one (`\\,`, part of a class name).
 */
export function splitSelectorList(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === '\\') i++;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts;
}

/**
 * `:where(...)` as a whole selector (its closing parenthesis is the last character) in which EVERY alternative starts
 * with a class: it keeps a rule tied to a library class while giving the rule no specificity.
 */
export function isScopedWhere(part: string): boolean {
  if (!part.startsWith(':where(') || !part.endsWith(')')) return false;
  let depth = 0;
  for (let i = ':where'.length; i < part.length; i++) {
    const c = part[i];
    if (c === '\\') i++;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') {
      depth--;
      if (depth === 0 && i !== part.length - 1) return false;
    }
  }
  const inner = part.slice(':where('.length, -1);
  return splitSelectorList(inner).every((alt) => alt.startsWith('.'));
}

/**
 * Returns the reasons why a compiled stylesheet is not "safe to import in somebody else's app":
 * preflight/reset leftovers, global element selectors, rules outside `@layer`.
 * Allowed: `:root, :host` blocks that only declare custom properties (the tokens), `@property`
 * registrations, and `@layer` ordering statements.
 */
export function findGlobalLeaks(css: string): string[] {
  const problems: string[] = [];
  const clean = stripComments(css);
  if (/box-sizing:\s*border-box/.test(clean)) problems.push('preflight: box-sizing reset');

  for (const block of topLevel(css)) {
    if (block.statement) {
      if (!block.prelude.startsWith('@layer')) problems.push(`top-level statement: ${block.prelude}`);
      continue;
    }
    const prelude = block.prelude;
    if (prelude.startsWith('@layer')) continue;
    // `@property --tw-*` registrations are inert Tailwind internals (see below), not a reset.
    if (/^@property\s+--tw-/.test(prelude)) continue;
    if (isRopKeyframes(prelude)) continue;
    problems.push(`rule outside @layer: ${prelude}`);
  }

  for (const { selector, body } of selectorsIn(topLevel(css))) {
    // An escaped comma (`\,`, from an arbitrary-value class such as `grid-cols-[minmax(0,1fr)]`)
    // belongs to the class name, it does not separate two selectors.
    const parts = splitSelectorList(selector);
    // Tailwind v4 emits `*, ::before, ::after, ::backdrop { --tw-...: ...; }` (inside
    // `@layer properties`) as soon as shadow-/ring-/translate-/leading- utilities are used. Those
    // are inert internal custom properties, not a reset: allowed ONLY when the block declares
    // nothing but `--tw-*` custom properties and every selector is one of the four below.
    const tailwindInternals = ['*', '::before', '::after', '::backdrop'];
    if (parts.every((p) => tailwindInternals.includes(p)) && declaresOnlyTailwindInternals(body)) continue;
    for (const part of parts) {
      if (part === ':root' || part === ':host') {
        // Tailwind wraps a token whose value is a `color-mix(... var(--x) ...)` in a nested
        // `@supports (...) { --token: ... }` fallback: unwrap it, what is inside is still checked.
        const decls = body
          .replace(/@supports[^{}]*\{([^{}]*)\}/g, '$1;')
          .split(';')
          .map((d) => d.trim())
          .filter(Boolean);
        if (!decls.every((d) => d.startsWith('--'))) {
          problems.push(`${part} declares something other than custom properties`);
        }
        continue;
      }
      if (part.startsWith('.') || part.startsWith('&') || isScopedWhere(part)) continue;
      problems.push(`global selector: ${part}`);
    }
  }
  return problems;
}

export interface HoverRule {
  selector: string;
  /** `@media` preludes enclosing the rule, outermost first. */
  media: string[];
}

/** Every rule whose selector contains `:hover`, with the `@media` preludes that enclose it. */
export function hoverRules(css: string): HoverRule[] {
  const hits: HoverRule[] = [];
  const walk = (source: string, media: string[]): void => {
    for (const block of topLevel(source)) {
      if (block.statement) continue;
      if (block.prelude.startsWith('@')) {
        walk(block.body, block.prelude.startsWith('@media') ? [...media, block.prelude] : media);
      } else {
        if (block.prelude.includes(':hover')) hits.push({ selector: block.prelude, media });
        walk(block.body, media);
      }
    }
  };
  walk(css, []);
  return hits;
}

/** Declared custom properties (name -> value) of a CSS text. */
export function customProperties(css: string): Map<string, string> {
  const vars = new Map<string, string>();
  for (const match of stripComments(css).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)[;}]/gi)) {
    vars.set(match[1] as string, (match[2] as string).trim());
  }
  return vars;
}

export interface Declaration {
  property: string;
  value: string;
  important: boolean;
}

export interface StyleRule {
  selector: string;
  /** `@media` preludes enclosing the rule, outermost first. */
  media: string[];
  /** The rule's own declarations (not those of a nested rule), in source order. */
  declarations: Declaration[];
  /** Source order of the rule in the stylesheet: a later rule has a greater index. */
  index: number;
}

/** Every style rule with declarations, in source order, with its enclosing `@media` preludes. */
export function styleRules(css: string): StyleRule[] {
  const rules: StyleRule[] = [];
  const walk = (source: string, media: string[]): void => {
    for (const block of topLevel(source)) {
      if (block.statement) continue;
      if (block.prelude.startsWith('@')) {
        walk(block.body, block.prelude.startsWith('@media') ? [...media, block.prelude] : media);
        continue;
      }
      const declarations = topLevel(block.body)
        .filter((child) => child.statement && !child.prelude.startsWith('@'))
        .map((child) => {
          const colon = child.prelude.indexOf(':');
          const raw = child.prelude.slice(colon + 1).trim();
          const important = /\s*!important$/.test(raw);
          return { property: child.prelude.slice(0, colon).trim(), value: raw.replace(/\s*!important$/, ''), important };
        });
      if (declarations.length > 0) rules.push({ selector: block.prelude, media, declarations, index: rules.length });
      walk(block.body, media);
    }
  };
  walk(css, []);
  return rules;
}

export interface ForcedFocusReport {
  /** The focus component classes (`rop-focus-*`, `rop-list-*`) with a rule under `@media (forced-colors: active)`. */
  classes: string[];
  /** The properties those rules declare. */
  properties: string[];
  /** `<selector> <property>` of every declaration of those rules that is not `!important`. */
  notImportant: string[];
  /** As above, for an outline declaration of any other `rop-` component class (the pressed plate of a Button). */
  otherOutlinesNotImportant: string[];
  /** The selectors of the rules of `otherOutlinesNotImportant`'s scope that declare an outline. */
  otherOutlines: string[];
}

/** The forced-colours rules of the focus component classes: in forced colours the system colour must win (#1112). */
export function forcedFocusRules(css: string): ForcedFocusReport {
  const forced = styleRules(css).filter((rule) => rule.media.some((media) => media.includes('(forced-colors: active)')));
  // Tailwind's `after:` variant adds `content: var(--tw-content)` to every rule it builds: the pseudo-element's existence,
  // not a look a consumer colour could replace, and not something `!` reaches.
  const own = (d: Declaration) => !(d.property === 'content' && d.value === 'var(--tw-content)');
  const focus = forced
    .filter((rule) => /^\.rop-(?:focus|list)-/.test(rule.selector))
    .map((rule) => ({ ...rule, declarations: rule.declarations.filter(own) }));
  const others = forced.filter((rule) => /^\.rop-/.test(rule.selector) && !/^\.rop-(?:focus|list)-/.test(rule.selector) && rule.declarations.some((d) => d.property.startsWith('outline')));
  return {
    classes: [...new Set(focus.map((rule) => /^\.(rop-[\w-]+)/.exec(rule.selector)![1]!))].sort(),
    properties: [...new Set(focus.flatMap((rule) => rule.declarations.map((d) => d.property)))].sort(),
    notImportant: focus.flatMap((rule) => rule.declarations.filter((d) => !d.important).map((d) => `${rule.selector} ${d.property}`)),
    otherOutlines: others.map((rule) => rule.selector),
    otherOutlinesNotImportant: others.flatMap((rule) =>
      rule.declarations.filter((d) => d.property.startsWith('outline') && !d.important).map((d) => `${rule.selector} ${d.property}`),
    ),
  };
}

/** The focus component classes with a forced-colours rule (focus-ring-cells.css), sorted. */
export const FORCED_FOCUS_CLASSES = [
  'rop-focus-cell',
  'rop-focus-cell-link',
  'rop-focus-content',
  'rop-focus-disabled',
  'rop-focus-fill-link',
  'rop-focus-filled',
  'rop-focus-filled-xs',
  'rop-focus-inset',
  'rop-focus-label',
  'rop-focus-label-after',
  'rop-focus-labelled-box',
  'rop-focus-outset',
];
