import { expect, test, type Page } from '@playwright/test';
import { settle } from './helpers/motion';
import { expectPlayToPass } from './helpers/story';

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
  { name: 'footer', story: FOOTER_STORY, viewport: PHONE, root: FOOTER, heights: { '.rop-op-footer-actions': 56 } },
  { name: 'footer, wide screen', story: FOOTER_STORY, viewport: WIDE, root: FOOTER, heights: { [FOOTER]: 57 } },
  { name: 'AppSwitcher sheet', story: 'navigation-appswitcher--sheet-open', viewport: PHONE, root: '[role=dialog] ul', touch: 'a' },
  { name: 'ChangeSummary, empty', story: 'pro-changesummary--empty', viewport: WIDE, root: '.rop-pro-change-summary--empty', heights: { '.rop-pro-change-summary--empty': 78 } },
];
const UNDER_A_FINGER: Surface[] = [
  { name: 'Menu, bottom panel', ...PANEL },
  { name: 'Menu, bottom panel, long label', ...PANEL, prepare: relabel },
  { name: 'Menu, bottom panel, text at 200%', ...PANEL, css: 'html { font-size: 200%; }' },
  { name: 'ActionBar, bottom panel', ...PANEL, story: 'primitives-actionbar--menu-open' },
  { name: 'condensed header', story: ORDER, viewport: PHONE, root: HEADER, touch: '.rop-op-header-actions' },
  { name: 'footer', story: FOOTER_STORY, viewport: PHONE, root: FOOTER, touch: '.rop-op-footer-actions' },
];

async function measure(page: Page, { story, viewport, root, touch, heights, css = '', prepare }: Surface, reset: boolean) {
  await page.setViewportSize(viewport);
  await expectPlayToPass(page, story);
  const box = page.locator(root).first();
  await expect(box).toBeVisible();
  // The reset is there, or not: read on an element that neither Storybook nor the library styles.
  expect(await page.evaluate(() => getComputedStyle(document.head).boxSizing)).toBe(reset ? 'border-box' : 'content-box');
  if (css) await page.addStyleTag({ content: css });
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
    await other.addInitScript((css) => {
      new MutationObserver((_, observer) => {
        if (!document.head) return;
        observer.disconnect();
        document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
      }).observe(document, { childList: true, subtree: true });
    }, RESET);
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
