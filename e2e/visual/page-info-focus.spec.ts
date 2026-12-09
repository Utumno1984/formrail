import { test } from '@playwright/test';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { gotoStory } from '../helpers/story';

// #879: the focus line of the PageInfo cards scroller, checked on the pixels (WCAG 1.4.11): the line goes all around
// the region and nothing (a card, an edge shade, the scrollbar) covers a side of it. Here, in the `visual` job, because
// the pixel check needs the pinned rendering; the geometry of the same line is in e2e/page-info.spec.ts.

test.describe('PageInfo: focus line of the cards scroller, on the pixels', () => {
  test('at the start, with the end shade shown', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'data-pageinfo--cards');
    await expectFocusContrastChange(page.getByRole('region', { name: 'Summary' }));
  });

  test('scrolled half-way, with both shades shown', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'data-pageinfo--cards');
    const region = page.getByRole('region', { name: 'Summary' });
    await region.evaluate((el) => el.scrollTo({ left: Math.round((el.scrollWidth - el.clientWidth) / 2) }));
    await expectFocusContrastChange(region);
  });
});
