import { expect, type Locator, type Page } from '@playwright/test';

/** The count under the table: there only while a pill or the search narrows the list and nothing is selected. */
export const resultCount = (page: Page): Locator => page.locator('[data-rop-count]');

/** Searches the list and waits for the count to be there, at rest (its tone fades in when it appears). */
export async function searchList(page: Page, text: string): Promise<void> {
  const box = page.getByRole('searchbox', { name: 'Search' });
  await box.fill(text);
  await box.press('Enter');
  await expect(resultCount(page)).toHaveCount(1);
  await expect(resultCount(page)).not.toHaveAttribute('data-changed');
}

/** The button of a narrow report that opens the panel of the pills. */
export const filtersButton = (page: Page): Locator => page.getByRole('button', { name: /^Filters( \(\d+\))?$/ });

/** Picks a pill: in the row above the table, or in the panel of a narrow report. */
export async function pickPill(page: Page, name: string | RegExp): Promise<void> {
  await expect(page.getByRole('searchbox').or(filtersButton(page)).first()).toBeVisible();
  if (!(await filtersButton(page).isVisible())) {
    await page.getByRole('radio', { name }).click();
    return;
  }
  await filtersButton(page).click();
  const panel = page.getByRole('dialog', { name: 'Filters' });
  await panel.getByRole('radio', { name }).click();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
}

/**
 * Index of the first of `links` that a click leaves where it is: below the `scroll-padding-top` of `scroller` (the band of
 * the sticky header, read from the DOM) and 10px clear of its bottom. Playwright scrolls a link inside the band before
 * clicking it, which moves the position a restore test has already read. -1 when no link qualifies.
 */
export async function restingLinkIndex(scroller: Locator, links: Locator): Promise<number> {
  const area = await scroller.evaluate((el) => {
    const { y, height } = el.getBoundingClientRect();
    return { y, height, padding: getComputedStyle(el).scrollPaddingTop };
  });
  // `auto` or a percentage would read as NaN (no link found) or as a wrong number of pixels.
  expect(area.padding, 'scroll-padding-top of the scroll area').toMatch(/^\d+(\.\d+)?px$/);
  return links.evaluateAll(
    (els, a) =>
      els.findIndex((el) => {
        const r = el.getBoundingClientRect();
        return r.top >= a.y + parseFloat(a.padding) && r.bottom <= a.y + a.height - 10;
      }),
    area,
  );
}
