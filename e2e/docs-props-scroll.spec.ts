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
/** A page with no props table at all. */
const NO_PROPS_PAGE = 'foundations-tokens--docs';
/** A table wider than the 1000px column (it ends inside the viewport at 1280px, so the page keeps its layout). */
const WIDE_TABLE_PAGE = 'overlays-tooltip--docs';
const CONTAINER = '[data-docs-props-scroll]';

// Classic scrollbars, like a desktop browser: headless Chromium hides them by default, which hid a 15px horizontal
// scrollbar on a container that overflowed by 9px.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

// Docs pages that still scroll horizontally at 375 px for a cause other than the props table (a wide table of
// their own prose, a story's demo, ...). A ratchet: a page outside the list must not scroll, and a page in the
// list that no longer scrolls must be taken out of it. Their props container is checked all the same. Follow-up
// ticket: fix these pages and empty the list.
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
  for (const named of [...NAMED_PAGES, NO_PROPS_PAGE, WIDE_TABLE_PAGE, ...OTHER_CAUSES]) expect(ids, `the index has ${named}`).toContain(named);
  return ids;
}

/**
 * Opens a Docs page and waits until it stops changing: its props table is there when the page has one (a page
 * with no props waits the whole timeout), the fonts are loaded, and what the checks read (the document's
 * `scrollWidth`, the number of tables, the mode of every props container) reads the same on eight consecutive
 * frames: stories, docgen rows and lazy blocks widen a page after `.sbdocs-content` first appears.
 */
async function openSettled(page: Page, id: string): Promise<void> {
  await page.goto(`/iframe.html?id=${id}&viewMode=docs`);
  await page.waitForSelector('.sbdocs-content', { timeout: 15_000 });
  await page
    .locator('.docblock-argstable')
    .first()
    .waitFor({ timeout: 5_000 })
    .catch(() => undefined);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>((resolve) => {
      let last = '';
      let same = 0;
      const frame = () => {
        const reading = [
          document.documentElement.scrollWidth,
          document.querySelectorAll('.docblock-argstable').length,
          ...[...document.querySelectorAll('[data-docs-props-scroll]')].map((el) => el.getAttribute('data-docs-props-scroll')),
        ].join(' ');
        same = reading === last ? same + 1 : 0;
        last = reading;
        if (same >= 8) resolve();
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  });
}

/** Eight frames in a row with the same mode on every props container (after a resize, with no navigation). */
async function openSettledInPlace(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = '';
        let same = 0;
        const frame = () => {
          const reading = [...document.querySelectorAll('[data-docs-props-scroll]')].map((el) => el.getAttribute('data-docs-props-scroll')).join(' ');
          same = reading === last ? same + 1 : 0;
          last = reading;
          if (same >= 8) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
}

/**
 * Every story the Docs page renders in its own iframe (`inline: false`) has finished rendering and playing. Those
 * iframes load and play seconds after the page itself has settled, and until then the page's Controls block can
 * render again and drop the subcomponent tab a test has just selected.
 */
async function waitForStoryFrames(page: Page): Promise<void> {
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    await frame.waitForFunction(
      () => {
        const phase = (window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__?.currentRender
          ?.phase;
        return !!phase && ['played', 'completed', 'finished', 'errored', 'aborted'].includes(phase);
      },
      undefined,
      { timeout: 30_000 },
    );
  }
}

/** What the checks of a props container read, in the page. */
function readContainers(): Array<{
  hasTable: boolean;
  height: number;
  mode: string | null;
  role: string | null;
  name: string | null;
  tabindex: string | null;
  overflowX: string;
  overflowBy: number;
  scrollbar: number;
  right: number;
  tableRight: number;
  tableWidth: number;
  innerScrollers: string[];
  spacing: string;
}> {
  return [...document.querySelectorAll<HTMLElement>('[data-docs-props-scroll], [role="region"][aria-label="Props table"]')].map((el) => {
    const style = getComputedStyle(el);
    const table = el.querySelector('table');
    const box = el.getBoundingClientRect();
    const tableBox = table?.getBoundingClientRect();
    // A wrapper between the container and its table that scrolls it a second time (a nested horizontal scroll), or
    // clips it where nobody can scroll it.
    const innerScrollers: string[] = [];
    for (let a = table?.parentElement; a && a !== el; a = a.parentElement) {
      const { overflowX } = getComputedStyle(a);
      if (overflowX !== 'visible' && a.scrollWidth > a.clientWidth) innerScrollers.push(`${a.className || a.tagName} ${overflowX}`);
    }
    return {
      hasTable: !!table,
      height: box.height,
      mode: el.getAttribute('data-docs-props-scroll'),
      role: el.getAttribute('role'),
      name: el.getAttribute('aria-label'),
      tabindex: el.getAttribute('tabindex'),
      overflowX: style.overflowX,
      overflowBy: el.scrollWidth - el.clientWidth,
      // The height a horizontal scrollbar takes (the file shows the classic scrollbars: see its top-level test.use).
      scrollbar: el.offsetHeight - el.clientHeight,
      right: box.right,
      // Where the table ends when the container is not scrolled.
      tableRight: (tableBox?.right ?? 0) + el.scrollLeft,
      tableWidth: tableBox?.width ?? 0,
      innerScrollers,
      spacing: [style.paddingLeft, style.paddingRight, style.marginLeft, style.marginRight].join(' '),
    };
  });
}

test.describe('Docs props table scroll container (#1056) at a phone width', () => {
  test.use({ viewport: PHONE });

  test('no Docs page scrolls horizontally, and every props container is a single scroller inside the viewport', async ({ page, request }) => {
    test.setTimeout(900_000);
    const wide: string[] = [];
    const narrow: string[] = [];
    const findings: string[] = [];
    let scrollers = 0;
    for (const id of await docsIds(request)) {
      await openSettled(page, id);
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
      const listed = OTHER_CAUSES.includes(id);
      if (m.s > m.c && !listed) wide.push(`${id}: ${m.s} > ${m.c}`);
      if (m.s <= m.c && listed) narrow.push(id);
      // Checked on a listed page too: a regression of the props table must not hide behind another cause.
      for (const c of await page.evaluate(readContainers)) {
        if (!c.hasTable || c.height === 0) findings.push(`${id}: an empty container or region`);
        if (c.right > m.c) findings.push(`${id}: the props container ends past the viewport (${c.right} > ${m.c})`);
        if (c.mode === 'own') {
          scrollers += 1;
          if (c.role !== 'region' || c.name !== 'Props table' || c.tabindex !== '0') findings.push(`${id}: a scroller that is not a named region and a tab stop`);
          if (c.overflowX !== 'auto' || c.overflowBy <= 0) findings.push(`${id}: a scroller that does not scroll (${c.overflowX}, ${c.overflowBy}px)`);
          // The whole table is inside what the container scrolls: its last column can be reached.
          if (c.overflowBy + c.right < c.tableRight - 1) findings.push(`${id}: the table ends past what the container scrolls`);
          if (c.innerScrollers.length > 0) findings.push(`${id}: a second scroller or clip around the table: ${c.innerScrollers.join(', ')}`);
        } else if (c.mode === 'fit') {
          if (c.role !== null || c.tabindex !== null || c.overflowX !== 'visible') findings.push(`${id}: a fitting table is a region, a tab stop or a scroller`);
          if (c.tableRight > m.c) findings.push(`${id}: a table past the viewport is not in a scroller`);
        } else findings.push(`${id}: a region with no mode (${c.mode})`);
      }
    }
    expect(wide).toEqual([]);
    expect(narrow, 'no longer scrolls: remove it from OTHER_CAUSES').toEqual([]);
    expect(findings).toEqual([]);
    // Not vacuous: the sweep met the scrollers it checks.
    expect(scrollers).toBeGreaterThan(20);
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

  test('the controls inside the table keep their own overflow: only the wrappers around the table are let through', async ({ page }) => {
    await openSettled(page, PANEL_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    const overflow = await container.evaluate((el) => {
      // A control that clips its own content (a long value cut at its cell), as a Storybook control may render.
      const probe = document.createElement('div');
      probe.style.overflow = 'hidden';
      el.querySelector('table td')!.append(probe);
      const read = getComputedStyle(probe).overflowX;
      probe.remove();
      return read;
    });
    expect(overflow).toBe('hidden');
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

  test('the container follows the viewport: it stays a scroller when it is scrolled to the end and measured again', async ({ page }) => {
    await openSettled(page, PLAIN_PAGE);
    const region = page.getByRole('region', { name: 'Props table' });
    await region.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    // Every mode the container takes from now on: measured with the table scrolled out of its place, it must not
    // drop to "fit" even for a moment (the region and the tab stop would vanish under a focused reader).
    await page.evaluate(() => {
      const el = document.querySelector('[data-docs-props-scroll]')!;
      const modes: Array<string | null> = [];
      (window as unknown as { modes: typeof modes }).modes = modes;
      new MutationObserver(() => modes.push(el.getAttribute('data-docs-props-scroll'))).observe(el, { attributes: true });
    });
    // A one-pixel resize measures it again, with the table scrolled out of its starting place.
    await page.setViewportSize({ width: PHONE.width + 1, height: PHONE.height });
    await openSettledInPlace(page);
    await expect(page.locator(CONTAINER).first()).toHaveAttribute('data-docs-props-scroll', 'own');
    await expect(region).toHaveCount(1);
    expect(await page.evaluate(() => (window as unknown as { modes: Array<string | null> }).modes.filter((mode) => mode !== 'own'))).toEqual([]);
  });

  test('a page with no props table has no container, no region and no tab stop for it', async ({ page }) => {
    await openSettled(page, NO_PROPS_PAGE);
    await expect(page.locator('.docblock-argstable')).toHaveCount(0);
    await expect(page.locator(CONTAINER)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveCount(0);
  });

  test('inline code wraps in the prose only: code in the props table and in a story keeps its own white-space', async ({ page }) => {
    await openSettled(page, 'floorplans-list-report--docs');
    const read = (selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const style = getComputedStyle(el);
          return `${style.whiteSpace} ${style.overflowWrap}`;
        });
    expect(await read('.sbdocs-content p:not(table *) code')).toBe('normal anywhere');
    // Code in a description paragraph of the props table.
    expect(await read('.docblock-argstable :where(p, li) code')).toBe('nowrap normal');
    // A story rendered in the Docs (the Tokens page prints class names as `<code>` in its paragraphs).
    await openSettled(page, NO_PROPS_PAGE);
    expect(await read('.docs-story :where(p, li) code')).toBe('normal normal');
  });
});

test.describe('Docs props table container (#1056) at a desktop width', () => {
  test.use({ viewport: DESKTOP });

  test('on every Docs page the layout is the one without the container: no scroller, no region, no tab stop, the same table box', async ({ page, request }) => {
    test.setTimeout(900_000);
    const findings: string[] = [];
    let tables = 0;
    for (const id of await docsIds(request)) {
      await openSettled(page, id);
      for (const c of await page.evaluate(readContainers)) {
        if (!c.hasTable || c.height === 0) findings.push(`${id}: an empty container or region`);
        if (c.mode !== 'fit') findings.push(`${id}: the container is "${c.mode}" on a desktop screen`);
        if (c.role !== null || c.tabindex !== null) findings.push(`${id}: a region or a tab stop on a desktop screen`);
        if (c.overflowX !== 'visible') findings.push(`${id}: the container clips (${c.overflowX})`);
        if (c.scrollbar > 0) findings.push(`${id}: a ${c.scrollbar}px scrollbar`);
        if (c.spacing !== '0px 0px 0px 0px') findings.push(`${id}: the container adds spacing (${c.spacing})`);
      }
      // Take each table out of its container, the way it was before the container existed: no box may move.
      const moved = await page.evaluate(() => {
        const read = () =>
          [...document.querySelectorAll('.docblock-argstable')].map((table) => {
            const r = table.getBoundingClientRect();
            return `${r.left} ${r.top} ${r.width} ${r.height}`;
          });
        const before = { tables: read(), page: document.documentElement.scrollWidth };
        for (const container of document.querySelectorAll('[data-docs-props-scroll]')) {
          const parent = container.parentElement!;
          while (container.firstChild) parent.insertBefore(container.firstChild, container);
          container.remove();
        }
        const after = { tables: read(), page: document.documentElement.scrollWidth };
        return { count: before.tables.length, same: JSON.stringify(before) === JSON.stringify(after), before, after };
      });
      tables += moved.count;
      if (!moved.same) findings.push(`${id}: the container moves the table: ${JSON.stringify(moved.before)} -> ${JSON.stringify(moved.after)}`);
    }
    expect(findings).toEqual([]);
    // Not vacuous: the sweep compared the tables it is about.
    expect(tables).toBeGreaterThan(50);
  });

  test('a table wider than its column but inside the viewport keeps its layout, and becomes a scroller when the window alone narrows', async ({ page }) => {
    await openSettled(page, WIDE_TABLE_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    const width = () => container.evaluate((el) => el.getBoundingClientRect().width);
    const columnWidth = await width();
    // The column stays 1000px wide: only the viewport edge moves past the table's end.
    await page.setViewportSize({ width: 1120, height: DESKTOP.height });
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    expect(await width()).toBe(columnWidth);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveAttribute('tabindex', '0');
    await page.setViewportSize(DESKTOP);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    await expect(page.locator(`${CONTAINER}[tabindex]`)).toHaveCount(0);
  });

  test('the container follows its table: a subcomponent with no props, then a new table that grows while the block keeps its size', async ({ page }) => {
    await openSettled(page, PANEL_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    const marked = await container.evaluate((el) => {
      (el as HTMLElement).dataset.probe = 'panel';
      return el.querySelectorAll('[role="tab"]').length;
    });
    expect(marked).toBeGreaterThan(1);
    const block = page.locator('[data-probe="panel"]');
    await waitForStoryFrames(page);
    await openSettledInPlace(page);
    // CardHeader declares no props: its tab renders no table, and the block is a plain one again.
    await block.getByRole('tab', { name: 'CardHeader' }).click();
    await expect(block.getByRole('tab', { name: 'CardHeader' })).toHaveAttribute('aria-selected', 'true');
    await expect(block.locator('table')).toHaveCount(0);
    await expect(block).not.toHaveAttribute('data-docs-props-scroll');
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveCount(0);
    // Back to Card: a new table node, which the container measures and watches.
    await block.getByRole('tab', { name: 'Card', exact: true }).click();
    await expect(block).toHaveAttribute('data-docs-props-scroll', 'fit');
    // The table grows past the viewport (a long value in a cell) while the block keeps its box: only the table's
    // own size changes.
    await block.evaluate((el) => {
      (el as HTMLElement).style.height = `${el.getBoundingClientRect().height}px`;
      el.querySelector('table')!.style.minWidth = '1400px';
    });
    await expect(block).toHaveAttribute('data-docs-props-scroll', 'own');
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveAttribute('tabindex', '0');
  });

  test('the limit is the edge of the viewport: a table that ends on it fits, one pixel past it is a scroller', async ({ page }) => {
    await openSettled(page, PLAIN_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    // Sizes the table so that its right edge is `past` pixels from the viewport's right edge.
    const endAt = (past: number) =>
      container.evaluate((el, by) => {
        const table = el.querySelector('table')!;
        const width = el.ownerDocument.documentElement.clientWidth - table.getBoundingClientRect().left + by;
        for (const key of ['width', 'minWidth', 'maxWidth'] as const) table.style[key] = `${width}px`;
        return { right: table.getBoundingClientRect().right, edge: el.ownerDocument.documentElement.clientWidth };
      }, past);
    const onEdge = await endAt(0);
    // Exactly on the edge (a measured fact, not an assumption about the layout).
    expect(onEdge.right).toBe(onEdge.edge);
    await openSettledInPlace(page);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    await endAt(1);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
  });

  test('the window resize listener of a props container is removed when its page unmounts', async ({ page }) => {
    // The live `resize` listeners of the window, counted from before the page's own scripts run.
    await page.addInitScript(() => {
      const live = new Set<unknown>();
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
        if (type === 'resize') live.add(listener);
        add(type, listener, options);
      }) as typeof window.addEventListener;
      window.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
        if (type === 'resize') live.delete(listener);
        remove(type, listener, options);
      }) as typeof window.removeEventListener;
      (window as unknown as { resizeListeners: () => number }).resizeListeners = () => live.size;
    });
    const count = () => page.evaluate(() => (window as unknown as { resizeListeners: () => number }).resizeListeners());
    // Storybook renders another Docs page in the same document: the previous page, and its containers, unmount.
    const show = async (id: string, title: string) => {
      await page.evaluate((storyId) => {
        const channel = (window as unknown as { __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void } }).__STORYBOOK_ADDONS_CHANNEL__;
        channel.emit('setCurrentStory', { storyId, viewMode: 'docs' });
      }, id);
      await expect(page.locator('.sbdocs-title')).toHaveText(title);
      await expect(page.locator(CONTAINER).first()).toHaveAttribute('data-docs-props-scroll', 'fit');
      await openSettledInPlace(page);
    };
    await openSettled(page, PLAIN_PAGE);
    await expect(page.locator(CONTAINER)).toHaveCount(1);
    const first = await count();
    // The counter sees the listeners added by the page's scripts (the container's among them).
    expect(first).toBeGreaterThan(0);
    const visits: Array<[string, string]> = [
      [PANEL_PAGE, 'Card'],
      [PLAIN_PAGE, 'Divider'],
      [PANEL_PAGE, 'Card'],
      [PLAIN_PAGE, 'Divider'],
    ];
    for (const [id, title] of visits) {
      await show(id, title);
    }
    // Back on the first page after four page changes: one listener per mounted container, none left behind.
    expect(await count()).toBe(first);
  });
});
