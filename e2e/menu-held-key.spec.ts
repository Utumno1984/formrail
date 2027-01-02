import { expect, test, type Page } from '@playwright/test';
import { gotoStory, waitForPlayEnd } from './helpers/story';

// A key held down on a menu (ticket #1259): a first `keydown`, then its repeats, each on whatever has the focus by then.

const ACTION_BAR = 'primitives-actionbar--menu-open';
const HEADER_ACTIONS = 'floorplans-object-page-header-actions--playground';
const PANEL = 'overlays-menu--bottom-panel';
const LINKS = 'overlays-menu--navigation-items';
const DIALOG = 'overlays-menu--opens-a-dialog';

const items = (page: Page) => page.getByRole('menuitem');
const runs = (page: Page) => page.evaluate(() => (window as unknown as { __runs: string[] }).__runs);

/** Opens the story with its menu closed and the focus on its trigger, and records the items that are activated. */
async function open(page: Page, story: string, button: RegExp) {
  await page.addInitScript(() => {
    const log: string[] = ((window as unknown as { __runs: string[] }).__runs = []);
    window.addEventListener('click', (event) => {
      const item = (event.target as Element).closest('[role=menuitem]');
      if (item) log.push(item.textContent!.trim());
    }, true);
  });
  await gotoStory(page, story);
  await waitForPlayEnd(page);
  if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  const trigger = page.getByRole('button', { name: button }).first();
  await trigger.focus();
  await page.evaluate(() => void ((window as unknown as { __runs: string[] }).__runs.length = 0));
  return trigger;
}

/** The next frames: a repeat comes after the focus has moved, as from a keyboard. */
const frames = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function hold(page: Page, key: string) {
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.down(key);
    await frames(page);
  }
}

for (const key of ['Enter', 'Space']) {
  for (const [name, story] of [['an ActionBar', ACTION_BAR], ['the header of an Object Page', HEADER_ACTIONS]] as const) {
    test(`${key} held down on "⋯" of ${name} opens the menu and runs nothing; a second press runs the item @engines`, async ({ page }) => {
      await open(page, story, /^More actions/);
      await hold(page, key);
      await expect(items(page).first()).toBeFocused();
      expect(await runs(page)).toEqual([]);
      await page.keyboard.up(key);
      await expect(items(page).first()).toBeFocused();
      await page.keyboard.press(key);
      expect(await runs(page)).toHaveLength(1);
    });
  }

  for (const index of [0, 1]) {
    test(`${key} held down on item ${index + 1} runs it once and leaves the menu closed @engines`, async ({ page }) => {
      const trigger = await open(page, ACTION_BAR, /^More actions/);
      await page.keyboard.press('ArrowDown');
      await expect(items(page).first()).toBeFocused();
      if (index) await page.keyboard.press('ArrowDown');
      await expect(items(page).nth(index)).toBeFocused();
      const name = (await items(page).nth(index).textContent())!.trim();
      await hold(page, key);
      await page.keyboard.up(key);
      await expect(trigger).toBeFocused();
      await expect(page.getByRole('menu')).toHaveCount(0);
      expect(await runs(page)).toEqual([name]);
      await page.keyboard.press(key);
      await expect(items(page).first()).toBeFocused();
    });
  }

  test(`${key} held down on the item that opens a dialog does not press the button focused in it @engines`, async ({ page }) => {
    await open(page, DIALOG, /^More actions/);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(items(page).nth(1)).toBeFocused();
    await hold(page, key);
    await page.keyboard.up(key);
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator(':focus')).toHaveRole('button');
    await frames(page);
    await expect(dialog).toBeVisible();
    await page.keyboard.press(key);
    await expect(dialog).toHaveCount(0);
  });
}

test('the panel at the bottom: Enter held down opens it and runs nothing, held on an item runs it once @engines', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  const trigger = await open(page, PANEL, /^More actions/);
  await hold(page, 'Enter');
  await expect(page.getByRole('menu')).toHaveAttribute('data-presentation', 'sheet');
  expect(await runs(page)).toEqual([]);
  await page.keyboard.up('Enter');
  await hold(page, 'Enter');
  await page.keyboard.up('Enter');
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await runs(page)).toEqual(['Rename']);
});

test('a link item: Enter held down navigates once @engines', async ({ page }) => {
  const trigger = await open(page, LINKS, /^Switch workspace/);
  await page.keyboard.press('ArrowDown');
  await expect(items(page).first()).toBeFocused();
  await hold(page, 'Enter');
  await page.keyboard.up('Enter');
  await expect(trigger).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(await runs(page)).toEqual(['Overview']);
});
