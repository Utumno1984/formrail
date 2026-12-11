import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { markFromEnd } from './helpers/close-mark';

// The look and the layout of the List Report around its table: the commands above, the selection and the count below.
// Real measures of the boxes, at four widths.

const WIDTHS = [320, 375, 768, 1280];
const LONG = '1 selected (2 hidden by filters)';

async function open(page: Page, width: number, args = '', height = 720): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/iframe.html?id=floorplans-list-report--commands-no-play&viewMode=story${args && `&args=${args}`}`);
  await expect(page.getByRole('table', { name: 'Records' })).toBeVisible({ timeout: 15_000 });
}

const table = (page: Page): Locator => page.getByRole('table', { name: 'Records' });
const scroller = (page: Page): Locator => table(page).locator('..');
const search = (page: Page): Locator => page.getByRole('searchbox', { name: 'Search' });
const toolbar = (page: Page): Locator => page.getByRole('toolbar', { name: 'Actions' });
const bar = (page: Page): Locator => page.getByRole('group', { name: 'Selection Records' });
const clear = (page: Page): Locator => page.getByRole('button', { name: 'Clear selection' });
const count = (page: Page): Locator => page.locator('[data-rop-count]');
const button = (page: Page, name: string): Locator => page.getByRole('button', { name, exact: true });
const rowBox = (page: Page, code: string): Locator => page.getByRole('checkbox', { name: `Select ${code}` });
const allBox = (page: Page): Locator => page.getByRole('checkbox', { name: 'Select all results' });

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  /** Centres. */
  x: number;
  y: number;
}
const rect = (l: Locator): Promise<Rect> =>
  l.evaluate((el) => {
    const { left, right, top, bottom, width, height } = el.getBoundingClientRect();
    return { left, right, top, bottom, width, height, x: (left + right) / 2, y: (top + bottom) / 2 };
  });
const near = (a: number, b: number, what: string): void => expect(Math.abs(a - b), `${what}: ${a} vs ${b}`).toBeLessThanOrEqual(0.6);
/** Where the text of an element, on one line, starts and ends. */
const textRect = (l: Locator): Promise<{ left: number; right: number; top: number; bottom: number }> =>
  l.evaluate((el) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.selectNodeContents(text);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    return { left, right, top, bottom };
  });
const noOverflow = async (page: Page): Promise<void> =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
/** Nothing in the element sticks out of it, sideways. */
const holds = async (l: Locator): Promise<void> => {
  const out = await l.evaluate((el) => {
    const outer = el.getBoundingClientRect();
    return [...el.querySelectorAll('button,[data-rop-selection-count]')]
      .map((child) => ({ name: child.textContent, rect: child.getBoundingClientRect() }))
      .filter(({ rect: r }) => r.width > 0 && (r.left < outer.left - 0.5 || r.right > outer.right + 0.5))
      .map(({ name }) => name);
  });
  expect(out).toEqual([]);
};
/** The rows the visible boxes of the commands make, as the tops. */
const rowsOf = async (...boxes: Locator[]): Promise<number> => new Set((await Promise.all(boxes.map(rect))).map((r) => Math.round(r.y))).size;

const hideOne = async (page: Page): Promise<void> => {
  // Three selected, one left among the results.
  for (const code of ['REC-00001', 'REC-00003', 'REC-00002']) await rowBox(page, code).click();
};

test.describe('List Report: the commands of a wide report', () => {
  test('one row: the search, the pills, then the actions with the primary last, all 36px tall', async ({ page }) => {
    await open(page, 1280);
    await expect(toolbar(page).getByRole('button')).toHaveText(['Import', 'Export', 'Print', 'Actions', 'New record']);
    const boxes = [search(page), ...(await page.getByRole('radio').all()), ...(await toolbar(page).getByRole('button').all())];
    const rects = await Promise.all(boxes.map(rect));
    expect(rects).toHaveLength(9);
    for (const r of rects) near(r.height, 36, 'height');
    expect(new Set(rects.map((r) => Math.round(r.top))).size).toBe(1);
    const [input, all, pending, , importButton, exportButton, , , primary] = rects as [Rect, Rect, Rect, Rect, Rect, Rect, Rect, Rect, Rect];
    near(all.left - input.right, 16, 'search to pills');
    near(pending.left - all.right, 8, 'pill to pill');
    near(exportButton.left - importButton.right, 8, 'button to button');
    const area = await rect(scroller(page));
    near(primary.right, area.right, 'the primary ends where the table does');
    near(area.top - input.bottom, 12, 'commands to table');
    const path = await rect(page.getByRole('navigation', { name: 'Breadcrumb' }));
    near(input.top - path.bottom, 16, 'path to commands');
    await noOverflow(page);
  });

  test('as the room goes the primary stays where it is and the others go into the menu', async ({ page }) => {
    await open(page, 1280);
    await page.setViewportSize({ width: 800, height: 720 });
    await expect(toolbar(page).getByRole('button')).toHaveText(['Actions', 'New record']);
    near((await rect(button(page, 'New record'))).right, (await rect(scroller(page))).right, 'the end');
    expect(await rowsOf(search(page), button(page, 'Actions'))).toBe(1);
  });

  test('the text of the search is on one line with those of the pills and of the buttons, after a decorative icon', async ({ page }) => {
    await open(page, 1280);
    const icon = search(page).locator('xpath=following-sibling::*[name()="svg"]');
    await expect(icon).toHaveAttribute('aria-hidden', 'true');
    const [i, input] = [await rect(icon), await rect(search(page))];
    near(i.left - input.left, 12, 'icon');
    near(i.width, 16, 'icon size');
    near(i.y, input.y, 'icon centre');
    const padding = await search(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.paddingInlineStart, s.borderInlineStartWidth].reduce((sum, v) => sum + parseFloat(v), 0);
    });
    expect(padding).toBe(38);
    // The icon never takes a press from the field.
    await page.mouse.click(i.x, i.y);
    await expect(search(page)).toBeFocused();
  });

  test('the title is the last node of the path: 20/28 semibold, on the baseline of the others', async ({ page }) => {
    await open(page, 1280);
    const path = page.getByRole('navigation', { name: 'Breadcrumb' });
    const title = path.locator('[aria-current="page"]');
    await expect(title).toHaveCSS('font-size', '20px');
    await expect(title).toHaveCSS('line-height', '28px');
    await expect(title).toHaveCSS('font-weight', '600');
    // Liberation Sans or any other: the baseline is measured with an empty inline-block at the end of the text.
    const baseline = (l: Locator) =>
      l.evaluate((el) => {
        const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0';
        text.parentElement!.append(probe);
        const { bottom } = probe.getBoundingClientRect();
        probe.remove();
        return bottom;
      });
    near(await baseline(title), await baseline(page.getByRole('link', { name: 'Inventory' })), 'baseline');
    await expect(page.getByRole('heading', { name: 'Records' })).toHaveCount(1);
  });

  test('one solid blue: the checked pill is a tint with a blue border and text, still set apart in forced colours', async ({ page }) => {
    await open(page, 1280);
    const colours = (name: string) => page.getByRole('radio', { name }).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopColor]);
    const primary = await button(page, 'New record').evaluate((el) => getComputedStyle(el).backgroundColor);
    const [fill, border] = await colours('All');
    expect(fill).not.toBe(primary);
    expect(fill).not.toBe((await colours('Pending'))[0]);
    expect(border).toBe(primary);
    await expectNoA11yViolations(page);
    await page.emulateMedia({ forcedColors: 'active' });
    expect((await colours('All'))[0]).not.toBe((await colours('Pending'))[0]);
  });
});

test.describe('List Report: the commands of a phone', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const width of [320, 375]) {
    test(`${width}px: the path, the search with its filters, the actions; 44px tall, the two actions as wide as each other`, async ({ page }) => {
      await open(page, width, '', 667);
      const boxes = [search(page), button(page, 'Filters'), button(page, 'Actions'), button(page, 'New record')];
      const [input, filters, actions, primary] = (await Promise.all(boxes.map(rect))) as [Rect, Rect, Rect, Rect];
      for (const r of [input, filters, actions, primary]) near(r.height, 44, 'height');
      expect(await rowsOf(...boxes)).toBe(2);
      near(actions.width, primary.width, 'equal widths');
      expect(primary.left).toBeGreaterThan(actions.right);
      near(primary.left - actions.right, 8, 'button to button');
      near(filters.left - input.right, 8, 'search to filters');
      near(actions.top - input.bottom, 8, 'row to row');
      const area = await rect(scroller(page));
      near(area.top - primary.bottom, 12, 'commands to table');
      near(actions.left, area.left, 'start');
      near(primary.right, area.right, 'end');
      const path = page.getByRole('navigation', { name: 'Breadcrumb' });
      near(input.top - (await rect(path)).bottom, 12, 'path to commands');
      await expect(path.locator('[aria-current="page"]')).toHaveCSS('font-size', '16px');
      await noOverflow(page);
    });
  }

  test('the panels of the filters and of the actions have the same head', async ({ page }) => {
    await open(page, 375, '', 667);
    const head = async (panel: Locator, name: string, close: Locator) => {
      await expect(panel).toBeVisible();
      await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const [p, x] = [await rect(panel), await rect(close)];
      const title = panel.getByText(name, { exact: true });
      const t = await textRect(title);
      const style = await title.evaluate((el) => {
        const line = el.parentElement!;
        const s = getComputedStyle(el);
        return [s.fontSize, s.lineHeight, s.fontWeight, getComputedStyle(line).borderBottomColor, line.getBoundingClientRect().height];
      });
      const glyph = await close.locator('svg').evaluate((el) => [getComputedStyle(el).color, el.getBoundingClientRect().width]);
      const edges = await panel.evaluate((el) => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).boxShadow !== 'none']);
      return { style, glyph, edges, mark: await markFromEnd(close, panel), title: Math.round(t.left), size: [x.width, x.height], x: Math.round(p.right - x.right), y: Math.round(x.top - p.top) };
    };
    await button(page, 'Filters').tap();
    const filtersPanel = page.getByRole('dialog');
    const filters = await head(filtersPanel, 'Filters', filtersPanel.getByRole('button', { name: /Close/ }));
    expect(filters.title).toBe(16);
    expect(filters.size).toEqual([44, 44]);
    expect(filters.glyph).toEqual(['rgb(29, 45, 62)', 20]);
    expect(filters.style.slice(0, 3)).toEqual(['20px', '28px', '600']);
    // No line around the panel, but in forced colours.
    expect(await filtersPanel.evaluate((el) => getComputedStyle(el).outlineColor)).toBe('rgba(0, 0, 0, 0)');
    near((await rect(page.getByRole('radio', { name: 'All' }))).left, 16, 'the pills start where the title does');
    near((await rect(page.getByRole('radio', { name: 'All' }))).height, 44, 'pill height');
    await filtersPanel.getByRole('button', { name: /Close/ }).tap();
    await expect(filtersPanel).toHaveCount(0);

    await button(page, 'Actions').tap();
    const menu = page.getByRole('menu');
    expect(await head(menu, 'Actions', menu.getByRole('menuitem', { name: 'Close' }))).toEqual(filters);
    // The mark ends where the bin of the dangerous action does, inside the 16px margin of the panel.
    near(filters.mark, await markFromEnd(menu.getByRole('menuitem', { name: 'Delete all…' }).locator('svg'), menu), 'the bin');
  });

  test('right to left, the marks of the two panels are on one line too', async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('dir', 'rtl')));
    await open(page, 375, '', 667);
    await button(page, 'Filters').tap();
    const panel = page.getByRole('dialog');
    const close = panel.getByRole('button', { name: /Close/ });
    const ofFilters = await markFromEnd(close, panel);
    await close.tap();
    await button(page, 'Actions').tap();
    const menu = page.getByRole('menu');
    near(ofFilters, await markFromEnd(menu.getByRole('menuitem', { name: 'Close' }), menu), 'the close of the menu');
    near(ofFilters, await markFromEnd(menu.getByRole('menuitem', { name: 'Delete all…' }).locator('svg'), menu), 'the bin');
  });

  test('a dangerous action of the menu is marked by a bin at its end: the texts stay aligned', async ({ page }) => {
    await open(page, 375, '', 667);
    await button(page, 'Actions').tap();
    const danger = page.getByRole('menuitem', { name: 'Delete all…' });
    await danger.evaluate((el) => Promise.all(el.closest('[role=menu]')!.getAnimations().map((a) => a.finished)));
    const bin = danger.locator('svg');
    await expect(bin).toHaveAttribute('aria-hidden', 'true');
    near((await textRect(danger)).left, (await textRect(page.getByRole('menuitem', { name: 'Print' }))).left, 'text');
    near((await rect(danger)).right - (await rect(bin)).right, 12, 'the padding of the item');
    expect(await danger.evaluate((el) => getComputedStyle(el, '::before').content)).toBe('none');
  });

  test('a pill chosen in the panel narrows the list; a report that becomes wide closes the panel', async ({ page }) => {
    await open(page, 375, '', 667);
    await button(page, 'Filters').tap();
    await page.getByRole('radio', { name: 'Pending' }).tap();
    await page.setViewportSize({ width: 1024, height: 667 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Pending' })).toBeFocused();
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(button(page, 'Filters (1)')).toBeVisible();
  });

  test('the page scrolls: the bar sticks to the bottom of the screen and the row just selected stays above it', async ({ page }) => {
    await open(page, 375, 'flow:!true', 667);
    const row = rowBox(page, 'REC-00013');
    // At the very bottom of the screen, where the bar is going to be.
    await row.evaluate((el) => el.closest('tr')!.scrollIntoView({ block: 'end' }));
    await row.tap();
    const b = await rect(bar(page));
    near(b.bottom, 667, 'the bottom of the screen');
    expect((await rect(page.locator('tr', { has: row }))).bottom).toBeLessThanOrEqual(b.top + 1);
    await page.evaluate(() => window.scrollBy(0, 300));
    near((await rect(bar(page))).bottom, 667, 'the bottom of the screen');
  });
});

test.describe('List Report: the selection bar', () => {
  for (const width of WIDTHS) {
    test.describe(`${width}px`, () => {
      if (width < 768) test.use({ hasTouch: true, isMobile: true });

      test('the foot of the table: one row, as wide as it, with no gap; nothing above moves', async ({ page }) => {
        await open(page, width);
        await expect(bar(page)).toHaveCount(0);
        const before = await rect(scroller(page));
        await rowBox(page, 'REC-00002').click();
        await expect(bar(page)).toBeVisible();
        const [b, area] = [await rect(bar(page)), await rect(scroller(page))];
        near(area.top, before.top, 'the top of the table');
        near(b.bottom, before.bottom, 'the bottom of the report');
        // Over the border of the last row: one line.
        near(area.bottom - b.top, 1, 'no gap');
        near(b.left, area.left, 'start');
        near(b.right, area.right, 'end');
        const size = width < 768 ? 44 : 36;
        near(b.height, 1 + 8 + size + 8, 'one row');
        const primary = bar(page).getByRole('button').last();
        near(b.right - (await rect(primary)).right, 8, 'the end of the row');
        near((await rect(clear(page))).x, (await rect(rowBox(page, 'REC-00002'))).x, 'the column of the checkboxes');
        near((await textRect(page.locator('[data-rop-selection-count]'))).left, (await textRect(page.getByRole('cell', { name: 'REC-00002', exact: true }))).left, 'the first column');
        expect(await bar(page).evaluate((el) => ['Top', 'Right', 'Bottom', 'Left'].map((s) => getComputedStyle(el).getPropertyValue(`border-${s.toLowerCase()}-width`)))).toEqual(['1px', '0px', '0px', '0px']);
        await expect(bar(page).getByRole('button').last()).toHaveText(width === 320 ? 'More' : 'Approve');
        await holds(bar(page));
        await noOverflow(page);
      });

      for (const bulk of ['data', 'free', 'none']) {
        test(`a long count, ${bulk} actions: the number is readable, the rest gives way, nothing sticks out`, async ({ page }) => {
          await open(page, width, `bulk:${bulk};search:!true`);
          await hideOne(page);
          await search(page).fill('REC-00002');
          await search(page).press('Enter');
          await expect(page.locator('[data-rop-selection-count]')).toHaveText(LONG);
          const c = await rect(page.locator('[data-rop-selection-count]'));
          expect(c.width).toBeGreaterThan(70);
          if (bulk !== 'free') expect((await rect(bar(page))).height).toBeLessThanOrEqual(61);
          // Whole when there is room.
          if (bulk === 'none' || width >= 768) expect(await page.locator('[data-rop-selection-count]').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
          await holds(bar(page));
          await noOverflow(page);
          // No button over the count, nor over another one.
          const rects = await Promise.all([clear(page), page.locator('[data-rop-selection-count]'), ...(await bar(page).getByRole('button').all()).slice(1)].map(rect));
          for (const [i, r] of rects.entries()) for (const other of rects.slice(i + 1)) expect(r.right <= other.left + 0.5 || r.bottom <= other.top + 0.5).toBe(true);
        });
      }
    });
  }

  test('right to left: the same, mirrored', async ({ page }) => {
    await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => document.documentElement.setAttribute('dir', 'rtl')));
    await open(page, 1280);
    await rowBox(page, 'REC-00002').click();
    const [b, area] = [await rect(bar(page)), await rect(scroller(page))];
    near(b.right, area.right, 'start');
    near((await rect(clear(page))).x, (await rect(rowBox(page, 'REC-00002'))).x, 'the column of the checkboxes');
    near((await textRect(page.locator('[data-rop-selection-count]'))).right, (await textRect(page.getByRole('cell', { name: 'REC-00002', exact: true }))).right, 'the first column');
    near((await rect(button(page, 'Approve'))).left - b.left, 8, 'the end of the row');
    near((await rect(button(page, 'New record'))).left, area.left, 'the primary at the end');
    expect((await rect(search(page))).right).toBeGreaterThan((await rect(page.getByRole('radio', { name: 'All' }))).right);
  });

  test('the keyboard: clear first, then the actions; its name is also a tooltip', async ({ page }) => {
    await open(page, 1280);
    await rowBox(page, 'REC-00002').click();
    await clear(page).focus();
    await page.keyboard.press('Tab');
    await expect(button(page, 'Assign')).toBeFocused();
    await page.keyboard.press('End');
    await expect(button(page, 'Approve')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(clear(page)).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('Clear selection');
    await expectNoA11yViolations(page);
    await page.keyboard.press('Enter');
    await expect(bar(page)).toHaveCount(0);
    await expect(allBox(page)).toBeFocused();
  });

  test('a dialog opened from the menu of the bar: cancelled, the focus is back; confirmed, it goes where "Clear selection" puts it', async ({ page }) => {
    await open(page, 1280);
    await rowBox(page, 'REC-00002').click();
    for (const answer of ['Cancel', 'Delete']) {
      await button(page, 'More').focus();
      await page.keyboard.press('Enter');
      await page.getByRole('menuitem', { name: 'Delete…' }).press('Enter');
      await page.getByRole('dialog', { name: 'Delete the selected records?' }).getByRole('button', { name: answer }).press('Enter');
      await expect(page.getByRole('dialog', { name: 'Delete the selected records?' })).toHaveCount(0);
      await expect(answer === 'Cancel' ? button(page, 'More') : allBox(page)).toBeFocused();
    }
    await expect(bar(page)).toHaveCount(0);
  });

  test('the last row in view stays in view when it is selected', async ({ page }) => {
    await open(page, 1280);
    const area = await rect(scroller(page));
    const row = page.locator('tbody tr').nth(30);
    await row.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    near((await rect(row)).bottom, area.bottom, 'at the bottom');
    await row.getByRole('checkbox').click();
    expect((await rect(row)).bottom).toBeLessThanOrEqual((await rect(bar(page))).top + 1.5);
  });
});

test.describe('List Report: the count and the states', () => {
  for (const width of WIDTHS) {
    test(`${width}px: no count at rest; narrowed, small and muted, 8px under the table; a selection takes its place`, async ({ page }) => {
      await open(page, width);
      await expect(count(page)).toHaveCount(0);
      const before = await rect(scroller(page));
      await search(page).fill('Plan');
      await search(page).press('Enter');
      await expect(count(page)).toHaveText(/^\d+ of 200$/);
      await expect(count(page)).toHaveCSS('font-size', '12px');
      const area = await rect(scroller(page));
      near(area.top, before.top, 'the table does not move');
      near((await rect(count(page))).top - area.bottom, 8, 'under the table');
      near((await textRect(count(page))).left, (await rect(allBox(page))).left, 'where the checkbox starts');
      await rowBox(page, 'REC-00001').click();
      await expect(count(page)).toHaveCount(0);
      await expect(bar(page)).toBeVisible();
      near((await rect(scroller(page))).top, before.top, 'the table does not move');
    });

    test(`${width}px: loading, empty and data have the table in the same box`, async ({ page }) => {
      await open(page, width);
      const data = await rect(scroller(page));
      for (const args of ['status:loading', 'rowCount:0', 'status:error']) {
        await open(page, width, args);
        const state = await rect(scroller(page));
        for (const side of ['left', 'right', 'top', 'bottom'] as const) near(state[side], data[side], `${args} ${side}`);
        await noOverflow(page);
      }
    });
  }
});
