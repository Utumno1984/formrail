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
