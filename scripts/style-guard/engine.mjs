// #989: the static style-guard engine, shared between packages (extracted from the Pro guard of #486, behaviour
// unchanged). Colours, radii and the focus ring come from the core tokens, never from a literal typed in a component.
// Each package is a configuration of this engine (`createGuard(config)`); the Pro one is `scripts/pro-style-guard.mjs`.
//
// Configuration: `{ name, roots, skipFile?, skipDirs?, rules, allowlistPath, tokensPath? }`, paths relative to the
// repository root given to `runGuard(root)`. `roots`: the folders scanned for `*.{css,ts,tsx}` (never `*.d.ts`);
// `skipFile`: a RegExp on the file name; `skipDirs`: folder names never entered; `rules`: the enabled rule ids (an
// unknown id throws before anything is scanned); `allowlistPath`: a JSON array of entries (a missing file is an empty
// list, a file that is not valid JSON throws with its path); `tokensPath`: the tokens file, required by `unknown-token`
// (a missing file throws, it never means "no tokens").
//
// Strings are NOT ignored in TS (decision on #486): a colour literal inside a string or template is reported.
// Comments are ignored.
//
// Rules (each violation is reported as `file:line`):
//   color-literal    `#hex`, `rgb(`/`rgba(`, `hsl(`/`hsla(`, `hwb(`, `lab(`, `lch(`, `oklab(`, `oklch(`
//   radius-literal   a `border-radius` (or `borderRadius`) that is not a `var(--radius-rop-*)`/`inherit`, and `rounded-[...]`
//   outline-color    an `outline` whose colour is not `var(--color-rop-*)`, `currentColor`, `transparent` or `inherit`
//   named-color     a CSS named colour (`red`, `black`) in a colour property (also text-decoration, gradients, stop-color, scrollbar-color,
//                   -webkit-text-stroke), a custom property (`--_cs-tone: orange`), `fill`/`stroke`, a `bg-[red]`-style utility,
//                   color-mix(), a gradient or drop-shadow(). In TS/TSX the style objects are read on the TypeScript AST:
//                   every branch of a value (ternary, `&&`/`||`/`??`, parentheses, computed key, also with a cast) whatever
//                   the formatting; any other form of value (a callback, `'red'.trim()`) still has its string literals judged
//   spacing-literal  an arbitrary px/rem spacing utility off the Tailwind scale (`p-[13px]`); `p-4` is fine
//   unknown-token    a `var(--color-rop-x)` (or `--radius-rop-*`, `--text-rop-*`, ...) that `tokens.css` does not declare
//   outline-ring     a literal `outline: 2px solid`, or of the width token (the focus ring is drawn by the core constants in internal/focus-ring.ts). The only
//                   sanctioned form is a Pro CSS rule whose colour is `var(--color-rop-focus)`; in a TS/TSX string it is never allowed
//   outline-primary  `--color-rop-primary` inside an outline declaration or an `outline-rop-primary` utility: the ring is the focus token (#863)
//   outline-none     `outline: none`, `outline: 0`, `outline-none`, `outline-0`: only with an allowlist entry that names the element
//                   drawing the indicator instead (an entry no longer needed fails, rule `allowlist`)
//   color-alpha-modifier  an opacity modifier on a colour token utility (`bg-rop-info/10`, `bg-[var(--color-rop-info)]/10`);
//                   with the tokens known, `<utility>-rop-<name>/<n>` is judged only when `--color-rop-<name>` is declared
//                   (`text-rop-body/6` is a font size with its line height)
//   palette-scale    a `*-rop-blue-<step>` utility or a `--color-rop-blue-<step>` reference (the scale is internal to tokens.css)
//   system-color     a CSS system colour keyword (whole word, case-sensitive) in a colour value, outside a `forced-colors:`
//                   variant and an `@media (forced-colors: active)` block (#990); in TS the block must sit inside one
//                   string or template (see checkSource)
//   allowlist        an allowlist entry without a reason, or one that no longer matches anything (always on)
//
// A configuration with a `baselinePath` also has a shrinking baseline, `{ "<file>": { "<rule>": <count> } }`: see applyBaseline.
//
// An exception lives in the allowlist of the configuration: one entry per exception, `{ file, rule, value, context, count?, reason }`
// (`context`: exact fragment of the source line, whitespace-normalised; `count` defaults to 1).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

/** The rule ids a configuration may enable (`allowlist` is not one: allowlist problems are always reported). */
export const RULE_IDS = Object.freeze(['color-literal', 'radius-literal', 'outline-ring', 'outline-primary', 'outline-none', 'outline-color', 'named-color', 'spacing-literal', 'unknown-token', 'color-alpha-modifier', 'palette-scale', 'system-color']);

const ACCEPTED_COLOR_WORDS = /^(currentcolor|transparent|inherit|initial|unset)$/i;
// Closed list of the CSS named colours (the keywords currentColor/transparent/inherit/initial/unset/none are not in it).
const NAMED_COLORS = 'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'.split(' ');
export const NAMED_COLOR_LIST = NAMED_COLORS;
const NAMED_COLOR_WORD = new RegExp(`^(?:${NAMED_COLORS.join('|')})$`, 'i');
const OUTLINE_KEYWORD = /^(?:solid|dashed|dotted|double|groove|ridge|inset|outset|auto|thin|medium|thick|invert|hidden)$/i;
const NAMED_COLOR_RE = new RegExp(`(?<![\\w-])(?:${NAMED_COLORS.join('|')})(?![\\w-])`, 'gi');
const COLOR_PROPS = [
  'color', 'background', 'background-color', 'backgroundColor', 'box-shadow', 'boxShadow', 'text-decoration-color',
  'textDecorationColor', 'caret-color', 'caretColor', 'accent-color', 'accentColor', 'fill', 'stroke', 'column-rule-color',
  'columnRuleColor', 'column-rule', 'columnRule', 'text-decoration(?:-color)?', 'textDecoration(?:Color)?', 'text-shadow', 'textShadow',
  'background-image', 'backgroundImage', 'stop-color', 'stopColor', 'flood-color', 'floodColor', 'lighting-color', 'lightingColor',
  'scrollbar-color', 'scrollbarColor', 'text-emphasis(?:-color)?', 'textEmphasis(?:Color)?',
  '-webkit-text-stroke(?:-color)?', '[Ww]ebkitTextStroke(?:Color)?', '-webkit-text-fill-color', '[Ww]ebkitTextFillColor',
  '-webkit-tap-highlight-color', '[Ww]ebkitTapHighlightColor',
  'border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?|-(?:start|end)-(?:start|end))?(?:-color)?',
  'border(?:Top|Right|Bottom|Left|Block|Inline)?(?:Start|End)?(?:Color)?',
].join('|');
const TW_COLOR_UTILITY = '(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|shadow|fill|stroke|from|via|to|decoration|accent|caret|divide|placeholder)';
const THEME_NAMESPACE = '(?:color|radius|text|font|z-index|motion|icon|container|animate)';
const SYSTEM_COLOR_RE = /(?<![\w-])(?:AccentColorText|AccentColor|ActiveText|ButtonBorder|ButtonFace|ButtonText|CanvasText|Canvas|FieldText|Field|GrayText|HighlightText|Highlight|LinkText|MarkText|Mark|SelectedItemText|SelectedItem|VisitedText)(?![\w-])/g;
const ALPHA_RE = new RegExp(`(?<![\\w-])${TW_COLOR_UTILITY}-(?:rop-([\\w-]+)|\\[[^\\]\\s]*--color-rop-[^\\]\\s]*\\]|\\(--color-rop-[\\w-]+\\))\\/(?:\\d+(?:\\.\\d+)?|\\[[^\\]\\s]+\\]|\\([^)\\s]+\\))`, 'g');
const PALETTE_RE = new RegExp(`(?<![\\w-])(?:${TW_COLOR_UTILITY}-rop-blue-\\d+|--color-rop-blue-\\d+(?!\\s*:))(?![\\w-])`, 'g');

/** Replace comments with spaces (newlines kept, so line numbers hold). `ts`: also `//`; strings are respected. */
export function stripComments(source, kind) {
  let out = '';
  let quote = null;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && kind === 'ts') out += source[++i] ?? '';
      else if (ch === quote || (ch === '\n' && quote !== '`')) quote = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop - 1;
    } else if (kind === 'ts' && ch === '/' && next === '/') {
      const end = source.indexOf('\n', i);
      const stop = end === -1 ? source.length : end;
      out += ' '.repeat(stop - i);
      i = stop - 1;
    } else {
      if (ch === '"' || ch === "'" || (ch === '`' && kind === 'ts')) quote = ch;
      out += ch;
    }
  }
  return out;
}

/** Names declared by the core theme: `--color-rop-border: ...;` */
export function declaredTokens(tokensCss) {
  return new Set([...stripComments(tokensCss, 'css').matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
}

const normalizeLine = (s) => s.replace(/\s+/g, ' ').trim();
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

const CUSTOM_PROP = `--[\\w-]+["']?`;

/** The colour of an `outline` value is acceptable when it names a core token or a neutral keyword (`Highlight`: the system focus colour of forced-colors mode). */
function outlineColorOk(value) {
  if (/var\(\s*--color-rop-[\w-]+\s*\)/.test(value)) return true;
  const words = value.trim().split(/[\s_]+/);
  return words.some((w) => ACCEPTED_COLOR_WORDS.test(w) || w === 'Highlight') || /^(none|0)$/.test(value.trim());
}

// TS/TSX style objects are read through the TypeScript AST, not by regex on lines (#614 round 2): a value may be
// split by Prettier anywhere (`ok &&⏎ 'red'`, `err ?⏎ 'red' :⏎ 'green'`), nested (`a ? (b ? 'red' : 'blue') : 'green'`)
// or sit behind a computed key (`['--x']: 'red'`). The AST sees the same expression whatever the formatting.
const COLOR_PROP_NAME = new RegExp(`^(?:${COLOR_PROPS})$`);
const CUSTOM_PROP_NAME = /^--[\w-]+$/;
const OUTLINE_PROP_NAME = /^outline(?:-color|Color)?$/;
const SVG_PAINT_ATTR = /^(?:fill|stroke)$/;
const VALUE_OPERATORS = new Set([ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.PlusToken]);

/** A wrapper that does not change the value: parentheses, `as T`, `satisfies T`, `<T>x`, `x!`. */
const isTransparent = (n) =>
  ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression(n);

/**
 * The static name of an object key: `color`, `'--x'`, `` `--x` ``, `['--x']`, `` [`--x`] ``, also behind casts and parentheses at
 * any depth (`['--x' as string]`, `['color' as const]`, `[('--x' as any)!]`); null when it is computed from a variable.
 */
function keyName(name) {
  let n = ts.isComputedPropertyName(name) ? name.expression : name;
  while (isTransparent(n)) n = n.expression;
  return ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text : null;
}

const isAssignment = (kind) => kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;

/** The condition of a control-flow statement: never a value, skipped like the condition of a ternary. */
function conditionOf(node) {
  if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node) || ts.isSwitchStatement(node) || ts.isCaseClause(node)) return node.expression;
  if (ts.isForStatement(node)) return node.condition;
  return undefined;
}

/**
 * What a property value can evaluate to: the string/template literals (`{ at, text, whole?, inTemplate? }`, `at` = index
 * of the first character of `text` in the source; a template with substitutions gives its head with `whole` = the full raw
 * template, then its other pieces with `inTemplate`) and the bare identifiers (`{ at, text }`). Walks the branches of ternaries, `&&`/`||`/`??`/`+`, parentheses, casts, `{...}[key]`
 * maps, arrays, call arguments, the receiver of a method call (`'red'.trim()`) and an IIFE callee (`(() => 'red')()`) at any
 * depth; never the condition of a ternary, nor a callee that is a name.
 *
 * Any other node (a callback `(row) => ...` with an expression or a block body, a property access, `await`, ...) is not
 * trusted to be colour-free (#614 round 3, decision of 2026-11-21): its descendant string/template literals are collected
 * all the same, except the conditions (`if`/`while`/`for`/`switch`/`case`, ternary) and the types. Below such a node `bare`
 * is false: identifiers and numbers are no longer judged (`(row) => row.red`, a parameter called `red`, are not colours).
 */
function valueLeaves(sf, node, out = { literals: [], identifiers: [] }, bare = true) {
  const src = sf.text;
  const piece = (lit, closer) => {
    const start = lit.getStart(sf) + 1;
    return { at: start, text: src.slice(start, lit.end - closer) };
  };
  const walk = (n, b = bare) => valueLeaves(sf, n, out, b);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) out.literals.push(piece(node, 1));
  else if (ts.isNumericLiteral(node)) {
    if (bare) out.literals.push({ at: node.getStart(sf), text: node.getText(sf) });
  } else if (ts.isTemplateExpression(node)) {
    const whole = piece(node, 1).text;
    out.literals.push({ ...piece(node.head, 2), whole });
    for (const span of node.templateSpans) {
      walk(span.expression);
      out.literals.push({ ...piece(span.literal, ts.isTemplateTail(span.literal) ? 1 : 2), inTemplate: true });
    }
  } else if (ts.isIdentifier(node)) {
    if (bare) out.identifiers.push({ at: node.getStart(sf), text: node.text });
  } else if (isTransparent(node)) walk(node.expression);
  else if (ts.isConditionalExpression(node)) {
    walk(node.whenTrue);
    walk(node.whenFalse);
  } else if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (VALUE_OPERATORS.has(op)) walk(node.left);
    if (VALUE_OPERATORS.has(op) || op === ts.SyntaxKind.CommaToken || isAssignment(op)) walk(node.right);
  } else if (ts.isElementAccessExpression(node)) walk(node.expression);
  else if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    // `color: tone('red')`: a colour literal handed to a helper still ends up in the style (the callee is not judged).
    for (const a of node.arguments ?? []) walk(a);
    // `color: 'red'.trim()`: the receiver of a method call is a value (its literals only); the method name is not.
    const callee = node.expression;
    if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) walk(callee.expression, false);
    // `color: (() => 'red')()`: an IIFE callee is a function written in place, its literals are values (#614, code review
    // round 1); a callee that is a name (`pick(tone)`, `(red)()`) stays unjudged.
    let fn = callee;
    while (isTransparent(fn)) fn = fn.expression;
    if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) walk(fn, false);
  } else if (ts.isObjectLiteralExpression(node)) {
    for (const p of node.properties) {
      if (ts.isPropertyAssignment(p)) walk(p.initializer);
      else if (ts.isSpreadAssignment(p)) walk(p.expression);
      else walk(p, false);
    }
  } else if (ts.isArrayLiteralExpression(node)) {
    for (const e of node.elements) walk(ts.isSpreadElement(e) ? e.expression : e);
  } else if (ts.isJsxExpression(node) && node.expression) walk(node.expression);
  else {
    const condition = conditionOf(node);
    ts.forEachChild(node, (child) => {
      if (child === condition || ts.isTypeNode(child) || ts.isTypeParameterDeclaration(child)) return;
      walk(child, false);
    });
  }
  return out;
}

/**
 * The colour-bearing properties of a TS/TSX source, from its AST: `[{ kind, name, leaves }]`, `kind` = 'color'
 * (colour property, custom property, SVG `fill`/`stroke` attribute) or 'outline'; `name` = `[start, end)` of the key.
 */
function styleProperties(file, source) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const props = [];
  const visit = (node) => {
    let key = null;
    let value = null;
    if (ts.isPropertyAssignment(node)) {
      key = keyName(node.name);
      value = node.initializer;
    } else if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && SVG_PAINT_ATTR.test(node.name.text) && node.initializer) {
      key = node.name.text;
      value = node.initializer;
    }
    if (key !== null) {
      const kind = COLOR_PROP_NAME.test(key) || CUSTOM_PROP_NAME.test(key) ? 'color' : OUTLINE_PROP_NAME.test(key) ? 'outline' : null;
      if (kind) props.push({ kind, name: [node.name.getStart(sf), node.name.end], leaves: valueLeaves(sf, value) });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return props;
}

/**
 * Violations of one source: `[{ file, line, rule, value, message }]` (before the allowlist), of the rules the
 * configuration enables only. `tokens`: the Set from `declaredTokens` (omit to skip `unknown-token`).
 */
function checkSource(config, file, source, tokens) {
  const kind = file.endsWith('.css') ? 'css' : 'ts';
  const text = stripComments(source, kind);
  const found = [];
  const add = (index, rule, value, message) => {
    if (!config.rules.includes(rule)) return;
    const line = lineOf(text, index);
    found.push({ file, line, rule, value, message, source: normalizeLine(text.split('\n')[line - 1]) });
  };

  for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/g)) {
    // In TS, an all-digit "#123" is an issue reference only when prose names it ("see ticket #470"); any other
    // all-digit hex ("#000000", "#111", "#12345678") is a colour. Prefer a comment for references (ignored).
    if (kind === 'ts' && /^#\d+$/.test(m[0]) && /\b(?:ticket|issue|PR|bug|see|fix(?:es)?|closes)\s+$/i.test(text.slice(0, m.index))) continue;
    add(m.index, 'color-literal', m[0].replace(/\($/, ''), `colour literal "${m[0]}": use a --color-rop-* token`);
  }

  for (const m of text.matchAll(/\bborder(?:-(?:top|bottom)-(?:left|right)|-(?:start|end)-(?:start|end))?-radius\s*:\s*([^;}\n"'`]*)|\bborderRadius\s*:\s*([^,;}\n]*)/g)) {
    const value = (m[1] ?? m[2]).trim();
    if (/^var\(\s*--radius-rop-[\w-]+\s*\)$/.test(value) || value === 'inherit') continue;
    add(m.index, 'radius-literal', value, `border-radius "${value}": use a rounded-rop-* class or var(--radius-rop-*)`);
  }
  for (const m of text.matchAll(/\brounded(?:-[a-z]{1,2})?-\[[^\]\s]*\]/g)) {
    add(m.index, 'radius-literal', m[0], `arbitrary radius "${m[0]}": use a rounded-rop-* class`);
  }

  // The focus ring (#863): the colour is the focus token, the ring is not typed by hand, nothing removes it silently.
  for (const m of text.matchAll(/outline\s*:\s*["'`]?(?:2px|var\(--focus-rop-[^)]*\))[\s_]+solid([^;}\n"'`\]]*)/g)) {
    const colour = m[1];
    if (/--color-rop-primary(?![\w-])/.test(colour)) continue; // reported as outline-primary below
    if (kind === 'css' && /var\(\s*--color-rop-focus\s*\)/.test(colour)) continue;
    add(m.index, 'outline-ring', 'outline: 2px solid', 'a literal "outline: 2px solid": use the focus ring constants of the core (internal/focus-ring.ts) or, in Pro CSS, var(--color-rop-focus)');
  }
  for (const m of text.matchAll(/outline(?:-color)?\s*:[^;'"`\n]*--color-rop-primary(?![\w-])|(?<![\w-])outline-rop-primary(?![\w-])|outline-\[[^\]\n]*--color-rop-primary(?![\w-])|outline-\((?:[\w-]+:)?--color-rop-primary(?![\w-])/g)) {
    add(m.index, 'outline-primary', m[0].trim(), 'the focus ring must not follow the primary: use var(--color-rop-focus)');
  }
  for (const m of text.matchAll(/(?<![\w-])outline-(?:none|hidden|0)(?![\w.-])|outline\s*:\s*["'`]?(?:none|0)(?![\w.-])|outline-style\s*:\s*["'`]?none(?![\w-])|outline-width\s*:\s*["'`]?0(?![\w.-])/g)) {
    add(m.index, 'outline-none', m[0].replace(/\s+/g, ' '), 'outline removed: add an allowlist entry that names the element drawing the focus indicator instead');
  }

  // TS/TSX: the style objects are judged on the AST (`styleProperties`); the regexes below keep covering what is not an
  // object property (CSS inside a string, a Tailwind arbitrary value, a type literal) and skip the keys the AST judged.
  const props = kind === 'ts' ? styleProperties(file, source) : [];
  const inJudgedKey = (index) => props.some(({ name: [start, end] }) => index >= start && index < end);
  const outlineMessage = (v) => `outline "${v}": the colour must be var(--color-rop-*) or currentColor`;

  // `outline: 2px solid red`, `outlineColor: "red"`, `outline: \`...\``: the value may sit inside quotes (TS style objects).
  for (const m of text.matchAll(/(?<![\w-])outline(?:-color|Color)?\s*:\s*(["'`]?)([^;}\n"'`\]]*)/g)) {
    if (inJudgedKey(m.index)) continue;
    const value = m[2].trim();
    if (!value) continue;
    // `outline: ring`: an identifier, no literal to judge.
    if (kind === 'ts' && m[1] === '' && /^[A-Za-z_$][\w$.]*$/.test(value) && !NAMED_COLOR_WORD.test(value) && !OUTLINE_KEYWORD.test(value)) continue;
    if (!outlineColorOk(value)) add(m.index, 'outline-color', value, outlineMessage(value));
  }
  const outlineSeen = new Set();
  for (const { kind: k, leaves } of props) {
    if (k !== 'outline') continue;
    // Only the literals can carry a colour (`outline: f ? '2px solid red' : 'none'`), a template judged whole; a bare
    // identifier counts only when it spells a colour or an outline keyword (`outline: red`, an unquoted value).
    const judged = [
      ...leaves.literals.filter((l) => !l.inTemplate).map((l) => ({ at: l.at, value: (l.whole ?? l.text).trim() })),
      ...leaves.identifiers.filter((i) => NAMED_COLOR_WORD.test(i.text) || OUTLINE_KEYWORD.test(i.text)).map((i) => ({ at: i.at, value: i.text })),
    ];
    for (const { at, value } of judged) {
      if (!value || outlineSeen.has(at) || outlineColorOk(value)) continue;
      outlineSeen.add(at);
      add(at, 'outline-color', value, outlineMessage(value));
    }
  }

  // Named colours (`red`, `black`) only where a colour lives: colour properties, fill/stroke, Tailwind arbitrary colour
  // utilities and color-mix(). Anywhere else ("white-space", `text-red-500`, prose) is not a colour.
  const propValue = kind === 'css' ? '([^;}\\]]*)' : `(?:"([^"\\n]*)"|'([^'\\n]*)'|\`([^\`]*)\`|([^;},"'\`\\]\\n]*))`;
  const seen = new Set();
  // System colours are the correct rendering in forced colours: accepted under a `forced-colors:` variant of the same class
  // (stacked with others in any order) or inside an `@media (forced-colors: active)` block.
  // A block is exempt only when its prelude is a plausible media query: media query characters only (no quote, `]`, `=`,
  // `;`, `@`), and in TS on one line. In TS the block, from `@media` to its closing brace, must also hold no quote: it
  // then sits inside one string or template and never leaves it for the code around. Anything else is reported (a false
  // positive is acceptable, a false negative is not), including the Tailwind arbitrary variant `[@media(...)]:`, which
  // the guard does not read as an exemption (its `]` is not a prelude character).
  const preludeRe = kind === 'css' ? /@media([\w\s(),:.-]*)\{/g : /@media([\w \t(),:.-]*)\{/g;
  const forcedBlocks = [...text.matchAll(preludeRe)].filter((m) => isForcedColorsPrelude(m[1])).map((m) => {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < text.length && depth > 0; i++) depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0;
    return [m.index, i];
  }).filter(([from, to]) => kind === 'css' || !/["'`]/.test(text.slice(from, to)));
  const inForcedColors = (at) => {
    let start = at; // the class around the value: back to a space or a quote
    while (start > 0 && !/[\s"'`]/.test(text[start - 1])) start--;
    return forcedBlocks.some(([from, to]) => at >= from && at < to) || /(?:^|:)forced-colors:/.test(text.slice(start, at));
  };
  const seenSystem = new Set();
  const systemFound = [];
  const addSystem = (base, chunk) => {
    for (const n of chunk.matchAll(SYSTEM_COLOR_RE)) {
      const at = base + n.index;
      if (seenSystem.has(at) || inForcedColors(at)) continue;
      seenSystem.add(at);
      systemFound.push([at, n[0]]);
    }
  };
  const addNamed = (base, chunk) => {
    addSystem(base, chunk);
    for (const n of chunk.matchAll(NAMED_COLOR_RE)) {
      const at = base + n.index;
      if (seen.has(at)) continue;
      seen.add(at);
      add(at, 'named-color', n[0].toLowerCase(), `named colour "${n[0]}": use a --color-rop-* token`);
    }
  };
  // An outline colour is judged by outline-color, never by named-color; a system colour in it is judged here.
  for (const { kind: k, leaves } of props) if (k === 'outline') for (const l of leaves.literals) addSystem(l.at, l.text);
  for (const m of text.matchAll(new RegExp(`(?<![\\w-])outline(?:-color|Color)?\\s*:\\s*${propValue}`, 'g'))) {
    if (inJudgedKey(m.index)) continue;
    const value = m.slice(1).find((g) => g !== undefined);
    if (value) addSystem(m.index + m[0].lastIndexOf(value), value);
  }
  for (const { kind: k, leaves } of props) {
    if (k !== 'color') continue;
    for (const l of leaves.literals) addNamed(l.at, l.text);
    // `color: red` unquoted: an identifier that spells a colour is one; any other identifier is not judged.
    for (const i of leaves.identifiers) if (NAMED_COLOR_WORD.test(i.text)) addNamed(i.at, i.text);
  }
  // Custom properties are colour carriers too: `--_cs-tone: orange;`.
  for (const prefix of [COLOR_PROPS, CUSTOM_PROP]) {
    for (const m of text.matchAll(new RegExp(`(?<![\\w-])(?:${prefix})\\s*:\\s*${propValue}`, 'g'))) {
      if (inJudgedKey(m.index)) continue;
      const value = m.slice(1).find((g) => g !== undefined);
      if (value) addNamed(m.index + m[0].lastIndexOf(value), value);
    }
  }
  for (const m of text.matchAll(/(?<![\w-])(?:fill|stroke)\s*=\s*\{?\s*["'`]([^"'`]*)["'`]/g)) {
    addNamed(m.index + m[0].indexOf(m[1]), m[1]);
  }
  for (const m of text.matchAll(new RegExp(`(?<![\\w])-?${TW_COLOR_UTILITY}-\\[([^\\]]*)\\]`, 'g'))) {
    // `_` is a space in a Tailwind arbitrary value; swap it for a space so word boundaries hold (same length)
    addNamed(m.index + m[0].indexOf('[') + 1, m[1].replace(/_/g, ' ').replace(/url\([^)]*\)/g, (u) => ' '.repeat(u.length)));
  }
  for (const m of text.matchAll(/(?:color-mix|(?:repeating-)?(?:linear|radial|conic)-gradient|drop-shadow)\(/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    for (; i < text.length && depth > 0; i++) depth += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0;
    addNamed(start, text.slice(start, i));
  }

  for (const m of text.matchAll(/(?<![\w-])-?(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)-\[[^\]]*\d(?:px|rem)[^\]]*\]/g)) {
    add(m.index, 'spacing-literal', m[0], `arbitrary spacing "${m[0]}": use the Tailwind scale (p-4, gap-3, ...)`);
  }

  if (tokens) {
    for (const m of text.matchAll(new RegExp(`var\\(\\s*(--${THEME_NAMESPACE}-rop-[\\w-]+)`, 'g'))) {
      if (!tokens.has(m[1])) add(m.index, 'unknown-token', m[1], `${m[1]} is not declared by ${config.tokensPath}: token renamed or not a core token`);
    }
  }

  // #990: what does not follow the theme. An alpha on a token is a tint the theme cannot set; the blue scale does not
  // follow --color-rop-primary; a system colour outside forced colours ignores the theme.
  for (const m of text.matchAll(ALPHA_RE)) {
    if (m[1] && tokens && !tokens.has(`--color-rop-${m[1]}`)) continue;
    add(m.index, 'color-alpha-modifier', m[0], `opacity modifier "${m[0]}" on a colour token: use an opaque --color-rop-* token (a *-subtle tint)`);
  }
  for (const m of text.matchAll(PALETTE_RE)) {
    add(m.index, 'palette-scale', m[0], `"${m[0]}": the blue scale is internal to tokens.css and does not follow the primary: use a semantic --color-rop-* token (primary, primary-subtle, ...)`);
  }
  for (const [at, word] of systemFound.sort((a, b) => a[0] - b[0])) {
    add(at, 'system-color', word, `system colour "${word}" outside forced colours: use a --color-rop-* token, or put it under forced-colors: or @media (forced-colors: active)`);
  }
  return found;
}

/**
 * Whether an `@media` prelude only applies in forced-colors mode (#990): a top-level `and` conjunction that includes the
 * group `(forced-colors: active)`. Anything else applies outside forced colours too and is not exempt: a top-level `,`
 * (a list), `not` or `or`, `(forced-colors: none)`, and the group nested in another group (`((forced-colors: active) or
 * (x))`, `(not (forced-colors: active))`). The cautious reading: a false positive is acceptable, a false negative is not.
 */
function isForcedColorsPrelude(prelude) {
  let depth = 0;
  let group = '';
  let hasForced = false;
  const top = []; // the words and the groups at the top level
  let word = '';
  for (const ch of prelude) {
    if (depth === 0) {
      if (ch === ',') return false;
      if (ch === '(') { if (word) top.push(word); word = ''; depth = 1; group = '('; continue; }
      if (/\s/.test(ch)) { if (word) top.push(word); word = ''; } else word += ch;
    } else {
      group += ch;
      if (ch === '(') depth++;
      else if (ch === ')' && --depth === 0 && /^\(\s*forced-colors\s*:\s*active\s*\)$/i.test(group)) hasForced = true;
    }
  }
  if (word) top.push(word);
  return hasForced && !top.some((w) => /^(?:not|or)$/i.test(w));
}

/**
 * Apply the allowlist: returns `{ violations, problems }` (problems: bad or stale allowlist entries).
 * An entry covers the occurrences of (file, rule, value) whose source line, whitespace-normalised, contains its
 * `context`, up to `count` (default 1). One more than `count` is reported as a violation.
 */
function applyAllowlist(config, violations, allowlist) {
  const problems = [];
  const valid = allowlist.map((e) => typeof e.context === 'string' && normalizeLine(e.context).length > 0);
  const used = allowlist.map(() => 0);
  const left = violations.filter((v) => {
    const idx = allowlist.findIndex(
      (e, i) => valid[i] && e.file === v.file && e.rule === v.rule && e.value === v.value && (v.source ?? '').includes(normalizeLine(e.context)),
    );
    if (idx === -1) return true;
    used[idx]++;
    const count = allowlist[idx].count ?? 1;
    if (used[idx] > count) {
      v.message += ` (allowlist entry ${idx} covers ${count} occurrence(s) of its context; this one is extra)`;
      return true;
    }
    return false;
  });
  allowlist.forEach((e, i) => {
    const label = `${config.allowlistPath}: entry ${i} (${e.file} ${e.rule} "${e.value}")`;
    if (typeof e.reason !== 'string' || e.reason.trim().length < 10) problems.push(`${label} has no reason (at least 10 characters)`);
    else if (!valid[i]) problems.push(`${label} is invalid: "context" is required (an exact fragment of the source line)`);
    else if (e.count !== undefined && !(Number.isInteger(e.count) && e.count >= 1)) problems.push(`${label} is invalid: "count" must be a positive integer`);
    else if (used[i] === 0) problems.push(`${label} matches nothing any more: remove it`);
  });
  return { violations: left, problems };
}

function* walk(config, dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!config.skipDirs.includes(entry.name)) yield* walk(config, full);
    } else if (/\.(css|ts|tsx)$/.test(entry.name) && !config.skipFile?.test(entry.name) && !entry.name.endsWith('.d.ts')) yield full;
  }
}

/** A path relative to the repository root, with `/` separators whatever the platform (`a\b.css` -> `a/b.css`). */
export const toRepoPath = (relativePath) => relativePath.split('\\').join('/');

/** The allowlist of a configuration: a missing file is an empty list; a file that is not valid JSON throws, naming it. */
function readAllowlist(root, path) {
  const abs = join(root, path);
  if (!existsSync(abs)) return [];
  try {
    return JSON.parse(readFileSync(abs, 'utf8'));
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
}

/** The scan of a configuration on the repository at `root`: `{ violations, problems, scanned }` (allowlist applied; `scanned`: the Set of files read). */
function scan(config, root) {
  let tokens;
  if (config.rules.includes('unknown-token')) {
    const tokensFile = join(root, config.tokensPath);
    if (!existsSync(tokensFile)) throw new Error(`${config.name}: the tokens file ${config.tokensPath} does not exist (rule unknown-token)`);
    tokens = declaredTokens(readFileSync(tokensFile, 'utf8'));
  }
  const allowlist = readAllowlist(root, config.allowlistPath);
  let all = [];
  const scanned = new Set();
  for (const dir of config.roots) {
    for (const abs of walk(config, join(root, dir))) {
      const file = toRepoPath(relative(root, abs));
      scanned.add(file);
      all = all.concat(checkSource(config, file, readFileSync(abs, 'utf8'), tokens));
    }
  }
  return { ...applyAllowlist(config, all, allowlist), scanned };
}

const format = (v) => `${v.file}:${v.line} [${v.rule}] ${v.message}`;
const isRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
/** The count of (file, rule), own keys only; undefined when there is no entry. */
const countOf = (counts, file, rule) => (Object.hasOwn(counts, file) && Object.hasOwn(counts[file], rule) ? counts[file][rule] : undefined);

/** A baseline file's text, checked: `{ "<file>": { "<rule>": <count> } }`, counts non-negative integers. Throws naming `path`. */
export function parseBaseline(text, path) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`${path} is not valid JSON: ${error.message}`);
  }
  if (!isRecord(data)) throw new Error(`${path} must be an object { "<file>": { "<rule>": <count> } }`);
  for (const [file, rules] of Object.entries(data)) {
    if (!isRecord(rules)) throw new Error(`${path}: the entry of ${file} must be an object { "<rule>": <count> }`);
    for (const [rule, n] of Object.entries(rules)) {
      if (!Number.isInteger(n) || n < 0) throw new Error(`${path}: ${file} [${rule}] has the count ${JSON.stringify(n)}: a count is a non-negative integer`);
    }
  }
  return data;
}

/** The violations counted per file and rule, in the shape of a baseline, keys sorted. */
export function countViolations(violations) {
  const counts = {};
  const order = (a, b) => (a.file === b.file ? a.rule.localeCompare(b.rule) : a.file < b.file ? -1 : 1);
  for (const v of [...violations].sort(order)) {
    counts[v.file] ??= {};
    counts[v.file][v.rule] = (counts[v.file][v.rule] ?? 0) + 1;
  }
  return counts;
}

/**
 * The shrinking baseline (#990), reusable by any configuration; returns the messages. A (file, rule) with more occurrences
 * than its count, or with no entry, fails and lists the `file:line` of every occurrence; fewer fails with "lower the
 * baseline to N"; an entry of 0, or for a file outside `scanned` (the Set of files read), fails.
 */
export function applyBaseline(violations, baseline, scanned) {
  const messages = [];
  const counts = countViolations(violations);
  for (const [file, rules] of Object.entries(counts)) {
    for (const [rule, n] of Object.entries(rules)) {
      const allowed = countOf(baseline, file, rule) ?? 0;
      if (n <= allowed) continue;
      const why = allowed === 0 ? 'not in the baseline' : `the baseline allows ${allowed}`;
      const lines = violations.filter((v) => v.file === file && v.rule === rule).map((v) => `  ${format(v)}`);
      messages.push([`${file} [${rule}]: ${n} occurrence(s), ${why}: use a token (the baseline only shrinks)`, ...lines].join('\n'));
    }
  }
  for (const [file, rules] of Object.entries(baseline)) {
    if (!scanned.has(file)) {
      messages.push(`${file}: in the baseline but not scanned (removed, renamed or out of scope): remove its entry; for a rename, move the entry to the new path by hand (--lower cannot move it)`);
      continue;
    }
    for (const [rule, allowed] of Object.entries(rules)) {
      const n = countOf(counts, file, rule) ?? 0;
      if (allowed === 0) messages.push(`${file} [${rule}]: a count of 0 in the baseline: remove the entry (--lower does)`);
      else if (n < allowed) messages.push(`${file} [${rule}]: ${n} occurrence(s), the baseline says ${allowed}: lower the baseline to ${n} (--lower)`);
    }
  }
  return messages;
}

/**
 * `--lower`: every count lowered to the current one, zero and unscanned entries dropped: `{ refused, baseline }`. When a
 * count would rise or a new entry would appear, `refused` names them and `baseline` is undefined (nothing to write).
 */
export function lowerBaseline(baseline, counts) {
  const refused = [];
  for (const [file, rules] of Object.entries(counts)) {
    for (const [rule, n] of Object.entries(rules)) {
      const allowed = countOf(baseline, file, rule);
      if (allowed === undefined) refused.push(`${file} [${rule}]: ${n} occurrence(s), not in the baseline`);
      else if (n > allowed) refused.push(`${file} [${rule}]: ${n} occurrence(s), the baseline allows ${allowed}`);
    }
  }
  // `counts` holds no zero and only scanned files: with nothing refused, it is the lowered baseline.
  return refused.length ? { refused, baseline: undefined } : { refused, baseline: counts };
}

function readBaseline(config, root) {
  const abs = join(root, config.baselinePath);
  if (!existsSync(abs)) throw new Error(`${config.baselinePath} does not exist: create it once with --init`);
  return parseBaseline(readFileSync(abs, 'utf8'), config.baselinePath);
}

/** The whole check of a configuration on the repository at `root`; returns the messages (empty: all good). */
function runGuard(config, root) {
  const { violations, problems, scanned } = scan(config, root);
  if (!config.baselinePath) return [...violations.map(format), ...problems];
  return [...applyBaseline(violations, readBaseline(config, root), scanned), ...problems];
}

const frozenList = (list) => Object.freeze([...list]);

/**
 * A guard bound to one configuration: `{ config, checkSource(file, source, tokens?), applyAllowlist(violations, allowlist),
 * applyBaseline(violations, baseline, scanned), scan(root), readBaseline(root), runGuard(root), main(root) }`. The
 * configuration is checked here, before anything is scanned: an unknown rule id throws. It is a deep, frozen copy (`roots`,
 * `skipDirs` and `rules` are frozen arrays, `skipFile` a frozen RegExp without the stateful g/y flags): changing the
 * object given, or the one exposed, changes nothing (#963).
 */
export function createGuard({ name, roots, skipFile, skipDirs = [], rules, allowlistPath, tokensPath, baselinePath }) {
  const unknown = rules.filter((id) => !RULE_IDS.includes(id));
  if (unknown.length) throw new Error(`${name}: unknown rule id(s) ${unknown.join(', ')} (known: ${RULE_IDS.join(', ')})`);
  if (rules.includes('unknown-token') && typeof tokensPath !== 'string') throw new Error(`${name}: the rule unknown-token needs a tokensPath`);
  const config = Object.freeze({
    name,
    roots: frozenList(roots),
    skipFile: skipFile && Object.freeze(new RegExp(skipFile.source, skipFile.flags.replace(/[gy]/g, ''))),
    skipDirs: frozenList(skipDirs),
    rules: frozenList(rules),
    allowlistPath,
    tokensPath,
    baselinePath,
  });
  return {
    config,
    checkSource: (file, source, tokens) => checkSource(config, file, source, tokens),
    applyAllowlist: (violations, allowlist) => applyAllowlist(config, violations, allowlist),
    applyBaseline,
    scan: (root) => scan(config, root),
    readBaseline: (root) => readBaseline(config, root),
    runGuard: (root) => runGuard(config, root),
    /** The command-line entry point: prints `<name>: ok`, or the problems on stderr with exit code 1. */
    main(root) {
      const messages = runGuard(config, root);
      if (messages.length) {
        console.error(`${name}: ${messages.length} problem(s)\n${messages.join('\n')}`);
        process.exit(1);
      }
      console.log(`${name}: ok`);
    },
  };
}
