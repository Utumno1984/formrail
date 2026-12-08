import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Ticket #1056: at a phone width the props table of a Docs page scrolls inside its own container; the page never
// scrolls horizontally. Docs pages are listed from the built index, not named one by one (a new page is covered).

const PHONE = { width: 375, height: 800 };
const NAMED_PAGES = [
  "floorplans-page-layout--docs",
  "primitives-divider--docs",
  "floorplans-list-report--docs",
  "primitives-card--docs",
];

// Docs pages that still scroll horizontally at 375 px for a cause other than the props table (a wide table of
// their own prose, a story's demo, ...). A ratchet: a page outside the list must not scroll, and a page in the
// list that no longer scrolls must be taken out of it. Follow-up ticket: fix these pages and empty the list.
const OTHER_CAUSES = [
  "foundations-theming--docs",
  "forms-input--docs",
  "internal-docsauditoverriddenrender--docs",
  "internal-docsusecasesplainneutral--docs",
  "internal-docsusecasessingleneutral--docs",
  "floorplans-object-page-footer--docs",
];

test.describe("Docs props table scroll container (#1056)", () => {
  test("no Docs page scrolls horizontally at 375 px", async ({
    page,
    request,
  }) => {
    test.setTimeout(300_000);
    const index = (await (await request.get("/index.json")).json()) as {
      entries: Record<string, { id: string; type?: string }>;
    };
    const ids = Object.values(index.entries)
      .filter((e) => e.type === "docs")
      .map((e) => e.id);
    for (const named of NAMED_PAGES)
      expect(ids, `the index has ${named}`).toContain(named);
    await page.setViewportSize(PHONE);
    const wide: string[] = [];
    const narrow: string[] = [];
    for (const id of ids) {
      await page.goto(`/iframe.html?id=${id}&viewMode=docs`);
      await page.waitForSelector(".sbdocs-content", { timeout: 15_000 });
      const { s, c } = await page.evaluate(() => ({
        s: document.documentElement.scrollWidth,
        c: document.documentElement.clientWidth,
      }));
      const listed = OTHER_CAUSES.includes(id);
      if (s > c && !listed) wide.push(`${id}: ${s} > ${c}`);
      if (s <= c && listed) narrow.push(id);
    }
    expect(wide).toEqual([]);
    expect(narrow, "no longer scrolls: remove it from OTHER_CAUSES").toEqual(
      [],
    );
  });

  // Card is left out: its table sits in the subcomponents panel, which already clips and scrolls on its own.
  for (const id of NAMED_PAGES.filter(
    (named) => named !== "primitives-card--docs",
  )) {
    test(`${id}: the table scrolls in its container, to its last column`, async ({
      page,
    }) => {
      await page.setViewportSize(PHONE);
      await page.goto(`/iframe.html?id=${id}&viewMode=docs`);
      const region = page.getByRole("region", { name: "Props table" }).first();
      await expect(region).toBeVisible();
      const box = await region.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
        const table = el.querySelector("table")!;
        return {
          overflows: el.scrollWidth > el.clientWidth,
          scrolled: el.scrollLeft,
          tableRight: table.getBoundingClientRect().right,
          regionRight: el.getBoundingClientRect().right,
        };
      });
      expect(box.overflows).toBe(true);
      expect(box.scrolled).toBeGreaterThan(0);
      // Scrolled to the end: the last column ends at the container's edge, so it was reached.
      expect(Math.abs(box.tableRight - box.regionRight)).toBeLessThanOrEqual(1);
    });
  }

  test("keyboard: the container takes focus, shows the focus ring and scrolls with the arrow keys", async ({
    page,
  }) => {
    await page.setViewportSize(PHONE);
    await page.goto("/iframe.html?id=primitives-divider--docs&viewMode=docs");
    const region = page.getByRole("region", { name: "Props table" }).first();
    await expect(region).toHaveAttribute("tabindex", "0");
    await region.focus();
    await expect(region).toBeFocused();
    const ring = await region.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        width: style.outlineWidth,
        style: style.outlineStyle,
        offset: style.outlineOffset,
      };
    });
    expect(ring).toEqual({ width: "2px", style: "solid", offset: "-2px" });
    await page.keyboard.press("ArrowRight");
    await expect
      .poll(() => region.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    // Only the rule this container answers to: Storybook's own Controls widgets (toggle labels) have contrast
    // findings of their own that are not this ticket's.
    const results = await new AxeBuilder({ page })
      .include("[data-docs-props-scroll]")
      .withRules(["scrollable-region-focusable"])
      .analyze();
    expect(results.violations).toEqual([]);
  });

  test("at 1280 px the table fits its container: nothing scrolls", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/iframe.html?id=primitives-divider--docs&viewMode=docs");
    const region = page.getByRole("region", { name: "Props table" }).first();
    await expect(region).toBeVisible();
    const m = await region.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }));
    expect(m.scroll).toBeLessThanOrEqual(m.client);
  });
});
