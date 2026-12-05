#!/usr/bin/env node
// Coupled-files gate (#885): a change that alters what a page prints must come with the screenshots of that page.
// Same shape as scripts/check-changeset.mjs: the pure logic lives in `evaluateCoupledFiles` (unit tested); the CLI
// computes the touched files with a merge-base diff (base..HEAD, committed changes only), never from the working tree.
//
// The coupling checked: the Introduction (`.storybook/Introduction.mdx`, blocks in `.storybook/free-and-pro-blocks.tsx`)
// prints sizes read from the committed `packages/*/bundle-budget*.json` files, so the `introduction--docs` visual
// baselines change whenever a printed size changes. "Printed" means what the screenshot shows, computed as the page
// computes it (`sizeSummary` and `formatBytes` of `.storybook/free-and-pro.ts`, mirrored here because this job runs
// without `npm ci`; scripts/check-coupled-files.test.mjs compares the two):
// - per budget file: the import count, the smallest and the largest import (name and formatted size);
// - in the core file: the size of `cn`, printed in the prose.
// Not printed in the screenshot: `limit`, `version`, `$comment`, a size whose formatted text does not change
// (18424 and 18430 both print `18.4 kB`), and the per-import rows, which sit in a closed `<details>`.
// A screenshot only changes when its pixels do, so requiring a PNG for an unprinted change would be a red check that
// no commit can turn green.
import { fileURLToPath } from 'node:url';
import { collectChangedFiles, mergeBase, readAtRef } from './check-changeset.mjs';

/** A bundle budget baseline, of any package and any subpath (`bundle-budget.json`, `bundle-budget.engine.json`). */
export const BUDGET_FILE_RE = /^packages\/[^/]+\/bundle-budget(?:\.[^/]+)?\.json$/;
/** The budget file whose `cn` size the Introduction prints in its prose (`CnSize`). */
export const CN_BUDGET_FILE = 'packages/core/bundle-budget.json';
export const INTRODUCTION_VIEWPORTS = ['desktop', 'tablet', 'mobile'];
export const INTRODUCTION_BASELINES = INTRODUCTION_VIEWPORTS.map(
  (viewport) => `e2e/visual/__screenshots__/visual-${viewport}/introduction--docs.png`,
);
export const UPDATE_COMMAND = 'scripts/heavy.sh --class e2e npm run test:visual:update';

/** Bytes as the Introduction prints them (mirror of `formatBytes` in .storybook/free-and-pro.ts). */
export function formatBytes(bytes) {
  return bytes < 1000 ? `${bytes} B` : `${(bytes / 1000).toFixed(1)} kB`;
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * What the Introduction prints from one budget file, as `{ key: text }`: `count`, `smallest`, `largest` and, for the
 * core file, `cn`. A file the page cannot print from collapses to `{ file: 'absent' | 'unreadable' | 'no import' }`,
 * so any move between such a state and a printable file counts as a printed change.
 * @param {string} path the repository path of the budget file
 * @param {string | null} text its content, null when the file does not exist on that side of the diff
 */
export function printedSizes(path, text) {
  if (typeof text !== 'string') return { file: 'absent' };
  let budget;
  try {
    budget = JSON.parse(text);
  } catch {
    return { file: 'unreadable' };
  }
  if (!isObject(budget?.exports)) return { file: 'unreadable' };
  const rows = [];
  for (const [name, entry] of Object.entries(budget.exports)) {
    if (!Number.isFinite(entry?.baseline)) return { file: 'unreadable' };
    rows.push({ name, bytes: entry.baseline });
  }
  if (rows.length === 0) return { file: 'no import' };
  // The order of `sizeSummary`: by size, the name breaking a tie.
  const bySize = [...rows].sort((a, b) => a.bytes - b.bytes || a.name.localeCompare(b.name, 'en'));
  const show = (row) => `${row.name} ${formatBytes(row.bytes)}`;
  const printed = { count: String(rows.length), smallest: show(bySize[0]), largest: show(bySize[bySize.length - 1]) };
  if (path === CN_BUDGET_FILE) {
    printed.cn = Object.hasOwn(budget.exports, 'cn') ? formatBytes(budget.exports.cn.baseline) : 'absent';
  }
  return printed;
}

/** Every printed difference between two sides of a budget file, as `path: key before → after`. */
export function printedChanges(path, baseText, headText) {
  const before = printedSizes(path, baseText);
  const after = printedSizes(path, headText);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys
    .filter((key) => before[key] !== after[key])
    .map((key) => `${path}: ${key} ${before[key] ?? '(none)'} → ${after[key] ?? '(none)'}`);
}

/** A baseline counts as regenerated when the diff adds or modifies it (a deletion is not a new screenshot). */
const regenerated = (entry) => entry.status === 'A' || entry.status === 'M';

/**
 * @param {Array<string | { path: string, status?: string }>} changedFiles files touched by the PR
 *   (merge-base..HEAD). Strings count as added; a status of "D" marks a deletion.
 * @param {(path: string) => string | null} readContent a file's content at HEAD (null when absent)
 * @param {(path: string) => string | null} readBaseContent a file's content at the merge-base (null when absent)
 * @returns {{ ok: boolean, message: string, changes: string[], missing: string[] }}
 */
export function evaluateCoupledFiles(changedFiles, readContent, readBaseContent) {
  const entries = changedFiles.map((f) => (typeof f === 'string' ? { path: f, status: 'A' } : { status: 'A', ...f }));
  const budgets = entries.filter((e) => BUDGET_FILE_RE.test(e.path));
  const changes = budgets.flatMap((e) =>
    printedChanges(e.path, readBaseContent(e.path), readContent(e.path)),
  );
  const updated = new Set(entries.filter(regenerated).map((e) => e.path));
  const missing = INTRODUCTION_BASELINES.filter((p) => !updated.has(p));

  if (changes.length === 0) {
    const message =
      budgets.length === 0
        ? 'No bundle-budget*.json changed: the introduction--docs baselines are not required.'
        : `bundle-budget*.json changed (${budgets.map((e) => e.path).join(', ')}), but no size the Introduction prints did: the introduction--docs baselines are not required.`;
    return { ok: true, message, changes, missing: [] };
  }
  const changeLines = changes.map((c) => `  - ${c}`);
  if (missing.length === INTRODUCTION_BASELINES.length) {
    return {
      ok: false,
      message: [
        'A size printed by the Introduction changed, but no introduction--docs visual baseline did.',
        'Printed sizes that changed:',
        ...changeLines,
        'Missing baselines:',
        ...missing.map((p) => `  - ${p}`),
        `Regenerate them with \`${UPDATE_COMMAND}\` (Docker), look at the changed PNGs and commit them.`,
      ].join('\n'),
      changes,
      missing,
    };
  }
  const lines = [
    'A size printed by the Introduction changed and the introduction--docs baselines changed with it.',
    'Printed sizes that changed:',
    ...changeLines,
  ];
  if (missing.length > 0) {
    lines.push(
      'Not regenerated (fine only when the change is not visible at that viewport, e.g. the Smallest and Largest columns',
      'scroll out of view on mobile; otherwise the visual job fails):',
      ...missing.map((p) => `  - ${p}`),
    );
  }
  return { ok: true, message: lines.join('\n'), changes, missing };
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
  const result = evaluateCoupledFiles(files, (p) => readAtRef(p), (p) => readAtRef(p, base));
  const range = `Compared ${base.slice(0, 12)}..HEAD (committed changes only).`;
  if (result.ok) {
    console.log(`${result.message}\n${range}`);
  } else {
    console.error(`${result.message}\n${range}`);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
