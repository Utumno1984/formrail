import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

// Ticket #1071: two layout defects of the props table of a Docs page. (1) At a desktop width a table wider than its
// column was cut by a wrapper with `overflow: hidden`: the end of the Control column could not be seen or reached.
// (2) The "Reset controls" button, placed from the right edge of a box as wide as the scroller, sat over the word
// "Control" once the table scrolled. Docs pages are listed from the built index, not named one by one.

const SIZES = [
  { name: '375', width: 375, height: 800 },
  { name: '768', width: 768, height: 900 },
  { name: '1280', width: 1280, height: 900 },
] as const;
/** A table 74px wider than its 1000px column at 1280px, cut by the wrapper that clips it: a scroller at every viewport. */
const WIDE_TABLE_PAGE = 'overlays-tooltip--docs';
const LIST_REPORT_PAGE = 'floorplans-list-report--docs';

// Classic scrollbars, like a desktop browser: the headless default hides them.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

async function docsIds(request: APIRequestContext): Promise<string[]> {
  const index = (await (await request.get('/index.json')).json()) as { entries: Record<string, { id: string; type?: string }> };
  const ids = Object.values(index.entries)
    .filter((e) => e.type === 'docs')
    .map((e) => e.id);
  expect(ids, 'the index has the wide table page').toContain(WIDE_TABLE_PAGE);
  expect(ids, 'the index has the List Report page').toContain(LIST_REPORT_PAGE);
  return ids;
}

/** The page has stopped changing: its props table is there when it has one, the fonts are loaded, eight steady frames. */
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

/**
 * Every props table, against the ancestors that clip it. Every horizontal scroller around a table is scrolled to
 * its end first; then no ancestor with an `overflow-x` other than `visible` may end before the table does: a table
 * past a `hidden` ancestor is cut where nobody can scroll it, and one past a scroller's end cannot be reached.
 */
function readClipping(): { tables: number; findings: string[] } {
  const findings: string[] = [];
  const tables = [...document.querySelectorAll<HTMLElement>('table.docblock-argstable')];
  for (const table of tables) {
    const chain: HTMLElement[] = [];
    for (let el = table.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      if (getComputedStyle(el).overflowX !== 'visible') chain.push(el);
    }
    for (const el of chain) if (['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) el.scrollLeft = el.scrollWidth;
    const right = table.getBoundingClientRect().right;
    for (const el of chain) {
      const edge = el.getBoundingClientRect().left + el.clientLeft + el.clientWidth;
      if (right > edge + 0.5) findings.push(`table ends at ${right}, past the ${getComputedStyle(el).overflowX} ancestor ${el.className || el.tagName} that ends at ${edge}`);
    }
  }
  return { tables: tables.length, findings };
}

test.describe('Docs props table at 1280px (#1071)', () => {
  test.use({ viewport: SIZES[2] });

  test('on every Docs page no props table is clipped by an ancestor: its right edge is inside the visible area of its scroll container', async ({
    page,
    request,
  }) => {
    test.setTimeout(900_000);
    const findings: string[] = [];
    let tables = 0;
    for (const id of await docsIds(request)) {
      await openSettled(page, id);
      const read = await page.evaluate(readClipping);
      tables += read.tables;
      for (const f of read.findings) findings.push(`${id}: ${f}`);
    }
    expect(findings).toEqual([]);
    // Not vacuous: the sweep looked at the tables it is about.
    expect(tables).toBeGreaterThan(50);
  });

  test('the wide table (Tooltip) scrolls in the container of the props table, to its Control column', async ({ page }) => {
    await openSettled(page, WIDE_TABLE_PAGE);
    const container = page.locator('[data-docs-props-scroll]').first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
    await expect(page.getByRole('region', { name: 'Props table' })).toHaveAttribute('tabindex', '0');
    const reach = await container.evaluate((el) => {
      const table = el.querySelector('table')!;
      const last = [...table.querySelectorAll('th')].at(-1)!;
      el.scrollLeft = el.scrollWidth;
      return { lastHeader: last.textContent, headerRight: last.getBoundingClientRect().right, edge: el.getBoundingClientRect().left + el.clientLeft + el.clientWidth };
    });
    expect(reach.lastHeader).toBe('Control');
    expect(reach.headerRight).toBeLessThanOrEqual(reach.edge + 0.5);
  });

  test('a page whose table fits its column keeps the layout without a container', async ({ page }) => {
    await openSettled(page, 'primitives-divider--docs');
    await expect(page.locator('[data-docs-props-scroll]').first()).toHaveAttribute('data-docs-props-scroll', 'fit');
    await expect(page.locator('[data-docs-props-scroll][tabindex]')).toHaveCount(0);
  });
});

/**
 * Every "Reset controls" button of the page against the word of the "Control" heading of its own table, in a
 * scroller at its start, and at its end. Two boxes that do not intersect, the button inside the header band.
 */
function readResetButtons(): Array<{ text: DOMRect; button: DOMRect; header: DOMRect; scrollLeft: number }> {
  const out: Array<{ text: DOMRect; button: DOMRect; header: DOMRect; scrollLeft: number }> = [];
  for (const button of document.querySelectorAll<HTMLElement>('button[aria-label="Reset controls"]')) {
    const table = button.parentElement?.parentElement?.querySelector('table.docblock-argstable');
    const th = table ? [...table.querySelectorAll('th')].find((cell) => cell.textContent?.trim() === 'Control') : undefined;
    if (!table || !th) continue;
    const word = th.querySelector('span')!;
    const range = document.createRange();
    range.selectNodeContents(word);
    let scroller: HTMLElement | null = table.parentElement;
    while (scroller && getComputedStyle(scroller).overflowX === 'visible') scroller = scroller.parentElement;
    for (const to of [0, 1]) {
      if (scroller) scroller.scrollLeft = to === 0 ? 0 : scroller.scrollWidth;
      out.push({
        text: range.getBoundingClientRect(),
        button: button.getBoundingClientRect(),
        header: th.getBoundingClientRect(),
        scrollLeft: scroller?.scrollLeft ?? 0,
      });
    }
  }
  return out;
}

for (const size of SIZES) {
  test.describe(`Docs props table, reset icon at ${size.name}px (#1071)`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    for (const id of [LIST_REPORT_PAGE, WIDE_TABLE_PAGE]) {
      test(`${id}: the reset icon does not intersect the Control heading, at both ends of the scroll`, async ({ page }) => {
        await openSettled(page, id);
        // The button is there once the Controls block has rendered its table.
        await expect(page.getByRole('button', { name: 'Reset controls' }).first()).toBeAttached();
        const readings = await page.evaluate(readResetButtons);
        expect(readings.length, 'a reset button was measured, at both ends').toBeGreaterThanOrEqual(2);
        for (const { text, button, header } of readings) {
          const apart = button.left >= text.right || button.right <= text.left || button.top >= text.bottom || button.bottom <= text.top;
          expect(apart, `button ${button.left}-${button.right} x ${button.top}-${button.bottom} against the heading ${text.left}-${text.right} x ${text.top}-${text.bottom}`).toBe(true);
          // Beside the heading, in its header band: not somewhere else on the page.
          expect(button.top).toBeGreaterThanOrEqual(header.top - 1);
          expect(button.bottom).toBeLessThanOrEqual(header.bottom + 1);
          expect(button.left).toBeGreaterThanOrEqual(text.right);
        }
      });
    }
  });
}

// Ticket #1071: the right edge of a clipping ancestor is fractional when the browser is zoomed (90%, 110%, ...).
// A table that ends exactly at that edge is not cut, so it must not become a scroller (region, tab stop, scrollbar).
// `primitives-card--docs` has a subcomponents panel: its wrapper clips and its table ends at the wrapper's edge.
test.describe('Docs props table flush with a clipping wrapper (#1071)', () => {
  test.use({ viewport: { width: 1366, height: 900 } });

  for (const width of [946.36, 855.45]) {
    test(`a table flush with a clipping wrapper keeps the layout without a scroller in a ${width}px wide page`, async ({ page }) => {
      await page.goto('/iframe.html?id=primitives-card--docs&viewMode=docs');
      const container = page.locator('[data-docs-props-scroll]').first();
      await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
      await page.addStyleTag({ content: `.sbdocs-wrapper { box-sizing: border-box; width: ${width}px !important; }` });
      // The mode is measured again by a ResizeObserver or a window resize: give it frames to settle.
      await page.evaluate(async () => {
        window.dispatchEvent(new Event('resize'));
        for (let i = 0; i < 10; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
      await expect(page.locator('[data-docs-props-scroll][tabindex]')).toHaveCount(0);
    });
  }

  // The tolerance is 1px, no more: a table that a clipping ancestor cuts by 2px or more stays a scroller.
  test('a table cut by 2px by a clipping ancestor is still a scroller', async ({ page }) => {
    await page.goto('/iframe.html?id=primitives-card--docs&viewMode=docs');
    const container = page.locator('[data-docs-props-scroll]').first();
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'fit');
    const cutBy = await page.evaluate(() => {
      const table = document.querySelector<HTMLElement>('[data-docs-props-scroll] table')!;
      let edge = Infinity;
      for (let el = table.parentElement; el && el !== document.body; el = el.parentElement) {
        if (getComputedStyle(el).overflowX !== 'visible') edge = Math.min(edge, el.getBoundingClientRect().left + el.clientLeft + el.clientWidth);
      }
      table.style.minWidth = `${edge - table.getBoundingClientRect().left + 2}px`;
      return table.getBoundingClientRect().right - edge;
    });
    expect(cutBy).toBeGreaterThanOrEqual(2);
    await page.evaluate(async () => {
      window.dispatchEvent(new Event('resize'));
      for (let i = 0; i < 10; i += 1) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await expect(container).toHaveAttribute('data-docs-props-scroll', 'own');
  });
});
