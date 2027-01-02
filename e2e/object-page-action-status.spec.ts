import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #1185, part 3: `actionStatus` on the actions given as data. What only a browser can tell: nothing changes place or
// size with the status, in the header and in the open menu.
const FIXTURE = 'internal-objectpageheaderfixtures--action-statuses';
const STATUSES = ['idle', 'pending', 'success', 'error', 'partial'] as const;

const setStatus = (page: Page, status: (typeof STATUSES)[number]) =>
  page.evaluate(async (detail) => {
    window.dispatchEvent(new CustomEvent('rop-status', { detail }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, status);
const more = (page: Page) => page.getByRole('button', { name: /^More actions, \d$/ });
const item = (page: Page, name: string) => page.getByRole('menuitem', { name });
const runs = (page: Page) => page.getByTestId('runs');
/** The name and the box of every element that matches. */
const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [el.getAttribute('aria-label') ?? el.textContent, ...[x, y, width, height].map((value) => Math.round(value * 2) / 2)].join(' ');
    }),
  );

for (const [width, height] of [[320, 667], [375, 667], [412, 830], [667, 375], [768, 1024], [1280, 800]] as const) {
  test(`the header is the same in every status, in both forms: the same actions in view, no box changes (${width}x${height}) @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoStory(page, FIXTURE);
    for (const top of [0, 1_000_000]) {
      await page.locator('[data-object-page-scroller]').evaluate((el, y) => (el.scrollTop = y), top);
      await setStatus(page, 'idle');
      await settleMotion(page);
      const selector = '.rop-op-header, [role="toolbar"] > button';
      const rest = await boxes(page, selector);
      expect(rest.length).toBeGreaterThanOrEqual(3);
      for (const status of STATUSES) {
        await setStatus(page, status);
        expect(await boxes(page, selector), `scrolled to ${top}, ${status}`).toEqual(rest);
      }
    }
  });
}

for (const width of [375, 768]) {
  test(`the open menu follows the status: no box changes, the focus stays, pending runs nothing (${width}px) @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoStory(page, FIXTURE);
    await more(page).click();
    await settleMotion(page);
    await item(page, 'Export').focus();
    const rest = await boxes(page, '[role="menu"], [role="menuitem"]');
    for (const status of STATUSES) {
      await setStatus(page, status);
      expect(await boxes(page, '[role="menu"], [role="menuitem"]'), status).toEqual(rest);
      await expect(item(page, 'Export')).toBeFocused();
      // No icon of its own: the shape is at its start, the bin stays at its end.
      await expect(item(page, 'Delete').locator('svg')).toHaveCount(2);
      for (const svg of await item(page, 'Delete').locator('svg').all()) await expect(svg).toBeVisible();
    }
    await setStatus(page, 'pending');
    await expectNoA11yViolations(page);
    // `force`: Playwright waits for an `aria-disabled` item to be enabled.
    await item(page, 'Export').click({ force: true });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(item(page, 'Export')).toBeFocused();
    await expect(runs(page)).toHaveText('');
    await setStatus(page, 'error');
    await item(page, 'Export').click();
    await expect(runs(page)).toHaveText('Export');
    await expect(more(page)).toBeFocused();
  });
}

test('a press that starts on the shape of an item runs it, though the shape changes before the release @engines', async ({ page }) => {
  await gotoStory(page, FIXTURE);
  await setStatus(page, 'success');
  await more(page).click();
  await settleMotion(page);
  const shape = (await item(page, 'Export').locator('svg').boundingBox())!;
  // On the stroke of the check.
  await page.mouse.move(shape.x + (shape.width * 11) / 24, shape.y + (shape.height * 15.5) / 24);
  await page.mouse.down();
  await setStatus(page, 'idle');
  await page.mouse.up();
  await expect(runs(page)).toHaveText('Export');
});

test('Enter held down on "⋯" opens the menu and runs nothing; a new press runs the item @engines', async ({ page }) => {
  await gotoStory(page, FIXTURE);
  await more(page).focus();
  await page.keyboard.down('Enter');
  await expect(page.getByRole('menuitem').first()).toBeFocused();
  for (let i = 0; i < 3; i += 1) await page.keyboard.down('Enter');
  await expect(runs(page)).toHaveText('');
  await page.keyboard.up('Enter');
  await page.keyboard.press('Enter');
  await expect(runs(page)).toHaveText(/^\w+$/);
});

test('the play function of the story with an asynchronous action passes; axe is clean', async ({ page }) => {
  await expectPlayToPass(page, 'floorplans-object-page-header-actions--async-action');
  await expectNoA11yViolations(page);
});
