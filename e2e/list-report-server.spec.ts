import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

// `manualFiltering` / `manualSearch` / `manualSorting` against the simulated server of the story.
const STORY = 'floorplans-list-report--server-side-data';
const FIXTURE = 'floorplans-list-report--server-side-data-no-play';
// The default pill ("On hold") has no record on the server.
const EMPTY_DEFAULT = 'floorplans-list-report--server-side-data-empty-default-no-play';

const table = (page: Page) => page.getByRole('table', { name: 'Records' });
const container = (page: Page) => table(page).locator('xpath=..');
const codes = (page: Page) => table(page).locator('tbody tr:not([aria-hidden]) td:first-child');
const amount = (page: Page) => page.getByRole('button', { name: 'Amount' });
const header = (page: Page) => page.getByRole('columnheader', { name: 'Amount' });
const requests = (page: Page) => page.getByTestId('server-requests');
const answered = (page: Page) => expect(container(page)).not.toHaveAttribute('aria-busy', 'true');

async function open(page: Page): Promise<void> {
  await gotoStory(page, FIXTURE);
  await expect(codes(page)).toHaveCount(60);
}

test.describe('Floorplans/List Report: server-side data', () => {
  test('the play function passes', async ({ page }) => {
    await expectPlayToPass(page, STORY);
  });

  test('sort indicator follows the state, the rows follow the server', async ({ page }) => {
    await open(page);
    // Held long enough to look at the table between the gesture and the answer.
    await page.getByLabel('Server latency').selectOption('3000');
    const before = await codes(page).allTextContents();
    for (const direction of ['ascending', 'descending'] as const) {
      const shown = await codes(page).allTextContents();
      await amount(page).click();
      await expect(header(page)).toHaveAttribute('aria-sort', direction);
      await expect(container(page)).toHaveAttribute('aria-busy', 'true');
      expect(await codes(page).allTextContents()).toEqual(shown);
      await answered(page);
      expect(await codes(page).allTextContents()).not.toEqual(shown);
    }
    // Third click: no sort, the server's own order again.
    await amount(page).click();
    await expect(header(page)).not.toHaveAttribute('aria-sort');
    await answered(page);
    expect(await codes(page).allTextContents()).toEqual(before);
  });

  test('each gesture is one request and the rows are the answer', async ({ page }) => {
    await open(page);
    await page.getByLabel('Server latency').selectOption('200');
    await expect(requests(page)).toHaveText('Requests: 1');
    await amount(page).click();
    await expect(requests(page)).toHaveText('Requests: 2');
    await page.getByRole('radio', { name: 'Pending' }).click();
    await expect(requests(page)).toHaveText('Requests: 3');
    await page.getByRole('searchbox', { name: 'Search' }).fill('plan');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(requests(page)).toHaveText('Requests: 4');
    await answered(page);
    const rows = table(page).locator('tbody tr:not([aria-hidden])');
    expect(await rows.count()).toBeGreaterThan(0);
    for (const row of await rows.all()) await expect(row).toContainText('Pending');
    // The server's total is unknown: the count under the table is the number of results alone.
    await expect(page.locator('[data-rop-count]')).toHaveText(/^\d+ results?$/);
  });

  test('nothing matching on the server: "No results", and "Clear filters" brings the records back in one request', async ({ page }) => {
    await open(page);
    await page.getByLabel('Server latency').selectOption('200');
    await page.getByRole('searchbox', { name: 'Search' }).fill('zzz');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(table(page).getByText('No results for the current filters')).toBeVisible();
    await expect(table(page).getByText('No data')).toHaveCount(0);
    await expectNoA11yViolations(page);
    await expect(requests(page)).toHaveText('Requests: 2');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(codes(page)).toHaveCount(60);
    await expect(requests(page)).toHaveText('Requests: 3');
  });

  test.describe('"Clear filters" on a default pill the server has nothing for', () => {
    const clear = (page: Page) => page.getByRole('button', { name: 'Clear filters' });
    const noResults = (page: Page) => table(page).getByText('No results for the current filters');
    const pill = (page: Page, name: string) => page.getByRole('radio', { name });
    const query = (page: Page) => page.getByTestId('server-query');

    async function openEmpty(page: Page): Promise<void> {
      await gotoStory(page, EMPTY_DEFAULT);
      await page.getByLabel('Server latency').selectOption('200');
      await answered(page);
      await expect(noResults(page)).toBeVisible();
      await expect(pill(page, 'On hold')).toHaveAttribute('aria-checked', 'true');
    }

    test('goes to "All" in one request, then is gone', async ({ page }) => {
      await openEmpty(page);
      await expect(requests(page)).toHaveText('Requests: 1');
      await clear(page).click();
      await expect(pill(page, 'All')).toHaveAttribute('aria-checked', 'true');
      await expect(query(page)).toContainText('"filter":"all"');
      await expect(requests(page)).toHaveText('Requests: 2');
      await answered(page);
      await expect(codes(page)).not.toHaveCount(0);
      await expect(clear(page)).toHaveCount(0);
    });

    test('with a search, the first click clears the search and keeps the default pill, the second goes to "All"', async ({ page }) => {
      await openEmpty(page);
      const search = page.getByRole('searchbox', { name: 'Search' });
      await search.fill('zzz');
      await search.press('Enter');
      await expect(requests(page)).toHaveText('Requests: 2');
      await answered(page);
      await clear(page).click();
      await expect(search).toHaveValue('');
      await expect(pill(page, 'On hold')).toHaveAttribute('aria-checked', 'true');
      await expect(requests(page)).toHaveText('Requests: 3');
      await answered(page);
      // Still nothing on the default pill: the button is still there, and it still does something.
      await expect(noResults(page)).toBeVisible();
      await expect(clear(page)).toBeVisible();
      await clear(page).click();
      await expect(pill(page, 'All')).toHaveAttribute('aria-checked', 'true');
      await expect(requests(page)).toHaveText('Requests: 4');
      await answered(page);
      await expect(codes(page)).not.toHaveCount(0);
      await expect(clear(page)).toHaveCount(0);
    });
  });
});

// The same story with `manualPagination`: the server answers pages of 25 of its 60 records, and the report shows its
// pagination row under the table.
test.describe('Floorplans/List Report: server-side data with manualPagination', () => {
  const pager = (page: Page) => page.getByRole('navigation', { name: 'Pagination Records' });
  const next = (page: Page) => pager(page).getByRole('button', { name: 'Next page' });
  const pageButton = (page: Page, n: number) => pager(page).getByRole('button', { name: `Page ${n}` });
  const sentQuery = async (page: Page) => JSON.parse((await page.getByTestId('server-query').textContent()) ?? '{}');
  const requestCount = async (page: Page) => Number(/\d+/.exec((await requests(page).textContent()) ?? '')?.[0]);
  const pagerWidth = (page: Page) => pager(page).evaluate((el) => el.getBoundingClientRect().width);

  async function openPaged(page: Page, args = ''): Promise<void> {
    await gotoStory(page, FIXTURE, `manualPagination:!true${args}`);
    await page.getByLabel('Server latency').selectOption('200');
    await answered(page);
    await expect(codes(page)).toHaveCount(25);
  }

  test('a sort gesture on page 3 asks for page 1 in one request', async ({ page }) => {
    await openPaged(page);
    await pageButton(page, 3).click();
    await answered(page);
    await expect(codes(page)).toHaveCount(10);
    expect(await sentQuery(page)).toMatchObject({ page: 3, pageSize: 25, offset: 50 });
    const before = await requestCount(page);
    await amount(page).click();
    await expect(requests(page)).toHaveText(`Requests: ${before + 1}`);
    expect(await sentQuery(page)).toMatchObject({ page: 1, offset: 0, sort: { columnId: 'amount', direction: 'asc' } });
    await expect(pageButton(page, 1)).toHaveAttribute('aria-current', 'page');
    await answered(page);
    await expect(codes(page)).toHaveCount(25);
    // One gesture, one request: no second one for the page on its own.
    await expect(requests(page)).toHaveText(`Requests: ${before + 1}`);
  });

  test('unknown total: Next stays enabled and focused while a page loads, the last page keeps the compact form and its width', async ({ page }) => {
    await openPaged(page, ';rowCountKnown:!false');
    await page.getByLabel('Server latency').selectOption('1000');
    await expect(pager(page).getByRole('button')).toHaveCount(3);
    const reference = await pagerWidth(page);
    await next(page).focus();
    await page.keyboard.press('Enter');
    // Page 2 is loading: the previous rows stay, Next keeps its state and the focus.
    await expect(container(page)).toHaveAttribute('aria-busy', 'true');
    await expect(pageButton(page, 2)).toHaveAttribute('aria-current', 'page');
    await expect(next(page)).toBeEnabled();
    await expect(next(page)).toBeFocused();
    await answered(page);
    await expect(next(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await answered(page);
    await expect(codes(page)).toHaveCount(10);
    // The last page: nothing after it, the total still unknown, so Previous / current / Next as before.
    await expect(next(page)).toBeDisabled();
    await expect(pageButton(page, 3)).toBeFocused();
    await expect(pager(page).getByRole('button')).toHaveCount(3);
    expect(Math.abs((await pagerWidth(page)) - reference)).toBeLessThanOrEqual(0.5);
  });
});

// The pagination row of the floorplan (#400, part 4) against the simulated server of 1,000 records.
test.describe('Floorplans/List Report: pagination row', () => {
  const id = (name: string) => `floorplans-list-report--server-side-pagination${name}`;
  const pager = (page: Page) => page.getByRole('navigation', { name: 'Pagination Records' });
  const next = (page: Page) => pager(page).getByRole('button', { name: 'Next page' });
  const previous = (page: Page) => pager(page).getByRole('button', { name: 'Previous page' });
  const pageButton = (page: Page, n: number) => pager(page).getByRole('button', { name: `Page ${n}` });
  const row = (page: Page) => page.locator('[data-rop-pagination-row]');
  const range = (page: Page) => page.locator('[data-rop-range]');
  const live = (page: Page) => container(page).locator('xpath=following-sibling::div[@aria-live]');
  /** Every text the live region takes from now on, with how long the table had been busy (ms, on the page's clock). */
  const recordLive = async (page: Page) => {
    const log = await container(page).evaluateHandle((el) => {
      const region = el.nextElementSibling!;
      const changes: { text: string; busyFor: number }[] = [];
      let busySince = performance.now();
      new MutationObserver(() => {
        if (el.getAttribute('aria-busy') === 'true') busySince = performance.now();
      }).observe(el, { attributes: true, attributeFilter: ['aria-busy'] });
      new MutationObserver(() => changes.push({ text: region.textContent ?? '', busyFor: performance.now() - busySince })).observe(region, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      return changes;
    });
    return () => log.jsonValue();
  };
  const box = async (page: Page) => {
    const b = await row(page).boundingBox();
    expect(b).not.toBeNull();
    return b!;
  };
  /** The top of an element in the document (the page may scroll). */
  const docTop = (page: Page) => pager(page).evaluate((el) => el.getBoundingClientRect().top + window.scrollY);

  test('the play functions pass', async ({ page }) => {
    await expectPlayToPass(page, id(''));
    await expectPlayToPass(page, id(''), 'rowCountKnown:!false');
    await expectPlayToPass(page, 'floorplans-list-report--client-side-pagination');
  });

  for (const [width, height] of [[375, 667], [768, 1024], [1280, 800]] as const) {
    test(`pagination row footprint across states at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, id('-data'));
      await expect(range(page)).toHaveText('1–25 of 1,000');
      const reference = await box(page);
      for (const [state, ready] of [
        ['-loading', () => expect(container(page)).toHaveAttribute('aria-busy', 'true')],
        ['-empty', () => expect(table(page).getByText('No data')).toBeVisible()],
        ['-no-results-no-play', () => expect(table(page).getByText('No results for the current filters')).toBeVisible()],
        ['-error', () => expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()],
      ] as const) {
        await gotoStory(page, id(state));
        await ready();
        const b = await box(page);
        for (const key of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(b[key] - reference[key]), `${state} ${key}`).toBeLessThanOrEqual(1);
      }
    });
  }

  test('a single known page: the control is out of the accessibility tree, its space stays', async ({ page }) => {
    await gotoStory(page, id('-empty'));
    await expect(table(page).getByText('No data')).toBeVisible();
    await expect(pager(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Next page' })).toHaveCount(0);
    expect((await box(page)).height).toBeGreaterThan(30);
  });

  test('first load: the row is reserved, the controls disabled, the body a page tall', async ({ page }) => {
    await gotoStory(page, id('-loading'));
    await expect(container(page)).toHaveAttribute('aria-busy', 'true');
    await expect(row(page)).toBeVisible();
    for (const button of await pager(page).getByRole('button').all()) await expect(button).toBeDisabled();
    // `loadingRowCount` is `pageSize` in server mode.
    await expect(table(page).locator('tbody > tr')).toHaveCount(25);
  });

  for (const [name, fixture] of [['a bounded frame', '-short-no-play'], ['the flow of the page', '-flow-no-play']] as const) {
    test(`pagination does not move between pages, in ${name}`, async ({ page }) => {
      await gotoStory(page, id(fixture));
      await answered(page);
      await expect(range(page)).toHaveText('1–25 of 60');
      const reference = await docTop(page);
      const steps = [
        [next, '26–50 of 60'],
        [next, '51–60 of 60'],
        [previous, '26–50 of 60'],
        [previous, '1–25 of 60'],
      ] as const;
      for (const [button, text] of steps) {
        await button(page).click();
        await answered(page);
        await expect(range(page)).toHaveText(text);
        expect(Math.abs((await docTop(page)) - reference), text).toBeLessThanOrEqual(1);
      }
    });
  }

  test('previous page stays while loading', async ({ page }) => {
    await gotoStory(page, id('-no-play'));
    await answered(page);
    await expect(live(page)).toHaveText('1,000 results');
    await page.getByLabel('Server latency').selectOption('2000');
    const shown = await codes(page).allTextContents();
    const said = await recordLive(page);
    await next(page).click();
    await expect(container(page)).toHaveAttribute('aria-busy', 'true');
    await expect(pageButton(page, 2)).toHaveAttribute('aria-current', 'page');
    expect(await codes(page).allTextContents()).toEqual(shown);
    await expect(range(page)).toHaveText('1–25 of 1,000');
    await expect(next(page)).toBeEnabled();
    await expect(pageButton(page, 1)).toBeEnabled();
    await answered(page);
    await expect(range(page)).toHaveText('26–50 of 1,000');
    await expect(live(page)).toHaveText('Page 2 of 40');
    await expect(codes(page).first()).toHaveText('REC-00026');
    // Nothing at the gesture nor in the first second of the wait: "1,000 results" stays until the load is said, once.
    const changes = await said();
    expect(changes.map((c) => c.text)).toEqual(['Loading…', 'Page 2 of 40']);
    expect(changes[0]!.busyFor).toBeGreaterThanOrEqual(950);
  });

  test('a quick answer: nothing about the load, only the page', async ({ page }) => {
    await gotoStory(page, id('-short-no-play'));
    await answered(page);
    await expect(live(page)).toHaveText('60 results');
    const said = await recordLive(page);
    await next(page).click();
    await expect(range(page)).toHaveText('26–50 of 60');
    await expect(live(page)).toHaveText('Page 2 of 3');
    // Past the second a slow load is said after.
    await page.waitForTimeout(1200);
    expect((await said()).map((c) => c.text)).toEqual(['Page 2 of 3']);
  });

  test('a first load that lasts is announced once, after a second', async ({ page }) => {
    // Every text of the region from its insertion on, with how long the region had been there (ms, on the page's clock).
    await page.addInitScript(() => {
      const changes: { text: string; after: number }[] = [];
      (window as unknown as { __said: typeof changes }).__said = changes;
      let seen: Element | null = null;
      let mountedAt = 0;
      new MutationObserver((records) => {
        const region = document.querySelector('#storybook-root [aria-live="polite"]');
        if (!region) return;
        const inserted = region !== seen;
        if (inserted) mountedAt = performance.now();
        if (inserted || records.some((r) => region.contains(r.target))) {
          changes.push({ text: region.textContent ?? '', after: performance.now() - mountedAt });
        }
        seen = region;
      }).observe(document, { childList: true, characterData: true, subtree: true });
    });
    await gotoStory(page, id('-loading'));
    await expect(container(page)).toHaveAttribute('aria-busy', 'true');
    await expect(live(page)).toHaveText('Loading…');
    await page.waitForTimeout(1200);
    const changes = await page.evaluate(() => (window as unknown as { __said: { text: string; after: number }[] }).__said);
    expect(changes.map((c) => c.text)).toEqual(['', 'Loading…']);
    // A lower bound only: a slow machine says it later, never sooner.
    expect(changes[1]!.after).toBeGreaterThanOrEqual(950);
    await expect(page.locator('#storybook-root [aria-live]')).toHaveCount(1);
  });

  test('last request wins', async ({ page }) => {
    // Page 2 answers in 1.5 s, page 3 in 0.1 s; no request is cancelled.
    await gotoStory(page, id('-races-no-play'));
    await answered(page);
    await next(page).click();
    await expect(pageButton(page, 2)).toHaveAttribute('aria-current', 'page');
    await next(page).click();
    await expect(pageButton(page, 3)).toHaveAttribute('aria-current', 'page');
    await answered(page);
    await expect(codes(page).first()).toHaveText('REC-00051');
    // Past the moment the slow answer for page 2 comes back: still page 3.
    await page.waitForTimeout(2000);
    await expect(codes(page).first()).toHaveText('REC-00051');
    await expect(range(page)).toHaveText('51–75 of 1,000');
    await expect(live(page)).toHaveText('Page 3 of 40');
  });

  test('focus while paging', async ({ page }) => {
    await gotoStory(page, id('-short-no-play'));
    await answered(page);
    await next(page).focus();
    await page.keyboard.press('Enter');
    await answered(page);
    await expect(next(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await answered(page);
    // The last page: Next is disabled, the focus is on the current page.
    await expect(next(page)).toBeDisabled();
    await expect(pageButton(page, 3)).toBeFocused();
  });

  test('focus after an error and Retry is never on body', async ({ page }) => {
    await gotoStory(page, id('-no-play'));
    await answered(page);
    await page.getByLabel('Fail requests').check();
    await next(page).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect(next(page)).toBeFocused();
    await page.getByLabel('Fail requests').uncheck();
    await page.getByRole('button', { name: 'Retry' }).focus();
    await page.keyboard.press('Enter');
    await answered(page);
    await expect(codes(page).first()).toHaveText('REC-00026');
    expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement === null)).toBe(false);
  });

  test('scroll on page change: a bounded scroller goes back to the top when the rows arrive', async ({ page }) => {
    await gotoStory(page, id('-no-play'));
    await answered(page);
    await page.getByLabel('Server latency').selectOption('2000');
    await container(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
    const scrolled = await container(page).evaluate((el) => el.scrollTop);
    expect(scrolled).toBeGreaterThan(0);
    await next(page).click();
    await expect(container(page)).toHaveAttribute('aria-busy', 'true');
    expect(await container(page).evaluate((el) => el.scrollTop)).toBe(scrolled);
    await answered(page);
    await expect.poll(() => container(page).evaluate((el) => el.scrollTop)).toBe(0);
  });

  test('scroll on page change: in the flow of the page, the page does not scroll', async ({ page }) => {
    await gotoStory(page, id('-flow-no-play'));
    await answered(page);
    await next(page).scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    expect(before).toBeGreaterThan(0);
    await next(page).click();
    await answered(page);
    await expect(range(page)).toHaveText('26–50 of 60');
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });

  // The message of a table without rows, in a bounded frame: in the visible part of the scroller, at every width.
  for (const [width, height] of [[375, 667], [1280, 800]] as const) {
    /** The visible part of the scroller: under the sticky header, over the line at its foot. */
    const visiblePart = (page: Page) =>
      container(page).evaluate((el) => {
        const box = el.getBoundingClientRect();
        // The header cells are the sticky ones: the box of `thead` scrolls away with the rows.
        return { top: el.querySelector('thead th')!.getBoundingClientRect().bottom, bottom: box.top + el.clientTop + el.clientHeight };
      });
    const expectInView = async (page: Page, target: Locator, what: string) => {
      const view = await visiblePart(page);
      const b = (await target.boundingBox())!;
      expect(b.y, `${what}: under the header`).toBeGreaterThanOrEqual(view.top);
      expect(b.y + b.height, `${what}: over the foot`).toBeLessThanOrEqual(view.bottom);
    };
    const bodyHeight = (page: Page) => table(page).locator('tbody').evaluate((el) => el.getBoundingClientRect().height);
    const message = (page: Page, text: string) => table(page).getByText(text);
    const retry = (page: Page) => table(page).getByRole('button', { name: 'Retry' });

    test(`the message of each state is in view without scrolling, the body keeps its height, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, id('-data'));
      await expect(codes(page)).toHaveCount(25);
      const reference = await bodyHeight(page);
      const frame = await container(page).evaluate((el) => el.clientHeight);
      expect(frame, 'the frame is shorter than a page of rows').toBeLessThan(reference);
      await gotoStory(page, id('-loading'));
      await expect(container(page)).toHaveAttribute('aria-busy', 'true');
      expect(Math.abs((await bodyHeight(page)) - reference), 'loading').toBeLessThanOrEqual(1);
      for (const [state, text] of [
        ['-empty', 'No data'],
        ['-no-results-no-play', 'No results for the current filters'],
        ['-error', 'Unable to load data'],
      ] as const) {
        await gotoStory(page, id(state));
        await expect(message(page, text)).toBeVisible();
        expect(await container(page).evaluate((el) => el.scrollTop), state).toBe(0);
        await expectInView(page, message(page, text), state);
        if (state === '-error') await expectInView(page, retry(page), 'Retry');
        expect(Math.abs((await bodyHeight(page)) - reference), state).toBeLessThanOrEqual(1);
        // In the middle of the first 5 rows, where a table without pagination has it.
        const middle = await message(page, text).evaluate((el) => {
          const content = el.closest('td')!.firstElementChild!.getBoundingClientRect();
          return (content.top + content.bottom) / 2 - el.closest('td')!.getBoundingClientRect().top;
        });
        expect(Math.abs(middle - (reference / 25) * 2.5), `${state}: middle of the first 5 rows`).toBeLessThanOrEqual(1);
      }
    });

    test(`an error in a table scrolled down is in view: page change, sort, Retry, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, id('-no-play'));
      await answered(page);
      await page.getByLabel('Server latency').selectOption('100');
      const toBottom = async () => {
        await container(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
        expect(await container(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      };
      const expectError = async (what: string) => {
        await expect(retry(page)).toBeVisible();
        await expectInView(page, message(page, 'Unable to load data'), what);
        await expectInView(page, retry(page), `${what}, Retry`);
      };
      await toBottom();
      await page.getByLabel('Fail requests').check();
      await next(page).click();
      await expectError('page change');
      // Retry fails again: the button is still where the user has just pressed it.
      const sent = Number(/\d+/.exec((await requests(page).textContent()) ?? '')?.[0]);
      await retry(page).click();
      await expect(requests(page)).toHaveText(`Requests: ${sent + 1}`);
      await answered(page);
      await expectError('Retry');
      await page.getByLabel('Fail requests').uncheck();
      await retry(page).click();
      // The previous rows stay while the retry loads: wait for the answer, whose new rows take the scroller to the top.
      await answered(page);
      await expect(codes(page)).toHaveCount(25);
      await toBottom();
      await page.getByLabel('Fail requests').check();
      await amount(page).click();
      await expect(header(page)).toHaveAttribute('aria-sort', 'descending');
      await expectError('sort');
    });
  }

  // In the flow of the page nothing bounds the table: it is the page that scrolls to the message, only when one arrives.
  test.describe('in the flow of the page', () => {
    const FLOW = id('-flow-no-play');
    const retry = (page: Page) => table(page).getByRole('button', { name: 'Retry' });
    const scrollY = (page: Page) => page.evaluate(() => window.scrollY);
    /** Clicks without the scrolling Playwright does before a click, then scrolls the page (in the same task) to `then`. */
    const clickInPlace = (target: Locator, then?: number) =>
      target.evaluate((el: HTMLElement, y) => {
        el.click();
        if (y !== undefined) window.scrollTo(0, y);
      }, then);
    const expectOnScreen = async (page: Page, target: Locator, what: string) => {
      const b = (await target.boundingBox())!;
      expect(b.y, `${what}: top`).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height, `${what}: bottom`).toBeLessThanOrEqual(page.viewportSize()!.height);
    };
    /** The rows of page 1 are there, and every request fails from now on. */
    const openFailing = async (page: Page, width: number, args?: string, rows = 25) => {
      await page.setViewportSize({ width, height: 700 });
      await gotoStory(page, FLOW, args);
      await answered(page);
      await expect(codes(page)).toHaveCount(rows);
      await page.getByLabel('Fail requests').check();
    };
    /** Where the content of the message will be, in the document: the middle of the first 5 rows. */
    const messageMiddle = (page: Page) =>
      table(page).locator('tbody').evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.top + window.scrollY + (box.height / 25) * 2.5;
      });

    for (const width of [375, 1280]) {
      test(`an error after Next at the foot of the table is brought on screen, at ${width}px @engines`, async ({ page }) => {
        await openFailing(page, width);
        await next(page).scrollIntoViewIfNeeded();
        await container(page).evaluate((el) => (el.scrollLeft = 120));
        const sideways = await container(page).evaluate((el) => el.scrollLeft);
        const before = await scrollY(page);
        expect(before).toBeGreaterThan(300);
        await next(page).focus();
        await page.keyboard.press('Enter');
        await expect(retry(page)).toBeVisible();
        await expectOnScreen(page, table(page).getByText('Unable to load data'), 'message');
        await expectOnScreen(page, retry(page), 'Retry');
        expect(await scrollY(page)).toBeLessThan(before);
        // Only the page moved, up and down: not the focus, not the columns.
        await expect(next(page)).toBeFocused();
        expect(await container(page).evaluate((el) => el.scrollLeft)).toBe(sideways);
        // The page stays where the user scrolls it, whatever renders next.
        await page.evaluate((y) => window.scrollTo(0, y), before);
        await clickInPlace(page.getByLabel('Fail requests'));
        await expect(page.getByLabel('Fail requests')).not.toBeChecked();
        expect(await scrollY(page)).toBe(before);
      });

      test(`also after a short page, with Next in the middle of the screen, at ${width}px`, async ({ page }) => {
        await openFailing(page, width, 'pageSize:10', 10);
        const y = await next(page).evaluate((el) => {
          const box = el.getBoundingClientRect();
          return Math.round((box.top + box.bottom) / 2 + window.scrollY - window.innerHeight / 2);
        });
        await clickInPlace(next(page), y);
        await expect(retry(page)).toBeVisible();
        await expectOnScreen(page, table(page).getByText('Unable to load data'), 'message');
        await expectOnScreen(page, retry(page), 'Retry');
        expect(await scrollY(page)).toBeLessThan(y);
      });

      test(`"No results" arriving in a table scrolled down is brought on screen, at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 700 });
        await gotoStory(page, FLOW);
        await answered(page);
        await page.getByRole('searchbox', { name: 'Search' }).fill('nothing-matches');
        // The search is sent and the page scrolled in one task: before the answer.
        await page.getByRole('searchbox', { name: 'Search' }).evaluate((el) => {
          el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
          window.scrollTo(0, 800);
        });
        await expect(table(page).getByText('No results for the current filters')).toBeVisible();
        await expectOnScreen(page, table(page).getByText('No results for the current filters'), 'message');
        await expectOnScreen(page, table(page).getByRole('button', { name: 'Clear filters' }), 'Clear filters');
      });
    }

    test('the page does not move for a message already on screen, although the empty space around it is cut', async ({ page }) => {
      await openFailing(page, 1280);
      const y = await table(page).locator('tbody').evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY + 40));
      await clickInPlace(next(page), y);
      await expect(retry(page)).toBeVisible();
      await expectOnScreen(page, table(page).getByText('Unable to load data'), 'message');
      expect(await scrollY(page)).toBe(y);
    });

    test('the page does not move with the whole table off screen', async ({ page }) => {
      await openFailing(page, 1280);
      const under = await container(page).evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom + window.scrollY) + 1);
      await clickInPlace(next(page), under);
      await expect(retry(page)).toBeAttached();
      await expect(live(page)).toHaveText('Unable to load data');
      expect(await scrollY(page)).toBe(under);
    });

    test('the page does not move for the error of the first load, under the fold', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 240 });
      await gotoStory(page, id('-flow-error-no-play'));
      await expect(retry(page)).toBeAttached();
      expect((await container(page).boundingBox())!.y, 'a part of the table is on screen').toBeLessThan(240);
      expect((await retry(page).boundingBox())!.y, 'the message is not').toBeGreaterThan(200);
      expect(await scrollY(page)).toBe(0);
    });

    test('a message under the fold stops above the selection bar', async ({ page }) => {
      await openFailing(page, 1280, 'selectable:!true');
      await page.getByRole('checkbox', { name: 'Select REC-00001' }).check();
      const bar = page.locator('[data-rop-selection-bar]');
      await expect(bar).toBeVisible();
      // The message would be at the very bottom of the screen, under the bar.
      const middle = await messageMiddle(page);
      await page.setViewportSize({ width: 1280, height: Math.round(middle) + 30 });
      await clickInPlace(next(page), 0);
      await expect(retry(page)).toBeVisible();
      await expect(bar).toBeVisible();
      const b = (await retry(page).boundingBox())!;
      expect(b.y + b.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
    });
  });

  test('error on a page: the error replaces the rows, the control stays usable, Retry repeats the same query', async ({ page }) => {
    await gotoStory(page, id('-no-play'));
    await answered(page);
    await page.getByLabel('Server latency').selectOption('100');
    await page.getByLabel('Fail requests').check();
    await next(page).click();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
    // The error strip is the only row of the body: no record is left.
    await expect(table(page).getByText(/^REC-\d+$/)).toHaveCount(0);
    await expect(range(page)).toHaveText('\u00a0');
    await expect(previous(page)).toBeEnabled();
    await expect(pageButton(page, 3)).toBeEnabled();
    const query = await page.getByTestId('server-query').textContent();
    const sent = Number(/\d+/.exec((await requests(page).textContent()) ?? '')?.[0]);
    await page.getByLabel('Fail requests').uncheck();
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(requests(page)).toHaveText(`Requests: ${sent + 1}`);
    expect(await page.getByTestId('server-query').textContent()).toBe(query);
    await answered(page);
    await expect(codes(page).first()).toHaveText('REC-00026');
    await expect(range(page)).toHaveText('26–50 of 1,000');
  });

  test('320px: two lines, the control on one of them, nothing overflows', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, id('-data'));
    await expect(range(page)).toHaveText('1–25 of 1,000');
    const nav = (await pager(page).boundingBox())!;
    const buttons = await pager(page).getByRole('button').all();
    const tops = new Set(await Promise.all(buttons.map(async (b) => Math.round((await b.boundingBox())!.y))));
    expect(tops.size).toBe(1);
    const r = (await range(page).boundingBox())!;
    expect(nav.y).toBeGreaterThanOrEqual(r.y + r.height);
    expect(nav.x + nav.width).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });

  test('the form follows the width of the row: no sibling under 20rem, out of the accessibility tree too', async ({ page }) => {
    const labels = async () => Promise.all((await pager(page).getByRole('button').all()).map((b) => b.getAttribute('aria-label')));
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoStory(page, id('-data'));
    await expect(range(page)).toHaveText('1–25 of 1,000');
    expect(await labels()).toEqual(['Previous page', 'Page 1', 'Page 2', 'Page 3', 'Page 40', 'Next page']);
    // The slots of the wide form only are in the DOM but not displayed.
    const hidden = pager(page).locator('li', { has: page.getByRole('button', { name: 'Page 4', exact: true, includeHidden: true }) });
    expect(await hidden.evaluate((li) => getComputedStyle(li).display)).toBe('none');
    // Wider, without a reload: the same markup, the wide form.
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect.poll(labels).toEqual(['Previous page', 'Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5', 'Page 40', 'Next page']);
  });

  // The narrow form is chosen by a container query: the slots of the wide form only become `display: none` without a
  // render, and the browser's focus fixup would leave the focus on body (zoom 400%, a side panel, a rotation).
  test('the row narrowed under 20rem with the focus on a slot of the wide form only: the focus goes to the current page, never body @engines', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await gotoStory(page, id('-data'));
    await expect(range(page)).toHaveText('1–25 of 1,000');
    const four = pager(page).getByRole('button', { name: 'Page 4', exact: true });
    await four.focus();
    await expect(four).toBeFocused();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(four).toBeHidden();
    await expect(pager(page).getByRole('button', { name: 'Page 1', exact: true })).toBeFocused();
    // The keyboard goes on from there: Tab reaches the next displayed slot.
    await page.keyboard.press('Tab');
    await expect(pager(page).getByRole('button', { name: 'Page 2', exact: true })).toBeFocused();
  });

  test('a click outside the row, then the row narrowed: the focus is not pulled back into the control @engines', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await gotoStory(page, id('-data'));
    await expect(range(page)).toHaveText('1–25 of 1,000');
    const four = pager(page).getByRole('button', { name: 'Page 4', exact: true });
    await four.focus();
    // A click on text that takes no focus: the focus leaves the control (a blur with no related target), the button
    // is still displayed.
    await range(page).click();
    const frames = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const inPager = () => pager(page).evaluate((nav) => nav.contains(document.activeElement));
    await frames();
    expect(await inPager()).toBe(false);
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(four).toBeHidden();
    await frames();
    expect(await inPager()).toBe(false);
  });

  test('RTL: the range at the start (right), the control at the end (left), the arrows mirrored', async ({ page }) => {
    await gotoStory(page, id('-data'));
    await page.evaluate(() => document.documentElement.setAttribute('dir', 'rtl'));
    await expect(range(page)).toHaveText('1–25 of 1,000');
    const r = (await range(page).boundingBox())!;
    const nav = (await pager(page).boundingBox())!;
    expect(nav.x + nav.width).toBeLessThan(r.x);
    const prev = (await previous(page).boundingBox())!;
    const nxt = (await next(page).boundingBox())!;
    expect(nxt.x).toBeLessThan(prev.x);
  });
});

test.describe('Floorplans/List Report: selection across pages', () => {
  // 60 records in pages of 25, answered in 0.1 s; the client fixture is 10,000 records in the browser.
  const SERVER = 'floorplans-list-report--server-side-pagination-short-no-play';
  const CLIENT = 'floorplans-list-report--client-side-pagination-data';
  const pager = (page: Page) => page.getByRole('navigation', { name: 'Pagination Records' });
  const go = (page: Page, name: string) => pager(page).getByRole('button', { name }).click();
  const box = (page: Page, n: number) => page.getByRole('checkbox', { name: `Select REC-${String(n).padStart(5, '0')}` });
  const pageBox = (page: Page) => page.getByRole('checkbox', { name: 'Select all rows on this page' });
  const bar = (page: Page) => page.locator('[data-rop-selection-count]');
  const checkedOnPage = (page: Page) => table(page).locator('tbody td input[type="checkbox"]:checked');

  const modes: [string, string, (page: Page) => Promise<void>][] = [
    ['server-side', SERVER, answered],
    // Client-side the rows of a page are there at once.
    ['client-side', CLIENT, async () => {}],
  ];
  for (const [mode, story, arrived] of modes) {
    test(`${mode}: two rows on page 1, one on page 3, the bar says the other pages; page 1 keeps its rows`, async ({ page }) => {
      await gotoStory(page, story, 'selectable:!true');
      await arrived(page);
      await box(page, 1).check();
      await box(page, 2).check();
      await expect(bar(page)).toHaveText('2 selected');
      await go(page, 'Page 3');
      await arrived(page);
      await box(page, 51).check();
      await expect(bar(page)).toHaveText('3 selected (2 on other pages)');
      await expect(pageBox(page)).toHaveAttribute('aria-label', 'Select all rows on this page');
      await go(page, 'Page 1');
      await arrived(page);
      await expect(box(page, 1)).toBeChecked();
      await expect(box(page, 2)).toBeChecked();
      await expect(bar(page)).toHaveText('3 selected (1 on other pages)');
      await expectNoA11yViolations(page);
    });

    test(`${mode}: the header checkbox selects and clears only the current page`, async ({ page }) => {
      await gotoStory(page, story, 'selectable:!true');
      await arrived(page);
      await box(page, 1).check();
      await go(page, 'Next page');
      await arrived(page);
      await expect(pageBox(page)).not.toBeChecked();
      await pageBox(page).click();
      await expect(checkedOnPage(page)).toHaveCount(25);
      await expect(pageBox(page)).toBeChecked();
      await expect(bar(page)).toHaveText('26 selected (1 on other pages)');
      await pageBox(page).click();
      await expect(checkedOnPage(page)).toHaveCount(0);
      await expect(bar(page)).toHaveText('1 selected (1 on other pages)');
      await go(page, 'Previous page');
      await arrived(page);
      await expect(box(page, 1)).toBeChecked();
      // One of the 25 rows of the page: mixed.
      expect(await pageBox(page).evaluate((el) => (el as HTMLInputElement).indeterminate)).toBe(true);
    });
  }

  test('client-side at 375px: the page all selected, "Select all 10,000 results" selects every page', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await gotoStory(page, CLIENT, 'selectable:!true');
    const action = page.getByRole('button', { name: 'Select all 10,000 results' });
    await box(page, 1).check();
    // A part of the page: the action is not offered, out of the layout and of the tab order.
    await expect(action).toBeHidden();
    await pageBox(page).click();
    await expect(bar(page)).toHaveText('25 selected');
    await expect(action).toBeVisible();
    // The short text below 640px; the name stays the long one.
    await expect(action).toHaveText('Select all 10,000', { useInnerText: true });
    // On a line of its own under the count, inside the screen.
    const box375 = await action.boundingBox();
    expect(box375 && box375.x + box375.width).toBeLessThanOrEqual(375);
    await action.click();
    await expect(bar(page)).toHaveText('10,000 selected (9,975 on other pages)');
    await expect(action).toBeHidden();
    await expect(pageBox(page)).toBeFocused();
    await go(page, 'Next page');
    await expect(checkedOnPage(page)).toHaveCount(25);
    await expectNoA11yViolations(page);
  });

  // The count of the bar, measured: its whole text in its box (nothing cut, no ellipsis).
  const countFits = (page: Page) =>
    bar(page).evaluate((el) => ({ text: el.textContent, scroll: el.scrollWidth, client: el.clientWidth }));
  const rect = async (l: ReturnType<Page['locator']>) => {
    const b = await l.boundingBox();
    if (!b) throw new Error('no box');
    return b;
  };
  const selectionGroup = (page: Page) => page.getByRole('group', { name: 'Selection Records' });
  const live = (page: Page) => page.locator('[aria-live="polite"]');

  for (const width of [320, 375, 768]) {
    test(`client-side at ${width}px: the whole count is readable, the action not offered, offered and after it; nothing above the bar moves`, async ({ page }) => {
      await page.setViewportSize({ width, height: 740 });
      await gotoStory(page, CLIENT, 'selectable:!true');
      const action = page.getByRole('button', { name: 'Select all 10,000 results' });
      await box(page, 1).check();
      await box(page, 2).check();
      await go(page, 'Next page');
      await box(page, 26).check();
      // Not offered: no room taken from the count.
      await expect(bar(page)).toHaveText('3 selected (2 on other pages)');
      await expect(action).toBeHidden();
      const fits1 = await countFits(page);
      expect(fits1.scroll, JSON.stringify(fits1)).toBeLessThanOrEqual(fits1.client);
      const barRest = await rect(selectionGroup(page));
      const tableTop = (await rect(table(page))).y;
      const headerBox = await rect(pageBox(page));
      const pagerRest = await rect(pager(page));
      // Offered.
      await pageBox(page).click();
      await expect(bar(page)).toHaveText('27 selected (2 on other pages)');
      await expect(action).toBeVisible();
      const fits2 = await countFits(page);
      expect(fits2.scroll, JSON.stringify(fits2)).toBeLessThanOrEqual(fits2.client);
      const count = await rect(bar(page));
      const offered = await rect(action);
      const barOffered = await rect(selectionGroup(page));
      expect(offered.x).toBeGreaterThanOrEqual(0);
      expect(offered.x + offered.width).toBeLessThanOrEqual(width);
      expect(offered.y + offered.height).toBeLessThanOrEqual(barOffered.y + barOffered.height);
      // A line of its own, under the count, at every width. The story has a bounded height: the bar takes the line from the
      // table, as it takes its room when it comes; the pagination row under it stays.
      expect(offered.y).toBeGreaterThanOrEqual(count.y + count.height);
      expect(barOffered.height).toBeGreaterThanOrEqual(barRest.height + offered.height);
      expect(Math.abs(barOffered.y + barOffered.height - (barRest.y + barRest.height))).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await rect(pager(page))).y - pagerRest.y)).toBeLessThanOrEqual(0.5);
      await expect(action).toHaveText(width < 640 ? 'Select all 10,000' : 'Select all 10,000 results', { useInnerText: true });
      // Nothing above the bar moved: the table and the checkbox just clicked.
      expect(Math.abs((await rect(table(page))).y - tableTop)).toBeLessThanOrEqual(0.5);
      const headerAfter = await rect(pageBox(page));
      expect(Math.abs(headerAfter.y - headerBox.y)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(headerAfter.x - headerBox.x)).toBeLessThanOrEqual(0.5);
      // After it: the action goes, the bar is back to its one line. Before it the region says the page that came.
      await expect(live(page)).toHaveText('Page 2 of 400');
      await action.click();
      await expect(bar(page)).toHaveText('10,000 selected (9,975 on other pages)');
      await expect(action).toBeHidden();
      await expect(pageBox(page)).toBeFocused();
      const fits3 = await countFits(page);
      expect(fits3.scroll, JSON.stringify(fits3)).toBeLessThanOrEqual(fits3.client);
      // The line of the action is gone. Alone on its line the count wraps rather than being cut (at 320px this one is
      // wider than the line): the bar is as tall as that, taken from the table again; below it nothing moved.
      const barAfter = await rect(selectionGroup(page));
      const countAfter = await rect(bar(page));
      expect(Math.abs(barAfter.height - Math.max(barRest.height, countAfter.height + 16))).toBeLessThanOrEqual(1);
      expect(Math.abs(barAfter.y + barAfter.height - (barRest.y + barRest.height))).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await rect(pager(page))).y - pagerRest.y)).toBeLessThanOrEqual(0.5);
      expect(Math.abs((await rect(table(page))).y - tableTop)).toBeLessThanOrEqual(0.5);
      // The checkbox that gets the focus was already checked: the live region of the table says the new count.
      await expect(live(page)).toHaveText('10,000 selected (9,975 on other pages)');
      await expect(page.locator('[aria-live]')).toHaveCount(1);
    });
  }

  test('client-side at 375px: the row that completes the page stays in view when the action takes its line', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await gotoStory(page, CLIENT, 'selectable:!true');
    for (let n = 1; n <= 24; n += 1) await box(page, n).check();
    const last = box(page, 25);
    const row = last.locator('xpath=ancestor::tr');
    // The last row of the page at the bottom of the table's scroll area, just above the bar.
    const scrolled = await last.evaluate((el) => {
      const tr = el.closest('tr')!;
      let area: HTMLElement | null = tr.parentElement;
      while (area && !(area.scrollHeight > area.clientHeight && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
      if (!area) return false;
      area.scrollTop += tr.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom;
      return true;
    });
    expect(scrolled).toBe(true);
    const barTop = async () => (await rect(selectionGroup(page))).y;
    const before = await rect(row);
    expect(before.y + before.height).toBeLessThanOrEqual((await barTop()) + 1);
    // Within the line the action will take: it would go under the bar if nothing scrolled.
    expect(before.y + before.height).toBeGreaterThan((await barTop()) - 30);
    await last.check();
    await expect(page.getByRole('button', { name: 'Select all 10,000 results' })).toBeVisible();
    const after = await rect(row);
    // Wholly above the grown bar.
    expect(after.y + after.height).toBeLessThanOrEqual((await barTop()) + 1);
    await expect(last).toBeChecked();
  });

  // With actions of the consumer, which no public story has together with client-side pagination.
  const FIXTURE_BAR = 'internal-selectionbarfixture--paginated';
  const selectAll = (page: Page) => page.getByRole('button', { name: 'Select all 10,000 results' });
  const inBar = (page: Page, name: string) => selectionGroup(page).getByRole('button', { name, exact: true });
  const focusedName = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '');

  for (const width of [320, 375, 1280]) {
    for (const actions of ['one', 'two', 'items'] as const) {
      test(`client-side at ${width}px with actions (${actions}): the count is whole, the actions keep their place in the bar, Tab follows the eye @engines`, async ({ page, browserName }) => {
        await page.setViewportSize({ width, height: 740 });
        await gotoStory(page, FIXTURE_BAR, `actions:${actions}`);
        const names = actions === 'one' ? ['Approve'] : ['Approve', 'Export'];
        /** The place of each action from the top left corner of the bar. */
        const places = async () => {
          const origin = await rect(selectionGroup(page));
          return Promise.all(names.map(async (name) => {
            const b = await rect(inBar(page, name));
            return { x: Math.round(b.x - origin.x), y: Math.round(b.y - origin.y), right: b.x + b.width };
          }));
        };
        const whole = async () => {
          const fits = await countFits(page);
          expect(fits.scroll, JSON.stringify(fits)).toBeLessThanOrEqual(fits.client);
        };
        await box(page, 1).check();
        await go(page, 'Next page');
        await box(page, 26).check();
        await expect(bar(page)).toHaveText('2 selected (1 on other pages)');
        await expect(selectAll(page)).toBeHidden();
        await whole();
        const atRest = await places();
        const count = await rect(bar(page));
        for (const [n, name] of names.entries()) {
          const b = await rect(inBar(page, name));
          expect(b.x + b.width).toBeLessThanOrEqual(width);
          // Below 640px on the line under the count, from 640px next to it.
          if (width < 640) expect(b.y).toBeGreaterThanOrEqual(count.y + count.height);
          else expect(Math.abs(b.y + b.height / 2 - (count.y + count.height / 2))).toBeLessThanOrEqual(2);
          // At the end of the bar.
          const barBox = await rect(selectionGroup(page));
          if (n === names.length - 1) expect(barBox.x + barBox.width - atRest[n]!.right).toBeLessThanOrEqual(10);
        }
        // Offered: its line is under everything, and nothing else moved in the bar.
        await pageBox(page).click();
        await expect(selectAll(page)).toBeVisible();
        await expect(bar(page)).toHaveText('26 selected (1 on other pages)');
        await whole();
        expect(await places()).toEqual(atRest);
        const line = await rect(selectAll(page));
        for (const name of names) {
          const b = await rect(inBar(page, name));
          expect(line.y).toBeGreaterThanOrEqual(b.y + b.height);
        }
        // Tab: Clear, the actions (a toolbar is one stop), then the line. WebKit reaches buttons with Alt+Tab.
        const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
        await inBar(page, 'Clear selection').focus();
        const visited: string[] = [];
        for (let n = actions === 'two' ? 3 : 2; n > 0; n -= 1) {
          await page.keyboard.press(tab);
          visited.push(await focusedName(page));
        }
        expect(visited).toEqual([...(actions === 'two' ? names : ['Approve']), 'Select all 10,000 results']);
        // After it: the widest count.
        await selectAll(page).click();
        await expect(selectAll(page)).toBeHidden();
        await expect(bar(page)).toHaveText('10,000 selected (9,975 on other pages)');
        await whole();
        if (width !== 320) expect(await places()).toEqual(atRest);
        else {
          // The count is on two lines: the actions are still at the end of the line under it.
          expect((await places()).map((p) => p.x)).toEqual(atRest.map((p) => p.x));
          const after = await rect(bar(page));
          expect((await rect(inBar(page, 'Approve'))).y).toBeGreaterThanOrEqual(after.y + after.height);
        }
        await expect(page.locator('[data-rop-bulk-actions="true"]')).toHaveCount(1);
      });
    }

    test(`client-side at ${width}px in the flow of the page: the bar grows downwards, the actions do not move at all @engines`, async ({ page }) => {
      // Tall enough for the whole report: the bar is not stuck to the bottom of the screen.
      await page.setViewportSize({ width, height: 1200 });
      await gotoStory(page, FIXTURE_BAR, 'layout:flow');
      await box(page, 1).check();
      const before = [await rect(inBar(page, 'Approve')), await rect(inBar(page, 'Export'))];
      await pageBox(page).click();
      await expect(selectAll(page)).toBeVisible();
      expect([await rect(inBar(page, 'Approve')), await rect(inBar(page, 'Export'))]).toEqual(before);
    });
  }

  for (const width of [320, 375, 1280]) {
    for (const [how, focuses] of [['a click', true], ['a click that gives no focus', false]] as const) {
      test(`client-side at ${width}px: the row that completes the page stays in view when the action takes its line (${how}) @engines`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        await gotoStory(page, FIXTURE_BAR);
        await pageBox(page).click();
        const last = box(page, 25);
        const row = last.locator('xpath=ancestor::tr');
        // Every row but the last.
        await last.uncheck();
        await expect(bar(page)).toHaveText('24 selected');
        // The last row of the page at the bottom of the table's scroll area, just above the bar.
        const scrolled = await last.evaluate((el) => {
          const tr = el.closest('tr')!;
          let area: HTMLElement | null = tr.parentElement;
          while (area && !(area.scrollHeight > area.clientHeight && /auto|scroll/.test(getComputedStyle(area).overflowY))) area = area.parentElement;
          if (!area) return false;
          area.scrollTop += tr.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom;
          return true;
        });
        expect(scrolled).toBe(true);
        const barTop = async () => (await rect(selectionGroup(page))).y;
        const before = await rect(row);
        expect(before.y + before.height).toBeLessThanOrEqual((await barTop()) + 1.5);
        // Within the line the action will take: it would go under the bar if nothing scrolled.
        expect(before.y + before.height).toBeGreaterThan((await barTop()) - 30);
        if (focuses) await last.check();
        else
          await last.evaluate((el) => {
            (document.activeElement as HTMLElement | null)?.blur();
            (el as HTMLInputElement).click();
          });
        await expect(selectAll(page)).toBeVisible();
        const after = await rect(row);
        // Wholly above the grown bar.
        expect(after.y + after.height).toBeLessThanOrEqual((await barTop()) + 1.5);
        await expect(last).toBeChecked();
      });
    }
  }

  test('client-side: a parent that stores the selection later: the new count is said when it comes @engines', async ({ page }) => {
    await gotoStory(page, FIXTURE_BAR, 'store:later');
    await pageBox(page).click();
    await expect(bar(page)).toHaveText('25 selected');
    await selectAll(page).click();
    await expect(live(page)).toHaveText('');
    await expect(bar(page)).toHaveText('10,000 selected (9,975 on other pages)');
    await expect(live(page)).toHaveText('10,000 selected (9,975 on other pages)');
  });

  test('server-side at 375px: no "Select all" action, the ids of the other pages are not known', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await gotoStory(page, SERVER, 'selectable:!true');
    await answered(page);
    await pageBox(page).click();
    await expect(bar(page)).toHaveText('25 selected');
    await expect(page.locator('[data-rop-select-all-results]')).toHaveCount(0);
  });
});
