import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

const EPS = 1;
const PLAYGROUND = 'data-descriptionlist--playground';
const INLINE = 'data-descriptionlist--inline-mixed';
const STACKED = 'data-descriptionlist--stacked-mixed';
const SIDE_BY_SIDE = 'data-descriptionlist--auto-side-by-side';
const LONG = 'data-descriptionlist--long-and-empty';
const RTL = 'data-descriptionlist--rtl';
const EDGES = 'data-descriptionlist--edge-cases';
const NARROW = 'data-descriptionlist--narrow-container';
const NARROW_EDGES = 'data-descriptionlist--narrow-edge-cases';
const OWN_WIDTH = 'data-descriptionlist--narrow-own-width';

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** [dt box, dd box] of every item of a list, plus the top of the first thing drawn in each. */
async function itemsGeometry(list: Locator) {
  return list.evaluate((dl) =>
    Array.from(dl.children).map((item) => {
      const dt = item.querySelector('dt')!;
      const dd = item.querySelector('dd')!;
      const box = (el: Element): Box => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      };
      // Top of the first text drawn in the cell (same measure for every type of value: the glyph
      // box of its first text node, so a link, a mono span or a button label are compared with the
      // label text like for like).
      const firstTop = (el: Element): number => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node && !node.textContent?.trim()) node = walker.nextNode();
        const range = document.createRange();
        range.selectNodeContents(node ?? el);
        return range.getBoundingClientRect().top;
      };
      return { dt: box(dt), dd: box(dd), dtTop: firstTop(dt), ddTop: firstTop(dd) };
    }),
  );
}

/**
 * How the first item of a left-to-right list is laid out: `stacked` (value under the label), `row` (its text
 * reaches the end of the label's row) or `inline` (its text starts in the value column, short of the end).
 */
async function firstItemMode(list: Locator): Promise<'stacked' | 'row' | 'inline'> {
  return list.evaluate((dl) => {
    const item = dl.children[0]!;
    const dt = item.querySelector('dt')!.getBoundingClientRect();
    const dd = item.querySelector('dd')!;
    if (dd.getBoundingClientRect().top >= dt.bottom - 1) return 'stacked';
    const text = document.createRange();
    text.selectNodeContents(dd);
    return item.getBoundingClientRect().right - text.getBoundingClientRect().right <= 1 ? 'row' : 'inline';
  });
}

const setWidth = (page: Page, width: number) =>
  page.getByTestId('container').evaluate((el, w) => {
    (el as HTMLElement).style.width = `${w}px`;
  }, width);

const containerWidth = (page: Page) => page.getByTestId('container').evaluate((el) => (el as HTMLElement).style.width);

/**
 * Widths and positions of every pair of `NarrowOwnWidth` by test id, from the start of its row (its right side in a
 * right-to-left list). All in one call: one round trip per pair is slow enough to reach the test timeout.
 */
const readPairs = (page: Page) =>
  page.getByTestId('list').evaluate((dl) => {
    const measure = (item: Element) => {
      const row = item.getBoundingClientRect();
      const dt = item.querySelector('dt')!;
      const dd = item.querySelector('dd')!;
      const label = (dt.firstElementChild ?? dt).getBoundingClientRect();
      const value = (dd.firstElementChild ?? dd).getBoundingClientRect();
      const rtl = getComputedStyle(item).direction === 'rtl';
      return {
        row: row.width,
        dt: dt.getBoundingClientRect().width,
        label: label.width,
        value: value.width,
        valueStart: rtl ? row.right - value.right : value.left - row.left,
        endGap: rtl ? value.left - row.left : row.right - value.right,
        under: dd.getBoundingClientRect().top >= dt.getBoundingClientRect().bottom,
        overflow: item.scrollWidth - item.clientWidth,
      };
    };
    return Object.fromEntries(Array.from(dl.children, (item) => [item.getAttribute('data-testid')!, measure(item)]));
  });

/** Reads the pairs once; the function it returns looks one up and fails on an unknown test id. */
const pairReader = async (page: Page) => {
  const pairs = await readPairs(page);
  return (id: string) => {
    const found = pairs[id];
    if (!found) throw new Error(`no pair "${id}" in the story`);
    return found;
  };
};

test.describe('Data/DescriptionList', () => {
  test('markup is a real description list and passes axe (mixed, empty, long values)', async ({ page }) => {
    for (const id of [INLINE, STACKED, SIDE_BY_SIDE, LONG, RTL, EDGES]) {
      await gotoStory(page, id);
      await expectNoA11yViolations(page);
    }
    // The Playground play passes with these values too (it clicks "Open invoice" only for `mixed`).
    await expectPlayToPass(page, PLAYGROUND, 'valueKind:with-empties');
    await expect(page.locator('dl > div > dt')).toHaveCount(5);
    await expectNoA11yViolations(page);
    // The placeholder is visible, the accessible text is the hidden label.
    await expect(page.getByText('Not specified').first()).toBeAttached();
    await expect(page.getByText('—').first()).toBeVisible();
  });

  test('the Playground and AutoSideBySide play functions pass', async ({ page }) => {
    await expectPlayToPass(page, PLAYGROUND);
    await expectPlayToPass(page, 'data-descriptionlist--auto-side-by-side');
  });

  test('auto: same 1280px viewport, 600px container is inline, in the 280px one short values end the row (container query, not media query)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, SIDE_BY_SIDE);
    const wide = await itemsGeometry(page.getByTestId('list-600'));
    const narrow = await itemsGeometry(page.getByTestId('list-280'));
    for (const g of wide) {
      expect(g.dd.left).toBeGreaterThanOrEqual(g.dt.right);
      expect(Math.abs(g.dd.top - g.dt.top)).toBeLessThanOrEqual(EPS);
    }
    const end = (await page.getByTestId('list-280').boundingBox())!;
    for (const g of narrow) {
      expect(g.dd.left).toBeGreaterThanOrEqual(g.dt.right);
      expect(Math.abs(g.dd.right - (end.x + end.width))).toBeLessThanOrEqual(EPS);
    }
    expect(await firstItemMode(page.getByTestId('list-600'))).toBe('inline');
    expect(await firstItemMode(page.getByTestId('list-280'))).toBe('row');
  });

  test('resizing the container 600 -> 280 -> 600 switches inline/row/inline without remounting', async ({ page }) => {
    await gotoStory(page, PLAYGROUND);
    await page.getByTestId('list').evaluate((dl) => {
      (dl as unknown as { __marker: Element }).__marker = dl.querySelector('dd')!;
    });
    const state = () => firstItemMode(page.getByTestId('list'));
    expect(await state()).toBe('inline');
    await setWidth(page, 280);
    await expect.poll(state).toBe('row');
    await setWidth(page, 600);
    await expect.poll(state).toBe('inline');
    const same = await page.getByTestId('list').evaluate((dl) => (dl as unknown as { __marker: Element }).__marker === dl.querySelector('dd'));
    expect(same).toBe(true);
  });

  test('forced layouts hold at 280px and 600px', async ({ page }) => {
    for (const width of [280, 600]) {
      // The play resizes the container and gives it back its declared width, with every layout.
      await expectPlayToPass(page, PLAYGROUND, `layout:inline;width:${width}`);
      expect(await containerWidth(page)).toBe(`${width}px`);
      for (const g of await itemsGeometry(page.getByTestId('list'))) {
        expect(g.dd.left).toBeGreaterThanOrEqual(g.dt.right);
      }
      await expectPlayToPass(page, PLAYGROUND, `layout:stacked;width:${width}`);
      expect(await containerWidth(page)).toBe(`${width}px`);
      for (const g of await itemsGeometry(page.getByTestId('list'))) {
        expect(g.dd.top).toBeGreaterThanOrEqual(g.dt.bottom - EPS);
        expect(Math.abs(g.dd.left - g.dt.left)).toBeLessThanOrEqual(EPS);
      }
    }
  });

  test('exactly at the threshold the layout is deterministic (384px inline, 383px row) @engines', async ({ page }) => {
    await gotoStory(page, PLAYGROUND, 'width:384');
    const list = page.getByTestId('list');
    await setWidth(page, 384);
    await expect.poll(() => firstItemMode(list)).toBe('inline');
    const lefts = (await itemsGeometry(list)).map((g) => g.dd.left);
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(EPS);
    await setWidth(page, 383);
    await expect.poll(() => firstItemMode(list)).toBe('row');
  });

  test('the compiled container query condition comes from the theme token (a literal would not match)', async ({
    page,
  }) => {
    await gotoStory(page, PLAYGROUND);
    const { token, conditions } = await page.evaluate(() => {
      const found: string[] = [];
      const visit = (rules: CSSRuleList) => {
        for (const rule of Array.from(rules)) {
          if (rule instanceof CSSContainerRule && rule.cssText.includes('subgrid')) found.push(rule.conditionText);
          if ('cssRules' in rule) visit((rule as CSSGroupingRule).cssRules);
        }
      };
      for (const sheet of Array.from(document.styleSheets)) visit(sheet.cssRules);
      return {
        token: getComputedStyle(document.documentElement).getPropertyValue('--container-rop-description-list').trim(),
        conditions: found,
      };
    });
    expect(token).not.toBe('');
    expect(conditions.length).toBeGreaterThan(0);
    // Tailwind writes the token's value into the condition: change the token and the query follows.
    for (const condition of conditions) expect(condition).toContain(token);
  });

  test('the <dl> is the measured container: a max-width/width on it changes the layout, display:none leaves no box', async ({
    page,
  }) => {
    await gotoStory(page, PLAYGROUND, 'layout:auto;width:800');
    const state = () => firstItemMode(page.getByTestId('list'));
    const dl = page.getByTestId('list');
    expect(await state()).toBe('inline');
    // Same outer container (800px): only the <dl> box itself changes.
    await dl.evaluate((el) => (el.style.maxWidth = '300px'));
    await expect.poll(state).toBe('row');
    await dl.evaluate((el) => (el.style.maxWidth = ''));
    await expect.poll(state).toBe('inline');
    // An explicit width on the <dl> is measured too (not the width of its parent).
    await dl.evaluate((el) => (el.style.width = '200px'));
    await expect.poll(state).toBe('row');
    await dl.evaluate((el) => (el.style.width = ''));
    await expect.poll(state).toBe('inline');
    // `display: none` (a `className="hidden"` utility) leaves no box behind.
    await dl.evaluate((el) => (el.style.display = 'none'));
    expect((await page.getByTestId('container').boundingBox())!.height).toBeLessThan(40);
  });

  test('a value changed by a real re-render (string -> node -> empty -> multi-line) keeps the value column', async ({
    page,
  }) => {
    await gotoStory(page, 'data-descriptionlist--changing-value');
    const lefts: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const items = await itemsGeometry(page.getByTestId('list'));
      lefts.push(items[0]!.dd.left, items[1]!.dd.left);
      expect(Math.abs(items[0]!.ddTop - items[0]!.dtTop)).toBeLessThanOrEqual(EPS);
      // The second row never overlaps the first, whatever the first one holds.
      expect(items[1]!.dt.top).toBeGreaterThanOrEqual(items[0]!.dd.bottom - EPS);
      await page.getByRole('button', { name: 'Change value' }).click();
    }
    expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(EPS);
  });

  test('in a narrow Sheet the list follows the Sheet width, not the window width', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, 'data-descriptionlist--in-narrow-sheet');
    const sheetList = page.getByTestId('sheet-list');
    await expect(sheetList).toBeVisible();
    // The Sheet slides in: two reads during the slide are of two different positions.
    await settleMotion(page);
    const width = (await sheetList.boundingBox())!.width;
    expect(width).toBeLessThan(384);
    // Every pair, not only the first: at the end of its label's row.
    const end = await sheetList.evaluate((dl) => dl.getBoundingClientRect().right);
    const items = await itemsGeometry(sheetList);
    expect(items.length).toBeGreaterThan(1);
    for (const g of items) {
      expect(g.dd.left).toBeGreaterThanOrEqual(g.dt.right);
      expect(Math.abs(g.dd.top - g.dt.top)).toBeLessThanOrEqual(EPS);
      expect(Math.abs(g.dd.right - end)).toBeLessThanOrEqual(EPS);
    }
    await expectNoHorizontalOverflow(sheetList);
  });

  test('inline: one value column, and strings and nodes follow the same alignment rule', async ({ page }) => {
    await gotoStory(page, INLINE);
    const items = await itemsGeometry(page.getByTestId('list'));
    expect(items.length).toBeGreaterThan(4);
    const left0 = items[0]!.dd.left;
    for (const g of items) {
      expect(Math.abs(g.dd.left - left0)).toBeLessThanOrEqual(EPS);
      expect(Math.abs(g.ddTop - g.dtTop)).toBeLessThanOrEqual(EPS);
    }
  });

  test('stacked: the dd is flush with the dt for every type of value', async ({ page }) => {
    await gotoStory(page, STACKED);
    for (const g of await itemsGeometry(page.getByTestId('list'))) {
      expect(Math.abs(g.dd.left - g.dt.left)).toBeLessThanOrEqual(EPS);
      expect(g.dd.top).toBeGreaterThanOrEqual(g.dt.bottom - EPS);
    }
  });

  test('the dd has the same computed layout styles whatever it holds (no branch for strings vs nodes)', async ({ page }) => {
    await gotoStory(page, INLINE);
    const styles = await page.getByTestId('list').evaluate((dl) =>
      Array.from(dl.querySelectorAll('dd')).map((dd) => {
        const cs = getComputedStyle(dd);
        return [
          cs.display,
          cs.textAlign,
          cs.alignSelf,
          cs.paddingTop,
          cs.paddingRight,
          cs.paddingBottom,
          cs.paddingLeft,
          cs.marginTop,
          cs.marginRight,
          cs.marginBottom,
          cs.marginLeft,
        ].join('|');
      }),
    );
    expect(new Set(styles).size).toBe(1);
  });

  test('a multi-line node does not overlap the next row and its label stays on top', async ({ page }) => {
    await gotoStory(page, INLINE);
    const items = await itemsGeometry(page.getByTestId('list'));
    const address = items[4]!;
    expect(address.dd.bottom - address.dd.top).toBeGreaterThan(40);
    expect(Math.abs(address.ddTop - address.dtTop)).toBeLessThanOrEqual(EPS);
    expect(items[5]!.dd.top).toBeGreaterThanOrEqual(address.dd.bottom - EPS);
  });

  test('long values and labels wrap without horizontal overflow; TruncatedText really truncates', async ({ page }) => {
    await gotoStory(page, LONG);
    for (const id of ['box-600', 'box-280']) {
      for (const box of await page.getByTestId(id).all()) {
        await expectNoHorizontalOverflow(box);
      }
    }
    const info = await page.getByTestId('list-280').first().evaluate((dl) => {
      const dd = dl.querySelectorAll('dd')[2]!;
      const text = dd.firstElementChild as HTMLElement;
      return { minWidth: getComputedStyle(dd).minWidth, truncated: text.scrollWidth > text.clientWidth };
    });
    expect(info.minWidth).toBe('0px');
    expect(info.truncated).toBe(true);
  });

  test('0 stays visible; null shows the placeholder (hidden text "Not specified")', async ({ page }) => {
    await gotoStory(page, LONG);
    const dds = page.getByTestId('list-600').locator('dd');
    await expect(dds.nth(3)).toContainText('Not specified');
    await expect(dds.nth(3).locator('[aria-hidden="true"]')).toHaveText('—');
    await expect(dds.nth(4)).toHaveText('0');
  });

  test('RTL: in inline the labels are on the right and nothing overflows', async ({ page }) => {
    await gotoStory(page, RTL);
    const items = await itemsGeometry(page.getByTestId('list'));
    for (const g of items) expect(g.dd.right).toBeLessThanOrEqual(g.dt.left + EPS);
    await expectNoHorizontalOverflow(page.getByTestId('container'));
  });

  test('edge cases: flex row item, table cell, empty list', async ({ page }) => {
    await gotoStory(page, EDGES);
    const flexList = await page.getByTestId('flex-list').boundingBox();
    expect(flexList!.width).toBeGreaterThan(100);
    const cellList = await page.getByTestId('cell-list').boundingBox();
    expect(cellList!.width).toBeGreaterThan(100);
    const [g] = await itemsGeometry(page.getByTestId('cell-list'));
    expect(g!.dd.left).toBeGreaterThanOrEqual(g!.dt.right);
    expect((await page.getByTestId('empty-list').boundingBox())!.height).toBe(0);
  });

  test('in a shrink-to-fit parent (auto-width cell, inline-block) the list keeps a readable width, not 0', async ({
    page,
  }) => {
    await gotoStory(page, EDGES);
    for (const id of ['auto-cell-list', 'shrink-list']) {
      const box = await page.getByTestId(id).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(128);
      const [g] = await itemsGeometry(page.getByTestId(id));
      // Under the label (8rem do not hold both), which is not broken one character per line (one text line tall).
      expect(g!.dd.top).toBeGreaterThanOrEqual(g!.dt.bottom - EPS);
      expect(g!.dt.bottom - g!.dt.top).toBeLessThan(24);
    }
  });

  test('a value that changes after mount keeps the column (string -> node)', async ({ page }) => {
    await gotoStory(page, PLAYGROUND);
    const before = await itemsGeometry(page.getByTestId('list'));
    await page.getByTestId('list').locator('dd').first().evaluate((dd) => {
      dd.innerHTML = '<a href="#x">cambiato</a>';
    });
    const after = await itemsGeometry(page.getByTestId('list'));
    expect(Math.abs(after[0]!.dd.left - before[0]!.dd.left)).toBeLessThanOrEqual(EPS);
    expect(Math.abs(after[0]!.ddTop - after[0]!.dtTop)).toBeLessThanOrEqual(EPS);
  });

  test('a narrow viewport (200% zoom) still reflows without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 400 });
    await gotoStory(page, PLAYGROUND, 'width:500');
    await expectNoHorizontalOverflow(page.getByTestId('container'));
  });

  test('narrow auto: a short value ends the row, a long one goes under its label at full width, RTL mirrors it @engines', async ({
    page,
  }) => {
    for (const width of [320, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoStory(page, NARROW);
      for (const dir of ['ltr', 'rtl'] as const) {
        const list = page.getByTestId(`list-${dir}`);
        const box = (await list.boundingBox())!;
        const [listStart, listEnd] = dir === 'ltr' ? [box.x, box.x + box.width] : [box.x + box.width, box.x];
        const start = (b: Box) => (dir === 'ltr' ? b.left : b.right);
        const end = (b: Box) => (dir === 'ltr' ? b.right : b.left);
        const labels = await list.locator('dt').allTextContents();
        const items = await itemsGeometry(list);
        const under = ['Description', 'Reference of the original purchase request'];
        for (const [i, g] of items.entries()) {
          const where = `${dir} ${width}px, ${labels[i]}`;
          expect(Math.abs(start(g.dt) - listStart), where).toBeLessThanOrEqual(EPS);
          if (under.includes(labels[i]!)) {
            expect(g.dd.top, where).toBeGreaterThanOrEqual(g.dt.bottom);
            expect(Math.abs(start(g.dd) - listStart), where).toBeLessThanOrEqual(EPS);
          } else {
            // Same text line as the label, whatever the value is (text, badge, link, button, blocks, empty).
            // The boxes start together; so does the text, but for the badge, whose smaller text is centred in the line.
            expect(Math.abs(g.dd.top - g.dt.top), where).toBeLessThanOrEqual(EPS);
            expect(Math.abs(g.ddTop - g.dtTop), where).toBeLessThanOrEqual(labels[i] === 'Status' ? 3 : EPS);
            expect(Math.abs(end(g.dd) - listEnd), where).toBeLessThanOrEqual(EPS);
            expect(dir === 'ltr' ? g.dd.left - g.dt.right : g.dt.left - g.dd.right, where).toBeGreaterThanOrEqual(15);
          }
        }
        const description = items[labels.indexOf('Description')]!;
        expect(description.dd.right - description.dd.left).toBeGreaterThanOrEqual(box.width - EPS);
        // One rhythm: the same space between two items of either kind (the separator adds its own padding inside).
        const gaps = await list.evaluate((dl) =>
          Array.from(dl.children)
            .slice(1)
            .map((el, i) => el.getBoundingClientRect().top - dl.children[i]!.getBoundingClientRect().bottom),
        );
        for (const gap of gaps) expect(Math.abs(gap - 12)).toBeLessThanOrEqual(EPS);
        await expectNoHorizontalOverflow(page.getByTestId(`box-${dir}`));
      }
    }
  });

  test('narrow auto: passes axe', async ({ page }) => {
    for (const id of [NARROW, NARROW_EDGES]) {
      await gotoStory(page, id);
      await expectNoA11yViolations(page);
    }
  });

  test('narrow auto: the separator is drawn once, across the whole row', async ({ page }) => {
    await gotoStory(page, NARROW);
    const list = page.getByTestId('list-ltr');
    const width = (await list.boundingBox())!.width;
    const items = await list.evaluate((dl) =>
      Array.from(dl.children).map((el) => [getComputedStyle(el).borderTopWidth, el.getBoundingClientRect().width] as const),
    );
    expect(items.map(([border]) => border)).toEqual([...Array<string>(9).fill('0px'), '1px', '0px']);
    for (const [, itemWidth] of items) expect(Math.abs(itemWidth - width)).toBeLessThanOrEqual(EPS);
  });

  test('narrow auto: a pair that fits exactly shares the row, one pixel more and the value wraps @engines', async ({ page }) => {
    await gotoStory(page, NARROW_EDGES);
    const list = page.getByTestId('list');
    const first = list.locator('dd > span').first();
    const label = (await itemsGeometry(list))[0]!.dt;
    // The list is 320px wide, the gap 16px: what is left beside the label, to the pixel below and above it.
    const room = 320 - 16 - (label.right - label.left);
    await first.evaluate((el, w) => ((el as HTMLElement).style.width = `${w}px`), Math.floor(room));
    expect(await firstItemMode(list)).toBe('row');
    await first.evaluate((el, w) => ((el as HTMLElement).style.width = `${w}px`), Math.floor(room) + 1);
    expect(await firstItemMode(list)).toBe('stacked');
  });

  test('narrow auto: no horizontal overflow with unbroken words, at 320px and with the text at 200% @engines', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    for (const [story, boxes] of [
      [NARROW, ['box-ltr', 'box-rtl']],
      [NARROW_EDGES, ['container']],
    ] as const) {
      await gotoStory(page, story);
      for (const size of ['100%', '200%']) {
        await page.evaluate((s) => (document.documentElement.style.fontSize = s), size);
        for (const id of boxes) await expectNoHorizontalOverflow(page.getByTestId(id));
        const page320 = await page.evaluate(() => document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth);
        expect(page320, `${story} at ${size}`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('narrow auto: a value with no width of its own (bar, skeleton, nested list) keeps a width instead of vanishing @engines', async ({
    page,
  }) => {
    await gotoStory(page, NARROW_EDGES);
    const measure = (id: string) =>
      page.getByTestId(id).evaluateAll((els) =>
        els.map((el) => {
          const dt = el.querySelector('dt')!.getBoundingClientRect();
          const value = el.querySelector('dd')!.firstElementChild!.getBoundingClientRect();
          return { room: el.getBoundingClientRect().right - dt.right - 16, value: value.width, end: el.getBoundingClientRect().right - value.right };
        }),
      );
    const fluid = await measure('fluid');
    expect(fluid).toHaveLength(3);
    for (const { room, value } of fluid) expect(Math.abs(value - room)).toBeLessThanOrEqual(EPS);
    // A nested list goes under its label, with the whole width.
    const nested = page.getByTestId('nested');
    const outer = (await nested.boundingBox())!;
    const inner = (await nested.locator('dl').boundingBox())!;
    expect(Math.abs(inner.width - outer.width)).toBeLessThanOrEqual(EPS);
    expect(inner.y).toBeGreaterThan(outer.y + 15);
    // A skeleton with its own width stays that wide, at the end of the row like the text it stands for.
    const [sized] = await measure('sized');
    expect(sized!.value).toBe(80);
    expect(Math.abs(sized!.end)).toBeLessThanOrEqual(EPS);
  });

  test('narrow auto: a nested list is always under its label at full width, whatever it holds @engines', async ({ page }) => {
    await gotoStory(page, OWN_WIDTH);
    for (const width of [260, 320, 375, 383]) {
      await setWidth(page, width);
      const pair = await pairReader(page);
      for (const id of ['nested-text', 'nested-skeleton', 'nested-bar', 'nested-skeleton-long', 'nested-bar-long']) {
        const p = pair(id);
        const where = `${id} at ${width}px`;
        expect(p.under, where).toBe(true);
        expect(Math.abs(p.value - width), where).toBeLessThanOrEqual(EPS);
        expect(p.overflow, where).toBeLessThanOrEqual(0);
      }
    }
  });

  test('narrow auto: a skeleton, bar or divider without a width of its own never vanishes, as value or as label @engines', async ({
    page,
  }) => {
    await gotoStory(page, OWN_WIDTH);
    for (const width of [260, 320, 375, 383]) {
      await setWidth(page, width);
      const pair = await pairReader(page);
      const at = (id: string) => ({ ...pair(id), where: `${id} at ${width}px` });
      // They fill what the label leaves.
      for (const id of ['skeleton-min-width', 'divider', 'divider-decorative']) {
        const p = at(id);
        expect(Math.abs(p.value - (p.row - p.dt - 16)), p.where).toBeLessThanOrEqual(EPS);
      }
      // A cap or a percentage makes them shorter: at the end of the row, like the text they stand for.
      for (const [id, share] of [
        ['skeleton-max-width', null],
        ['skeleton-percent', 0.4],
        ['skeleton-style-percent', 0.4],
        ['skeleton-circle-percent', null],
        ['bar-percent', 0.5],
      ] as const) {
        const p = at(id);
        const room = p.row - p.dt - 16;
        if (id !== 'skeleton-circle-percent') {
          expect(Math.abs(p.endGap), p.where).toBeLessThanOrEqual(EPS);
          expect(Math.abs(p.value - (share === null ? 120 : room * share)), p.where).toBeLessThanOrEqual(EPS);
        } else {
          // Known limit (documented on `layout`): an inline box stays at the start of the room.
          expect(Math.abs(p.value - room * 0.4), p.where).toBeLessThanOrEqual(EPS);
          expect(Math.abs(p.valueStart - (p.dt + 16)), p.where).toBeLessThanOrEqual(EPS);
        }
        expect(p.under, p.where).toBe(false);
      }
      // As a label: the skeleton takes what the value leaves (or a share of it), and the value ends the row.
      for (const [id, share] of [['label-skeleton', 1], ['label-skeleton-percent', 0.4]] as const) {
        const p = at(id);
        expect(p.label, p.where).toBeGreaterThanOrEqual(64);
        expect(Math.abs(p.label - p.dt * share), p.where).toBeLessThanOrEqual(EPS);
        expect(Math.abs(p.endGap), p.where).toBeLessThanOrEqual(EPS);
        expect(p.under, p.where).toBe(false);
      }
      const both = at('both-skeleton');
      expect(Math.abs(both.label - both.value), both.where).toBeLessThanOrEqual(EPS);
      expect(Math.abs(both.label - (width - 16) / 2), both.where).toBeLessThanOrEqual(EPS);
      // A minimum wider than what is left sends it under the label instead of out of the list.
      const long = at('skeleton-min-width-long');
      expect(long.overflow, long.where).toBeLessThanOrEqual(0);
      expect(long.value, long.where).toBeGreaterThanOrEqual(120);
    }
  });

  test('narrow auto: a skeleton or bar with a width of its own keeps it, at the end of the row @engines', async ({ page }) => {
    await gotoStory(page, OWN_WIDTH);
    const pair = await pairReader(page);
    for (const [id, own] of [
      ['skeleton-style-width', 80],
      ['skeleton-class', 48],
      ['skeleton-radius', 80],
      ['skeleton-circle', 40],
      ['bar-width', 60],
    ] as const) {
      const p = pair(id);
      expect(Math.abs(p.value - own), id).toBeLessThanOrEqual(EPS);
      expect(Math.abs(p.endGap), id).toBeLessThanOrEqual(EPS);
      expect(p.under, id).toBe(false);
    }
  });

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`narrow auto: a value around a skeleton or a bar sits where its text will be, ${dir} @engines`, async ({ page }) => {
      await gotoStory(page, OWN_WIDTH);
      await page.getByTestId('container').evaluate((el, d) => el.setAttribute('dir', d), dir);
      for (const width of [260, 320, 375, 383]) {
        await setWidth(page, width);
        const pair = await pairReader(page);
        const at = (id: string) => ({ ...pair(id), where: `${id} at ${width}px, ${dir}` });
        // A box with a width of its own: same place while it loads and with the text in it, at the end of the row.
        for (const [loading, loaded, own] of [
          ['wrapper-skeleton', 'wrapper-text', 120],
          ['flex-bar', 'flex-text', 160],
        ] as const) {
          const before = at(loading);
          const after = at(loaded);
          expect(before.under, before.where).toBe(false);
          expect(Math.abs(before.value - own), before.where).toBeLessThanOrEqual(EPS);
          expect(Math.abs(before.endGap), before.where).toBeLessThanOrEqual(EPS);
          expect(Math.abs(before.valueStart - after.valueStart), before.where).toBeLessThanOrEqual(EPS);
        }
        // The same for a cap, a percentage and a width set by a class.
        for (const [id, own] of [
          ['wrapper-max-width', 120],
          ['skeleton-max-width', 120],
          ['skeleton-percent', null],
          ['skeleton-class', 48],
        ] as const) {
          const p = at(id);
          expect(p.under, p.where).toBe(false);
          expect(Math.abs(p.value - (own ?? (p.row - p.dt - 16) * 0.4)), p.where).toBeLessThanOrEqual(EPS);
          expect(Math.abs(p.endGap), p.where).toBeLessThanOrEqual(EPS);
        }
        // A nested list narrower than the row has its own line, where text is at the start.
        for (const id of ['nested-narrow-skeleton', 'nested-narrow-text']) {
          const p = at(id);
          expect(p.under, p.where).toBe(true);
          expect(Math.abs(p.value - 200), p.where).toBeLessThanOrEqual(EPS);
          expect(Math.abs(p.valueStart), p.where).toBeLessThanOrEqual(EPS);
        }
      }
    });
  }

  test('narrow auto: a skeleton or bar deeper in the value fills the room, and text beside a divider stays at its start @engines', async ({
    page,
  }) => {
    await gotoStory(page, OWN_WIDTH);
    for (const width of [260, 320, 375, 383]) {
      await setWidth(page, width);
      // The first fluid element of the value, and the first text in it, from the start of the row.
      const pairs = await page.getByTestId('list').evaluate((dl) => {
        const measure = (item: Element) => {
          const row = item.getBoundingClientRect();
          const dt = item.querySelector('dt')!.getBoundingClientRect();
          const dd = item.querySelector('dd')!;
          const fluid = dd.querySelector('[data-rop-fluid]')!.getBoundingClientRect();
          const texts: number[] = [];
          const walker = document.createTreeWalker(dd, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(node);
            texts.push(range.getBoundingClientRect().left - row.left);
          }
          return { start: dt.width + 16, room: row.width - dt.width - 16, fluid: fluid.width, fluidStart: fluid.left - row.left, texts };
        };
        const ids = ['wrapper-full', 'bar-label', 'link-skeleton', 'blocks-divider', 'text-divider'];
        return ids.map((id) => ({ id, ...measure(dl.querySelector(`[data-testid="${id}"]`)!) }));
      });
      expect(pairs).toHaveLength(5);
      for (const p of pairs) {
        const where = `${p.id} at ${width}px`;
        expect(Math.abs(p.fluid - p.room), where).toBeLessThanOrEqual(EPS);
        expect(Math.abs(p.fluidStart - p.start), where).toBeLessThanOrEqual(EPS);
        for (const text of p.texts) expect(Math.abs(text - p.start), where).toBeLessThanOrEqual(EPS);
        expect(p.texts, where).toHaveLength({ 'bar-label': 1, 'blocks-divider': 2, 'text-divider': 2 }[p.id] ?? 0);
      }
    }
  });

  test('narrow auto: known limits of a value around a skeleton, an inline box starts the room and a wrapped one ends its line @engines', async ({
    page,
  }) => {
    await gotoStory(page, OWN_WIDTH);
    const pair = await pairReader(page);
    const badge = pair('badge-skeleton');
    expect(badge.under).toBe(false);
    expect(Math.abs(badge.valueStart - (badge.dt + 16))).toBeLessThanOrEqual(EPS);
    // The documented way out: the skeleton in it has a width.
    const sized = pair('badge-skeleton-width');
    expect(sized.value).toBeGreaterThanOrEqual(48);
    expect(Math.abs(sized.endGap)).toBeLessThanOrEqual(EPS);
    const wrapped = pair('wrapper-skeleton-long');
    expect(wrapped.under).toBe(true);
    expect(Math.abs(wrapped.endGap)).toBeLessThanOrEqual(EPS);
  });

  test('narrow auto: a skeleton needs 4rem beside its label, with one pixel less it goes under it @engines', async ({ page }) => {
    await gotoStory(page, OWN_WIDTH);
    const pair = await pairReader(page);
    // The label leaves exactly 64px after the gap, then 63px.
    const exact = pair('fluid-exact');
    expect(exact.under).toBe(false);
    expect(Math.abs(exact.value - 64)).toBeLessThanOrEqual(0.5);
    for (const id of ['fluid-under', 'fluid-deeper-under']) {
      const under = pair(id);
      expect(under.under, id).toBe(true);
      expect(Math.abs(under.value - under.row), id).toBeLessThanOrEqual(EPS);
    }
  });

  test('a `hidden` class on an item hides it on both sides of the threshold', async ({ page }) => {
    await gotoStory(page, NARROW_EDGES);
    await expect(page.getByTestId('hidden')).toBeHidden();
    await setWidth(page, 600);
    await expect(page.getByTestId('hidden')).toBeHidden();
  });

  test('from the threshold up auto is laid out exactly like inline for labels and values with no width of their own too @engines', async ({
    page,
  }) => {
    await gotoStory(page, OWN_WIDTH);
    await setWidth(page, 384);
    const rects = () =>
      page.getByTestId('list').evaluate((dl) =>
        Array.from(dl.querySelectorAll('*'), (el) => {
          const r = el.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height];
        }),
      );
    const auto = await rects();
    await page.getByTestId('list').evaluate((dl) => {
      for (const el of dl.children) el.className = 'rop-dl-item col-span-full grid grid-cols-subgrid items-start gap-y-0.5';
    });
    expect(await rects()).toEqual(auto);
  });

  test('from the threshold up auto is laid out exactly like inline, whatever the column gap of the list', async ({ page }) => {
    await gotoStory(page, SIDE_BY_SIDE);
    const list = page.getByTestId('list-600');
    for (const gap of ['', '40px']) {
      await list.evaluate((dl, g) => ((dl as HTMLElement).style.columnGap = g), gap);
      const auto = await itemsGeometry(list);
      // The classes of `inline`, on the same nodes.
      const inline = await list.evaluate((dl) => {
        const before = Array.from(dl.children, (el) => el.className);
        for (const el of dl.children) el.className = 'rop-dl-item col-span-full grid grid-cols-subgrid items-start gap-y-0.5';
        return before;
      });
      expect(await itemsGeometry(list)).toEqual(auto);
      await list.evaluate((dl, before) => before.forEach((c, i) => (dl.children[i]!.className = c)), inline);
    }
  });
});
