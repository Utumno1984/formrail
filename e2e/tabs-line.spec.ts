import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { colourOf, pixelsAt } from './helpers/colour';
import { expectFocusRingInside, expectNoHorizontalOverflow } from './helpers/geometry';
import { gotoStory } from './helpers/story';

// #1188: the grey line of `Tabs` and of the Anchor Bar and the line of the selected item are one line, 2px thick, and the
// Anchor Bar has the edge indicators of `Tabs` instead of a native scrollbar.

const LINE_PX = 2;
const ANCHOR = (name: string) => `floorplans-object-page-anchor-bar--${name}`;
const TABLIST = '[role="tablist"]';
const BAR_LIST = '[data-object-page-anchor-bar] ul';
const ITEMS = '[role="tab"], [data-object-page-anchor-bar] a';
const SELECTED = '[role="tab"][aria-selected="true"], [data-object-page-anchor-bar] a[aria-current]';

const edge = (page: Page, side: 'start' | 'end') => page.locator(`[data-rop-tabs-edge="${side}"]`);
const scrollList = (list: Locator, left: number) => list.evaluate((el, x) => (el.scrollLeft = x), left);
/** The page is right to left from the first render. */
const rightToLeft = (page: Page) =>
  page.addInitScript(() => document.addEventListener('readystatechange', () => (document.documentElement.dir = 'rtl')));
const textAt200 = (page: Page) => page.evaluate(() => (document.documentElement.style.fontSize = '32px'));

interface Line {
  /** The token of its colour away from the selected item. */
  grey: `--${string}`;
  vertical?: boolean;
}
const TABS_LINE: Line = { grey: '--color-rop-border-subtle' };
const BAR_LINE: Line = { grey: '--color-rop-border-subtle' };

/**
 * Reads the pixels across the line, all along the list: two rows, the last two of the selected item, each pixel grey or in
 * the primary colour, the same in both; the rows right above and right below are neither. Primary exactly under the
 * selected item. Returns how many pixels are in the primary colour.
 */
async function expectOneLine(page: Page, list: Locator, { grey: token, vertical = false }: Line): Promise<number> {
  await settleMotion(page);
  const grey = String(await colourOf(page, token));
  const primary = String(await colourOf(page, '--color-rop-primary'));
  const box = await list.evaluate((el, { vertical, selected }) => {
    const r = el.getBoundingClientRect();
    const s = el.querySelector(selected)!.getBoundingClientRect();
    const rtl = getComputedStyle(el).direction === 'rtl';
    // The outer edge of the line, and the way from it into the list.
    const outer = vertical ? (rtl ? s.left : s.right) : s.bottom;
    return {
      outer: Math.round(outer),
      inwards: vertical && rtl ? 1 : -1,
      from: Math.round(vertical ? r.top : r.left),
      to: Math.round(vertical ? r.bottom : r.right),
      selected: (vertical ? [s.top, s.bottom] : [s.left, s.right]) as [number, number],
    };
  }, { vertical, selected: SELECTED });
  // Rows from the outside in: one past the line, the two of the line, one past it on the inside.
  const rows = [-1, 0, 1, 2].map((i) => (box.inwards < 0 ? box.outer - 1 - i : box.outer + i));
  const along = Array.from({ length: box.to - box.from }, (_, i) => box.from + i);
  const points = along.flatMap((a) => rows.map((row): [number, number] => (vertical ? [row, a] : [a, row])));
  const pixels = (await pixelsAt(page, points)).map(String);
  let primaryCount = 0;
  const wrong: string[] = [];
  along.forEach((a, i) => {
    const [outside, outer, inner, inside] = pixels.slice(i * 4, i * 4 + 4) as [string, string, string, string];
    const inLine = (c: string) => c === grey || c === primary;
    // A pixel on the boundary of the item may be either colour, or (WebKit) a mix of the two.
    const within = a >= box.selected[0] + 1 && a + 1 <= box.selected[1] - 1;
    const without = a + 1 <= box.selected[0] - 1 || a >= box.selected[1] + 1;
    if (outer !== inner || ((within || without) && !inLine(outer)) || inLine(outside) || inLine(inside)) wrong.push(`${a}: ${outside} | ${outer} | ${inner} | ${inside}`);
    if (outer === primary) primaryCount += 1;
    if ((within && outer !== primary) || (without && outer === primary)) wrong.push(`${a}: ${outer}, selected item at ${box.selected}`);
  });
  expect(wrong).toEqual([]);
  return primaryCount;
}

/** In forced colours, across a gap too: something is painted all along the outer edge of the list. */
async function expectLineAlong(page: Page, list: Locator, vertical: boolean): Promise<void> {
  await list.evaluate((el) => (el.style.gap = '16px'));
  await settleMotion(page);
  const box = (await list.boundingBox())!;
  const length = Math.floor(vertical ? box.height : box.width) - 2;
  const points = Array.from({ length }, (_, i): [number, number] =>
    vertical ? [Math.round(box.x + box.width) - 1, Math.round(box.y) + 1 + i] : [Math.round(box.x) + 1 + i, Math.round(box.y + box.height) - 1],
  );
  const [background, ...line] = (await pixelsAt(page, [[0, 0], ...points])).map(String);
  expect(line.filter((colour) => colour === background)).toEqual([]);
}

/** Positions and sizes of the list, of every item and of what follows the list. */
const geometry = (page: Page) =>
  page.evaluate((items) => {
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(' ');
    };
    const followers = document.querySelectorAll('[role="tablist"], [role="tabpanel"]:not([hidden]), [data-object-page-anchor-bar], section');
    return [...document.querySelectorAll(items), ...followers].map(rect);
  }, ITEMS);

test.describe('one line under Tabs and under the Anchor Bar (#1188)', () => {
  for (const width of [1280, 375]) {
    for (const dir of ['ltr', 'rtl'] as const) {
      test(`${width}px, ${dir}: the tabs, horizontal and vertical, each one selected in turn @engines`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        for (const vertical of [false, true]) {
          await gotoStory(page, vertical ? 'navigation-tabs--vertical' : 'navigation-tabs--horizontal', `dir:${dir}`);
          const tabs = page.getByRole('tab', { disabled: false });
          for (let i = 0; i < (await tabs.count()); i += 1) {
            await tabs.nth(i).click();
            await page.mouse.move(0, 0);
            // Without the focus: the class of its line also positions a focused tab.
            await page.evaluate(() => (document.activeElement as HTMLElement).blur());
            expect(await expectOneLine(page, page.locator(TABLIST), { ...TABS_LINE, vertical })).toBeGreaterThan(20);
          }
        }
      });

      test(`${width}px, ${dir}: the Anchor Bar, with a header above it and without`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        if (dir === 'rtl') await rightToLeft(page);
        for (const story of ['scrollable', 'nothing-to-scroll']) {
          await gotoStory(page, ANCHOR(story));
          expect(await page.evaluate(() => getComputedStyle(document.body).direction)).toBe(dir);
          expect(await expectOneLine(page, page.locator(BAR_LIST), BAR_LINE)).toBeGreaterThan(20);
          await page.locator(SELECTED).evaluate((el) => (el.closest('li')!.nextElementSibling!.firstElementChild as HTMLElement).click());
          await expect(page.locator(ITEMS).nth(1)).toHaveAttribute('aria-current', 'location');
        }
      });
    }

    test(`${width}px: a list that scrolls sideways: whole at the start, in the middle and at the end`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const [story, selector, line] of [
        ['navigation-tabs--many-tabs', TABLIST, TABS_LINE],
        [ANCHOR('many-sections'), BAR_LIST, BAR_LINE],
      ] as const) {
        await gotoStory(page, story);
        const list = page.locator(selector);
        const max = await list.evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(max).toBeGreaterThan(48);
        for (const [left, start, end] of [[0, 0, 1], [Math.round(max / 2), 1, 1], [max, 1, 0]] as const) {
          await scrollList(list, left);
          await expect(edge(page, 'start')).toHaveCount(start);
          await expect(edge(page, 'end')).toHaveCount(end);
          await expectOneLine(page, list, line);
        }
      }
    });
  }

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`${dir}: a vertical list taller than its room, scrolled: the line is whole, also across a gap @engines`, async ({ page }) => {
      await gotoStory(page, 'navigation-tabs--many-tabs', `orientation:vertical;dir:${dir}`);
      const list = page.locator(TABLIST);
      await list.evaluate((el) => (el.style.maxHeight = '160px'));
      for (const gap of ['0px', '16px']) {
        await list.evaluate((el, value) => (el.style.rowGap = value), gap);
        for (const at of [0, 30, 'end'] as const) {
          await list.evaluate((el, top) => (el.scrollTop = top === 'end' ? el.scrollHeight : top), at);
          if (at !== 'end') expect(await list.evaluate((el) => el.scrollTop)).toBe(at);
          const primary = await expectOneLine(page, list, { ...TABS_LINE, vertical: true });
          if (at !== 'end') expect(primary).toBeGreaterThan(0);
        }
      }
      const adjust = () => list.evaluate((el) => getComputedStyle(el).getPropertyValue('print-color-adjust') || getComputedStyle(el).getPropertyValue('-webkit-print-color-adjust'));
      expect(await adjust()).toBe('economy');
      // A background is left out of a printout unless asked for.
      await page.emulateMedia({ media: 'print' });
      expect(await adjust()).toBe('exact');
    });
  }

  // Playwright's Chromium hides the scrollbars: launched here without that switch they take room, as on Windows and Linux.
  for (const dir of ['ltr', 'rtl'] as const) {
    test(`${dir}: a vertical list scrolled by a scrollbar that takes room: the line is beside it, whole`, async ({ playwright, baseURL }) => {
      const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
      try {
        const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 } });
        await gotoStory(page, 'navigation-tabs--many-tabs', `orientation:vertical;dir:${dir}`);
        const list = page.locator(TABLIST);
        await list.evaluate((el) => (el.style.maxHeight = '160px'));
        expect(await list.evaluate((el) => (el as HTMLElement).offsetWidth - el.clientWidth), 'the scrollbar takes room').toBeGreaterThan(0);
        for (const gap of ['0px', '16px']) {
          await list.evaluate((el, value) => (el.style.rowGap = value), gap);
          for (const at of [0, 0.5, 1]) {
            await list.evaluate((el, part) => (el.scrollTop = Math.round(part * (el.scrollHeight - el.clientHeight))), at);
            const primary = await expectOneLine(page, list, { ...TABS_LINE, vertical: true });
            if (at === 0) expect(primary).toBeGreaterThan(0);
          }
        }
      } finally {
        await browser.close();
      }
    });
  }

  test('at a fractional pixel density the grey under an unselected item is painted once, as in the gap beside it', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, deviceScaleFactor: 2.625, viewport: { width: 412, height: 830 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    for (const [story, selector] of [['navigation-tabs--horizontal', TABLIST], [ANCHOR('scrollable'), BAR_LIST]] as const) {
      await gotoStory(page, story);
      await settleMotion(page);
      // A gap between the items, where only the box draws the line, and rows at different fractions of a pixel.
      await page.locator(selector).evaluate((el) => (el.style.columnGap = '12px'));
      for (const shift of [0, 0.25, 0.5, 0.75]) {
        await page.locator(selector).evaluate((el, y) => (el.closest<HTMLElement>('[data-rop-tabs-scroll], [data-object-page-anchor-bar]')!.style.translate = `0 ${y}px`), shift);
        const { x, gap, bottom } = await page.locator(selector).evaluate((el) => {
          const items = [...el.querySelectorAll('[role="tab"], a')].filter((item) => !item.matches('[aria-selected="true"], [aria-current]'));
          const r = items[0]!.getBoundingClientRect();
          return { x: r.left + r.width / 2, gap: r.right + 6, bottom: r.bottom };
        });
        const shot = await page.screenshot({ scale: 'device' });
        const differ = await page.evaluate(async ({ png, xs, y }) => {
          const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
          const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          canvas.drawImage(image, 0, 0);
          const column = (cx: number) => [...canvas.getImageData(Math.round(cx), Math.round(y) - 8, 1, 8).data];
          const [a, b] = xs.map(column) as [number[], number[]];
          return Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));
        }, { png: shot.toString('base64'), xs: [x * 2.625, gap * 2.625], y: bottom * 2.625 });
        expect(differ, `${story}, shifted ${shift}px`).toBeLessThanOrEqual(2);
      }
    }
    await context.close();
  });

  test('at 320px with the text at 200% the line is whole and the page does not overflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, 'navigation-tabs--horizontal');
    await textAt200(page);
    await expectOneLine(page, page.locator(TABLIST), TABS_LINE);
    await expectNoHorizontalOverflow(page.locator('body'));
    await gotoStory(page, ANCHOR('scrollable'));
    await textAt200(page);
    await expect(edge(page, 'end')).toBeVisible();
    await expectOneLine(page, page.locator(BAR_LIST), BAR_LINE);
    await expectNoHorizontalOverflow(page.locator('[data-object-page-scroller]'));
  });

  for (const orientation of ['horizontal', 'vertical'] as const) {
    test(`tabs, ${orientation}: selecting, hovering, pressing, focusing and disabling move nothing, and the line stays whole`, async ({ page }) => {
      await gotoStory(page, 'navigation-tabs--playground', `orientation:${orientation};disabledTab:none`);
      const list = page.locator(TABLIST);
      const line = { ...TABS_LINE, vertical: orientation === 'vertical' };
      const tab = page.getByRole('tab').nth(1);
      const still = async (what: string, before: string[]) => {
        await settleMotion(page);
        expect(await geometry(page), what).toEqual(before);
        await expectOneLine(page, list, line);
      };
      // The panel of each tab is as tall as its content: compare with the second one already open.
      await tab.click();
      await page.mouse.move(0, 0);
      await settleMotion(page);
      const before = await geometry(page);
      await page.getByRole('tab').nth(2).hover();
      await still('hover', before);
      await page.mouse.move(0, 0);
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press(orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight');
      await expect(page.getByRole('tab', { selected: true })).toBeFocused();
      await expectFocusRingInside(page.getByRole('tab', { selected: true }));
      expect((await geometry(page)).slice(0, 4), 'selection and keyboard focus').toEqual(before.slice(0, 4));
      await expectOneLine(page, list, line);
      const idle = await geometry(page);
      await page.evaluate(() => {
        const channel = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__;
        channel.emit('updateStoryArgs', { storyId: new URLSearchParams(location.search).get('id'), updatedArgs: { disabledTab: 'tab-4' } });
      });
      await expect(page.getByRole('tab').nth(3)).toBeDisabled();
      await still('disabled', idle);
    });
  }

  test('Anchor Bar: hovering, pressing and focusing a link move nothing, its height stays at least 44px and the line whole', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, ANCHOR('scrollable'));
    const list = page.locator(BAR_LIST);
    const links = page.locator(ITEMS);
    for (const height of await links.evaluateAll((all) => all.map((a) => a.getBoundingClientRect().height))) expect(height).toBeGreaterThanOrEqual(44);
    const before = await geometry(page);
    const still = async () => {
      await settleMotion(page);
      expect(await geometry(page)).toEqual(before);
      await expectOneLine(page, list, BAR_LINE);
    };
    await links.nth(2).hover();
    await still();
    await page.mouse.down();
    await still();
    await page.mouse.move(0, 400);
    await page.mouse.up();
    for (const i of [0, 1]) {
      await expectFocusRingInside(links.nth(i));
      await links.nth(i).focus();
      await still();
    }
  });

  test('forced colours: the line is there and the selected item is told apart by its colour @engines', async ({ page, browserName }) => {
    // WebKit does not emulate forced colours.
    test.skip(browserName === 'webkit');
    await page.emulateMedia({ forcedColors: 'active' });
    for (const [story, vertical] of [['navigation-tabs--horizontal', false], ['navigation-tabs--vertical', true], [ANCHOR('scrollable'), false]] as const) {
      await gotoStory(page, story);
      await settleMotion(page);
      const side: 'borderRightColor' | 'borderBottomColor' = vertical ? 'borderRightColor' : 'borderBottomColor';
      const system = (name: string) =>
        page.evaluate((colour) => {
          const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: `color: ${colour}` }));
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        }, name);
      const colours = await page.locator(ITEMS).evaluateAll((all, s) => all.map((el) => [el.matches('[aria-selected="true"], [aria-current]'), getComputedStyle(el)[s as 'borderBottomColor']] as const), side);
      expect(colours.filter(([on]) => on).map(([, c]) => c)).toEqual([await system('Highlight')]);
      expect(new Set(colours.filter(([on]) => !on).map(([, c]) => c))).toEqual(new Set([await system('CanvasText')]));
      const owner = page.locator(story.startsWith('nav') && vertical ? TABLIST : '[data-rop-tabs-scroll], [data-object-page-anchor-bar] > div');
      // The line of the list: the background of a vertical list, the border of the box around a horizontal one.
      const rest = await owner.evaluate((el, vertical) => {
        if (vertical) {
          const { backgroundImage, backgroundSize } = getComputedStyle(el);
          return [backgroundImage.match(/rgba?\([^)]*\)/)![0], backgroundSize.split(' ')[0]];
        }
        const style = getComputedStyle(el, '::before');
        return [style.borderBottomColor, style.borderBottomWidth];
      }, vertical);
      expect(rest).toEqual([await system('CanvasText'), `${LINE_PX}px`]);
      await expectLineAlong(page, page.locator(story.startsWith('nav') ? TABLIST : BAR_LIST), vertical);
    }
  });

  test('forced colours: a background colour given to a vertical list gives way to Canvas, the line stays @engines', async ({ page, browserName }) => {
    // WebKit does not emulate forced colours.
    test.skip(browserName === 'webkit');
    await page.emulateMedia({ forcedColors: 'active' });
    await gotoStory(page, 'navigation-tabs--vertical');
    const list = page.locator(TABLIST);
    // A utility of the library, and a plain rule outside any cascade layer.
    await page.addStyleTag({ content: '.consumer-background { background-color: #1e293b }' });
    for (const name of ['bg-rop-primary', 'consumer-background']) {
      await list.evaluate((el, value) => el.classList.add(value), name);
      const [actual, canvas] = await list.evaluate((el) => {
        const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'background-color: Canvas' }));
        const colours = [getComputedStyle(el).backgroundColor, getComputedStyle(probe).backgroundColor];
        probe.remove();
        return colours;
      });
      expect(actual, name).toBe(canvas);
      await list.evaluate((el, value) => el.classList.remove(value), name);
    }
    await list.evaluate((el) => el.classList.add('consumer-background'));
    await expectLineAlong(page, list, true);
  });

  test('on paper: no indicator over the text, and the line of the Anchor Bar stays under its links', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    for (const [story, selector, line] of [['navigation-tabs--many-tabs', TABLIST, TABS_LINE], [ANCHOR('scrollable'), BAR_LIST, BAR_LINE]] as const) {
      await page.emulateMedia({ media: 'screen' });
      await gotoStory(page, story);
      await expect(edge(page, 'end')).toBeVisible();
      await page.emulateMedia({ media: 'print' });
      await expect(edge(page, 'end')).toBeHidden();
      await expectOneLine(page, page.locator(selector), line);
    }
  });
});

/** The part of the list that no indicator covers. */
const clearZone = (page: Page) =>
  page.locator(BAR_LIST).evaluate((list) => {
    let { left, right } = list.getBoundingClientRect();
    const middle = (left + right) / 2;
    for (const el of document.querySelectorAll('[data-rop-tabs-edge]')) {
      const r = el.getBoundingClientRect();
      if (r.left < middle) left = r.right;
      else right = r.left;
    }
    return { left, right };
  });

/** The links whose middle the pointer would hit now. */
const reachable = (page: Page) =>
  page.locator(`${BAR_LIST} a`).evaluateAll((links) =>
    links.filter((a) => {
      const r = a.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && a.contains(hit);
    }).map((a) => a.textContent ?? ''),
  );

test.describe('the Anchor Bar that overflows (#1188)', () => {
  test.beforeEach(async ({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

  for (const width of [320, 375, 768, 1280]) {
    test(`${width}px: no native scrollbar; with clicks alone every section is reached, and back`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoStory(page, ANCHOR('many-sections'));
      const list = page.locator(BAR_LIST);
      expect(await list.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none');
      await scrollList(list, 0);
      await expect(edge(page, 'start')).toHaveCount(0);
      const box = (await list.boundingBox())!;
      const end = (await edge(page, 'end').boundingBox())!;
      expect(Math.abs(end.x + end.width - (box.x + box.width))).toBeLessThanOrEqual(0.5);
      const all = await page.locator(`${BAR_LIST} a`).allTextContents();
      const seen = new Set(await reachable(page));
      let clicks = 0;
      while ((await edge(page, 'end').count()) > 0) {
        await edge(page, 'end').click();
        for (const name of await reachable(page)) seen.add(name);
        expect(++clicks).toBeLessThan(40);
      }
      expect([...seen].sort()).toEqual([...all].sort());
      await page.getByRole('link', { name: 'Full audit log' }).click();
      await expect(page.getByRole('heading', { name: 'Full audit log' })).toBeFocused();
      await expect(edge(page, 'start')).toBeVisible();
      clicks = 0;
      while ((await edge(page, 'start').count()) > 0) {
        await edge(page, 'start').click();
        expect(++clicks).toBeLessThan(40);
      }
      expect(await list.evaluate((el) => el.scrollLeft)).toBe(0);
    });
  }

  test('a click on an indicator takes no focus, moves no page and keeps the current section', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await gotoStory(page, ANCHOR('scrollable'));
    const first = page.locator(`${BAR_LIST} a`).first();
    await first.focus();
    await edge(page, 'end').click();
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute('aria-current', 'location');
    expect(await page.locator('[data-object-page-scroller]').evaluate((el) => el.scrollTop)).toBe(0);
    await expect(edge(page, 'start')).toBeVisible();
  });

  for (const story of ['scrollable', 'many-sections']) {
    for (const from of ['start', 'end'] as const) {
      test(`${story}: dir changed on an open page, from the ${from} of the list: the indicators are mirrored and scroll @engines`, async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 700 });
        await gotoStory(page, ANCHOR(story));
        const list = page.locator(BAR_LIST);
        if (from === 'end') {
          await list.evaluate((el) => (el.scrollLeft = el.scrollWidth));
          await expect(edge(page, 'end')).toHaveCount(0);
        }
        for (const dir of ['rtl', 'ltr'] as const) {
          await page.evaluate((value) => (document.documentElement.dir = value), dir);
          // A change of direction leaves the list at its new start, by itself.
          await expect(edge(page, 'start')).toHaveCount(0);
          const box = (await list.boundingBox())!;
          const end = (await edge(page, 'end').boundingBox())!;
          expect(Math.abs(dir === 'rtl' ? end.x - box.x : end.x + end.width - box.x - box.width)).toBeLessThanOrEqual(0.5);
          await expect(edge(page, 'end')).toHaveClass(new RegExp(dir === 'rtl' ? 'bg-linear-to-r' : 'bg-linear-to-l'));
          await expect(edge(page, 'end').locator('path')).toHaveAttribute('d', dir === 'rtl' ? 'M10 3 5 8l5 5' : 'm6 3 5 5-5 5');
          await edge(page, 'end').click();
          await expect.poll(() => list.evaluate((el) => Math.round(el.scrollLeft))).not.toBe(0);
          expect(Math.sign(await list.evaluate((el) => el.scrollLeft))).toBe(dir === 'rtl' ? -1 : 1);
          await expect(edge(page, 'start')).toBeVisible();
        }
      });
    }
  }

  for (const dir of ['ltr', 'rtl'] as const) {
    test(`${dir}: each link focused with Tab is clear of the indicators, and an indicator scrolls towards its side @engines`, async ({ page, browserName }) => {
      await page.setViewportSize({ width: 375, height: 700 });
      if (dir === 'rtl') await rightToLeft(page);
      await gotoStory(page, ANCHOR('scrollable'), 'sectionCount:10');
      const list = page.locator(BAR_LIST);
      const links = page.locator(`${BAR_LIST} a`);
      const [box, end] = [(await list.boundingBox())!, (await edge(page, 'end').boundingBox())!];
      if (dir === 'rtl') expect(Math.abs(end.x - box.x)).toBeLessThanOrEqual(0.5);
      else expect(Math.abs(end.x + end.width - box.x - box.width)).toBeLessThanOrEqual(0.5);
      await edge(page, 'end').click();
      expect(Math.sign(await list.evaluate((el) => el.scrollLeft))).toBe(dir === 'rtl' ? -1 : 1);
      await edge(page, 'start').click();
      await expect(edge(page, 'start')).toHaveCount(0);
      // Safari on the Mac goes to links with Option+Tab.
      const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      await links.first().focus();
      const count = await links.count();
      for (const [press, order] of [[key, Array.from({ length: count - 1 }, (_, i) => i + 1)], [`Shift+${key}`, Array.from({ length: count - 1 }, (_, i) => count - 2 - i)]] as const) {
        for (const i of order) {
          await page.keyboard.press(press);
          await expect(links.nth(i)).toBeFocused();
          await expect(async () => {
            const zone = await clearZone(page);
            const link = (await links.nth(i).boundingBox())!;
            expect(link.x).toBeGreaterThanOrEqual(zone.left - 1);
            expect(link.x + link.width).toBeLessThanOrEqual(zone.right + 1);
          }).toPass();
        }
      }
    });
  }

  for (const width of [320, 375]) {
    test(`${width}px with the text at 200%: the indicators take 48px each, and a focused link has all the room between them @engines`, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, ANCHOR('many-sections'));
      await textAt200(page);
      const links = page.locator(`${BAR_LIST} a`);
      const key = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      await links.first().focus();
      let wider = 0;
      for (let i = 1; i < (await links.count()) - 1; i += 1) {
        await page.keyboard.press(key);
        await expect(links.nth(i)).toBeFocused();
        await expect(async () => {
          const indicators = await page.locator('[data-rop-tabs-edge]').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().width));
          expect(indicators).toEqual([48, 48]);
          const zone = await clearZone(page);
          const link = (await links.nth(i).boundingBox())!;
          const shown = Math.min(link.x + link.width, zone.right) - Math.max(link.x, zone.left);
          expect(shown).toBeGreaterThanOrEqual(Math.min(link.width, width - 96) - 1);
        }).toPass();
        if ((await links.nth(i).boundingBox())!.width > width - 96) wider += 1;
      }
      // The case of a title wider than the room is part of the test.
      expect(wider).toBeGreaterThan(0);
    });
  }

  for (const dir of ['ltr', 'rtl'] as const) {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`${dir}, motion ${reducedMotion}: a link focused with Tab keeps its place when the active section changes, and the active one is centred again once the focus leaves @engines`, async ({ page, browserName }) => {
        await page.emulateMedia({ reducedMotion });
        await page.setViewportSize({ width: 375, height: 700 });
        if (dir === 'rtl') await rightToLeft(page);
        await gotoStory(page, ANCHOR('scrollable'), 'sectionCount:10');
        const list = page.locator(BAR_LIST);
        const links = page.locator(`${BAR_LIST} a`);
        // Right to left the start is 0 and the rest is negative. Chromium opens the list at 1, out of that range, and
        // goes back to 0 by itself at a later layout, with no write by the page: both are the start.
        const left = () => list.evaluate((el, rtl) => Math.round(rtl ? Math.min(0, el.scrollLeft) : el.scrollLeft), dir === 'rtl');
        // The page is scrolled by code: the section changes with no key press and no pointer. The change that follows
        // proves the one before has been dealt with in full (React runs the effects of a render before the next one).
        const activate = async (index: number) => {
          await page.locator('[data-object-page-scroller]').evaluate((el, i) => {
            const section = el.querySelectorAll('section')[i]!;
            el.scrollTop += section.getBoundingClientRect().top - el.getBoundingClientRect().top - 60;
          }, index);
          await expect(links.nth(index)).toHaveAttribute('aria-current', 'location');
          await expect(page.locator(`${BAR_LIST} a[aria-current]`)).toHaveCount(1);
        };
        await expect(links.first()).toHaveAttribute('aria-current', 'location');
        await links.first().focus();
        await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
        const focused = links.nth(1);
        await expect(focused).toBeFocused();
        const before = await left();
        await activate(7);
        await activate(5);
        await activate(6);
        expect(await left()).toBe(before);
        await expect(focused).toBeFocused();
        const zone = await clearZone(page);
        const box = (await focused.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(zone.left - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(zone.right + 1);

        await focused.evaluate((el) => el.blur());
        await activate(5);
        await expect
          .poll(async () => {
            const [bar, link] = [(await list.boundingBox())!, (await links.nth(5).boundingBox())!];
            return Math.abs(link.x + link.width / 2 - bar.x - bar.width / 2);
          })
          .toBeLessThanOrEqual(1);
      });
    }
  }

  test('a press on a link half under an indicator does not move it: the click goes through', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await gotoStory(page, ANCHOR('scrollable'), 'sectionCount:10');
    const list = page.locator(BAR_LIST);
    const link = page.getByRole('link', { name: 'Contacts' });
    // Its first 20px are clear of the end indicator, the rest is under it.
    const zone = await clearZone(page);
    const x = (await link.boundingBox())!.x;
    await scrollList(list, Math.round(x - zone.right + 20));
    await expect(edge(page, 'start')).toBeVisible();
    const box = (await link.boundingBox())!;
    const left = await list.evaluate((el) => el.scrollLeft);
    await page.mouse.move(box.x + 8, box.y + box.height / 2);
    await page.mouse.down();
    expect(await list.evaluate((el) => el.scrollLeft)).toBe(left);
    await page.mouse.up();
    await expect(page.getByRole('heading', { name: 'Contacts' })).toBeFocused();
  });

  test('touch or trackpad: the list still scrolls by itself, and the indicators follow; axe is clean with both', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await gotoStory(page, ANCHOR('scrollable'), 'sectionCount:10');
    await page.locator(BAR_LIST).hover();
    await page.mouse.wheel(120, 0);
    await expect.poll(() => page.locator(BAR_LIST).evaluate((el) => el.scrollLeft)).toBe(120);
    await expect(edge(page, 'start')).toBeVisible();
    await expect(edge(page, 'end')).toBeVisible();
    await expectNoA11yViolations(page);
    expect(await page.getByRole('navigation').ariaSnapshot()).not.toMatch(/img|button/);
  });

  test('sections that fit: no indicator; fewer and more of them are followed', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 700 });
    await gotoStory(page, ANCHOR('scrollable'), 'sectionCount:3');
    await expect(page.locator('[data-rop-tabs-edge]')).toHaveCount(0);
    await page.evaluate(() => {
      const channel = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__;
      channel.emit('updateStoryArgs', { storyId: new URLSearchParams(location.search).get('id'), updatedArgs: { sectionCount: 10 } });
    });
    await expect(edge(page, 'end')).toBeVisible();
  });
});
