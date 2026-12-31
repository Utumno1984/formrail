import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// Headless Chromium hides the scrollbars: here they take room, so one that comes or goes changes the width of the header.
// A file of its own: the launch options are for a whole file.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const DATA = 'internal-objectpageheaderfixtures--actions-as-data';

const size = async (page: Page, width: number, height: number) => {
  await page.setViewportSize({ width, height });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
};
/** Counts the "ResizeObserver loop" errors, which are events of the window. Before `gotoStory`. */
const trackLoops = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { loops: string[] };
    w.loops = [];
    window.addEventListener('error', (event) => /ResizeObserver loop/.test(event.message) && w.loops.push(`${innerWidth}px`));
  });
const loops = (page: Page) => page.evaluate(() => (window as unknown as { loops: string[] }).loops);

test.describe('Object Page: the header actions with a scrollbar that takes room', () => {
  // The height of the content at which the scrollbar comes or goes with the split: about the height of the page.
  for (const sectionHeight of [105, 125]) {
    test(`from 320 to 1280px, one px at a time (content of ${sectionHeight}px): one split at most for each width, and no loop`, async ({ page }) => {
      test.setTimeout(180_000);
      await trackLoops(page);
      await size(page, 320, 700);
      await gotoStory(page, DATA, `sectionHeight:${sectionHeight}`);
      await page.getByRole('toolbar', { name: 'Page actions' }).evaluate((el) => {
        const w = window as unknown as { seen: Record<string, string[]> };
        w.seen = {};
        const read = () => [...el.children].map((child) => child.getAttribute('aria-label') ?? child.textContent).join();
        let last = read();
        new MutationObserver(() => {
          const now = read();
          if (now !== last) (w.seen[innerWidth] ??= []).push((last = now));
        }).observe(el, { childList: true });
      });
      for (const step of [1, -1]) {
        for (let i = 0; i <= 960; i += 1) await size(page, step > 0 ? 320 + i : 1280 - i, 700);
        const seen = await page.evaluate(() => {
          const w = window as unknown as { seen: Record<string, string[]> };
          const all = w.seen;
          w.seen = {};
          return all;
        });
        expect(Object.keys(seen).length).toBeGreaterThanOrEqual(3);
        expect(Object.entries(seen).filter(([, splits]) => splits.length > 1)).toEqual([]);
      }
      expect(await loops(page)).toEqual([]);
    });
  }
});
