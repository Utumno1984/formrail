import { expect, test, type Page } from '@playwright/test';
import { gotoStory, waitForPlayEnd } from './helpers/story';

// #1212: the focus is back on the trigger in the task that removes the list. Real keys, sent without waiting for the
// page in between, because what is lost is a key pressed while the focus is on `body`.
const trigger = (page: Page) => page.locator('[role="combobox"]').first();
const listbox = (page: Page) => page.getByRole('listbox');
const option = (page: Page, name: string) => page.getByRole('option', { name });
const backToBack = async (page: Page, ...keys: string[]) => {
  await Promise.all(keys.map((key) => page.keyboard.press(key)));
};
/** A press outside the open list. Radix listens for it only from a timer of 0 ms after the opening: a press that comes
 *  sooner, as a script can send, leaves the list open. Two frames and a timer let that one run first. */
const pressOutside = async (page: Page, x: number, y: number) => {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))));
  await page.mouse.click(x, y);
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
    await pressOutside(page, box.x + box.width - 12, box.y + box.height - 12);
    await expect(listbox(page)).toHaveCount(0);
    await expect(trigger(page)).toBeFocused();
  });
}

for (const [where, story] of [
  ['a Dialog', 'forms-select--inside-dialog'],
  ['a Sheet', 'forms-select--inside-sheet'],
] as const) {
  test(`Escape or Enter, then ArrowDown at once, in ${where}: no key is lost to its focus trap @engines`, async ({ page }) => {
    await gotoStory(page, story);
    await waitForPlayEnd(page);
    if (await listbox(page).count()) await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
    await trigger(page).focus();
    await page.keyboard.press('ArrowDown');
    for (const key of ['Escape', 'Enter', 'Escape', 'Enter', 'Escape', 'Enter']) {
      await expect(listbox(page).locator('[role="option"]:focus')).toHaveCount(1);
      await backToBack(page, key, 'ArrowDown');
    }
    await expect(listbox(page).locator('[role="option"]:focus')).toHaveCount(1);
  });
}

const FIXTURE = 'internal-selectfocusreturnfixture--manual';
const country = (page: Page) => page.getByRole('combobox', { name: 'Country' });
const openCountry = async (page: Page) => {
  await country(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(option(page, 'Italy')).toBeFocused();
};

for (const [what, target] of [
  ['a button', (page: Page) => page.getByRole('button', { name: 'Next' })],
  ['an input', (page: Page) => page.getByRole('textbox', { name: 'Note' })],
  ['another Select', (page: Page) => page.getByRole('combobox', { name: 'Category' })],
  ['the trigger', country],
  ['empty space', null],
] as const) {
  test(`a press on ${what} closes the list: the trigger gets one onFocus and no onBlur @engines`, async ({ page }) => {
    await gotoStory(page, FIXTURE);
    // Measured closed: the open list hides the rest of the page from the queries by role.
    const box = target ? (await target(page).boundingBox())! : { x: 700, y: 500, width: 0, height: 0 };
    await openCountry(page);
    const events = page.locator('output[aria-label="Country events"]');
    await expect(events).toHaveText('focus blur');
    await pressOutside(page, box.x + box.width / 2, box.y + box.height / 2);
    await expect(listbox(page)).toHaveCount(0);
    await expect(country(page)).toBeFocused();
    await expect(events).toHaveText('focus blur focus');
  });
}

test('a press outside says nothing about the next closing: Escape, then ArrowDown at once still opens the list @engines', async ({ page }) => {
  await gotoStory(page, FIXTURE);
  for (let i = 0; i < 5; i++) {
    await openCountry(page);
    await pressOutside(page, 700, 500);
    await expect(country(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(option(page, 'Italy'), `round ${i}`).toBeFocused();
    await backToBack(page, 'Escape', 'ArrowDown');
    await expect(option(page, 'Italy'), `round ${i}`).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(listbox(page)).toHaveCount(0);
  }
});

for (const [how, close] of [
  ['a press outside', (page: Page) => pressOutside(page, 700, 500)],
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
] as const) {
  test(`the page scrolled while the list is open, then ${how}: the focus is back and the page does not move @engines`, async ({ page }) => {
    await gotoStory(page, FIXTURE);
    await openCountry(page);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(900);
    await close(page);
    await expect(listbox(page)).toHaveCount(0);
    await expect(country(page)).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(900);
  });
}

for (const [how, close] of [
  ['Escape', (page: Page) => page.keyboard.press('Escape')],
  ['a pick', (page: Page) => option(page, 'France').click()],
  ['a press outside', (page: Page) => pressOutside(page, 700, 500)],
] as const) {
  test(`closed by ${how}, left with a press on empty space and opened again: the trigger gets no onFocus and no onBlur @engines`, async ({ page }) => {
    await gotoStory(page, FIXTURE);
    await country(page).click();
    await expect(option(page, 'Italy')).toBeFocused();
    await close(page);
    await expect(listbox(page)).toHaveCount(0);
    await expect(country(page)).toBeFocused();
    await page.mouse.click(700, 500);
    await expect(country(page)).not.toBeFocused();
    const events = page.locator('output[aria-label="Country events"]');
    await expect(events).toHaveText(/blur$/);
    const before = (await events.textContent())!;
    await country(page).click();
    await expect(listbox(page).locator('[role="option"]:focus')).toHaveCount(1);
    await expect(events).toHaveText(before);
  });
}

test('a consumer that moves the focus from an effect on the new value keeps it there @engines', async ({ page }) => {
  await gotoStory(page, FIXTURE);
  await page.getByRole('combobox', { name: 'Category' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(option(page, 'Goods')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(listbox(page)).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Category' })).toHaveText('Goods');
  // Past every return of the focus still pending (a timer of 0 ms).
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect(page.getByRole('textbox', { name: 'Note' })).toBeFocused();
});
