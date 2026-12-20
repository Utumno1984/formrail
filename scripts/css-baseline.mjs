// CSS Baseline check on the COMPILED CSS of every package (spec §1.13.6, "Progressive-enhancement rule", #813).
//
// `npm run lint` checks the source stylesheets, but with Tailwind v4 most of the CSS is written as class strings in
// `.tsx` and `*-styles.ts` files (`[animation-timeline:scroll()]`, `md:...`, `supports-[...]:...`), which a linter on
// source CSS never sees. This script lints what the build emits, with the same configuration
// (scripts/css-baseline-config.mjs), and also keeps the allowlist honest:
//   - every entry has a list, a kind, a probe and a reason;
//   - an entry whose probe is no longer reported without the list is now Widely available in the pinned data:
//     it fails, asking for its removal (the list can only shrink);
//   - an entry whose probe is still reported with the list does not cover its feature;
//   - an entry used by no stylesheet (package sources, compiled CSS, site-root/) is stale.
//
// Usage: `node scripts/css-baseline.mjs` after `npm run build` (CI `build` job, end of `npm run check`).
// `--root <dir>`: check another tree with the same layout (`packages/*/{src,dist}`), used by the tests.
// Exit code 1 on any violation or allowlist problem; also when a `dist/` is missing (the build was not run).
import { ESLint } from 'eslint';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CSS_BASELINE_ALLOWLIST } from './css-baseline.allowlist.mjs';
import { cssBaselineConfig } from './css-baseline-config.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LISTS = new Set(['tailwind', 'ignorable', 'interoperable']);
const KINDS = new Set(['atRule', 'property', 'function', 'selector', 'propertyValue', 'vendorProperty', 'vendorValue', 'vendorSelector']);
// The sources Tailwind scans for a package build: stories and tests are excluded there too (src/styles/index.css).
const SOURCE_FILE = /\.(ts|tsx|css)$/;
const NOT_SHIPPED = /\.(stories|test|example)\.[jt]sx?$/;

const linters = new Map();
function linter(entries, tolerant) {
  const key = `${entries === CSS_BASELINE_ALLOWLIST ? 'list' : JSON.stringify(entries)}|${tolerant}`;
  if (!linters.has(key)) {
    linters.set(
      key,
      new ESLint({ cwd: REPO, overrideConfigFile: true, overrideConfig: [cssBaselineConfig({ files: ['**/*.css'], entries, tolerant })], ignore: false }),
    );
  }
  return linters.get(key);
}

/** Lint CSS text with the check (`entries`: the allowlist to apply; `tolerant`: false for compiled CSS). */
export async function lintCss(code, { entries = CSS_BASELINE_ALLOWLIST, tolerant = false } = {}) {
  // The path only selects the configuration block (`**/*.css`); the text is what is linted.
  const [result] = await linter(entries, tolerant).lintText(code, { filePath: join(REPO, 'stylesheet.css') });
  return result.messages;
}

const signature = (m) => `${m.ruleId}\u0000${m.message}`;

/**
 * Allowlist problems. Returns `{ problems, signatures }`: `signatures` maps each entry to the messages its probe
 * raises without the list (what a real use of the feature looks like), for the usage check.
 */
export async function checkAllowlist(entries = CSS_BASELINE_ALLOWLIST) {
  const problems = [];
  const signatures = new Map();
  const seen = new Set();
  for (const entry of entries) {
    const label = `${entry.kind ?? '?'} "${entry.property ? `${entry.property}: ` : ''}${entry.name ?? '?'}"`;
    if (!LISTS.has(entry.list)) problems.push(`allowlist: ${label} has no valid "list" (tailwind, ignorable, interoperable).`);
    if (!KINDS.has(entry.kind)) problems.push(`allowlist: ${label} has an unknown "kind".`);
    if (typeof entry.reason !== 'string' || entry.reason.trim().length < 20) problems.push(`allowlist: ${label} has no reason.`);
    if (typeof entry.probe !== 'string' || !entry.probe.trim()) {
      problems.push(`allowlist: ${label} has no probe.`);
      continue;
    }
    const key = `${entry.kind}|${entry.property ?? ''}|${entry.name}`;
    if (seen.has(key)) problems.push(`allowlist: ${label} is listed twice.`);
    seen.add(key);
    const probeMessages = await lintCss(entry.probe, { entries: [] });
    const raw = probeMessages.filter((m) => m.ruleId);
    const fatal = probeMessages.filter((m) => !m.ruleId);
    if (fatal.length) {
      // Not "now Widely available": a probe that does not parse proves nothing either way.
      problems.push(`allowlist: the probe of ${label} does not parse: ${fatal[0].message}`);
      continue;
    }
    // The quoted name, so `-webkit-box` does not match a report about `-webkit-box-orient`.
    const quoted = new RegExp(`'(?:@|::?)?${String(entry.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\(\\))?'`, 'i');
    const named = raw.filter((m) => quoted.test(m.message));
    if (!named.length) {
      problems.push(
        `allowlist: ${label} is now Widely available in the pinned Baseline data (its probe is no longer reported): remove the entry from scripts/css-baseline.allowlist.mjs.`,
      );
      continue;
    }
    signatures.set(entry, new Set(named.map(signature)));
    const withList = await lintCss(entry.probe, { entries });
    if (withList.length) problems.push(`allowlist: ${label} does not cover its probe: ${withList[0].message}`);
  }
  return { problems, signatures };
}

function walk(dir, keep) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (name === 'node_modules') continue;
    if (statSync(path).isDirectory()) out.push(...walk(path, keep));
    else if (keep(path)) out.push(path);
  }
  return out;
}

/** The sources a package concatenates into its theme stylesheet, as its build does, or null when it declares none. */
function concatenatedSources(pkgDir) {
  const file = join(pkgDir, 'scripts/theme-parts.json');
  if (!existsSync(file)) return null;
  const { dir, separator, parts } = JSON.parse(readFileSync(file, 'utf8'));
  // The build reads these paths as written, so they stay inside the package sources: no `..` out of `src/`, no absolute path.
  const srcDir = join(pkgDir, 'src');
  const inside = (path) => {
    const rel = relative(srcDir, path);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  };
  if (!inside(join(pkgDir, dir, 'x'))) throw new Error(`scripts/theme-parts.json: dir "${dir}" resolves outside src/`);
  const paths = parts.map((part) => {
    const path = resolve(pkgDir, dir, part);
    if (!inside(path)) throw new Error(`scripts/theme-parts.json: part "${part}" resolves outside src/`);
    return path;
  });
  if (!paths.every((p) => existsSync(p))) return null;
  return Buffer.from(paths.map((p) => readFileSync(p, 'utf8')).join(separator));
}

/**
 * The compiled stylesheets of every package under `<root>/packages`. A `dist/` CSS file byte-identical to a source
 * stylesheet is a copy and is linted as a source by `npm run lint`. So is a file byte-identical to the concatenation of
 * source stylesheets, joined as the package's build joins them (`scripts/theme-parts.json`: directory, parts in order,
 * separator; read by `packages/core/scripts/build-css.mjs` too). A file that differs by one byte, or lists the parts in
 * another order, is compiled CSS and goes through the Baseline check.
 */
export function compiledStylesheets(root = REPO) {
  const packagesDir = join(root, 'packages');
  const problems = [];
  const notes = [];
  const packages = [];
  for (const name of existsSync(packagesDir) ? readdirSync(packagesDir).sort() : []) {
    const dir = join(packagesDir, name);
    if (!existsSync(join(dir, 'package.json'))) continue;
    const dist = join(dir, 'dist');
    if (!existsSync(dist)) {
      problems.push(`${relative(root, dist)} is missing: run \`npm run build\` first (the check never passes on no input).`);
      continue;
    }
    const sources = walk(join(dir, 'src'), (p) => p.endsWith('.css')).map((p) => readFileSync(p));
    const joined = concatenatedSources(dir);
    const compiled = [];
    for (const file of walk(dist, (p) => p.endsWith('.css'))) {
      const bytes = readFileSync(file);
      if (sources.some((s) => s.equals(bytes)) || (joined && joined.equals(bytes))) notes.push(`${relative(root, file)}: copy of a source stylesheet, checked by \`npm run lint\`.`);
      else compiled.push(file);
    }
    if (!compiled.length) notes.push(`${relative(root, dist)}: no compiled CSS output, nothing to check for this package.`);
    packages.push({ name, dir, compiled });
  }
  if (!problems.length && !packages.some((p) => p.compiled.length)) {
    problems.push(`no compiled stylesheet found under ${relative(REPO, packagesDir) || packagesDir}/*/dist: run \`npm run build\` first.`);
  }
  return { packages, problems, notes };
}

/** Unescape a CSS identifier (`md\:\[x\]` -> `md:[x]`, `\32 xl` -> `2xl`). */
function unescapeIdent(text) {
  return text.replace(/\\([0-9a-f]{1,6}) ?|\\(.)/gi, (_, hex, ch) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch));
}

/** The class of the nearest style rule above `line` (1-based) in compiled Tailwind output, or null. */
export function enclosingClass(cssLines, line) {
  for (let i = line - 1; i >= 0; i--) {
    const m = /^\s*\.((?:\\[0-9a-f]{1,6} ?|\\.|[^\s.:#[\]>+~,{()\\])+)/i.exec(cssLines[i]);
    if (m && /\{\s*$/.test(cssLines[i])) return unescapeIdent(m[1]);
    // A top-level at-rule (`@property`, `@keyframes`) is not inside any class rule.
    if (/^@/.test(cssLines[i])) return null;
  }
  return null;
}

/** Where a class appears in the shipped sources of a package (`file:line`, at most three). */
export function sourceHints(className, srcDir, root = REPO) {
  const hits = [];
  for (const file of walk(srcDir, (p) => SOURCE_FILE.test(p) && !NOT_SHIPPED.test(p))) {
    const lines = readFileSync(file, 'utf8').split('\n');
    for (let i = 0; i < lines.length && hits.length < 3; i++) {
      if (lines[i].includes(className)) hits.push(`${relative(root, file)}:${i + 1}`);
    }
    if (hits.length >= 3) break;
  }
  return hits;
}

/** Lint the compiled stylesheets; each violation with the file, the feature and the nearest source hint. */
export async function checkCompiled(packages, { root = REPO, entries = CSS_BASELINE_ALLOWLIST } = {}) {
  const violations = [];
  const messagesByFile = new Map();
  for (const pkg of packages) {
    for (const file of pkg.compiled) {
      const code = readFileSync(file, 'utf8');
      const lines = code.split('\n');
      const messages = await lintCss(code, { entries });
      messagesByFile.set(file, messages);
      for (const m of messages) {
        const className = m.ruleId ? enclosingClass(lines, m.line) : null;
        const hints = className ? sourceHints(className, join(pkg.dir, 'src'), root) : [];
        violations.push({
          file: relative(root, file),
          line: m.line,
          column: m.column,
          rule: m.ruleId ?? 'parse',
          message: m.message,
          className,
          hints,
        });
      }
    }
  }
  return { violations, messagesByFile };
}

/**
 * Entries that no stylesheet uses any more (their probe's messages appear nowhere). `stylesheets`:
 * `{ file, tolerant }`, tolerant for the sources (Tailwind syntax), strict for the compiled CSS.
 */
export async function unusedEntries(signatures, stylesheets) {
  const seen = new Set();
  for (const { file, tolerant } of stylesheets) {
    for (const m of await lintCss(readFileSync(file, 'utf8'), { entries: [], tolerant })) seen.add(signature(m));
  }
  const unused = [];
  for (const [entry, sigs] of signatures) if (![...sigs].some((s) => seen.has(s))) unused.push(entry);
  return unused;
}

export function formatViolation(v) {
  const where = `${v.file}:${v.line}:${v.column}`;
  const hint = v.hints.length
    ? `\n    source: ${v.hints.join(', ')} (class "${v.className}")`
    : v.className
      ? `\n    source: class "${v.className}" (not found literally in the package sources)`
      : '\n    source: no class rule around it (emitted by Tailwind or by a source stylesheet)';
  return `  ${where}  ${v.message} [${v.rule}]${hint}`;
}

/** The whole check. Returns `{ ok, lines }` (the report) without exiting. */
export async function run({ root = REPO, entries = CSS_BASELINE_ALLOWLIST, checkUsage = true } = {}) {
  const lines = [];
  const { problems: listProblems, signatures } = await checkAllowlist(entries);
  const { packages, problems: inputProblems, notes } = compiledStylesheets(root);
  const problems = [...listProblems, ...inputProblems];
  let violations = [];
  if (!inputProblems.length) {
    ({ violations } = await checkCompiled(packages, { root, entries }));
    if (checkUsage) {
      const stylesheets = [
        ...packages.flatMap((p) => p.compiled.map((file) => ({ file, tolerant: false }))),
        ...packages.flatMap((p) => walk(join(p.dir, 'src'), (f) => f.endsWith('.css')).map((file) => ({ file, tolerant: true }))),
        // The landing page stylesheet, linted as a source by `npm run lint` too.
        ...walk(join(root, 'site-root'), (f) => f.endsWith('.css')).map((file) => ({ file, tolerant: true })),
      ];
      for (const entry of await unusedEntries(signatures, stylesheets)) {
        problems.push(`allowlist: ${entry.kind} "${entry.name}" is used by no source or compiled stylesheet any more: remove the entry.`);
      }
    }
  }
  const checked = packages.flatMap((p) => p.compiled.map((f) => relative(root, f)));
  lines.push(`css-baseline: ${checked.length} compiled stylesheet(s) checked${checked.length ? `: ${checked.join(', ')}` : ''}.`);
  for (const note of notes) lines.push(`  note: ${note}`);
  lines.push(`  allowlist: ${entries.length} reviewed entr${entries.length === 1 ? 'y' : 'ies'} (scripts/css-baseline.allowlist.mjs).`);
  if (violations.length) {
    lines.push(`\n${violations.length} feature(s) not Baseline Widely available and not guarded by @supports:`);
    for (const v of violations) lines.push(formatViolation(v));
    lines.push(
      '\nGuard the feature with @supports (in a class string: the `supports-[...]:` variant), or, if its absence is harmless, add a reviewed entry to scripts/css-baseline.allowlist.mjs (spec §1.13.6).',
    );
  }
  for (const p of problems) lines.push(`  ${p}`);
  const ok = !violations.length && !problems.length;
  lines.push(ok ? 'css-baseline: OK' : 'css-baseline: FAILED');
  return { ok, lines, violations, problems, notes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--root');
  const root = i > -1 ? resolve(process.argv[i + 1]) : REPO;
  const result = await run({ root, checkUsage: root === REPO });
  console.log(result.lines.join('\n'));
  process.exit(result.ok ? 0 : 1);
}
