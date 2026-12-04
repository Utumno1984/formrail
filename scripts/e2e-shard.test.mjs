import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DOCS_CRAWL_WEIGHT,
  DOCS_WEIGHT,
  collectTests,
  lineOf,
  partition,
  planShard,
  verifyPartition,
  weightOf,
} from "./e2e-shard.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

const spec = (file, title, projects = ["chromium"]) => ({
  title,
  file,
  tests: projects.map((projectName) => ({ projectName })),
});
const fileSuite = (file, specs, suites = []) => ({
  title: file,
  file,
  specs,
  suites,
});
const describeSuite = (title, specs, suites = []) => ({ title, specs, suites });

/** A report shaped like `playwright test --list --reporter=json`: many fast files and a few docs files. */
function bigReport() {
  const suites = [];
  for (let f = 0; f < 40; f += 1) {
    const specs = Array.from({ length: 20 }, (_, i) =>
      spec(`widget-${f}.spec.ts`, `does thing ${i}`),
    );
    suites.push(
      fileSuite(
        `widget-${f}.spec.ts`,
        [],
        [describeSuite(`Widget ${f}`, specs)],
      ),
    );
  }
  for (const name of ["docs-a", "docs-b", "docs-c"]) {
    const specs = [
      ...Array.from({ length: 12 }, (_, i) =>
        spec(`${name}.spec.ts`, `every story (pages ${i + 1}/12)`),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        spec(`${name}.spec.ts`, `check ${i}`),
      ),
    ];
    suites.push(
      fileSuite(`${name}.spec.ts`, [], [describeSuite("Docs", specs)]),
    );
  }
  return { suites };
}

const isDocs = (t) => t.file.startsWith("docs-");

describe("weightOf", () => {
  it("weights docs files above the others and the page crawls above all", () => {
    expect(weightOf("button.spec.ts", "every thing")).toBe(1);
    expect(weightOf("docs-pages.spec.ts", "renders")).toBe(DOCS_WEIGHT);
    expect(weightOf("docs-source.spec.ts", "every page")).toBe(
      DOCS_CRAWL_WEIGHT,
    );
    expect(weightOf("docs-neutral.spec.ts", "no term (pages 3/8)")).toBe(
      DOCS_CRAWL_WEIGHT,
    );
    expect(DOCS_CRAWL_WEIGHT).toBeGreaterThan(DOCS_WEIGHT);
    expect(DOCS_WEIGHT).toBeGreaterThan(1);
  });
});

describe("collectTests", () => {
  it("flattens nested describes into a title path without the file suite, one entry per project", () => {
    const report = {
      suites: [
        fileSuite(
          "a.spec.ts",
          [spec("a.spec.ts", "top level")],
          [
            describeSuite(
              "Outer",
              [spec("a.spec.ts", "in outer", ["chromium", "firefox"])],
              [describeSuite("Inner", [spec("a.spec.ts", "deep")])],
            ),
          ],
        ),
      ],
    };
    const tests = collectTests(report);
    expect(
      tests.map((t) => [t.project, ...t.titlePath].join(" / ")).sort(),
    ).toEqual([
      "chromium / Outer / Inner / deep",
      "chromium / Outer / in outer",
      "chromium / top level",
      "firefox / Outer / in outer",
    ]);
  });
});

describe("lineOf", () => {
  it("writes a project-qualified line in the format of --test-list", () => {
    expect(
      lineOf({
        project: "chromium",
        file: "a.spec.ts",
        titlePath: ["Outer", "in <body> > x"],
      }),
    ).toBe("[chromium] \u203A a.spec.ts \u203A Outer \u203A in <body> > x");
  });
  it("refuses a title it could not express unambiguously", () => {
    expect(() =>
      lineOf({
        project: "chromium",
        file: "a.spec.ts",
        titlePath: ["a \u203A b"],
      }),
    ).toThrow(/cannot express/);
    expect(() =>
      lineOf({
        project: "chromium",
        file: "a.spec.ts",
        titlePath: [" padded"],
      }),
    ).toThrow(/cannot express/);
  });
});

describe("partition", () => {
  const tests = collectTests(bigReport());

  it("assigns every test to exactly one shard", () => {
    const shards = partition(tests, 9);
    expect(shards).toHaveLength(9);
    expect(shards.flat()).toHaveLength(tests.length);
    expect(new Set(shards.flat()).size).toBe(tests.length);
    expect(() => verifyPartition(tests, shards)).not.toThrow();
  });

  it("is deterministic", () => {
    expect(partition(tests, 9)).toEqual(partition(tests, 9));
  });

  it("spreads the docs tests: no shard holds more than twice the average count of docs tests", () => {
    const shards = partition(tests, 9);
    const docs = shards.map((s) => s.filter(isDocs).length);
    const average = docs.reduce((a, b) => a + b, 0) / docs.length;
    expect(Math.max(...docs)).toBeLessThanOrEqual(2 * average);
    expect(Math.min(...docs)).toBeGreaterThan(0);
  });

  it("keeps the total weight of the shards close to each other", () => {
    const loads = partition(tests, 9).map((s) =>
      s.reduce((n, t) => n + t.weight, 0),
    );
    expect(
      (Math.max(...loads) - Math.min(...loads)) / Math.max(...loads),
    ).toBeLessThan(0.1);
  });

  it("rejects an invalid total", () => {
    expect(() => partition(tests, 0)).toThrow(/invalid shard total/);
  });
});

describe("verifyPartition", () => {
  const tests = collectTests(bigReport());
  it("fails when a test is missing from every shard", () => {
    const shards = partition(tests, 4);
    shards[0].pop();
    expect(() => verifyPartition(tests, shards)).toThrow(/0 shards/);
  });
  it("fails when a test is in two shards", () => {
    const shards = partition(tests, 4);
    shards[1].push(shards[0][0]);
    expect(() => verifyPartition(tests, shards)).toThrow(/2 shards/);
  });
  it("fails when a title is a prefix of another test (Playwright would match both)", () => {
    const report = {
      suites: [
        fileSuite(
          "a.spec.ts",
          [],
          [
            describeSuite("Same", [spec("a.spec.ts", "x")]),
            describeSuite("Other", []),
          ],
        ),
      ],
    };
    const t = collectTests(report);
    const prefixed = [...t, { ...t[0], titlePath: ["Same", "x", "deeper"] }];
    const shards = [[prefixed[0]], [prefixed[1]]];
    expect(() => verifyPartition(prefixed, shards)).toThrow(/2 shards/);
  });
});

describe("planShard", () => {
  const report = bigReport();
  const all = collectTests(report).length;

  it("the nine shards together run exactly the listed tests, each once", () => {
    const plans = Array.from({ length: 9 }, (_, i) =>
      planShard(report, i + 1, 9),
    );
    expect(plans.reduce((n, p) => n + p.tests.length, 0)).toBe(all);
    const lines = plans.flatMap((p) => p.lines);
    expect(new Set(lines).size).toBe(all);
    expect(plans.every((p) => p.total === all)).toBe(true);
  });

  it("fails on an empty suite rather than passing without running anything", () => {
    expect(() => planShard({ suites: [] }, 1, 9)).toThrow(/no test listed/);
  });

  it("fails when a shard would be empty", () => {
    const small = {
      suites: [
        fileSuite("a.spec.ts", [
          spec("a.spec.ts", "one"),
          spec("a.spec.ts", "two"),
        ]),
      ],
    };
    expect(() => planShard(small, 3, 9)).toThrow(/has no test/);
  });

  it("rejects a shard number outside 1..total", () => {
    expect(() => planShard(report, 0, 9)).toThrow(/invalid shard/);
    expect(() => planShard(report, 10, 9)).toThrow(/invalid shard/);
  });
});

describe("the CI workflow keeps its defences", () => {
  const ci = read(".github/workflows/ci.yml");
  it("plans the shards from TOTAL and plans the test list of each shard with the script", () => {
    expect(ci).toMatch(/TOTAL: \d+/);
    expect(ci).toMatch(/seq -s, 1 "\$TOTAL"/);
    expect(ci).toMatch(
      /node scripts\/e2e-shard\.mjs \$\{\{ matrix\.shard \}\} \$\{\{ needs\.e2e-plan\.outputs\.total \}\}/,
    );
    expect(ci).toMatch(/npm run test:e2e -- --test-list /);
  });
  it("no longer cuts the suite with contiguous --shard blocks, and never passes with no tests", () => {
    expect(ci).not.toMatch(/--shard=/);
    expect(ci).not.toMatch(/pass-with-no-tests/);
  });
  it("still requires one blob per shard and a merged count equal to --list", () => {
    expect(ci).toMatch(/test "\$blobs" -eq "\$TOTAL"/);
    expect(ci).toMatch(/test "\$ran" -eq "\$listed"/);
  });
  it("keeps the aggregate job name `e2e` and its failure conditions", () => {
    expect(ci).toMatch(/\n {2}e2e:\n {4}name: e2e\n/);
    expect(ci).toMatch(
      /test "\$\{\{ needs\.e2e-shard\.result \}\}" = "success"/,
    );
  });
});
