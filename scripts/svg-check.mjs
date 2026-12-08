// SVG check, in CHECK mode only: it reports, it never rewrites a file (ticket #813). Runs in `npm run lint`, so in
// the CI `lint` job too. Configuration: svgo.config.mjs (shared with the fix command it prints).
//
//   1. Every `.svg` file under packages/, site-root/ and .storybook/ (Storybook assets) goes through SVGO: the check
//      fails when the optimised output differs from the file, with the command that fixes it.
//   2. The inline SVG of the components (`<svg>` elements in packages/*/src/**/*.tsx, stories and tests excluded, and
//      SVG markup written as a string, such as a `data:image/svg+xml,` URL built from literals) is
//      read on the TypeScript AST, serialised, and run through the same configuration: the check fails on what SVGO
//      can optimise (editor metadata, redundant attributes, path data with more decimals than configured, default
//      values), naming the file, the line and the suggested output.
//      JSX is not SVG: an attribute whose value is an expression (`className={cn(...)}`, `{...props}`) or a child
//      expression (`{title}`) is set aside, not guessed, and listed in the summary. A literal expression (`{2}`,
//      `{'round'}`, `{false}`) is its literal value, and `{...name}` of a module-level `const name = { ... }` whose
//      values are all literals is expanded (the `stroke` preset of internal/icons.tsx).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { optimize } from 'svgo';
import svgoConfig from '../svgo.config.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FILE_ROOTS = ['packages', 'site-root', '.storybook'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'storybook-static', 'storybook-static-pro', 'test-results', 'playwright-report']);
const INLINE_FILE = /\.tsx$/;
const NOT_COMPONENT = /\.(stories|test)\.tsx$/;
/** Whether the check lints the inline SVG of a file (a path relative to the repository): a component `.tsx` under a `src` directory of `packages`. */
export const isInlineSvgSource = (rel) => INLINE_FILE.test(rel) && !NOT_COMPONENT.test(rel) && /[\\/]src[\\/]/.test(rel);
const JSX_ATTR = 'data-jsx-attr-';
const JSX_SPREAD = 'data-jsx-spread-';

// SVG attributes that are camelCase in SVG itself (React keeps them as they are). Every other camelCase JSX name is
// a presentation attribute written the React way (`strokeWidth` -> `stroke-width`).
const SVG_CAMEL = new Set(
  (
    'viewBox preserveAspectRatio pathLength gradientUnits gradientTransform patternUnits patternContentUnits ' +
    'patternTransform clipPathUnits maskUnits maskContentUnits markerUnits markerWidth markerHeight refX refY ' +
    'spreadMethod stdDeviation textLength lengthAdjust startOffset baseFrequency numOctaves kernelMatrix ' +
    'kernelUnitLength tableValues filterUnits primitiveUnits stitchTiles surfaceScale specularConstant ' +
    'specularExponent diffuseConstant edgeMode targetX targetY xChannelSelector yChannelSelector limitingConeAngle ' +
    'pointsAtX pointsAtY pointsAtZ attributeName attributeType calcMode keyPoints keySplines keyTimes repeatCount ' +
    'repeatDur requiredExtensions systemLanguage zoomAndPan'
  ).split(' '),
);
const REACT_TO_SVG = { className: 'class', xlinkHref: 'xlink:href', xmlnsXlink: 'xmlns:xlink', xmlSpace: 'xml:space', xmlLang: 'xml:lang' };
const SVG_TO_REACT = Object.fromEntries(Object.entries(REACT_TO_SVG).map(([react, svg]) => [svg, react]));

export function svgAttributeName(jsxName) {
  if (REACT_TO_SVG[jsxName]) return REACT_TO_SVG[jsxName];
  if (SVG_CAMEL.has(jsxName) || jsxName.includes('-') || jsxName.includes(':')) return jsxName;
  return jsxName.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

export function jsxAttributeName(svgName) {
  if (SVG_TO_REACT[svgName]) return SVG_TO_REACT[svgName];
  if (/^(aria|data)-/.test(svgName) || SVG_CAMEL.has(svgName) || !svgName.includes('-')) return svgName;
  return svgName.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

const escapeAttr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escapeText = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** The literal value of a JSX attribute expression, or undefined when it is not a literal. */
function literalValue(expression) {
  if (!expression) return undefined;
  let node = expression;
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression?.(node)) node = node.expression;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return String(Number(node.text));
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return String(-Number(node.operand.text));
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return 'true';
  if (node.kind === ts.SyntaxKind.FalseKeyword) return 'false';
  return undefined;
}

/** Module-level `const name = { key: literal, ... }` objects of a file (the spreadable attribute presets). */
function literalObjects(sourceFile) {
  const objects = new Map();
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
    for (const decl of statement.declarationList.declarations) {
      let init = decl.initializer;
      while (init && (ts.isAsExpression(init) || ts.isParenthesizedExpression(init) || ts.isSatisfiesExpression?.(init))) init = init.expression;
      if (!ts.isIdentifier(decl.name) || !init || !ts.isObjectLiteralExpression(init)) continue;
      const entries = [];
      let literal = true;
      for (const prop of init.properties) {
        const key = prop.name && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) ? prop.name.text : undefined;
        const value = ts.isPropertyAssignment(prop) ? literalValue(prop.initializer) : undefined;
        if (key === undefined || value === undefined) literal = false;
        else entries.push([key, value]);
      }
      if (literal) objects.set(decl.name.text, entries);
    }
  }
  return objects;
}

/** Every literal value an attribute expression can take (`cond ? 'a' : 'b'`), or undefined. */
function literalValues(expression) {
  if (!expression) return undefined;
  let node = expression;
  while (ts.isParenthesizedExpression(node)) node = node.expression;
  if (ts.isConditionalExpression(node)) {
    const a = literalValues(node.whenTrue);
    const b = literalValues(node.whenFalse);
    return a && b ? [...new Set([...a, ...b])] : undefined;
  }
  const value = literalValue(node);
  return value === undefined ? undefined : [value];
}

const MAX_VARIANTS = 16;
const lineOf = (sourceFile, node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

/**
 * Serialise a JSX `<svg>` element to SVG markup. Expressions are set aside: an attribute becomes a placeholder
 * `data-jsx-attr-N` / `data-jsx-spread-N` (SVGO keeps data-* attributes, so the element keeps its shape), and the
 * original source text is kept in `placeholders`; a child expression is dropped. Both are listed in `skipped`.
 */
export function serialiseJsxSvg(element, sourceFile, objects = literalObjects(sourceFile), { dropExpressionElements = false } = {}) {
  const placeholders = [];
  const skipped = [];
  // Attributes whose expression can only take a few literal values (`d={next ? 'M6 3...' : 'M10 3...'}`): every
  // combination is checked, as its own variant.
  const slots = [];
  const serialise = (node) => {
    if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s*\n\s*/g, ' ');
      return text.trim() ? escapeText(text) : '';
    }
    if (ts.isJsxExpression(node)) {
      if (node.expression) skipped.push({ line: lineOf(sourceFile, node), what: `child {${node.expression.getText(sourceFile)}}` });
      return '';
    }
    if (ts.isJsxFragment(node)) return node.children.map(serialise).join('');
    const opening = ts.isJsxElement(node) ? node.openingElement : node;
    const tag = opening.tagName.getText(sourceFile);
    if (!/^[a-z]/.test(tag)) {
      skipped.push({ line: lineOf(sourceFile, node), what: `component <${tag}>` });
      return '';
    }
    if (
      dropExpressionElements &&
      node !== element &&
      opening.attributes.properties.some((a) => ts.isJsxSpreadAttribute(a) || (a.initializer && ts.isJsxExpression(a.initializer) && !literalValues(a.initializer.expression)))
    ) {
      skipped.push({ line: lineOf(sourceFile, node), what: `element <${tag}> (an expression attribute it needs is set aside)` });
      return '';
    }
    const attrs = [];
    for (const attr of opening.attributes.properties) {
      if (ts.isJsxSpreadAttribute(attr)) {
        const name = ts.isIdentifier(attr.expression) ? attr.expression.text : undefined;
        if (name && objects.has(name)) {
          for (const [key, value] of objects.get(name)) attrs.push(`${svgAttributeName(key)}="${escapeAttr(value)}"`);
          continue;
        }
        const n = placeholders.push(`{...${attr.expression.getText(sourceFile)}}`) - 1;
        attrs.push(`${JSX_SPREAD}${n}="1"`);
        skipped.push({ line: lineOf(sourceFile, attr), what: `attribute {...${attr.expression.getText(sourceFile)}}` });
        continue;
      }
      const jsxName = attr.name.getText(sourceFile);
      let value;
      if (!attr.initializer) value = 'true';
      else if (ts.isStringLiteral(attr.initializer)) value = attr.initializer.text;
      else if (ts.isJsxExpression(attr.initializer)) {
        const values = literalValues(attr.initializer.expression);
        if (values?.length === 1) value = values[0];
        else if (values && slots.reduce((n, v) => n * v.length, values.length) <= MAX_VARIANTS) {
          const k = slots.push(values.map(escapeAttr)) - 1;
          attrs.push(`${svgAttributeName(jsxName)}="\u0000${k}\u0000"`);
          continue;
        }
      }
      if (value === undefined) {
        const n = placeholders.push(`${jsxName}=${attr.initializer.getText(sourceFile)}`) - 1;
        attrs.push(`${JSX_ATTR}${n}="1"`);
        skipped.push({ line: lineOf(sourceFile, attr), what: `attribute ${jsxName}=${attr.initializer.getText(sourceFile)}` });
        continue;
      }
      attrs.push(`${svgAttributeName(jsxName)}="${escapeAttr(value)}"`);
    }
    const open = `<${tag}${attrs.length ? ` ${attrs.join(' ')}` : ''}`;
    if (!ts.isJsxElement(node)) return `${open}/>`;
    return `${open}>${node.children.map(serialise).join('')}</${tag}>`;
  };
  const template = serialise(element);
  let variants = [template];
  slots.forEach((values, k) => {
    variants = variants.flatMap((markup) => values.map((value) => markup.replace(`\u0000${k}\u0000`, value)));
  });
  return { markup: variants[0], variants, placeholders, skipped };
}

/** SVG markup back to JSX, with the set-aside expressions put back (for the suggested output). */
export function toJsx(markup, placeholders) {
  return markup
    .replace(/<([a-zA-Z][\w:-]*)((?:\s+[^\s=/>]+="[^"]*")*)\s*(\/?)>/g, (_, tag, attrs, selfClosing) => {
      const out = [];
      for (const [, name, value] of attrs.matchAll(/\s+([^\s=/>]+)="([^"]*)"/g)) {
        if (name.startsWith(JSX_ATTR)) out.push(placeholders[Number(name.slice(JSX_ATTR.length))]);
        else if (name.startsWith(JSX_SPREAD)) out.push(placeholders[Number(name.slice(JSX_SPREAD.length))]);
        else out.push(`${jsxAttributeName(name)}="${value}"`);
      }
      return `<${tag}${out.length ? ` ${out.join(' ')}` : ''}${selfClosing ? ' /' : ''}>`;
    })
    .trim();
}

/** SVGO with the shared configuration, and the same parse/serialise round trip without any plugin. */
export function optimiseMarkup(markup, config = svgoConfig) {
  try {
    const neutral = optimize(markup, { ...config, multipass: false, plugins: [] }).data;
    const optimised = optimize(markup, config).data;
    return { neutral, optimised, changed: neutral !== optimised };
  } catch (error) {
    // Not SVG (a sentence that happens to start with `<svg`), or broken markup: a finding, never a crash.
    return { error: String(error.message ?? error).split('\n')[0] };
  }
}

/** SVG markup from a string value: itself when it starts with `<svg`, the payload of an SVG data URL. */
function svgText(value) {
  if (value === undefined) return undefined;
  const data = /^\s*data:image\/svg\+xml(;[^,]*)?,(.*)$/is.exec(value);
  let text = value;
  if (data) {
    try {
      text = /;base64/i.test(data[1] ?? '') ? Buffer.from(data[2], 'base64').toString('utf8') : decodeURIComponent(data[2]);
    } catch {
      text = data[2];
    }
  }
  return /^\s*<svg[\s>]/.test(text) ? text : undefined;
}

/** The text of a string literal, or of a `+` chain of string literals; otherwise undefined. */
function stringValue(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = stringValue(node.left);
    const right = stringValue(node.right);
    return left !== undefined && right !== undefined ? left + right : undefined;
  }
  if (ts.isParenthesizedExpression(node)) return stringValue(node.expression);
  return undefined;
}

/** The outermost `<svg>` elements of a TSX source, and SVG markup written as a string literal. */
export function inlineSvgs(text, fileName = 'file.tsx') {
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const objects = literalObjects(sourceFile);
  const found = [];
  const visit = (node) => {
    // SVG markup written as a string: plain, or a whole `data:image/svg+xml[;base64],...` URL literal, or a
    // `data:` URL built from literals around `encodeURIComponent(...)` (as in Avatar.example.tsx).
    const text = svgText(stringValue(node));
    if (text !== undefined) {
      found.push({ line: lineOf(sourceFile, node), markup: text, variants: [text], placeholders: [], skipped: [], string: true });
      return;
    }
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      if (opening.tagName.getText(sourceFile) === 'svg') {
        const svg = serialiseJsxSvg(node, sourceFile, objects);
        // An element whose needed attribute is a set-aside expression (a `<path d={...}>`) looks empty to SVGO,
        // which would drop it: those elements are left out of the check instead (listed in the summary).
        const lost = svg.variants.some((markup) => {
          const { neutral, optimised, error } = optimiseMarkup(markup);
          return !error && (optimised.match(/data-jsx-/g) ?? []).length < (neutral.match(/data-jsx-/g) ?? []).length;
        });
        found.push({ line: lineOf(sourceFile, node), ...(lost ? serialiseJsxSvg(node, sourceFile, objects, { dropExpressionElements: true }) : svg) });
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

function walk(dir, keep) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path, keep));
    else if (keep(path)) out.push(path);
  }
  return out;
}

/** The whole check on a tree. Returns `{ ok, lines, findings, skipped, counts }`. */
export function run({ root = REPO, config = svgoConfig } = {}) {
  const findings = [];
  const skipped = [];
  const svgFiles = FILE_ROOTS.flatMap((r) => walk(join(root, r), (p) => p.endsWith('.svg')));
  for (const file of svgFiles) {
    const text = readFileSync(file, 'utf8');
    const rel = relative(root, file);
    let optimised;
    try {
      optimised = optimize(text, { ...config, path: file }).data;
    } catch (error) {
      findings.push({ file: rel, line: 1, message: 'is not valid SVG markup:', suggestion: String(error.message ?? error).split('\n')[0] });
      continue;
    }
    if (optimised !== text) {
      findings.push({ file: rel, line: 1, message: `not optimised. Fix: npx svgo --config svgo.config.mjs ${rel}`, suggestion: optimised.trim() });
    }
  }
  const tsxFiles = walk(join(root, 'packages'), (p) => isInlineSvgSource(relative(root, p)));
  let inlineCount = 0;
  for (const file of tsxFiles) {
    const text = readFileSync(file, 'utf8');
    if (!text.includes('<svg') && !text.includes('data:image/svg+xml')) continue;
    const rel = relative(root, file);
    for (const svg of inlineSvgs(text, file)) {
      inlineCount++;
      for (const s of svg.skipped) skipped.push(`${rel}:${s.line} ${s.what}`);
      for (const markup of svg.variants) {
        const { optimised, changed, error } = optimiseMarkup(markup, config);
        if (error) {
          findings.push({ file: rel, line: svg.line, message: `${svg.string ? 'SVG string' : 'inline <svg>'} is not valid SVG markup:`, suggestion: error });
        } else if (changed) {
          findings.push({
            file: rel,
            line: svg.line,
            message: `${svg.string ? 'SVG string' : 'inline <svg>'} can be optimised. Suggested output:`,
            suggestion: svg.string ? optimised.trim() : toJsx(optimised, svg.placeholders),
          });
        }
      }
    }
  }
  const lines = [`svg-check: ${svgFiles.length} .svg file(s), ${inlineCount} inline <svg> in ${tsxFiles.length} component file(s).`];
  if (skipped.length) {
    lines.push(`  ${skipped.length} JSX expression(s) set aside, not checked:`);
    for (const s of skipped) lines.push(`    ${s}`);
  }
  for (const f of findings) lines.push(`  ${f.file}:${f.line} ${f.message}\n    ${f.suggestion}`);
  const ok = !findings.length;
  lines.push(ok ? 'svg-check: OK' : `svg-check: FAILED (${findings.length} finding(s); this check never rewrites files)`);
  return { ok, lines, findings, skipped, counts: { files: svgFiles.length, inline: inlineCount } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--root');
  const result = run({ root: i > -1 ? resolve(process.argv[i + 1]) : REPO });
  console.log(result.lines.join('\n'));
  process.exit(result.ok ? 0 : 1);
}
