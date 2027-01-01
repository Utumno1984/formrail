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

/** Two painted frames: enough for a line that does not wait for the end of a press to be split again. */
const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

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

  test('the button of the menu goes away and only the primary is left: the focus is on the bar @engines', async ({ page }) => {
    await gotoStory(page, 'internal-actionbarfixture--changing');
    await button(page, 'More actions').focus();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-actions', { detail: [{ id: 'publish', label: 'Publish', emphasis: 'primary' }] })));
    await expect(bar(page).getByRole('button')).toHaveText(['Publish']);
    await expect(bar(page)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(button(page, 'Publish')).toBeFocused();
    await expect(bar(page)).not.toHaveAttribute('tabindex');
  });

  test('a menu open while the line grows stays open, with the focus; closed, the focus goes to the line @engines', async ({ page }) => {
    await gotoStory(page, `${ID}playground`, 'withDanger:!false');
    await resize(page, 260);
    // The second opening like the first.
    for (let opening = 0; opening < 2; opening += 1) {
      await button(page, 'More actions').focus();
      await page.keyboard.press('Enter');
      const item = page.getByRole('menuitem', { name: 'Duplicate' });
      await expect(item).toBeFocused();
      await resize(page, 640);
      await expect(item).toBeFocused();
      expect(await names(page)).toEqual(['More actions', 'Save']);
      await page.keyboard.press('Escape');
      await expect(button(page, 'Archive')).toBeFocused();
      expect(await names(page)).toEqual(['Duplicate', 'Export', 'Archive', 'Save']);
      await resize(page, 260);
    }
  });

  test('the screen gets narrower while the menu is open: the menu stays on it, and the page does not scroll sideways @engines', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await gotoStory(page, `${ID}playground`, 'containerWidth:640');
    await button(page, 'More actions').focus();
    await page.keyboard.press('Enter');
    const item = page.getByRole('menuitem', { name: 'Delete…' });
    await page.setViewportSize({ width: 220, height: 700 });
    await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
    await expect(item).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(button(page, 'More actions')).toBeFocused();
    // The focus is back before the next frame, in which the bar takes the new width.
    await expect.poll(() => names(page)).toEqual(['More actions']);
  });
});

test.describe('ActionBar: the actions change while the menu is open', () => {
  const all = ['Duplicate', 'Export', 'Archive', 'Publish', 'Share'];
  const change = (page: Page, labels: string[], primary?: string) =>
    page.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent('fixture-actions', { detail })),
      labels.map((label) => ({ id: label.toLowerCase(), label, emphasis: label === primary ? 'primary' : undefined })),
    );
  const items = (page: Page) => page.getByRole('menuitem').filter({ hasText: /./ }).allTextContents();

  // Below 768px the menu is a panel, with a focus trap.
  for (const width of [1280, 600]) {
    test(`added, taken away, primary: the focus is never lost and nothing runs (${width}px) @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, 'internal-actionbarfixture--changing');
      const line = () => page.locator('[role="toolbar"] button').allTextContents();
      for (let opening = 0; opening < 2; opening += 1) {
        await expect.poll(line).toEqual(['Duplicate', 'Export', 'More actions']);
        await button(page, 'More actions').focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeFocused();
        await page.keyboard.press('ArrowDown');
        const publish = page.getByRole('menuitem', { name: 'Publish' });
        await change(page, ['New', ...all]);
        await expect.poll(() => items(page)).toEqual(['New', 'Archive', 'Publish', 'Share']);
        await expect(publish).toBeFocused();
        await change(page, all.slice(2), 'Publish');
        await expect.poll(line).toEqual(['More actions']);
        await expect(publish).toBeFocused();
        await change(page, all, 'Duplicate');
        await expect.poll(line).toEqual(['Duplicate', 'Export', 'More actions']);
        await expect(publish).toBeFocused();
        await change(page, ['Duplicate', 'Export', 'Archive', 'Share']);
        await expect(publish).toHaveCount(0);
        await expect(page.getByRole('menu').locator(':focus').or(page.locator('[role="menu"]:focus'))).toHaveCount(1);
        await change(page, all, 'Duplicate');
        await page.keyboard.press('Escape');
        await expect(button(page, 'More actions')).toBeFocused();
        await expect.poll(line).toEqual(['Export', 'More actions', 'Duplicate']);
        await change(page, all);
      }
      // Nothing left for the menu.
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menu')).toBeVisible();
      await change(page, all.slice(0, 2));
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(button(page, 'Export')).toBeFocused();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    test(`a dialog opened from the menu of a bar that got wider gives the focus back to the bar (${width}px) @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, 'internal-actionbarfixture--changing');
      await button(page, 'More actions').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeFocused();
      await page.getByTestId('container').evaluate((el) => (el.style.width = '560px'));
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.locator('[role="toolbar"] button')).toHaveText(all);
      await page.keyboard.press('Escape');
      await expect(button(page, 'Duplicate')).toBeFocused();
    });

    test(`the focus given back by a dialog never goes to the primary by itself (${width}px) @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, 'internal-actionbarfixture--changing');
      const line = page.locator('[role="toolbar"] button');
      const dialog = page.getByRole('dialog');
      await change(page, all, 'Publish');
      await expect(line).toHaveText(['Duplicate', 'More actions', 'Publish']);
      // The primary is the Tab stop, the menu is opened by a press, the bar gets wider.
      await button(page, 'Publish').focus();
      await button(page, 'More actions').click();
      await page.getByRole('menuitem', { name: 'Archive' }).click();
      await expect(dialog).toBeVisible();
      await page.getByTestId('container').evaluate((el) => (el.style.width = '560px'));
      await expect(line).toHaveText(['Duplicate', 'Export', 'Archive', 'Share', 'Publish']);
      await page.keyboard.press('Escape');
      await expect(button(page, 'Share')).toBeFocused();
      // Only the primary is left.
      await page.getByTestId('container').evaluate((el) => (el.style.width = '330px'));
      await expect(line).toHaveText(['Duplicate', 'More actions', 'Publish']);
      await button(page, 'More actions').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Export' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeVisible();
      await change(page, ['Publish'], 'Publish');
      await expect(line).toHaveText(['Publish']);
      await page.keyboard.press('Escape');
      await expect(bar(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(dialog).toHaveCount(0);
      await page.keyboard.press('ArrowRight');
      await expect(button(page, 'Publish')).toBeFocused();
      await expect(bar(page)).not.toHaveAttribute('tabindex');
    });
  }

  // The room changes with the menu open, then a press on a button that the new split moves, or takes off the line.
  const cases = {
    wider: { from: 330, to: 560, name: 'Publish', focus: 'Publish', before: ['Duplicate', 'More actions', 'Publish'], after: ['Duplicate', 'Export', 'Archive', 'Share', 'Publish'] },
    narrower: { from: 400, to: 330, name: 'Export', focus: 'More actions', before: ['Duplicate', 'Export', 'More actions', 'Publish'], after: ['Duplicate', 'More actions', 'Publish'] },
  };
  const press = async (page: Page, { from, to, name, focus, before, after }: typeof cases.wider, how: (x: number, y: number) => Promise<void>) => {
    await page.setViewportSize({ width: 1280, height: 700 });
    await gotoStory(page, 'internal-actionbarfixture--changing');
    const line = page.locator('[role="toolbar"] button');
    await change(page, all, 'Publish');
    await resize(page, from);
    await expect(line).toHaveText(before);
    await button(page, 'More actions').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await resize(page, to);
    await expect(line).toHaveText(before);
    const box = (await button(page, name).boundingBox())!;
    await how(box.x + box.width / 2, box.y + box.height / 2);
    // Its action, not the one of the button that takes its place.
    await expect(page.getByRole('dialog', { name: `Are you sure? (${name.toLowerCase()})` })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(line).toHaveText(after);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(button(page, focus)).toBeFocused();
  };

  for (const [name, values] of Object.entries(cases)) {
    // How long the button of the mouse is down: a click takes some frames.
    for (const delay of [0, 60, 200]) {
      test(`the bar gets ${name}, then a press of ${delay}ms on the line: the menu closes and the action runs @engines`, async ({ page }) => {
        await press(page, values, (x, y) => page.mouse.click(x, y, { delay }));
      });
    }
  }

  test.describe('under a finger', () => {
    test.use({ hasTouch: true });
    test('the bar gets wider, then a tap on the line: the menu closes and the action runs', async ({ page }) => {
      const cdp = await page.context().newCDPSession(page);
      await press(page, cases.wider, async (x, y) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await frames(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      });
    });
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
