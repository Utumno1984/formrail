import { expect, test, type Page, type Route } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #400, part 4: the cursor (keyset) recipe of "Server-side pagination, unknown total", and the Docs example against a
// public API. The public API is never called: its requests are answered here by `page.route`.
const STORY = 'floorplans-list-report--server-side-pagination-unknown-total';
const FIXTURE = `${STORY}-no-play`;
const LAST_PAGE = `${STORY}-last-page`;
// Page 2 and a sorted result answer after 1.5 s, the rest after 0.1 s.
const SLOW = `${STORY}-slow-page`;
const PUBLIC_API = 'floorplans-list-report--server-side-pagination-public-api';

const table = (page: Page, name = 'Records') => page.getByRole('table', { name });
const container = (page: Page, name = 'Records') => table(page, name).locator('xpath=..');
const answered = (page: Page, name = 'Records') => expect(container(page, name)).not.toHaveAttribute('aria-busy', 'true');
const pager = (page: Page, name = 'Records') => page.getByRole('navigation', { name: `Pagination ${name}` });
const codes = (page: Page) => table(page).locator('tbody tr:not([aria-hidden]) td:first-child');
const range = (page: Page) => page.locator('[data-rop-range]');
const map = (page: Page) => page.getByTestId('cursor-map');
const request = (page: Page) => page.getByTestId('server-query');
const code = (n: number) => `REC-${String(n).padStart(5, '0')}`;

async function go(page: Page, name: string, report = 'Records'): Promise<void> {
  await pager(page, report).getByRole('button', { name }).click();
  await answered(page, report);
}

async function open(page: Page): Promise<void> {
  await gotoStory(page, FIXTURE);
  await answered(page);
  await expect(codes(page)).toHaveCount(25);
}

test.describe('Floorplans/List Report: cursor pagination (unknown total)', () => {
  test('the play functions pass', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await expectPlayToPass(page, STORY, 'pageSize:10');
    await expectPlayToPass(page, LAST_PAGE);
  });

  test('Next and Previous ask for the page after its cursor; the map holds every page reached and the next one', async ({ page }) => {
    await open(page);
    await expect(request(page)).toHaveText('after=&limit=25');
    await expect(range(page)).toHaveText('1–25 of more than 25');
    await expect(map(page)).toHaveText('1 → start, 2 → rec-25');
    await go(page, 'Next page');
    await expect(request(page)).toHaveText('after=rec-25&limit=25');
    await expect(codes(page).first()).toHaveText(code(26));
    await go(page, 'Next page');
    await expect(request(page)).toHaveText('after=rec-50&limit=25');
    await expect(codes(page).first()).toHaveText(code(51));
    await expect(map(page)).toHaveText('1 → start, 2 → rec-25, 3 → rec-50, 4 → rec-75');
    await go(page, 'Previous page');
    await expect(request(page)).toHaveText('after=rec-25&limit=25');
    await expect(codes(page).first()).toHaveText(code(26));
    await expect(codes(page).last()).toHaveText(code(50));
    await expect(pager(page).getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-current', 'page');
    // Page 1 again: no cursor.
    await go(page, 'Previous page');
    await expect(request(page)).toHaveText('after=&limit=25');
    await expect(codes(page).first()).toHaveText(code(1));
    await expectNoA11yViolations(page);
  });

  test('a sort and a pill start a new map from page 1', async ({ page }) => {
    await open(page);
    await go(page, 'Next page');
    await go(page, 'Next page');
    await page.getByRole('button', { name: 'Amount' }).click();
    await answered(page);
    await expect(pager(page).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    await expect(request(page)).toHaveText('after=&limit=25');
    // Page 1 of the new order, and the cursor of its page 2: no cursor of the old order is left.
    const last = (await codes(page).last().textContent())?.replace(/^REC-0*/, 'rec-');
    await expect(map(page)).toHaveText(`1 → start, 2 → ${last}`);
    await go(page, 'Next page');
    await expect(request(page)).toHaveText(`after=${last}&limit=25`);
    await page.getByRole('radio', { name: 'Pending' }).click();
    await answered(page);
    await expect(request(page)).toHaveText('after=&limit=25');
    await expect(map(page)).toHaveText(/^1 → start, 2 → rec-\d+$/);
  });

  test('an error on a page keeps the control; Retry asks after the same cursor', async ({ page }) => {
    await open(page);
    await page.getByLabel('Fail requests').check();
    await go(page, 'Next page');
    await expect(table(page).getByText('Unable to load data')).toBeVisible();
    await expect(pager(page).getByRole('button', { name: 'Previous page' })).toBeEnabled();
    await page.getByLabel('Fail requests').uncheck();
    await table(page).getByRole('button', { name: 'Retry' }).click();
    await answered(page);
    await expect(request(page)).toHaveText('after=rec-25&limit=25');
    await expect(codes(page).first()).toHaveText(code(26));
  });

  test('Next before its cursor has arrived is ignored: twice in a row, after a sort, and on a failed page', async ({ page }) => {
    await gotoStory(page, SLOW);
    await answered(page);
    const next = pager(page).getByRole('button', { name: 'Next page' });
    const current = (n: number) => expect(pager(page).getByRole('button', { name: `Page ${n}` })).toHaveAttribute('aria-current', 'page');
    const failed = table(page).getByText('Unable to load data');

    await next.click();
    await next.click();
    await answered(page);
    await current(2);
    await expect(request(page)).toHaveText('after=rec-25&limit=25');
    await expect(codes(page).first()).toHaveText(code(26));
    await expect(next).toBeFocused();

    await page.getByRole('button', { name: 'Amount' }).click();
    await next.click();
    await answered(page);
    await current(1);
    await expect(request(page)).toHaveText('after=&limit=25');
    await expect(failed).toBeHidden();
    await expect(next).toBeFocused();

    await page.getByLabel('Fail requests').check();
    await go(page, 'Next page');
    await expect(failed).toBeVisible();
    await page.getByLabel('Fail requests').uncheck();
    await next.click();
    await current(2);
    await expect(next).toBeFocused();
    await table(page).getByRole('button', { name: 'Retry' }).click();
    await answered(page);
    await current(2);
    await expect(failed).toBeHidden();
    await expect(codes(page)).toHaveCount(25);
    await expect(request(page)).toHaveText(/^after=rec-\d+&limit=25$/);
  });

  test('the last page: the extra row did not come, Next is disabled and the range gives the total', async ({ page }) => {
    await gotoStory(page, LAST_PAGE);
    await expect(pager(page).getByRole('button', { name: 'Next page' })).toBeDisabled();
    await expect(codes(page)).toHaveCount(10);
    await expect(codes(page).last()).toHaveText(code(60));
    await expect(range(page)).toHaveText('51–60 of 60');
  });
});

interface ApiRequest {
  path: string;
  params: URLSearchParams;
}

/** Answers the public API's requests with made-up people (208 of them, or 23 for a search), and records them. */
async function fakeApi(page: Page, seen: ApiRequest[], fail: () => boolean): Promise<void> {
  await page.route('https://dummyjson.com/**', async (route: Route) => {
    const url = new URL(route.request().url());
    seen.push({ path: url.pathname, params: url.searchParams });
    if (fail()) return route.abort('internetdisconnected');
    const total = url.pathname.endsWith('/search') ? 23 : 208;
    const skip = Number(url.searchParams.get('skip'));
    const limit = Number(url.searchParams.get('limit'));
    const users = Array.from({ length: Math.max(0, Math.min(limit, total - skip)) }, (_, i) => ({
      id: skip + i + 1, firstName: `First ${skip + i + 1}`, lastName: 'Last', email: 'a@example.com', age: 20 + (i % 50),
    }));
    return route.fulfill({ json: { users, total, skip, limit }, headers: { 'access-control-allow-origin': '*' } });
  });
}

test.describe('Floorplans/List Report: server-side pagination against a public API', () => {
  test('no request before Connect; then offset, total, sort and search go to the API; a network error shows Retry', async ({ page }) => {
    const seen: ApiRequest[] = [];
    let failing = false;
    await fakeApi(page, seen, () => failing);
    await gotoStory(page, PUBLIC_API);
    await expect(page.getByRole('group', { name: 'Demo' })).toContainText('https://dummyjson.com/users');
    await expect(table(page, 'People').getByText('Not connected: press Connect to load the people')).toBeVisible();
    // Nothing is sent while the story only shows: wait past a first render and its effects.
    await page.waitForTimeout(500);
    expect(seen).toHaveLength(0);
    // A search before Connect still says why there is no row.
    await page.getByRole('searchbox', { name: 'Search' }).fill('phone');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(table(page, 'People').getByText('Not connected: press Connect to load the people')).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search' }).fill('');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    expect(seen).toHaveLength(0);

    await page.getByRole('button', { name: 'Connect' }).click();
    await answered(page, 'People');
    await expect(range(page)).toHaveText('1–25 of 208');
    expect(seen.at(-1)?.path).toBe('/users');
    expect(Object.fromEntries(seen.at(-1)?.params ?? [])).toMatchObject({ limit: '25', skip: '0' });
    await go(page, 'Next page', 'People');
    expect(Object.fromEntries(seen.at(-1)?.params ?? [])).toMatchObject({ limit: '25', skip: '25' });
    await page.getByRole('button', { name: 'Age', exact: true }).click();
    await answered(page, 'People');
    expect(Object.fromEntries(seen.at(-1)?.params ?? [])).toMatchObject({ skip: '0', sortBy: 'age', order: 'desc' });
    await page.getByRole('searchbox', { name: 'Search' }).fill('phone');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await answered(page, 'People');
    expect(seen.at(-1)?.path).toBe('/users/search');
    expect(Object.fromEntries(seen.at(-1)?.params ?? [])).toMatchObject({ q: 'phone', skip: '0', sortBy: 'age' });
    await expect(range(page)).toHaveText('1–23 of 23');

    failing = true;
    await page.getByRole('searchbox', { name: 'Search' }).fill('');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(table(page, 'People').getByText('Unable to load data')).toBeVisible();
    failing = false;
    const before = seen.length;
    await table(page, 'People').getByRole('button', { name: 'Retry' }).click();
    await answered(page, 'People');
    expect(seen.length).toBe(before + 1);
    expect(seen.at(-1)?.path).toBe('/users');
    await expect(range(page)).toHaveText('1–25 of 208');
  });
});
