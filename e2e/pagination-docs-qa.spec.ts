import { expect, test } from '@playwright/test';

// #400 part 1: every public prop of Pagination, the new `hasNextPage` included, is listed in the Docs props table.
test('the Pagination docs props table lists hasNextPage', async ({ page }) => {
  await page.goto('/iframe.html?id=navigation-pagination--docs&viewMode=docs');
  const names = page.locator('table.docblock-argstable').first().locator('tbody tr > td:first-child');
  await expect(names.filter({ hasText: 'pageCount' })).toHaveCount(1, { timeout: 60_000 });
  await expect(names.filter({ hasText: 'hasNextPage' })).toHaveCount(1);
  const row = page.locator('table.docblock-argstable').first().locator('tbody tr', { has: page.locator('td:first-child', { hasText: 'hasNextPage' }) });
  await expect(row).toContainText('Whether a page after the current one exists');
  await expect(row).toContainText('boolean');
  await expect(row.locator('td').nth(2)).toHaveText('false');
});
