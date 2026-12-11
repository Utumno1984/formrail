import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// The lines of a table: the one under the header is the strong border (`--color-rop-border`), the ones between two body
// rows are the subtle border (`--color-rop-border-subtle`). Read from the page: the colour the tokens resolve to there,
// against the computed `border-bottom-color` of the real cells.
const STORIES = ['floorplans-list-report--example', 'floorplans-list-report--selection-no-play'] as const;
const VIEWPORTS = [
  ['desktop', { width: 1280, height: 800 }],
  ['mobile', { width: 375, height: 667 }],
] as const;

/** The colour a token resolves to, as the browser computes it (a probe element, so `color-mix` is resolved too). */
const resolved = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

for (const [viewport, size] of VIEWPORTS) {
  for (const story of STORIES) {
    test(`${story} at ${viewport}: the line under the header is strong, the lines between rows are subtle`, async ({ page }) => {
      await page.setViewportSize(size);
      await gotoStory(page, story);
      const strong = await resolved(page, '--color-rop-border');
      const subtle = await resolved(page, '--color-rop-border-subtle');
      expect(strong).not.toBe(subtle);
      const lines = await page.evaluate(() => {
        const bottom = (el: Element) => getComputedStyle(el).borderBottomColor;
        const start = (el: Element) => getComputedStyle(el).borderInlineStartColor;
        const startWidth = (el: Element) => parseFloat(getComputedStyle(el).borderInlineStartWidth);
        const rows = Array.from(document.querySelectorAll('table tbody tr')).filter((r) => r.querySelector('td') && r.querySelectorAll('td').length > 1);
        return {
          header: Array.from(document.querySelectorAll('table thead th'))
            .filter((c) => parseFloat(getComputedStyle(c).borderBottomWidth) > 0)
            .map(bottom),
          body: rows.flatMap((r) => Array.from(r.querySelectorAll('td')).filter((c) => parseFloat(getComputedStyle(c).borderBottomWidth) > 0).map(bottom)),
          // The start border of a sticky actions cell is a column separator: it stays strong.
          separators: Array.from(document.querySelectorAll('table th, table td'))
            .filter((c) => startWidth(c) > 0)
            .map((c) => ({ colour: start(c), header: c.tagName === 'TH' })),
        };
      });
      expect(lines.header.length).toBeGreaterThan(0);
      expect(lines.body.length).toBeGreaterThan(3);
      for (const colour of lines.header) expect(colour).toBe(strong);
      for (const colour of lines.body) expect(colour).toBe(subtle);
      for (const separator of lines.separators) expect(separator.colour).toBe(strong);
    });
  }
}
