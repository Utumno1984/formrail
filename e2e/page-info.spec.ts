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

  test('from 640px of width the cards wrap on a grid: no region, no focus stop, no shade', async ({ page }) => {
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
