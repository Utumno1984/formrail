import { expect, test, type Locator, type Page } from '@playwright/test';
import { settle } from './helpers/motion';
import { gotoStory } from './helpers/story';

// The bin of a destructive item under the `box-sizing` reset most applications have, as an unlayered rule (#1214).
const RESET = '*, *::before, *::after { box-sizing: border-box; }';
const LONG = 'Delete this record and everything that was ever attached to it…';
// One word, so that a menu as wide as its content is exactly as wide as this line and the padding before the bin is
// all that stands between the two. A wrapped text leaves some of its line free and would hide a missing padding.
const FILLING = 'Deleteeverythingthatwaseverattachedtothisrecord…';
const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 412, height: 830 };

/**
 * The bin as drawn: the size of its box without its padding, its distance from the nearest end of a line of the text
 * (negative: they touch or overlap) and from the end of the item, how far it is from the vertical centre of the item,
 * and the lines of the text.
 */
const measure = (item: Locator) =>
  item.evaluate((el) => {
    const svg = el.querySelector('svg[data-rop-menu-danger]')!;
    const rtl = getComputedStyle(el).direction === 'rtl';
    const box = svg.getBoundingClientRect();
    const style = getComputedStyle(svg);
    const [left, right] = [parseFloat(style.paddingLeft), parseFloat(style.paddingRight)];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const lines: DOMRect[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      lines.push(...range.getClientRects());
    }
    const round = (value: number) => Math.round(value * 10) / 10;
    const outer = el.getBoundingClientRect();
    return {
      width: round(box.width - left - right),
      height: round(box.height),
      fromText: round(
        rtl
          ? Math.min(...lines.map((l) => l.left)) - (box.right - right)
          : box.left + left - Math.max(...lines.map((l) => l.right)),
      ),
      fromEnd: round(rtl ? box.left + left - outer.left : outer.right - (box.right - right)),
      offCentre: round(Math.abs(box.top + box.height / 2 - (outer.top + outer.height / 2))),
      itemHeight: round(outer.height),
      lines: new Set(lines.map((l) => Math.round(l.top))).size,
    };
  });

/**
 * Measures the item as the library ships it, then with the reset, and checks that nothing moved. `ownHeight: false`
 * leaves the height of the item out: under a finger the rows of the bottom panel are `min-h-9` plus their padding,
 * and the reset takes the padding inside that minimum (48px becomes 36px), whatever is at the end of the row; the bin
 * is therefore placed from the centre of the item, not from its top. `ownTextGap: false` leaves the distance from the
 * text out of the comparison (it stays at least 12px): the reset narrows the row menu of the List Report from 150px to
 * 140px, with or without the bin's own box (#1218), and a short label ends that much nearer to the bin.
 */
async function expectSameWithReset(page: Page, item: Locator, { ownHeight = true, ownTextGap = true } = {}) {
  const plain = await measure(item);
  await page.addStyleTag({ content: RESET });
  const reset = await measure(item);
  expect(reset).toEqual({
    ...plain,
    ...(!ownHeight && { itemHeight: reset.itemHeight }),
    ...(!ownTextGap && { fromText: reset.fromText }),
  });
  expect(reset).toMatchObject({ width: 16, height: 16, fromEnd: 12 });
  expect(reset.fromText).toBeGreaterThanOrEqual(12);
  expect(reset.offCentre).toBeLessThanOrEqual(0.5);
  return reset;
}

const relabel = (item: Locator, text: string) =>
  item.evaluate((el, value) => {
    document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!.nodeValue = value;
  }, text);

/** These stories open their menu themselves (`defaultOpen` or their play function). */
async function open(page: Page, { story, viewport, trigger }: (typeof SURFACES)[number], { rtl = false, tap = false } = {}) {
  await page.setViewportSize(viewport);
  await gotoStory(page, story);
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  if (tap) {
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await trigger(page).tap();
    await expect(menu).toBeVisible();
  }
  await settle(menu);
  // The menu takes its direction from its `dir` prop, not from the page: set on the menu itself.
  if (rtl) await menu.evaluate((el) => el.setAttribute('dir', 'rtl'));
  return menu.getByRole('menuitem', { name: /^Delete/ });
}

const moreActions = (page: Page) => page.getByRole('button', { name: 'More actions' });
// The story opens the menu of its third record.
const thirdRowActions = (page: Page) => page.getByRole('button', { name: /^Actions for / }).nth(2);
// A `rowActions` entry of the List Report may have no icon of its own (`icon` is optional): it takes the bin.
const ROW_STORY = 'floorplans-list-report--row-actions-menu-open';

const SURFACES = [
  { name: 'Menu, anchored', story: 'overlays-menu--open-with-groups', viewport: WIDE, panel: false, trigger: moreActions },
  { name: 'Menu, bottom panel', story: 'overlays-menu--bottom-panel', viewport: PHONE, panel: true, trigger: moreActions },
  { name: 'ActionBar menu, anchored', story: 'primitives-actionbar--menu-open', viewport: WIDE, panel: false, trigger: moreActions },
  { name: 'ActionBar menu, bottom panel', story: 'primitives-actionbar--menu-open', viewport: PHONE, panel: true, trigger: moreActions },
  { name: 'List Report row menu, wide screen', story: ROW_STORY, viewport: WIDE, panel: false, trigger: thirdRowActions, narrows: true },
  { name: 'List Report row menu, narrow screen', story: ROW_STORY, viewport: PHONE, panel: false, trigger: thirdRowActions, narrows: true },
];

test.describe('Menu: the bin of a destructive item under a border-box page reset @engines', () => {
  for (const surface of SURFACES) {
    const { name, panel, narrows } = surface;
    for (const rtl of [false, true]) {
      for (const label of ['short', 'long', 'filling'] as const) {
        test(`${name}, ${rtl ? 'RTL' : 'LTR'}, ${label} label`, async ({ page }) => {
          const item = await open(page, surface, { rtl });
          if (panel) await expect(page.getByRole('menu')).toHaveAttribute('data-presentation', 'sheet');
          else await expect(page.getByRole('menu')).not.toHaveAttribute('data-presentation');
          if (label !== 'short') {
            // Its own `box-sizing`, so that the reset does not change what the width includes.
            const width = label === 'long' ? 'max-width: 240px' : 'width: max-content; min-width: 0; max-width: none';
            await page.addStyleTag({
              content: `[role="menu"] { box-sizing: border-box !important; ${width.replaceAll(';', ' !important;')} !important; }`,
            });
            await relabel(item, label === 'long' ? LONG : FILLING);
          }
          // A label set by the test gives the menu its width; only the story's short one follows the reset (#1218).
          const { lines, fromText } = await expectSameWithReset(page, item, { ownTextGap: !(narrows && label === 'short') });
          if (label === 'long') expect(lines).toBeGreaterThan(1);
          else expect(lines).toBe(1);
          // The line is full: the distance is the padding before the bin and nothing else.
          if (label === 'filling') expect(fromText).toBeCloseTo(12, 0);
        });
      }
    }
  }
});

// A row action with an icon of its own takes no bin: the whole mark, its room included, stays out. In the narrow
// form of the fixture, whose "Remove" has one, every action of the row is in the menu, anchored at every width.
const rowMenu = (name: string, viewport: typeof WIDE, tap: boolean) =>
  test(name, async ({ page }) => {
    await page.setViewportSize(viewport);
    await gotoStory(page, 'internal-rowactionsgesturefixture--random');
    await page.waitForFunction(() => '__rowActionsFixture' in window);
    await page.evaluate(() =>
      (window as unknown as { __rowActionsFixture: { setWide: (wide: boolean) => void } }).__rowActionsFixture.setWide(false),
    );
    await expect(page.getByRole('button', { name: 'Remove ORD-101' })).toHaveCount(0);
    const trigger = page.getByRole('button', { name: /^Actions for / }).first();
    await (tap ? trigger.tap() : trigger.click());
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(menu).not.toHaveAttribute('data-presentation');
    await settle(menu);
    const item = menu.getByRole('menuitem', { name: 'Remove' });
    const icons = () =>
      item.evaluate((el) =>
        [...el.querySelectorAll('svg, [data-rop-menu-danger]')].map((node) => {
          const { width, height } = node.getBoundingClientRect();
          return `${node.tagName.toLowerCase()} ${node.hasAttribute('data-rop-menu-danger') ? 'mark' : 'own'} ${width}x${height}`;
        }),
      );
    const expected = ['svg own 16x16', 'span mark 0x0', 'svg mark 0x0'];
    expect(await icons()).toEqual(expected);
    await page.addStyleTag({ content: RESET });
    expect(await icons()).toEqual(expected);
  });

test.describe('Menu: a destructive row action with an icon of its own under a border-box page reset @engines', () => {
  rowMenu('wide screen', WIDE, false);
  rowMenu('narrow screen', PHONE, false);
});

test.describe('Menu: the bin under a border-box page reset, touch @touch', () => {
  rowMenu('row actions: opened by a tap', PHONE, true);
  for (const surface of SURFACES) {
    const { name, panel, narrows } = surface;
    test(`${name}: opened by a tap`, async ({ page }) => {
      const item = await open(page, surface, { tap: true });
      if (panel) await expect(page.getByRole('menu')).toHaveAttribute('data-presentation', 'sheet');
      else await expect(page.getByRole('menu')).not.toHaveAttribute('data-presentation');
      await expectSameWithReset(page, item, { ownHeight: !panel, ownTextGap: !narrows });
    });
  }
});
