import { expect, test, type Locator, type Page } from '@playwright/test';
import { makeRecords } from '../packages/core/src/internal/demo-data';
import { pickPill } from './helpers/list-report';
import { expectPlayToPass, gotoStory } from './helpers/story';

// #1174: a server-side list whose records open as a page of their own, and come back to the same page, row and focus.
const STORY = 'floorplans-list-report--server-side-pagination-with-record-page';
const FIXTURE = `${STORY}-no-play`;
const QUICK = 'latencyMs:100';
/** Never elapses by itself during a test: `page.clock` answers it. */
const SLOW = 'latencyMs:60000';

const ALL = makeRecords(1_000);
const R120 = ALL[119]!.code;

const table = (page: Page): Locator => page.getByRole('table', { name: 'Records' });
const scroller = (page: Page): Locator => table(page).locator('..');
const scrollTop = (page: Page): Promise<number> => scroller(page).evaluate((el) => el.scrollTop);
const pages = (page: Page): Locator => page.getByRole('navigation', { name: 'Pagination Records' });
const pageButton = (page: Page, n: number): Locator => pages(page).getByRole('button', { name: `Page ${n}`, exact: true });
const link = (page: Page, code = R120): Locator => page.getByRole('link', { name: code, exact: true });
const recordTitle = (page: Page, code = R120): Locator => page.getByRole('heading', { name: `Record ${code}` });
const backToList = (page: Page): Locator => page.getByRole('button', { name: 'Back to list' });
const loaded = (page: Page) => expect(scroller(page)).not.toHaveAttribute('aria-busy');
const loading = (page: Page) => expect(scroller(page)).toHaveAttribute('aria-busy', 'true');
/** The scroll position has been written (the save is throttled). */
const stored = (page: Page, top: number) =>
  expect
    .poll(() => page.evaluate(() => Object.entries(sessionStorage).find(([k]) => k.startsWith('rop:list-report-scroll:paged#'))?.[1] ?? ''))
    .toContain(`"top":${top}`);

/** Puts the link in the middle of the table and returns the scroll position, once it is stored. */
async function rest(page: Page, target: Locator = link(page)): Promise<number> {
  await target.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const top = await scrollTop(page);
  expect(top).toBeGreaterThan(0);
  await stored(page, top);
  return top;
}

/** Page 5, record 120 opened from the middle of the table; returns the list's scroll position. */
async function openRecord120(page: Page): Promise<number> {
  await pageButton(page, 5).click();
  await loaded(page);
  const top = await rest(page);
  await link(page).click();
  await expect(recordTitle(page)).toBeFocused();
  return top;
}

/** A slow list (`page.clock`): the first answer, then record 120 opened, then back; the list is loading. */
async function returnToSlowList(page: Page): Promise<number> {
  await page.clock.install();
  await gotoStory(page, FIXTURE, SLOW);
  await expect(table(page)).toBeVisible();
  await page.clock.runFor(60_000);
  await loaded(page);
  await pageButton(page, 5).click();
  await page.clock.runFor(60_000);
  await loaded(page);
  const top = await rest(page);
  await link(page).click();
  await expect(recordTitle(page)).toBeFocused();
  await backToList(page).click();
  await loading(page);
  return top;
}

async function expectBack(page: Page, top: number, code = R120): Promise<void> {
  await loaded(page);
  await expect(link(page, code)).toBeFocused();
  await expect.poll(async () => Math.abs((await scrollTop(page)) - top)).toBeLessThanOrEqual(1);
}

test.describe('Floorplans/List Report: server-side pagination with a record page', () => {
  test('the play function passes: page 5, record 120, "Back to list"', async ({ page }) => {
    await expectPlayToPass(page, STORY);
  });

  for (const way of ['"Back to list"', "the browser's Back"]) {
    test(`page 5, record 120 and ${way}: same page, scroll and focused link @engines`, async ({ page }) => {
      await gotoStory(page, FIXTURE, QUICK);
      const top = await openRecord120(page);
      await expect(page.getByText(ALL[119]!.name)).toBeVisible();
      if (way === '"Back to list"') await backToList(page).click();
      else await page.goBack();
      await expectBack(page, top);
      await expect(pageButton(page, 5)).toHaveAttribute('aria-current', 'page');
      await expect(table(page).locator('tbody tr').first()).toContainText(ALL[100]!.code);
    });
  }

  test('a double click on "Back to list" goes back one entry only, and again after Forward @engines', async ({ page }) => {
    await gotoStory(page, FIXTURE, QUICK);
    const top = await openRecord120(page);
    // Two clicks in the same task: nothing that the list shows can take the second one.
    await backToList(page).evaluate((b: HTMLElement) => {
      b.click();
      b.click();
    });
    await expectBack(page, top);
    await expect(pageButton(page, 5)).toHaveAttribute('aria-current', 'page');
    // "Back to list" went back in the history, so Forward opens the record again; and it can go back again.
    await page.goForward();
    await expect(recordTitle(page)).toBeVisible();
    await backToList(page).click();
    await expectBack(page, top);
  });

  test('the pill, the search and the sort are kept with the page', async ({ page }) => {
    const found = ALL.filter((r) => r.status === 'pending' && `${r.code} ${r.name} ${r.ownerName}`.toLowerCase().includes('a'))
      .sort((a, b) => b.amountMinor - a.amountMinor || a.id.localeCompare(b.id));
    const target = found[25 + 19]!.code;
    await gotoStory(page, FIXTURE, QUICK);
    await loaded(page);
    // A search that leaves the same rows: the `href` of a link still takes it.
    await page.getByRole('searchbox', { name: 'Search' }).fill('REC');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await expect(link(page, ALL[0]!.code)).toHaveAttribute('href', /[?&]paged\.q=REC(&|$)/);
    await pickPill(page, 'Pending');
    await page.getByRole('searchbox', { name: 'Search' }).fill('a');
    await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
    await page.getByRole('button', { name: 'Amount' }).click();
    await loaded(page);
    await pageButton(page, 2).click();
    await expect(link(page, target)).toBeAttached();
    await loaded(page);
    const top = await rest(page, link(page, target));
    // Ctrl/Cmd+click is the browser's: the record opens in a new tab and the list stays.
    const [tab] = await Promise.all([page.context().waitForEvent('page'), link(page, target).click({ modifiers: ['ControlOrMeta'] })]);
    await tab.close();
    await expect(table(page)).toBeVisible();
    await expect(recordTitle(page, target)).toHaveCount(0);
    await link(page, target).click();
    await expect(recordTitle(page, target)).toBeVisible();
    await backToList(page).click();
    await expectBack(page, top, target);
    await expect(pageButton(page, 2)).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('radio', { name: 'Pending' })).toBeChecked();
    await expect(page.getByRole('searchbox', { name: 'Search' })).toHaveValue('a');
    await expect(page.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute('aria-sort', 'descending');
    const params = new URL(page.url()).searchParams;
    expect([params.get('paged.filter'), params.get('paged.q'), params.get('paged.sort'), params.get('paged.page')]).toEqual([
      'pending', 'a', 'amount.desc', '2',
    ]);
  });

  test('a slow answer on return: loading first, then the position and the focus', async ({ page }) => {
    const top = await returnToSlowList(page);
    expect(await scrollTop(page)).toBe(0);
    await expect(page.locator('body')).toBeFocused();
    await page.clock.runFor(60_000);
    await expectBack(page, top);
  });

  test('the focus moved before the data arrives: nothing is moved', async ({ page }) => {
    await returnToSlowList(page);
    const search = page.getByRole('searchbox', { name: 'Search' });
    // Focused and left again: the move alone is a gesture, not only where the focus is when the rows arrive.
    await search.focus();
    await search.blur();
    await page.clock.runFor(60_000);
    await loaded(page);
    await page.clock.runFor(1_000);
    expect(await scrollTop(page)).toBe(0);
    await expect(page.locator('body')).toBeFocused();
  });

  test('the focus moved after the rows arrived, before it is given back: it stays where the user put it', async ({ page }) => {
    await returnToSlowList(page);
    // The clock stands still: the rows arrive and are painted, the frames that give the focus back do not run yet.
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1_000));
    await page.clock.runFor(60_000);
    await loaded(page);
    const search = page.getByRole('searchbox', { name: 'Search' });
    await search.focus();
    await page.clock.runFor(1_000);
    await expect(search).toBeFocused();
  });

  test('a scroll before the data arrives: nothing is moved', async ({ page }) => {
    await returnToSlowList(page);
    await scroller(page).evaluate((el) => new Promise<void>((done) => {
      el.addEventListener('scroll', () => done(), { once: true });
      el.scrollTop = 40;
    }));
    await page.clock.runFor(60_000);
    await loaded(page);
    await page.clock.runFor(1_000);
    expect(await scrollTop(page)).toBe(40);
    await expect(page.locator('body')).toBeFocused();
  });

  test('the record page reloaded, then "Back to list": the list on page 5', async ({ page }) => {
    await gotoStory(page, FIXTURE, QUICK);
    await openRecord120(page);
    await page.reload();
    await expect(recordTitle(page)).toBeVisible();
    await backToList(page).click();
    await expect(link(page)).toBeAttached();
    await expect(pageButton(page, 5)).toHaveAttribute('aria-current', 'page');
  });

  test('a record page opened by its address has no history to go back to: "Back to list" shows the list', async ({ page }) => {
    await gotoStory(page, FIXTURE, QUICK);
    const url = new URL(page.url());
    url.searchParams.set('paged.page', '5');
    url.searchParams.set('paged.record', 'rec-120');
    await page.goto(url.toString());
    await expect(recordTitle(page)).toBeVisible();
    await backToList(page).click();
    await expect(link(page)).toBeAttached();
    await expect(pageButton(page, 5)).toHaveAttribute('aria-current', 'page');
    expect(new URL(page.url()).searchParams.get('paged.record')).toBeNull();
    // The list opens at the top, with the record's link out of view: the focus goes to the title.
    await expect(page.getByRole('heading', { name: 'Records' })).toBeFocused();
  });

  test('an address with a record that does not exist shows the list, with no error', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await gotoStory(page, FIXTURE, QUICK);
    const url = new URL(page.url());
    url.searchParams.set('paged.page', '5');
    url.searchParams.set('paged.record', 'a"b');
    await page.goto(url.toString());
    await loaded(page);
    // The focus would be given back two frames after the rows.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    expect(errors).toEqual([]);
    const top = await rest(page);
    await link(page).click();
    await expect(recordTitle(page)).toBeFocused();
    await backToList(page).click();
    await expectBack(page, top);
    expect(errors).toEqual([]);
  });

  test('the record is no longer on the page: the focus goes to the title, not to body', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await gotoStory(page, FIXTURE, QUICK);
    await openRecord120(page);
    await page.getByRole('button', { name: 'Delete this record on the server' }).click();
    await backToList(page).click();
    await loaded(page);
    await expect(page.getByRole('heading', { name: 'Records' })).toBeFocused();
    await expect(link(page)).toHaveCount(0);
    await expect(link(page, ALL[120]!.code)).toBeAttached();
    expect(errors).toEqual([]);
  });

  // The link is 6 px past the bottom edge of the table, or 5 px under the sticky header: a part of it can be clicked.
  for (const [edge, n, past, clickAt] of [['bottom', 115, 6, 3], ['top', 105, -5, 9]] as const) {
    test(`a link cut by the ${edge} edge when the record is opened gets the focus back`, async ({ page }) => {
      const code = ALL[n - 1]!.code;
      await gotoStory(page, FIXTURE, QUICK);
      await pageButton(page, 5).click();
      await loaded(page);
      const target = link(page, code);
      await target.evaluate(
        (el, [side, px]) => {
          const area = el.closest('table')!.parentElement!;
          const box = el.getBoundingClientRect();
          area.scrollTop +=
            side === 'bottom'
              ? box.bottom - area.getBoundingClientRect().bottom - px
              : box.top - el.closest('table')!.querySelector('th')!.getBoundingClientRect().bottom - px;
        },
        [edge, past] as const,
      );
      const top = await scrollTop(page);
      await stored(page, top);
      const at = (await target.boundingBox())!;
      await page.mouse.click(at.x + 10, at.y + clickAt);
      await expect(recordTitle(page, code)).toBeFocused();
      await backToList(page).click();
      await expectBack(page, top, code);
    });
  }

  test('a link entirely above the visible area when the record is opened: the focus goes to the title', async ({ page }) => {
    const code = ALL[104]!.code;
    await gotoStory(page, FIXTURE, QUICK);
    await pageButton(page, 5).click();
    await loaded(page);
    const target = link(page, code);
    // The whole link 6 px under the sticky header.
    await target.evaluate((el) => {
      const table = el.closest('table')!;
      table.parentElement!.scrollTop += el.getBoundingClientRect().bottom - table.querySelector('th')!.getBoundingClientRect().bottom + 6;
    });
    // The position was not cut short by the end of the table: no part of the link is in view.
    expect(
      await target.evaluate((el) => el.getBoundingClientRect().bottom - el.closest('table')!.querySelector('th')!.getBoundingClientRect().bottom),
    ).toBeLessThan(-4);
    const top = await scrollTop(page);
    await stored(page, top);
    // Not a pointer click: it would scroll the link into view first.
    await target.evaluate((el: HTMLElement) => el.click());
    await expect(recordTitle(page, code)).toBeFocused();
    await backToList(page).click();
    await loaded(page);
    await expect(page.getByRole('heading', { name: 'Records' })).toBeFocused();
    await expect.poll(async () => Math.abs((await scrollTop(page)) - top)).toBeLessThanOrEqual(1);
  });

  test('phone width, keyboard only: Enter opens record 120, Enter goes back to its link @engines', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await gotoStory(page, FIXTURE, QUICK);
    const url = new URL(page.url());
    url.searchParams.set('paged.page', '5');
    await page.goto(url.toString());
    await loaded(page);
    await link(page).focus();
    const top = await scrollTop(page);
    await stored(page, top);
    await page.keyboard.press('Enter');
    await expect(recordTitle(page)).toBeFocused();
    await backToList(page).focus();
    await page.keyboard.press('Enter');
    await expectBack(page, top);
    // No sideways scroll of the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});
