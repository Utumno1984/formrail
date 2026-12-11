import { expect, test, type Locator, type Page } from '@playwright/test';

// The focus and the scroll position when the selection, and its bar with it, goes: nothing scrolls, the focus is in view.
// And while the bar is there: a focus moved with the keyboard is never under it.

const REPORT = 'floorplans-list-report--commands-no-play';
const PRO = 'pro-floorplans-virtual-list-report--default-no-play';

async function open(page: Page, id: string, args = ''): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=story${args && `&args=${args}`}`);
  await expect(page.getByRole('table').first()).toBeVisible({ timeout: 15_000 });
}
const area = (page: Page): Locator => page.getByRole('table').first().locator('..');
const bar = (page: Page): Locator => page.locator('[data-rop-selection-bar]');
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });

interface Place {
  page: number;
  table: number;
  side: number;
}
const place = (page: Page): Promise<Place> =>
  area(page).evaluate((el) => ({ page: window.scrollY, table: el.scrollTop, side: el.scrollLeft }));

/** Brings a row to the middle of what scrolls and selects it. */
async function selectFarRow(page: Page, name: string): Promise<void> {
  const box = page.getByRole('checkbox', { name: `Select ${name}` });
  await box.evaluate((el) => el.closest('tr')!.scrollIntoView({ block: 'center' }));
  await box.click();
  await expect(bar(page)).toBeVisible();
}

/** The focus: what has it, and whether its cell is wholly on the screen, with nothing of the page over it. */
const focus = (page: Page): Promise<{ name: string | null; seen: boolean }> =>
  page.evaluate(() => {
    const el = document.activeElement!;
    const cell = el.closest('th,td') ?? el;
    const { left, right, top, bottom } = cell.getBoundingClientRect();
    const x = (left + right) / 2;
    const over = [top + 2, (top + bottom) / 2, bottom - 2].every((y) => cell.contains(document.elementFromPoint(x, y)));
    const inside = top >= 0 && left >= 0 && bottom <= document.documentElement.clientHeight && right <= document.documentElement.clientWidth;
    return { name: el.getAttribute('aria-label'), seen: el !== document.body && over && inside };
  });

/** The name of the checkbox of the first row wholly in view: on the screen, in the table, under its header. */
const firstRowInView = (page: Page): Promise<string | null> =>
  area(page).evaluate((el) => {
    const head = el.querySelector('thead th')!.getBoundingClientRect().bottom;
    const from = Math.max(0, el.getBoundingClientRect().top, head);
    const row = [...el.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('input') && tr.getBoundingClientRect().top >= from - 1);
    return row?.querySelector('input')?.getAttribute('aria-label') ?? null;
  });

async function act(page: Page, what: string): Promise<void> {
  if (what === 'Clear selection') return button(page, what).click();
  const item = bar(page).getByRole('button', { name: what, exact: true });
  if (what !== 'Delete…' && (await item.count()) > 0) return item.click();
  await button(page, 'More').click();
  await page.getByRole('menuitem', { name: what, exact: true }).click();
  if (what === 'Delete…') await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
}

for (const width of [375, 1280]) {
  test.describe(`clearing the selection at ${width}px`, () => {
    test.use({ viewport: { width, height: 720 }, ...(width < 768 && { hasTouch: true, isMobile: true }) });

    for (const what of ['Clear selection', 'Archive', 'Delete…']) {
      test(`the page scrolls, "${what}": it stays where it is, the focus goes to the first row in view`, async ({ page }) => {
        await open(page, REPORT, 'flow:!true');
        await selectFarRow(page, 'REC-00060');
        const before = await place(page);
        expect(before.page).toBeGreaterThan(1000);
        const row = await firstRowInView(page);
        await act(page, what);
        await expect(bar(page)).toHaveCount(0);
        await expect.poll(() => focus(page)).toEqual({ name: row, seen: true });
        expect(await place(page)).toEqual(before);
      });

      test(`the table scrolls, "${what}": it stays where it is, the focus goes to "Select all results"`, async ({ page }) => {
        await open(page, REPORT);
        await selectFarRow(page, 'REC-00060');
        const before = await place(page);
        expect(before.table).toBeGreaterThan(1000);
        await act(page, what);
        await expect(bar(page)).toHaveCount(0);
        await expect.poll(() => focus(page)).toEqual({ name: 'Select all results', seen: true });
        expect(await place(page)).toEqual(before);
      });
    }

    test('VirtualListReport: the table stays where it is, the focus goes to "Select all results"', async ({ page }) => {
      await open(page, PRO);
      await area(page).evaluate((el) => {
        el.scrollTop = 47 * 400 + 20;
      });
      const box = page.getByRole('checkbox', { name: 'Select INV-000404' });
      await box.click();
      const before = await place(page);
      expect(before.table).toBeGreaterThan(10_000);
      await act(page, 'Clear selection');
      await expect(bar(page)).toHaveCount(0);
      expect(await focus(page)).toEqual({ name: 'Select all results', seen: true });
      expect(await place(page)).toEqual(before);
    });
  });
}

test.describe('where the focus goes', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('the page scrolls, "Select all results" in view: there', async ({ page }) => {
    await open(page, REPORT, 'flow:!true');
    await page.getByRole('checkbox', { name: 'Select REC-00004' }).click();
    await button(page, 'Clear selection').press('Enter');
    expect(await focus(page)).toEqual({ name: 'Select all results', seen: true });
  });

  test('under a bar of the page that is stuck at the top: the first row below it', async ({ page }) => {
    await open(page, REPORT, 'flow:!true');
    await page.evaluate(() => {
      const top = document.createElement('div');
      top.style.cssText = 'position:fixed;inset:0 0 auto;height:100px;z-index:50;background:#fff';
      document.body.append(top);
    });
    await selectFarRow(page, 'REC-00060');
    const before = await place(page);
    await button(page, 'Clear selection').press('Enter');
    const now = await focus(page);
    expect(now.name).toMatch(/^Select REC-/);
    expect(now.seen).toBe(true);
    expect(await page.evaluate(() => document.activeElement!.closest('td')!.getBoundingClientRect().top)).toBeLessThan(100 + 47);
    expect(await place(page)).toEqual(before);
  });

  test('no part of the table in view: the table, which comes into view', async ({ page }) => {
    await open(page, REPORT, 'flow:!true');
    await page.evaluate(() => {
      document.body.style.paddingTop = '700px';
    });
    await page.getByRole('checkbox', { name: 'Select REC-00004' }).evaluate((el) => (el as HTMLInputElement).click());
    expect(await place(page)).toEqual({ page: 0, table: 0, side: 0 });
    await button(page, 'Clear selection').evaluate((el) => {
      el.focus({ preventScroll: true });
      (el as HTMLElement).click();
    });
    await expect(area(page)).toBeFocused();
    await expect(area(page)).toBeInViewport();
  });

  for (const dir of ['ltr', 'rtl']) {
    test(`${dir}: the checkboxes cut sideways: the table, which does not scroll back`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 720 });
      if (dir === 'rtl') await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('dir', 'rtl')));
      await open(page, REPORT, 'flow:!true');
      await selectFarRow(page, 'REC-00060');
      // The top of the table in view, for one of the two.
      if (dir === 'ltr') await page.evaluate(() => window.scrollTo(0, 60));
      // Still on the screen, but not in the table.
      const side = dir === 'rtl' ? -12 : 12;
      await area(page).evaluate((el, left) => {
        el.scrollLeft = left;
      }, side);
      const before = await place(page);
      expect(before.side).toBe(side);
      await button(page, 'Clear selection').press('Enter');
      await expect(area(page)).toBeFocused();
      expect(await place(page)).toEqual(before);
    });
  }
});

test.describe('while the bar is there', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('the page scrolls: a focus moved with Tab through the rows is never under the bar', async ({ page }) => {
    await open(page, REPORT, 'flow:!true');
    await page.getByRole('checkbox', { name: 'Select REC-00003' }).click();
    await expect(bar(page)).toBeVisible();
    let stops = 0;
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press('Tab');
      const under = await area(page).evaluate(async (el) => {
        // The bar moves the page in the next frame.
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (!el.contains(document.activeElement)) return null;
        const cell = document.activeElement!.closest('td,th') ?? document.activeElement!;
        return cell.getBoundingClientRect().bottom - document.querySelector('[data-rop-selection-bar]')!.getBoundingClientRect().top;
      });
      if (under === null) continue;
      stops++;
      // The line of the bar is over the one of the row.
      expect(under, `stop ${i + 1}`).toBeLessThanOrEqual(1.5);
    }
    expect(stops).toBeGreaterThan(20);
  });
});
