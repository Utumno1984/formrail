import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';
import { FIXTURE, fixtureArgs, mountButton, PENDING } from './helpers/progressive-rows';

// The rendering cost of a progressive mount (`progressiveRows`, #1112 part 5c): each frame that adds rows lays out and
// styles the whole table again, so the number of frames sets the work a mount adds to the one of a mount of every row
// at once. The blocks double (30, 60, 120…): `ceil(log2(n / 30))` frames, so the layouts a mount adds stay a handful,
// where 30 rows per frame added one per 30 rows (1,000 rows: 33).
//
// Read with the Chromium metrics of the page (CDP `Performance.getMetrics`), from the click on "Mount" to the end of the
// mount, for a progressive mount and for `progressiveRows={false}`. `PROGRESSIVE_COST_SAMPLES=<n>` takes the median of
// n mounts per case and prints the table (the measure of the pull request); by default one mount per case.

const SAMPLES = Math.max(1, Number(process.env.PROGRESSIVE_COST_SAMPLES) || 1);
const METRICS = ['LayoutCount', 'RecalcStyleCount', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration'] as const;
type Metric = (typeof METRICS)[number];
type Reading = Record<Metric, number>;

async function metrics(cdp: CDPSession): Promise<Reading> {
  const { metrics: all } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(METRICS.map((name) => [name, all.find((m) => m.name === name)?.value ?? 0])) as Reading;
}

/** Two real frames: what the last commit scheduled (a paint, an observer) is done. */
const settle = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** One mount of `rows` rows: the metrics from the click to the end of the mount (no row pending, every row there). */
async function mountOnce(page: Page, rows: number, progressive: boolean): Promise<Reading> {
  await gotoStory(page, FIXTURE, fixtureArgs({ rows, scroller: 'box', progressive }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await settle(page);
  const before = await metrics(cdp);
  await mountButton(page).click();
  // Waited for inside the page, one check per frame: a polling locator would add its own tasks to the reading.
  const mounted = await page.evaluate(
    (attribute) =>
      new Promise<number>((resolve, reject) => {
        const started = performance.now();
        const check = () => {
          const t = document.querySelector('table[aria-label="Records"]');
          if (t && !t.parentElement!.hasAttribute(attribute)) {
            resolve(t.querySelectorAll('tbody > tr:not([data-rop-pending])').length);
          } else if (performance.now() - started > 30_000) {
            reject(new Error('rows still pending after 30 s'));
          } else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      }),
    PENDING,
  );
  expect(mounted).toBe(rows);
  await settle(page);
  const after = await metrics(cdp);
  await cdp.detach();
  return Object.fromEntries(METRICS.map((name) => [name, after[name] - before[name]])) as Reading;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};

async function measure(page: Page, rows: number, progressive: boolean): Promise<Reading> {
  const readings: Reading[] = [];
  for (let i = 0; i < SAMPLES; i += 1) readings.push(await mountOnce(page, rows, progressive));
  return Object.fromEntries(METRICS.map((name) => [name, median(readings.map((r) => r[name]))])) as Reading;
}

const ms = (seconds: number) => Math.round(seconds * 1000);

// A trace records in the page while it is measured.
test.use({ trace: 'off' });

test.describe('progressiveRows: the cost of a mount', () => {
  for (const rows of [200, 336, 1000]) {
    test(`${rows} rows: the layouts a progressive mount adds are about its frames, ceil(log2(n / 30))`, async ({ page }) => {
      test.setTimeout(60_000 + SAMPLES * 30_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const all = await measure(page, rows, false);
      const progressive = await measure(page, rows, true);
      const frames = Math.ceil(Math.log2(rows / 30));
      const line = (name: string, r: Reading) =>
        `${name}: layouts ${r.LayoutCount}, styles ${r.RecalcStyleCount}, layout ${ms(r.LayoutDuration)} ms, style ${ms(r.RecalcStyleDuration)} ms, tasks ${ms(r.TaskDuration)} ms`;
      const report = `${rows} rows (median of ${SAMPLES}, ${frames} frames)\n  ${line('false', all)}\n  ${line('progressive', progressive)}`;
      test.info().annotations.push({ type: 'progressive-mount-cost', description: report });
      if (SAMPLES > 1) console.log(report);
      // Each frame of the mount adds one layout of the table; 2 more at most for what else the page lays out meanwhile.
      // 30 rows per frame added one per 30 rows (200 rows: 6, 336 rows: 11).
      expect(progressive.LayoutCount - all.LayoutCount, report).toBeLessThanOrEqual(frames + 2);
    });
  }
});
