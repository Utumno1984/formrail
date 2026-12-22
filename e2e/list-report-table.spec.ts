import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { colourOf, pixelsAt } from './helpers/colour';
import { expectFocusRingInside, expectNoHorizontalOverflow, expectSingleScroller } from './helpers/geometry';
import { expectPlayToPass } from './helpers/story';
import { columns } from '../packages/core/src/list-report/ListReportTable.stories-data';

const STORY = (name: string) => `data-listreporttable--${name}`;
const scroller = (page: Page): Locator => page.getByTestId('scroller');
const header = (page: Page, name: string | RegExp): Locator => page.getByRole('columnheader', { name });
const sortButton = (page: Page, name: string): Locator => header(page, name).getByRole('button');
// Longer than the tooltip delay (500ms): "nothing opened" is not just "not yet".
const SETTLE = 900;
// Declared widths of the stories' columns, read from the fixture and not copied.
const COLUMNS = columns();
const px = (value: string | number | undefined): number => {
  if (typeof value !== 'number') throw new Error(`expected a pixel width in the fixture, got ${String(value)}`);
  return value;
};
const declaredWidth = (id: string): number => px(COLUMNS.find((c) => c.id === id)?.width);
const CODE_WIDTH = declaredWidth('code');
// What the columns need side by side: the width when fixed, the minimum otherwise.
const NEEDED_WIDTH = COLUMNS.reduce((sum, c) => sum + px(c.width ?? c.minWidth), 0);

/** Text of one column of the body, in display order. */
const column = (page: Page, index: number): Promise<string[]> =>
  page.locator('#storybook-root tbody tr').evaluateAll((rows, i) => rows.map((r) => r.children[i]!.textContent ?? ''), index);

const rect = (locator: Locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  });

test.describe('Data/ListReportTable: stories play', () => {
  for (const name of ['playground', 'plain', 'mixed-widths', 'rem-widths', 'long-texts', 'narrow-container', 'sticky-after-scroll', 'twenty-columns', 'rtl']) {
    test(`${name}: the play function passes`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
    });
  }
});

test.describe('sorting', () => {
  test('mouse: Amount ascending, descending (arrow and aria-sort), then none; the focus stays on the button', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    const button = sortButton(page, 'Amount');
    const original = await column(page, 0);
    await button.click();
    await expect(header(page, 'Amount')).toHaveAttribute('aria-sort', 'ascending');
    expect(await button.locator('svg').evaluate((el) => getComputedStyle(el).rotate)).toBe('180deg');
    const asc = (await column(page, 3)).map((t) => Number(t.replace('€ ', '')));
    expect(asc).toEqual([...asc].sort((a, b) => a - b));
    await button.click();
    await expect(header(page, 'Amount')).toHaveAttribute('aria-sort', 'descending');
    const desc = (await column(page, 3)).map((t) => Number(t.replace('€ ', '')));
    expect(desc).toEqual([...desc].sort((a, b) => b - a));
    await expect(button).toBeFocused();
    // the arrow marks only the sorted column and flips with the direction
    const opacity = (name: string) => sortButton(page, name).locator('svg').evaluate((el) => getComputedStyle(el).opacity);
    const rotate = () => button.locator('svg').evaluate((el) => getComputedStyle(el).rotate);
    expect(await opacity('Amount')).toBe('1');
    expect(await opacity('Name')).toBe('0');
    expect(await rotate()).toBe('none');
    await button.click();
    await expect(header(page, 'Amount')).not.toHaveAttribute('aria-sort');
    expect(await column(page, 0)).toEqual(original);
  });

  test('keyboard: Tab reaches the header buttons; Enter and Space cycle the sort and the focus node does not change', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    // The first tab stop is the scroll container itself, then the sortable headers in order.
    await page.keyboard.press('Tab');
    await expect(scroller(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const button = sortButton(page, 'Name');
    await expect(button).toBeFocused();
    await button.evaluate((el) => ((window as unknown as { __marked: Element }).__marked = el));

    await page.keyboard.press('Enter');
    await expect(header(page, 'Name')).toHaveAttribute('aria-sort', 'ascending');
    await page.keyboard.press('Enter');
    await expect(header(page, 'Name')).toHaveAttribute('aria-sort', 'descending');
    await page.keyboard.press('Space');
    await expect(header(page, 'Name')).not.toHaveAttribute('aria-sort');
    const same = await page.evaluate(() => document.activeElement === (window as unknown as { __marked: Element }).__marked);
    expect(same).toBe(true);
  });

  test('"Date" starts descending (firstSortDirection desc); non-sortable "Description" has no button', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    await sortButton(page, 'Date').click();
    await expect(header(page, 'Date')).toHaveAttribute('aria-sort', 'descending');
    await expect(header(page, 'Description').getByRole('button')).toHaveCount(0);
    const dates = await column(page, 4);
    expect(dates).toEqual([...dates].sort().reverse());
  });
});

/** Styles of the box that takes `className` and `style` (it declares the row height), and of what it is in. */
const styleBox = (page: Page, css: string, parent = '') =>
  scroller(page).evaluate((el, [own, around]) => {
    const box = el.closest<HTMLElement>('[class*="[--rop-list-report-row-height:"]')!;
    box.style.cssText += own!;
    box.parentElement!.style.cssText += around!;
  }, [css, parent]);

test.describe('geometry', () => {
  test('columns with a width have exactly it; the others share the rest; the table fills the container', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    const widths = await page.getByRole('columnheader').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width));
    expect(widths[0]).toBeCloseTo(CODE_WIDTH, 0);
    expect(widths[3]).toBeCloseTo(120, 0);
    expect(widths[4]).toBeCloseTo(120, 0);
    const container = await rect(scroller(page));
    const total = widths.reduce((a, b) => a + b, 0);
    expect(Math.abs(total - (container.width - 0))).toBeLessThanOrEqual(1);
    // the two flexible columns split what is left evenly
    expect(Math.abs(widths[1]! - widths[2]!)).toBeLessThanOrEqual(1);
  });

  test('every column with a width, in a wider container: px stays exact, % is a share of the table, rem is exact', async ({ page }) => {
    await expectPlayToPass(page, STORY('mixed-widths'));
    const widths = await page.getByRole('columnheader').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width));
    expect(Math.abs(widths[0]! - 200)).toBeLessThanOrEqual(1);
    expect(Math.abs(widths[1]! - 0.3 * (200 / 0.7))).toBeLessThanOrEqual(1);
    expect((await rect(page.locator('#storybook-root table'))).width).toBeLessThan(300);

    await expectPlayToPass(page, STORY('rem-widths'));
    const rem = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const remWidths = await page.getByRole('columnheader').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width));
    remWidths.forEach((w) => expect(Math.abs(w - 10 * rem)).toBeLessThanOrEqual(1));
  });

  test('the focus ring of the scroll container is drawn inside it, over the sticky header', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    await styleBox(page, 'max-height: 240px;');
    await scroller(page).evaluate((el) => (el.scrollTop = 100));
    await page.keyboard.press('Tab');
    await expect(scroller(page)).toBeFocused();
    await expectFocusRingInside(scroller(page));
    // What is painted there, on the four sides: at the top, over the header.
    const { top, bottom, left, right } = await rect(scroller(page));
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const focus = await colourOf(page, '--color-rop-focus');
    expect(await pixelsAt(page, [[x, top + 1], [x, bottom - 1], [left + 1, y], [right - 1, y], [left + 1, top + 20]])).toEqual(Array(5).fill(focus));
  });

  test.describe('the box a consumer sizes and styles', () => {
    test('the row height set on it sizes the header and the rows', async ({ page }) => {
      await expectPlayToPass(page, STORY('plain'));
      await styleBox(page, '--rop-list-report-row-height: 64px;');
      const heights = await page.locator('#storybook-root tr > :first-child').evaluateAll((cells) => cells.map((cell) => Math.round(cell.getBoundingClientRect().height)));
      expect(new Set(heights.map((h) => h >= 64 && h <= 68))).toEqual(new Set([true]));
    });

    test('its border and rounded corners clip the header, at the top and scrolled', async ({ page }) => {
      await expectPlayToPass(page, STORY('plain'));
      await styleBox(page, 'border: 2px solid red; border-radius: 24px; height: 240px;');
      const atCorner = () =>
        scroller(page).evaluate((el) => {
          const box = el.getBoundingClientRect();
          const corners = [[box.left + 4, box.top + 4], [box.right - 5, box.top + 4], [box.left + 4, box.bottom - 5], [box.right - 5, box.bottom - 5]];
          return corners.map(([x, y]) => el.contains(document.elementFromPoint(x!, y!)));
        });
      expect(await atCorner()).toEqual([false, false, false, false]);
      await scroller(page).evaluate((el) => (el.scrollTop = 200));
      expect(await atCorner()).toEqual([false, false, false, false]);
      // Inside the border, not under it.
      const [head, box] = [await rect(page.getByRole('columnheader').first()), await rect(scroller(page))];
      expect(head.top).toBeCloseTo(box.top + 2, 0);
      expect(head.left).toBeCloseTo(box.left + 2, 0);
    });

    for (const [name, css, parent] of [
      ['a height', 'height: 240px;', ''],
      ['a maximum height', 'max-height: 240px;', ''],
      ['a maximum height, display: block', 'max-height: 240px; display: block;', ''],
      ['a maximum height, display: grid', 'max-height: 240px; display: grid;', ''],
      ['a maximum height, display: inline-block', 'max-height: 240px; display: inline-block;', ''],
      ['a maximum height, display: flex', 'max-height: 240px; display: flex;', ''],
      ['a maximum height in percent, display: block', 'max-height: 100%; display: block;', 'height: 240px;'],
      ['a maximum height with a border, display: block', 'max-height: 240px; display: block; box-sizing: border-box; border: 2px solid red; border-radius: 12px;', ''],
      ['flex: 1 in a column', 'flex: 1; min-height: 0;', 'display: flex; flex-direction: column; height: 240px;'],
      ['flex: 1 in a column, display: grid', 'flex: 1; min-height: 0; display: grid;', 'display: flex; flex-direction: column; height: 240px;'],
    ] as const) {
      test(`${name}: every row is reached by scrolling, under the sticky header`, async ({ page }) => {
        await expectPlayToPass(page, STORY('plain'));
        await styleBox(page, css, parent);
        const box = await rect(scroller(page));
        expect(box.height).toBeCloseTo(240, 0);
        // The wheel, as a user does: a script scrolls a box that hides its overflow too.
        await page.mouse.move(box.left + 60, box.top + 120);
        await page.mouse.wheel(0, 5000);
        await expect.poll(() => scroller(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
        const border = await scroller(page).evaluate((el) => el.clientTop);
        expect((await rect(page.getByRole('columnheader').first())).top).toBeCloseTo(box.top + border, 0);
        // The last row, not the spacer of rows still pending (`progressiveRows`; the wheel mounts them all anyway).
        await expect(scroller(page)).not.toHaveAttribute('data-rop-rows-pending');
        const last = page.locator('#storybook-root tbody tr').last();
        expect((await rect(last)).bottom).toBeLessThanOrEqual(box.bottom - border + 1);
        expect(await last.evaluate((tr) => {
          const { left, bottom } = tr.getBoundingClientRect();
          return tr.contains(document.elementFromPoint(left + 60, bottom - 6));
        })).toBe(true);
      });
    }
  });

  test('a very long text does not widen its column', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    const before = await page.getByRole('columnheader').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width));
    await page.locator('#storybook-root tbody tr').first().getByRole('cell').nth(1).evaluate((td) => {
      td.firstElementChild!.textContent = 'x'.repeat(2000);
    });
    const after = await page.getByRole('columnheader').evaluateAll((ths) => ths.map((th) => th.getBoundingClientRect().width));
    after.forEach((w, i) => expect(Math.abs(w - before[i]!)).toBeLessThanOrEqual(1));
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
  });

  test('all body rows (and the header) have the same height', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    const heights = await page.locator('#storybook-root tr').evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
    expect(new Set(heights.map((h) => Math.round(h))).size).toBe(1);
  });

  test('narrow container: the table scrolls inside it and the page does not', async ({ page }) => {
    await expectPlayToPass(page, STORY('narrow-container'));
    const s = scroller(page);
    const { scrollWidth, clientWidth } = await s.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    expect(NEEDED_WIDTH).toBeGreaterThan(clientWidth);
    expect(scrollWidth).toBeGreaterThanOrEqual(NEEDED_WIDTH);
    expect(clientWidth).toBeLessThan(scrollWidth);
    await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });

  test('the Playground at 360px (Controls): still no overflow outside the box', async ({ page }) => {
    await expectPlayToPass(page, STORY('playground'), 'containerWidth:360');
    const box = page.getByTestId('box');
    expect((await rect(box)).width).toBeLessThanOrEqual(360);
    expect(await scroller(page).evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  });

  test('twenty columns: scroll inside the box; the long header stays on one line and its button still sorts', async ({ page }) => {
    await expectPlayToPass(page, STORY('twenty-columns'));
    // (this story also scrolls vertically, which the helper would count as a nested overflow)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect((await rect(scroller(page))).width).toBeLessThanOrEqual(360);
    const long = header(page, /A very long header/);
    await long.scrollIntoViewIfNeeded();
    const th = await rect(long);
    const other = await rect(header(page, /^Col\. 1$/));
    expect(th.height).toBeCloseTo(other.height, 0);
    await long.getByRole('button').click();
    await expect(long).toHaveAttribute('aria-sort', 'ascending');
  });

  for (const dir of ['ltr', 'rtl']) {
    test(`${dir}, align end: a header and its values end on one line, sorted or not; the arrow is before the text`, async ({ page }) => {
      await expectPlayToPass(page, STORY(dir === 'rtl' ? 'rtl' : 'plain'));
      /** From the end edge of the cell to its text (the arrow left out), and to its arrow. */
      const ends = (cell: Locator) =>
        cell.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!);
          const fromEnd = (r: DOMRect) => (getComputedStyle(el).direction === 'rtl' ? r.left - box.left : box.right - r.right);
          const arrow = el.querySelector('svg')?.getBoundingClientRect();
          return { text: fromEnd(range.getBoundingClientRect()), arrow: arrow && fromEnd(arrow) };
        });
      const head = header(page, 'Amount');
      expect(await head.evaluate((th) => getComputedStyle(th).textAlign)).toBe('end');
      for (const sort of [null, 'ascending', 'descending']) {
        if (sort) {
          await sortButton(page, 'Amount').click();
          await expect(head).toHaveAttribute('aria-sort', sort);
        }
        const value = await ends(page.locator('#storybook-root tbody tr').first().getByRole('cell').nth(3));
        const name = await ends(head);
        expect(value.text).toBeLessThanOrEqual(13);
        expect(Math.abs(name.text - value.text), `header ${name.text}, value ${value.text}`).toBeLessThanOrEqual(0.6);
        expect(name.arrow!).toBeGreaterThan(name.text);
      }
    });
  }
});

test.describe('one scroller and the sticky header', () => {
  test('no nested scrollers', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    await expectSingleScroller(scroller(page));
    await expectSingleScroller(scroller(page), 'x');
  });

  test('scrolling 40 rows: the header stays at the top of the container, also after scrolling sideways', async ({ page }) => {
    await expectPlayToPass(page, STORY('sticky-after-scroll'));
    const s = scroller(page);
    const top = (await rect(s)).top;
    for (const [x, y] of [
      [0, 0],
      [0, 300],
      [100, 1000],
      [300, 5000],
    ] as const) {
      await s.evaluate((el, [sx, sy]) => el.scrollTo(sx!, sy!), [x, y]);
      for (const th of await page.getByRole('columnheader').all()) {
        expect(Math.abs((await rect(th)).top - top)).toBeLessThanOrEqual(1);
      }
    }
  });

  test('the sticky header does not cover the tooltip of a cell beneath it', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    await scroller(page).evaluate((el) => el.scrollTo(0, 120));
    const header0 = await rect(page.getByRole('columnheader').nth(2));
    // the first description cell fully below the header
    const cells = page.getByRole('row').filter({ has: page.getByRole('cell') }).getByRole('cell').filter({ hasText: /^.{80,}$/ });
    const count = await cells.count();
    let target: Locator | null = null;
    for (let i = 0; i < count; i++) {
      const r = await rect(cells.nth(i));
      if (r.top >= header0.bottom) {
        target = cells.nth(i);
        break;
      }
    }
    expect(target).not.toBeNull();
    await target!.locator('span').first().hover();
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toBeVisible();
    const topmost = await tooltip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && el.contains(hit);
    });
    expect(topmost).toBe(true);
  });
});

test.describe('truncation tooltip', () => {
  test('nothing at mount; the full text only on a real hover of a truncated cell', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    await page.waitForTimeout(SETTLE);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    const cell = page.locator('#storybook-root tbody tr').first().getByRole('cell').nth(2).locator('span').first();
    const full = (await cell.textContent()) ?? '';
    await cell.hover();
    await expect(page.getByRole('tooltip')).toHaveText(full);
    await page.mouse.move(600, 700, { steps: 8 });
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });

  test('a short, not truncated cell opens nothing', async ({ page }) => {
    await expectPlayToPass(page, STORY('plain'));
    await page.locator('#storybook-root tbody tr').first().getByRole('cell').first().locator('span').first().hover();
    await page.waitForTimeout(SETTLE);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
});

test.describe('accessibility', () => {
  for (const name of ['plain', 'long-texts', 'narrow-container', 'sticky-after-scroll', 'twenty-columns', 'rtl']) {
    test(`${name}: no axe violations`, async ({ page }) => {
      await expectPlayToPass(page, STORY(name));
      await expectNoA11yViolations(page);
    });
  }
});
