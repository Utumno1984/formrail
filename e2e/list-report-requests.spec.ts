import { expect, test, type Page, type PlaywrightWorkerArgs } from '@playwright/test';
import { expectPlayToPass, gotoStory } from './helpers/story';

const FREE = 'floorplans-list-report--no-play';
const ROW_ACTIONS = 'floorplans-list-report--row-actions-no-play';
const PRO = 'pro-floorplans-virtual-list-report--default-no-play';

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
test.describe('the room of a classic scrollbar (#1120)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium has a switch for the scrollbars that take space');

  async function classic(playwright: PlaywrightWorkerArgs['playwright'], baseURL: string, run: (page: Page, errors: string[]) => Promise<void>) {
    const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    try {
      const page = await browser.newPage({ baseURL, viewport: { width: 1280, height: 800 } });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await run(page, errors);
      expect(errors).toEqual([]);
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

  for (const { name, story, many, few } of [
    { name: 'ListReport', story: FREE, many: 'dataset:200', few: 'dataset:3' },
    { name: 'ListReport with row actions', story: ROW_ACTIONS, many: undefined, few: undefined },
    { name: 'VirtualListReport', story: PRO, many: 'rowCount:1000', few: undefined },
  ]) {
    for (const dir of ['ltr', 'rtl']) {
      test(`${name}, ${dir}: the header cells do not move between many rows and few`, async ({ playwright, baseURL }) => {
        await classic(playwright, baseURL!, async (page) => {
          const open = async (args: string | undefined) => {
            await gotoStory(page, story, args);
            await page.evaluate((value) => document.documentElement.setAttribute('dir', value), dir);
            await expect(page.locator('#storybook-root tbody tr').first()).toBeVisible();
          };
          await open(many);
          const full = await measure(page);
          expect(full.overflows).toBe(true);
          expect(full.room, 'the scrollbar takes room').toBeGreaterThan(0);
          if (few === undefined) {
            await page.getByRole('searchbox').fill('zzzz');
            await page.getByRole('searchbox').press('Enter');
            await expect(page.locator('#storybook-root [data-rop-state]')).toBeVisible();
          } else {
            await open(few);
          }
          const short = await measure(page);
          expect(short.overflows).toBe(false);
          expect(short.room).toBe(full.room);
          sameColumns(short.headers, full.headers);
        });
      });
    }
  }

  test('rows cleared by a search and back, in the same page: the header cells stay', async ({ playwright, baseURL }) => {
    await classic(playwright, baseURL!, async (page) => {
      await gotoStory(page, FREE);
      const full = await measure(page);
      const box = page.getByRole('searchbox', { name: 'Search' });
      await box.fill('zzzz');
      await box.press('Enter');
      await expect(page.locator('#storybook-root [data-rop-state]')).toBeVisible();
      const none = await measure(page);
      sameColumns(none.headers, full.headers);
      await box.fill('');
      await box.press('Enter');
      await expect(page.locator('#storybook-root [data-rop-state]')).toHaveCount(0);
      sameColumns((await measure(page)).headers, full.headers);
    });
  });

  for (const dir of ['ltr', 'rtl']) {
    test(`${dir}: the actions column and the end shade stay inside the room left by the scrollbar`, async ({ playwright, baseURL }) => {
      await classic(playwright, baseURL!, async (page) => {
        await page.setViewportSize({ width: 390, height: 700 });
        await gotoStory(page, ROW_ACTIONS);
        await page.evaluate((value) => document.documentElement.setAttribute('dir', value), dir);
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

  test('a report in the flow of the page keeps its whole width', async ({ playwright, baseURL }) => {
    await classic(playwright, baseURL!, async (page) => {
      for (const args of ['flow:!true;dataset:3', 'flow:!true;dataset:200']) {
        await gotoStory(page, FREE, args);
        await expect(page.locator('#storybook-root tbody tr').first()).toBeVisible();
        const flow = await measure(page);
        expect(flow.room, args).toBe(0);
        expect(flow.overflows, args).toBe(false);
      }
    });
  });
});

test('scrollbars that take no space: a bounded report keeps its whole width, with rows to scroll and without (#1120)', async ({ page }) => {
  for (const args of ['dataset:3', 'dataset:200']) {
    await gotoStory(page, FREE, args);
    await expect(page.locator('#storybook-root tbody tr').first()).toBeVisible();
    // Where the scrollbars of the engine do take space, the previous tests apply.
    const { room, bar } = await scroller(page).evaluate((el) => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;width:100px;height:100px;overflow-y:scroll';
      document.body.append(probe);
      const width = probe.offsetWidth - probe.clientWidth;
      probe.remove();
      return { room: (el as HTMLElement).offsetWidth - el.clientWidth, bar: width };
    });
    expect(room, args).toBe(bar);
  }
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
