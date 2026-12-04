#!/usr/bin/env node
// Changeset gate: every PR that touches a file under packages/* must add a changeset.
// Pure logic lives in `evaluateChangesetGate` (unit tested); the CLI computes the touched files
// with a merge-base diff (base..HEAD), never from the global repo state.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PACKAGE_RE = /^packages\/[^/]+\//;
const PACKAGE_JSON_RE = /^packages\/[^/]+\/package\.json$/;
const PACKAGE_CHANGELOG_RE = /^packages\/[^/]+\/CHANGELOG\.md$/;
const PACKAGE_README_RE = /^packages\/[^/]+\/README\.md$/;
const CHANGESET_RE = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;

export const GUIDANCE = [
  'This PR touches files under packages/* but adds no changeset (.changeset/*.md).',
  'Run `npx changeset` and commit the generated file,',
  'or `npx changeset --empty` for a change that must not trigger a release.',
  'Only newly added changesets with a valid `---` frontmatter count (modifying an existing one does not).',
  'The rule is deliberately simple: any change under packages/* (including renames, deletions,',
  'and test-only changes) needs a changeset.',
].join('\n');

/**
 * @param {Array<string | { path: string, status?: string }>} changedFiles files touched by the
 *   PR (merge-base..HEAD). Strings count as added/modified; a status of "D" marks a deletion.
 * @param {(path: string) => string | null} [readContent] returns the content of an added changeset;
 *   when given, the changeset must have a valid `---...---` frontmatter (empty is fine for --empty).
 * @returns {{ ok: boolean, message: string, packageFiles: string[], changesets: string[] }}
 */
export function hasValidFrontmatter(content) {
  return typeof content === 'string' && /^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.test(content);
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
}

const DEP_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies'];
// The only range shapes `changeset version` rewrites for a bumped workspace package: exact, caret, tilde.
const RANGE_PREFIXES = ['', '^', '~'];
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function parseJson(text) {
  if (typeof text !== 'string') return null;
  try {
    const value = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** Semver precedence of two valid versions (-1, 0, 1); build metadata is ignored. */
function compareSemver(a, b) {
  const [, ...x] = SEMVER_RE.exec(a);
  const [, ...y] = SEMVER_RE.exec(b);
  for (let i = 0; i < 3; i++) {
    if (Number(x[i]) !== Number(y[i])) return Number(x[i]) < Number(y[i]) ? -1 : 1;
  }
  if (x[3] === undefined && y[3] === undefined) return 0;
  if (x[3] === undefined) return 1;
  if (y[3] === undefined) return -1;
  const pa = x[3].split('.');
  const pb = y[3].split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    if (pa[i] === pb[i]) continue;
    const na = /^\d+$/.test(pa[i]);
    const nb = /^\d+$/.test(pb[i]);
    if (na && nb) return Number(pa[i]) < Number(pb[i]) ? -1 : 1;
    if (na !== nb) return na ? -1 : 1;
    return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/** True when `to` is a valid semver strictly greater than the valid semver `from`. */
export function isVersionBump(from, to) {
  return typeof from === 'string' && typeof to === 'string' && SEMVER_RE.test(from) && SEMVER_RE.test(to) && compareSemver(from, to) < 0;
}

/** `{ name, from, to }` of a package whose package.json carries a valid version bump (null otherwise). */
export function bumpedPackage(baseText, headText) {
  const base = parseJson(baseText);
  const head = parseJson(headText);
  if (!base || !head || typeof head.name !== 'string' || !isVersionBump(base.version, head.version)) return null;
  return { name: head.name, from: base.version, to: head.version };
}

/**
 * True when the two package.json texts parse to JSON differing only in a valid version bump and in
 * workspace-internal ranges (dependencies/devDependencies/peerDependencies entries naming a package of
 * `bumps`, a name -> { from, to } map). Such an entry is accepted only as `prefix + from` -> `prefix + to` with
 * prefix in '', '^', '~' (what `changeset version` writes). Entries added or removed, external packages,
 * other range shapes and any other field disqualify.
 */
export function onlyVersionChanged(baseText, headText, bumps = {}) {
  const base = parseJson(baseText);
  const head = parseJson(headText);
  if (!base || !head) return false;
  if (!isVersionBump(base.version, head.version)) return false;
  const restBase = { ...base };
  const restHead = { ...head };
  delete restBase.version;
  delete restHead.version;
  for (const field of DEP_FIELDS) {
    const b = restBase[field];
    const h = restHead[field];
    delete restBase[field];
    delete restHead[field];
    if (b === undefined && h === undefined) continue;
    if (!isObject(b) || !isObject(h)) return false;
    const names = Object.keys(b);
    if (names.length !== Object.keys(h).length) return false;
    for (const name of names) {
      if (!(name in h)) return false;
      if (b[name] === h[name]) continue;
      const bump = Object.hasOwn(bumps, name) ? bumps[name] : undefined;
      if (!bump) return false;
      if (!RANGE_PREFIXES.some((p) => b[name] === `${p}${bump.from}` && h[name] === `${p}${bump.to}`)) return false;
    }
  }
  return JSON.stringify(canonical(restBase)) === JSON.stringify(canonical(restHead));
}

// A version string inside a README line: a whole semver (prerelease and build included), never a piece of a longer
// dotted number (`10.2.0`, `0.2.0.1`, `0.2.10`). The capture group makes `split` return text and versions alternately.
const VERSION_SPLIT_RE =
  /(?<![\d.])(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)(?!\d|\.\d)/;

/**
 * True when the README texts differ only in version strings that follow a bump of this same diff: the two texts have
 * the same number of lines, and every line that differs from its base line has the same text around its versions
 * (range prefixes such as `^`, `npm:...@` and URLs included), each changed version being the `from` of a bump in
 * `bumps` (name -> { from, to }) replaced by the `to` of that same bump. Added or removed lines, any other change,
 * an unchanged text and an empty `bumps` disqualify.
 */
export function onlyVersionPinsChanged(baseText, headText, bumps = {}) {
  if (typeof baseText !== 'string' || typeof headText !== 'string' || baseText === headText) return false;
  // With no bump, no changed version can follow one: an empty `bumps` rejects every changed line.
  const pairs = Object.values(bumps);
  const baseLines = baseText.split('\n');
  const headLines = headText.split('\n');
  if (baseLines.length !== headLines.length) return false;
  return baseLines.every((line, i) => {
    if (line === headLines[i]) return true;
    const b = line.split(VERSION_SPLIT_RE);
    const h = headLines[i].split(VERSION_SPLIT_RE);
    if (b.length !== h.length) return false;
    // Even indexes are the text around the versions, odd indexes the versions.
    return b.every((part, j) => part === h[j] || (j % 2 === 1 && pairs.some((p) => p.from === part && p.to === h[j])));
  });
}

export const EXEMPTION_HEADLINE = 'Changeset exemption applied (release PR): the diff is a version bump, not a change to be released.';

function exemptionMessage(bumps, readmes) {
  return [
    EXEMPTION_HEADLINE,
    '  - inside packages/* only the `version` field of package.json (plus workspace-internal dependency ranges aligned to the new versions) and CHANGELOG.md files changed;',
    ...(readmes.length > 0
      ? [`  - README.md files changed only in version strings moved from a bumped version to its new one: ${readmes.join(', ')};`]
      : []),
    '  - existing changesets (.changeset/*.md) were consumed (deleted);',
    '  - no changeset was added.',
    'Bumped packages:',
    ...Object.entries(bumps).map(([name, { from, to }]) => `  - ${name} ${from} \u2192 ${to}`),
  ].join('\n');
}

/** Exemption decided from the diff content only (never from branch name, author or labels). */
/**
 * Returns `{ bumps, readmes }` when the diff is a release bump, null otherwise: `bumps` maps the bumped packages
 * (name -> { from, to }), `readmes` lists the package READMEs whose version strings follow the bump.
 */
function releaseBumps(entries, packageFiles, readContent, readBaseContent) {
  if (!readContent || !readBaseContent || packageFiles.length === 0) return null;
  const changesetEntries = entries.filter((e) => CHANGESET_RE.test(e.path));
  if (changesetEntries.some((e) => e.status === 'A')) return null;
  if (!changesetEntries.some((e) => e.status === 'D')) return null;
  // At least one package must actually be version-bumped: a CHANGELOG alone is not a release.
  if (!entries.some((e) => PACKAGE_JSON_RE.test(e.path))) return null;
  const bumps = {};
  for (const e of entries) {
    if (!PACKAGE_JSON_RE.test(e.path) || e.status !== 'M') continue;
    const bumped = bumpedPackage(readBaseContent(e.path), readContent(e.path));
    if (bumped) bumps[bumped.name] = { from: bumped.from, to: bumped.to };
  }
  const valid = entries
    .filter((e) => PACKAGE_RE.test(e.path))
    .every((e) => {
      if (PACKAGE_CHANGELOG_RE.test(e.path)) return e.status === 'A' || e.status === 'M';
      if (PACKAGE_JSON_RE.test(e.path)) {
        return e.status === 'M' && onlyVersionChanged(readBaseContent(e.path), readContent(e.path), bumps);
      }
      if (PACKAGE_README_RE.test(e.path)) {
        return e.status === 'M' && onlyVersionPinsChanged(readBaseContent(e.path), readContent(e.path), bumps);
      }
      return false;
    });
  if (!valid) return null;
  return { bumps, readmes: entries.filter((e) => PACKAGE_README_RE.test(e.path)).map((e) => e.path) };
}

/**
 * @param {(path: string) => string | null} [readBaseContent] returns a file's content at the merge-base;
 *   without it the release-PR exemption is never applied.
 */
export function evaluateChangesetGate(changedFiles, readContent, readBaseContent) {
  const entries = changedFiles.map((f) => (typeof f === 'string' ? { path: f, status: 'A' } : { status: 'A', ...f }));
  const packageFiles = entries.filter((e) => PACKAGE_RE.test(e.path)).map((e) => e.path);
  // Only ADDED changesets count: a modified one already existed on the base branch.
  const changesets = entries
    .filter((e) => CHANGESET_RE.test(e.path) && e.status === 'A')
    .filter((e) => !readContent || hasValidFrontmatter(readContent(e.path)))
    .map((e) => e.path);

  if (packageFiles.length === 0) {
    return { ok: true, message: 'No file under packages/* touched: no changeset required.', packageFiles, changesets };
  }
  const release = releaseBumps(entries, packageFiles, readContent, readBaseContent);
  if (release) {
    return { ok: true, exempt: true, message: exemptionMessage(release.bumps, release.readmes), packageFiles, changesets };
  }
  if (changesets.length === 0) {
    return {
      ok: false,
      message: `${GUIDANCE}\nTouched files under packages/*:\n${packageFiles.map((p) => `  - ${p}`).join('\n')}`,
      packageFiles,
      changesets,
    };
  }
  return { ok: true, message: `Changeset found: ${changesets.join(', ')}`, packageFiles, changesets };
}

/** Parses `git diff --name-status --no-renames -z` output (renames appear as delete + add). */
export function parseNameStatus(output) {
  const parts = output.split('\0').filter(Boolean);
  const entries = [];
  for (let i = 0; i + 1 < parts.length; i += 2) entries.push({ status: parts[i], path: parts[i + 1] });
  return entries;
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8' });
}

export function mergeBase(baseRef, headRef = 'HEAD') {
  return git(['merge-base', baseRef, headRef]).trim();
}

export function collectChangedFiles(baseRef, headRef = 'HEAD') {
  const base = mergeBase(baseRef, headRef);
  return parseNameStatus(git(['diff', '--name-status', '--no-renames', '-z', base, headRef]));
}

export function readAtRef(path, ref = 'HEAD') {
  try {
    return git(['show', `${ref}:${path}`]);
  } catch {
    return null;
  }
}

function main() {
  const baseRef = process.env.BASE_REF || 'origin/main';
  let files;
  let base;
  try {
    base = mergeBase(baseRef);
    files = collectChangedFiles(baseRef);
  } catch (error) {
    console.error(`Cannot compute the merge-base with ${baseRef} (is the checkout shallow? use fetch-depth: 0).`);
    console.error(String(error.message ?? error));
    process.exit(2);
  }
  const result = evaluateChangesetGate(files, (p) => readAtRef(p), (p) => readAtRef(p, base));
  if (result.ok) {
    console.log(result.message);
  } else {
    console.error(result.message);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
