import { expect, test, type Page, type PlaywrightWorkerArgs } from '@playwright/test';
import { expectPlayToPass, gotoStory } from './helpers/story';

const FREE = 'floorplans-list-report--no-play';
const ROW_ACTIONS = 'floorplans-list-report--row-actions-no-play';

const scroller = (page: Page) => page.locator('#storybook-root [tabindex="0"]:has(> table)').first();
const countLine = (page: Page) => page.locator('#storybook-root [data-rop-count]');

test.describe('showCount (#810)', () => {
  test('false: no count under a narrowed table, the table takes its room, and the result count is still announced', async ({ page }) => {
    await gotoStory(page, FREE);
    const bottom = async () => {
      const box = (await scroller(page).boundingBox())!;
      return box.y + box.height;
    };
    const narrow = () => page.getByRole('radio', { name: 'Pending', exact: true }).click();
    const full = await bottom();
    await narrow();
    await expect(countLine(page)).toContainText(' of 200');
    expect(await bottom()).toBeLessThan(full);

    await gotoStory(page, FREE, 'showCount:!false');
    await narrow();
    await expect(page.locator('#storybook-root [aria-live]').filter({ hasText: /^\d+ results$/ })).toHaveCount(1);
    await expect(countLine(page)).toHaveCount(0);
    expect(Math.abs((await bottom()) - full)).toBeLessThanOrEqual(0.5);
  });
});

test.describe('labels.errorTone (#811)', () => {
  test('the hidden name of the tone is the one given, and no English one is left', async ({ page }) => {
    await gotoStory(page, FREE, 'status:error;errorTone:Errore');
    const state = page.locator('#storybook-root [data-rop-state]');
    await expect(state).toContainText('Errore: Unable to load data');
    await expect(state).not.toContainText('Error: ');
  });
});

test.describe('tabular figures (#1119)', () => {
  test('header and cells of the end column only', async ({ page }) => {
    await gotoStory(page, FREE);
    const figures = (cell: string) =>
      page
        .locator(cell)
        .first()
        .evaluate((el) => getComputedStyle(el.querySelector('button') ?? el).fontVariantNumeric);
    const headers = page.locator('#storybook-root thead th');
    const amount = (await headers.allTextContents()).findIndex((text) => text.includes('Amount'));
    expect(amount).toBeGreaterThan(-1);
    for (const cell of [`#storybook-root thead th:nth-child(${amount + 1})`, `#storybook-root tbody td:nth-child(${amount + 1})`]) {
      expect(await figures(cell), cell).toBe('tabular-nums');
    }
    for (const cell of ['#storybook-root thead th:nth-child(1)', '#storybook-root tbody td:nth-child(1)']) {
      expect(await figures(cell), cell).toBe('normal');
    }
  });
});

// Playwright's Chromium hides the scrollbars: launched here without that switch, they take room, as on Windows.
test.describe('scrollbarGutter, with classic scrollbars (#1120)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium has a switch for the scrollbars that take space');

  const STABLE = 'scrollbarGutter:stable';
  const TABLE = 'data-listreporttable--playground';
  const FLOW = 'floorplans-list-report--flow-layout';
  const VIRTUAL = 'pro-floorplans-virtual-list-report--default-no-play';

  async function classic(
    playwright: PlaywrightWorkerArgs['playwright'],
    baseURL: string,
    run: (page: Page) => Promise<void>,
    context: { isMobile?: boolean; hasTouch?: boolean } = {},
  ) {
    const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    try {
      const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 }, ...context });
      // The `error` events of the window, a `ResizeObserver` loop included (`pageerror` does not see that one).
      await page.addInitScript(() => {
        const errors: string[] = [];
        Object.assign(window, { ropErrors: errors });
        window.addEventListener('error', (event) => errors.push(event.message));
      });
      await run(page);
      expect(await page.evaluate(() => (window as unknown as { ropErrors: string[] }).ropErrors)).toEqual([]);
    } finally {
      await browser.close();
    }
  }

  /** The boxes of the header cells, and the room the scroller gives to its vertical scrollbar. */
  const measure = (page: Page) =>
    scroller(page).evaluate((el) => ({
      headers: [...el.querySelectorAll('thead th')].map((th) => {
        const box = th.getBoundingClientRect();
        return [box.x, box.width];
      }),
      room: (el as HTMLElement).offsetWidth - el.clientWidth,
      overflows: el.scrollHeight > el.clientHeight,
    }));

  const sameColumns = (a: number[][], b: number[][]) => {
    expect(a.length).toBe(b.length);
    a.forEach((box, i) => box.forEach((value, j) => expect(Math.abs(value - b[i]![j]!), `column ${i}`).toBeLessThanOrEqual(0.5)));
  };

  async function open(page: Page, story: string, args: string | undefined, dir = 'ltr') {
    await gotoStory(page, story, args);
    await page.evaluate((value) => document.documentElement.setAttribute('dir', value), dir);
    await expect(page.locator('#storybook-root tbody tr').first()).toBeVisible();
  }

  /** Searches for nothing: the body shows the "no results" state. */
  async function noResults(page: Page) {
    const box = page.locator('#storybook-root').getByRole('searchbox');
    await box.fill('zzzz');
    await box.press('Enter');
    await expect(page.locator('#storybook-root [data-rop-state]')).toBeVisible();
  }

  test('on paper stable takes no room for a scrollbar', async ({ playwright, baseURL }) => {
    await classic(playwright, baseURL!, async (page) => {
      await open(page, FREE, `dataset:3;${STABLE}`);
      expect((await measure(page)).room, 'on screen').toBeGreaterThan(0);
      await page.emulateMedia({ media: 'print' });
      expect((await measure(page)).room).toBe(0);
      await expect(scroller(page)).toHaveCSS('overflow-y', 'auto');
    });
  });

  for (const dir of ['ltr', 'rtl']) {
    test(`${dir}, height from the parent: stable keeps the header cells where they are between 200 rows and 3`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await open(page, FREE, `dataset:200;${STABLE}`, dir);
        const full = await measure(page);
        expect(full.overflows).toBe(true);
        expect(full.room, 'the scrollbar takes room').toBeGreaterThan(0);
        await open(page, FREE, `dataset:3;${STABLE}`, dir);
        const short = await measure(page);
        expect(short.overflows).toBe(false);
        expect(short.room).toBe(full.room);
        sameColumns(short.headers, full.headers);
      });
    });

    test(`${dir}, height from maxHeight: stable keeps the header cells where they are between 200 rows and 3`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await open(page, TABLE, `dataset:200 rows;${STABLE}`, dir);
        const full = await measure(page);
        expect(full.overflows).toBe(true);
        expect(full.room).toBeGreaterThan(0);
        await open(page, TABLE, `dataset:3 rows;${STABLE}`, dir);
        const short = await measure(page);
        expect(short.overflows).toBe(false);
        expect(short.room).toBe(full.room);
        sameColumns(short.headers, full.headers);
      });
    });

    test(`${dir}, height from the max-height of a flex ancestor: stable keeps the header cells through a search`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await open(page, FREE, `flow:!true;dataset:200;${STABLE}`, dir);
        await scroller(page).evaluate((el) => {
          const parent = el.parentElement!.parentElement!;
          Object.assign(parent.style, { display: 'flex', flexDirection: 'column', maxHeight: '500px' });
        });
        const full = await measure(page);
        expect(full.overflows).toBe(true);
        expect(full.room).toBeGreaterThan(0);
        await noResults(page);
        const none = await measure(page);
        expect(none.overflows).toBe(false);
        sameColumns(none.headers, full.headers);
      });
    });

    test(`${dir}: with stable, the actions column and the end shade stay inside the room left by the scrollbar`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await page.setViewportSize({ width: 390, height: 700 });
        await open(page, ROW_ACTIONS, STABLE, dir);
        const state = () =>
          scroller(page).evaluate((el) => {
            const left = el.getBoundingClientRect().left + el.clientLeft;
            const th = el.querySelector('thead th:last-child')!.getBoundingClientRect();
            const shade = el.querySelector('[data-rop-overflow-edge="end"]')?.getBoundingClientRect();
            return {
              room: (el as HTMLElement).offsetWidth - el.clientWidth,
              client: [left, left + el.clientWidth],
              actions: [th.left, th.right],
              shade: shade ? [shade.left, shade.right] : null,
            };
          });
        await expect.poll(async () => (await state()).shade).not.toBeNull();
        const { room, client, actions, shade } = await state();
        expect(room).toBeGreaterThan(0);
        const end = dir === 'rtl' ? 0 : 1;
        expect(Math.abs(actions[end]! - client[end]!)).toBeLessThanOrEqual(0.5);
        // The end shade stops where the actions column starts.
        expect(Math.abs(shade![end]! - actions[1 - end]!)).toBeLessThanOrEqual(0.5);
      });
    });
  }

  for (const dir of ['ltr', 'rtl']) {
    test(`${dir}: with stable, few rows and a table wider than its container, the end of the last column is reached`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await page.setViewportSize({ width: 700, height: 800 });
        await open(page, FREE, `dataset:3;${STABLE}`, dir);
        const box = scroller(page);
        await expect(box).toHaveAttribute('data-rop-overflow-end');
        expect((await measure(page)).overflows).toBe(false);
        // As far as the browser lets it go, towards the inline end.
        await box.evaluate((el, rtl) => (el.scrollLeft = rtl ? -el.scrollWidth : el.scrollWidth), dir === 'rtl');
        await expect(box).toHaveAttribute('data-rop-overflow-start');
        const hidden = await box.evaluate((el, rtl) => {
          const left = el.getBoundingClientRect().left + el.clientLeft;
          const th = el.querySelector('thead th:last-child')!.getBoundingClientRect();
          return rtl ? left - th.left : th.right - (left + el.clientWidth);
        }, dir === 'rtl');
        expect(hidden, 'px of the last column past the edge').toBeLessThanOrEqual(0.5);
        await expect(box).not.toHaveAttribute('data-rop-overflow-end');
        await expect(box.locator('[data-rop-overflow-edge="end"]')).toBeHidden();
      });
    });

    test(`${dir}, virtualized: stable keeps the header cells where they are between 1000 rows and 1`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await open(page, VIRTUAL, `rowCount:1000;${STABLE}`, dir);
        const full = await measure(page);
        expect(full.overflows).toBe(true);
        expect(full.room).toBeGreaterThan(0);
        const search = page.locator('#storybook-root').getByRole('searchbox');
        await search.fill('INV-000001');
        await search.press('Enter');
        await expect(countLine(page)).toContainText(/^1 of /);
        const short = await measure(page);
        expect(short.overflows).toBe(false);
        expect(short.room).toBe(full.room);
        sameColumns(short.headers, full.headers);
      });
    });
  }

  test('by default the room is taken only by a scrollbar that is there', async ({ playwright, baseURL }) => {
    await classic(playwright, baseURL!, async (page) => {
      await open(page, FREE, 'dataset:200');
      expect((await measure(page)).room).toBeGreaterThan(0);
      await open(page, FREE, 'dataset:3');
      expect((await measure(page)).room).toBe(0);
    });
  });

  // Tables in the flow of the page whose container is taller than them, for one reason or another: by default nothing
  // is reserved, and the columns are the same with rows and without.
  const rootOf = `const root = document.querySelector('#storybook-root table').parentElement.parentElement;`;
  for (const [name, layout] of [
    ['in a grid cell beside a taller neighbour', `${rootOf}
      const row = document.createElement('div');
      row.style.cssText = 'display:grid;grid-template-columns:200px minmax(0,1fr);gap:16px';
      const side = document.createElement('aside');
      side.style.height = '900px';
      root.parentElement.append(row);
      row.append(side, root);`],
    ['with a min-height on its container', `${rootOf} root.style.minHeight = '600px';`],
  ] as const) {
    test(`by default, a report in the flow of the page ${name} keeps its whole width, with rows and without`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await open(page, FLOW, undefined);
        await page.evaluate(layout);
        const full = await measure(page);
        expect(full.room).toBe(0);
        await noResults(page);
        const none = await measure(page);
        expect(none.room).toBe(0);
        sameColumns(none.headers, full.headers);
      });
    });
  }

  test('stable reserves nothing where the scrollbars are drawn over the content', async ({ playwright, baseURL }) => {
    await classic(
      playwright,
      baseURL!,
      async (page) => {
        await open(page, FREE, `dataset:3;${STABLE}`);
        expect((await measure(page)).room).toBe(0);
      },
      { isMobile: true, hasTouch: true },
    );
  });
});

test.describe('LocalizedBar story (#710)', () => {
  test('filterBarLabelledBy set to the heading of the story renames the search landmark', async ({ page }) => {
    await gotoStory(page, 'floorplans-list-report--localized-bar-no-play', 'filterBarLabelledBy:localized-bar-name');
    await expect(page.getByRole('search', { name: 'Find a record' })).toBeVisible();
  });

  test('filterBarLabel emptied restores the default name', async ({ page }) => {
    await gotoStory(page, 'floorplans-list-report--localized-bar-no-play', 'filterBarLabel:');
    await expect(page.getByRole('search', { name: 'Filters and search' })).toBeVisible();
    await expect(page.locator('#storybook-root [role="search"]')).not.toHaveAttribute('aria-label', '');
  });

  test('the play function passes', async ({ page }) => {
    await expectPlayToPass(page, 'floorplans-list-report--localized-bar');
  });
});
