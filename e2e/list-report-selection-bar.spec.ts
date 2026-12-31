import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { gotoStory } from './helpers/story';

// #1161, #1171: the selection bar on small screens without pagination, and the focus when "Select all N results" goes away.
const FREE = 'internal-selectionbarfixture--not-paginated';
const FREE_PAGED = 'internal-selectionbarfixture--paginated';
const PRO = 'internal-virtualselectionbarfixture--not-paginated';
const OUTSIDE = 'internal-selectionbarfixture--changed-from-outside';

const bar = (page: Page): Locator => page.locator('[data-rop-selection-bar]');
const count = (page: Page): Locator => page.locator('[data-rop-selection-count]');
const actions = (page: Page): Locator => bar(page).getByRole('button', { name: /^(Action \d|Approve|Export|Assign)$/ });

async function box(l: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  const b = await l.boundingBox();
  if (!b) throw new Error('no bounding box');
  return b;
}
async function selectFirst(page: Page, text = '1 selected'): Promise<void> {
  await page.locator('tbody td input[type="checkbox"]').first().click();
  await expect(count(page)).toHaveText(text);
}
/** The height of a bar with one row: the button that clears, plus the padding and the border of the bar. */
const oneRow = (page: Page): Promise<number> =>
  bar(page).evaluate((el) => {
    const cs = getComputedStyle(el);
    const edges = [cs.paddingTop, cs.paddingBottom, cs.borderTopWidth, cs.borderBottomWidth].reduce((sum, v) => sum + parseFloat(v), 0);
    return el.querySelector('button')!.getBoundingClientRect().height + edges;
  });

const LONG = '10,000 selected (9,975 on other pages)';
const data = (page: Page): Locator => bar(page).getByRole('toolbar').getByRole('button');
const more = (page: Page): Locator => bar(page).locator('[data-rop-overflow-more]');

/** The buttons and the count that cover each other or are out of the bar, once the menu follows the width. */
const covered = (page: Page): Promise<string[]> =>
  bar(page).evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const parts = [...el.querySelectorAll('button, [data-rop-selection-count]')]
      .filter((part) => part.getClientRects().length > 0)
      .map((part) => ({ name: part.textContent || 'Clear selection', rect: part.getBoundingClientRect() }));
    const edge = el.getBoundingClientRect();
    return parts.flatMap(({ name, rect: a }, n) => [
      ...(a.left < edge.left || a.right > edge.right ? [`${name} out of the bar`] : []),
      ...parts
        .slice(n + 1)
        .filter(({ rect: b }) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5)
        .map((other) => `${name} and ${other.name}`),
    ]);
  });

test.describe('selection bar without pagination', () => {
  for (const width of [320, 375, 639]) {
    for (const [name, story, args, pagedStory] of [
      ['free', FREE, 'actions:seven', FREE_PAGED],
      ['Pro', PRO, 'actions:7', PRO],
    ] as const) {
      test(`${name} at ${width}px, seven actions: the next line, at the full width of the bar`, async ({ page }) => {
        await page.setViewportSize({ width, height: 704 });
        await gotoStory(page, story, args);
        await selectFirst(page);
        await expect(actions(page)).toHaveCount(7);
        const b = await box(bar(page));
        const c = await box(count(page));
        const slot = await box(actions(page).first().locator('..'));
        expect(slot.y).toBeGreaterThanOrEqual(c.y + c.height);
        // As wide as the bar, or with every action on one line.
        const tops = new Set((await Promise.all((await actions(page).all()).map(box))).map((a) => Math.round(a.y)));
        if (tops.size > 1) expect(slot.width).toBeGreaterThanOrEqual(b.width - 10);
        expect(b.x + b.width - (slot.x + slot.width)).toBeLessThanOrEqual(10);
        await expectNoHorizontalOverflow(bar(page));

        await gotoStory(page, pagedStory, `${args};paginated:!true`);
        await selectFirst(page);
        // The paginated Pro keeps the room of its own "Select all" line when offered: never less than this bar.
        expect(b.height).toBeLessThanOrEqual((await box(bar(page))).height + 0.5);
      });
    }
  }

  for (const [width, args] of [[320, 'one'], [375, 'one'], [375, 'two'], [639, 'one'], [639, 'two'], [320, 1], [375, 1], [375, 2], [639, 1], [639, 2]] as const) {
    const pro = typeof args === 'number';
    test(`${pro ? 'Pro ' : ''}at ${width}px, short actions that fit beside the count (${args}): one row`, async ({ page }) => {
      await page.setViewportSize({ width, height: 704 });
      await gotoStory(page, pro ? PRO : FREE, `actions:${args}`);
      await selectFirst(page);
      await expect(actions(page)).toHaveCount(args === 'one' || args === 1 ? 1 : 2);
      expect(Math.abs((await box(bar(page))).height - (await oneRow(page)))).toBeLessThanOrEqual(1);
      const c = await box(count(page));
      for (const action of await actions(page).all()) {
        const a = await box(action);
        expect(a.x).toBeGreaterThanOrEqual(c.x + c.width);
        expect(Math.abs(a.y + a.height / 2 - (c.y + c.height / 2))).toBeLessThanOrEqual(2);
      }
    });
  }

  for (const [name, story, args] of [['', FREE, 'actions:seven'], ['Pro ', PRO, 'actions:7']] as const) {
    test(`${name}from 640px the actions stay beside the count`, async ({ page }) => {
      await page.setViewportSize({ width: 640, height: 704 });
      await gotoStory(page, story, args);
      await selectFirst(page);
      const c = await box(count(page));
      const slot = await box(actions(page).first().locator('..'));
      expect(slot.x).toBeGreaterThanOrEqual(c.x + c.width);
      expect(Math.abs(slot.y + slot.height / 2 - (c.y + c.height / 2))).toBeLessThanOrEqual(2);
    });

    test(`${name}at 320px the focus line of every action on the wrapped lines is fully visible`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 704 });
      await gotoStory(page, story, args);
      await selectFirst(page);
      await bar(page).getByRole('button', { name: 'Clear selection' }).focus();
      for (let n = 0; n < 7; n += 1) {
        await page.keyboard.press('Tab');
        const action = actions(page).nth(n);
        await expect(action).toBeFocused();
        const ring = await action.evaluate((el) => {
          const own = getComputedStyle(el);
          const reach = Math.max(0, parseFloat(own.outlineWidth) + parseFloat(own.outlineOffset));
          const r = el.getBoundingClientRect();
          const cut: string[] = [];
          for (let up = el.parentElement; up; up = up.parentElement) {
            if (getComputedStyle(up).overflow === 'visible') continue;
            const a = up.getBoundingClientRect();
            if (r.left - reach < a.left || r.right + reach > a.right || r.top - reach < a.top || r.bottom + reach > a.bottom) cut.push(up.className);
          }
          // The middle of each side, and nothing painted over it.
          const over = [[r.left + 1, r.top + r.height / 2], [r.right - 1, r.top + r.height / 2], [r.left + r.width / 2, r.top + 1], [r.left + r.width / 2, r.bottom - 1]]
            .some(([x, y]) => !el.contains(document.elementFromPoint(x!, y!)));
          return { shown: own.outlineStyle !== 'none' && parseFloat(own.outlineWidth) > 0, cut, over };
        });
        expect(ring).toEqual({ shown: true, cut: [], over: false });
      }
    });
  }
});

test.describe('selection bar without pagination, below 640px: `bulkActions` and `bulkActionItems` together', () => {
  /** The box of the actions as data, and how wide its buttons are on one line. */
  const room = (page: Page): Promise<{ width: number; natural: number }> =>
    bar(page).getByRole('toolbar').evaluate((el) => {
      const { width } = el.parentElement!.getBoundingClientRect();
      el.style.width = 'max-content';
      const natural = el.getBoundingClientRect().width;
      el.style.width = '';
      return { width, natural };
    });

  /**
   * The button that clears at the start of the bar and the count on its line; the actions one next to the other, up to
   * the margin of the bar, on every line. `apart`: whether the last line has only the actions as data;
   * not said, either way. Whatever the case, nothing covers anything.
   */
  async function expectGrouped(page: Page, { rtl = false, apart }: { rtl?: boolean; apart?: boolean } = {}): Promise<void> {
    expect(await covered(page)).toEqual([]);
    const b = await box(bar(page));
    // Distances from the start of the bar, whatever the direction.
    const at = async (l: Locator) => {
      const r = await box(l);
      return { start: rtl ? b.x + b.width - r.x - r.width : r.x - b.x, width: r.width, middle: r.y + r.height / 2 };
    };
    const c = await at(count(page));
    const x = await at(bar(page).getByRole('button', { name: 'Clear selection' }));
    expect(Math.abs(x.middle - c.middle)).toBeLessThanOrEqual(2);
    expect(c.start).toBeGreaterThanOrEqual(x.start + x.width);
    // In the middle of the column of the checkboxes.
    expect(Math.abs(x.start - 4)).toBeLessThanOrEqual(1);
    const all = [...(await actions(page).all()), ...(await data(page).all())];
    const buttons = await Promise.all(all.map(at));
    const lines = new Map<number, typeof buttons>();
    for (const a of buttons) {
      const middle = [...lines.keys()].find((m) => Math.abs(m - a.middle) <= 2) ?? a.middle;
      lines.set(middle, [...(lines.get(middle) ?? []), a]);
    }
    // The free ones and the others share the last line, or not: the case is the one it says.
    const last = [...lines.values()].at(-1)!;
    if (apart) expect(last).toHaveLength(await data(page).count());
    else if (apart === false) expect(last.length).toBeGreaterThan(await data(page).count());
    for (const line of lines.values()) {
      expect(line[0]!.start).toBeGreaterThanOrEqual(7.5);
      for (const [n, a] of line.entries()) {
        const next = line[n + 1];
        const gap = (next ? next.start : b.width) - (a.start + a.width);
        expect(gap, `after button ${n} of the line`).toBeGreaterThanOrEqual(7);
        expect(gap, `after button ${n} of the line`).toBeLessThanOrEqual(9);
      }
    }
    // With no menu nothing is left to measure: no wider than its buttons.
    if ((await more(page).count()) === 0) {
      const { width, natural } = await room(page);
      expect(width).toBeLessThanOrEqual(natural + 0.5);
    }
    await expectNoHorizontalOverflow(bar(page));
  }

  for (const [name, story, words] of [['free', FREE, ['', 'one', 'two', 'three']], ['Pro', PRO, ['', '1', '2', '3']]] as const) {
    for (const [width, free, items, long, rtl, apart] of [
      [414, 3, 1, true, false, false],
      [320, 1, 1, true, false, false],
      [375, 1, 1, true, false, false],
      [320, 1, 2, true, false, false],
      [320, 1, 1, true, true, false],
      [414, 3, 1, true, true, false],
      // The free one beside the short count.
      [320, 1, 2, false, false, true],
    ] as const) {
      test(`${name} at ${width}px, ${free} + ${items}, ${long ? 'long' : 'short'} count${rtl ? ', RTL' : ''}: ${apart ? 'a group on each line' : 'one group'} at the end`, async ({ page }) => {
        await page.setViewportSize({ width, height: 704 });
        await gotoStory(page, story, `actions:${words[free]};items:${items};longCount:!${long}`);
        if (rtl) await page.evaluate(() => (document.documentElement.dir = 'rtl'));
        await selectFirst(page, long ? LONG : undefined);
        await expect(actions(page)).toHaveCount(free);
        await expectGrouped(page, { rtl, apart });
      });
    }

    for (const free of [1, 2, 3] as const) {
      test(`${name}, ${free} + one that is always in the menu: its button is as wide as its text, next to the free ones`, async ({ page }) => {
        await gotoStory(page, story, `actions:${words[free]};danger:!true`);
        await selectFirst(page);
        for (const rtl of [false, true]) {
          await page.evaluate((dir) => (document.documentElement.dir = dir), rtl ? 'rtl' : 'ltr');
          for (const width of [320, 414, 480, 639]) {
            await page.setViewportSize({ width, height: 704 });
            await expect(data(page)).toHaveText(['More']);
            const { natural } = await room(page);
            expect(Math.abs((await box(more(page))).width - natural), `at ${width}px`).toBeLessThanOrEqual(0.5);
            // At the widest they are all beside the count; below, the button may be under the free ones, at the end too.
            await expectGrouped(page, { rtl, apart: width === 639 ? false : undefined });
          }
        }
        await more(page).click();
        await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible();
      });
    }

    for (const [free, never, items, danger] of [
      [1, 3, 0, false],
      [1, 2, 0, true],
      [1, 2, 1, false],
      [1, 2, 1, true],
      [3, 2, 1, false],
    ] as const) {
      test(`${name}, ${free} + ${never} never in the menu${items ? ` + ${items} that may be` : ''}${danger ? ' + one always' : ''}: nothing covers anything, at any width`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 704 });
        await gotoStory(page, story, `actions:${words[free]};never:${never};items:${items};danger:!${danger}`);
        await selectFirst(page);
        const fixed = ['Print', 'Share', 'Archive'].slice(0, never);
        const seen = new Map<number, string[]>();
        // Up and then down: the same at a width whatever the one before.
        for (const width of [320, 375, 390, 414, 480, 639, 480, 414, 390, 375, 320]) {
          await page.setViewportSize({ width, height: 704 });
          expect(await covered(page), `at ${width}px`).toEqual([]);
          const shown = await data(page).allTextContents();
          expect(shown.slice(0, never)).toEqual(fixed);
          if (seen.has(width)) {
            expect(shown, `at ${width}px, coming down`).toEqual(seen.get(width));
          } else {
            await expectGrouped(page);
            seen.set(width, shown);
          }
        }
        await page.evaluate(() => (document.documentElement.dir = 'rtl'));
        await page.setViewportSize({ width: 414, height: 704 });
        expect(await covered(page), 'RTL').toEqual([]);
        await expectGrouped(page, { rtl: true });
      });
    }

    // The actions as data on the line, the same at every width.
    for (const [what, args, shown] of [
      ['1 + a long one on its own', `actions:${words[1]};longItem:!true`, ['Request more information']],
      ['2 + a long one on its own', `actions:${words[2]};longItem:!true`, ['Request more information']],
      ['1 + 2, a long text for the menu', `actions:${words[1]};items:2;longMore:!true`, ['Item one', 'Item two']],
      ['1 + 1 + one always in the menu, a long text for it', `actions:${words[1]};items:1;danger:!true;longMore:!true`, ['Item one', 'Additional actions']],
    ] as const) {
      test(`${name}, ${what}: nothing covers anything, at any width`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 704 });
        await gotoStory(page, story, args);
        await selectFirst(page);
        for (const rtl of [false, true]) {
          await page.evaluate((dir) => (document.documentElement.dir = dir), rtl ? 'rtl' : 'ltr');
          for (const width of [320, 345, 360, 375, 414, 450, 480, 639, 414, 375, 345]) {
            await page.setViewportSize({ width, height: 704 });
            const at = `at ${width}px${rtl ? ', RTL' : ''}`;
            expect(await covered(page), at).toEqual([]);
            expect(await data(page).allTextContents(), at).toEqual(shown);
            if (width === 360 || width === 639) await expectGrouped(page, { rtl });
          }
        }
      });
    }

    test(`${name}: the actions as data that do not fit are in the menu, and come back when there is room`, async ({ page }) => {
      // Too narrow for the three on their own line: the bar of the Pro is as wide as the screen.
      const narrow = story === FREE ? 320 : 288;
      await page.setViewportSize({ width: narrow, height: 704 });
      await gotoStory(page, story, `actions:${words[1]};items:3;longCount:!true`);
      await selectFirst(page, LONG);
      for (let n = 0; n < 2; n += 1) {
        await expect(more(page)).toBeVisible();
        // With a menu, on a line of their own.
        await expectGrouped(page, { apart: true });
        const shown = (await data(page).count()) - 1;
        await more(page).click();
        await expect(page.getByRole('menuitem', { name: /^Item/ })).toHaveCount(3 - shown);
        await page.keyboard.press('Escape');
        // Wide enough for the four on their own line, not for the free one beside the count: the fixtures differ in width.
        await page.setViewportSize({ width: story === FREE ? 414 : 375, height: 704 });
        await expect(data(page)).toHaveText(['Item one', 'Item two', 'Item three']);
        await expectGrouped(page, { apart: false });
        await page.setViewportSize({ width: narrow, height: 704 });
      }
    });
  }
});

test.describe('selection bar without pagination, below 640px: `bulkActionItems` only', () => {
  const WIDTHS = [320, 345, 360, 375, 414, 450, 480, 560, 639];
  const NONE = [['free', FREE, 'actions:none'], ['Pro', PRO, 'actions:0']] as const;

  for (const [name, story, none] of NONE) {
    for (const [what, args, first] of [
      ['a long one on its own', 'longItem:!true', ['Request more information']],
      ['two never in the menu and one that may be', 'never:2;items:1', ['Print', 'Share']],
      ['the same, a long text for the menu', 'never:2;items:1;longMore:!true', ['Print', 'Share']],
      ['three that may be, a long text for the menu', 'items:3;longMore:!true', []],
      ['two that may be and one always, a long text for the menu', 'items:2;danger:!true;longMore:!true', []],
      ['two never in the menu and one always', 'never:2;danger:!true', ['Print', 'Share', 'More']],
    ] as const) {
      // One test for each direction and length of the count: all of them in one test is too long for a busy machine.
      for (const [rtl, long] of [[false, false], [false, true], [true, false], [true, true]] as const) {
        const which = `${rtl ? 'RTL' : 'LTR'}, ${long ? 'long' : 'short'} count`;
        test(`${name}, ${what}, ${which}: nothing covers anything, at any width`, async ({ page }) => {
          await page.setViewportSize({ width: 320, height: 704 });
          await gotoStory(page, story, `${none};${args};longCount:!${long}`);
          await selectFirst(page, long ? LONG : undefined);
          await page.evaluate((dir) => (document.documentElement.dir = dir), rtl ? 'rtl' : 'ltr');
          const seen = new Map<number, string>();
          // Up and then down: the same at a width whatever the one before.
          for (const width of [...WIDTHS, ...WIDTHS.slice(0, -1).reverse()]) {
            await page.setViewportSize({ width, height: 704 });
            const at = `at ${width}px, ${which}`;
            expect(await covered(page), at).toEqual([]);
            const shown = await data(page).allTextContents();
            expect(shown.slice(0, first.length), at).toEqual(first);
            const now = `${shown.join()} ${(await box(bar(page))).height}`;
            if (seen.has(width)) expect(now, `${at}, coming down`).toBe(seen.get(width));
            seen.set(width, now);
          }
        });
      }
    }

    test(`${name}: actions that take the next line are at the end of it, and the count stays with the button that clears`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 704 });
      await gotoStory(page, story, `${none};never:2;items:1;longMore:!true`);
      await selectFirst(page);
      for (const rtl of [false, true]) {
        await page.evaluate((dir) => (document.documentElement.dir = dir), rtl ? 'rtl' : 'ltr');
        expect(await covered(page)).toEqual([]);
        const [b, c, x, last] = [await box(bar(page)), await box(count(page)), await box(bar(page).getByRole('button', { name: 'Clear selection' })), await box(data(page).last())];
        expect(last.y).toBeGreaterThanOrEqual(c.y + c.height);
        expect(Math.abs(x.y + x.height / 2 - c.y - c.height / 2)).toBeLessThanOrEqual(2);
        // From the start of the bar to the button that clears, and to the count; from the last action to the end.
        const [clear, text, end] = rtl
          ? [b.x + b.width - x.x - x.width, b.x + b.width - c.x - c.width, last.x - b.x]
          : [x.x - b.x, c.x - b.x, b.x + b.width - last.x - last.width];
        expect(Math.abs(clear - 4)).toBeLessThanOrEqual(1);
        expect(Math.abs(text - 52)).toBeLessThanOrEqual(1);
        expect(Math.abs(end - 8)).toBeLessThanOrEqual(1);
      }
    });

    for (const args of ['items:1', 'items:3', 'items:3;danger:!true', 'items:3;longCount:!true']) {
      test(`${name}, ${args}: one row at every width, the count not cut before its room ends`, async ({ page }) => {
        await page.setViewportSize({ width: 320, height: 704 });
        await gotoStory(page, story, `${none};${args}`);
        await selectFirst(page, args.includes('longCount') ? LONG : undefined);
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 704 });
          expect(await covered(page), `at ${width}px`).toEqual([]);
          expect(Math.abs((await box(bar(page))).height - (await oneRow(page))), `at ${width}px`).toBeLessThanOrEqual(1);
          const text = await count(page).evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth, width: el.getBoundingClientRect().width }));
          const slot = await box(bar(page).getByRole('toolbar'));
          // Whole, or with all the room but the least one of the actions (7rem, wider here than any "More").
          if (text.cut) expect(slot.width, `at ${width}px`).toBeLessThanOrEqual(113);
          else expect(slot.x, `at ${width}px`).toBeGreaterThanOrEqual((await box(count(page))).x + text.width);
        }
      });
    }
  }

  test('Pro: the room of its own action, not displayed there, sends no action to the next line', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 704 });
    await gotoStory(page, PRO, 'actions:0;never:3');
    await selectFirst(page);
    expect(await covered(page)).toEqual([]);
    expect(Math.abs((await box(bar(page))).height - (await oneRow(page)))).toBeLessThanOrEqual(1);
    const c = await box(count(page));
    expect((await box(data(page).first())).x - c.x - c.width).toBeGreaterThanOrEqual(7.5);
  });

  test('two primary actions with the same priority: the first is the primary, and nothing covers anything', async ({ page }) => {
    await page.setViewportSize({ width: 639, height: 704 });
    await gotoStory(page, FREE, 'actions:none;twoPrimaries:!true');
    await selectFirst(page);
    await expect(data(page)).toHaveText(['Archive', 'Request more information', 'Item one']);
    for (const width of [480, 414, 375, 360, 345, 320, 360, 480]) {
      await page.setViewportSize({ width, height: 704 });
      expect(await covered(page), `at ${width}px`).toEqual([]);
      const shown = await data(page).allTextContents();
      // The primary is the last to leave the line, and the others go from the last one.
      expect([['Archive', 'More', 'Item one'], ['More', 'Item one'], ['More']], `at ${width}px`).toContainEqual(shown);
      if (width === 360) {
        await more(page).click();
        const items = await page.getByRole('menuitem').allTextContents();
        expect([...items.filter(Boolean), ...shown.filter((text) => text !== 'More')].sort()).toEqual(['Archive', 'Item one', 'Request more information']);
        await page.keyboard.press('Escape');
        await expect(more(page)).toBeFocused();
      }
    }
  });

  for (const [what, change, focused] of [
    ['the bar gets wider', async (page: Page) => page.setViewportSize({ width: 639, height: 704 }), 'Item two'],
    [
      'only one action is left',
      (page: Page) => page.getByRole('button', { name: 'Demo: one action', includeHidden: true }).evaluate((el) => (el as HTMLButtonElement).click()),
      'Item one',
    ],
  ] as const) {
    test(`nothing is left for the menu while it is open because ${what}: it stays, then the focus is in the bar, and the keyboard goes on from there @engines`, async ({ page, browserName }) => {
      await page.setViewportSize({ width: 320, height: 704 });
      await gotoStory(page, OUTSIDE, 'actions:none;items:2;paginated:!false');
      await selectFirst(page);
      await more(page).focus();
      await page.keyboard.press('Enter');
      const item = page.getByRole('menuitem', { name: 'Item two' });
      await expect(page.getByRole('menuitem', { name: 'Item' }).first()).toBeFocused();
      await page.keyboard.press('End');
      for (let n = 0; n < 4 && !(await item.evaluate((el) => el === document.activeElement)); n += 1) await page.keyboard.press('ArrowUp');
      await expect(item).toBeFocused();
      await change(page);
      const settled = () => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))));
      await settled();
      expect(await page.getByRole('menu').evaluate((el) => el.contains(document.activeElement))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(more(page)).toHaveCount(0);
      // After the frames and timers in which a menu that closes gives the focus back.
      await settled();
      await expect(data(page).filter({ hasText: focused })).toBeFocused();
      await page.keyboard.press(browserName === 'webkit' ? 'Shift+Alt+Tab' : 'Shift+Tab');
      await expect(bar(page).getByRole('button', { name: 'Clear selection' })).toBeFocused();
    });
  }
});

test.describe('"Select all N results" goes away because of a change from outside', () => {
  const all = (page: Page): Locator => page.getByRole('button', { name: 'Select all 10,000 results' });
  const header = (page: Page): Locator => page.getByRole('checkbox', { name: 'Select all rows on this page' });
  /** Without moving the focus, as a refresh or another user would. */
  const outside = (page: Page, name: string): Promise<void> =>
    page.getByRole('button', { name: `Demo: ${name}`, exact: true }).evaluate((el) => (el as HTMLButtonElement).click());
  /** After the frames in which a browser takes the focus away from what is hidden. */
  const settled = (page: Page): Promise<void> =>
    page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)))));

  /** From the keyboard: the page selected from the header checkbox, then Tab to the action. */
  async function reachAction(page: Page, tab: string): Promise<void> {
    await header(page).focus();
    await page.keyboard.press('Space');
    await expect(all(page)).toBeVisible();
    await bar(page).getByRole('button', { name: 'Clear selection' }).focus();
    for (let n = 0; n < 3; n += 1) await page.keyboard.press(tab);
    await expect(all(page)).toBeFocused();
  }

  for (const width of [375, 1280]) {
    for (const change of ['select everything', 'deselect a row', 'replace the rows', 'clear']) {
      test(`${change} at ${width}px: the focus goes to the table, and Tab goes on from there @engines`, async ({ page, browserName }) => {
        const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
        await page.setViewportSize({ width, height: 740 });
        await gotoStory(page, OUTSIDE);
        await reachAction(page, tab);
        await outside(page, change);
        await expect(all(page)).toBeHidden();
        await settled(page);
        await expect(header(page)).toBeFocused();
        await page.keyboard.press(tab);
        expect(await page.evaluate(() => document.activeElement?.closest('table') !== null)).toBe(true);
      });
    }
  }

  for (const elsewhere of ['Export', 'Demo field']) {
    test(`the focus elsewhere (${elsewhere}) does not move @engines`, async ({ page, browserName }) => {
      await gotoStory(page, OUTSIDE);
      for (const change of ['select everything', 'deselect a row', 'replace the rows']) {
        await outside(page, 'clear');
        await reachAction(page, browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
        const el = elsewhere === 'Export' ? actions(page).nth(1) : page.getByLabel(elsewhere);
        await el.focus();
        await outside(page, change);
        await expect(all(page)).toBeHidden();
        await settled(page);
        await expect(el, change).toBeFocused();
      }
    });
  }
});
