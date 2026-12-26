import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { MOBILE_VIEWPORT } from './helpers/viewports';

// Ticket #1144: the ready-made cells of a List Report, on the stories of `Data/Cell presets`.

const NUMBER = 'data-cell-presets--number';
const EMPTY = 'data-cell-presets--absent-value';
const NUMBER_NP = 'data-cell-presets--number-no-play';
const EMPTY_NP = 'data-cell-presets--absent-value-no-play';
const DATE = 'data-cell-presets--date';
const DATE_TIME = 'data-cell-presets--date-with-time';
const DATE_NP = 'data-cell-presets--date-no-play';
const DATE_TIME_NP = 'data-cell-presets--date-with-time-no-play';
const ROWS = 10;
/** The value too long for its column. */
const LONG = /1,234,567,890,123/;

const rows = (page: Page): Locator => page.locator('#storybook-root tbody tr:not([data-rop-filler])');
const amountOf = (page: Page, name: string): Locator => rows(page).filter({ hasText: name }).getByRole('cell').last();

/** The row pitch from the token of the table: the content height, plus 2px of cell padding and the 1px line. */
const expectedRowHeight = (page: Page): Promise<number> =>
  rows(page)
    .first()
    .evaluate((row) => {
      const token = getComputedStyle(row).getPropertyValue('--rop-list-report-row-height');
      const probe = document.createElement('div');
      probe.style.height = token;
      document.body.append(probe);
      const height = probe.getBoundingClientRect().height;
      probe.remove();
      return height + 3;
    });

async function expectFixedRowHeights(page: Page): Promise<void> {
  await expect(rows(page)).toHaveCount(ROWS);
  const expected = await expectedRowHeight(page);
  expect(expected).toBeGreaterThan(40);
  const heights = await rows(page).evaluateAll((trs) => trs.map((tr) => tr.getBoundingClientRect().height));
  for (const height of heights) expect(height).toBeCloseTo(expected, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

for (const [preset, story] of [
  ['number', NUMBER_NP],
  ['empty value', EMPTY_NP],
  ['date', DATE_NP],
  ['date with time', DATE_TIME_NP],
] as const) {
  test(`${preset}: every row has the fixed height`, async ({ page }) => {
    await gotoStory(page, story);
    await expectFixedRowHeights(page);
    await page.setViewportSize(MOBILE_VIEWPORT);
    await expectFixedRowHeights(page);
  });
}

for (const story of [NUMBER, EMPTY, DATE, DATE_TIME]) {
  test(`${story}: the play passes and there is no accessibility violation`, async ({ page }) => {
    await expectPlayToPass(page, story);
    await expectNoA11yViolations(page);
  });
}

test('number: no tooltip before a real hover or focus', async ({ page }) => {
  await gotoStory(page, NUMBER_NP);
  await expect(rows(page)).toHaveCount(ROWS);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.getByText(LONG).hover();
  await expect(page.getByRole('tooltip')).toHaveText(LONG);
});

test('number: tabular figures and truncation', async ({ page }) => {
  await gotoStory(page, NUMBER_NP);
  const text = page.getByText(LONG);
  const measured = await text.evaluate((node) => ({
    figures: getComputedStyle(node).fontVariantNumeric,
    overflow: getComputedStyle(node).textOverflow,
    cut: node.scrollWidth > node.clientWidth,
    right: node.getBoundingClientRect().right,
    cellRight: node.closest('td')!.getBoundingClientRect().right,
  }));
  expect(measured.figures).toBe('tabular-nums');
  expect(measured.overflow).toBe('ellipsis');
  expect(measured.cut).toBe(true);
  expect(measured.right).toBeLessThanOrEqual(measured.cellRight);
});

test('number: the Controls change the currency and the locale of the cells', async ({ page }) => {
  await gotoStory(page, NUMBER_NP, 'currency:JPY;locale:de-DE');
  const written = (number: number) =>
    page.evaluate((value) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'JPY' }).format(value), number);
  await expect(amountOf(page, 'Birch')).toHaveText(await written(1000));
  await expect(amountOf(page, 'Delta').getByRole('img', { name: 'No amount' })).toHaveText('—');
});

for (const [preset, story, args] of [
  ['date', DATE_NP, 'dateStyle:full'],
  ['date with time', DATE_TIME_NP, 'dateStyle:full;timeStyle:full'],
] as const) {
  test(`${preset}: no tooltip before a real hover or focus, fixed height with the longest text`, async ({ page }) => {
    await gotoStory(page, story, args);
    await expectFixedRowHeights(page);
    // On the narrow screen both texts are cut (on the desktop one the time column has room to grow).
    await page.setViewportSize(MOBILE_VIEWPORT);
    await expectFixedRowHeights(page);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    const text = rows(page).first().locator('time').first();
    const cut = await text.evaluate((node) => node.parentElement!.scrollWidth > node.parentElement!.clientWidth);
    expect(cut).toBe(true);
    await text.hover();
    await expect(page.getByRole('tooltip')).toHaveText((await text.textContent())!);
  });
}

test('date: a time zone moves the instant, not the calendar date', async ({ page }) => {
  await gotoStory(page, DATE_NP, 'timeZone:Los Angeles');
  const amber = rows(page).filter({ hasText: 'Amber' }).locator('time');
  await expect(amber).toHaveText(['Jun 12, 2026', 'Jun 11, 2026']);
  await expect(amber.first()).toHaveAttribute('datetime', '2026-06-12');
  await expect(amber.last()).toHaveAttribute('datetime', '2026-06-12T00:30:00.000Z');
});
