import { expect, test, type Locator, type Page } from '@playwright/test';

// #1112, part 4: on a showcase Docs page every copy of the app has its own in-memory URL and history. Opening a record,
// going back or filtering in one copy changes no other copy, and the page URL and history never move. The same checks
// on the Free showcase page and on the Pro one, which renders the same shell (`RecordCrud`).
//
// One page load per Docs page (a heavy page: its copies mount one after the other, the last ones minutes later on a
// busy machine), shared by the tests of its group; every test leaves the copies it used as it found them. The copies
// used are among the first ones of the page. A page's primary story has only an `anchor--primary--` block: not used.

interface DocsPage {
  name: string;
  docs: string;
  /** Two copies of the SAME module (the case a shared URL breaks) and one of another module. */
  first: string;
  second: string;
  other: string;
  /** The link of the "Modules" bar of `other` (an app copy) that switches it to the other module first, or `null`. */
  otherVia: string | null;
  /** A copy (`first` or `second`) whose story's `play` function resets the route before its script (`reset*`). */
  playReset: string;
  /** The list headings of the two modules. */
  ordersTitle: RegExp;
  otherTitle: RegExp;
}

const PAGES: DocsPage[] = [
  {
    name: 'Free showcase',
    docs: 'showcase-record-editing--docs',
    // The app copies are the first ones of the page; the customer copies are at its bottom, so the other module is an
    // app copy switched to Customers by its own "Modules" link (the first test of the group).
    first: 'showcase-record-editing--app-navigation-orders',
    second: 'showcase-record-editing--app-order-customer-link',
    other: 'showcase-record-editing--record-editing-manual',
    otherVia: 'Customers',
    // `resetApp`, then waits for the list.
    playReset: 'showcase-record-editing--app-navigation-orders',
    ordersTitle: /Sales orders/,
    otherTitle: /Customers/,
  },
  {
    name: 'Pro showcase',
    docs: 'pro-showcase-record-editing-integrity--docs',
    first: 'pro-showcase-record-editing-integrity--sales-order-manual',
    second: 'pro-showcase-record-editing-integrity--sales-order-review-lines',
    other: 'pro-showcase-record-editing-integrity--customer-review-changes',
    otherVia: null,
    // `resetSalesOrders`, then opens another order (SO-2026-161000013) and edits its lines.
    playReset: 'pro-showcase-record-editing-integrity--sales-order-review-lines',
    ordersTitle: /Sales orders/,
    otherTitle: /Customers/,
  },
];

const copy = (page: Page, id: string): Locator => page.locator(`[id="anchor--${id}"]`);
const links = (block: Locator): Locator => block.locator('a[data-record-id]');
const recordTitle = (block: Locator): Locator => block.getByRole('heading', { level: 1 });
const listTitle = (block: Locator, name: RegExp): Locator => block.getByRole('heading', { level: 2, name });
const backButton = (block: Locator): Locator => block.getByRole('button', { name: 'Back to list' });

/** What a copy shows, read from the DOM: its record page title, or its list (title, checked pill, rows, first ids). */
async function snapshot(block: Locator) {
  return block.evaluate((el) => ({
    record: el.querySelector('h1')?.textContent ?? null,
    list: el.querySelector('h2')?.textContent ?? null,
    pill: el.querySelector('[role="radio"][aria-checked="true"]')?.textContent ?? null,
    rows: el.querySelectorAll('a[data-record-id]').length,
    ids: [...el.querySelectorAll<HTMLAnchorElement>('a[data-record-id]')].slice(0, 5).map((a) => a.dataset.recordId),
  }));
}

/**
 * Two equal readings in a row (no fixed sleep): the copy has settled. A long bound: while the copies further down the
 * page are still mounting, the main thread answers a reading only between two of them.
 */
async function settled(block: Locator) {
  let last = JSON.stringify(await snapshot(block));
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await snapshot(block));
        const same = now === last;
        last = now;
        return same;
      },
      { timeout: 60_000 },
    )
    .toBe(true);
  return JSON.parse(last) as Awaited<ReturnType<typeof snapshot>>;
}

/**
 * The story in a tab has settled: Storybook's render of it is over (`finished`, after the `play` function when one
 * runs), read from the preview, not after a fixed time.
 */
async function storySettled(tab: Page) {
  const phase = () =>
    tab.evaluate(
      () =>
        (window as unknown as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__
          ?.currentRender?.phase ?? null,
    );
  await expect.poll(phase, { timeout: 60_000 }).toBe('finished');
}

const pageState = (page: Page) => page.evaluate(() => ({ href: location.href, entries: history.length }));

for (const docs of PAGES) {
  test.describe(`${docs.name} Docs page: one router per copy (#1112)`, () => {
    test.describe.configure({ mode: 'serial' });
    let page: Page;
    let start: { href: string; entries: number };

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(240_000);
      page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.goto(`${test.info().project.use.baseURL}/iframe.html?id=${docs.docs}&viewMode=docs`);
      // A first gesture of the reader before scrolling a copy into view: until then the Docs scroll guard
      // (preview-head.html) puts a scripted scroll back to the top, and a copy that never comes near never mounts.
      await page.waitForSelector('.sbdocs-content', { timeout: 120_000 });
      await page.mouse.move(8, 400);
      await page.mouse.wheel(0, 10);
      for (const id of [docs.first, docs.second, docs.other]) {
        // A copy mounts when it comes near the viewport (#1112, part 7): bring it there first.
        await copy(page, id).scrollIntoViewIfNeeded();
        await expect(links(copy(page, id)).nth(5)).toBeAttached({ timeout: 120_000 });
      }
      // A first gesture of the reader: the Docs scroll guard (preview-head.html) stops holding the top.
      await page.mouse.wheel(0, 10);
      start = await pageState(page);
      if (!docs.otherVia) await expect(listTitle(copy(page, docs.other), docs.otherTitle)).toBeVisible();
    });

    test.afterAll(async () => {
      await page.close();
    });

    const via = docs.otherVia;
    if (via) {
      test('a module link in the app copy switches that copy only', async () => {
        test.setTimeout(120_000);
        const first = copy(page, docs.first);
        const second = copy(page, docs.second);
        const other = copy(page, docs.other);
        const before = { first: await settled(first), second: await settled(second) };
        const link = other.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: via, exact: true });
        await link.click();
        await expect(link).toHaveAttribute('aria-current', 'page');
        await expect(listTitle(other, docs.otherTitle)).toBeVisible();
        await expect(links(other).nth(5)).toBeAttached();
        expect(await settled(first)).toEqual(before.first);
        expect(await settled(second)).toEqual(before.second);
        expect(await pageState(page)).toEqual(start);
        // Every other app copy still shows the orders, the block of the page's primary story (an app too) included.
        for (const id of [docs.first, docs.second, 'primary--showcase-record-editing--record-editing']) {
          await expect(
            copy(page, id).getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Sales orders', exact: true }),
          ).toHaveAttribute('aria-current', 'page');
        }
      });
    }

    test('opening a record in one copy leaves the other copies and the page URL unchanged', async () => {
      test.setTimeout(120_000);
      const first = copy(page, docs.first);
      const second = copy(page, docs.second);
      const other = copy(page, docs.other);
      const before = { second: await settled(second), other: await settled(other) };
      const link = links(first).first();
      const number = (await link.textContent()) ?? '';
      await link.click();
      await expect(recordTitle(first)).toHaveText(number);
      await expect(links(first)).toHaveCount(0);
      expect(await settled(second)).toEqual(before.second);
      expect(await settled(other)).toEqual(before.other);
      await expect(recordTitle(second)).toHaveCount(0);
      expect(await pageState(page)).toEqual(start);
      // Back to where it was, for the next test.
      await backButton(first).click();
      await expect(listTitle(first, docs.ordersTitle)).toBeVisible();
    });

    test('Back in a copy acts on that copy only', async () => {
      test.setTimeout(120_000);
      const first = copy(page, docs.first);
      const second = copy(page, docs.second);
      const other = copy(page, docs.other);
      await expect(links(first).nth(5)).toBeAttached();
      // A record open in two copies of the same module, a different one in each.
      const firstNumber = (await links(first).nth(1).textContent()) ?? '';
      await links(first).nth(1).click();
      await expect(recordTitle(first)).toHaveText(firstNumber);
      const secondNumber = (await links(second).nth(2).textContent()) ?? '';
      await links(second).nth(2).click();
      await expect(recordTitle(second)).toHaveText(secondNumber);
      const before = { second: await settled(second), other: await settled(other) };
      // Back in the first copy: its list comes back, the second copy stays on its record.
      await backButton(first).click();
      await expect(listTitle(first, docs.ordersTitle)).toBeVisible();
      await expect(links(first).nth(5)).toBeAttached();
      expect(await settled(second)).toEqual(before.second);
      expect(await settled(other)).toEqual(before.other);
      expect(await pageState(page)).toEqual(start);
      // Then Back in the second one: its own list, the first copy untouched.
      const firstList = await settled(first);
      await backButton(second).click();
      await expect(listTitle(second, docs.ordersTitle)).toBeVisible();
      expect(await settled(first)).toEqual(firstList);
      expect(await pageState(page)).toEqual(start);
    });

    test('a filter in one copy does not filter another', async () => {
      test.setTimeout(120_000);
      const first = copy(page, docs.first);
      const second = copy(page, docs.second);
      const other = copy(page, docs.other);
      await expect(listTitle(second, docs.ordersTitle)).toBeVisible();
      const before = { second: await settled(second), other: await settled(other) };
      await first.getByRole('radio', { name: 'Shipped' }).click();
      await expect(first.getByRole('radio', { name: 'Shipped' })).toBeChecked();
      const after = await settled(first);
      expect(after.rows).toBeLessThan(before.second.rows);
      expect(await settled(second)).toEqual(before.second);
      expect(await settled(other)).toEqual(before.other);
      await expect(second.getByRole('radio', { name: 'All' })).toBeChecked();
      expect(await pageState(page)).toEqual(start);
      // The copy's links carry its own parameters, on the URL of its story on its own page.
      const href = new URL((await links(first).first().getAttribute('href')) ?? '', page.url());
      expect(href.pathname).toBe(new URL(page.url()).pathname);
      expect([href.searchParams.get('id'), href.searchParams.get('viewMode')]).toEqual([docs.first, 'story']);
      expect(href.searchParams.get('sales-orders.filter')).toBe('shipped');
      expect(href.searchParams.get('record')).toBe(await links(first).first().getAttribute('data-record-id'));
      const secondHref = new URL((await links(second).first().getAttribute('href')) ?? '', page.url());
      expect(secondHref.searchParams.get('sales-orders.filter')).toBeNull();
      expect(secondHref.searchParams.get('id')).toBe(docs.second);
      // Back to the default pill, for the next group.
      await first.getByRole('radio', { name: 'All' }).click();
      await expect(first.getByRole('radio', { name: 'All' })).toBeChecked();
    });

    // The new tab opens the copy's story on its own page. Its `play` function must not run there: it resets the route
    // (`record` gone, the list shown) and then plays its own script.
    test('Ctrl+click and middle click on a row link open that record in a new tab, still shown once the story has settled', async () => {
      test.setTimeout(180_000);
      const block = copy(page, docs.playReset);
      await expect(listTitle(block, docs.ordersTitle)).toBeVisible();
      await expect(links(block).nth(5)).toBeAttached();
      for (const how of ['ControlOrMeta', 'middle'] as const) {
        const link = links(block).nth(how === 'middle' ? 2 : 0);
        const href = new URL((await link.getAttribute('href')) ?? '', page.url()).href;
        const number = (await link.textContent()) ?? '';
        const id = await link.getAttribute('data-record-id');
        const opened = page.context().waitForEvent('page');
        if (how === 'middle') await link.click({ button: 'middle' });
        else await link.click({ modifiers: ['ControlOrMeta'] });
        const tab = await opened;
        try {
          await tab.waitForLoadState();
          expect(tab.url(), how).toBe(href);
          await storySettled(tab);
          await expect(tab.getByRole('heading', { level: 1 }), how).toHaveText(number);
          expect(new URL(tab.url()).searchParams.get('record'), how).toBe(id);
        } finally {
          await tab.close();
        }
        // Nothing happened in the Docs page.
        await expect(recordTitle(block)).toHaveCount(0);
        expect(await pageState(page)).toEqual(start);
      }
    });
  });
}
