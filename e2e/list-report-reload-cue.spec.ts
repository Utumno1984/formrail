import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

const PLAYGROUND = 'data-listreporttable--playground';
const SERVER_RACES = 'floorplans-list-report--server-side-pagination-races-no-play';
const SERVER_QUICK = 'floorplans-list-report--server-side-pagination-short-no-play';
const EPS = 1;

const line = (page: Page): Locator => page.locator('[data-rop-reload] [role="progressbar"]');
const scroller = (page: Page): Locator => page.getByTestId('scroller');

/** The line ends with the header, is 2px tall, as wide as the visible part of the scroller, and painted over the header. */
async function expectLineUnderHeader(page: Page): Promise<void> {
  await expect(line(page)).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((eps) => {
        const layer = document.querySelector('[data-rop-reload]') as HTMLElement;
        const bar = layer.firstElementChild as HTMLElement;
        const box = layer.parentElement as HTMLElement;
        const header = box.querySelector('thead th') as HTMLElement;
        const b = bar.getBoundingClientRect();
        const h = header.getBoundingClientRect();
        const left = box.getBoundingClientRect().left + box.clientLeft;
        // Without pointer events the line cannot be hit: they are given back for the probe.
        bar.style.pointerEvents = 'auto';
        const x = Math.min(Math.max(b.left + b.width / 2, 1), window.innerWidth - 2);
        const top = document.elementFromPoint(x, b.top + b.height / 2);
        bar.style.pointerEvents = '';
        const off: string[] = [];
        if (Math.abs(b.bottom - h.bottom) > eps) off.push(`bottom ${b.bottom} header ${h.bottom}`);
        if (Math.abs(b.height - 2) > eps) off.push(`height ${b.height}`);
        if (Math.abs(b.left - left) > eps) off.push(`left ${b.left} scroller ${left}`);
        if (Math.abs(b.width - box.clientWidth) > eps) off.push(`width ${b.width} scroller ${box.clientWidth}`);
        if (!top || !bar.contains(top)) off.push(`covered by ${top?.tagName}`);
        return off.join('; ');
      }, EPS),
    )
    .toBe('');
}

for (const [width, height] of [
  [1280, 800],
  [375, 667],
] as const) {
  test(`${width}px: the line is at the bottom edge of the header and takes no room`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoStory(page, PLAYGROUND, 'status:ready');
    // Not `x`: the play of the ready table ends scrolled sideways on a narrow screen.
    const rows = async () => {
      const box = (await page.locator('#storybook-root tbody tr:not([aria-hidden])').first().boundingBox())!;
      return [box.y, box.width, box.height];
    };
    const before = await rows();
    await gotoStory(page, PLAYGROUND, 'status:loading');
    await expectLineUnderHeader(page);
    expect(await rows()).toEqual(before);
  });
}

for (const dir of ['ltr', 'rtl'] as const) {
  test(`${dir}: it stays with the header while the table scrolls both ways`, async ({ page }) => {
    await gotoStory(page, PLAYGROUND, `status:loading;containerWidth:360;maxHeight:300;dir:${dir}`);
    await expectLineUnderHeader(page);
    const towardsEnd = dir === 'rtl' ? -1 : 1;
    for (const [left, top] of [
      [120, 200],
      [10_000, 10_000],
    ] as const) {
      await scroller(page).evaluate((el, [x, y]) => el.scrollTo(x, y), [towardsEnd * left, top] as const);
      expect(await scroller(page).evaluate((el) => el.scrollTop > 0 && el.scrollLeft !== 0)).toBe(true);
      await expectLineUnderHeader(page);
    }
    // The shades of the hidden columns are as tall as before: the line is not taken for the table.
    await expect.poll(() => scroller(page).locator('[data-rop-overflow-edge="start"]').evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(200);
  });
}

test('it goes with the header when the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await gotoStory(page, PLAYGROUND, 'status:loading;maxHeight:4000');
  await expect(line(page)).toBeVisible();
  await page.mouse.wheel(0, 30);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expectLineUnderHeader(page);
});

test('it follows a header that grows', async ({ page }) => {
  await gotoStory(page, PLAYGROUND, 'status:loading');
  await expectLineUnderHeader(page);
  await page.locator('#storybook-root thead th').first().evaluate((el) => {
    (el as HTMLElement).style.height = '80px';
  });
  await expectLineUnderHeader(page);
});

test('the line is one level above the table and under the focus line of the scroller', async ({ page }) => {
  await gotoStory(page, PLAYGROUND, 'status:loading');
  await expect(line(page)).toBeVisible();
  const levels = await scroller(page).evaluate((el) => [el.querySelector('[data-rop-reload]')!, el.querySelector(':scope > table')!].map((node) => Number(getComputedStyle(node).zIndex)));
  expect(levels[0]).toBe(levels[1]! + 1);
  expect(levels[0]).toBeLessThan(0);
});

test('sorting from the keyboard keeps the focus on the header, and the line clears its focus line and the first row', async ({ page }) => {
  await gotoStory(page, PLAYGROUND, 'status:loading');
  const button = page.getByRole('button', { name: 'Amount' });
  await page.keyboard.press('Shift');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(button).toBeFocused();
  await expect(page.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'ascending');
  await expectLineUnderHeader(page);
  const gap = await button.evaluate((el) => {
    const cell = el.closest('th')!;
    const ring = getComputedStyle(cell, '::after');
    const bar = document.querySelector('[data-rop-reload] [role="progressbar"]')!.getBoundingClientRect();
    const firstRow = document.querySelector('#storybook-root tbody tr')!.getBoundingClientRect();
    // The line of the cell: drawn inside its `::after`, itself inset in the cell's padding box.
    const ringBottom = cell.getBoundingClientRect().bottom - parseFloat(getComputedStyle(cell).borderBottomWidth) - parseFloat(ring.bottom);
    return { ringStyle: ring.outlineStyle, aboveBar: bar.top - ringBottom, belowBar: firstRow.top - bar.bottom };
  });
  expect(gap.ringStyle).toBe('solid');
  expect(gap.aboveBar).toBeGreaterThanOrEqual(-0.01);
  expect(gap.belowBar).toBeGreaterThanOrEqual(-0.01);
});

test('it moves; under reduced motion it is still and as wide as the header', async ({ page }) => {
  await gotoStory(page, PLAYGROUND, 'status:loading');
  const fill = line(page).locator('[data-rop-progress-fill]');
  await expect(fill).toHaveCSS('animation-name', 'rop-progress-indeterminate');
  await expect(fill).toHaveCSS('background-image', 'none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(fill).toHaveCSS('animation-name', 'none');
  const [bar, part] = await Promise.all([line(page).boundingBox(), fill.boundingBox()]);
  expect(Math.abs(part!.width - bar!.width)).toBeLessThanOrEqual(EPS);
  expect(Math.abs(part!.x - bar!.x)).toBeLessThanOrEqual(EPS);
});

test('forced colours: the system colour', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, PLAYGROUND, 'status:loading');
  const colours = await line(page)
    .locator('[data-rop-progress-fill]')
    .evaluate((el) => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'Highlight';
      document.body.appendChild(probe);
      const system = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return [getComputedStyle(el).backgroundColor, system];
    });
  expect(colours[0]).toBe(colours[1]);
});

test('server pagination: the line shows while a slow page loads, with the rows and the controls usable', async ({ page }) => {
  await gotoStory(page, SERVER_RACES);
  const table = page.getByRole('table', { name: 'Records' });
  const firstCell = table.locator('tbody tr:not([aria-hidden]) td').first();
  await expect(firstCell).toHaveText('REC-00001');
  await expect(line(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Page 2', exact: true }).click();
  await expect(line(page)).toBeVisible();
  await expect(firstCell).toHaveText('REC-00001');
  await expect(page.getByRole('button', { name: 'Page 2', exact: true })).toBeFocused();
  await expect(table.getByRole('button').first()).toBeEnabled();
  await expect(firstCell).not.toHaveText('REC-00001');
  await expect(line(page)).toHaveCount(0);
});

test('server pagination: a quick answer shows no line', async ({ page }) => {
  await gotoStory(page, SERVER_QUICK);
  const table = page.getByRole('table', { name: 'Records' });
  const firstCell = table.locator('tbody tr:not([aria-hidden]) td').first();
  await expect(firstCell).toHaveText('REC-00001');
  await page.evaluate(() => {
    const w = window as unknown as { __lines: number };
    w.__lines = 0;
    new MutationObserver(() => {
      if (document.querySelector('[data-rop-reload]')) w.__lines += 1;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.getByRole('button', { name: 'Page 2', exact: true }).click();
  await expect(firstCell).not.toHaveText('REC-00001');
  expect(await page.evaluate(() => (window as unknown as { __lines: number }).__lines)).toBe(0);
});
