import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ci = readFileSync(
  new URL("../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

/**
 * Longest successful wall time (minutes) per job key, measured over 25 successful runs
 * (2026-12-03 to 2026-12-05). For the e2e shards: the maximum since the cost-balanced
 * shard plan. Raise a value here when a new measurement shows a longer run; the timeout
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
  "e2e-shard": 11,
  e2e: 1.2,
  visual: 10.5,
  "deploy-pages": 3.3,
  site: 3.6,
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
};

/** Splits the `jobs:` section into { key: block text } by plain-text reading. */
function jobBlocks() {
  const lines = ci.split("\n");
  const start = lines.findIndex((l) => l === "jobs:");
  expect(start).toBeGreaterThan(-1);
  const blocks = {};
  let key = null;
  for (const line of lines.slice(start + 1)) {
    const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (m) {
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

describe("ci.yml job timeouts", () => {
  const jobs = jobBlocks();

  it("has a measured maximum for every job, and no stale entries", () => {
    expect(Object.keys(jobs).sort()).toEqual(
      Object.keys(MEASURED_MAX_MINUTES).sort(),
    );
  });

  for (const key of Object.keys(jobs)) {
    it(`${key} has an integer job-level timeout of at least twice its measured maximum`, () => {
      const timeout = timeoutOf(jobs[key]);
      expect(timeout, `${key} has no job-level timeout-minutes`).not.toBeNull();
      expect(Number.isInteger(timeout)).toBe(true);
      const max = MEASURED_MAX_MINUTES[key];
      expect(max, `no measured maximum for ${key}`).toBeDefined();
      expect(timeout).toBeGreaterThanOrEqual(2 * max);
    });
  }

  it("keeps the timeout out of steps (job level only)", () => {
    expect(ci.match(/timeout-minutes:/g)).toHaveLength(
      Object.keys(jobs).length,
    );
  });
});

describe("ci.yml required check names", () => {
  const jobs = jobBlocks();

  for (const [key, name] of Object.entries(REQUIRED_NAMES)) {
    it(`job ${key} is still named "${name}"`, () => {
      expect(jobs[key]).toBeDefined();
      expect(jobs[key]).toMatch(
        new RegExp(`^ {4}name: ${name}\\s*$`, "m"),
      );
    });
  }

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
