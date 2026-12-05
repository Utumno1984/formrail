import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DOCS_CRAWL_WEIGHT,
  DOCS_WEIGHT,
  collectTests,
  groupTests,
  lineOf,
  serialFilesOf,
  sourceReader,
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
      planShard(report, i + 1, 9, { readSource: () => "" }),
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
    expect(() => planShard(small, 3, 9, { readSource: () => "" })).toThrow(
      /has no test/,
    );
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

const mk = (file, titlePath, weight = 1, project = "chromium") => ({
  project,
  file,
  titlePath,
  weight,
});

describe("collectTests weights and anonymous describes", () => {
  it("weights a (pages i/N) spec inside a describe as a page crawl", () => {
    const report = {
      suites: [
        fileSuite(
          "docs-x.spec.ts",
          [],
          [describeSuite("Docs", [spec("docs-x.spec.ts", "all (pages 3/8)")])],
        ),
      ],
    };
    expect(collectTests(report)[0].weight).toBe(DOCS_CRAWL_WEIGHT);
  });
  it("leaves the empty title of an anonymous describe out of the title path", () => {
    const report = {
      suites: [
        fileSuite(
          "a.spec.ts",
          [],
          [
            describeSuite("", [spec("a.spec.ts", "inside")]),
            describeSuite(
              "Named",
              [],
              [describeSuite("", [spec("a.spec.ts", "deep")])],
            ),
          ],
        ),
      ],
    };
    const paths = collectTests(report).map((t) => t.titlePath.join(" / "));
    expect(paths.sort()).toEqual(["Named / deep", "inside"]);
    expect(() =>
      planShard(report, 1, 1, { readSource: () => "" }),
    ).not.toThrow();
  });
});

describe("partition order", () => {
  it("puts the heaviest tests first: nine heavy tests land one per shard", () => {
    const tests = [
      ...Array.from({ length: 30 }, (_, i) =>
        mk("a.spec.ts", [`light ${i}`], 1),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        mk("b.spec.ts", [`heavy ${i}`], 30),
      ),
    ];
    const shards = partition(tests, 9);
    for (const shard of shards)
      expect(shard.filter((t) => t.weight === 30)).toHaveLength(1);
  });
});

describe("partition order, uneven weights", () => {
  it("deals the heaviest first: weights 5,4,3,3,3 on two shards never exceed 10", () => {
    const tests = [3, 3, 3, 4, 5].map((w, i) => mk("a.spec.ts", [`t${i}`], w));
    const loads = partition(tests, 2).map((s) =>
      s.reduce((n, t) => n + t.weight, 0),
    );
    expect(Math.max(...loads)).toBe(10);
    expect(Math.min(...loads)).toBe(8);
  });
});

describe("weightOf anchoring", () => {
  it("weights only files whose own name starts with docs-", () => {
    expect(weightOf("foo-docs-x.spec.ts", "t")).toBe(1);
    expect(weightOf("sub/docs-x.spec.ts", "t")).toBe(DOCS_WEIGHT);
  });
});

describe("lineOf guards", () => {
  const base = { project: "chromium", file: "a.spec.ts", titlePath: ["t"] };
  it("refuses an empty title and a title with a line break", () => {
    expect(() => lineOf({ ...base, titlePath: [""] })).toThrow(
      /cannot express/,
    );
    expect(() => lineOf({ ...base, titlePath: ["a\nb"] })).toThrow(
      /cannot express/,
    );
  });
  it("refuses a project name with #, ] or the delimiter", () => {
    for (const project of ["a#b", "a]b", "a\u203Ab"]) {
      expect(() => lineOf({ ...base, project })).toThrow(/cannot express/);
    }
  });
});

describe("verifyPartition across projects", () => {
  it("accepts the same title in two projects dealt to different shards", () => {
    const a = mk("a.spec.ts", ["t"], 1, "chromium");
    const b = mk("a.spec.ts", ["t"], 1, "firefox");
    expect(() => verifyPartition([a, b], [[a], [b]])).not.toThrow();
  });
});

describe("groupTests", () => {
  it("keeps a test and a describe of the same name, in the same file and project, together", () => {
    const tests = [
      mk("a.spec.ts", ["A"]),
      mk("a.spec.ts", ["A", "B"]),
      mk("a.spec.ts", ["C"]),
    ];
    const units = groupTests(tests);
    expect(units.map((u) => u.tests.length).sort()).toEqual([1, 2]);
    const shards = partition(tests, 3);
    expect(() => verifyPartition(tests, shards)).not.toThrow();
    const report = {
      suites: [
        fileSuite(
          "a.spec.ts",
          [spec("a.spec.ts", "A")],
          [describeSuite("A", [spec("a.spec.ts", "B")])],
        ),
      ],
    };
    expect(() =>
      planShard(report, 1, 2, { readSource: () => "" }),
    ).not.toThrow();
  });
  it("keeps every test of a serial file in one shard, with the summed weight", () => {
    const serial = Array.from({ length: 6 }, (_, i) =>
      mk("s.spec.ts", ["S", `t${i}`], 1),
    );
    const others = Array.from({ length: 20 }, (_, i) =>
      mk("o.spec.ts", [`o${i}`], 1),
    );
    const units = groupTests([...serial, ...others], new Set(["s.spec.ts"]));
    const unit = units.find((u) => u.tests[0].file === "s.spec.ts");
    expect(unit.tests).toHaveLength(6);
    expect(unit.weight).toBe(6);
    const shards = partition([...serial, ...others], 5, new Set(["s.spec.ts"]));
    expect(
      shards.filter((s) => s.some((t) => t.file === "s.spec.ts")),
    ).toHaveLength(1);
  });
  it("detects serial files from the source", () => {
    const report = {
      suites: [
        fileSuite("s.spec.ts", []),
        fileSuite("p.spec.ts", []),
        fileSuite("m.spec.ts", []),
      ],
    };
    const sources = {
      "s.spec.ts": "test.describe.configure({ mode: 'serial' });",
      "p.spec.ts": "test.describe('x', () => {});",
      "m.spec.ts": "test.describe.serial('x', () => {});",
    };
    expect([...serialFilesOf(report, (f) => sources[f])].sort()).toEqual([
      "m.spec.ts",
      "s.spec.ts",
    ]);
  });
});

describe("planShard guards", () => {
  const report = bigReport();
  it("fails when the partition drops a test", () => {
    const dropping = (tests, total) => {
      const shards = partition(tests, total);
      shards[0].pop();
      return shards;
    };
    expect(() =>
      planShard(report, 1, 9, { readSource: () => "", partitionFn: dropping }),
    ).toThrow(/0 shards/);
  });
  it("fails when the partition repeats a test in two shards", () => {
    const repeating = (tests, total) => {
      const shards = partition(tests, total);
      shards[1].push(shards[0][0]);
      return shards;
    };
    expect(() =>
      planShard(report, 1, 9, { readSource: () => "", partitionFn: repeating }),
    ).toThrow(/2 shards/);
  });
  it("uses the source to keep a serial file in one shard", () => {
    const rep = {
      suites: [
        fileSuite(
          "s.spec.ts",
          [],
          [
            describeSuite(
              "S",
              Array.from({ length: 12 }, (_, i) => spec("s.spec.ts", `t${i}`)),
            ),
          ],
        ),
        ...bigReport().suites,
      ],
    };
    const opts = {
      readSource: (f) => (f === "s.spec.ts" ? "mode: 'serial'" : ""),
    };
    const holding = Array.from({ length: 9 }, (_, i) =>
      planShard(rep, i + 1, 9, opts),
    ).filter((p) => p.tests.some((t) => t.file === "s.spec.ts"));
    expect(holding).toHaveLength(1);
  });
});

describe("the default source reader (used by main)", () => {
  const rootDir = fileURLToPath(new URL("../e2e", import.meta.url));
  const serialSpec = "storybook-internal-visibility.spec.ts";
  const withRoot = (suites) => ({ config: { rootDir }, suites });

  it("keeps the real serial spec in one shard, reading it from disk", () => {
    const rep = withRoot([
      fileSuite(
        serialSpec,
        [],
        [
          describeSuite(
            "S",
            Array.from({ length: 12 }, (_, i) => spec(serialSpec, `t${i}`)),
          ),
        ],
      ),
      ...bigReport().suites,
    ]);
    // The synthetic files of bigReport are not on disk: only the real spec goes through the real reader.
    const real = sourceReader(rep);
    const readSource = (f) => (f === serialSpec ? real(f) : "");
    expect(serialFilesOf(rep, readSource).has(serialSpec)).toBe(true);
    const holding = Array.from({ length: 9 }, (_, i) =>
      planShard(rep, i + 1, 9, { readSource }),
    ).filter((p) => p.tests.some((t) => t.file === serialSpec));
    expect(holding).toHaveLength(1);
  });

  it("fails loudly when the report cannot say where the sources are, or a source is missing", () => {
    const rep = { suites: [fileSuite("a.spec.ts", [spec("a.spec.ts", "t")])] };
    expect(() => planShard(rep, 1, 1)).toThrow(/rootDir/);
    expect(() => planShard(withRoot(rep.suites), 1, 1)).toThrow(/ENOENT/);
  });

  it("main() plans through the default reader: the script does not pass its own", () => {
    const source = read("scripts/e2e-shard.mjs");
    const main = source.slice(source.indexOf("function main"));
    expect(main).toMatch(
      /planShard\(report, Number\(shardArg\), Number\(totalArg\)\)/,
    );
  });
});

describe("groupTests by project", () => {
  it("does not group the same test of two projects (prefix grouping is per project)", () => {
    const tests = [
      mk("a.spec.ts", ["t"], 1, "chromium"),
      mk("a.spec.ts", ["t"], 1, "firefox"),
    ];
    expect(groupTests(tests)).toHaveLength(2);
  });
});

describe("serial detection patterns", () => {
  const detects = (source) =>
    serialFilesOf({ suites: [fileSuite("a.spec.ts", [])] }, () => source)
      .size === 1;
  it("recognises the usual spellings", () => {
    expect(detects("test.describe.serial('x', () => {})")).toBe(true);
    expect(detects("test.describe.configure({ mode: 'serial' })")).toBe(true);
    expect(detects("configure({ mode : 'serial' })")).toBe(true);
    expect(detects('configure({ "mode": "serial" })')).toBe(true);
    expect(detects("configure({ mode: `serial` })")).toBe(true);
  });
  it("ignores parallel and default modes", () => {
    expect(detects("configure({ mode: 'parallel' })")).toBe(false);
    expect(detects("describe('serial things', () => {})")).toBe(false);
  });
});
