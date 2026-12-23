import { expect, test, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectFocusRingVisible, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The Playground story runs a play function that pages to the end, which would race with the tests
// that set `page` through args: they use the same control without a play function.
const PLAYGROUND = 'navigation-pagination--manual';
const nav = (page: Page) => page.getByTestId('pagination');
const width = (page: Page) => nav(page).evaluate((el) => el.getBoundingClientRect().width);

test.describe('Navigation/Pagination', () => {
  test('the Playground play function passes and axe is clean', async ({ page }) => {
    await expectPlayToPass(page, 'navigation-pagination--playground');
    await expectNoA11yViolations(page);
  });

  test('every story is free of a11y violations', async ({ page }) => {
    for (const id of ['first-page', 'middle-page', 'last-page', 'single-page', 'disabled', 'right-to-left']) {
      await gotoStory(page, `navigation-pagination--${id}`);
      await expectNoA11yViolations(page);
    }
  });

  test('the width does not change from page 1 to 9, 10, 99, 100 with pageCount=120', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:1;pageCount:120');
    const reference = await width(page);
    for (const n of [1, 9, 10, 11, 99, 100, 101, 120]) {
      await gotoStory(page, PLAYGROUND, `page:${n};pageCount:120`);
      expect(Math.abs((await width(page)) - reference), `page ${n}`).toBeLessThanOrEqual(0.5);
    }
  });

  test('the width does not change while clicking through 9 -> 10 and 99 -> 100', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:8;pageCount:120');
    const reference = await width(page);
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Next page' }).click();
      expect(Math.abs((await width(page)) - reference)).toBeLessThanOrEqual(0.5);
    }
    await gotoStory(page, PLAYGROUND, 'page:98;pageCount:120');
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: 'Next page' }).click();
      expect(Math.abs((await width(page)) - reference)).toBeLessThanOrEqual(0.5);
    }
  });

  test('the buttons use tabular digits and every slot has the same width', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:60;pageCount:120');
    const m = await nav(page).evaluate((el) => {
      const buttons = Array.from(el.querySelectorAll('button'));
      return {
        tabular: buttons.map((b) => getComputedStyle(b).fontVariantNumeric),
        widths: buttons.map((b) => Math.round(b.getBoundingClientRect().width * 10) / 10),
        heights: buttons.map((b) => Math.round(b.getBoundingClientRect().height * 10) / 10),
      };
    });
    m.tabular.forEach((t) => expect(t).toContain('tabular-nums'));
    expect(new Set(m.widths).size).toBe(1);
    m.heights.forEach((h) => expect(h).toBeGreaterThanOrEqual(32));
    m.widths.forEach((w) => expect(w).toBeGreaterThanOrEqual(32));
  });

  test('keyboard: Enter on Next up to the last page never leaves the focus on body', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:116;pageCount:120');
    await page.getByRole('button', { name: 'Next page' }).focus();
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Enter');
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
    }
    await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Page 120' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Page 120' })).toHaveAttribute('aria-current', 'page');
  });

  test('keyboard: Previous at page 2 moves the focus to page 1', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:2;pageCount:120');
    await page.getByRole('button', { name: 'Previous page' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Page 1', exact: true })).toBeFocused();
  });

  test('a number that changes position after the click keeps the focus on the same node', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:1;pageCount:120');
    const five = page.getByRole('button', { name: 'Page 5', exact: true });
    const position = () =>
      five.evaluate((el) => Array.from(el.closest('ul')!.children).indexOf(el.parentElement!));
    const before = await position();
    await five.evaluate((el) => el.setAttribute('data-probe', 'same-node'));
    await five.focus();
    await page.keyboard.press('Enter');
    await expect(five).toHaveAttribute('aria-current', 'page');
    await expect(five).toBeFocused();
    await expect(five).toHaveAttribute('data-probe', 'same-node');
    expect(await position()).not.toBe(before);
  });

  test('the tab sequence skips the ellipses', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:60;pageCount:120');
    await page.getByRole('button', { name: 'Previous page' }).focus();
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      seen.push((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) ?? '');
    }
    expect(seen).toEqual(['Page 1', 'Page 59', 'Page 60', 'Page 61', 'Page 120', 'Next page']);
  });

  test('pageCount 1: one current page, both arrows disabled, same height as with data', async ({ page }) => {
    await gotoStory(page, 'navigation-pagination--single-page');
    await expect(page.getByRole('button', { name: 'Page 1', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('button', { name: 'Previous page' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
    const single = (await nav(page).boundingBox())!.height;
    await gotoStory(page, PLAYGROUND, 'page:60;pageCount:120');
    expect(Math.abs((await nav(page).boundingBox())!.height - single)).toBeLessThanOrEqual(0.5);
  });

  test('disabled: every button is disabled and the size is the same as enabled', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:60;pageCount:120');
    const enabled = (await nav(page).boundingBox())!;
    await gotoStory(page, 'navigation-pagination--disabled');
    for (const b of await nav(page).getByRole('button').all()) await expect(b).toBeDisabled();
    const disabled = (await nav(page).boundingBox())!;
    expect(Math.abs(disabled.width - enabled.width)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(disabled.height - enabled.height)).toBeLessThanOrEqual(0.5);
  });

  test('375px with pageCount=100: no horizontal overflow, touch targets >= 32px, one row', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await gotoStory(page, PLAYGROUND, 'page:50;pageCount:100');
    await expectNoHorizontalOverflow(page.locator('body'));
    const m = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(m.scroll).toBeLessThanOrEqual(m.client);
    const boxes = await nav(page)
      .getByRole('button')
      .evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height };
        }),
      );
    boxes.forEach((b) => {
      expect(b.w).toBeGreaterThanOrEqual(32);
      expect(b.h).toBeGreaterThanOrEqual(32);
    });
    expect((await nav(page).boundingBox())!.height).toBeLessThanOrEqual(40);
  });

  test('the focus ring of every kind of button is fully visible', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'page:60;pageCount:120');
    await expectFocusRingVisible(page.getByRole('button', { name: 'Previous page' }));
    await expectFocusRingVisible(page.getByRole('button', { name: 'Page 1', exact: true }));
    await expectFocusRingVisible(page.getByRole('button', { name: 'Page 60' }));
    await expectFocusRingVisible(page.getByRole('button', { name: 'Next page' }));
  });

  test('RTL: the layout flows right to left and the arrows are mirrored', async ({ page }) => {
    await gotoStory(page, 'navigation-pagination--right-to-left');
    const previous = (await page.getByRole('button', { name: 'Previous page' }).boundingBox())!;
    const next = (await page.getByRole('button', { name: 'Next page' }).boundingBox())!;
    expect(previous.x).toBeGreaterThan(next.x);
    const transforms = await page.evaluate(() =>
      ['Previous page', 'Next page'].map(
        (l) => getComputedStyle(document.querySelector(`[aria-label="${l}"] svg`)!).transform,
      ),
    );
    transforms.forEach((t) => expect(t).toBe('matrix(-1, 0, 0, 1, 0, 0)'));
  });

  test('LTR: the arrows are not mirrored', async ({ page }) => {
    await gotoStory(page, PLAYGROUND);
    const t = await page.evaluate(
      () => getComputedStyle(document.querySelector('[aria-label="Next page"] svg')!).transform,
    );
    expect(t).toBe('none');
  });
});

// Unknown total (`pageCount={null}`, #400). `UnknownTotalManual` has no play function, so the tests
// drive it; its simulated cursor server has 4 pages and answers 150 ms after each click, marking the
// frame with `data-pending` until then.
const UNKNOWN = 'navigation-pagination--unknown-total-manual';
const unknownArgs = (n: number) => `page:${n};pageCount:!null;hasNextPage:!true`;
const settled = (page: Page) => expect(page.locator('[data-pending]')).toHaveCount(0);

test.describe('Navigation/Pagination, unknown total', () => {
  test('the Unknown total play function passes and axe is clean', async ({ page }) => {
    await expectPlayToPass(page, 'navigation-pagination--unknown-total');
    await expectNoA11yViolations(page);
    await gotoStory(page, UNKNOWN);
    await expectNoA11yViolations(page);
  });

  test('unknown total keeps its width', async ({ page }) => {
    // 1 -> 9 -> 10 -> 99 -> 100 opened directly (the `Manual` story: `hasNextPage` stays true)
    await gotoStory(page, PLAYGROUND, unknownArgs(1));
    await expect(nav(page).getByRole('button')).toHaveCount(3);
    const reference = await width(page);
    for (const n of [9, 10, 99, 100, 999]) {
      await gotoStory(page, PLAYGROUND, unknownArgs(n));
      await expect(page.getByRole('button', { name: `Page ${n}`, exact: true })).toHaveAttribute('aria-current', 'page');
      expect(Math.abs((await width(page)) - reference), `page ${n}`).toBeLessThanOrEqual(0.5);
    }
    // and clicked through 9 -> 10 and 99 -> 100, on the same mounted control
    for (const start of [8, 98]) {
      await gotoStory(page, PLAYGROUND, unknownArgs(start));
      for (let i = 1; i <= 3; i++) {
        await page.getByRole('button', { name: 'Next page' }).click();
        await expect(page.getByRole('button', { name: `Page ${start + i}`, exact: true })).toHaveAttribute('aria-current', 'page');
        expect(Math.abs((await width(page)) - reference), `page ${start + i}`).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test('unknown total: focus on the last page', async ({ page }) => {
    // keyboard: Enter on Next, the server answers, again until it says there is no next page
    await gotoStory(page, UNKNOWN);
    const next = page.getByRole('button', { name: 'Next page' });
    await next.focus();
    for (let n = 2; n <= 4; n++) {
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: `Page ${n}`, exact: true })).toHaveAttribute('aria-current', 'page');
      await settled(page);
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON');
    }
    await expect(next).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Page 4', exact: true })).toBeFocused();
    // Enter on the focused current page asks for nothing and keeps the focus there
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Page 4', exact: true })).toBeFocused();

    // keyboard, Enter pressed three times before the first answer: the last answer disables Next
    await gotoStory(page, UNKNOWN);
    await next.focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Enter');
    await settled(page);
    await expect(next).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Page 4', exact: true })).toBeFocused();

    // mouse: the clicked Next is disabled by the answer, the focus is not left on body
    await gotoStory(page, UNKNOWN, unknownArgs(3));
    await next.click();
    await settled(page);
    await expect(next).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Page 4', exact: true })).toBeFocused();
  });

  test('unknown total: tapping Next to the end leaves the focus on the current page @touch', async ({ page }) => {
    await gotoStory(page, UNKNOWN);
    const next = page.getByRole('button', { name: 'Next page' });
    for (let n = 2; n <= 4; n++) {
      await next.tap();
      await expect(page.getByRole('button', { name: `Page ${n}`, exact: true })).toHaveAttribute('aria-current', 'page');
      await settled(page);
    }
    await expect(next).toBeDisabled();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
    await page.getByRole('button', { name: 'Previous page' }).tap();
    await expect(page.getByRole('button', { name: 'Page 3', exact: true })).toHaveAttribute('aria-current', 'page');
    await settled(page);
    await expect(next).toBeEnabled();
  });

  test('unknown total at 375px: no horizontal overflow, one row, touch targets >= 32px', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const n of [1, 100, 999]) {
      await gotoStory(page, PLAYGROUND, unknownArgs(n));
      await expectNoHorizontalOverflow(page.locator('body'));
      const boxes = await nav(page)
        .getByRole('button')
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ w: r.width, h: r.height, top: r.top })));
      expect(boxes).toHaveLength(3);
      boxes.forEach((b) => {
        expect(b.w).toBeGreaterThanOrEqual(32);
        expect(b.h).toBeGreaterThanOrEqual(32);
        expect(Math.abs(b.top - boxes[0]!.top)).toBeLessThanOrEqual(0.5);
      });
    }
  });

  // Edits the story args in place, as the Controls panel does (no reload: the demo keeps its state).
  const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
    page.evaluate((args) => {
      const w = window as unknown as {
        __STORYBOOK_ADDONS_CHANNEL__: { emit: (event: string, payload: unknown) => void };
        __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
      };
      w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', {
        storyId: w.__STORYBOOK_PREVIEW__.currentRender.id,
        updatedArgs: args,
      });
    }, updatedArgs);

  test('unknown total demo: editing hasNextPage in Controls keeps the page, editing page keeps hasNextPage', async ({ page }) => {
    await gotoStory(page, UNKNOWN);
    const next = page.getByRole('button', { name: 'Next page' });
    const current = (n: number) => page.getByRole('button', { name: `Page ${n}`, exact: true });
    await next.click();
    await expect(current(2)).toHaveAttribute('aria-current', 'page');
    await settled(page);

    await setArgs(page, { hasNextPage: false });
    await expect(next).toBeDisabled();
    await expect(current(2)).toHaveAttribute('aria-current', 'page');

    await setArgs(page, { page: 3 });
    await expect(current(3)).toHaveAttribute('aria-current', 'page');
    await expect(next).toBeDisabled();
  });

  test('unknown total: Next focused, disabled while loading, then the last page: focus on the current page', async ({ page }) => {
    await gotoStory(page, UNKNOWN);
    const next = page.getByRole('button', { name: 'Next page' });
    await next.focus();
    await setArgs(page, { disabled: true });
    await expect(next).toBeDisabled();
    // the browser takes the focus off the disabled button
    await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await setArgs(page, { disabled: false, hasNextPage: false });
    await expect(page.getByRole('button', { name: 'Page 1', exact: true })).toBeFocused();
    await expect(next).toBeDisabled();
  });
});
