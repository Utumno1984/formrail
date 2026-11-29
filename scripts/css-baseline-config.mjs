// The CSS Baseline check (spec §1.13.6, "Progressive-enhancement rule"), shared by `npm run lint` (source CSS,
// eslint.config.js) and scripts/css-baseline.mjs (the compiled CSS of every package): one configuration, so the
// two cannot drift apart.
//
// `css/use-baseline` of `@eslint/css` with `available: "widely"`. Its Baseline data is a snapshot of the
// `web-features` package taken when that `@eslint/css` version was released: the version pinned (exact) in
// package.json and package-lock.json is the data version. Updating the data means bumping `@eslint/css`.
//
// `formrail-css/baseline-gaps` covers what `css/use-baseline` does not see, reusing its own code and data (no
// second source of truth):
//   1. declarations placed directly inside a conditional at-rule nested in a rule (`.a { @media (...) { x: y } }`),
//      which is how Tailwind v4 compiles some utilities (`container`, the colour-opacity fallbacks), and the body of
//      a Tailwind `@utility` in the sources: the upstream rule only checks `Rule > Block > Declaration`;
//   2. functions and units nested inside another function (`min(20rem, 40dvh)`, `repeat(2, fit-content(1px))`):
//      the upstream rule only checks the top-level parts of a value;
//   3. vendor-prefixed names that the data does not know (`-webkit-line-clamp`, `::-webkit-scrollbar`): the
//      upstream rule skips any unknown name, this rule reports it unless it is guarded or allowlisted;
//   4. the value of a custom property and the fallback of `var()`, which the parser keeps as raw text
//      (`--x: light-dark(red, blue)`, `width: var(--w, anchor-size(width))`): parsed again here, and their
//      functions and units checked against the same data;
//   5. an `@supports (a) or (b)` around real declarations: not a guard (either feature may be missing). Tailwind's
//      own `@layer properties` block uses `or` around custom properties only, which guard nothing, so it passes;
//   6. the `onlyIn` scope of an allowlisted function (`fit-content()` only in grid track lists) and the
//      `withDeclaration` requirement of an allowlisted vendor property (`-webkit-line-clamp` only next to
//      `display: -webkit-box`).
// Both rules honour `@supports`: a feature named in the condition of an enclosing `@supports` block is guarded,
// except under `not` (the negative branch is the fallback, so it must use only Widely available features).
import css from '@eslint/css';
import { parse as parseCss } from '@eslint/css-tree';
import { tailwind4 } from 'tailwind-csstree';
import { CSS_BASELINE_ALLOWLIST } from './css-baseline.allowlist.mjs';

const upstreamRule = css.rules['use-baseline'];

// The same rule, with the way out added to each message, so a report on a source stylesheet says what to do (the
// compiled check prints the same advice). Only the texts change: `create` and the data are the upstream ones.
export const MESSAGE_HINT = ' Use @supports or a reviewed allowlist entry (scripts/css-baseline.allowlist.mjs, spec §1.13.6).';
const baseRule = {
  ...upstreamRule,
  meta: {
    ...upstreamRule.meta,
    messages: Object.fromEntries(Object.entries(upstreamRule.meta.messages).map(([id, text]) => [id, `${text}${MESSAGE_HINT}`])),
  },
};
const cssPlugin = { ...css, rules: { ...css.rules, 'use-baseline': baseRule } };

// The data file of the pinned `@eslint/css`, read by file URL (it is not in the package `exports`). Same data the
// rule itself imports; a version bump that moves it fails here, loudly, instead of silently checking nothing.
const DATA_URL = new URL('./data/baseline-data.js', import.meta.resolve('@eslint/css'));
export const baselineData = await import(DATA_URL.href);
for (const key of ['properties', 'propertyValues', 'atRules', 'functions', 'units', 'selectors', 'mediaConditions']) {
  if (!(baselineData[key] instanceof Map)) {
    throw new Error(`@eslint/css: ${DATA_URL.href} has no "${key}" map. Review scripts/css-baseline-config.mjs after the upgrade.`);
  }
}

const DECLARATION_HANDLER = 'Rule > Block > Declaration';
const SUPPORTS_HANDLERS = [
  'Atrule[name=/^supports$/i]',
  'Atrule[name=/^supports$/i] > AtrulePrelude > Condition',
  'Atrule[name=/^supports$/i]:exit',
];
// Conditional group rules that hold declarations when nested inside a style rule (CSS nesting).
const NESTED_GROUP = 'Atrule[name=/^(media|supports|container|layer|scope|starting-style)$/i]';
// A Tailwind `@utility` body (source CSS only: the build turns it into a style rule).
const UTILITY = 'Atrule[name=/^utility$/i]';
// A Tailwind `@theme` body: custom properties only, whose values are checked like any other custom property.
const THEME = 'Atrule[name=/^theme$/i]';
const VENDOR = /^-[a-z]+-/i;
// Properties whose values are property names, not keywords: `-webkit-backdrop-filter` there names a property.
const VALUES_ARE_PROPERTY_NAMES = new Set(['transition', 'transition-property', 'will-change']);
// Properties whose identifiers are font family names (`-apple-system`), not keywords: an unknown family is skipped
// by font matching, never a missing feature.
const VALUES_ARE_FONT_NAMES = new Set(['font-family', 'font']);

const emptyGuards = () => ({ properties: new Set(), values: new Map(), functions: new Set(), units: new Set(), selectors: new Set(), or: false });

/** Every node of a value tree, at any depth. */
function allNodes(value) {
  const found = [];
  const visit = (node) => {
    found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  for (const child of value?.children ?? []) visit(child);
  return found;
}

/**
 * Positive features of an `@supports` condition (a name after `not` is the fallback branch, never a guard): the
 * properties, the keyword values of each property, and the functions and units tested in a declaration of a
 * standard property (`--x: ...` is valid in every engine, so it tests nothing).
 */
function supportsGuards(condition) {
  const guards = emptyGuards();
  const children = condition.children ?? [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child.type === 'Identifier' && child.name.toLowerCase() === 'not') {
      i++;
      continue;
    }
    if (child.type === 'Identifier' && child.name.toLowerCase() === 'or') guards.or = true;
    if (child.type === 'SupportsDeclaration') {
      const property = child.declaration.property.toLowerCase();
      guards.properties.add(property);
      if (!property.startsWith('--')) {
        for (const node of allNodes(child.declaration.value)) {
          if (node.type === 'Identifier') {
            if (!guards.values.has(property)) guards.values.set(property, new Set());
            guards.values.get(property).add(node.name.toLowerCase());
          }
          if (node.type === 'Function') guards.functions.add(node.name.toLowerCase());
          if (node.type === 'Dimension') guards.units.add(node.unit.toLowerCase());
        }
      }
    }
    if (child.type === 'FeatureFunction' && child.feature.toLowerCase() === 'selector') {
      for (const s of child.value.children ?? []) {
        if (s.type === 'PseudoClassSelector' || s.type === 'PseudoElementSelector') guards.selectors.add(s.name.toLowerCase());
      }
    }
  }
  return guards;
}

/** Function and Dimension nodes nested inside a top-level function of a value (any depth). */
function nestedValueParts(value) {
  const found = [];
  const visit = (node, depth) => {
    if (depth > 0 && (node.type === 'Function' || node.type === 'Dimension')) found.push(node);
    for (const child of node.children ?? []) visit(child, node.type === 'Function' ? depth + 1 : depth);
  };
  for (const child of value?.children ?? []) visit(child, 0);
  return found;
}

/** Every Function node of a value, at any depth. */
function allFunctions(value) {
  const found = [];
  const visit = (node) => {
    if (node.type === 'Function') found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  for (const child of value?.children ?? []) visit(child);
  return found;
}

/** Every Identifier node of a value, at any depth (`var()` names are dashed idents, never vendor-prefixed). */
function allIdentifiers(value) {
  const found = [];
  const visit = (node) => {
    if (node.type === 'Identifier') found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  for (const child of value?.children ?? []) visit(child);
  return found;
}

/** Whether an encoded Baseline status (`"10:2015"`) meets the floor. Unknown features pass, as upstream. */
function meets(encoded, available) {
  if (!encoded) return true;
  return Number(encoded.split(':')[0]) >= (available === 'newly' ? 5 : 10);
}

/** Does a style block declare `property` (with the keyword `value`, when one is given)? */
function blockHas(block, property, value) {
  return (block?.children ?? []).some(
    (d) =>
      d.type === 'Declaration' &&
      d.property.toLowerCase() === property &&
      (value === undefined || allIdentifiers(d.value).some((i) => i.name.toLowerCase() === value)),
  );
}

/** Declarations of standard properties anywhere in a block (custom properties excluded). */
function hasStandardDeclaration(block) {
  let found = false;
  const visit = (node) => {
    if (found || !node) return;
    if (node.type === 'Declaration' && !node.property.startsWith('--')) found = true;
    for (const child of node.children ?? []) visit(child);
    if (node.block) visit(node.block);
  };
  visit(block);
  return found;
}

const REQUIREMENT_SCHEMA = {
  type: 'object',
  properties: { property: { type: 'string' }, value: { type: 'string' } },
  required: ['property'],
  additionalProperties: false,
};

const gapsSchema = {
  type: 'object',
  properties: {
    useBaseline: { type: 'object' },
    vendor: {
      type: 'object',
      properties: {
        properties: { type: 'array', items: { type: 'string' } },
        selectors: { type: 'array', items: { type: 'string' } },
        values: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
        // Vendor property -> the declaration its rule must also hold; `valueRequires` is keyed `property: value`.
        requires: { type: 'object', additionalProperties: REQUIREMENT_SCHEMA },
        valueRequires: { type: 'object', additionalProperties: REQUIREMENT_SCHEMA },
      },
      additionalProperties: false,
    },
    onlyIn: { type: 'object', additionalProperties: { type: 'array', items: { type: 'string' } } },
  },
  additionalProperties: false,
};

const baselineGaps = {
  meta: {
    type: 'problem',
    languages: ['css/css'],
    docs: { description: 'What css/use-baseline does not check: nested at-rule declarations, nested functions, vendor prefixes, allowlist scope' },
    schema: [gapsSchema],
    messages: {
      ...baseRule.meta.messages,
      vendorProperty:
        "Vendor-prefixed property '{{name}}' has no Baseline data: use the standard property, guard it with @supports, or allowlist it with a reason (scripts/css-baseline.allowlist.mjs).",
      vendorValue:
        "Vendor-prefixed value '{{name}}' of property '{{property}}' has no Baseline data: guard it with @supports or allowlist it with a reason (scripts/css-baseline.allowlist.mjs).",
      vendorSelector:
        "Vendor-prefixed selector '{{name}}' has no Baseline data: guard it with @supports selector(...) or allowlist it with a reason (scripts/css-baseline.allowlist.mjs).",
      vendorName:
        "Vendor-prefixed {{what}} '{{name}}' has no Baseline data: use the standard form or allowlist it with a reason (scripts/css-baseline.allowlist.mjs).",
      outOfScope:
        "Function '{{name}}' is allowlisted only in {{scope}}, not in '{{property}}' (scripts/css-baseline.allowlist.mjs).",
      requiresDeclaration:
        "Vendor-prefixed property '{{name}}' is allowlisted only next to '{{requirement}}' in the same rule (scripts/css-baseline.allowlist.mjs).",
      orGuard:
        '@supports with `or` is not a guard: either feature may be missing while the block applies. Write one @supports per feature, or join them with `and`.',
    },
  },
  create(context) {
    const options = context.options[0] ?? {};
    const vendorProperties = new Set(options.vendor?.properties ?? []);
    const vendorSelectors = new Set(options.vendor?.selectors ?? []);
    const vendorValues = new Map(Object.entries(options.vendor?.values ?? {}).map(([p, v]) => [p, new Set(v)]));
    const onlyIn = new Map(Object.entries(options.onlyIn ?? {}).map(([f, p]) => [f, new Set(p)]));
    const requires = new Map(Object.entries(options.vendor?.requires ?? {}));
    const valueRequires = new Map(Object.entries(options.vendor?.valueRequires ?? {}));
    const requirementText = (req) => (req.value === undefined ? req.property : `${req.property}: ${req.value}`);
    const available = options.useBaseline?.available ?? 'widely';
    const allowFunctions = new Set(options.useBaseline?.allowFunctions ?? []);
    const allowUnits = new Set(options.useBaseline?.allowUnits ?? []);
    const blocks = [];

    // The upstream rule, run on our behalf with the same options: its reports come out under this rule id.
    let nestedPart = false;
    const delegate = Object.create(context, {
      options: { value: [{ ...baseRule.meta.defaultOptions[0], ...options.useBaseline }] },
      report: {
        value(descriptor) {
          // While checking a nested part, the property itself was already checked with the whole declaration.
          if (nestedPart && descriptor.messageId === 'notBaselineProperty') return;
          context.report(descriptor);
        },
      },
    });
    const upstream = baseRule.create(delegate);
    for (const key of [DECLARATION_HANDLER, ...SUPPORTS_HANDLERS]) {
      if (typeof upstream[key] !== 'function') {
        throw new Error(`@eslint/css use-baseline has no "${key}" handler: review scripts/css-baseline-config.mjs after the upgrade.`);
      }
    }
    const checkDeclaration = upstream[DECLARATION_HANDLER];

    const guards = [];
    const guardedProperty = (name) => guards.some((g) => g.properties.has(name));
    // A vendor value is guarded only by a test of that same value on that same property (no proxy).
    const guardedValue = (property, value) => guards.some((g) => g.values.get(property)?.has(value));
    // In a custom property the property that will read the value is unknown: a test of that value on any property.
    const guardedValueAnywhere = (value) => guards.some((g) => [...g.values.values()].some((values) => values.has(value)));
    const upstreamOptions = { ...upstreamRule.meta.defaultOptions[0], ...options.useBaseline };
    const allowedPairs = new Map(Object.entries(upstreamOptions.allowPropertyValues ?? {}).map(([p, v]) => [p, new Set(v)]));

    /**
     * A vendor-prefixed keyword the data does not know, or a keyword the data marks below the floor for `property`
     * (`text-wrap: pretty`). `property` is a custom property (`--x`) when the value is a custom property's: then only
     * vendor keywords can be judged, and an allowlisted vendor value counts when its entry names this custom property,
     * or a standard property without a `withDeclaration` requirement (the rule that will read it is unknown).
     */
    function checkKeyword(id, loc, property) {
      if (VALUES_ARE_FONT_NAMES.has(property)) return;
      const value = id.name.toLowerCase();
      const custom = property.startsWith('--');
      if (VENDOR.test(value) && !(!custom && baselineData.propertyValues.get(property)?.has(value))) {
        if (custom) {
          // An entry for this very custom property, or one for a standard property with no companion requirement.
          const listed =
            vendorValues.get(property)?.has(value) ||
            [...vendorValues].some(([p, values]) => !p.startsWith('--') && values.has(value) && !valueRequires.has(`${p}: ${value}`));
          if (listed || guardedValueAnywhere(value)) return;
        } else if (vendorValues.get(property)?.has(value) || guardedValue(property, value)) {
          const req = valueRequires.get(`${property}: ${value}`);
          if (req && !guardedValue(property, value) && !blockHas(blocks.at(-1), req.property, req.value)) {
            context.report({ loc, messageId: 'requiresDeclaration', data: { name: `${property}: ${id.name}`, requirement: requirementText(req) } });
          }
          return;
        }
        context.report({ loc, messageId: 'vendorValue', data: { name: id.name, property } });
        return;
      }
      if (custom || VALUES_ARE_PROPERTY_NAMES.has(property)) return;
      const status = baselineData.propertyValues.get(property)?.get(value);
      if (status === undefined || meets(status, available) || allowedPairs.get(property)?.has(value) || guardedValue(property, value)) return;
      context.report({ loc, messageId: 'notBaselinePropertyValue', data: { property, value: id.name, availability: available } });
    }
    const guardedFunction = (name) => guards.some((g) => g.functions.has(name));
    const guardedUnit = (unit) => guards.some((g) => g.units.has(unit));
    const guardedSelector = (name) => guards.some((g) => g.selectors.has(name));

    /** Raw text the parser did not read (a custom property value, a `var()` fallback): functions, units, keywords. */
    function checkRaw(text, loc, property) {
      let tree;
      try {
        tree = parseCss(text, { context: 'value' });
      } catch {
        return;
      }
      for (const node of allNodes(tree)) {
        if (node.type === 'Function') {
          const name = node.name.toLowerCase();
          const scope = onlyIn.get(name);
          if (scope && !scope.has(property)) {
            context.report({ loc, messageId: 'outOfScope', data: { name: `${node.name}()`, scope: [...scope].join(', '), property } });
          } else if (VENDOR.test(name) && !baselineData.functions.has(name)) {
            context.report({ loc, messageId: 'vendorName', data: { what: 'function', name: `${node.name}()` } });
          } else if (!allowFunctions.has(name) && !guardedFunction(name) && !meets(baselineData.functions.get(name), available)) {
            context.report({ loc, messageId: 'notBaselineFunction', data: { function: node.name, availability: available } });
          }
        }
        if (node.type === 'Dimension') {
          const unit = node.unit.toLowerCase();
          if (!allowUnits.has(unit) && !guardedUnit(unit) && !meets(baselineData.units.get(unit), available)) {
            context.report({ loc, messageId: 'notBaselineUnit', data: { unit: node.unit, availability: available } });
          }
        }
        if (node.type === 'Identifier') checkKeyword(node, loc, property);
        if (node.type === 'Raw') checkRaw(node.value, loc, property);
      }
    }

    function declaration(node, direct) {
      const property = node.property.toLowerCase();
      if (direct) checkDeclaration(node);
      for (const part of nestedValueParts(node.value)) {
        nestedPart = true;
        try {
          checkDeclaration({ ...node, value: { ...node.value, children: [part] } });
        } finally {
          nestedPart = false;
        }
      }
      for (const fn of allFunctions(node.value)) {
        const name = fn.name.toLowerCase();
        const scope = onlyIn.get(name);
        if (scope && !scope.has(property)) {
          context.report({ loc: fn.loc, messageId: 'outOfScope', data: { name: `${fn.name}()`, scope: [...scope].join(', '), property } });
        }
        if (VENDOR.test(name) && !baselineData.functions.has(name)) {
          context.report({ loc: fn.loc, messageId: 'vendorName', data: { what: 'function', name: `${fn.name}()` } });
        }
      }
      if (node.value?.type === 'Raw') checkRaw(node.value.value, node.value.loc ?? node.loc, property);
      for (const fn of allFunctions(node.value)) {
        if (fn.name.toLowerCase() !== 'var') continue;
        for (const raw of fn.children ?? []) if (raw.type === 'Raw') checkRaw(raw.value, raw.loc ?? fn.loc, property);
      }
      if (property.startsWith('--')) return;
      if (VENDOR.test(property) && !baselineData.properties.has(property)) {
        if (guardedProperty(property)) return;
        if (!vendorProperties.has(property)) {
          context.report({ loc: node.loc, messageId: 'vendorProperty', data: { name: node.property } });
        } else if (requires.has(property)) {
          const req = requires.get(property);
          if (!blockHas(blocks.at(-1), req.property, req.value)) {
            context.report({ loc: node.loc, messageId: 'requiresDeclaration', data: { name: node.property, requirement: requirementText(req) } });
          }
        }
        return;
      }
      if (VALUES_ARE_PROPERTY_NAMES.has(property)) return;
      for (const id of allIdentifiers(node.value)) {
        // Non-vendor keywords of a parsed value are upstream's (top level); only vendor keywords are judged here.
        if (VENDOR.test(id.name)) checkKeyword(id, id.loc, property);
      }
    }

    return {
      Block(node) {
        blocks.push(node);
      },
      'Block:exit'() {
        blocks.pop();
      },
      'Atrule[name=/^supports$/i]'(node) {
        upstream['Atrule[name=/^supports$/i]'](node);
        guards.push({ ...emptyGuards(), node });
      },
      'Atrule[name=/^supports$/i] > AtrulePrelude > Condition'(node) {
        upstream['Atrule[name=/^supports$/i] > AtrulePrelude > Condition'](node);
        const found = supportsGuards(node);
        const current = guards.at(-1);
        if (found.or) {
          // Not a guard: nothing is registered (Tailwind's custom-property block guards nothing either way).
          if (hasStandardDeclaration(current.node.block)) context.report({ loc: current.node.loc, messageId: 'orGuard' });
          return;
        }
        for (const name of found.properties) current.properties.add(name);
        for (const [property, values] of found.values) {
          if (!current.values.has(property)) current.values.set(property, new Set());
          for (const value of values) current.values.get(property).add(value);
        }
        for (const name of found.functions) current.functions.add(name);
        for (const unit of found.units) current.units.add(unit);
        for (const name of found.selectors) current.selectors.add(name);
      },
      'Atrule[name=/^supports$/i]:exit'(node) {
        upstream['Atrule[name=/^supports$/i]:exit'](node);
        guards.pop();
      },
      'Rule > Block > Declaration'(node) {
        declaration(node, false);
      },
      [`Rule ${NESTED_GROUP} > Block > Declaration, ${UTILITY} > Block > Declaration, ${UTILITY} ${NESTED_GROUP} > Block > Declaration, ${THEME} > Block > Declaration`](node) {
        declaration(node, true);
      },
      'PseudoClassSelector, PseudoElementSelector'(node) {
        const name = node.name.toLowerCase();
        if (!VENDOR.test(name) || baselineData.selectors.has(name)) return;
        if (vendorSelectors.has(name) || guardedSelector(name)) return;
        const prefix = node.type === 'PseudoElementSelector' ? '::' : ':';
        context.report({ loc: node.loc, messageId: 'vendorSelector', data: { name: `${prefix}${node.name}` } });
      },
      Atrule(node) {
        const name = node.name.toLowerCase();
        if (VENDOR.test(name) && !baselineData.atRules.has(name)) {
          context.report({ loc: node.loc, messageId: 'vendorName', data: { what: 'at-rule', name: `@${node.name}` } });
        }
      },
      'Atrule[name=/^media$/i] Feature'(node) {
        const name = node.name.toLowerCase();
        if (VENDOR.test(name) && !baselineData.mediaConditions.has(name)) {
          context.report({ loc: node.loc, messageId: 'vendorName', data: { what: 'media feature', name: node.name } });
        }
      },
    };
  },
};

export const formrailCssPlugin = { meta: { name: 'formrail-css' }, rules: { 'baseline-gaps': baselineGaps } };

const STANDARD_KINDS = { atRule: 'allowAtRules', property: 'allowProperties', function: 'allowFunctions', selector: 'allowSelectors' };
const VENDOR_KINDS = new Set(['vendorProperty', 'vendorValue', 'vendorSelector']);

/** The options of the two rules for a list of allowlist entries. */
export function ruleOptions(entries = CSS_BASELINE_ALLOWLIST) {
  const useBaseline = { available: 'widely', allowAtRules: [], allowFunctions: [], allowProperties: [], allowSelectors: [], allowPropertyValues: {} };
  const vendor = { properties: [], selectors: [], values: {} };
  const onlyIn = {};
  for (const entry of entries) {
    if (STANDARD_KINDS[entry.kind]) useBaseline[STANDARD_KINDS[entry.kind]].push(entry.name);
    else if (entry.kind === 'propertyValue') (useBaseline.allowPropertyValues[entry.property] ??= []).push(entry.name);
    else if (entry.kind === 'vendorProperty') vendor.properties.push(entry.name);
    else if (entry.kind === 'vendorSelector') vendor.selectors.push(entry.name);
    else if (entry.kind === 'vendorValue') (vendor.values[entry.property] ??= []).push(entry.name);
    else throw new Error(`css-baseline allowlist: unknown kind "${entry.kind}" for "${entry.name}"`);
    if (entry.onlyIn) {
      if (entry.kind !== 'function') throw new Error(`css-baseline allowlist: "onlyIn" is supported for functions only ("${entry.name}")`);
      onlyIn[entry.name] = entry.onlyIn;
    }
    if (entry.withDeclaration) {
      if (entry.kind === 'vendorProperty') (vendor.requires ??= {})[entry.name] = entry.withDeclaration;
      else if (entry.kind === 'vendorValue') (vendor.valueRequires ??= {})[`${entry.property}: ${entry.name}`] = entry.withDeclaration;
      else throw new Error(`css-baseline allowlist: "withDeclaration" is supported for vendor properties and values only ("${entry.name}")`);
    }
  }
  // A duplicated entry is reported by scripts/css-baseline.mjs; the rule options themselves stay valid (unique items).
  const unique = (list) => [...new Set(list)];
  for (const key of Object.values(STANDARD_KINDS)) useBaseline[key] = unique(useBaseline[key]);
  for (const key of Object.keys(useBaseline.allowPropertyValues)) useBaseline.allowPropertyValues[key] = unique(useBaseline.allowPropertyValues[key]);
  return { useBaseline, gaps: { useBaseline, vendor, onlyIn } };
}

export { VENDOR_KINDS };

/**
 * The flat-config block of the check, for the given files. `entries` defaults to the reviewed allowlist; the
 * script passes `[]` to lint a probe without it.
 */
export function cssBaselineConfig({ files, entries = CSS_BASELINE_ALLOWLIST, tolerant = true }) {
  const options = ruleOptions(entries);
  return {
    files,
    plugins: { css: cssPlugin, 'formrail-css': formrailCssPlugin },
    language: 'css/css',
    // Tailwind v4 syntax (@theme, @utility, @source, @custom-variant, @apply, --value(), ...) parsed as such.
    // `tolerant` for the sources: what the Tailwind syntax still cannot read (`@keyframes` inside `@theme`,
    // `@import ... theme(...)`, an `@apply` list with `@container` or an arbitrary `[prop:value]`) is kept as raw
    // text instead of failing the file. Those parts end up in the compiled CSS, which scripts/css-baseline.mjs
    // parses with `tolerant: false` (plain CSS: anything unreadable there is an error, never a silent skip).
    languageOptions: { customSyntax: tailwind4, tolerant },
    rules: {
      'css/use-baseline': ['error', options.useBaseline],
      'formrail-css/baseline-gaps': ['error', options.gaps],
    },
  };
}
