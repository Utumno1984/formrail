import { expect, test, type Page } from '@playwright/test';
import { settle } from './helpers/motion';
import { expectPlayToPass, gotoStory } from './helpers/story';

// Touch heights and reserved room under the `box-sizing` reset most applications have, an unlayered rule (#1218). The
// reset is there from the start, as in an application, so that what the library measures in script is covered too.
const RESET = '*, *::before, *::after { box-sizing: border-box; }';
const WIDE = { width: 1280, height: 800 };
const PHONE = { width: 412, height: 830 };

interface Surface {
  name: string;
  story: string;
  viewport: typeof WIDE;
  /** The box compared, with everything in it. */
  root: string;
  /** Boxes that must be at least 44px tall under a finger. */
  touch?: string;
  /** Boxes with a declared height: what they measure in the library's own sheet. */
  heights?: Record<string, number>;
  /** Rules of the application, there from the start as the reset. */
  css?: string;
  prepare?: (page: Page) => Promise<void>;
}

const HEADER = '[data-object-page-condensed]';
const FOOTER = '[data-object-page-footer]';
const ROWS = '[role=menuitem]:not([data-rop-menu-close])';
const ORDER = 'floorplans-object-page-layout--way-back-scrolled';
const FOOTER_STORY = 'floorplans-object-page-footer--long-error';

const relabel = (page: Page) =>
  page.locator(ROWS).first().evaluate((el) => {
    document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!.nodeValue = 'A name long enough for two lines '.repeat(3);
  });

const PANEL = { story: 'overlays-menu--bottom-panel', viewport: PHONE, root: '[role=menu]', touch: ROWS };
const ANYWHERE: Surface[] = [
  { name: 'row menu of the List Report', story: 'floorplans-list-report--row-actions-menu-open', viewport: WIDE, root: '[role=menu]' },
  { name: 'row menu of the List Report, phone', story: 'floorplans-list-report--row-actions-menu-open', viewport: PHONE, root: '[role=menu]' },
  { name: 'row menu with a reason', story: 'floorplans-list-report--row-actions-disabled-reason', viewport: PHONE, root: '[role=menu]' },
  { name: 'Menu, anchored', story: 'overlays-menu--open-with-groups', viewport: WIDE, root: '[role=menu]' },
  { name: 'condensed header', story: ORDER, viewport: PHONE, root: HEADER, heights: { '.rop-op-header-lead': 36, '.rop-op-header-actions': 44 } },
  // The header keeps its natural height while condensed: a border of the application is part of it.
  { name: 'condensed header with a border of the application', story: ORDER, viewport: PHONE, root: HEADER, css: '.rop-op-header { border-bottom: 3px solid; }' },
  { name: 'footer', story: FOOTER_STORY, viewport: PHONE, root: FOOTER, heights: { '.rop-op-footer-actions': 56 } },
  { name: 'AppSwitcher sheet', story: 'navigation-appswitcher--sheet-open', viewport: PHONE, root: '[role=dialog] ul', touch: 'a' },
  { name: 'ChangeSummary, empty', story: 'pro-changesummary--empty', viewport: WIDE, root: '.rop-pro-change-summary--empty', heights: { '.rop-pro-change-summary--empty': 78 } },
];
const UNDER_A_FINGER: Surface[] = [
  { name: 'Menu, bottom panel', ...PANEL },
  { name: 'Menu, bottom panel, long label', ...PANEL, prepare: relabel },
  { name: 'Menu, bottom panel, text at 200%', ...PANEL, css: 'html { font-size: 200%; }' },
  // The declared limit of the rows: a box-sizing of the application, by class or rule, does not shrink them.
  { name: 'Menu, bottom panel, rows with a box-sizing of the application', ...PANEL, css: '[role=menuitem] { box-sizing: border-box; }' },
  { name: 'ActionBar, bottom panel', ...PANEL, story: 'primitives-actionbar--menu-open' },
  { name: 'condensed header', story: ORDER, viewport: PHONE, root: HEADER, touch: '.rop-op-header-actions' },
  { name: 'footer', story: FOOTER_STORY, viewport: PHONE, root: FOOTER, touch: '.rop-op-footer-actions' },
];

/** The rules are in the page before anything is rendered, so that what the library measures in script is covered. */
const fromTheStart = (page: Page, rules: string) =>
  page.addInitScript((css) => {
    new MutationObserver((_, observer) => {
      if (!document.head) return;
      observer.disconnect();
      document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
    }).observe(document, { childList: true, subtree: true });
  }, rules);

async function measure(page: Page, { story, viewport, root, touch, heights, css = '', prepare }: Surface, reset: boolean) {
  await page.setViewportSize(viewport);
  await fromTheStart(page, css + (reset ? RESET : ''));
  await expectPlayToPass(page, story);
  const box = page.locator(root).first();
  await expect(box).toBeVisible();
  // The reset is there, or not: read on an element that neither Storybook nor the library styles.
  expect(await page.evaluate(() => getComputedStyle(document.head).boxSizing)).toBe(reset ? 'border-box' : 'content-box');
  await prepare?.(page);
  await settle(box);
  return box.evaluate(
    (el, { touch, selectors }) => {
      const round = (value: number) => Math.round(value * 10) / 10;
      const nodes = [el, ...el.querySelectorAll('*')];
      const heightsOf = (selector: string) => nodes.filter((node) => node.matches(selector)).map((node) => round(node.getBoundingClientRect().height));
      return {
        sizes: nodes.map((node) => {
          const { width, height } = node.getBoundingClientRect();
          return `${node.tagName.toLowerCase()} ${(node.textContent ?? '').trim().slice(0, 20)} ${round(width)}x${round(height)}`;
        }),
        touch: touch ? heightsOf(touch) : [],
        heights: Object.fromEntries(selectors.map((selector) => [selector, heightsOf(selector)[0]])),
      };
    },
    { touch, selectors: Object.keys(heights ?? {}) },
  );
}

const sameWithReset = (surface: Surface) =>
  test(surface.name, async ({ page, context }) => {
    const plain = await measure(page, surface, false);
    const other = await context.newPage();
    const reset = await measure(other, surface, true);
    expect(reset.sizes).toEqual(plain.sizes);
    expect(reset.heights).toEqual(surface.heights ?? {});
    if (surface.touch) {
      expect(reset.touch.length).toBeGreaterThan(0);
      for (const height of reset.touch) expect(height).toBeGreaterThanOrEqual(44);
    }
  });

test.describe('Heights under a border-box page reset @engines', () => {
  for (const surface of ANYWHERE) sameWithReset(surface);
});

test.describe('Heights under a border-box page reset, touch @touch', () => {
  for (const surface of UNDER_A_FINGER) sameWithReset(surface);
});

// What takes the consumer's `className` keeps the `box-sizing` the consumer chooses, as before #1218: an inline declaration
// would win over it, in a page without any reset too.
const CONSUMER = [
  { name: 'MenuContent', story: 'overlays-menu--open-with-groups', selector: '[role=menu]' },
  { name: 'MenuItem', story: 'overlays-menu--open-with-groups', selector: '[role=menuitem]' },
  { name: 'ObjectPageHeader', story: ORDER, selector: '.rop-op-header' },
  { name: 'ChangeSummary', story: 'pro-changesummary--edited-invoice', selector: '.rop-pro-change-summary' },
  { name: 'ChangeSummary, empty', story: 'pro-changesummary--empty', selector: '.rop-pro-change-summary' },
];
// As a utility of the application (a layer of its own) and as a plain rule.
const RULES = { 'a class in a layer': '@layer app { .app-box { box-sizing: border-box; } }', 'a rule in no layer': '.app-box { box-sizing: border-box; }' };

test.describe('The box-sizing the application gives to a component, with no page reset @engines', () => {
  for (const { name, story, selector } of CONSUMER) {
    test(name, async ({ page }) => {
      await page.setViewportSize(WIDE);
      await expectPlayToPass(page, story);
      const box = page.locator(selector).first();
      await expect(box).toBeVisible();
      await settle(box);
      const widthWith = (rule: string) =>
        box.evaluate((el: HTMLElement, css) => {
          const sheet = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));
          el.classList.add('app-box');
          el.style.width = '240px';
          const { width } = el.getBoundingClientRect();
          sheet.remove();
          return Math.round(width * 10) / 10;
        }, rule);
      // The control: with no rule the padding is outside the width.
      expect(await widthWith('')).toBeGreaterThan(240);
      for (const [kind, rule] of Object.entries(RULES)) expect(await widthWith(rule), kind).toBe(240);
    });
  }
});

test.describe('A summary as wide and tall as its container under a border-box page reset @engines', () => {
  for (const story of ['edited-invoice', 'empty']) {
    test(story, async ({ page }) => {
      await page.setViewportSize(WIDE);
      await fromTheStart(page, RESET);
      await expectPlayToPass(page, `pro-changesummary--${story}`);
      const summary = page.locator('.rop-pro-change-summary').first();
      await expect(summary).toBeVisible();
      const size = await summary.evaluate((el: HTMLElement) => {
        const container = document.body.appendChild(document.createElement('div'));
        container.style.cssText = 'width: 600px; height: 700px;';
        // The element itself, with the inline style it may have.
        container.append(el);
        Object.assign(el.style, { width: '100%', height: '100%' });
        const { width, height } = el.getBoundingClientRect();
        return { width, height };
      });
      expect(size).toEqual({ width: 600, height: 700 });
    });
  }
});

// A row the application gives the whole width of the list (`w-full`) stays in the panel, what it has at its end included,
// with and without the reset. The rows with a `box-sizing: border-box` of their own `style` are 36px, as declared.
const ROW_HEIGHTS = { full: 48, 'full-long': 52, 'full-max': 48, 'full-border-box': 36, 'border-box': 36, plain: 48 };

test.describe('Rows of a bottom panel as wide as the list, touch @touch', () => {
  for (const direction of ['ltr', 'rtl']) {
    for (const reset of [false, true]) {
      test(`${direction}, ${reset ? 'with' : 'without'} the reset`, async ({ page }) => {
        await page.setViewportSize(PHONE);
        await page.addInitScript((dir) => document.addEventListener('DOMContentLoaded', () => (document.documentElement.dir = dir)), direction);
        if (reset) await fromTheStart(page, RESET);
        await gotoStory(page, 'internal-menupanelrowfixture--wide-rows');
        const panel = page.getByRole('menu');
        await expect(panel).toHaveAttribute('data-presentation', 'sheet');
        await expect(panel).toHaveCSS('direction', direction);
        await settle(panel);
        const rows = await panel.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return [...el.querySelectorAll('[data-row]')].map((row) => {
            const { left, right, width, height } = row.getBoundingClientRect();
            const end = row.querySelector('[data-row-end]')!.getBoundingClientRect();
            return {
              row: row.getAttribute('data-row'),
              // The list has 4px of padding on each side.
              width: Math.round(width - (box.width - 8)),
              height: Math.round(height),
              inside: left >= box.left && right <= box.right && end.left >= left && end.right <= right,
            };
          });
        });
        const expected = ['item', 'link'].flatMap((part) =>
          Object.entries(ROW_HEIGHTS).map(([id, height]) => ({ row: `${part}-${id}`, width: 0, height, inside: true })),
        );
        expect(rows).toEqual(expected);
      });
    }
  }
});
