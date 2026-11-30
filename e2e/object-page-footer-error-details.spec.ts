import { expect, test, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #789: an error message in the save bar is never truncated (two lines, then an inline "Show details"), and the
// footer keeps a stable reserved height.

const STORY = 'floorplans-object-page-footer--long-error-manual';
const FOOTER = '[data-object-page-footer]';
const TEXT = '[data-object-page-footer-text]';
const SCROLLER = '[data-object-page-scroller]';

// Storybook's URL syntax for args allows letters, digits, spaces, `_` and `-` only.
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i + 1}`).join(' ');
const MESSAGES = {
  none: '',
  short: 'Save failed',
  long: words(24), // about 150 characters
  veryLong: words(120),
} as const;

const open = (page: Page, message: string, tone = 'error') =>
  gotoStory(page, STORY, `message:${message.replaceAll(' ', '+')};messageTone:${tone}`);

const footerHeight = (page: Page) => page.locator(FOOTER).evaluate((el) => el.getBoundingClientRect().height);

for (const width of [320, 375, 768, 1280]) {
  test.describe(`error message in the save bar at ${width}px`, () => {
    test.use({ viewport: { width, height: 700 }, hasTouch: width < 800 });

    test('a 150-character message wraps onto at most two lines inside the footer, with no horizontal overflow', async ({ page }) => {
      await open(page, MESSAGES.long);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
      const geometry = await page.evaluate(
        ([textSel, footerSel]) => {
          const text = document.querySelector(textSel!)!;
          const footer = document.querySelector(footerSel!)!.getBoundingClientRect();
          const box = text.getBoundingClientRect();
          const style = getComputedStyle(text);
          return {
            lineHeight: parseFloat(style.lineHeight),
            clamp: style.getPropertyValue('-webkit-line-clamp'),
            nowrap: style.whiteSpace === 'nowrap',
            height: box.height,
            insideFooter: box.top >= footer.top && box.bottom <= footer.bottom && box.left >= footer.left && box.right <= footer.right,
          };
        },
        [TEXT, FOOTER],
      );
      expect(geometry.insideFooter).toBe(true);
      expect(geometry.nowrap).toBe(false);
      expect(geometry.clamp).toBe('2');
      expect(geometry.height).toBeLessThanOrEqual(geometry.lineHeight * 2 + 1);
      // The full text is in the DOM (and in the live region); only the visual clamp hides the rest.
      await expect(page.locator(TEXT)).toHaveText(MESSAGES.long);
    });

    test('the footer and the page above it are as tall with no message, a one-line message and a long error', async ({ page }) => {
      const heights: number[] = [];
      const scrollerHeights: number[] = [];
      for (const message of [MESSAGES.none, MESSAGES.short, MESSAGES.long, MESSAGES.veryLong]) {
        await open(page, message);
        heights.push(await footerHeight(page));
        scrollerHeights.push(await page.locator(SCROLLER).evaluate((el) => el.getBoundingClientRect().height));
      }
      expect(new Set(heights).size, `footer heights ${heights}`).toBe(1);
      expect(new Set(scrollerHeights).size, `scroller heights ${scrollerHeights}`).toBe(1);
    });

    test('info and success stay on one truncated line, with no details control', async ({ page }) => {
      await open(page, MESSAGES.none);
      const resting = await footerHeight(page);
      for (const tone of ['info', 'success']) {
        await open(page, MESSAGES.veryLong, tone);
        await expect(page.getByRole('button', { name: /details/i })).toHaveCount(0);
        await expect(page.locator(TEXT)).toHaveCount(0);
        expect(await footerHeight(page)).toBe(resting);
      }
    });
  });
}

test.describe('"Show details" on a phone', () => {
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

  test('the play function passes (show, read, hide, focus stays on the button)', async ({ page }) => {
    await expectPlayToPass(page, 'floorplans-object-page-footer--long-error');
  });

  test('shows only when the text is really clamped', async ({ page }) => {
    await open(page, MESSAGES.short);
    await expect(page.getByRole('button', { name: 'Show details' })).toHaveCount(0);
    await open(page, MESSAGES.long);
    await expect(page.getByRole('button', { name: 'Show details' })).toBeVisible();
  });

  test('tap, Enter and Space toggle the whole text, with the aria state and the focus on the button', async ({ page }) => {
    await open(page, MESSAGES.long);
    const show = page.getByRole('button', { name: 'Show details' });
    const textId = await page.locator(TEXT).getAttribute('id');
    await expect(show).toHaveAttribute('aria-controls', textId!);
    await expect(show).toHaveAttribute('aria-expanded', 'false');

    await show.tap();
    const hide = page.getByRole('button', { name: 'Hide details' });
    await expect(hide).toHaveAttribute('aria-expanded', 'true');
    await expect(hide).toBeFocused();
    expect(await page.locator(TEXT).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);

    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Show details' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: 'Hide details' })).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('button', { name: 'Hide details' })).toBeFocused();
  });

  test('expanding grows the footer upward without moving the page behind it', async ({ page }) => {
    await open(page, MESSAGES.long);
    const scroller = page.locator(SCROLLER);
    await scroller.evaluate((el) => (el.scrollTop = 120));
    const probe = () =>
      page.evaluate((sel) => {
        const s = document.querySelector(sel)!;
        const top = s.getBoundingClientRect().top;
        const first = Array.from(s.querySelectorAll('*')).find((e) => e.getBoundingClientRect().top >= top && e.children.length === 0 && !!e.textContent)!;
        return { top: first.getBoundingClientRect().top, scrollTop: s.scrollTop, windowScroll: window.scrollY, text: first.textContent };
      }, SCROLLER);
    const before = await probe();
    const resting = await footerHeight(page);
    await page.getByRole('button', { name: 'Show details' }).tap();
    const after = await probe();
    expect(await footerHeight(page)).toBeGreaterThan(resting);
    expect(after.text).toBe(before.text);
    expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
    expect(after.scrollTop).toBe(before.scrollTop);
    expect(after.windowScroll).toBe(0);
    const footerBox = (await page.locator(FOOTER).boundingBox())!;
    expect(Math.abs(footerBox.y + footerBox.height - 667)).toBeLessThanOrEqual(1);
  });

  test('a very long message stops at 40% of the viewport and scrolls inside the footer', async ({ page }) => {
    await open(page, MESSAGES.none);
    const resting = await footerHeight(page);
    await open(page, MESSAGES.veryLong);
    await page.getByRole('button', { name: 'Show details' }).tap();
    const m = await page
      .locator(FOOTER)
      .evaluate((el) => ({ height: el.getBoundingClientRect().height, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }));
    expect(m.height).toBeLessThanOrEqual(667 * 0.4 + 1);
    expect(m.scrollHeight).toBeGreaterThan(m.clientHeight);
    // The rows do not squeeze into each other: the message row ends where the actions row begins.
    const rows = await page.evaluate(() => {
      const status = document.querySelector('[data-object-page-footer-message]')!.parentElement!.getBoundingClientRect();
      const actions = document.querySelector('[data-object-page-footer-actions]')!.getBoundingClientRect();
      return { statusBottom: status.bottom, actionsTop: actions.top, statusHeight: status.height };
    });
    expect(rows.statusBottom).toBeLessThanOrEqual(rows.actionsTop + 1);
    expect(rows.statusHeight).toBeGreaterThan(300);
    // Collapsing gives the reserved height back.
    await page.getByRole('button', { name: 'Hide details' }).tap();
    expect(await footerHeight(page)).toBe(resting);
  });

  test('with the text zoomed to 200% two lines are still shown and the control is reachable', async ({ page }) => {
    await open(page, MESSAGES.long);
    await page.evaluate(() => (document.documentElement.style.fontSize = '32px'));
    const show = page.getByRole('button', { name: 'Show details' });
    await expect(show).toBeVisible();
    const footer = (await page.locator(FOOTER).boundingBox())!;
    const button = (await show.boundingBox())!;
    expect(button.x).toBeGreaterThanOrEqual(footer.x);
    expect(button.x + button.width).toBeLessThanOrEqual(footer.x + footer.width + 1);
    const text = await page
      .locator(TEXT)
      .evaluate((el) => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight) }));
    expect(text.h).toBeLessThanOrEqual(text.lh * 2 + 1);
  });

  test('the live region reads the tone and the full message, never "Show details"', async ({ page }) => {
    await open(page, MESSAGES.long);
    const status = page.getByRole('status');
    await expect(status).toHaveText(`Error: ${MESSAGES.long}`);
    await expect(status.getByRole('button')).toHaveCount(0);
  });
});

test.describe('"Show details" on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the footer keeps its height for a long message; a very long one gets the control and may grow on demand', async ({ page }) => {
    await open(page, MESSAGES.none);
    const resting = await footerHeight(page);
    await open(page, MESSAGES.long);
    expect(await footerHeight(page)).toBe(resting);
    await open(page, MESSAGES.veryLong);
    await expect(page.getByRole('button', { name: 'Show details' })).toBeVisible();
    expect(await footerHeight(page)).toBe(resting);
    await page.getByRole('button', { name: 'Show details' }).click();
    expect(await footerHeight(page)).toBeGreaterThan(resting);
    expect(await footerHeight(page)).toBeLessThanOrEqual(800 * 0.4 + 1);
  });
});
