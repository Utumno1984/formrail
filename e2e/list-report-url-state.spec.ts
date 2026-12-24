import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { resultCount } from './helpers/list-report';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

// useListReportUrlState, on the iframe of the story: the URL of the page IS the state.
const STORY = 'floorplans-list-report--url-state';
const FIXTURE = 'floorplans-list-report--url-state-no-play';

const pill = (page: Page, name: string): Locator => page.getByRole('radio', { name });
const search = (page: Page): Locator => page.getByRole('searchbox', { name: 'Search' });
const amount = (page: Page): Locator => page.getByRole('button', { name: 'Amount' });
const table = (page: Page): Locator => page.getByRole('table', { name: 'Records' });
const bodyRows = (page: Page): Locator => table(page).locator('tbody tr:not([aria-hidden])');
const own = async (page: Page, prefix = ''): Promise<Record<string, string | null>> => {
  const search = new URL(page.url()).searchParams;
  const key = (name: string) => (prefix ? `${prefix}.${name}` : name);
  return { filter: search.get(key('filter')), q: search.get(key('q')), sort: search.get(key('sort')) };
};
const historyLength = (page: Page): Promise<number> => page.evaluate(() => window.history.length);

const ALL = makeRecords(200);
// The search is case and accent insensitive and reads the code, name and owner columns.
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const matching = (term: string) => ALL.filter((r) => plain(`${r.code} ${r.name} ${r.ownerName}`).includes(term));
const PENDING_PLAN = matching('plan')
  .filter((r) => r.status === 'pending')
  .sort((a, b) => b.amountMinor - a.amountMinor);

/** Records the story's Actions events (the `fn()` callbacks), by name, from before the story renders. */
async function recordActions(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __actions: string[];
      __STORYBOOK_ADDONS_CHANNEL__?: { on: (e: string, cb: (p: { id?: string; data?: { name?: string } }) => void) => void };
    };
    w.__actions = [];
    let seen: Set<string> | undefined;
    const timer = setInterval(() => {
      if (!w.__STORYBOOK_ADDONS_CHANNEL__) return;
      clearInterval(timer);
      // Once, and each event once by id: with `page.clock` installed the polling interval above is a fake
      // timer, and the listener could otherwise be attached more than once (each event then counted N times).
      if (seen) return;
      seen = new Set();
      const ids = seen;
      w.__STORYBOOK_ADDONS_CHANNEL__.on('storybook/actions/action-event', (p) => {
        if (p.id !== undefined && ids.has(p.id)) return;
        if (p.id !== undefined) ids.add(p.id);
        w.__actions.push(p.data?.name ?? '?');
      });
    }, 1);
  });
  return () => page.evaluate(() => [...(window as unknown as { __actions: string[] }).__actions]);
}

test.describe('Floorplans/List Report: UrlState', () => {
  test('the play function passes (history replace, no prefix)', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await expect(pill(page, 'Pending')).toBeChecked();
  });

  test('the play function passes with history push and a prefix', async ({ page }) => {
    await expectPlayToPass(page, STORY, 'history:push;prefix:inv');
    expect(await own(page, 'inv')).toEqual({ filter: 'pending', q: 'plan', sort: 'amount.desc' });
    expect(await own(page)).toEqual({ filter: null, q: null, sort: null });
  });

  test('no axe violations', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await expectNoA11yViolations(page);
  });

  test('smoke: pill, search with Enter, two clicks on Amount; the URL holds the view, the history did not grow, a reload restores it', async ({
    page,
  }) => {
    await gotoStory(page, FIXTURE);
    const length = await historyLength(page);
    await pill(page, 'Pending').click();
    await search(page).fill('plan');
    await search(page).press('Enter');
    await amount(page).click();
    await amount(page).click();
    expect(new URL(page.url()).search).toContain('filter=pending&q=plan&sort=amount.desc');
    expect(await historyLength(page)).toBe(length);
    // The rest of the iframe URL (story id, view mode) is untouched.
    expect(new URL(page.url()).searchParams.get('id')).toBe('floorplans-list-report--url-state-no-play');

    await page.reload();
    await expect(pill(page, 'Pending')).toBeChecked();
    await expect(search(page)).toHaveValue('plan');
    await expect(page.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'descending');
    await expect(bodyRows(page)).toHaveCount(PENDING_PLAN.length);
    await expect(bodyRows(page).first()).toContainText(PENDING_PLAN[0]!.code);
    await expect(resultCount(page)).toHaveText(`${PENDING_PLAN.length} of 200`);
  });

  test('a hand-edited invalid URL shows the defaults, with no error and no rewrite', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
    });
    await page.goto(`/iframe.html?id=${FIXTURE}&viewMode=story&filter=xyz&sort=amount.sideways&q=`);
    await expect(pill(page, 'All')).toBeChecked();
    await expect(bodyRows(page)).toHaveCount(200);
    await expect(page.getByRole('columnheader', { name: 'Amount' })).not.toHaveAttribute('aria-sort');
    const search = new URL(page.url()).searchParams;
    expect(search.get('filter')).toBe('xyz');
    expect(search.get('sort')).toBe('amount.sideways');
    expect(errors.filter((e) => /formrail|useListReport|Warning|Error/i.test(e))).toEqual([]);
  });

  test('push: two pill changes, then Back selects the previous pill again with no onFilterChange', async ({ page }) => {
    const actions = await recordActions(page);
    await gotoStory(page, FIXTURE, 'history:push');
    const length = await historyLength(page);
    await pill(page, 'Pending').click();
    await pill(page, 'Active').click();
    expect(await historyLength(page)).toBe(length + 2);
    expect((await own(page)).filter).toBe('active');
    await expect.poll(actions).toEqual(['onFilterChange', 'onFilterChange']);

    await page.goBack();
    await expect(pill(page, 'Pending')).toBeChecked();
    expect((await own(page)).filter).toBe('pending');
    await expect(bodyRows(page)).toHaveCount(ALL.filter((r) => r.status === 'pending').length);
    await page.goBack();
    await expect(pill(page, 'All')).toBeChecked();
    expect((await own(page)).filter).toBeNull();
    await page.goForward();
    await expect(pill(page, 'Pending')).toBeChecked();
    // Navigation is not a gesture: still only the two clicks, and no entry was added or rewritten.
    expect(await actions()).toEqual(['onFilterChange', 'onFilterChange']);
    expect(await historyLength(page)).toBe(length + 2);
  });

  test('push: five typed characters committed by the delay add one entry; the draft never reaches the URL', async ({ page }) => {
    await page.clock.install();
    await gotoStory(page, FIXTURE, 'history:push');
    await page.evaluate(() => {
      const w = window as unknown as { __urls: string[] };
      w.__urls = [];
      for (const method of ['pushState', 'replaceState'] as const) {
        const original = window.history[method].bind(window.history);
        window.history[method] = (...args: Parameters<History['pushState']>) => {
          original(...args);
          w.__urls.push(window.location.search);
        };
      }
    });
    const length = await historyLength(page);
    // The page's clock stands still while typing, so the four keystrokes surely fall within the 300 ms
    // commit delay however loaded the machine is; then it runs past the delay.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await search(page).pressSequentially('plan');
    await expect(search(page)).toHaveValue('plan');
    expect(await page.evaluate(() => (window as unknown as { __urls: string[] }).__urls)).toEqual([]);
    await page.clock.runFor(1_000);
    await expect.poll(async () => (await own(page)).q).toBe('plan');
    const urls = await page.evaluate(() => (window as unknown as { __urls: string[] }).__urls);
    expect(urls).toHaveLength(1);
    expect(new URLSearchParams(urls[0]).get('q')).toBe('plan');
    expect(await historyLength(page)).toBe(length + 1);
  });

  test('Back that moves only the pill while the user is typing: no write and no onSearchQueryChange', async ({ page }) => {
    const actions = await recordActions(page);
    await page.clock.install();
    await gotoStory(page, FIXTURE, 'history:push');
    await pill(page, 'Pending').click();
    await pill(page, 'Active').click();
    expect(await actions()).toEqual(['onFilterChange', 'onFilterChange']);
    const length = await historyLength(page);
    await page.evaluate(() => {
      const w = window as unknown as { __writes: string[] };
      w.__writes = [];
      for (const method of ['pushState', 'replaceState'] as const) {
        const original = window.history[method].bind(window.history);
        window.history[method] = (...args: Parameters<History['pushState']>) => {
          w.__writes.push(method);
          original(...args);
        };
      }
    });
    // The page's clock stands still: Back surely arrives while the 300 ms commit of "pla" is pending.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await search(page).pressSequentially('pla');
    await page.goBack();
    await expect(pill(page, 'Pending')).toBeChecked();
    await page.clock.runFor(2_000); // well past the commit delay
    await page.clock.resume();
    expect(await page.evaluate(() => (window as unknown as { __writes: string[] }).__writes)).toEqual([]);
    expect(await own(page)).toEqual({ filter: 'pending', q: null, sort: null });
    await expect(search(page)).toHaveValue('pla');
    expect(await actions()).toEqual(['onFilterChange', 'onFilterChange']);
    expect(await historyLength(page)).toBe(length);
    // Forward is still there: the navigation was not cut by a write.
    await page.goForward();
    await expect(pill(page, 'Active')).toBeChecked();
    // The text is still the user's: Enter commits it now, as a gesture.
    await search(page).press('Enter');
    expect((await own(page)).q).toBe('pla');
  });

  test('Back that moves only the sort while the user is typing: no write and no onSearchQueryChange', async ({ page }) => {
    const actions = await recordActions(page);
    await page.clock.install();
    await gotoStory(page, FIXTURE, 'history:push');
    await amount(page).click(); // asc
    await amount(page).click(); // desc
    expect(await actions()).toEqual(['onSortChange', 'onSortChange']);
    const length = await historyLength(page);
    await page.evaluate(() => {
      const w = window as unknown as { __writes: string[] };
      w.__writes = [];
      for (const method of ['pushState', 'replaceState'] as const) {
        const original = window.history[method].bind(window.history);
        window.history[method] = (...args: Parameters<History['pushState']>) => {
          w.__writes.push(method);
          original(...args);
        };
      }
    });
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await search(page).pressSequentially('pla');
    await page.goBack();
    await expect(page.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'ascending');
    await page.clock.runFor(2_000);
    await page.clock.resume();
    expect(await page.evaluate(() => (window as unknown as { __writes: string[] }).__writes)).toEqual([]);
    expect((await own(page)).q).toBeNull();
    await expect(search(page)).toHaveValue('pla');
    expect(await actions()).toEqual(['onSortChange', 'onSortChange']);
    expect(await historyLength(page)).toBe(length);
    await page.goForward();
    await expect(page.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'descending');
  });

  test('Back while the user is typing: the field keeps the text, the table follows the URL, the pending commit is dropped', async ({
    page,
  }) => {
    const actions = await recordActions(page);
    await page.clock.install();
    await gotoStory(page, FIXTURE, 'history:push;searchCommitDelay:800');
    await search(page).fill('amber');
    await search(page).press('Enter');
    await search(page).fill('plan');
    await search(page).press('Enter');
    expect((await own(page)).q).toBe('plan');
    const length = await historyLength(page);
    // The page's clock stands still: Back surely arrives while the 800 ms commit of the draft is pending.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000);
    await search(page).press('Backspace'); // draft "pla", committed "plan"
    await page.goBack();
    await expect(search(page)).toHaveValue('pla');
    const amber = matching('amber').length;
    await expect(bodyRows(page)).toHaveCount(amber);
    await expect(resultCount(page)).toHaveText(`${amber} of 200`);
    await page.clock.runFor(2_000); // well past the commit delay
    await page.clock.resume();
    expect((await own(page)).q).toBe('amber');
    await expect(search(page)).toHaveValue('pla');
    expect(await historyLength(page)).toBe(length);
    expect(await actions()).toEqual(['onSearchQueryChange', 'onSearchQueryChange']);

    // Not typing (the field equals the committed value): Forward makes the field follow.
    await search(page).fill('amber');
    await page.goForward();
    await expect(search(page)).toHaveValue('plan');
    await expect(bodyRows(page)).toHaveCount(matching('plan').length);
    expect(await actions()).toEqual(['onSearchQueryChange', 'onSearchQueryChange']);
  });

  test.describe('page in the URL (server-side pages, ScrollRestoration fixture)', () => {
    const PAGED = 'floorplans-list-report--scroll-restoration-no-play';
    const PAGED_ARGS = 'paginated:!true;history:push;loadDelayMs:300';
    const pages = (page: Page): Locator => page.getByRole('navigation', { name: 'Pagination Records' });
    const pageButton = (page: Page, n: number): Locator => pages(page).getByRole('button', { name: `Page ${n}`, exact: true });
    const pageParam = (page: Page): string | null => new URL(page.url()).searchParams.get('page');
    const scroller = (page: Page): Locator => table(page).locator('..');
    const scrollTop = (page: Page): Promise<number> => scroller(page).evaluate((el) => el.scrollTop);

    test('back to page 3: Back from a record of page 3 shows page 3 at the same scroll; Back again shows page 1; no onPageChange', async ({
      page,
    }) => {
      const actions = await recordActions(page);
      await gotoStory(page, PAGED, PAGED_ARGS);
      await expect(bodyRows(page)).toHaveCount(25);
      await expect(bodyRows(page).first()).toContainText(ALL[0]!.code);
      const length = await historyLength(page);

      await pageButton(page, 3).click();
      await expect(pageButton(page, 3)).toHaveAttribute('aria-current', 'page');
      await expect(bodyRows(page).first()).toContainText(ALL[50]!.code);
      expect(pageParam(page)).toBe('3');
      expect(await historyLength(page)).toBe(length + 1);

      await scroller(page).evaluate((el) => void (el.scrollTop = 300));
      await expect.poll(() => scrollTop(page)).toBeGreaterThan(298);
      const saved = await scrollTop(page);
      await page.waitForTimeout(300); // the throttled save of the position
      // A record link already inside the scroller's viewport: a click must not scroll one into view.
      const links = page.getByRole('button', { name: /^REC-/ });
      const box = await scroller(page).boundingBox();
      const index = await links.evaluateAll(
        (els, area) =>
          els.findIndex((el) => {
            const r = el.getBoundingClientRect();
            return area !== null && r.top >= area.y + 60 && r.bottom <= area.y + area.height - 10;
          }),
        box,
      );
      expect(index).toBeGreaterThanOrEqual(0);
      await links.nth(index).click();
      await expect(page.getByText('Record detail')).toBeVisible();

      await page.goBack();
      await expect(pageButton(page, 3)).toHaveAttribute('aria-current', 'page');
      await expect(bodyRows(page).first()).toContainText(ALL[50]!.code);
      await expect.poll(async () => Math.abs((await scrollTop(page)) - saved)).toBeLessThanOrEqual(1);
      expect(pageParam(page)).toBe('3');

      await page.goBack();
      await expect(pageButton(page, 1)).toHaveAttribute('aria-current', 'page');
      await expect(bodyRows(page).first()).toContainText(ALL[0]!.code);
      expect(pageParam(page)).toBeNull();
      // Navigation is not a gesture: one onPageChange (the click on page 3), and no entry added or rewritten.
      expect(await actions()).toEqual(['onPageChange', 'onOpenDetail']);
      expect(await historyLength(page)).toBe(length + 2);
    });

    test('push: a sort on page 3 adds one entry with the sort and no page; Back returns to page 3', async ({ page }) => {
      await gotoStory(page, PAGED, PAGED_ARGS);
      await expect(bodyRows(page)).toHaveCount(25);
      await pageButton(page, 3).click();
      await expect(bodyRows(page).first()).toContainText(ALL[50]!.code);
      const length = await historyLength(page);
      await amount(page).click();
      await expect(pageButton(page, 1)).toHaveAttribute('aria-current', 'page');
      expect(await historyLength(page)).toBe(length + 1);
      expect(new URL(page.url()).searchParams.get('sort')).toBe('amount.asc');
      expect(pageParam(page)).toBeNull();

      await page.goBack();
      await expect(pageButton(page, 3)).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('columnheader', { name: 'Amount' })).not.toHaveAttribute('aria-sort');
      await expect(bodyRows(page).first()).toContainText(ALL[50]!.code);
    });
  });
});
