import { devices, expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { waitForOutsidePressArmed } from './helpers/overlay';
import { expectPlayToPass, gotoStory } from './helpers/story';

// A menu that opens as a panel at the bottom of the screen: `presentation` of MenuContent.

const MENU = 'overlays-menu--';
const menuOf = (page: Page) => page.getByRole('menu');
const item = (page: Page, name: string | RegExp) => page.getByRole('menuitem', { name });
// `includeHidden`: the page behind a panel is hidden.
const button = (page: Page, name: string) => page.getByRole('button', { name, includeHidden: true });
const trigger = (page: Page) => button(page, 'More actions');

/** Where an element is once nothing moves. */
async function rect(locator: Locator) {
  return locator.evaluate(async (el) => {
    await Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => undefined)));
    const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
    return { left, right, top, bottom, width, height };
  });
}

/** Opens the panel, and waits until it is at rest and takes a press outside it. */
async function open(page: Page, from: Locator = trigger(page)): Promise<Locator> {
  await from.tap();
  const panel = menuOf(page);
  await expect(panel).toHaveAttribute('data-presentation', 'sheet');
  await waitForOutsidePressArmed(page, panel);
  await rect(panel);
  return panel;
}

async function expectClosed(page: Page, focused: Locator = trigger(page)): Promise<void> {
  await expect(menuOf(page)).toHaveCount(0);
  await expect(focused).toBeFocused();
  expect(await page.evaluate(() => document.body.style.pointerEvents)).not.toBe('none');
}

/** A finger that goes down or up by `dy`. */
async function drag(page: Page, from: { x: number; y: number }, dy: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
  for (let step = 1; step <= 10; step++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + (dy * step) / 10 }] });
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const { defaultBrowserType: _ignored, ...phone } = devices['Pixel 5'];
const SCREEN = { width: 375, height: 667 };

test.describe('Menu panel on a phone', () => {
  test.use({ ...phone, viewport: SCREEN });

  test('as wide as the screen, as tall as its content, with rows for a finger; axe is clean', async ({ page }) => {
    await expectPlayToPass(page, `${MENU}bottom-panel`);
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'precondition').toBe(true);
    const panel = menuOf(page);
    await expect(panel).toHaveAttribute('data-presentation', 'sheet');
    await expect(panel).toHaveAccessibleName('Record actions');
    expect(await rect(panel)).toMatchObject({ left: 0, right: SCREEN.width, bottom: SCREEN.height });
    expect((await rect(panel)).height).toBeLessThan(SCREEN.height / 2 + 60);
    for (const name of ['Rename', /^Duplicate/, 'Delete…']) {
      const row = await rect(item(page, name));
      expect(row.height).toBeGreaterThanOrEqual(48);
      // The row with a reason too: the menu on a wide screen caps its width.
      expect(row.width).toBe(SCREEN.width - 8);
    }
    const close = await rect(item(page, 'Close'));
    expect(Math.min(close.width, close.height)).toBeGreaterThanOrEqual(44);
    expect(close.right).toBeGreaterThan(SCREEN.width - 20);
    await expect(page.getByText('Only its owner can duplicate a record')).toBeVisible();
    await expectNoA11yViolations(page);
  });

  for (const [how, close] of [
    ['its button', (page: Page) => item(page, 'Close').tap()],
    ['Escape', (page: Page) => page.keyboard.press('Escape')],
    ['an item', (page: Page) => item(page, 'Export').tap()],
    ['a tap outside, on a button that is behind it', async (page: Page) => {
      const { left, top } = await rect(button(page, 'Save'));
      await page.touchscreen.tap(left + 20, top + 20);
    }],
    ['a tap outside, where its trigger is', async (page: Page) => {
      const { left, top } = await rect(trigger(page));
      await page.touchscreen.tap(left + 20, top + 20);
    }],
  ] as const) {
    test(`ActionBar: ${how} closes it and the focus goes back, twice`, async ({ page }) => {
      await gotoStory(page, 'primitives-actionbar--playground');
      for (let time = 0; time < 2; time++) {
        await expect(await open(page)).toHaveAccessibleName('More actions');
        await close(page);
        await expectClosed(page);
      }
    });
  }

  for (const press of ['tap', 'click'] as const) {
    test(`a trigger that the panel covers: the ${press} that opens it chooses nothing, and the next one does`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await gotoStory(page, 'primitives-actionbar--playground');
      await page.addStyleTag({ content: '#storybook-root { position: fixed; inset: auto 0 0; }' });
      const { left, right, top, bottom } = await rect(trigger(page));
      const [x, y] = [(left + right) / 2, (top + bottom) / 2];
      if (press === 'tap') await page.touchscreen.tap(x, y);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await expect(menuOf(page)).toBeVisible();
        await page.mouse.up();
      }
      expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px!, py!)?.closest('[role="menu"]'), [x, y]), 'precondition').toBe(true);
      await page.waitForTimeout(100);
      await expect(menuOf(page)).toBeVisible();
      await item(page, 'Export').tap();
      await expectClosed(page);
    });
  }

  test('Breadcrumb: the hidden items are in a panel, and one of them can be followed', async ({ page }) => {
    await gotoStory(page, 'navigation-breadcrumb--shortened');
    const more = button(page, 'Show hidden path items');
    await expect(await open(page, more)).toHaveAccessibleName('Show hidden path items');
    expect((await rect(item(page, 'Northern region'))).height).toBeGreaterThanOrEqual(48);
    await expectNoA11yViolations(page);
    await item(page, 'Northern region').tap();
    await expectClosed(page, more);
  });

  test('taller than the screen: the items scroll under the title, and the page never does', async ({ page }) => {
    await expectPlayToPass(page, `${MENU}bottom-panel`, 'items:11');
    await page.keyboard.press('Escape');
    await page.addStyleTag({ content: 'body { min-height: 3000px }' });
    await page.evaluate(() => window.scrollTo(0, 20));
    const panel = await open(page);
    const before = { panel: await rect(panel), title: await rect(page.getByText('Record actions')), first: await rect(item(page, 'Rename')) };
    expect(before.panel.height).toBeLessThanOrEqual(SCREEN.height * 0.85 + 1);
    expect(before.panel.height).toBeGreaterThan(SCREEN.height * 0.8);
    await expectNoA11yViolations(page);
    // To the end, and beyond it: more than once, so that the second drag starts at the end.
    for (let time = 0; time < 3; time++) await drag(page, { x: 180, y: 600 }, -400);
    expect((await rect(item(page, 'Rename'))).top).toBeLessThan(before.first.top - 50);
    expect((await rect(item(page, 'Delete…'))).bottom).toBeLessThanOrEqual(SCREEN.height);
    expect(await rect(page.getByText('Record actions'))).toEqual(before.title);
    // On the title, and on what is behind the panel.
    await drag(page, { x: 100, y: before.title.top + 10 }, -80);
    await drag(page, { x: 300, y: 80 }, -60);
    await page.mouse.move(300, 60);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.scrollY)).toBe(20);
    // The keyboard brings the last item into view.
    await page.keyboard.press('Home');
    expect((await rect(item(page, 'Rename'))).top).toBeGreaterThanOrEqual(before.first.top - 1);
    await page.keyboard.press('Escape');
    await expect(menuOf(page)).toHaveCount(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(20);
  });

  test('an item that opens a Dialog: the Dialog has the focus, and gives it back to the trigger', async ({ page }) => {
    await gotoStory(page, `${MENU}opens-a-dialog`, 'presentation:auto');
    await open(page);
    await item(page, 'Delete…').tap();
    const dialog = page.getByRole('dialog', { name: 'Delete this record?' });
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await expect(menuOf(page)).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Cancel' }).tap();
    await expect(dialog).toHaveCount(0);
    await expectClosed(page);
  });

  test('inside a Sheet: above it, and Escape closes the panel alone', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectPlayToPass(page, `${MENU}inside-sheet`, 'presentation:auto');
    const sheet = page.getByRole('dialog', { name: 'Record', includeHidden: true });
    const inSheet = sheet.getByRole('button', { name: 'More actions', includeHidden: true });
    await open(page, inSheet);
    for (const target of [item(page, 'Rename'), item(page, 'Close')]) {
      expect(await target.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      })).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(menuOf(page)).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await expect(inSheet).toBeFocused();
    await open(page, inSheet);
    await page.touchscreen.tap(180, 30);
    await expect(menuOf(page)).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await expect(inSheet).toBeFocused();
  });

  test('RTL: the title at the right, the button that closes it at the left', async ({ page }) => {
    await gotoStory(page, `${MENU}rtl`, 'presentation:auto');
    await page.keyboard.press('Escape');
    const panel = await open(page);
    const title = await rect(panel.getByText('More actions'));
    const close = await rect(item(page, 'Close'));
    expect(title.right).toBeGreaterThan(SCREEN.width - 20);
    expect(close.left).toBeLessThan(20);
    expect(close.right).toBeLessThanOrEqual(title.left);
  });

  test('the safe area of the screen stays free below the panel, and below a bottom Sheet', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 34 } });
    await gotoStory(page, 'primitives-actionbar--playground');
    const panel = await open(page);
    expect((await rect(panel)).bottom).toBe(SCREEN.height);
    expect((await rect(item(page, 'Delete…'))).bottom).toBeLessThanOrEqual(SCREEN.height - 34);
    await gotoStory(page, 'overlays-sheet--playground', 'side:bottom');
    await page.getByRole('button', { name: 'Open', exact: true }).tap();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    expect((await rect(sheet)).bottom).toBe(SCREEN.height);
    expect((await rect(sheet.getByRole('button').last())).bottom).toBeLessThanOrEqual(SCREEN.height - 34);
  });

  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`motion, ${motion}: ${motion === 'reduce' ? 'it is there at once' : 'it rises from the bottom'}`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion });
      await gotoStory(page, 'primitives-actionbar--playground');
      const animations = page.evaluate(
        () =>
          new Promise<string[]>((resolve) => {
            new MutationObserver(() => {
              if (!document.querySelector('[role="menu"]')) return;
              requestAnimationFrame(() => resolve(document.getAnimations().map((animation) => (animation as CSSAnimation).animationName).sort()));
            }).observe(document.body, { childList: true, subtree: true });
          }),
      );
      await trigger(page).tap();
      const found = (await animations).filter((name) => name?.startsWith('rop-'));
      expect(found).toEqual(motion === 'reduce' ? [] : ['rop-modal-in', 'rop-overlay-in']);
    });
  }
});

test.describe('Menu panel on a wide screen', () => {
  for (const [width, panel] of [[767, true], [768, false], [1280, false]] as const) {
    test(`auto at ${width}px: ${panel ? 'the panel' : 'the menu next to its trigger'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await expectPlayToPass(page, `${MENU}bottom-panel`);
      const box = await rect(menuOf(page));
      const at = await rect(trigger(page));
      if (panel) expect(box).toMatchObject({ left: 0, right: width, bottom: 800 });
      else expect({ left: Math.round(box.left), top: Math.round(box.top) }).toEqual({ left: Math.round(at.left), top: Math.round(at.bottom + 4) });
      await expect(item(page, 'Close')).toHaveCount(panel ? 1 : 0);
    });
  }
});
