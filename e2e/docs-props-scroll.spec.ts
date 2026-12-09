import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Ticket #1056: at a phone width the props table of a Docs page scrolls inside its own container; the page never
// scrolls horizontally. At a desktop width the container does not exist as a scroller: the table has the box it
// always had. Docs pages are listed from the built index, not named one by one (a new page is covered).

const PHONE = { width: 375, height: 800 };
const DESKTOP = { width: 1280, height: 900 };
const NAMED_PAGES = ['floorplans-page-layout--docs', 'primitives-divider--docs', 'floorplans-list-report--docs', 'primitives-card--docs'];
/** A page whose props table has no subcomponents panel, and one that has it (clipping wrappers, a 9px wider one). */
const PLAIN_PAGE = 'primitives-divider--docs';
const PANEL_PAGE = 'primitives-card--docs';
const CONTAINER = '[data-docs-props-scroll]';

// Classic scrollbars, like a desktop browser: headless Chromium hides them by default, which hid a 15px horizontal
// scrollbar on a container that overflowed by 9px.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

// Docs pages that still scroll horizontally at 375 px for a cause other than the props table (a wide table of
// their own prose, a story's demo, ...). A ratchet: a page outside the list must not scroll, and a page in the
// list that no longer scrolls must be taken out of it. Follow-up ticket: fix these pages and empty the list.
const OTHER_CAUSES = [
  'foundations-theming--docs',
  'forms-input--docs',
  'internal-docsauditoverriddenrender--docs',
  'internal-docsusecasesplainneutral--docs',
  'internal-docsusecasessingleneutral--docs',
  'floorplans-object-page-footer--docs',
];

async function docsIds(request: APIRequestContext): Promise<string[]> {
  const index = (await (await request.get('/index.json')).json()) as { entries: Record<string, { id: string; type?: string }> };
  const ids = Object.values(index.entries)
    .filter((e) => e.type === 'docs')
    .map((e) => e.id);
  for (const named of NAMED_PAGES) expect(ids, `the index has ${named}`).toContain(named);
  return ids;
}

/**
 * Opens a Docs page and waits until it stops changing: its props table is there when the page has one, and the
 * document's `scrollWidth` reads the same on eight consecutive frames (stories, docgen rows and lazy blocks
 * widen a page after `.sbdocs-content` first appears).
 */
async function openSettled(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=docs`);
  await page.waitForSelector('.sbdocs-content', { timeout: 15_000 });
  await page
    .locator('.docblock-argstable')
    .first()
    .waitFor({ timeout: 2_000 })
    .catch(() => undefined);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = -1;
        let same = 0;
        const frame = () => {
          const width = document.documentElement.scrollWidth;
          same = width === last ? same + 1 : 0;
          last = width;
          if (same >= 8) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
}

test.describe('Docs props table scroll container (#1056) at a phone width', () => {
  test.use({ viewport: PHONE });

  test('no Docs page scrolls horizontally, and the props table never widens one that is listed as scrolling', async ({ page, request }) => {
    test.setTimeout(600_000);
    const wide: string[] = [];
    const narrow: string[] = [];
    const tableWidens: string[] = [];
    for (const id of await docsIds(request)) {
      await openSettled(page, id);
      const m = await page.evaluate(() => ({
        s: document.documentElement.scrollWidth,
        c: document.documentElement.clientWidth,
        // The right edge of each props container: a regression of the table is visible here on a listed page too.
        containers: [...document.querySelectorAll('[data-docs-props-scroll]')].map((el) => el.getBoundingClientRect().right),
      }));
      const listed = OTHER_CAUSES.includes(id);
      if (m.s > m.c && !listed) wide.push(`${id}: ${m.s} > ${m.c}`);
      if (m.s <= m.c && listed) narrow.push(id);
      if (m.containers.some((right) => right > m.c)) tableWidens.push(id);
    }
    expect(wide).toEqual([]);
    expect(narrow, 'no longer scrolls: remove it from OTHER_CAUSES').toEqual([]);
    expect(tableWidens, 'the props container reaches past the viewport').toEqual([]);
  });

  for (const id of NAMED_PAGES) {
    test(`${id}: the table scrolls in its container, to its last column`, async ({ page }) => {
      await openSettled(page, id);
      const region = page.getByRole('region', { name: 'Props table' }).first();
      await expect(region).toBeVisible();
      const box = await region.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
        const table = el.querySelector('table')!;
        return {
          overflows: el.scrollWidth > el.clientWidth,
          scrolled: el.scrollLeft,
          tableRight: table.getBoundingClientRect().right,
          regionRight: el.getBoundingClientRect().right,
        };
      });
      expect(box.overflows).toBe(true);
      expect(box.scrolled).toBeGreaterThan(0);
      // Scrolled to the end: the last column ends inside the container's edge, so it was reached.
      expect(box.tableRight).toBeLessThanOrEqual(box.regionRight + 1);
    });
  }

  test('a table in the subcomponents panel has one scroller: the container, with no clipping wrapper left around the table', async ({ page }) => {
    await openSettled(page, PANEL_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    const clipping = await container.evaluate((el) => {
      const found: string[] = [];
      for (const inner of el.querySelectorAll('div')) {
        const { overflowX } = getComputedStyle(inner);
        if (overflowX !== 'visible' && inner.scrollWidth > inner.clientWidth) found.push(`${inner.className} ${overflowX}`);
      }
      return found;
    });
    expect(clipping).toEqual([]);
  });

  test('keyboard: the container takes focus, shows the focus ring and scrolls with the arrow keys', async ({ page }) => {
    await openSettled(page, PLAIN_PAGE);
    const region = page.getByRole('region', { name: 'Props table' }).first();
    await expect(region).toHaveAttribute('tabindex', '0');
    await region.focus();
    await expect(region).toBeFocused();
    const ring = await region.evaluate((el) => {
      const style = getComputedStyle(el);
      return { width: style.outlineWidth, style: style.outlineStyle, offset: style.outlineOffset };
    });
    expect(ring).toEqual({ width: '2px', style: 'solid', offset: '-2px' });
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // Only the rule this container answers to: Storybook's own Controls widgets (toggle labels) have contrast
    // findings of their own that are not this ticket's.
    const results = await new AxeBuilder({ page }).include(CONTAINER).withRules(['scrollable-region-focusable']).analyze();
    expect(results.violations).toEqual([]);
  });

  test('the container is a tab stop only while the table overflows: it follows the viewport', async ({ page }) => {
    await openSettled(page, PLAIN_PAGE);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveCount(1);
    await page.setViewportSize(DESKTOP);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveCount(0);
    await expect(page.locator(CONTAINER).first()).toHaveAttribute('data-docs-props-scroll', 'fit');
    await expect(page.locator(`${CONTAINER}[tabindex]`)).toHaveCount(0);
    await page.setViewportSize(PHONE);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveCount(1);
  });
});

test.describe('Docs props table container (#1056) at a desktop width', () => {
  test.use({ viewport: DESKTOP });

  test('on every Docs page the container is never empty, and a scroller only for a table that really overflows', async ({ page, request }) => {
    test.setTimeout(600_000);
    const findings: string[] = [];
    for (const id of await docsIds(request)) {
      await openSettled(page, id);
      const containers = await page.evaluate(() =>
        [...document.querySelectorAll('[data-docs-props-scroll]')].map((el) => {
          const style = getComputedStyle(el);
          return {
            hasTable: !!el.querySelector('table'),
            height: el.getBoundingClientRect().height,
            mode: el.getAttribute('data-docs-props-scroll'),
            overflows: el.scrollWidth > el.clientWidth,
            tabindex: el.getAttribute('tabindex'),
            overflowX: style.overflowX,
            // The height a horizontal scrollbar would take (the file shows the classic scrollbars: see its top-level test.use).
            scrollbar: (el as HTMLElement).offsetHeight - el.clientHeight,
            spacing: [style.paddingLeft, style.paddingRight, style.marginLeft, style.marginRight].join(' '),
          };
        }),
      );
      for (const c of containers) {
        if (!c.hasTable || c.height === 0) findings.push(`${id}: empty container`);
        // A scrollbar is right only on a table that really is wider than the content area (ObjectPage Footer, 14px).
        if (c.scrollbar > 0 && !(c.mode === 'own' && c.overflows)) findings.push(`${id}: a ${c.scrollbar}px scrollbar`);
        if (c.mode === 'own' && c.tabindex !== '0') findings.push(`${id}: a scroller that is not a tab stop`);
        if (c.mode === 'fit' && (c.overflowX !== 'visible' || c.tabindex !== null)) findings.push(`${id}: a fitting table is a scroller or a tab stop`);
        if (c.spacing !== '0px 0px 0px 0px') findings.push(`${id}: the container adds spacing (${c.spacing})`);
      }
    }
    expect(findings).toEqual([]);
  });

  for (const id of [PLAIN_PAGE, PANEL_PAGE]) {
    test(`${id}: the table has the box it has without the container`, async ({ page }) => {
      await openSettled(page, id);
      const boxes = await page.evaluate(() => {
        const container = document.querySelector('[data-docs-props-scroll]')!;
        const table = container.querySelector('table')!;
        const read = () => {
          const r = table.getBoundingClientRect();
          return { left: r.left, width: r.width };
        };
        const inside = read();
        // Take the table out of the container, the way it was before the container existed: its box must not move.
        const parent = container.parentElement!;
        const placeholder = document.createComment('container');
        parent.insertBefore(placeholder, container);
        parent.insertBefore(table.closest('[data-docs-props-scroll] > *')!, placeholder);
        container.remove();
        return { inside, outside: read() };
      });
      expect(boxes.inside).toEqual(boxes.outside);
    });
  }
});
