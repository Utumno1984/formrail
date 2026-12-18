import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEPLOY_PAGES_PRE_DEPLOY_MINUTES } from "./ci-measured.mjs";

const ci = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

/**
 * Longest successful wall time (minutes) per job key, measured over 25 successful runs
 * (2026-12-03 to 2026-12-05). For the e2e shards: the maximum since the cost-balanced
 * shard plan, re-measured on 2026-12-05 (12.6 minutes, shard 3/9). Raise a value here when a new measurement shows a longer run; the timeout
 * in ci.yml must then be at least twice it.
 */
const MEASURED_MAX_MINUTES = {
  lint: 1.5,
  typecheck: 2.3,
  build: 1.5,
  "unit-test": 9.2,
  changeset: 0.4,
  bundle: 1.3,
  "default-column": 1.3,
  "e2e-plan": 0.1,
  "e2e-shard": 12.6,
  e2e: 1.2,
  visual: 10.5,
  "deploy-pages": DEPLOY_PAGES_PRE_DEPLOY_MINUTES + 1.5, // measured maximum + the two retry waits (30 s + 60 s): third attempt succeeds quickly
  site: 4.7, // 4m39s (4.65) on run 50126573327 (#1028), rounded up, with the visit counter and browser storage specs
  perf: 7.3, // #1112: 7m15s (7.25) on run 50231150758, the slowest of the first four runs (6.1 to 7.25), rounded up
};

/** Required status checks of the `main` ruleset, by job key. */
const REQUIRED_NAMES = {
  lint: "lint",
  typecheck: "typecheck",
  build: "build",
  "unit-test": "unit test",
  changeset: "changeset",
  bundle: "bundle",
  e2e: "e2e",
  visual: "visual",
  site: "site smoke",
  "default-column": "default column",
  perf: "perf",
};

/** Splits the `jobs:` section into { key: block text }. Throws on a 2-space line it cannot read as a plain job key. */
function jobBlocks(text) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l === "jobs:");
  if (start < 0) throw new Error("no jobs: section");
  const blocks = {};
  let key = null;
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(line) && !line.trimStart().startsWith("#")) {
      const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
      if (!m) throw new Error(`unreadable job key line: ${line}`);
      key = m[1];
      blocks[key] = [];
    } else if (key) {
      blocks[key].push(line);
    }
  }
  return Object.fromEntries(
    Object.entries(blocks).map(([k, v]) => [k, v.join("\n")]),
  );
}

const timeoutOf = (block) => {
  const m = /^ {4}timeout-minutes: (\d+)\s*$/m.exec(block);
  return m ? Number(m[1]) : null;
};

/** Counts `timeout-minutes:` keys outside comments. */
const timeoutKeyCount = (text) =>
  text.split("\n").filter((l) => /^\s*timeout-minutes:/.test(l)).length;

/** Every reason the timeouts in `text` are not acceptable. */
function violations(text) {
  const out = [];
  let jobs;
  try {
    jobs = jobBlocks(text);
  } catch (e) {
    return [e.message];
  }
  for (const key of Object.keys(jobs)) {
    const max = MEASURED_MAX_MINUTES[key];
    if (max === undefined) out.push(`no measured maximum for ${key}`);
    const timeout = timeoutOf(jobs[key]);
    if (timeout === null) out.push(`${key} has no job-level timeout-minutes`);
    else if (max !== undefined && timeout < 2 * max)
      out.push(`${key}: ${timeout} is below twice ${max}`);
  }
  for (const key of Object.keys(MEASURED_MAX_MINUTES))
    if (!(key in jobs)) out.push(`stale measurement for ${key}`);
  if (timeoutKeyCount(text) !== Object.keys(jobs).length)
    out.push("timeout-minutes is not set exactly once per job");
  return out;
}

describe("ci.yml job timeouts", () => {
  it("every job has an integer job-level timeout of at least twice its measured maximum", () => {
    expect(violations(ci)).toEqual([]);
  });

  it("the deploy-pages worst successful path and its double match the ones the ci.yml comment states", () => {
    const lines = ci.split("\n");
    const jobAt = lines.findIndex((l) => l === "  deploy-pages:");
    const at = lines.findIndex((l, i) => i > jobAt && /^ {4}timeout-minutes:/.test(l));
    expect(jobAt).toBeGreaterThan(-1);
    const block = [];
    for (let i = at - 1; /^\s+#/.test(lines[i]); i--) block.unshift(lines[i].replace(/^\s+#\s?/, ""));
    const m = /is (\d+(?:\.\d+)?) \+ (\d+(?:\.\d+)?) = (\d+(?:\.\d+)?), and 2 x (\d+(?:\.\d+)?) = (\d+(?:\.\d+)?) <=/.exec(
      block.join(" ").replace(/\s+/g, " "),
    );
    expect(m, "worst successful path line of the comment").not.toBeNull();
    const [pre, waits, success, again, double] = m.slice(1).map(Number);
    expect(pre).toBeCloseTo(DEPLOY_PAGES_PRE_DEPLOY_MINUTES, 5);
    expect(success).toBeCloseTo(MEASURED_MAX_MINUTES["deploy-pages"], 5);
    expect(pre + waits).toBeCloseTo(MEASURED_MAX_MINUTES["deploy-pages"], 5);
    expect(again).toBe(success);
    expect(double).toBeCloseTo(2 * MEASURED_MAX_MINUTES["deploy-pages"], 5);
  });

  it("the shard maximum is 12.6, so a 22 minute shard timeout is refused", () => {
    expect(MEASURED_MAX_MINUTES["e2e-shard"]).toBe(12.6);
    const mutated = ci.replace(
      /(e2e-shard:[\s\S]*?timeout-minutes: )\d+/,
      "$122",
    );
    expect(violations(mutated)).toContain("e2e-shard: 22 is below twice 12.6");
  });

  it("fails on a quoted job key that has no timeout", () => {
    const mutated = `${ci.trimEnd()}\n\n  "quoted-job":\n    runs-on: ubuntu-24.04\n    steps: []\n`;
    expect(violations(mutated).join("\n")).toMatch(/unreadable job key/);
  });

  it("does not count a commented-out timeout-minutes", () => {
    const mutated = ci.replace(
      /^(\s*)timeout-minutes: 10$/m,
      "$1# timeout-minutes: 10",
    );
    expect(violations(mutated)).not.toEqual([]);
  });

  it("a job added without timeout-minutes fails", () => {
    const mutated = `${ci.trimEnd()}\n\n  extra:\n    runs-on: ubuntu-24.04\n    steps: []\n`;
    expect(violations(mutated)).toContain("extra has no job-level timeout-minutes");
  });
});

describe("ci.yml required check names", () => {
  const jobs = jobBlocks(ci);

  for (const [key, name] of Object.entries(REQUIRED_NAMES)) {
    it(`job ${key} is still named "${name}"`, () => {
      expect(jobs[key]).toBeDefined();
      expect(jobs[key]).toMatch(
        new RegExp(`^ {4}name: ${name}\\s*$`, "m"),
      );
    });
  }

  // Every check name, by job key, including the matrix name of the shards (#1055): the `main` ruleset and the
  // aggregate `e2e` match checks by these names, so a workflow change must leave the whole list as it is.
  it("every job keeps its check name", () => {
    expect(
      Object.fromEntries(
        Object.entries(jobs).map(([key, block]) => [key, /^ {4}name: (.+?)\s*$/m.exec(block)?.[1]]),
      ),
    ).toEqual({
      lint: "lint",
      typecheck: "typecheck",
      build: "build",
      "unit-test": "unit test",
      changeset: "changeset",
      bundle: "bundle",
      "default-column": "default column",
      "e2e-plan": "e2e plan",
      "e2e-shard": "e2e (${{ matrix.shard }}/${{ needs.e2e-plan.outputs.total }})",
      e2e: "e2e",
      visual: "visual",
      "deploy-pages": "deploy storybook",
      site: "site smoke",
      perf: "perf",
    });
  });

  // #1112: a skipped required check counts as passing, so the perf gate has no `if:`; it runs on main too (the value
  // every later pull request quotes), and the deploy waits for it.
  it("the perf job has no if:, and deploy-pages needs it", () => {
    expect(jobs.perf).not.toMatch(/^ {4}if:/m);
    expect(/^ {4}needs: \[(.*)\]\s*$/m.exec(jobs["deploy-pages"])?.[1].split(/,\s*/)).toContain("perf");
  });

  it("the perf worst path stated in ci.yml fits its timeout, and the measured maximum is below it", () => {
    const lines = ci.split("\n");
    const at = lines.findIndex((l) => l === "  perf:");
    const comment = [];
    for (let i = at - 1; /^\s+#/.test(lines[i]); i--) comment.unshift(lines[i].replace(/^\s+#\s?/, ""));
    const m = /Worst path \(minutes\): (.*) = (\d+(?:\.\d+)?)\./.exec(comment.join(" "));
    expect(m, "worst path line of the perf comment").not.toBeNull();
    const parts = [...m[1].matchAll(/(\d+(?:\.\d+)?)(?=\s*(?:\+|$))/g)].map((x) => Number(x[1]));
    const worst = Number(m[2]);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(worst, 5);
    expect(MEASURED_MAX_MINUTES.perf).toBeLessThanOrEqual(worst);
    expect(timeoutOf(jobs.perf)).toBeGreaterThanOrEqual(worst);
  });

  it("the e2e job still requires the plan and every shard to be exactly success", () => {
    expect(jobs.e2e).toContain(
      'test "${{ needs.e2e-plan.result }}" = "success"',
    );
    expect(jobs.e2e).toContain(
      'test "${{ needs.e2e-shard.result }}" = "success"',
    );
    expect(jobs.e2e).toMatch(/^ {4}if: always\(\)\s*$/m);
  });
});
