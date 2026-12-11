import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { pickPill } from './helpers/list-report';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { expectNoHorizontalOverflow } from './helpers/geometry';

// #499, #750: the selection bar is one line at every width: the button that clears, the count, the actions.
const NO_BULK = 'floorplans-list-report--selection-without-bulk-actions-no-play';
const WITH_BULK = 'floorplans-list-report--selection-no-play';
const PRO = 'pro-floorplans-virtual-list-report--default-no-play';

// The scenario of the Selection story: the first pending record and the first two that are not pending.
const ROWS = makeRecords(200);
const SCENARIO = [ROWS.find((r) => r.status === 'pending')!, ...ROWS.filter((r) => r.status !== 'pending').slice(0, 2)];

const bar = (page: Page): Locator => page.getByRole('group', { name: 'Selection Records' });
const count = (page: Page): Locator => page.locator('[data-rop-selection-count]');
const clear = (page: Page): Locator => page.locator('[data-rop-selection-bar] button').first();
const allBox = (page: Page): Locator => page.getByRole('checkbox', { name: 'Select all results' });
// The Pro VirtualListReport keeps its own data (#531 migrates it): its bar is still named "Selection Invoices".
const proBar = (page: Page): Locator => page.getByRole('group', { name: 'Selection Invoices' });
const scroller = (page: Page): Locator => page.getByRole('table', { name: 'Records' }).locator('..');
const rowBoxes = (page: Page): Locator => page.getByRole('checkbox', { name: /^Select (INV|FT)-/ });

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
async function box(l: Locator): Promise<Box> {
  const b = await l.boundingBox();
  if (!b) throw new Error('no bounding box');
  return b;
}
const cy = (b: Box): number => b.y + b.height / 2;
function same(a: Box, b: Box, what: string): void {
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(a[k] - b[k]), `${what} ${k}`).toBeLessThanOrEqual(0.5);
}
/** Height of the button that clears plus the bar's vertical padding and border (read from the DOM, not hard-coded). */
async function oneLineHeight(page: Page): Promise<number> {
  return page.locator('[data-rop-selection-bar] button').first().evaluate((el) => {
    const barEl = el.closest('[data-rop-selection-bar]') as HTMLElement;
    const cs = getComputedStyle(barEl);
    const v = (s: string): number => parseFloat(s);
    return el.getBoundingClientRect().height + v(cs.paddingTop) + v(cs.paddingBottom) + v(cs.borderTopWidth) + v(cs.borderBottomWidth);
  });
}
async function pick(page: Page, n: number): Promise<void> {
  for (const row of SCENARIO.slice(0, n)) await page.getByRole('checkbox', { name: `Select ${row.code}` }).click();
}
/** One row: the button that clears, then the count, whose minimum keeps its number readable; the bar is as tall as that button. */
const oneRow = async (page: Page, what = ''): Promise<void> => {
  const [b, k, c] = [await box(page.locator('[data-rop-selection-bar]')), await box(clear(page)), await box(count(page))];
  const rtl = await count(page).evaluate((el) => getComputedStyle(el).direction === 'rtl');
  expect(Math.abs(cy(c) - cy(k)), `on one row ${what}`).toBeLessThanOrEqual(2);
  expect(Math.abs(b.height - (await oneLineHeight(page))), `one line ${what}`).toBeLessThanOrEqual(1);
  if (rtl) expect(c.x + c.width, `the count after the button ${what}`).toBeLessThanOrEqual(k.x + 0.5);
  else expect(c.x, `the count after the button ${what}`).toBeGreaterThanOrEqual(k.x + k.width - 0.5);
  const min = await count(page).evaluate((el) => parseFloat(getComputedStyle(el).minWidth));
  expect(min, `a minimum ${what}`).toBeGreaterThan(0);
  expect(c.width, `the count keeps its minimum ${what}`).toBeGreaterThanOrEqual(min - 0.5);
  for (const part of [k, c]) {
    expect(part.x, `inside the bar ${what}`).toBeGreaterThanOrEqual(b.x - 0.5);
    expect(part.x + part.width, `inside the bar ${what}`).toBeLessThanOrEqual(b.x + b.width + 0.5);
  }
  await expectNoHorizontalOverflow(page.locator('[data-rop-selection-bar]'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
};
/** The buttons of the bar: none over the count or over another one, none outside the bar. */
async function expectApart(page: Page): Promise<void> {
  const b = await box(page.locator('[data-rop-selection-bar]'));
  const parts = [await box(count(page))];
  for (const button of await page.locator('[data-rop-selection-bar] button:visible').all()) parts.push(await box(button));
  for (const [i, x] of parts.entries()) {
    expect(x.x).toBeGreaterThanOrEqual(b.x - 0.5);
    expect(x.x + x.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
    for (const y of parts.slice(i + 1)) {
      expect(x.x + x.width <= y.x + 0.5 || y.x + y.width <= x.x + 0.5 || x.y + x.height <= y.y + 0.5 || y.y + y.height <= x.y + 0.5).toBe(true);
    }
  }
}
const setRootFont = (page: Page, px: number): Promise<void> =>
  page.evaluate((v) => {
    document.documentElement.style.fontSize = `${v}px`;
  }, px);
const setDir = (page: Page, dir: 'rtl' | 'ltr'): Promise<void> =>
  page.evaluate((d) => {
    document.documentElement.setAttribute('dir', d);
  }, dir);
/** `pick` for large text: the sticky header can cover a row, so the box is clicked through the DOM (the same React event). */
async function pickDom(page: Page, n: number): Promise<void> {
  for (const row of SCENARIO.slice(0, n)) await page.getByRole('checkbox', { name: `Select ${row.code}` }).evaluate((el) => (el as HTMLInputElement).click());
}
/** The top of the table against the commands above it: the page can be scrolled by a click, so never an absolute y. */
const tableTop = (page: Page): Promise<number> =>
  scroller(page).evaluate((el) => el.getBoundingClientRect().top - el.closest('[id^="storybook-root"]')!.getBoundingClientRect().top);

/** 3 / hidden / all / cleared: the bar never changes its box, the table its top; the bar leaves with the selection. */
async function expectStableThrough(page: Page): Promise<void> {
  const table0 = await box(scroller(page));
  const top0 = await tableTop(page);
  await pickDom(page, 3);
  await expect(bar(page)).toContainText('3 selected');
  const bar0 = await box(bar(page));
  const check = async (what: string): Promise<void> => {
    await page.evaluate(() => window.scrollTo(0, 0));
    const now = await box(bar(page));
    for (const k of ['x', 'width', 'height'] as const) expect(Math.abs(now[k] - bar0[k]), `bar ${k} ${what}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs((await tableTop(page)) - top0), `top of the table ${what}`).toBeLessThanOrEqual(0.5);
    await oneRow(page, what);
  };
  await check('3 selected');
  await pickPill(page, 'Pending');
  await expect(bar(page)).toContainText('hidden by filters');
  await check('with hidden ids');
  await pickPill(page, 'All');
  await allBox(page).evaluate((el) => (el as HTMLInputElement).click());
  await expect(bar(page)).toContainText('200 selected');
  await check('all selected');
  await clear(page).click();
  await expect(bar(page)).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  same(await box(scroller(page)), table0, 'table, cleared');
}

for (const vp of [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
]) {
  test.describe(`selection bar without bulkActions at ${vp.width}x${vp.height}`, () => {
    test.use({ viewport: vp });

    test('no bar at 0 selected; one line with a selection', async ({ page }) => {
      await gotoStory(page, NO_BULK);
      await expect(scroller(page)).toBeVisible();
      await expect(bar(page)).toHaveCount(0);
      await pick(page, 1);
      await oneRow(page);
    });

    test('footprint: the bar and the top of the table hold through select, filter, select all and clear', async ({ page }) => {
      await gotoStory(page, NO_BULK);
      await expectStableThrough(page);
    });

    test('Enter on "Clear selection" clears and moves the focus to the header checkbox', async ({ page }) => {
      await gotoStory(page, NO_BULK);
      await pick(page, 2);
      await clear(page).focus();
      await page.keyboard.press('Enter');
      await expect(bar(page)).toHaveCount(0);
      await expect(allBox(page)).toBeFocused();
    });

    test('with bulkActions (free buttons): they are after the count, nothing over anything else', async ({ page }) => {
      await gotoStory(page, WITH_BULK);
      await pick(page, 2);
      const c = await box(count(page));
      expect((await box(page.getByRole('button', { name: 'Approve' }))).x).toBeGreaterThanOrEqual(c.x + c.width - 0.5);
      await expectApart(page);
      await expectNoHorizontalOverflow(bar(page));
    });

    // Below 640px the Pro never has "Select all N results". The story `Default` passes bulkActions (Approve, Export).
    test('Pro VirtualListReport with consumer bulkActions: one line, no "Select all N results", nothing over anything else', async ({ page }) => {
      await gotoStory(page, PRO);
      await rowBoxes(page).first().click();
      const c = await box(count(page));
      await expect(page.getByRole('button', { name: /^Select all .* results$/ })).toHaveCount(0);
      expect((await box(page.getByRole('button', { name: 'Approve' }))).x).toBeGreaterThanOrEqual(c.x + c.width - 0.5);
      await oneRow(page);
      await expectApart(page);
      await expectNoHorizontalOverflow(proBar(page));
    });

    test('Pro VirtualListReport without consumer bulkActions (#504): one line, no "Select all N results"', async ({ page }) => {
      await gotoStory(page, PRO, 'withBulkActions:!false');
      await rowBoxes(page).first().click();
      await expect(count(page)).toHaveText('1 selected');
      await expect(page.getByRole('button', { name: /^Select all .* results$/ })).toHaveCount(0);
      await oneRow(page);
    });

    test('bulkActions switched on after mount (Control): the bar gets them without errors', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await gotoStory(page, NO_BULK);
      await pick(page, 1);
      await expect(page.locator('[data-rop-selection-bar] button')).toHaveCount(1);
      await gotoStory(page, NO_BULK, 'withBulkActions:!true');
      await pick(page, 1);
      expect(await page.locator('[data-rop-selection-bar] button').count()).toBeGreaterThan(1);
      await expectApart(page);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('narrow edge cases', () => {
  test('320px: a long count on one line, "Clear selection" stays whole and clickable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, NO_BULK);
    await pick(page, 3);
    await pickPill(page, 'Pending');
    await expect(bar(page)).toContainText('1 selected (2 hidden by filters)');
    await oneRow(page);
    await clear(page).click();
    await expect(bar(page)).toHaveCount(0);
  });

  test('crossing 640px (639 to 640 and back): one line in both, no two-line state', async ({ page }) => {
    await page.setViewportSize({ width: 639, height: 800 });
    await gotoStory(page, NO_BULK);
    await pick(page, 1);
    const h639 = (await box(bar(page))).height;
    await oneRow(page);
    for (const w of [640, 639, 640]) {
      await page.setViewportSize({ width: w, height: 800 });
      expect(Math.abs((await box(bar(page))).height - h639)).toBeLessThanOrEqual(1);
      await oneRow(page);
    }
  });

  for (const withBulk of [false, true]) {
    test(`1280px, bulkActions ${String(withBulk)}: one line`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await gotoStory(page, withBulk ? WITH_BULK : NO_BULK);
      await pick(page, 1);
      await oneRow(page);
    });
  }
});

// #509: the count keeps a readable minimum width, at every width and text size; the bar never wraps.
test.describe('#509 minimum width of the count', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const px of [16, 20, 24, 28, 32]) {
    test(`root font ${px}px at 390px: one row, the same through the selection`, async ({ page }) => {
      await gotoStory(page, NO_BULK);
      await setRootFont(page, px);
      await expectStableThrough(page);
    });
  }

  test('a long localized "Clear selection" is the name and the tooltip of the button: the bar is the same', async ({ page }) => {
    await gotoStory(page, NO_BULK);
    await pickDom(page, 3);
    const b0 = await box(bar(page));
    await gotoStory(page, NO_BULK, 'longClearLabel:!true');
    await pickDom(page, 3);
    const long = page.getByRole('button', { name: 'Remove every record from the selection', exact: true });
    same(await box(bar(page)), b0, 'bar with a long label');
    await oneRow(page);
    await long.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Remove every record from the selection');
    await expectNoHorizontalOverflow(page.getByRole('tooltip'));
    await long.click();
    await expect(bar(page)).toHaveCount(0);
  });

  test('RTL: "Clear selection" starts on the right, the count after it, through select and clear', async ({ page }) => {
    await gotoStory(page, NO_BULK);
    await setDir(page, 'rtl');
    await expectStableThrough(page);
  });

  for (const [w, containerWidth] of [
    [1280, 1280],
    [1280, 320],
    [640, 1280],
    [639, 1280],
  ] as const) {
    test(`a minimum at ${w}px too, in a container of ${containerWidth}px at most: the long count holds`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: 800 });
      await gotoStory(page, NO_BULK, `containerWidth:${containerWidth}`);
      await pickDom(page, 3);
      await pickPill(page, 'Pending');
      await expect(bar(page)).toContainText('1 selected (2 hidden by filters)');
      await oneRow(page);
    });
  }
});

// The play function of the story (it also checks the minimum of the count) at a narrow and at a wide viewport.
for (const vp of [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  test(`story SelectionWithoutBulkActions: the play function passes at ${vp.width}px`, async ({ page }) => {
    await page.setViewportSize(vp);
    await expectPlayToPass(page, 'floorplans-list-report--selection-without-bulk-actions');
  });
}
