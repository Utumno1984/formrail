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
