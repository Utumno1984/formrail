import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { gotoStory } from './helpers/story';

// The row checkbox of the List Report table draws the markup of an unlabelled Checkbox without its hooks (#1112, part 6):
// a click, a tap and Space toggle it as before, and a click cancelled around it neither toggles nor reports.
const STORY = 'floorplans-list-report--selection-no-play';
const ROWS = makeRecords(200);

const rowBox = (page: Page, number: string): Locator => page.getByRole('checkbox', { name: `Select ${number}` });
const bar = (page: Page): Locator => page.getByRole('group', { name: 'Selection Records' });

test('a click cancelled by a listener around the box neither toggles nor selects; the next click selects', async ({ page }) => {
  await gotoStory(page, STORY);
  const first = rowBox(page, ROWS[0]!.code);
  await page.getByRole('table', { name: 'Records' }).evaluate((table) => {
    const cancel = (event: Event) => event.preventDefault();
    table.addEventListener('click', cancel);
    (window as unknown as { __uncancel: () => void }).__uncancel = () => table.removeEventListener('click', cancel);
  });
  await first.click();
  await expect(first).not.toBeChecked();
  await expect(bar(page)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __uncancel: () => void }).__uncancel());
  await first.click();
  await expect(first).toBeChecked();
  await expect(bar(page)).toContainText('1 selected');
  // And back: the tracker of the box was not left behind by the cancelled click.
  await first.click();
  await expect(first).not.toBeChecked();
  await expect(bar(page)).toHaveCount(0);
});

test('@touch a tap toggles the row checkbox and the selection, a second tap clears it', async ({ page }) => {
  await gotoStory(page, STORY);
  const second = rowBox(page, ROWS[1]!.code);
  await second.tap();
  await expect(second).toBeChecked();
  await expect(bar(page)).toContainText('1 selected');
  await second.tap();
  await expect(second).not.toBeChecked();
  await expect(bar(page)).toHaveCount(0);
});
