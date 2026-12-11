import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { settle } from './helpers/motion';
import { expectPlayToPass, gotoStory } from './helpers/story';

const ID = 'primitives-actionbar--';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Record actions' });
const button = (page: Page, name: string) => bar(page).getByRole('button', { name, exact: true });
const names = (page: Page) => bar(page).getByRole('button').allTextContents();
const active = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? '');

/** Sets the width of the container and reads the bar right after the first frame that has it is painted. */
const resize = (page: Page, width: number) =>
  page.getByTestId('container').evaluate(
    (el, px) =>
      new Promise<{ overflow: number; height: number }>((resolve) => {
        el.style.width = `${px}px`;
        requestAnimationFrame(() =>
          setTimeout(() => {
            const toolbar = el.querySelector('[role="toolbar"]')!;
            resolve({ overflow: toolbar.scrollWidth - toolbar.clientWidth, height: toolbar.getBoundingClientRect().height });
          }),
        );
      }),
    width,
  );

test.describe('Primitives/ActionBar', () => {
  test('the Playground play function passes; axe is clean, with the menu open too', async ({ page }) => {
    await expectPlayToPass(page, `${ID}playground`);
    await expectNoA11yViolations(page);
    await expectPlayToPass(page, `${ID}menu-open`);
    await expectNoA11yViolations(page);
  });

  test('from 1280px to 320px: one line of the same height, inside its container, with the primary on it', async ({ page }) => {
    const heights = new Set<number>();
    const counts: number[] = [];
    for (const width of [1280, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, `${ID}rest`);
      await expect(button(page, 'Save')).toBeVisible();
      const box = await bar(page).evaluate((el) => ({ overflow: el.scrollWidth - el.clientWidth, height: el.getBoundingClientRect().height }));
      expect(box.overflow).toBeLessThanOrEqual(0);
      heights.add(box.height);
      counts.push((await names(page)).length);
    }
    expect([...heights]).toEqual([36]);
    expect(counts).toEqual([5, 5, 3, 2]);
  });

  test('the actions leave the line one by one, the primary last, and no painted frame overflows', async ({ page }) => {
    await gotoStory(page, `${ID}rest`);
    const seen: string[][] = [];
    for (let width = 700; width >= 150; width -= 25) {
      const { overflow, height } = await resize(page, width);
      expect(overflow, `${width}px`).toBeLessThanOrEqual(0);
      expect(height).toBe(36);
      const now = await names(page);
      if (now.join() !== seen.at(-1)?.join()) seen.push(now);
    }
    expect(seen).toEqual([
      ['Duplicate', 'Export', 'Archive', 'More actions', 'Save'],
      ['Duplicate', 'Export', 'More actions', 'Save'],
      ['Duplicate', 'More actions', 'Save'],
      ['More actions', 'Save'],
      ['More actions'],
    ]);
    await resize(page, 700);
    expect(await names(page)).toEqual(seen[0]);
  });

  test('in the menu a destructive action comes last, after a separator; an unavailable one explains itself', async ({ page }) => {
    await expectPlayToPass(page, `${ID}menu-open`);
    const items = page.getByRole('menu').locator('> *');
    expect(await items.evaluateAll((els) => els.map((el) => el.getAttribute('role')))).toEqual(['menuitem', 'menuitem', 'menuitem', 'separator', 'menuitem']);
    await expect(items.last()).toHaveText('Delete…');
    await expect(page.getByRole('menuitem', { name: 'Archive' })).toHaveAccessibleDescription('Only the owner of the record can do this');
  });

  test('keyboard: one Tab stop, the arrow keys, Home and End; the focus comes back from the menu', async ({ page }) => {
    await gotoStory(page, `${ID}rest`);
    await page.keyboard.press('Tab');
    expect(await active(page)).toBe('Duplicate');
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toBe('Export');
    await page.keyboard.press('End');
    expect(await active(page)).toBe('Save');
    await page.keyboard.press('ArrowRight');
    expect(await active(page)).toBe('Duplicate');
    await page.keyboard.press('ArrowLeft');
    expect(await active(page)).toBe('Save');
    await page.keyboard.press('ArrowLeft');
    expect(await active(page)).toBe('More actions');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Delete…' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(button(page, 'More actions')).toBeFocused();
    await page.keyboard.press('Home');
    expect(await active(page)).toBe('Duplicate');
    await page.keyboard.press('Tab');
    await expect(bar(page).locator(':focus')).toHaveCount(0);
    await page.keyboard.press('Shift+Tab');
    expect(await active(page)).toBe('Duplicate');
  });

  test('RTL: the primary is at the inline end, the button of the menu before it, and the arrow keys follow the direction', async ({ page }) => {
    await gotoStory(page, `${ID}rest`);
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    const [first, more, primary] = await Promise.all(['Duplicate', 'More actions', 'Save'].map(async (name) => (await button(page, name).boundingBox())!.x));
    expect(more!).toBeLessThan(first!);
    expect(primary!).toBeLessThan(more!);
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowLeft');
    expect(await active(page)).toBe('Export');
  });

  test('resizing never loses the focus: to the button of the menu, and back to the line', async ({ page }) => {
    await gotoStory(page, `${ID}playground`, 'withDanger:!false');
    await resize(page, 640);
    await button(page, 'Export').focus();
    await resize(page, 260);
    await expect(button(page, 'More actions')).toBeFocused();
    await resize(page, 640);
    await expect(button(page, 'More actions')).toHaveCount(0);
    await expect(button(page, 'Archive')).toBeFocused();
  });

  test('a menu open while the line grows: its focused action keeps the focus, on the line', async ({ page }) => {
    await gotoStory(page, `${ID}playground`);
    await resize(page, 260);
    await button(page, 'More actions').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
    await resize(page, 640);
    await expect(button(page, 'Duplicate')).toBeFocused();
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});

test.describe('Primitives/ActionBar under a finger', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType: _ignored, ...phone } = devices['Pixel 5'];
  test.use({ ...phone, viewport: { width: 375, height: 667 } });

  test('every button is at least 44px, the menu opens with a tap and an unavailable action does nothing', async ({ page }) => {
    await gotoStory(page, `${ID}playground`, 'disabledOn:archive');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'precondition').toBe(true);
    const all: Locator = bar(page).getByRole('button');
    for (const box of await all.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await button(page, 'More actions').tap();
    const archive = page.getByRole('menuitem', { name: 'Archive' });
    await expect(archive.getByText('Only the owner of the record can do this')).toBeVisible();
    // `force`, for an unavailable item, skips the wait for a still element too: the panel comes up from under the screen.
    await settle(page.getByRole('menu'));
    await archive.tap({ force: true });
    await expect(archive).toBeVisible();
  });
});
