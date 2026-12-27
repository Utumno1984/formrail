import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { docsPreviewTable, measureTable, type TableMeasure } from './helpers/story-table';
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
const STATUS = 'data-cell-presets--status';
const YES_NO = 'data-cell-presets--yes-no';
const STATUS_NP = 'data-cell-presets--status-no-play';
const YES_NO_NP = 'data-cell-presets--yes-no-no-play';
const LINK = 'data-cell-presets--link';
const TAGS = 'data-cell-presets--tags';
const LINK_NP = 'data-cell-presets--link-no-play';
const TAGS_NP = 'data-cell-presets--tags-no-play';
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
  ['status', STATUS_NP],
  ['yes / no', YES_NO_NP],
  ['link', LINK_NP],
  ['tags', TAGS_NP],
] as const) {
  test(`${preset}: every row has the fixed height`, async ({ page }) => {
    await gotoStory(page, story);
    await expectFixedRowHeights(page);
    await page.setViewportSize(MOBILE_VIEWPORT);
    await expectFixedRowHeights(page);
  });
}

for (const story of [NUMBER, EMPTY, DATE, DATE_TIME, STATUS, YES_NO, LINK, TAGS]) {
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
    // On the narrow screen both texts are cut (on the desktop one the time column has room for it: see the test of the longest styles).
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

/** How far the table scrolls sideways inside its own scroller. */
const tableOverflow = (page: Page) =>
  page.locator('#storybook-root table').evaluate((table) => table.parentElement!.scrollWidth - table.parentElement!.clientWidth);

test('date, status, yes / no, link, tags: the table does not scroll sideways at 375 px', async ({ page }) => {
  await page.setViewportSize(MOBILE_VIEWPORT);
  for (const story of [DATE_NP, STATUS_NP, YES_NO_NP, LINK_NP, TAGS_NP]) {
    await gotoStory(page, story);
    await expect(rows(page)).toHaveCount(ROWS);
    expect(await tableOverflow(page), story).toBeLessThanOrEqual(0);
  }
});

const STATUS_SELECT_NP = 'data-cell-presets--status-selectable-no-play';
const EXAMPLE = 'data-cell-presets--example';
const CATALOGUE_NP = 'floorplans-list-report--use-case-ecommerce-product-catalogue-no-play';
/** The values made to be longer than their column or their box: the only texts of the presets that may be cut. */
const LONGER_THAN_THE_COLUMN = /1,234,567,890,123|^Waiting for the approval|^Pellegrini Packaging|Needs the approval of the regional team/;

/** The table fills its container, does not scroll sideways, and cuts no header and no text (but the ones above). */
function expectWholeAndFull(measured: TableMeasure, where: string) {
  expect(measured.table, `${where}: table width`).toBeGreaterThanOrEqual(measured.container - 1);
  expect(measured.overflow, `${where}: overflow`).toBeLessThanOrEqual(0);
  expect(measured.cut.filter((text) => !LONGER_THAN_THE_COLUMN.test(text)), `${where}: cut texts`).toEqual([]);
}

// The columns each story shows at each viewport: as many as fit with their whole text.
const VIEWPORTS_TO_VISIT = [1280, 1024, 768, 641, 375] as const;
const REQUEST = ['Name', 'Status', 'Requester', 'Team', 'Total'];
const PAYMENT = ['Name', 'Paid', 'Requester', 'Team', 'Total'];
const SUPPLIER = ['Name', 'Supplier', 'Owner', 'Team'];
const TAGGED = ['Name', 'Tags', 'Owner', 'Team'];
const DUE = ['Name', 'Due', 'Updated', 'Owner'];
const UPDATE = ['Name', 'Updated', 'Owner', 'Team'];
const AMOUNT = ['Name', 'Team', 'Region', 'Amount'];
const OWNER = ['Name', 'Owner', 'Team', 'Amount'];
const SHOWN: Record<string, readonly string[][]> = {
  [NUMBER_NP]: [AMOUNT, AMOUNT, AMOUNT, AMOUNT, ['Name', 'Amount']],
  [EMPTY_NP]: [OWNER, OWNER, OWNER, OWNER, ['Name', 'Owner', 'Amount']],
  [DATE_NP]: [DUE, DUE, DUE, DUE, DUE.slice(0, 3)],
  [DATE_TIME_NP]: [UPDATE, UPDATE, UPDATE, UPDATE, UPDATE.slice(0, 2)],
  [STATUS_NP]: [REQUEST, REQUEST, REQUEST, REQUEST.slice(0, 4), REQUEST.slice(0, 2)],
  [STATUS_SELECT_NP]: [REQUEST, REQUEST, REQUEST.slice(0, 4), REQUEST.slice(0, 3), REQUEST.slice(0, 2)],
  [YES_NO_NP]: [PAYMENT, PAYMENT, PAYMENT, PAYMENT.slice(0, 4), PAYMENT.slice(0, 2)],
  [LINK_NP]: [SUPPLIER, SUPPLIER, SUPPLIER, SUPPLIER.slice(0, 3), SUPPLIER.slice(0, 2)],
  [TAGS_NP]: [TAGGED, TAGGED, TAGGED, TAGGED.slice(0, 3), TAGGED.slice(0, 2)],
};

for (const [story, shown] of Object.entries(SHOWN)) {
  test(`${story}: from 1280 to 375 px the table fills its container, with balanced columns and whole texts`, async ({ page }) => {
    const table = page.locator('#storybook-root table');
    for (const [index, width] of VIEWPORTS_TO_VISIT.entries()) {
      await page.setViewportSize({ width, height: 812 });
      if (index === 0) await gotoStory(page, story);
      await expect(rows(page)).toHaveCount(ROWS);
      // The columns follow the container on a resize, without a reload.
      await expect.poll(async () => (await measureTable(table)).headers, { message: `${story} at ${width}` }).toEqual(shown[index]);
      const measured = await measureTable(table);
      expectWholeAndFull(measured, `${story} at ${width}`);
      if (width >= 768) expect(measured.widest, `${story} at ${width}: widest column`).toBeLessThan(measured.table / 2);
    }
  });
}

for (const width of [1280, 768, 641]) {
  // The preview of a Docs page is much narrower than the window: the columns follow the preview.
  test(`Docs page at ${width} px: every preset fills its preview, with no scroll and whole texts`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/iframe.html?id=data-cell-presets--docs&viewMode=docs');
    // The first story of a Docs page has an id of its own.
    for (const story of [`${EXAMPLE}--primary`, NUMBER, EMPTY, DATE, DATE_TIME, STATUS, YES_NO, LINK, TAGS, STATUS_SELECT_NP]) {
      const table = await docsPreviewTable(page.locator(`[id="story--${story}-inner"]`));
      const measured = await measureTable(table);
      expect(measured.container, `${story}: preview narrower than the window`).toBeLessThan(width - 100);
      expect(measured.headers.length, `${story}: columns`).toBeGreaterThanOrEqual(3);
      expectWholeAndFull(measured, `${story} in Docs at ${width}`);
    }
  });
}

test('the example and the catalogue fill their container at 1280, 768 and 375 px', async ({ page }) => {
  for (const [story, args] of [[EXAMPLE], [CATALOGUE_NP], [CATALOGUE_NP, 'nameWidth:240']] as const) {
    await gotoStory(page, story, args);
    await expect(rows(page).first()).toBeVisible();
    for (const width of [1280, 768, 375]) {
      await page.setViewportSize({ width, height: 812 });
      // With a fixed width for the product name, another column absorbs the free space.
      await expect
        .poll(async () => {
          const { table, container } = await measureTable(page.locator('#storybook-root table'));
          return table - container;
        }, { message: `${story} ${args ?? ''} at ${width}: table minus container` })
        .toBeGreaterThanOrEqual(-1);
    }
  }
});

test('date: at 320 px the dates stay whole, and the table scrolls by a few pixels at most', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoStory(page, DATE_NP);
  await expect(rows(page)).toHaveCount(ROWS);
  const measured = await measureTable(page.locator('#storybook-root table'));
  expect(measured.cut).toEqual([]);
  expect(measured.overflow).toBeLessThanOrEqual(8);
});

test('the example shares its width: equal columns beside the total, no cut text, and no scroll down to 500 px', async ({ page }) => {
  await gotoStory(page, EXAMPLE);
  await expect(rows(page).first()).toBeVisible();
  const table = page.locator('#storybook-root table');
  for (const width of [1280, 768, 641, 500, 375]) {
    await page.setViewportSize({ width, height: 812 });
    // The padding of the page: the table does not touch its edges.
    await expect.poll(async () => (await measureTable(table)).container, { message: `at ${width}` }).toBe(width - 32);
    const [order, buyer, due] = await table.locator('thead th').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width));
    expect(Math.abs(order! - buyer!), `at ${width}: Order and Buyer`).toBeLessThanOrEqual(1);
    expect(Math.abs(due! - buyer!), `at ${width}: Due and Buyer`).toBeLessThanOrEqual(1);
    const measured = await measureTable(table);
    expect(measured.cut, `at ${width}: cut texts`).toEqual([]);
    // Four columns do not fit on a phone: the table scrolls there.
    if (width >= 500) expect(measured.overflow, `at ${width}: overflow`).toBeLessThanOrEqual(0);
  }
});

for (const args of ['dateStyle:short', 'timeStyle:medium', 'dateStyle:long', 'timeStyle:long', 'dateStyle:long;timeStyle:long']) {
  test(`date with time, ${args}: the column is as wide as its texts need, and the other columns stay`, async ({ page }) => {
    await gotoStory(page, DATE_TIME_NP, args);
    const table = page.locator('#storybook-root table');
    for (const width of [1280, 768]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => (await measureTable(table)).container).toBe(width - 32);
      const measured = await measureTable(table);
      expect(measured.headers, `at ${width}`).toEqual(UPDATE);
      expectWholeAndFull(measured, `${args} at ${width}`);
      expect(measured.widest, `at ${width}: widest column`).toBeLessThan(measured.table / 2);
    }
  });
}

test('a scrollbar that takes space is not counted as room for the columns', async ({ playwright, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has a switch for the scrollbars that take space');
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    // 1082 px, the first width with the supplier, less the scrollbar.
    const page = await browser.newPage({ baseURL, viewport: { width: 1082 + 32, height: 800 } });
    await gotoStory(page, CATALOGUE_NP);
    await expect(rows(page).first()).toBeVisible();
    const measured = await measureTable(page.locator('#storybook-root table'));
    expect(measured.container, 'the scrollbar takes space').toBeLessThan(1082);
    expect(measured.headers).not.toContain('Supplier');
    expect(measured.cut).toEqual([]);

    // Just above the first width with the category (820 px): "fasteners" finds 18 rows with that column and one
    // without it, so columns chosen on the presence of the scrollbar would come and go at every frame.
    await page.setViewportSize({ width: 827 + 32, height: 800 });
    await page.locator('#storybook-root input').first().fill('fasteners');
    await expect(rows(page)).toHaveCount(1);
    const seen = await page.evaluate(async () => {
      const headers = new Set<string>();
      for (let frame = 0; frame < 60; frame += 1) {
        await new Promise(requestAnimationFrame);
        headers.add([...document.querySelectorAll('#storybook-root thead th')].map((th) => th.textContent).join('|'));
      }
      return [...headers];
    });
    expect(seen, 'the columns stay the same').toHaveLength(1);
  } finally {
    await browser.close();
  }
});

// The language and the time zone change the length too: in German the name of the Los Angeles zone is the longest.
for (const args of [
  'dateStyle:full;timeStyle:full',
  'dateStyle:short;timeStyle:full;locale:de-DE;timeZone:Los Angeles',
  'dateStyle:full;timeStyle:full;locale:de-DE;timeZone:Los Angeles',
  'dateStyle:full;timeStyle:full;locale:ja-JP;timeZone:Los Angeles',
]) {
  test(`date with time, ${args}: whole at 1280 and 1024 px, the other columns included`, async ({ page }) => {
    await gotoStory(page, DATE_TIME_NP, args);
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 800 });
      await expect.poll(async () => (await measureTable(page.locator('#storybook-root table'))).container).toBe(width - 32);
      const measured = await measureTable(page.locator('#storybook-root table'));
      expect(measured.headers).toEqual(UPDATE);
      expectWholeAndFull(measured, `${args} at ${width}`);
    }
  });
}

for (const [name, args] of [
  ['badge', 'variant:badge'],
  ['dot', 'variant:dot'],
] as const) {
  test(`status ${name}: a label longer than the column is cut, with a tooltip on hover only`, async ({ page }) => {
    await gotoStory(page, STATUS_NP, args);
    await expectFixedRowHeights(page);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    const text = page.getByText(/^Waiting for the approval/);
    const measured = await text.evaluate((node) => ({
      cut: node.scrollWidth > node.clientWidth,
      right: node.getBoundingClientRect().right,
      cellRight: node.closest('td')!.getBoundingClientRect().right,
    }));
    expect(measured.cut).toBe(true);
    expect(measured.right).toBeLessThanOrEqual(measured.cellRight);
    await text.hover();
    await expect(page.getByRole('tooltip')).toHaveText((await text.textContent())!);
    // The icon (badge) or the dot keeps its box beside the cut label.
    const mark = rows(page).filter({ hasText: 'Amber' }).locator(name === 'dot' ? '[data-rop-status-dot]' : 'svg');
    expect((await mark.boundingBox())!.width).toBeGreaterThan(7);
  });
}

test('yes / no: a label longer than the column is cut, with a tooltip on hover only', async ({ page }) => {
  const long = 'Paid in full by the customer before the due date';
  await gotoStory(page, YES_NO_NP, `labels.yes:${long};labels.no:Not paid by the customer yet at all`);
  await expectFixedRowHeights(page);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  const text = rows(page).filter({ hasText: 'Amber' }).getByText(long);
  const measured = await text.evaluate((node) => ({
    cut: node.scrollWidth > node.clientWidth,
    overflow: getComputedStyle(node).textOverflow,
    right: node.getBoundingClientRect().right,
    cellRight: node.closest('td')!.getBoundingClientRect().right,
  }));
  expect(measured.cut).toBe(true);
  expect(measured.overflow).toBe('ellipsis');
  expect(measured.right).toBeLessThanOrEqual(measured.cellRight);
  await text.hover();
  await expect(page.getByRole('tooltip')).toHaveText(long);
});

/** WCAG contrast of each dot against what is painted behind it (row and cell backgrounds, composited). */
const dotContrasts = (page: Page) =>
  page.locator('[data-rop-status-dot]').evaluateAll((dots) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const paint = (colors: string[]) => {
      canvas.fillStyle = '#fff';
      canvas.fillRect(0, 0, 1, 1);
      for (const color of colors) {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
      }
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    return dots.map((dot) => {
      const behind: string[] = [];
      for (let node = dot.parentElement; node; node = node.parentElement) behind.unshift(getComputedStyle(node).backgroundColor);
      const [a, b] = [luminance(paint(behind)), luminance(paint([...behind, getComputedStyle(dot).backgroundColor]))];
      return {
        tone: dot.getAttribute('data-rop-status-dot')!,
        ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        behind: paint(behind).join(),
      };
    });
  });

test('status: dot contrast', async ({ page }) => {
  await gotoStory(page, 'data-cell-presets--status-selectable-no-play', 'variant:dot');
  await expect(rows(page)).toHaveCount(ROWS);
  const check = async () => {
    const dots = await dotContrasts(page);
    expect(new Set(dots.map((dot) => dot.tone))).toEqual(new Set(['neutral', 'info', 'success', 'warning', 'error']));
    for (const dot of dots) expect(dot.ratio, `${dot.tone} on ${dot.behind}`).toBeGreaterThanOrEqual(3);
    return dots;
  };
  const rest = await check();
  const first = rows(page).first();
  await first.hover();
  await expect.poll(async () => (await dotContrasts(page))[0]!.behind).not.toBe(rest[0]!.behind);
  await check();
  await first.getByRole('checkbox').check();
  await page.mouse.move(0, 0);
  await expect.poll(async () => (await dotContrasts(page))[0]!.behind).not.toBe(rest[0]!.behind);
  await check();
});

test('status and yes / no: the dot and the icons stay visible in forced colours; the dot starts the line in RTL', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, STATUS_NP, 'variant:dot');
  for (const dot of await dotContrasts(page)) expect(dot.ratio, dot.tone).toBeGreaterThanOrEqual(3);
  await page.locator('#storybook-root').evaluate((root) => root.setAttribute('dir', 'rtl'));
  const amber = rows(page).filter({ hasText: 'Amber' });
  const dot = (await amber.locator('[data-rop-status-dot]').boundingBox())!;
  const text = (await amber.getByText(/^Waiting/).boundingBox())!;
  expect(dot.x).toBeGreaterThanOrEqual(text.x + text.width);

  await gotoStory(page, YES_NO_NP, 'variant:icon');
  const icon = rows(page).filter({ hasText: 'Amber' }).getByRole('img', { name: 'Yes' });
  await expect(icon).toBeVisible();
  const colours = await icon.evaluate((svg) => [getComputedStyle(svg).color, getComputedStyle(svg.closest('td')!).color]);
  expect(colours[0]).toBe(colours[1]);
});
