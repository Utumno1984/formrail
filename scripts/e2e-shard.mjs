// Balanced e2e sharding (#870).
//
// `playwright test --shard=i/N` cuts the ordered list of tests into N contiguous blocks, so the slow `docs-*`
// tests, which sit next to each other, all land in the same shard. Here every test gets a weight and the tests
// are dealt, heaviest first, to the lightest shard (greedy longest-processing-time rule). The result is written
// as a Playwright test list (`--test-list`), so the set of tests that runs is exactly the `--list` set.
//
// Nothing is hand-maintained per file: a new or renamed test is weighted by the rules below, so the shards do not
// go stale. The weights estimate the cost, taken from the per-test durations of the CI blobs:
//   - a test of a `docs-*.spec.ts` file crawls Storybook pages: ~5x an ordinary test;
//   - a docs test that walks every page ("every ...", "(pages i/N)") is the heaviest kind: ~30x.
//
// Usage: node scripts/e2e-shard.mjs <shard> <total> <output-file>   (env as for `npm run test:e2e`)

import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const DOCS_WEIGHT = 5;
export const DOCS_CRAWL_WEIGHT = 30;
const SEP = "›";
const DELIMITER = ` ${SEP} `;

export function weightOf(file, title) {
  if (!/(^|\/)docs-[^/]*\.spec\.[cm]?[jt]sx?$/.test(file)) return 1;
  return /\bevery\b|\(pages \d+\/\d+\)/.test(title)
    ? DOCS_CRAWL_WEIGHT
    : DOCS_WEIGHT;
}

/** Flatten the JSON of `playwright test --list --reporter=json` into one entry per test, in list order. */
export function collectTests(report) {
  const tests = [];
  // The root suites of the report are the spec files: their title is the file name, not part of the title path.
  const visit = (suite, titles) => {
    for (const child of suite.suites ?? [])
      visit(child, [...titles, child.title]);
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        tests.push({
          project: test.projectName,
          file: spec.file,
          titlePath: [...titles, spec.title],
          weight: weightOf(spec.file, spec.title),
        });
      }
    }
  };
  for (const suite of report.suites ?? []) visit(suite, []);
  return tests;
}

/** One line of a Playwright test list. Throws when the line would not be read back as the same test. */
export function lineOf(test) {
  const parts = [test.file, ...test.titlePath];
  if (
    parts.some(
      (p) => p.includes(SEP) || p !== p.trim() || p === "" || p.includes("\n"),
    )
  ) {
    throw new Error(
      `cannot express "${parts.join(DELIMITER)}" as a test-list line`,
    );
  }
  if (
    test.file.startsWith("#") ||
    test.project.includes("]") ||
    test.project.includes(SEP)
  ) {
    throw new Error(
      `cannot express "${parts.join(DELIMITER)}" as a test-list line`,
    );
  }
  return `[${test.project}]${DELIMITER}${parts.join(DELIMITER)}`;
}

/** Deal the tests to `total` shards. Returns an array of `total` arrays of tests. Deterministic. */
export function partition(tests, total) {
  if (!Number.isInteger(total) || total < 1)
    throw new Error(`invalid shard total: ${total}`);
  const order = tests.map((test, index) => ({ test, index }));
  order.sort((a, b) => b.test.weight - a.test.weight || a.index - b.index);
  const shards = Array.from({ length: total }, () => ({ load: 0, tests: [] }));
  for (const { test } of order) {
    let lightest = shards[0];
    for (const shard of shards)
      if (shard.load < lightest.load) lightest = shard;
    lightest.load += test.weight;
    lightest.tests.push(test);
  }
  return shards.map((s) => s.tests);
}

/**
 * Playwright matches a test-list line by project, file and a PREFIX of the title path. Check that every test is
 * matched by exactly one shard (none missing, none twice), using that same rule.
 */
export function verifyPartition(tests, shards) {
  for (const test of tests) {
    let hits = 0;
    for (const shard of shards) {
      const matched = shard.some(
        (d) =>
          d.project === test.project &&
          d.file === test.file &&
          d.titlePath.length <= test.titlePath.length &&
          d.titlePath.every((title, i) => title === test.titlePath[i]),
      );
      if (matched) hits += 1;
    }
    if (hits !== 1) {
      throw new Error(
        `test matched by ${hits} shards instead of 1: ${[test.project, test.file, ...test.titlePath].join(DELIMITER)}`,
      );
    }
  }
}

export function planShard(report, shard, total) {
  if (!Number.isInteger(total) || total < 1)
    throw new Error(`invalid shard total: ${total}`);
  if (!Number.isInteger(shard) || shard < 1 || shard > total)
    throw new Error(`invalid shard ${shard}/${total}`);
  const tests = collectTests(report);
  if (tests.length === 0)
    throw new Error("no test listed: refusing to plan an empty suite");
  for (const t of tests) lineOf(t);
  const shards = partition(tests, total);
  verifyPartition(tests, shards);
  const mine = shards[shard - 1];
  if (mine.length === 0)
    throw new Error(
      `shard ${shard}/${total} has no test: it would pass without running anything`,
    );
  return { tests: mine, lines: mine.map(lineOf), total: tests.length };
}

function main() {
  const [shardArg, totalArg, out] = process.argv.slice(2);
  if (!out)
    throw new Error("usage: e2e-shard.mjs <shard> <total> <output-file>");
  const raw = execFileSync(
    "npx",
    ["playwright", "test", "--list", "--reporter=json"],
    {
      encoding: "utf8",
      maxBuffer: 1 << 28,
      env: { ...process.env, E2E_EXCLUDE_VISUAL: "1", E2E_BLOB: "" },
    },
  );
  const plan = planShard(JSON.parse(raw), Number(shardArg), Number(totalArg));
  writeFileSync(out, `${plan.lines.join("\n")}\n`);
  console.log(
    `shard ${shardArg}/${totalArg}: ${plan.tests.length} of ${plan.total} tests -> ${out}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
