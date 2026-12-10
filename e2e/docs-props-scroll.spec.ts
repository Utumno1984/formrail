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
/** A table wider than the 1000px column: it ends inside the viewport at 1280px but the wrapper clips it, so it is a scroller (#1071). */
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
 * iframes load and play seconds after the page itself has settled, and until they have rendered the layout above the
 * Controls block is still moving: a click issued then is lost (the subcomponent tab is not selected). A tab, once
 * selected, stays selected. The same happens on a Storybook build without the props container.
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

/** The colour of `--color-rop-focus`, resolved on a probe of its own (never read from the container under test). */
async function focusColour(page: Page): Promise<[number, number, number]> {
  const rgb = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.color = 'var(--color-rop-focus)';
    document.body.append(probe);
    const read = getComputedStyle(probe).color;
    probe.remove();
    return read;
  });
  const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(rgb);
  expect(channels, `--color-rop-focus resolves to an opaque colour (${rgb})`).not.toBeNull();
  return [Number(channels![1]), Number(channels![2]), Number(channels![3])];
}

/** Presses Tab until the element has focus, the way a keyboard user reaches it. */
async function tabTo(page: Page, target: ReturnType<Page['locator']>): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error('Tab never reached the element');
}

type Box = { left: number; right: number; top: number; bottom: number };

/**
 * One viewport screenshot, decoded in the page (no DOM change): how many pixels of the 2px band inside each edge of
 * `box` are not the ring's colour, over the rows of the box the viewport shows. `null` for the top or bottom band
 * when it is outside the viewport.
 */
function bandsOfSlice({ base64, box, rgb }: { base64: string; box: Box; rgb: [number, number, number] }) {
  return (async () => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, width, height).data;
    const isRing = (x: number, y: number) => {
      const i = (y * width + x) * 4;
      return [0, 1, 2].every((c) => Math.abs(pixels[i + c]! - rgb[c]!) <= 8);
    };
    const first = Math.max(box.top, 0);
    const last = Math.min(box.bottom, height);
    let left = 0;
    let right = 0;
    for (let y = first; y < last; y += 1) {
      for (const x of [box.left, box.left + 1]) if (!isRing(x, y)) left += 1;
      for (const x of [box.right - 1, box.right - 2]) if (!isRing(x, y)) right += 1;
    }
    const band = (ys: number[]) => {
      if (ys.some((y) => y < 0 || y >= height)) return null;
      let off = 0;
      for (let x = box.left; x < box.right; x += 1) for (const y of ys) if (!isRing(x, y)) off += 1;
      return off;
    };
    return { rows: [first - box.top, last - box.top], left, right, top: band([box.top, box.top + 1]), bottom: band([box.bottom - 1, box.bottom - 2]) };
  })();
}

/**
 * The 2px band inside each edge of the element, read on screenshots of the viewport: the page is scrolled down the
 * element (taller than a phone's viewport) a slice at a time. Returns, per edge, how many pixels of the band are not
 * the ring's colour, and how many rows and columns were read (every one of them, for a whole band).
 */
async function ringBands(page: Page, target: ReturnType<Page['locator']>, ring: [number, number, number]) {
  const off = { top: 0, bottom: 0, left: 0, right: 0 };
  const rows = new Set<number>();
  const read = { top: 0, bottom: 0 };
  const { top: docTop, height } = await target.evaluate((el) => ({
    top: el.getBoundingClientRect().top + window.scrollY,
    height: Math.round(el.getBoundingClientRect().height),
  }));
  const viewport = page.viewportSize()!;
  for (let from = 0; from < height; from += viewport.height - 100) {
    await page.evaluate((y) => window.scrollTo(0, y), docTop + from - 50);
    const box = await target.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) };
    });
    const slice = await page.evaluate(bandsOfSlice, { base64: (await page.screenshot()).toString('base64'), box, rgb: ring });
    for (let row = slice.rows[0]!; row < slice.rows[1]!; row += 1) rows.add(row);
    off.left += slice.left;
    off.right += slice.right;
    for (const edge of ['top', 'bottom'] as const) {
      const found = slice[edge];
      if (found === null || read[edge] > 0) continue;
      read[edge] = box.right - box.left;
      off[edge] += found;
    }
  }
  return { off, rows: rows.size, height, read };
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
    // The ring is the container's 2px border in the focus colour (an outline would be painted under the table: see
    // the pixel test below), and no outline is drawn on top of it.
    const [r, g, b] = await focusColour(page);
    const ring = await region.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        outline: style.outlineStyle,
        sides: (['Top', 'Right', 'Bottom', 'Left'] as const).map((side) => {
          const read = (key: string) => style.getPropertyValue(`border-${side.toLowerCase()}-${key}`);
          return `${read('width')} ${read('style')} ${read('color')}`;
        }),
      };
    });
    expect(ring).toEqual({ outline: 'none', sides: Array(4).fill(`2px solid rgb(${r}, ${g}, ${b})`) });
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // Only the rule this container answers to: Storybook's own Controls widgets (toggle labels) have contrast
    // findings of their own that are not this ticket's.
    const results = await new AxeBuilder({ page }).include(CONTAINER).withRules(['scrollable-region-focusable']).analyze();
    expect(results.violations).toEqual([]);
  });

  // Two pages are enough for one CSS rule (List Report's 27 tab stops before the region make a slow test).
  for (const id of ['primitives-divider--docs', 'floorplans-page-layout--docs']) {
    test(`${id}: reached with Tab, the focus ring shows along all four edges, with the table at the start and at the end of its scroll`, async ({
      page,
    }) => {
      // Several screenshots, each decoded in the page.
      test.setTimeout(120_000);
      await openSettled(page, id);
      const region = page.getByRole('region', { name: 'Props table' }).first();
      await expect(region).toHaveAttribute('data-docs-props-scroll', 'own');
      // The boxes of the region and of its table: the ring's space is reserved at rest, so focus moves nothing.
      const boxes = () =>
        region.evaluate((el) =>
          [el, el.querySelector('table')!].map((node) => {
            const r = node.getBoundingClientRect();
            return [r.left, r.top + window.scrollY, r.width, r.height];
          }),
        );
      const atRest = await boxes();
      await tabTo(page, region);
      expect(await region.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
      expect(await boxes()).toEqual(atRest);
      const ring = await focusColour(page);
      for (const end of [false, true]) {
        const scrolled = await region.evaluate((el, toEnd) => {
          el.scrollLeft = toEnd ? el.scrollWidth : 0;
          return el.scrollLeft;
        }, end);
        // Not vacuous: at the end the table has moved under the left and right edges.
        if (end) expect(scrolled).toBeGreaterThan(0);
        const bands = await ringBands(page, region, ring);
        // Not vacuous: every row of the side bands was read, and the whole top and bottom bands.
        expect(bands.rows).toBe(bands.height);
        expect(bands.read.top).toBeGreaterThan(200);
        expect(bands.read.bottom).toBe(bands.read.top);
        expect(await region.evaluate((el) => el === document.activeElement)).toBe(true);
        expect(bands.off, `pixels of the 2px band that are not the ring's colour (${end ? 'end' : 'start'} of the scroll)`).toEqual({
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
        });
      }
    });
  }

  for (const id of ['primitives-divider--docs', 'floorplans-page-layout--docs', 'floorplans-list-report--docs']) {
    test(`${id}: the container has its mode when its table is first inserted, before any frame is painted`, async ({ page }) => {
      // Set before the page's scripts: the mode of a props table's container at the moment the table enters the
      // document (a mutation callback runs before the browser paints). A mode set later, from a resize notification,
      // leaves frames where the table widens the page.
      await page.addInitScript(() => {
        const seen: Array<string | null> = [];
        (window as unknown as { insertedTableModes: typeof seen }).insertedTableModes = seen;
        new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof Element)) continue;
              const tables = node.matches('.docblock-argstable') ? [node] : [...node.querySelectorAll('.docblock-argstable')];
              for (const table of tables) seen.push(table.closest('[data-docs-props-scroll]')?.getAttribute('data-docs-props-scroll') ?? null);
            }
          }
        }).observe(document, { childList: true, subtree: true });
      });
      await openSettled(page, id);
      const modes = await page.evaluate(() => (window as unknown as { insertedTableModes: Array<string | null> }).insertedTableModes);
      // Not vacuous: the observer saw the table arrive.
      expect(modes.length).toBeGreaterThan(0);
      expect(modes).toEqual(Array(modes.length).fill('own'));
    });
  }

  test('forced colours: the reserved border takes the page colour at rest, and Highlight on focus', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await openSettled(page, PLAIN_PAGE);
    const region = page.getByRole('region', { name: 'Props table' }).first();
    // The system colours, resolved on a probe of their own.
    const system = (name: string) =>
      page.evaluate((colour) => {
        const probe = document.createElement('div');
        probe.style.color = colour;
        document.body.append(probe);
        const read = getComputedStyle(probe).color;
        probe.remove();
        return read;
      }, name);
    const border = () => region.evaluate((el) => getComputedStyle(el).borderTopColor);
    const [canvas, highlight] = [await system('Canvas'), await system('Highlight')];
    // Not vacuous: the two colours differ, and the forced colours turn a transparent border into a visible one.
    expect(canvas).not.toBe(highlight);
    expect(await border()).toBe(canvas);
    await tabTo(page, region);
    expect(await border()).toBe(highlight);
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

  // #1071: the container is a scroller on a desktop screen only for a table that, with no container, is cut by an
  // ancestor that clips (`overflow-x` other than `visible`) or reaches past the viewport; every other page keeps the
  // layout without a container. The sweep takes each container out, measures its table against its ancestors, and
  // requires "own" exactly when the table is cut, "fit" otherwise (it used to require "fit" everywhere).
  test('on every Docs page a table that no ancestor cuts has the layout without the container (no scroller, no region, no tab stop, the same box); one that is cut is a scroller', async ({ page, request }) => {
    test.setTimeout(900_000);
    const findings: string[] = [];
    let tables = 0;
    let scrollers = 0;
    for (const id of await docsIds(request)) {
      await openSettled(page, id);
      const containers = await page.evaluate(readContainers);
      for (const c of containers) {
        if (!c.hasTable || c.height === 0) findings.push(`${id}: an empty container or region`);
        if (c.mode === 'own') continue;
        if (c.mode !== 'fit') findings.push(`${id}: the container is "${c.mode}" on a desktop screen`);
        if (c.role !== null || c.tabindex !== null) findings.push(`${id}: a region or a tab stop on a desktop screen`);
        if (c.overflowX !== 'visible') findings.push(`${id}: the container clips (${c.overflowX})`);
        if (c.scrollbar > 0) findings.push(`${id}: a ${c.scrollbar}px scrollbar`);
        if (c.spacing !== '0px 0px 0px 0px') findings.push(`${id}: the container adds spacing (${c.spacing})`);
      }
      // Without its container, is each table cut by an ancestor (or past the viewport)? "own" exactly then.
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-docs-props-scroll]')].map((container) => {
          const table = container.querySelector('table')!;
          const mode = container.getAttribute('data-docs-props-scroll');
          const saved = container.scrollLeft;
          container.removeAttribute('data-docs-props-scroll');
          const right = table.getBoundingClientRect().right;
          const viewport = document.documentElement.clientWidth;
          // A clipping ancestor's edge has the code's 1px tolerance (integer clientLeft/clientWidth against a
          // fractional rectangle); the viewport's edge has none.
          let clip = Infinity;
          for (let el = table.parentElement; el && el !== document.body; el = el.parentElement) {
            if (getComputedStyle(el).overflowX !== 'visible') clip = Math.min(clip, el.getBoundingClientRect().left + el.clientLeft + el.clientWidth + 1);
          }
          container.setAttribute('data-docs-props-scroll', mode!);
          container.scrollLeft = saved;
          return { mode, cut: right > viewport + 0.5 || right > clip, notCut: right <= viewport && right <= clip };
        }),
      );
      for (const c of cut) {
        if (c.cut && c.mode !== 'own') findings.push(`${id}: a table cut by an ancestor is "${c.mode}"`);
        if (c.notCut && c.mode !== 'fit') findings.push(`${id}: a table that no ancestor cuts is "${c.mode}"`);
        if (c.mode === 'own') scrollers += 1;
      }
      // Take each table out of its container, the way it was before the container existed: no box may move (a
      // table that is a scroller is excluded: its container is the point).
      const moved = await page.evaluate(() => {
        const read = () =>
          [...document.querySelectorAll('.docblock-argstable')].map((table) => {
            const r = table.getBoundingClientRect();
            return `${r.left} ${r.top} ${r.width} ${r.height}`;
          });
        const before = { tables: read(), page: document.documentElement.scrollWidth };
        for (const container of document.querySelectorAll('[data-docs-props-scroll="fit"]')) {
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
    // The one the ticket is about is a scroller: the sweep saw at least one.
    expect(scrollers).toBeGreaterThan(0);
  });

  // #1071: a table wider than its column was cut by a wrapper with `overflow: hidden` on a desktop screen: it is a
  // scroller there now (it used to keep the layout, and the last 74px of the Tooltip table could not be reached).
  test('a table wider than its column is a scroller on a desktop screen, with the column keeping its width, also when the window narrows', async ({ page }) => {
    await openSettled(page, WIDE_TABLE_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    const width = () => container.evaluate((el) => el.getBoundingClientRect().width);
    const columnWidth = await width();
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveAttribute('tabindex', '0');
    // The column stays 1000px wide: only the viewport edge moves, the table stays a scroller.
    await page.setViewportSize({ width: 1120, height: DESKTOP.height });
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    expect(await width()).toBe(columnWidth);
    await page.setViewportSize(DESKTOP);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    expect(await width()).toBe(columnWidth);
  });

  test('a table past its column that no ancestor cuts, inside the viewport, keeps its layout', async ({ page }) => {
    await openSettled(page, PLAIN_PAGE);
    const container = page.locator(CONTAINER).first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    // The table ends 5px past its column and well inside the viewport: not cut, so not a scroller.
    const ends = await container.evaluate((el) => {
      const table = el.querySelector('table')!;
      const column = el.getBoundingClientRect();
      const width = column.right + 5 - table.getBoundingClientRect().left;
      for (const key of ['width', 'minWidth', 'maxWidth'] as const) table.style[key] = `${width}px`;
      return { right: table.getBoundingClientRect().right, column: column.right, viewport: el.ownerDocument.documentElement.clientWidth };
    });
    expect(ends.right).toBeGreaterThan(ends.column);
    expect(ends.right).toBeLessThan(ends.viewport);
    await openSettledInPlace(page);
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

  test('the scroller border is not part of the measure: a table that ends on the edge once the border is gone fits again', async ({ page }) => {
    await openSettled(page, PLAIN_PAGE);
    const container = page.locator(CONTAINER).first();
    // Sizes the table so that, the container scrolled to its start, its right edge is `past` pixels from the viewport's
    // right edge plus the container's left border (the shift the scroller's border gives it).
    const endAt = (past: number) =>
      container.evaluate((el, by) => {
        el.scrollLeft = 0;
        const table = el.querySelector('table')!;
        const width = el.ownerDocument.documentElement.clientWidth + el.clientLeft - table.getBoundingClientRect().left + by;
        for (const key of ['width', 'minWidth', 'maxWidth'] as const) table.style[key] = `${width}px`;
      }, past);
    await endAt(1);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    // In the scroller the table lies 2px to the right of where it lies in the page: not a reason to stay a scroller.
    expect(await container.evaluate((el) => el.clientLeft)).toBe(2);
    await endAt(0);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    // Measured fact: with no container style the table ends exactly on the edge.
    expect(await container.evaluate((el) => el.querySelector('table')!.getBoundingClientRect().right)).toBe(
      await page.evaluate(() => document.documentElement.clientWidth),
    );
    await openSettledInPlace(page);
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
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

/**
 * The page's vertical scrollbar appears with no window `resize` event: the viewport loses its width, and the table,
 * which ended 5px before the edge, now reaches past it. Returns what the page reads before and after.
 */
async function showRootScrollbar(page: Page) {
  await page.evaluate(() => {
    const counter = { resizes: 0 };
    (window as unknown as { resizeCount: typeof counter }).resizeCount = counter;
    window.addEventListener('resize', () => {
      counter.resizes += 1;
    });
    document.documentElement.style.overflowY = 'hidden';
  });
  await openSettledInPlace(page);
  const container = page.locator(CONTAINER).first();
  const before = await container.evaluate((el) => {
    const root = el.ownerDocument.documentElement;
    const table = el.querySelector('table')!;
    const width = root.clientWidth - 5 - table.getBoundingClientRect().left;
    for (const key of ['width', 'minWidth', 'maxWidth'] as const) table.style[key] = `${width}px`;
    return { edge: root.clientWidth, right: table.getBoundingClientRect().right };
  });
  // The table ends 5px before the edge (a measured fact), and fits.
  expect(before.right).toBe(before.edge - 5);
  await openSettledInPlace(page);
  await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
  // The widths of the container's box and of its table, border included.
  const sizes = () => container.evaluate((el) => [el.getBoundingClientRect().width, el.querySelector('table')!.getBoundingClientRect().width]);
  const sizesBefore = await sizes();
  await page.evaluate(() => document.documentElement.style.removeProperty('overflow-y'));
  await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
  await openSettledInPlace(page);
  const after = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    resizes: (window as unknown as { resizeCount: { resizes: number } }).resizeCount.resizes,
  }));
  return { before, after, sizesBefore, sizesAfter: await sizes() };
}

test.describe('Docs props table container (#1056) when the page scrollbar appears', () => {
  test('the column follows the viewport: the container becomes a scroller, and the page does not scroll horizontally', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: PHONE.height });
    await openSettled(page, PLAIN_PAGE);
    const { before, after } = await showRootScrollbar(page);
    // Not vacuous: the scrollbar took the viewport's width, and no window resize event told the page.
    expect(after.clientWidth).toBeLessThan(before.edge);
    expect(after.resizes).toBe(0);
    expect(after.scrollWidth).toBeLessThanOrEqual(after.clientWidth);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveAttribute('tabindex', '0');
  });

  test('the column is centred: only its place moves, and the container becomes a scroller all the same', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openSettled(page, PLAIN_PAGE);
    const { before, after, sizesBefore, sizesAfter } = await showRootScrollbar(page);
    expect(after.clientWidth).toBeLessThan(before.edge);
    expect(after.resizes).toBe(0);
    // Only the viewport's edge moved: the 1000px column, and the table in it, kept their sizes.
    expect(sizesAfter).toEqual(sizesBefore);
    expect(after.scrollWidth).toBeLessThanOrEqual(after.clientWidth);
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveAttribute('tabindex', '0');
  });
});
