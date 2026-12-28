import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #791: on a phone (below the `sm` breakpoint) the header is condensed once its title has scrolled away, however tall the
// window is; from 640px up only a header too tall for 40% of the page is. The choice over the whole range of sizes is
// covered by packages/core/src/object-page/use-pinned-area.test.tsx: here a few sizes, in the real layout.
// The documented stories have the decisions in the footer (#1201): these pages keep the actions in the header.
const HEADER = (name: string) => `internal-objectpageheaderfixtures--${name}`;
const SCROLLER = '[data-object-page-scroller]';
const END = 1_000_000;

const scroller = (page: Page): Locator => page.locator(SCROLLER);
const header = (page: Page): Locator => page.locator(`${SCROLLER} > :has(h1)`);
const expectCondensed = (page: Page, condensed = true) =>
  condensed
    ? expect(header(page)).toHaveAttribute('data-object-page-condensed', '')
    : expect(header(page)).not.toHaveAttribute('data-object-page-condensed');
const scrollTo = (page: Page, top: number) => scroller(page).evaluate((el, y) => (el.scrollTop = y), top);
/** The observers have been called. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  });
const sizes = (page: Page) =>
  scroller(page).evaluate((el) => ({
    offset: parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset')),
    row: parseFloat(el.querySelector<HTMLElement>(':scope > :has(h1)')!.style.getPropertyValue('--rop-object-page-header-row')) || 0,
    bar: el.querySelector(':scope > nav')?.getBoundingClientRect().height ?? 0,
    height: el.clientHeight,
    scrollHeight: el.scrollHeight,
  }));
/** Every form the header takes from now on, one entry per change, and the errors of the page. */
async function watchForm(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await header(page).evaluate((el) => {
    const forms = [el.hasAttribute('data-object-page-condensed')];
    Object.assign(window, { __forms: forms });
    new MutationObserver(() => {
      const now = el.hasAttribute('data-object-page-condensed');
      if (now !== forms.at(-1)) forms.push(now);
    }).observe(el, { attributeFilter: ['data-object-page-condensed'] });
  });
  return { errors, forms: () => page.evaluate(() => (window as unknown as { __forms: boolean[] }).__forms.slice(1)) };
}
const SHORT = 'sectionCount:8';
/** Three lines at 600px beside two actions: with one, the header is as short as the row (#1185). */
const LONG = `title:${Array.from({ length: 10 }, () => 'Record+name').join('+')};${SHORT}`;

test.describe('Object Page: the header is condensed on every phone (#791)', () => {
  for (const [width, height] of [
    [412, 830],
    [412, 915],
    [375, 667],
    [320, 1000],
    [639, 1000],
  ] as const) {
    test(`a long title, ${width}x${height}: natural at the top, one row at the end @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, HEADER('two-actions'));
      await settled(page);
      await expectCondensed(page, false);
      const top = await sizes(page);
      await scrollTo(page, END);
      await expectCondensed(page);
      const end = await sizes(page);
      // The height that is published is the one of the row from the start, and the switch moves nothing.
      expect(end).toEqual(top);
      expect(end.offset).toBeLessThanOrEqual(end.row + 16 + end.bar + 0.5);
      expect(end.offset).toBeLessThanOrEqual(end.height * 0.4);
      await scrollTo(page, 0);
      await expectCondensed(page, false);
    });
  }

  test('a title on one line: with its actions below it is condensed; without them it is as short as the row, and natural @engines', async ({ page }) => {
    // At 375px the two actions are below the title.
    await page.setViewportSize({ width: 375, height: 830 });
    await gotoStory(page, HEADER('changing-header'), SHORT);
    await scrollTo(page, END);
    await expectCondensed(page);
    await gotoStory(page, HEADER('changing-header'), `${SHORT};showActions:!false`);
    await scrollTo(page, END);
    await settled(page);
    await expectCondensed(page, false);
    expect((await sizes(page)).row).toBe(0);
    await expect(header(page)).toHaveAttribute('data-object-page-pinned', '');
  });

  test('the breakpoint is the one of the styles: 639px condenses a header that fits, 640px and 641px pin it whole @engines', async ({ page }) => {
    for (const [width, phone] of [
      [639, true],
      [640, false],
      [641, false],
    ] as const) {
      await page.setViewportSize({ width, height: 1000 });
      await gotoStory(page, HEADER('two-actions'));
      await scrollTo(page, END);
      await settled(page);
      await expectCondensed(page, phone);
      expect(await header(page).evaluate((el) => (el.toggleAttribute('data-object-page-condensed', false), getComputedStyle(el.querySelector('h1')!).fontSize))).toBe(phone ? '20px' : '24px');
    }
  });

  // Only the form is checked: the page changes its padding at the breakpoint, so Chromium and WebKit do not keep the content
  // in place there (a known limit, in the specification).
  for (const [name, story, args, wide, phone, forms] of [
    ['resized', 'changing-header', LONG, [700, 1000], [600, 1000], [true, false, true, false]],
    ['a phone turned', 'changing-header', SHORT, [915, 412], [412, 915], [true, false, true, false]],
    // Low, the window condenses the long title too.
    ['a phone turned, a long title', 'two-actions', '', [915, 412], [412, 915], []],
  ] as const) {
    test(`640px crossed both ways while scrolled, ${name}: the right form, changed once @engines`, async ({ page }) => {
      const resize = ([width, height]: readonly [number, number]) => page.setViewportSize({ width, height });
      await resize(wide);
      await gotoStory(page, HEADER(story), args || undefined);
      await scrollTo(page, 500);
      await settled(page);
      await expectCondensed(page, !forms.length);
      const watch = await watchForm(page);
      for (const size of [phone, wide, phone, wide]) {
        await resize(size);
        await expectCondensed(page, size === phone || !forms.length);
        await settled(page);
        await expectCondensed(page, size === phone || !forms.length);
      }
      expect(await watch.forms()).toEqual(forms);
      expect(watch.errors).toEqual([]);
    });
  }

  test('the height of the window changes while scrolled (the bar of the browser): same form, and nothing moves @engines', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 780 });
    await gotoStory(page, HEADER('two-actions'));
    await scrollTo(page, 500);
    await expectCondensed(page);
    const watch = await watchForm(page);
    const place = () => scroller(page).evaluate((el) => [el.scrollTop, el.querySelectorAll('section')[2]!.getBoundingClientRect().top]);
    const before = await place();
    for (const height of [836, 800, 836, 780]) {
      await page.setViewportSize({ width: 412, height });
      await settled(page);
      expect(await place()).toEqual(before);
    }
    await expectCondensed(page);
    expect(await watch.forms()).toEqual([]);
    expect(watch.errors).toEqual([]);
  });

  test('a page whose content fits stays natural @engines', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 });
    await gotoStory(page, HEADER('changing-header'), 'sectionCount:1');
    expect(await scroller(page).evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    await scrollTo(page, END);
    await settled(page);
    await expectCondensed(page, false);
  });

  // The virtual keyboard is a stand-in for the visual viewport, as in e2e/object-page-pinned-header.spec.ts.
  test('the virtual keyboard opens and closes: the form never changes', async ({ page }) => {
    await page.addInitScript(() => {
      let keyboard = 0;
      const viewport = Object.defineProperties(new EventTarget(), {
        ...Object.fromEntries(['offsetTop', 'offsetLeft', 'pageTop', 'pageLeft'].map((name) => [name, { value: 0 }])),
        scale: { value: 1 },
        height: { get: () => window.innerHeight - keyboard },
        width: { get: () => window.innerWidth },
      });
      Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
      Object.assign(window, {
        __setKeyboard: (px: number) => {
          keyboard = px;
          viewport.dispatchEvent(new Event('resize'));
        },
      });
    });
    await page.setViewportSize({ width: 412, height: 830 });
    await gotoStory(page, HEADER('two-actions'));
    await scrollTo(page, END);
    await expectCondensed(page);
    const watch = await watchForm(page);
    await page.getByRole('textbox', { name: 'Internal notes' }).focus();
    for (const px of [330, 0, 330, 380, 0]) {
      await page.evaluate((n) => (window as unknown as { __setKeyboard: (px: number) => void }).__setKeyboard(n), px);
      await settled(page);
      await expectCondensed(page);
    }
    expect(await watch.forms()).toEqual([]);
    expect(watch.errors).toEqual([]);
  });
});
