import { expect, test, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #1212: the focus is back on the trigger in the task that removes the list. Real keys, sent without waiting for the
// page in between, because what is lost is a key pressed while the focus is on `body`.
const trigger = (page: Page) => page.locator('[role="combobox"]').first();
const listbox = (page: Page) => page.getByRole('listbox');
const option = (page: Page, name: string) => page.getByRole('option', { name });
const backToBack = async (page: Page, ...keys: string[]) => {
  await Promise.all(keys.map((key) => page.keyboard.press(key)));
};

test('Escape, then ArrowDown at once: the list opens again, every time @engines', async ({ page }) => {
  await gotoStory(page, 'forms-select--manual');
  await trigger(page).focus();
  await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 20; i++) {
    await expect(option(page, 'Italy'), `round ${i}`).toBeFocused();
    await backToBack(page, 'Escape', 'ArrowDown');
  }
  await expect(option(page, 'Italy')).toBeFocused();
});

test('Enter picks and leaves the list closed; Enter, then ArrowDown at once opens it on the pick @engines', async ({ page }) => {
  await gotoStory(page, 'forms-select--manual');
  await trigger(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(option(page, 'Italy')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trigger(page)).toHaveText('Italy');
  await expect(trigger(page)).toBeFocused();
  // Two frames: an activation of the trigger by the same key would have opened the list by now.
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect(listbox(page)).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await expect(option(page, 'Italy')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(option(page, 'France')).toBeFocused();
  await backToBack(page, 'Enter', 'ArrowDown');
  await expect(option(page, 'France')).toBeFocused();
  await expect(option(page, 'France')).toHaveAttribute('aria-selected', 'true');
});

for (const [where, story] of [
  ['a page', 'forms-select--manual'],
  ['a Dialog', 'forms-select--inside-dialog'],
] as const) {
  test(`a press outside the list, in ${where}: the focus ends on the trigger @engines`, async ({ page }) => {
    await gotoStory(page, story);
    // The play function of the Dialog story can end with the list open.
    if (await listbox(page).count()) await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    await expect(listbox(page)).toBeVisible();
    const dialog = page.locator('[role="dialog"]');
    const box = (await dialog.count()) ? (await dialog.boundingBox())! : { x: 0, y: 0, width: 1000, height: 700 };
    await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12);
    await expect(listbox(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });
}
