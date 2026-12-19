import { expect, test, type Locator, type Page } from '@playwright/test';

// #1112, part 4: on a showcase Docs page every copy of the app has its own in-memory URL and history. Opening a record,
// going back or filtering in one copy changes no other copy, and the page URL and history never move. The same checks
// on the Free showcase page and on the Pro one, which renders the same shell (`RecordCrud`).
//
// One page load per Docs page (a heavy page: about twenty copies mount at once), shared by the tests of its group;
// every test leaves the copies it used as it found them.

interface DocsPage {
  name: string;
  docs: string;
  /** Two copies of the SAME module (the case a shared URL breaks) and one of another module. */
  first: string;
  second: string;
  other: string;
  /** The list headings of the two modules. */
  ordersTitle: RegExp;
  otherTitle: RegExp;
}

const PAGES: DocsPage[] = [
  {
    name: 'Free showcase',
    docs: 'showcase-record-editing--docs',
    first: 'showcase-record-editing--sales-order-list-to-record-manual',
    second: 'showcase-record-editing--sales-order-edit-flow-manual',
    other: 'showcase-record-editing--customer-list-to-record-manual',
    ordersTitle: /Sales orders/,
    otherTitle: /Customers/,
  },
  {
    name: 'Pro showcase',
    docs: 'pro-showcase-record-editing-integrity--docs',
    first: 'pro-showcase-record-editing-integrity--sales-order-manual',
    second: 'pro-showcase-record-editing-integrity--sales-order-review-changes',
    other: 'pro-showcase-record-editing-integrity--customer-manual',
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

/** Two equal readings in a row (no fixed sleep): the copy has settled. */
async function settled(block: Locator) {
  let last = JSON.stringify(await snapshot(block));
  await expect
    .poll(async () => {
      const now = JSON.stringify(await snapshot(block));
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  return JSON.parse(last) as Awaited<ReturnType<typeof snapshot>>;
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
      for (const id of [docs.first, docs.second, docs.other]) {
        await expect(links(copy(page, id)).nth(5)).toBeAttached({ timeout: 120_000 });
      }
      // A first gesture of the reader: the Docs scroll guard (preview-head.html) stops holding the top.
      await page.mouse.wheel(0, 10);
      start = await pageState(page);
    });

    test.afterAll(async () => {
      await page.close();
    });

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
  });
}

test.describe('Free showcase Docs page: the app copy (#1112)', () => {
  test('a module link in the app copy switches that copy only', async ({ page }) => {
    test.setTimeout(240_000);
    await page.goto('/iframe.html?id=showcase-record-editing--docs&viewMode=docs');
    const app = copy(page, 'showcase-record-editing--record-editing-manual');
    const orders = copy(page, 'showcase-record-editing--sales-order-list-to-record-manual');
    await expect(links(app).nth(5)).toBeAttached({ timeout: 120_000 });
    await expect(links(orders).nth(5)).toBeAttached({ timeout: 120_000 });
    await page.mouse.wheel(0, 10);
    const start = await pageState(page);
    const before = await settled(orders);
    const customers = app.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Customers', exact: true });
    await customers.click();
    await expect(customers).toHaveAttribute('aria-current', 'page');
    await expect(listTitle(app, /Customers/)).toBeVisible();
    expect(await settled(orders)).toEqual(before);
    expect(await pageState(page)).toEqual(start);
    // Every other app copy still shows the orders.
    for (const id of ['showcase-record-editing--app-navigation-orders', 'showcase-record-editing--record-editing']) {
      await expect(copy(page, id).getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Sales orders', exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
  });
});
