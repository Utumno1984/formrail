import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #879: PageInfo, cases a library user meets that e2e/page-info.spec.ts does not cover: the arrow keys in a
// right-to-left page, a `variant` changed at runtime in a narrow parent, the card borders in forced colours, the
// shades under reduced motion and the focus of a region whose variant changes to `flat` while it has the focus.

const CARDS = 'data-pageinfo--cards';
const FLAT = 'data-pageinfo--flat';

const root = (page: Page): Locator => page.getByTestId('page-info');
const region = (page: Page): Locator => page.getByRole('region', { name: 'Summary' });

async function shades(page: Page): Promise<{ start: string; end: string }> {
  return root(page).evaluate((el) => {
    const read = (side: string) => getComputedStyle(el.querySelector(`[data-rop-page-info-edge="${side}"]`)!).visibility;
    return { start: read('start'), end: read('end') };
  });
}

async function expectShades(page: Page, start: boolean, end: boolean): Promise<void> {
  await expect.poll(() => shades(page)).toEqual({ start: start ? 'visible' : 'hidden', end: end ? 'visible' : 'hidden' });
}

/** How far the region is scrolled from its inline start, in px, whatever the direction. */
const fromStart = (target: Locator) =>
  target.evaluate((el) => ({ left: Math.round(Math.abs(el.scrollLeft)), max: el.scrollWidth - el.clientWidth }));

function setArgs(page: Page, storyId: string, updatedArgs: Record<string, unknown>): Promise<void> {
  return page.evaluate(
    ([id, args]) =>
      (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__.emit(
        'updateStoryArgs',
        { storyId: id, updatedArgs: args },
      ),
    [storyId, updatedArgs] as const,
  );
}

test.describe('PageInfo: cases of a library user', () => {
  test('RTL: ArrowLeft scrolls the region towards its end and the shades follow, ArrowRight brings it back', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    await expectShades(page, false, true);
    // In RTL the first card is the rightmost one.
    const firstRight = await root(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.right - el.querySelector('li')!.getBoundingClientRect().right;
    });
    expect(firstRight).toBeLessThan(10);

    await page.keyboard.press('Tab');
    await expect(region(page)).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await fromStart(region(page))).left).toBe(40);
    await expectShades(page, true, true);
    const { max } = await fromStart(region(page));
    for (let i = 0; i < Math.ceil(max / 40); i++) await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await fromStart(region(page))).left).toBe(max);
    await expectShades(page, true, false);
    for (let i = 0; i < Math.ceil(max / 40); i++) await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await fromStart(region(page))).left).toBe(0);
    await expectShades(page, false, true);
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
  });

  test('a variant changed at runtime in a 375px page: flat to cards turns the region on, cards to flat turns it off', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, FLAT);
    await expect(page.getByRole('region')).toHaveCount(0);
    const valueNode = await root(page).locator('[data-rop-page-info-value]').first().elementHandle();

    await setArgs(page, FLAT, { variant: 'cards' });
    await expect(region(page)).toHaveAttribute('tabindex', '0');
    await expectShades(page, false, true);
    // The same value node: the variant does not remount the items.
    expect(await valueNode!.evaluate((el) => el.isConnected)).toBe(true);

    await setArgs(page, FLAT, { variant: 'flat' });
    await expect(page.getByRole('region')).toHaveCount(0);
    await expect(root(page).locator('[tabindex]')).toHaveCount(0);
    await expect(root(page).locator('[data-rop-page-info-edge]')).toHaveCount(0);
    expect(await valueNode!.evaluate((el) => el.isConnected)).toBe(true);
  });

  test('forced colours: every card keeps a visible border in the system text colour', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, CARDS);
      const borders = await root(page).evaluate((el) => {
        const probe = document.createElement('span');
        probe.style.cssText = 'color: CanvasText; forced-color-adjust: none';
        document.body.append(probe);
        const canvasText = getComputedStyle(probe).color;
        probe.remove();
        return {
          canvasText,
          cards: [...el.querySelectorAll('li')].map((li) => {
            const s = getComputedStyle(li);
            return { width: s.borderTopWidth, style: s.borderTopStyle, colour: s.borderTopColor, sides: [s.borderRightStyle, s.borderBottomStyle, s.borderLeftStyle] };
          }),
        };
      });
      expect(borders.cards).toHaveLength(4);
      for (const card of borders.cards) {
        expect(card, `at ${width}px`).toMatchObject({ width: '1px', style: 'solid', colour: borders.canvasText, sides: ['solid', 'solid', 'solid'] });
      }
    }
  });

  test('reduced motion: the shades change with no transition; with motion they fade', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const durations = () =>
      root(page).evaluate((el) => [...el.querySelectorAll('[data-rop-page-info-edge]')].map((e) => getComputedStyle(e).transitionDuration));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await gotoStory(page, CARDS);
    for (const d of await durations()) expect(d).not.toBe('0s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(durations).toEqual(['0s', '0s']);
    await region(page).evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await expectShades(page, true, false);
  });

  test('a region with the focus whose variant changes to flat keeps the focus until it leaves, then is a plain list', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS, 'itemCount:8');
    await page.keyboard.press('Tab');
    await expect(region(page)).toBeFocused();

    await setArgs(page, CARDS, { variant: 'flat' });
    await expect(root(page).locator('[data-rop-page-info-edge]')).toHaveCount(0);
    // The flat row is on screen, and the focus did not fall to the body: it is still on the named region.
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    await expect(region(page)).toBeFocused();
    await expect(region(page)).toHaveAttribute('tabindex', '0');
    // The arrow keys no longer scroll anything.
    await page.keyboard.press('ArrowRight');
    expect(await region(page).evaluate((el) => el.scrollLeft)).toBe(0);

    // The focus leaves: no region and no focus stop are left behind.
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('region')).toHaveCount(0);
    await expect(root(page).locator('[tabindex]')).toHaveCount(0);
    await page.keyboard.press('Tab');
    expect(await root(page).evaluate((el) => el.contains(document.activeElement))).toBe(false);
  });
});
