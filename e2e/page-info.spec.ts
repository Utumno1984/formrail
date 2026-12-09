import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectFocusRingInside, expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { VIEWPORTS } from './helpers/viewports';

// #879: PageInfo, the info row of PageLayout. Geometry in a real browser: a stable height while the values load and
// grow, the edge shades of the cards scroller, no sideways page scroll at 320px, the keyboard and touch scroll of the
// region and its focus line. The pixel check of that line is in e2e/visual/page-info-focus.spec.ts.

const CARDS = 'data-pageinfo--cards';
const FLAT = 'data-pageinfo--flat';
const PLAYGROUND = 'data-pageinfo--playground';
const IN_PAGE_LAYOUT = 'data-pageinfo--in-page-layout';

const root = (page: Page): Locator => page.getByTestId('page-info');
const region = (page: Page): Locator => page.getByRole('region', { name: 'Summary' });

interface RowGeometry {
  height: number;
  /** Left and top of every item, relative to the root (the cards scroller at 0). */
  items: { left: number; top: number; width: number }[];
}

async function rowGeometry(page: Page): Promise<RowGeometry> {
  return root(page).evaluate((el) => {
    el.querySelector<HTMLElement>('[tabindex]')?.scrollTo({ left: 0 });
    const r = el.getBoundingClientRect();
    return {
      height: r.height,
      items: [...el.querySelectorAll('li')].map((li) => {
        const b = li.getBoundingClientRect();
        return { left: b.left - r.left, top: b.top - r.top, width: b.width };
      }),
    };
  });
}

/** Computed visibility of each edge shade, once its fade has ended. */
async function shades(page: Page): Promise<{ start: string; end: string }> {
  return root(page).evaluate((el) => {
    const read = (side: string) => getComputedStyle(el.querySelector(`[data-rop-page-info-edge="${side}"]`)!).visibility;
    return { start: read('start'), end: read('end') };
  });
}

async function expectShades(page: Page, start: boolean, end: boolean): Promise<void> {
  const want = { start: start ? 'visible' : 'hidden', end: end ? 'visible' : 'hidden' };
  await expect.poll(() => shades(page)).toEqual(want);
}

const scrollState = (target: Locator) =>
  target.evaluate((el) => ({ left: Math.round(el.scrollLeft), max: el.scrollWidth - el.clientWidth }));

test.describe('PageInfo: spatial stability (principle 1)', () => {
  for (const [name, width, height] of VIEWPORTS) {
    test(`cards: the height (within 1px) and the place of every card stay while the values load and grow, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const read = async (values: string) => {
        await gotoStory(page, CARDS, `values:${values}`);
        return rowGeometry(page);
      };
      const loaded = await read('loaded');
      expect(loaded.items).toHaveLength(4);
      for (const values of ['loading', 'grown']) {
        const other = await read(values);
        expect(Math.abs(other.height - loaded.height), `${values} at ${name}`).toBeLessThanOrEqual(1);
        expect(other.items.length).toBe(loaded.items.length);
        other.items.forEach((item, i) => {
          expect(Math.abs(item.left - loaded.items[i]!.left), `card ${i} left, ${values} at ${name}`).toBeLessThanOrEqual(1);
          expect(Math.abs(item.top - loaded.items[i]!.top), `card ${i} top, ${values} at ${name}`).toBeLessThanOrEqual(1);
          expect(Math.abs(item.width - loaded.items[i]!.width), `card ${i} width, ${values} at ${name}`).toBeLessThanOrEqual(1);
        });
      }
    });
  }

  test('flat: on one line at 1280px, the height stays within 1px while the values load and grow', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const heights: number[] = [];
    for (const values of ['loaded', 'loading', 'grown']) {
      await gotoStory(page, FLAT, `values:${values}`);
      const geometry = await rowGeometry(page);
      // One line: every item on the same top.
      expect(new Set(geometry.items.map((item) => Math.round(item.top))).size, values).toBe(1);
      heights.push(geometry.height);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  });

  test('a value that changes live keeps the card row still', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    const before = await rowGeometry(page);
    // As the Controls panel does: the story is updated, not re-mounted.
    for (const values of ['grown', 'loading', 'loaded']) {
      await page.evaluate(
        ([id, v]) => (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: id, updatedArgs: { values: v } }),
        [CARDS, values] as const,
      );
      await expect.poll(() => root(page).locator('li').first().locator('[data-rop-page-info-value]').textContent()).toBe(values === 'grown' ? '1,234' : values === 'loading' ? '—Not available' : '12');
      const after = await rowGeometry(page);
      expect(Math.abs(after.height - before.height), values).toBeLessThanOrEqual(1);
      after.items.forEach((item, i) => expect(Math.abs(item.left - before.items[i]!.left), `card ${i}, ${values}`).toBeLessThanOrEqual(1));
    }
  });
});

test.describe('PageInfo: the cards scroller (principles 3 and 6)', () => {
  test('below 640px the cards stay on one line, with a shade on each clipped side only', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    const scroller = region(page);
    await expect(scroller).toHaveAttribute('tabindex', '0');
    const tops = await root(page).locator('li').evaluateAll((items) => items.map((li) => Math.round(li.getBoundingClientRect().top)));
    expect(new Set(tops).size).toBe(1);
    const { max } = await scrollState(scroller);
    expect(max).toBeGreaterThan(0);
    await expectShades(page, false, true);

    await scroller.evaluate((el) => el.scrollTo({ left: Math.round((el.scrollWidth - el.clientWidth) / 2) }));
    await expectShades(page, true, true);
    await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await expectShades(page, true, false);
    await scroller.evaluate((el) => el.scrollTo({ left: 0 }));
    await expectShades(page, false, true);
  });

  test('forced colours: each shade is a single 2px line on its own edge, no box around it', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    await region(page).evaluate((el) => el.scrollTo({ left: Math.round((el.scrollWidth - el.clientWidth) / 2) }));
    await expectShades(page, true, true);
    const borders = await root(page).evaluate((el) =>
      ['start', 'end'].map((side) => {
        const s = getComputedStyle(el.querySelector(`[data-rop-page-info-edge="${side}"]`)!);
        return [s.borderLeftWidth, s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth];
      }),
    );
    // Left to right: the start line on the left side, the end line on the right side, nothing else.
    expect(borders).toEqual([
      ['2px', '0px', '0px', '0px'],
      ['0px', '0px', '2px', '0px'],
    ]);
  });

  test('forced colours: the focus line of the region is a 2px line in the system Highlight colour, none at rest', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    const line = () =>
      root(page).evaluate((el) => {
        const s = getComputedStyle(el, '::after');
        // The system colour, resolved the same way on a probe that forced colours leave alone.
        const probe = document.createElement('span');
        probe.style.cssText = 'color: Highlight; forced-color-adjust: none';
        document.body.append(probe);
        const highlight = getComputedStyle(probe).color;
        probe.remove();
        return { style: s.outlineStyle, width: s.outlineWidth, colour: s.outlineColor, highlight };
      });
    expect((await line()).style).toBe('none');
    await page.keyboard.press('Tab');
    await expect(region(page)).toBeFocused();
    const focused = await line();
    expect(focused).toMatchObject({ style: 'solid', width: '2px' });
    expect(focused.colour).toBe(focused.highlight);
  });

  test('the shades sit on the logical edges: in RTL the end shade is on the left', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    await root(page).evaluate((el) => el.setAttribute('dir', 'rtl'));
    await expectShades(page, false, true);
    const sides = await root(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      const end = el.querySelector('[data-rop-page-info-edge="end"]')!.getBoundingClientRect();
      return { fromLeft: end.left - r.left, fromRight: r.right - end.right };
    });
    expect(sides.fromLeft).toBeLessThan(sides.fromRight);
  });

  test('from 640px of width the cards wrap onto more rows: no region, no focus stop, no shade', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, CARDS);
    await expect(page.getByRole('list', { name: 'Summary' })).toBeVisible();
    await expect(page.getByRole('region')).toHaveCount(0);
    await expect(root(page).locator('[tabindex]')).toHaveCount(0);
    await expectShades(page, false, false);
    // Narrowing the parent below 640px turns the scroller on, widening it again turns it off.
    await root(page).evaluate((el) => ((el.parentElement as HTMLElement).style.width = '375px'));
    await expect(region(page)).toBeVisible();
    await expectShades(page, false, true);
    await root(page).evaluate((el) => ((el.parentElement as HTMLElement).style.width = '1000px'));
    await expect(page.getByRole('region')).toHaveCount(0);
    await expectShades(page, false, false);
  });

  test('keyboard: Tab reaches the region, the arrow keys scroll it to the end and back', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    const scroller = region(page);
    await page.keyboard.press('Tab');
    await expect(scroller).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await scrollState(scroller)).left).toBe(40);
    await expectShades(page, true, true);
    const { max } = await scrollState(scroller);
    for (let i = 0; i < Math.ceil(max / 40); i++) await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await scrollState(scroller)).left).toBe(max);
    await expectShades(page, true, false);
    // The page itself never scrolls sideways.
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    for (let i = 0; i < Math.ceil(max / 40); i++) await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await scrollState(scroller)).left).toBe(0);
    await expectShades(page, false, true);
  });

  test('keyboard: the focus line of the region is whole, inside its box and clear of the cards and shades', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    // The line is drawn by the root (its `::after`, painted above the row), around the box of the region.
    const owner = { owner: root(page) };
    await expectFocusRingInside(region(page), owner);
    // Scrolled half-way, with both shades shown, the line is still whole.
    await region(page).evaluate((el) => el.scrollTo({ left: Math.round((el.scrollWidth - el.clientWidth) / 2) }));
    await expectShades(page, true, true);
    await expectFocusRingInside(region(page), owner);
  });

  test('touch: a swipe scrolls the cards and moves the shade to the start @touch', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, CARDS);
    const scroller = region(page);
    const box = (await scroller.boundingBox())!;
    // A finger put on the cards and moved towards the inline start (CDP touch events: the browser scrolls natively).
    const point = { x: box.x + box.width * 0.8, y: box.y + box.height / 2, id: 1 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    for (const dx of [20, 60, 120, 180]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x - dx }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => (await scrollState(scroller)).left).toBeGreaterThan(0);
    // A swipe may fling on: wait until the scroll has rested for five frames, then the end shade follows where it stopped.
    await scroller.evaluate(
      (el) =>
        new Promise<void>((resolve) => {
          let last = -1;
          let still = 0;
          const tick = () => {
            still = el.scrollLeft === last ? still + 1 : 0;
            last = el.scrollLeft;
            if (still >= 5) resolve();
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
    const { left, max } = await scrollState(scroller);
    await expectShades(page, true, left < max);
    // The page itself never scrolls sideways.
    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    await cdp.detach();
  });
});

test.describe('PageInfo: no sideways page scroll at 320px', () => {
  for (const story of [CARDS, FLAT]) {
    test(`${story}: eight items at 320px stay inside the page`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await gotoStory(page, story, 'itemCount:8;values:grown');
      await expect(root(page).locator('li')).toHaveCount(8);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('PageInfo: stories', () => {
  test('the Playground play passes: cards at 375px, keyboard scroll to the end, then no items', async ({ page }) => {
    await expectPlayToPass(page, PLAYGROUND);
  });

  test('the composed story keeps the order title, info row, filters, body', async ({ page }) => {
    await expectPlayToPass(page, IN_PAGE_LAYOUT);
  });
});

/** The characters on each side of every line break in the text of `el` (measured on the rendered glyphs). */
async function lineBreaks(target: Locator): Promise<[string, string][]> {
  return target.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const breaks: [string, string][] = [];
    let lastTop: number | null = null;
    let prev = '';
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (let i = 0; i < node.data.length; i++) {
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const rect = range.getClientRects()[0];
        // A collapsed space at the end of a line has no box: it still counts as the character before the break.
        if (rect && rect.width > 0) {
          if (lastTop !== null && rect.top > lastTop + 2) breaks.push([prev, node.data[i]!]);
          lastTop = rect.top;
        }
        prev = node.data[i]!;
      }
    }
    return breaks;
  });
}

/** The label of an item: its own text, neither the decorative parts nor the value. */
const labelOf = (item: Locator): Locator => item.locator(':scope > span:not([aria-hidden]):not([data-rop-page-info-value])');

test.describe('PageInfo: a long amount and a long label (principle 3)', () => {
  // `values:long`: a number long once formatted ("1.234.567.890.123"), an amount formatted by the app in the currency
  // format of `locale` ("1.234.567.890.123,50 €", with a no-break space, wider than a card), a date and time with spaces
  // ("9 December 2026, 09:30"), two long labels and a label that is one word wider than a card (card 1).
  const cases = [
    { width: 375, mode: 'scrolling' },
    { width: 320, mode: 'scrolling' },
    { width: 1280, mode: 'wrapping' },
  ] as const;
  for (const { width, mode } of cases) {
    test(`cards at ${width}px (${mode}): a value never breaks, a card grows to it, a label wraps between words, nothing cut`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, CARDS, 'values:long;locale:de-DE');
      await expect(root(page).locator('[data-rop-page-info-value]').nth(2)).toHaveText('1.234.567.890.123,50\u00a0€');
      if (mode === 'scrolling') await expect(region(page)).toBeVisible();
      else await expect(page.getByRole('region')).toHaveCount(0);
      const cards = root(page).locator('li');
      await expect(cards).toHaveCount(4);
      for (let i = 0; i < 4; i++) {
        const card = cards.nth(i);
        const value = card.locator('[data-rop-page-info-value]');
        const label = labelOf(card);
        // The value is on one line, whole, inside its card.
        expect(await lineBreaks(value), `value ${i}`).toEqual([]);
        const fit = await card.evaluate((li) => {
          const v = li.querySelector<HTMLElement>('[data-rop-page-info-value]')!;
          const s = getComputedStyle(li);
          const box = li.getBoundingClientRect();
          const content = box.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight);
          return { overflow: v.scrollWidth - v.clientWidth, right: v.getBoundingClientRect().right - content, ellipsis: getComputedStyle(v).textOverflow };
        });
        expect(fit.overflow, `value ${i}`).toBeLessThanOrEqual(0);
        expect(fit.right, `value ${i}`).toBeLessThanOrEqual(0.5);
        expect(fit.ellipsis).not.toBe('ellipsis');
        // A label of several words wraps only after a space; no label is ever cut.
        if (i !== 1) for (const [before] of await lineBreaks(label)) expect(before, `label ${i}`).toBe(' ');
        expect(await label.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      }
      // The long labels do wrap: the case is not vacuous.
      expect((await lineBreaks(labelOf(cards.nth(3)))).length).toBeGreaterThan(0);
      expect((await lineBreaks(labelOf(cards.nth(1)))).length).toBeGreaterThan(0);
      // A card of a short value keeps its width (9rem while the cards scroll, 10rem from 40rem), even with a label word
      // wider than it: the word wraps. The cards of the long values are wider: they grew to the value.
      const widths = await cards.evaluateAll((lis) => lis.map((li) => li.getBoundingClientRect().width));
      expect(Math.abs(widths[1]! - (mode === 'scrolling' ? 144 : 160))).toBeLessThanOrEqual(0.5);
      for (const i of [2, 3]) expect(widths[i]!, `card ${i}`).toBeGreaterThan(widths[1]! + 1);
      // The page itself never scrolls sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  test('flat at 320px: a value breaks only at a space, never inside a number, and the page does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, FLAT, 'values:long;locale:de-DE');
    const values = root(page).locator('[data-rop-page-info-value]');
    await expect(values).toHaveCount(4);
    for (let i = 0; i < 4; i++) {
      for (const [before] of await lineBreaks(values.nth(i))) expect(before, `value ${i}`).toBe(' ');
    }
    expect(await lineBreaks(values.nth(0))).toEqual([]);
    expect(await lineBreaks(values.nth(2))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

test.describe('PageInfo: the flat separator (only between two items on the same line)', () => {
  const cases = [
    { width: 375, count: 4 },
    { width: 320, count: 4 },
    { width: 768, count: 8 },
  ] as const;
  for (const { width, count } of cases) {
    test(`${count} items at ${width}px: no line starts with the separator, every other item has it`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, FLAT, `itemCount:${count}`);
      const result = await root(page).evaluate((el) => {
        const list = el.querySelector('ul')!.getBoundingClientRect();
        return [...el.querySelectorAll('li')].map((li, index) => {
          const box = li.getBoundingClientRect();
          const sep = index > 0 ? (li.querySelector(':scope > [aria-hidden="true"]') as HTMLElement) : null;
          let shown = false;
          if (sep) {
            const r = sep.getBoundingClientRect();
            // Seen where it is drawn: the dot is the element under the middle of its own box (a clipped part is not).
            const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            shown = hit === sep && r.left >= list.left - 0.5 && r.right <= list.right + 0.5;
          }
          return { top: Math.round(box.top), startsLine: Math.abs(box.left - list.left) < 1, hasSep: sep !== null, shown };
        });
      });
      expect(result).toHaveLength(count);
      // The row does wrap: the case is not vacuous.
      expect(new Set(result.map((item) => item.top)).size).toBeGreaterThan(1);
      result.forEach((item, i) => {
        if (i === 0) expect(item.hasSep).toBe(false);
        else expect(item.shown, `item ${i} (${item.startsLine ? 'starts a line' : 'within a line'})`).toBe(!item.startsLine);
      });
    });
  }
});

test.describe('PageInfo: in a page layout, the row lines up with the title and the filters', () => {
  const cases = [
    { width: 1280, variant: 'cards', inset: 0 },
    { width: 768, variant: 'cards', inset: 0 },
    { width: 1280, variant: 'flat', inset: 0 },
    { width: 375, variant: 'flat', inset: 0 },
    // Below 40rem the cards scroll: the box of the region lines up, the cards sit inside its 4px focus clearance.
    { width: 375, variant: 'cards', inset: 4 },
  ] as const;
  for (const { width, variant, inset } of cases) {
    test(`${variant} at ${width}px: the row starts on the inline start of the title and the filters, the first item ${inset}px inside it`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, IN_PAGE_LAYOUT, `variant:${variant}`);
      const left = (target: Locator) => target.evaluate((el) => el.getBoundingClientRect().left);
      const title = await left(page.getByRole('heading', { level: 1 }));
      const filters = await left(page.getByRole('textbox', { name: 'Search records' }));
      const list = page.getByRole('list', { name: 'Summary' });
      const box = await list.evaluate((ul) => {
        const row = ul.parentElement!.parentElement!.getBoundingClientRect();
        const first = ul.querySelector('li')!.getBoundingClientRect();
        return { rowLeft: row.left, rowTop: row.top, firstLeft: first.left, firstTop: first.top };
      });
      if (variant === 'cards') await expect(page.getByRole('region')).toHaveCount(inset > 0 ? 1 : 0);
      expect(Math.abs(filters - title)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.rowLeft - title), 'row vs title').toBeLessThanOrEqual(0.5);
      expect(Math.abs(box.firstLeft - title - inset), `first ${variant} item vs title`).toBeLessThanOrEqual(0.5);
      // The same on the top: the first item starts on the top of the row.
      expect(Math.abs(box.firstTop - box.rowTop - inset), 'first item vs top of the row').toBeLessThanOrEqual(0.5);
    });
  }
});

// The library ships no CSS reset: a page may keep the initial box sizing (the content box, as the Storybook preview
// does) or set the usual border-box reset on every element. A card's outer width is the same on both pages.
const boxSizings = [
  { name: 'a page with no reset', reset: null },
  { name: 'a page with the border-box reset', reset: '*, ::before, ::after { box-sizing: border-box; }' },
] as const;

for (const { name, reset } of boxSizings) {
  test(`PageInfo: from 640px, eight cards wrap onto more rows inside the row, and the page does not scroll sideways (${name})`, async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 800 });
    await gotoStory(page, CARDS, 'itemCount:8');
    if (reset) {
      await page.addStyleTag({ content: reset });
      expect(await root(page).evaluate((el) => getComputedStyle(el).boxSizing)).toBe('border-box');
    }
    await expect(page.getByRole('region')).toHaveCount(0);
    const cards = await root(page).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [...el.querySelectorAll('li')].map((li) => {
        const b = li.getBoundingClientRect();
        return { top: Math.round(b.top), left: b.left - r.left, right: r.right - b.right, width: b.width };
      });
    });
    expect(cards).toHaveLength(8);
    expect(new Set(cards.map((card) => card.top)).size).toBeGreaterThan(1);
    // Every card is 10rem wide outside, and four of them fit a row of 736px, whatever the box sizing of the page.
    for (const [i, card] of cards.entries()) expect(Math.abs(card.width - 160), `card ${i}`).toBeLessThanOrEqual(0.5);
    expect(cards.filter((card) => card.top === cards[0]!.top)).toHaveLength(4);
    for (const card of cards) {
      expect(card.left).toBeGreaterThanOrEqual(-0.5);
      expect(card.right).toBeGreaterThanOrEqual(-0.5);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test(`PageInfo: at 375px the scrolling cards are 9rem wide outside (${name})`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await gotoStory(page, CARDS);
    if (reset) await page.addStyleTag({ content: reset });
    await expect(region(page)).toBeVisible();
    const widths = await root(page).locator('li').evaluateAll((lis) => lis.map((li) => li.getBoundingClientRect().width));
    expect(widths.length).toBeGreaterThan(1);
    for (const [i, width] of widths.entries()) expect(Math.abs(width - 144), `card ${i}`).toBeLessThanOrEqual(0.5);
  });
}

test('PageInfo: the cards are 10rem wide from a 640px row (a 40rem container inside its 4px padding), 9rem 1px below it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoStory(page, CARDS, 'itemCount:8');
  const widths = async (row: number) => {
    await root(page).evaluate((el, px) => ((el.parentElement as HTMLElement).style.width = `${px}px`), row);
    expect(await root(page).evaluate((el) => el.getBoundingClientRect().width)).toBe(row);
    return root(page).locator('li').evaluateAll((lis) => lis.map((li) => li.getBoundingClientRect().width));
  };
  // At the threshold the cards wrap, and the width of every card follows the same threshold as the wrapping.
  const wide = await widths(640);
  await expect(page.getByRole('region')).toHaveCount(0);
  for (const [i, width] of wide.entries()) expect(Math.abs(width - 160), `card ${i} at 640px`).toBeLessThanOrEqual(0.5);
  const narrow = await widths(639);
  await expect(region(page)).toBeVisible();
  for (const [i, width] of narrow.entries()) expect(Math.abs(width - 144), `card ${i} at 639px`).toBeLessThanOrEqual(0.5);
});

test.describe('PageInfo: a focused region that stops scrolling keeps the focus', () => {
  test('the parent grows from 343 to 1000px while the region has the focus: the focus stays in the row, then leaves it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, CARDS);
    const frame = (w: number) => root(page).evaluate((el, px) => ((el.parentElement as HTMLElement).style.width = `${px}px`), w);
    await frame(343);
    await expect(region(page)).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('Tab');
    await expect(region(page)).toBeFocused();

    // While the region has the focus, the cards sit inside the root's 4px padding, clear of its focus line.
    const inset = () => root(page).evaluate((el) => el.querySelector('li')!.getBoundingClientRect().left - el.getBoundingClientRect().left);
    expect(await inset()).toBeCloseTo(4, 0);

    await frame(1000);
    await expectShades(page, false, false);
    expect(await inset()).toBeCloseTo(4, 0);
    // The cards fit, but the focus is still on the scroller, which is still a named focusable region.
    const active = await page.evaluate(() => ({
      body: document.activeElement === document.body,
      inRow: !!document.activeElement?.closest('[data-testid="page-info"]'),
    }));
    expect(active).toEqual({ body: false, inRow: true });
    await expect(region(page)).toBeFocused();
    await expect(region(page)).toHaveAttribute('tabindex', '0');

    // The focus leaves: the scroller is a plain container again.
    await region(page).evaluate((el) => (el as HTMLElement).blur());
    await expect(page.getByRole('region')).toHaveCount(0);
    await expect(root(page).locator('[tabindex]')).toHaveCount(0);
    // With no region the cards fill the padding: they line up with the root.
    await expect.poll(inset).toBeCloseTo(0, 0);
  });
});

/**
 * The text of `target` measured on the rendered glyphs: the box of every line of it (Range client rects), the width of
 * its widest word (a run between spaces, measured whole even where it is broken) and the characters around every line
 * break.
 */
async function textBoxes(target: Locator): Promise<{
  rects: { left: number; right: number; top: number; bottom: number }[];
  widestWord: number;
  breaks: [string, string][];
}> {
  return target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()]
      .filter((r) => r.width > 0)
      .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom }));
    let widestWord = 0;
    const breaks: [string, string][] = [];
    let lastTop: number | null = null;
    let prev = '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (const match of node.data.matchAll(/\S+/g)) {
        const word = document.createRange();
        word.setStart(node, match.index);
        word.setEnd(node, match.index + match[0].length);
        widestWord = Math.max(widestWord, [...word.getClientRects()].reduce((sum, r) => sum + r.width, 0));
      }
      for (let i = 0; i < node.data.length; i++) {
        const glyph = document.createRange();
        glyph.setStart(node, i);
        glyph.setEnd(node, i + 1);
        const rect = glyph.getClientRects()[0];
        if (rect && rect.width > 0) {
          if (lastTop !== null && rect.top > lastTop + 2) breaks.push([prev, node.data[i]!]);
          lastTop = rect.top;
        }
        prev = node.data[i]!;
      }
    }
    return { rects, widestWord, breaks };
  });
}

const boxOf = (target: Locator) =>
  target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
  });

// `values:long;itemCount:8`: item 5 "Account" with a 33-character account number, item 6 "Status" with a sentence
// longer than a 700px row, item 7 "IBAN" with a 27-character account number (no break point in either number).
test.describe('PageInfo: cards from 40rem, a text value longer than the row (principle 3)', () => {
  const cases = [
    { viewport: 1280, parent: 640 },
    { viewport: 1280, parent: 700 },
    // The row as wide as the page: a card past the root would scroll the page sideways.
    { viewport: 700, parent: 1280 },
  ] as const;
  for (const { viewport, parent } of cases) {
    test(`a ${parent}px parent at ${viewport}px: the text wraps at its spaces inside a card capped at the row; no region, no shade, no sideways scroll`, async ({ page }) => {
      await page.setViewportSize({ width: viewport, height: 800 });
      await gotoStory(page, CARDS, `values:long;itemCount:8;locale:de-DE;containerWidth:${parent}`);
      const cards = root(page).locator('li');
      await expect(cards).toHaveCount(8);
      const rootBox = await boxOf(root(page));
      // The cards wrap (a row of 40rem or more): the case is the wrapping one.
      expect(rootBox.width).toBeGreaterThanOrEqual(640);
      // The row does not scroll: no region, no focus stop, no edge attribute, no shade.
      await expect(page.getByRole('region')).toHaveCount(0);
      await expect(root(page).locator('[tabindex]')).toHaveCount(0);
      await expect(root(page).locator('[data-rop-overflow-start], [data-rop-overflow-end]')).toHaveCount(0);
      await expectShades(page, false, false);
      for (let i = 0; i < 8; i++) {
        const card = await boxOf(cards.nth(i));
        expect(card.left, `card ${i} left`).toBeGreaterThanOrEqual(rootBox.left - 0.5);
        expect(card.right, `card ${i} right`).toBeLessThanOrEqual(rootBox.right + 0.5);
        const value = await textBoxes(cards.nth(i).locator('[data-rop-page-info-value]'));
        for (const rect of value.rects) {
          expect(rect.left, `value ${i}`).toBeGreaterThanOrEqual(card.left);
          expect(rect.right, `value ${i}`).toBeLessThanOrEqual(card.right);
        }
        // A break only at a space (never inside a number nor an account number, all narrower than the row).
        for (const [before] of value.breaks) expect(before, `value ${i}`).toBe(' ');
      }
      // The status sentence does wrap (the case is not vacuous); the numbers and the account numbers stay on one line.
      const status = await textBoxes(cards.nth(6).locator('[data-rop-page-info-value]'));
      expect(status.breaks.length).toBeGreaterThan(0);
      for (const i of [0, 2, 5, 7]) expect((await textBoxes(cards.nth(i).locator('[data-rop-page-info-value]'))).breaks, `value ${i}`).toEqual([]);
      // A short value keeps its 10rem card.
      expect(Math.abs((await boxOf(cards.nth(1))).width - 160)).toBeLessThanOrEqual(0.5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  test('a region that keeps the focus past 40rem (inside its 4px focus clearance): the long text card still fits, nothing overflows', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, CARDS, 'values:long;itemCount:8');
    const parent = (px: number) => root(page).evaluate((el, w) => ((el.parentElement as HTMLElement).style.width = `${w}px`), px);
    await parent(343);
    await page.keyboard.press('Tab');
    await expect(region(page)).toBeFocused();
    await parent(700);
    await expectShades(page, false, false);
    await expect(region(page)).toBeFocused();
    await expect(root(page).locator('[data-rop-overflow-start], [data-rop-overflow-end]')).toHaveCount(0);
    const scroller = await boxOf(region(page));
    const cards = root(page).locator('li');
    for (let i = 0; i < 8; i++) {
      const card = await boxOf(cards.nth(i));
      expect(card.left, `card ${i}`).toBeGreaterThanOrEqual(scroller.left - 0.5);
      expect(card.right, `card ${i}`).toBeLessThanOrEqual(scroller.right + 0.5);
    }
    expect((await textBoxes(cards.nth(6).locator('[data-rop-page-info-value]'))).breaks.length).toBeGreaterThan(0);
  });

  test('a single word wider than the row breaks inside its card, as the last resort: nothing passes the root', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, CARDS, 'values:long;itemCount:8;containerWidth:700');
    const value = root(page).locator('li').nth(6).locator('[data-rop-page-info-value]');
    // A text with no break point at all, wider than the row (written into the rendered text node: layout only).
    await value.evaluate((el) => ((el.firstChild as Text).data = 'Zahlungsfreigabeverfahren'.repeat(5)));
    const text = await textBoxes(value);
    const rootBox = await boxOf(root(page));
    expect(text.widestWord).toBeGreaterThan(rootBox.width);
    expect(text.breaks.length).toBeGreaterThan(0);
    for (const rect of text.rects) expect(rect.right).toBeLessThanOrEqual(rootBox.right + 0.5);
    const card = await boxOf(root(page).locator('li').nth(6));
    expect(card.right).toBeLessThanOrEqual(rootBox.right + 0.5);
    await expect(page.getByRole('region')).toHaveCount(0);
    await expectShades(page, false, false);
  });
});

test.describe('PageInfo: flat, a value with no break point (principle 3)', () => {
  const cases = [
    { name: 'at 320px', parent: 1280 },
    { name: 'in a 200px parent', parent: 200 },
    { name: 'in a 150px parent', parent: 150 },
  ] as const;
  for (const { name, parent } of cases) {
    test(`${name}: a value that does not fit beside its label moves under it, a label never breaks inside a word that fits the row, every value stays inside the list`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await gotoStory(page, FLAT, `values:long;itemCount:8;locale:de-DE;containerWidth:${parent}`);
      const items = root(page).locator('li');
      await expect(items).toHaveCount(8);
      const list = await boxOf(page.getByRole('list', { name: 'Summary' }));
      const read = async (i: number) => ({
        label: await textBoxes(labelOf(items.nth(i))),
        value: await textBoxes(items.nth(i).locator('[data-rop-page-info-value]')),
      });
      for (let i = 0; i < 8; i++) {
        const { label, value } = await read(i);
        // Nothing is cut: every line of the label and of the value is inside the list, which clips sideways.
        for (const rect of [...label.rects, ...value.rects]) {
          expect(rect.left, `item ${i}`).toBeGreaterThanOrEqual(list.left - 0.5);
          expect(rect.right, `item ${i}`).toBeLessThanOrEqual(list.right + 0.5);
        }
        // A break inside a word only for a word wider than the whole row.
        if (label.widestWord <= list.width) for (const [before] of label.breaks) expect(before, `label ${i}`).toBe(' ');
        if (value.widestWord <= list.width) for (const [before] of value.breaks) expect(before, `value ${i}`).toBe(' ');
        // The icon stays on the first line of its label whenever the label's widest word fits beside it.
        const icon = await boxOf(items.nth(i).locator('svg'));
        if (icon.width + 4 + label.widestWord <= list.width) {
          const middle = (icon.top + icon.bottom) / 2;
          expect(middle, `icon ${i}`).toBeGreaterThanOrEqual(label.rects[0]!.top);
          expect(middle, `icon ${i}`).toBeLessThanOrEqual(label.rects[0]!.bottom);
        }
      }
      const account = await read(5);
      const iban = await read(7);
      if (parent === 1280) {
        // The 33-character account number fits the row but not beside "Account": it moves under the label, whole.
        expect(account.value.rects[0]!.top).toBeGreaterThanOrEqual(account.label.rects[0]!.bottom - 1);
        expect(account.value.breaks).toEqual([]);
        expect(account.label.breaks).toEqual([]);
      } else {
        // The 27-character IBAN is wider than the row: under its label, it breaks as the last resort, inside the list;
        // the labels "IBAN" and "Account" are whole.
        expect(iban.value.widestWord).toBeGreaterThan(list.width);
        expect(iban.value.rects[0]!.top).toBeGreaterThanOrEqual(iban.label.rects[0]!.bottom - 1);
        expect(iban.value.breaks.length).toBeGreaterThan(0);
        expect(iban.label.breaks).toEqual([]);
        expect(account.label.breaks).toEqual([]);
      }
      if (parent === 150) {
        // "Rechnungseingangsbearbeitung" is wider than the row: the label breaks inside it, as the last resort, and
        // stays inside the list (checked above for every item).
        const long = await textBoxes(labelOf(items.nth(1)));
        expect(long.widestWord).toBeGreaterThan(list.width);
        expect(long.breaks.length).toBeGreaterThan(0);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test('PageInfo: flat at 1280px, every label and value of eight items is whole on one line, the value beside its label', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoStory(page, FLAT, 'itemCount:8');
  const items = root(page).locator('li');
  await expect(items).toHaveCount(8);
  for (let i = 0; i < 8; i++) {
    const label = await textBoxes(labelOf(items.nth(i)));
    const value = await textBoxes(items.nth(i).locator('[data-rop-page-info-value]'));
    expect(label.breaks, `label ${i}`).toEqual([]);
    expect(value.breaks, `value ${i}`).toEqual([]);
    expect(Math.abs(value.rects[0]!.top - label.rects[0]!.top), `item ${i}`).toBeLessThanOrEqual(3);
    expect(value.rects[0]!.left, `item ${i}`).toBeGreaterThan(label.rects.at(-1)!.right);
  }
});

test('PageInfo: a 640px row holds three 10rem cards per line, a 664px row four (the 0.5rem gap counted)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoStory(page, CARDS, 'itemCount:8');
  const perLine = async (row: number) => {
    await root(page).evaluate((el, px) => ((el.parentElement as HTMLElement).style.width = `${px}px`), row);
    await expect(page.getByRole('region')).toHaveCount(0);
    const tops = await root(page).locator('li').evaluateAll((lis) => lis.map((li) => Math.round(li.getBoundingClientRect().top)));
    return [...new Set(tops)].map((top) => tops.filter((t) => t === top).length);
  };
  expect(await perLine(640)).toEqual([3, 3, 2]);
  expect(await perLine(663)).toEqual([3, 3, 2]);
  expect(await perLine(664)).toEqual([4, 4]);
});

test('PageInfo: a blur of the window keeps the focus hold; the region has the focus again when the window does', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoStory(page, CARDS);
  const parent = (px: number) => root(page).evaluate((el, w) => ((el.parentElement as HTMLElement).style.width = `${w}px`), px);
  const state = () =>
    root(page).evaluate((el) => {
      const scroller = el.firstElementChild as HTMLElement;
      return {
        windowFocused: document.hasFocus(),
        active: document.activeElement === scroller,
        role: scroller.getAttribute('role'),
        tabindex: scroller.getAttribute('tabindex'),
      };
    });
  await parent(343);
  await expect(region(page)).toHaveAttribute('tabindex', '0');
  await page.keyboard.press('Tab');
  await expect(region(page)).toBeFocused();
  // The parent grows: the cards fit, the region keeps the focus.
  await parent(1000);
  await expectShades(page, false, false);
  expect(await state()).toEqual({ windowFocused: true, active: true, role: 'region', tabindex: '0' });

  // The window loses the focus, as when the user switches to another app: Playwright keeps every page focused, so the
  // test turns that off and minimises the window. The browser blurs the region and leaves it the active element.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
  await expect.poll(state).toEqual({ windowFocused: false, active: true, role: 'region', tabindex: '0' });

  // The window gets the focus back: so does the region, not the body of the document.
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await expect.poll(state).toEqual({ windowFocused: true, active: true, role: 'region', tabindex: '0' });
  await cdp.detach();

  // The focus then leaves the region: it is a plain container again.
  await region(page).evaluate((el) => (el as HTMLElement).blur());
  await expect.poll(state).toEqual({ windowFocused: true, active: false, role: null, tabindex: null });
});

test.describe('PageInfo: a focus moved by a script while the window is in the background ends the hold when the window has the focus again', () => {
  // A held region (it had the focus, then its parent grew past 40rem), a window that loses the focus, then a script
  // that moves the focus while the window is in the background: the browser sends the region no event then.
  const scenarios = [
    {
      name: 'another control gets the focus',
      move: () => (document.getElementById('other') as HTMLElement).focus(),
      active: 'other',
    },
    {
      name: 'the region drops the focus',
      move: () => (document.querySelector('[data-testid="page-info"]')?.firstElementChild as HTMLElement).blur(),
      active: 'BODY',
    },
  ] as const;
  for (const scenario of scenarios) {
    test(`${scenario.name}: the region is a plain container when the window comes back`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await gotoStory(page, CARDS);
      await page.evaluate(() => {
        const other = document.createElement('button');
        other.id = 'other';
        other.textContent = 'Other';
        document.body.append(other);
      });
      const parent = (px: number) => root(page).evaluate((el, w) => ((el.parentElement as HTMLElement).style.width = `${w}px`), px);
      const state = () =>
        root(page).evaluate((el) => {
          const scroller = el.firstElementChild as HTMLElement;
          const active = document.activeElement;
          return {
            windowFocused: document.hasFocus(),
            active: active === scroller ? 'region' : active?.id || active?.tagName,
            role: scroller.getAttribute('role'),
            tabindex: scroller.getAttribute('tabindex'),
          };
        });
      await parent(343);
      await expect(region(page)).toHaveAttribute('tabindex', '0');
      await page.keyboard.press('Tab');
      await expect(region(page)).toBeFocused();
      await parent(1000);
      await expectShades(page, false, false);
      expect(await state()).toEqual({ windowFocused: true, active: 'region', role: 'region', tabindex: '0' });

      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
      const { windowId } = await cdp.send('Browser.getWindowForTarget');
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
      await expect.poll(state).toEqual({ windowFocused: false, active: 'region', role: 'region', tabindex: '0' });

      // The app moves the focus (a dialog opened by a timer, a notification) while the user is in another window.
      await page.evaluate(scenario.move);
      expect(await state()).toEqual({ windowFocused: false, active: scenario.active, role: 'region', tabindex: '0' });

      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
      await cdp.detach();
      // No landmark and no focus stop left behind in a row that wraps.
      await expect.poll(state).toEqual({ windowFocused: true, active: scenario.active, role: null, tabindex: null });
      await expect(page.getByRole('region')).toHaveCount(0);
      await expect(root(page).locator('[aria-label]')).toHaveCount(1);
    });
  }
});

test.describe('PageInfo: the focus hold across window blurs: repeated, with the row changed meanwhile, and unmounted', () => {
  // The cases next to the script moves above: a window that leaves and comes back more than once, and a row that
  // changes (narrower than 40rem, `flat`, removed) while the window is in the background. Real window blurs: focus
  // emulation off and the window minimised through the DevTools protocol, then restored.
  interface Held {
    windowFocused: boolean;
    active: string | undefined;
    role: string | null;
    tabindex: string | null;
  }
  const state = (page: Page): Promise<Held | null> =>
    page.evaluate(() => {
      const scroller = document.querySelector('[data-testid="page-info"]')?.firstElementChild;
      if (!scroller) return null;
      const active = document.activeElement;
      return {
        windowFocused: document.hasFocus(),
        active: active === scroller ? 'region' : active?.id || active?.tagName,
        role: scroller.getAttribute('role'),
        tabindex: scroller.getAttribute('tabindex'),
      };
    });
  const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
    page.evaluate(
      ([id, args]) =>
        (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: id, updatedArgs: args }),
      [CARDS, updatedArgs] as const,
    );
  const parent = (page: Page, px: number) => root(page).evaluate((el, w) => ((el.parentElement as HTMLElement).style.width = `${w}px`), px);
  const moveToOther = (page: Page) => page.evaluate(() => (document.getElementById('other') as HTMLElement).focus());
  const HELD = { windowFocused: true, active: 'region', role: 'region', tabindex: '0' };

  /** The region has the focus, then its parent grows past 40rem: a held region whose cards fit. */
  async function holdRegion(page: Page): Promise<string[]> {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, CARDS);
    await page.evaluate(() => {
      const other = document.createElement('button');
      other.id = 'other';
      other.textContent = 'Other';
      document.body.append(other);
    });
    await parent(page, 343);
    await expect(region(page)).toHaveAttribute('tabindex', '0');
    await page.keyboard.press('Tab');
    await expect(region(page)).toBeFocused();
    await parent(page, 1000);
    await expectShades(page, false, false);
    expect(await state(page)).toEqual(HELD);
    return errors;
  }

  /** The window goes to the background, `whileAway` runs, the window comes back. */
  async function windowAway(page: Page, whileAway: () => Promise<unknown>): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(false);
    await whileAway();
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
    await cdp.detach();
  }

  test('the window leaves and comes back three times: the hold stays each time, and a script move during a fourth absence ends it', async ({ page }) => {
    const errors = await holdRegion(page);
    for (let i = 0; i < 3; i++) {
      await windowAway(page, async () => {
        expect(await state(page)).toEqual({ ...HELD, windowFocused: false });
      });
      await expect.poll(() => state(page)).toEqual(HELD);
    }
    await windowAway(page, () => moveToOther(page));
    await expect.poll(() => state(page)).toEqual({ windowFocused: true, active: 'other', role: null, tabindex: null });
    await expect(page.getByRole('region')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the parent narrows below 40rem and a script moves the focus while the window is away: the row scrolls, and is a plain container once it fits again', async ({ page }) => {
    const errors = await holdRegion(page);
    await windowAway(page, async () => {
      await parent(page, 343);
      await moveToOther(page);
    });
    // A row that scrolls is a region and a focus stop, held or not.
    await expect.poll(() => state(page)).toEqual({ windowFocused: true, active: 'other', role: 'region', tabindex: '0' });
    // The hold ended with the window's return: once the cards fit, nothing keeps the region.
    await parent(page, 1000);
    await expectShades(page, false, false);
    await expect.poll(() => state(page)).toEqual({ windowFocused: true, active: 'other', role: null, tabindex: null });
    expect(errors).toEqual([]);
  });

  test('the variant changes to flat while the window is away: the region has the focus back, and Tab ends the hold', async ({ page }) => {
    const errors = await holdRegion(page);
    await windowAway(page, () => setArgs(page, { variant: 'flat' }));
    await expect.poll(() => state(page)).toEqual(HELD);
    await page.keyboard.press('Tab');
    await expect.poll(() => state(page)).toEqual({ windowFocused: true, active: 'other', role: null, tabindex: null });
    await expect(page.getByRole('region')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the variant changes to flat and a script moves the focus while the window is away: no region when the window comes back', async ({ page }) => {
    const errors = await holdRegion(page);
    await windowAway(page, async () => {
      await setArgs(page, { variant: 'flat' });
      await moveToOther(page);
    });
    await expect.poll(() => state(page)).toEqual({ windowFocused: true, active: 'other', role: null, tabindex: null });
    await expect(page.getByRole('region')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('the row is removed while the window is away: no error when the window comes back', async ({ page }) => {
    const errors = await holdRegion(page);
    await windowAway(page, async () => {
      await setArgs(page, { itemCount: 0 });
      await expect.poll(() => state(page)).toBeNull();
    });
    await expect(page.getByTestId('frame')).toBeEmpty();
    await expect(page.getByRole('region')).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(page.locator('#other')).toBeFocused();
    expect(errors).toEqual([]);
  });
});

test.describe('PageInfo: flat, long values: the separator never starts a line, in LTR and in RTL (principle 3)', () => {
  // `values:long;itemCount:8`: values that move under their label and break as the last resort make items as wide as
  // the row, so most items start a line; the separator of each of them must be clipped, the others drawn.
  const cases = [
    { viewport: 320, parent: 1280 },
    { viewport: 320, parent: 200 },
    { viewport: 320, parent: 150 },
    { viewport: 768, parent: 1280 },
  ] as const;
  for (const dir of ['ltr', 'rtl'] as const) {
    for (const { viewport, parent } of cases) {
      test(`${dir}, a ${parent}px parent at ${viewport}px: an item that starts a line shows no separator, every other item shows it`, async ({ page }) => {
        await page.setViewportSize({ width: viewport, height: 800 });
        await gotoStory(page, FLAT, `values:long;itemCount:8;locale:de-DE;containerWidth:${parent}`);
        await expect(root(page).locator('li')).toHaveCount(8);
        await root(page).evaluate((el, d) => el.setAttribute('dir', d), dir);
        const result = await root(page).evaluate((el, rtl) => {
          const list = el.querySelector('ul')!.getBoundingClientRect();
          return [...el.querySelectorAll('li')].map((li, index) => {
            const box = li.getBoundingClientRect();
            const sep = index > 0 ? (li.querySelector(':scope > [aria-hidden="true"]') as HTMLElement) : null;
            let shown = false;
            if (sep) {
              const r = sep.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              shown = hit === sep && r.left >= list.left - 0.5 && r.right <= list.right + 0.5;
            }
            // The inline start of a line: the left edge of the list in LTR, its right edge in RTL.
            const startsLine = rtl ? Math.abs(box.right - list.right) < 1 : Math.abs(box.left - list.left) < 1;
            return { top: Math.round(box.top), startsLine, hasSep: sep !== null, shown };
          });
        }, dir === 'rtl');
        // The row does wrap, and at least one item after the first shares a line or starts one: not vacuous.
        expect(new Set(result.map((item) => item.top)).size).toBeGreaterThan(1);
        expect(result.slice(1).some((item) => item.startsLine)).toBe(true);
        result.forEach((item, i) => {
          if (i === 0) expect(item.hasSep).toBe(false);
          else expect(item.shown, `item ${i} (${item.startsLine ? 'starts a line' : 'within a line'})`).toBe(!item.startsLine);
        });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }
});

test('PageInfo: cards from 40rem in RTL, a text value longer than the row: no card passes the root, no region', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const parent of [640, 700]) {
    await gotoStory(page, CARDS, `values:long;itemCount:8;locale:de-DE;containerWidth:${parent}`);
    await expect(root(page).locator('li')).toHaveCount(8);
    await root(page).evaluate((el) => el.setAttribute('dir', 'rtl'));
    await expect(page.getByRole('region')).toHaveCount(0);
    await expectShades(page, false, false);
    const rootBox = await boxOf(root(page));
    const cards = root(page).locator('li');
    for (let i = 0; i < 8; i++) {
      const card = await boxOf(cards.nth(i));
      expect(card.left, `${parent}px, card ${i} left`).toBeGreaterThanOrEqual(rootBox.left - 0.5);
      expect(card.right, `${parent}px, card ${i} right`).toBeLessThanOrEqual(rootBox.right + 0.5);
    }
    // The first card sits on the inline start of the row: its right edge on the root's, in RTL.
    expect(Math.abs((await boxOf(cards.first())).right - rootBox.right), `${parent}px`).toBeLessThanOrEqual(0.5);
    expect((await textBoxes(cards.nth(6).locator('[data-rop-page-info-value]'))).breaks.length, `${parent}px`).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
});
