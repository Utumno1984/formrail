import { expect, test, type Locator, type Page } from '@playwright/test';
import { hitHeight } from './helpers/hit-height';
import { gotoStory } from './helpers/story';

// #1196: `StatusBadge` and the "+N" of `tagsCell` are 20px tall, no line, row or header grows for them, and the hit area
// of "+N" is larger than its drawing.
const BADGE = 'primitives-statusbadge--overview';
const TAGS = 'data-cell-presets--tags-no-play';
const STATUS = 'data-cell-presets--status-no-play';
const TONES = ['neutral', 'info', 'success', 'warning', 'error'];
/** The row pitch of the table: 44px of content, 2px of cell padding, the 1px line. */
const PITCH = 47;
/** What of it an app with `box-sizing: border-box` on every element counts inside the row height. */
const CELL_EXTRA = 3;
const AREA_FINE = 24;
/** Under a finger: the row height (44px) less `CELL_EXTRA`. */
const AREA_COARSE = 41;

const rows = (page: Page): Locator => page.locator('#storybook-root tbody tr:not([data-rop-filler])');
const row = (page: Page, name: string): Locator => rows(page).filter({ hasText: name });
const more = (page: Page, name = 'Amber'): Locator => row(page, name).getByRole('button');
const tooltip = (page: Page): Locator => page.getByRole('tooltip');
const heightOf = (locator: Locator) => locator.evaluate((el) => el.getBoundingClientRect().height);

async function openTable(page: Page, story = TAGS): Promise<void> {
  await gotoStory(page, story);
  await expect(rows(page)).toHaveCount(10);
}
const setRowHeight = (page: Page, value: string) =>
  page.locator('#storybook-root table').evaluate((table, v) => table.parentElement!.style.setProperty('--rop-list-report-row-height', v), value);
/** The reset of most CSS frameworks, in the app around the library. */
const resetBoxes = (page: Page) => page.addStyleTag({ content: '*, *::before, *::after { box-sizing: border-box }' });
const setRootFont = (page: Page, px: number) => page.evaluate((v) => void (document.documentElement.style.fontSize = `${v}px`), px);

/** Whether the point at (dx, dy) from the centre of "+N" belongs to it; `edge` starts from a side of its box instead. */
const hits = (button: Locator, dx: number, dy: number, edge: 'centre' | 'left' | 'right' = 'centre') =>
  button.evaluate(
    (el, p) => {
      const r = el.getBoundingClientRect();
      const x = p.edge === 'left' ? r.left : p.edge === 'right' ? r.right : (r.left + r.right) / 2;
      const hit = document.elementFromPoint(x + p.dx, (r.top + r.bottom) / 2 + p.dy);
      return !!hit && el.contains(hit);
    },
    { dx, dy, edge },
  );

test('every badge is 20px tall @engines', async ({ page }) => {
  await gotoStory(page, BADGE);
  for (const id of TONES.flatMap((tone) => [`tone-${tone}`, `tone-icon-${tone}`]).concat('line-badge', 'narrow-badge', 'dl-badge-inline', 'dl-badge-stacked')) {
    expect(Math.abs((await heightOf(page.getByTestId(id))) - 20), id).toBeLessThanOrEqual(0.1);
  }
  // A text that changes after the mount: the same height.
  const badge = page.getByTestId('tone-info');
  await badge.evaluate((el) => void (el.lastElementChild!.textContent = 'Waiting for a second approval'));
  expect(Math.abs((await heightOf(badge)) - 20)).toBeLessThanOrEqual(0.1);
});

/**
 * A copy of the body line of the story with a badge in it, and its height without the badge. `trunc` is a badge that holds
 * a `TruncatedText`, with its classes.
 */
const inLine = (page: Page, badge: string, style = '') =>
  page.getByTestId('line-plain').evaluate(
    (plain, { badge, style }) => {
      const line = plain.cloneNode(false) as HTMLElement;
      line.style.cssText = style;
      line.textContent = 'Record H ';
      plain.after(line);
      const before = line.getBoundingClientRect().height;
      const copy = document.querySelector(`[data-testid="${badge === 'trunc' ? 'tone-info' : badge}"]`)!.cloneNode(true) as HTMLElement;
      if (badge === 'trunc') copy.lastElementChild!.innerHTML = '<span class="block min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap">Active</span>';
      line.append(copy);
      const capital = document.createElement('span');
      capital.style.cssText = 'display: inline-block; width: 1px; height: 1cap';
      line.append(capital);
      const middle = (el: Element) => (el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2;
      const result = { before, after: line.getBoundingClientRect().height, offset: middle(copy) - middle(capital) };
      line.remove();
      return result;
    },
    { badge, style },
  );

test('a badge does not lengthen its line @engines', async ({ page }) => {
  await gotoStory(page, BADGE);
  for (const badge of ['tone-info', 'tone-icon-warning', 'trunc']) {
    const { before, after } = await inLine(page, badge);
    expect(before, badge).toBe(20);
    expect(Math.abs(after - before), badge).toBeLessThanOrEqual(0.5);
  }
  for (const layout of ['inline', 'stacked']) {
    const [text, status] = await page.getByTestId(`dl-${layout}`).locator('dd').evaluateAll((all) => all.map((dd) => dd.getBoundingClientRect().height));
    expect(Math.abs(status! - text!), layout).toBeLessThanOrEqual(0.5);
  }
  await gotoStory(page, 'data-descriptionlist--status-and-summary-visual');
  const [full, empty] = [await heightOf(page.getByTestId('status-full')), await heightOf(page.getByTestId('status-empty'))];
  expect(empty).toBe(20);
  expect(Math.abs(full - empty)).toBeLessThanOrEqual(0.5);
});

test('a badge in a title line @engines', async ({ page }) => {
  await gotoStory(page, BADGE);
  for (const badge of ['tone-info', 'tone-icon-warning']) {
    const { before, after, offset } = await inLine(page, badge, 'font-size: 1.25rem; line-height: 1.75rem; font-weight: 600');
    expect(before).toBe(28);
    expect(Math.abs(after - before), badge).toBeLessThanOrEqual(0.1);
    expect(Math.abs(offset), badge).toBeLessThanOrEqual(2);
  }
});

test('+N is as tall as the tags @engines', async ({ page }) => {
  await openTable(page);
  for (const name of ['Amber', 'Ember', 'Harbor']) {
    const boxes = await more(page, name).evaluate((button) =>
      [button, ...button.closest('td')!.querySelectorAll('[dir="auto"]')].map((el, index) => {
        // A tag is the badge around its text.
        const r = (index === 0 ? el : el.parentElement!.parentElement!).getBoundingClientRect();
        return { height: r.height, middle: (r.top + r.bottom) / 2, width: r.width };
      }),
    );
    expect(boxes).toHaveLength(3);
    for (const { height, middle } of boxes) {
      expect(Math.abs(height - 20), name).toBeLessThanOrEqual(0.1);
      expect(Math.abs(middle - boxes[0]!.middle), name).toBeLessThanOrEqual(0.5);
    }
    expect(boxes[0]!.width).toBeGreaterThanOrEqual(24);
  }
});

test('+N reads as a button beside the tags', async ({ page }) => {
  await openTable(page);
  const read = () =>
    more(page).evaluate((button) => {
      const tag = button.closest('td')!.querySelector('[dir="auto"]')!.parentElement!.parentElement!;
      const [b, t] = [getComputedStyle(button), getComputedStyle(tag)];
      return { weight: Number(b.fontWeight), tagWeight: Number(t.fontWeight), radius: b.borderRadius, tagRadius: t.borderRadius };
    });
  const look = await read();
  expect(look.weight).toBe(400);
  expect(look.weight).toBeLessThan(look.tagWeight);
  // The corners of the tags, in every state: the focus line follows them.
  const corners = { radius: '4px', tagRadius: '4px' };
  expect(look).toMatchObject(corners);
  await more(page).hover();
  expect(await read(), 'hovered').toMatchObject(corners);
  await page.mouse.down();
  expect(await read(), 'pressed').toMatchObject(corners);
  await page.mouse.up();
  await page.keyboard.press('Shift');
  await more(page).focus();
  expect(await read(), 'focused').toMatchObject(corners);
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await read(), 'forced colours').toMatchObject(corners);
});

test('+N reads +N right to left @engines', async ({ page }) => {
  await openTable(page);
  await page.locator('html').evaluate((html) => html.setAttribute('dir', 'rtl'));
  const lefts = await more(page).evaluate((button) => {
    const found: Record<string, number> = {};
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode as Text;
      for (let i = 0; i < text.data.length; i++) {
        const range = document.createRange();
        range.setStart(text, i);
        range.setEnd(text, i + 1);
        found[text.data[i]!] = range.getBoundingClientRect().left;
      }
    }
    return found;
  });
  expect(Object.keys(lefts).sort()).toEqual(['+', '2']);
  expect(lefts['+']!).toBeLessThan(lefts['2']!);
});

test('focus line of +N not cut @engines', async ({ page }) => {
  await openTable(page);
  await page.keyboard.press('Shift');
  await more(page).focus();
  const boxes = await more(page).evaluate((button) => {
    const b = button.getBoundingClientRect();
    const out: { whole: boolean; scrolls: boolean }[] = [];
    for (let el = button.parentElement!; el.tagName !== 'TR'; el = el.parentElement!) {
      const r = el.getBoundingClientRect();
      out.push({
        whole: b.top >= r.top && b.bottom <= r.bottom && b.left >= r.left && b.right <= r.right,
        scrolls: el.scrollHeight !== el.clientHeight || el.scrollWidth !== el.clientWidth,
      });
    }
    // The line is drawn inside the button.
    const style = getComputedStyle(button);
    return { out, inside: parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth) <= 0, line: style.outlineStyle };
  });
  expect(boxes.line).toBe('solid');
  expect(boxes.inside).toBe(true);
  expect(boxes.out.length).toBeGreaterThanOrEqual(3);
  for (const box of boxes.out) expect(box).toEqual({ whole: true, scrolls: false });
});

test('text at 200% @engines', async ({ page }) => {
  const uncut = (locator: Locator) => locator.evaluateAll((all) => all.every((el) => el.scrollHeight <= el.clientHeight));
  await gotoStory(page, BADGE);
  await setRootFont(page, 32);
  for (const id of ['tone-info', 'tone-icon-warning']) expect(await heightOf(page.getByTestId(id)), id).toBeGreaterThanOrEqual(40);
  expect(await uncut(page.locator('[data-testid^="tone-"] > :last-child'))).toBe(true);
  await openTable(page);
  await setRootFont(page, 32);
  expect(await heightOf(more(page))).toBeGreaterThanOrEqual(40);
  expect(await uncut(page.locator('#storybook-root tbody [dir="auto"]'))).toBe(true);
  const inside = await more(page).evaluate((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    const [text, box] = [range.getBoundingClientRect(), button.getBoundingClientRect()];
    return text.top >= box.top && text.bottom <= box.bottom && text.left >= box.left && text.right <= box.right;
  });
  expect(inside).toBe(true);
  // In a row too low for them, the row grows.
  await setRowHeight(page, '20px');
  const [cell, button] = [await heightOf(more(page).locator('xpath=ancestor::td')), await heightOf(more(page))];
  expect(cell).toBeGreaterThanOrEqual(button);
});

async function expectRowHeights(page: Page, reset = false): Promise<void> {
  const pitch = reset ? PITCH - CELL_EXTRA : PITCH;
  for (const story of [TAGS, STATUS]) {
    await openTable(page, story);
    if (reset) await resetBoxes(page);
    const heights = () => rows(page).evaluateAll((all) => all.map((tr) => tr.getBoundingClientRect().height));
    for (const height of await heights()) expect(Math.abs(height - pitch), story).toBeLessThanOrEqual(0.1);
    await setRowHeight(page, '2rem');
    for (const height of await heights()) expect(Math.abs(height - (pitch - 12)), `${story}, 2rem`).toBeLessThanOrEqual(0.1);
  }
}

/** Opens and closes the panel with a real press at a point of the hit area. */
async function expectOpens(page: Page, x: number, y: number, press: (x: number, y: number) => Promise<void>): Promise<void> {
  await press(x, y);
  await expect(tooltip(page), `${x}, ${y}`).toHaveText('Fragile, Insured');
  await page.keyboard.press('Escape');
  await expect(tooltip(page)).toHaveCount(0);
  await page.mouse.move(2, 2);
}

async function expectHitArea(page: Page, area: number, press: (x: number, y: number) => Promise<void>, below = 0): Promise<void> {
  const b = (await more(page).boundingBox())!;
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  const height = await more(page).evaluate(hitHeight);
  expect(height, `${area}px high`).toBeGreaterThanOrEqual(area - below);
  expect(height, `${area}px high`).toBeLessThanOrEqual(area + 0.5);
  for (const [px, py] of [[x, y - area / 2 + 1], [x, y + area / 2 - 1], [b.x + 1, y], [b.x + b.width - 1, y]] as const) {
    // Chromium moves a tap to the nearest control, so the point is also read as it is.
    expect(await hits(more(page), px - x, py - y), `${area}px: ${px - x}, ${py - y} from the centre`).toBe(true);
    await expectOpens(page, px, py, press);
  }
}

async function expectNothingElse(page: Page, area: number): Promise<void> {
  const button = more(page);
  expect(await hits(button, 0, 0), 'the centre').toBe(true);
  for (const dy of [0, area / 2 - 1, 1 - area / 2]) {
    expect(await hits(button, -2, dy, 'left'), 'the gap').toBe(false);
    expect(await hits(button, -8, dy, 'left'), 'the last tag').toBe(false);
    expect(await hits(button, 2, dy, 'right'), 'after it').toBe(false);
  }
  for (const dy of [area / 2 + 1, -area / 2 - 1]) expect(await hits(button, 0, dy), 'above and below').toBe(false);
  // The cell beside it, the checkbox and the rows above and below answer for themselves.
  const taken = await button.evaluate((el) => {
    const tr = el.closest('tr')!;
    const near = [...tr.querySelectorAll('input, td'), ...(tr.nextElementSibling?.children ?? [])].filter((node) => !node.contains(el));
    return near.filter((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
      return !!hit && el.contains(hit);
    }).length;
  });
  expect(taken).toBe(0);
}

/** The virtual List Report (Pro) with a `tagsCell` column, the "+N" in every other row: one height for all, also after scrolling. */
async function expectVirtualRows(page: Page, reset: boolean): Promise<void> {
  await gotoStory(page, 'pro-floorplans-virtual-list-report--tags-column');
  if (reset) await resetBoxes(page);
  const table = page.getByRole('table', { name: 'Invoices' });
  for (const [rowHeight, content] of [['2.75rem', 44], ['2rem', 32]] as const) {
    const pitch = content + (reset ? 0 : CELL_EXTRA);
    await table.evaluate((el, v) => el.parentElement!.style.setProperty('--rop-list-report-row-height', v), rowHeight);
    for (const index of [0, 500, 989]) {
      await table.evaluate((el, top) => void (el.parentElement!.scrollTop = top), index * pitch);
      await expect(table.locator(`tbody > tr[aria-rowindex="${index + 2}"]`)).toBeInViewport();
      const read = await table.locator('tbody > tr[aria-rowindex]').evaluateAll((all) => ({
        heights: all.map((tr) => tr.getBoundingClientRect().height),
        more: all.filter((tr) => tr.querySelector('td button[aria-label*=" more: "]')).length,
      }));
      expect(read.more, 'rows with "+N"').toBeGreaterThan(3);
      expect(read.more, 'rows without').toBeLessThan(read.heights.length - 3);
      for (const height of read.heights) expect(Math.abs(height - pitch), `${rowHeight}, row ${index}`).toBeLessThanOrEqual(0.1);
    }
  }
}

test('row height unchanged @engines', async ({ page }) => {
  await expectRowHeights(page);
});

test('row height unchanged, border-box in the app @engines', async ({ page }) => {
  await expectRowHeights(page, true);
});

for (const reset of [false, true]) {
  test(`virtual rows of one height${reset ? ', border-box in the app' : ''} @engines`, async ({ page }) => {
    await expectVirtualRows(page, reset);
  });
}

// The floor in px is for an app with a smaller root font: 1.5rem would be 15px and 18px here.
test('the hit area of +N is 24px also with a small root font @engines', async ({ page }) => {
  await openTable(page);
  for (const px of [10, 12]) {
    await setRootFont(page, px);
    // The rows sit at fractions of a pixel here, where Firefox reads half a pixel less.
    await expectHitArea(page, AREA_FINE, (x, y) => page.mouse.click(x, y), 0.5);
    const { width } = (await more(page).boundingBox())!;
    expect(Math.abs(width - 24), `${px}px root font`).toBeLessThanOrEqual(0.1);
  }
});

test('+12 is whole in a very narrow column @engines', async ({ page }) => {
  await openTable(page);
  const read = await more(page).evaluate((button) => {
    button.firstElementChild!.lastChild!.textContent = '12';
    const natural = button.getBoundingClientRect().width;
    const td = button.closest('td')!;
    button.closest('table')!.querySelectorAll('col')[td.cellIndex]!.style.width = '80px';
    const text = document.createRange();
    text.selectNodeContents(button);
    const [t, b, c] = [text.getBoundingClientRect(), button.getBoundingClientRect(), td.getBoundingClientRect()];
    return {
      cell: c.width,
      shrunk: natural - b.width,
      whole: t.left > b.left && t.right < b.right && b.left > c.left && b.right <= c.right - parseFloat(getComputedStyle(td).paddingRight),
      tagsCut: [...td.querySelectorAll('[dir="auto"]')].every((tag) => tag.scrollWidth > tag.clientWidth),
      more: natural > 24,
    };
  });
  expect(read.cell).toBeLessThanOrEqual(81);
  expect(Math.abs(read.shrunk)).toBeLessThanOrEqual(0.1);
  // Wider than the 24px floor, so the floor alone would not keep it whole.
  expect(read).toMatchObject({ whole: true, tagsCut: true, more: true });
});

test('the hit area of +N, fine pointer @engines', async ({ page }) => {
  await openTable(page);
  await expectHitArea(page, AREA_FINE, (x, y) => page.mouse.click(x, y));
});

test('the hit area of +N covers nothing else, fine pointer @engines', async ({ page }) => {
  await openTable(page);
  await expectNothingElse(page, AREA_FINE);
});

test.describe('coarse pointer', () => {
  // `hasTouch` alone does not make the pointer coarse.
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 412, height: 830 } });
  test.beforeEach(async ({ page }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'precondition').toBe(true);
  });

  test('row height unchanged', async ({ page }) => {
    await expectRowHeights(page);
  });

  test('row height unchanged, border-box in the app', async ({ page }) => {
    await expectRowHeights(page, true);
  });

  for (const reset of [false, true]) {
    test(`virtual rows of one height${reset ? ', border-box in the app' : ''}`, async ({ page }) => {
      await expectVirtualRows(page, reset);
    });
  }

  test('the hit area of +N stops at 44px in a taller row', async ({ page }) => {
    await openTable(page);
    await setRowHeight(page, '7.5rem');
    await expectHitArea(page, 44, (x, y) => page.touchscreen.tap(x, y));
    for (const dy of [-23, 23]) expect(await hits(more(page), 0, dy), `${dy}px from the centre`).toBe(false);
  });

  test('the hit area of +N, over the height of the row', async ({ page }) => {
    await openTable(page);
    await expectHitArea(page, AREA_COARSE, (x, y) => page.touchscreen.tap(x, y));
    await setRowHeight(page, '2rem');
    await expectHitArea(page, 32 - CELL_EXTRA, (x, y) => page.touchscreen.tap(x, y));
    // Never under 24px, however low the row is.
    await setRowHeight(page, '1rem');
    await expectHitArea(page, AREA_FINE, (x, y) => page.touchscreen.tap(x, y));
    await expect(rows(page).locator('input:checked')).toHaveCount(0);
  });

  test('the hit area of +N covers nothing else', async ({ page }) => {
    await openTable(page);
    await expectNothingElse(page, AREA_COARSE);
    // A tap on the last tag: no panel of hidden tags. A tap on the checkbox still selects.
    await row(page, 'Amber').getByText('Export').tap();
    await expect(tooltip(page)).toHaveCount(0);
    await row(page, 'Amber').getByRole('checkbox').tap();
    await expect(row(page, 'Amber').getByRole('checkbox')).toBeChecked();
  });
});

/** The height of `box` with the badge as it is and as it was (18px, centred on the x-height), and whether it is whole. */
const againstBefore = (box: Locator, badge: string) =>
  box.evaluate((el, selector) => {
    const target = el.querySelector<HTMLElement>(selector)!;
    const r = target.getBoundingClientRect();
    let whole = true;
    for (let up = target.parentElement; up; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up);
      const c = up.getBoundingClientRect();
      if (overflowY !== 'visible' && (r.top < c.top - 0.1 || r.bottom > c.bottom + 0.1)) whole = false;
      if (overflowX !== 'visible' && (r.left < c.left - 0.1 || r.right > c.right + 0.1)) whole = false;
    }
    const after = el.getBoundingClientRect().height;
    target.style.cssText = 'padding-block: 1px; vertical-align: middle';
    const before = el.getBoundingClientRect().height;
    const old = target.getBoundingClientRect().height;
    target.style.cssText = '';
    return { after, before, height: r.height, old, whole };
  }, badge);

for (const [width, height] of [[1280, 300], [768, 500], [375, 600]] as const) {
  test(`badge in the Object Page header, ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoStory(page, 'floorplans-object-page-layout--overview');
    const scroller = page.locator('[data-object-page-scroller]');
    const header = scroller.locator('> :has(h1)');
    for (const form of ['natural', 'condensed'] as const) {
      if (form === 'condensed') {
        await scroller.evaluate((el) => void (el.scrollTop = 1_000_000));
        await expect(header).toHaveAttribute('data-object-page-condensed', '');
      }
      const read = await againstBefore(header, '.rop-op-header-status [class*="outline-rop-"]');
      // The condensed row of a phone leaves the status to assistive technology: there is no contour to see.
      const shown = !(form === 'condensed' && width === 375);
      expect(read, form).toMatchObject({ height: 20, old: 18, whole: shown });
      // Before, the badge lengthened its line by 0.3px; now it does not.
      expect(Math.abs(read.after - read.before), form).toBeLessThanOrEqual(0.5);
    }
  });
}

test('badge in an AppLauncher tile: the tile is as tall as before', async ({ page }) => {
  await gotoStory(page, 'navigation-applauncher--with-extra-group');
  const tile = page.locator('li:has([data-rop-app-launcher-item-id]):has([class*="outline-rop-"])').last();
  const read = await againstBefore(tile, '[class*="outline-rop-"]');
  expect(read).toMatchObject({ height: 20, old: 18, whole: true });
  expect(Math.abs(read.after - read.before)).toBeLessThanOrEqual(0.1);
});
