import { test, type Locator, type Page } from '@playwright/test';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { gotoStory } from '../helpers/story';

// #879: the focus line of the PageInfo cards scroller, checked on the pixels (WCAG 1.4.11): the line goes all around
// the region, nothing (a card, an icon, an edge shade, the scrollbar) covers a side of it, and nothing else changes on
// focus. The root draws the line (its `::after`, above the row), so it is the owner. Here, in the `visual` job, because
// the pixel check needs the pinned rendering; the geometry of the same line is in e2e/page-info.spec.ts.

const region = (page: Page): Locator => page.getByRole('region', { name: 'Summary' });

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 375, height: 667 });
  await gotoStory(page, 'data-pageinfo--cards');
}

async function check(page: Page): Promise<void> {
  await expectFocusContrastChange(region(page), { owner: page.getByTestId('page-info') });
}

test.describe('PageInfo: focus line of the cards scroller, on the pixels', () => {
  test('at the start, with the end shade shown', async ({ page }) => {
    await open(page);
    await check(page);
  });

  test('scrolled half-way, with both shades shown', async ({ page }) => {
    await open(page);
    await region(page).evaluate((el) => el.scrollTo({ left: Math.round((el.scrollWidth - el.clientWidth) / 2) }));
    await check(page);
  });

  test('scrolled to the end, with the start shade shown', async ({ page }) => {
    await open(page);
    await region(page).evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await check(page);
  });

  test('scrolled so that the icon of a card is under the start side of the line', async ({ page }) => {
    await open(page);
    await region(page).evaluate((el) => {
      const icon = el.querySelectorAll('svg')[1]!.getBoundingClientRect();
      el.scrollTo({ left: el.scrollLeft + icon.left - el.getBoundingClientRect().left - 1 });
    });
    await check(page);
  });
});
