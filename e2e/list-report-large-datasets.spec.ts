import { expect, test } from '@playwright/test';
import { expectPlayToPass, gotoStory } from './helpers/story';

// Large-dataset advice of the List Report Playground (#400, part 7).

const PLAYGROUND = 'floorplans-list-report--playground';

test('the large-dataset story passes, its links checked against the Storybook index', async ({ page }) => {
  await expectPlayToPass(page, 'floorplans-list-report--large-dataset');
});

test('the advice is there for 1,200 records and gone for 200', async ({ page }) => {
  await gotoStory(page, PLAYGROUND, 'dataset:1200');
  await expect(page.getByTestId('large-dataset-advice')).toBeVisible();
  await gotoStory(page, PLAYGROUND, 'dataset:200');
  await expect(page.getByRole('group', { name: 'Demo' })).toBeVisible();
  await expect(page.getByTestId('large-dataset-advice')).toHaveCount(0);
});

for (const [link, story] of [
  ['client-side', 'floorplans-list-report--client-side-pagination'],
  ['server-side', 'floorplans-list-report--server-side-pagination'],
] as const) {
  test(`the "${link}" link opens its story in the Storybook window`, async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'dataset:1200');
    await page.getByTestId('large-dataset-advice').getByRole('link', { name: link }).click();
    await expect(page).toHaveURL(new RegExp(`\\?path=/story/${story}`));
  });
}

test('the dataset control offers 5,000 and 10,000 records, and the advice follows the control', async ({ page }) => {
  await page.goto(`/?path=/story/${PLAYGROUND}`);
  const control = page.locator('#control-dataset');
  await expect(control.locator('option').filter({ hasText: /^\d+$/ })).toHaveText(['0', '3', '200', '1200', '5000', '10000']);
  const advice = page.frameLocator('#storybook-preview-iframe').getByTestId('large-dataset-advice');
  await expect(advice).toHaveCount(0);
  await control.selectOption({ label: '5000' });
  await expect(advice).toBeVisible({ timeout: 30_000 });
});

test('the Docs page of the List Report shows the "Large datasets" note with its three links', async ({ page }) => {
  await page.goto('/iframe.html?id=floorplans-list-report--docs&viewMode=docs');
  const heading = page.getByRole('heading', { name: 'Large datasets' });
  await expect(heading).toBeVisible({ timeout: 30_000 });
  const note = heading.locator('xpath=following-sibling::*[1]');
  await expect(note).toContainText('Above 200 rows the plain table renders every row');
  await expect(note.getByRole('link')).toHaveText(['client-side', 'server-side', 'virtualized table of Formrail Pro']);
});
