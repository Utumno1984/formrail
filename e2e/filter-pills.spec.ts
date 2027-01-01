import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords, type DemoRecordStatus } from '../packages/core/src/internal/demo-data';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectFocusRingVisible, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const STORY = (name: string) => `data-filterpills--${name}`;

const RECORDS = makeRecords(12);
const count = (status?: DemoRecordStatus): number => RECORDS.filter((r) => status === undefined || r.status === status).length;

const pill = (page: Page, name: string): Locator => page.getByRole('radio', { name });
// The header row and one row per record.
const rows = (page: Page): Locator => page.getByRole('table', { name: 'Records' }).getByRole('row');

test.describe('Data/FilterPills', () => {
  for (const name of ['playground', 'default']) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }

  test('no axe violations; the group is a radiogroup named by its label', async ({ page }) => {
    await gotoStory(page, STORY('default'));
    await expect(page.getByRole('radiogroup', { name: 'Status' }).getByRole('radio')).toHaveCount(4);
    await expect(page.getByRole('search')).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test('from the keyboard: one tab stop, arrows move and select with wrap-around, Home and End, a ring at each stop', async ({ page }) => {
    await gotoStory(page, STORY('default'));
    await page.keyboard.press('Tab');
    await expect(pill(page, 'All')).toBeFocused();
    const stops: [string, string, DemoRecordStatus | undefined][] = [
      ['ArrowRight', 'Pending', 'pending'],
      ['ArrowDown', 'Active', 'active'],
      ['End', 'On hold', 'on-hold'],
      ['ArrowRight', 'All', undefined],
      ['ArrowLeft', 'On hold', 'on-hold'],
      ['Home', 'All', undefined],
      ['ArrowUp', 'On hold', 'on-hold'],
    ];
    for (const [key, name, status] of stops) {
      await page.keyboard.press(key);
      await expect(pill(page, name)).toBeFocused();
      await expect(pill(page, name)).toHaveAttribute('aria-checked', 'true');
      await expect(rows(page)).toHaveCount(count(status) + 1);
      await expectFocusRingVisible(pill(page, name));
    }
    await page.keyboard.press('Shift+Tab');
    await expect(pill(page, 'On hold')).not.toBeFocused();
  });

  test('in RTL Left and Right are swapped', async ({ page }) => {
    await gotoStory(page, STORY('playground'), 'dir:rtl');
    await pill(page, 'All').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(pill(page, 'Pending')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(pill(page, 'All')).toBeFocused();
    expect((await pill(page, 'All').boundingBox())!.x).toBeGreaterThan((await pill(page, 'Pending').boundingBox())!.x);
  });

  test('a click checks the pill and filters the table; with no filter nothing is rendered', async ({ page }) => {
    await gotoStory(page, STORY('default'));
    await pill(page, 'Active').click();
    await expect(pill(page, 'Active')).toHaveAttribute('aria-checked', 'true');
    await expect(rows(page)).toHaveCount(count('active') + 1);
    await gotoStory(page, STORY('playground'), 'filterCount:0');
    await expect(page.getByRole('table', { name: 'Records' })).toBeVisible();
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
  });

  for (const width of [375, 412, 768, 1280]) {
    test(`at ${width}px there is no horizontal overflow and the group starts where the table does`, async ({ page }) => {
      await page.setViewportSize({ width, height: 830 });
      await gotoStory(page, STORY('default'));
      expect((await page.getByRole('radiogroup').boundingBox())!.x).toBeCloseTo(16, 0);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    });
  }

  test('a label longer than a 320px page wraps inside its pill, never cut', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await gotoStory(page, STORY('long-label'));
    const radio = page.getByRole('radio');
    const { right, cut, lines } = await radio.evaluate((el) => {
      const label = el.firstElementChild as HTMLElement;
      return {
        right: el.getBoundingClientRect().right,
        cut: el.scrollWidth - el.clientWidth,
        lines: Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight)),
      };
    });
    expect(lines).toBeGreaterThan(1);
    expect(cut).toBeLessThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(320 - 16);
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
  });

  test.describe('touch', () => {
    test.use({ viewport: { width: 375, height: 667 }, hasTouch: true });

    test('a tap selects a pill; the pills are 44px tall under a finger', async ({ page }) => {
      await gotoStory(page, STORY('default'));
      for (const radio of await page.getByRole('radio').all()) expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await pill(page, 'Pending').tap();
      await expect(pill(page, 'Pending')).toHaveAttribute('aria-checked', 'true');
      await expect(rows(page)).toHaveCount(count('pending') + 1);
    });
  });
});
