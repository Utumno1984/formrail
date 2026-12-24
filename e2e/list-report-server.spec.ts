import { expect, test, type Page } from '@playwright/test';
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

// The same story with `manualPagination`: the server answers pages of 25 of its 60 records, and a `Pagination`
// under the report is driven by the hook's `pagination`.
test.describe('Floorplans/List Report: server-side data with manualPagination', () => {
  const pager = (page: Page) => page.getByRole('navigation', { name: 'Records pages' });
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
