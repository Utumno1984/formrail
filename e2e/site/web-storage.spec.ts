import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page, type Request } from '@playwright/test';
import { declaredBy, INVENTORY, TRANSIENT_KEY, type Area, type Build } from './web-storage-inventory';

// The notice and the real browser storage of the published documentation cannot drift apart (ticket #1028).

const ARTICLES = fileURLToPath(new URL('../../site/articles/', import.meta.url));
const SCROLL_PREFIX = 'rop:list-report-scroll:';
const TOUR: Record<Build, { home: string; component: string; story: string; scroll: string }> = {
  storybook: {
    home: 'introduction--docs',
    component: 'primitives-button',
    story: 'primitives-button--playground',
    scroll: 'floorplans-list-report--scroll-restoration-no-play',
  },
  pro: {
    home: 'pro-introduction--docs',
    component: 'pro-changesummary',
    story: 'pro-changesummary--playground',
    scroll: 'pro-floorplans-virtual-list-report--scroll-restoration-no-play',
  },
};

interface Key {
  area: Area;
  key: string;
}
const show = (keys: Key[]) => [...new Set(keys.map((k) => `${k.area} ${k.key}`))].sort();

/** Every key written with `setItem`, in every frame, removed or not. */
async function recordWrites(context: BrowserContext): Promise<Key[]> {
  const writes: Key[] = [];
  await context.exposeBinding('recordStorageWrite', (_source, area: Area, key: string) => {
    writes.push({ area, key });
  });
  await context.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      const area = this === window.localStorage ? 'local' : 'session';
      void (window as unknown as { recordStorageWrite: (a: string, k: string) => Promise<void> }).recordStorageWrite(area, String(key));
      setItem.call(this, key, value);
    };
  });
  return writes;
}

const keptKeys = (page: Page): Promise<Key[]> =>
  page.evaluate(() => [
    ...Object.keys(localStorage).map((key) => ({ area: 'local' as const, key })),
    ...Object.keys(sessionStorage).map((key) => ({ area: 'session' as const, key })),
  ]);

const scrollKeys = async (page: Page) => (await keptKeys(page)).filter((k) => k.area === 'session' && k.key.startsWith(SCROLL_PREFIX));

/** The list of pages viewed is written one second after the page is selected. */
const waitForHistory = (page: Page, id: string) =>
  expect.poll(() => page.evaluate(() => localStorage.getItem('lastViewedStoryIds') ?? ''), { timeout: 30_000 }).toContain(id);

/** Opens a story and scrolls its table with the wheel, as a visitor does. */
async function scrollTable(page: Page) {
  const table = page.frameLocator('#storybook-preview-iframe').getByRole('table').first();
  await expect(table.getByRole('row').nth(5)).toBeVisible({ timeout: 30_000 });
  await table.hover({ position: { x: 120, y: 120 } });
  await page.mouse.wheel(0, 500);
  await expect.poll(() => table.evaluate((el) => el.parentElement!.scrollTop)).toBeGreaterThan(0);
}

for (const build of ['storybook', 'pro'] as const) {
  test.describe(`${build}/`, () => {
    // One tour for all the tests of a build: opening stories is the slow part.
    test.describe.configure({ mode: 'default' });
    const steps = TOUR[build];
    let context: BrowserContext;
    let writes: Key[];
    let onLoad: Key[];
    let beforeScroll: Key[];
    let afterScroll: Key[];
    let kept: Key[];
    let panelPosition: string;
    let panelHidden: string;
    let cookies: unknown[];
    const requests: Request[] = [];

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(120_000);
      context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      writes = await recordWrites(context);
      context.on('request', (request) => requests.push(request));
      const page = await context.newPage();
      const root = `${test.info().project.use.baseURL}${build}/`;

      await page.goto(root);
      await waitForHistory(page, steps.home);
      await page.waitForLoadState('networkidle');
      onLoad = await keptKeys(page);

      // Select a component, then one of its stories, in the sidebar.
      await page.locator(`[data-item-id="${steps.component}"]`).click();
      await expect(page).toHaveURL(new RegExp(`path=/docs/${steps.component}--docs`));
      await page.locator(`[data-item-id="${steps.story}"]`).click();
      await expect(page).toHaveURL(new RegExp(`path=/story/${steps.story}`));
      await waitForHistory(page, steps.story);

      // Move the addon panel (kept in local storage), then hide it (kept in session storage).
      const hide = page.getByRole('button', { name: 'Hide addon panel' });
      await expect(hide).toBeVisible({ timeout: 30_000 });
      await page.getByRole('button', { name: 'Move addon panel to right' }).click();
      await expect(page.getByRole('button', { name: 'Move addon panel to bottom' })).toBeVisible();
      await page.waitForFunction(() => localStorage.getItem('@storybook/manager/store')?.includes('"panelPosition":"right"'));
      panelPosition = await page.evaluate(() => localStorage.getItem('@storybook/manager/store') ?? '');
      await hide.click();
      await expect(hide).toBeHidden();
      await page.waitForFunction(() => sessionStorage.getItem('@storybook/manager/store')?.includes('"rightPanelWidth":0'));
      panelHidden = await page.evaluate(() => sessionStorage.getItem('@storybook/manager/store') ?? '');

      // Scroll a list that has no automatic demonstration.
      await page.goto(`${root}?path=/story/${steps.scroll}`);
      await expect(page.frameLocator('#storybook-preview-iframe').getByRole('table').first()).toBeVisible({ timeout: 30_000 });
      beforeScroll = await scrollKeys(page);
      await scrollTable(page);
      await expect.poll(async () => (await scrollKeys(page)).length, { timeout: 5_000 }).toBeGreaterThan(0).catch(() => {});
      afterScroll = await scrollKeys(page);
      await page.waitForLoadState('networkidle');
      kept = await keptKeys(page);
      cookies = await context.cookies();
    });

    test.afterAll(() => context?.close());

    test('keys written on first load are exactly the ones the inventory marks as such', () => {
      const declared = INVENTORY.filter((e) => e.observed && e.writtenOn === 'load' && e.builds.includes(build));
      expect(show(onLoad)).toEqual(declared.map((e) => `${e.area} ${e.key}`).sort());
    });

    test('the tour really writes storage', () => {
      expect(beforeScroll).toEqual([]);
      expect(afterScroll.length).toBeGreaterThan(0);
      expect(panelPosition).toContain('"panelPosition":"right"');
      expect(panelHidden).toContain('"rightPanelWidth":0');
    });

    test('the component documentation writes only the keys the notice declares', () => {
      const undeclared = [...writes.filter((k) => k.key !== TRANSIENT_KEY), ...kept].filter((k) => !declaredBy(k.area, k.key, build));
      expect(show(undeclared)).toEqual([]);
      expect(kept.filter((k) => k.key === TRANSIENT_KEY)).toEqual([]);
    });

    test('every observed inventory entry is still written', () => {
      const seen = new Set(kept.map((k) => declaredBy(k.area, k.key, build)));
      expect(INVENTORY.filter((e) => e.observed && e.builds.includes(build) && !seen.has(e))).toEqual([]);
    });

    test('the documentation sends nothing it keeps', () => {
      const origin = new URL(test.info().project.use.baseURL!).origin;
      const remote = requests.filter((r) => /^https?:/.test(r.url()));
      expect(remote.length).toBeGreaterThan(0);
      expect(remote.filter((r) => new URL(r.url()).origin !== origin || r.method() !== 'GET' || r.postData() !== null).map((r) => r.url())).toEqual([]);
      expect(cookies).toEqual([]);
    });

    test('the observed keys are attached to the report', async () => {
      const report = [...show(onLoad).map((k) => `on load: ${k}`), ...show(kept).map((k) => `at the end: ${k}`), ...show(writes).map((k) => `written: ${k}`)].join('\n');
      await test.info().attach(`storage-keys-${build}.txt`, { body: report, contentType: 'text/plain' });
      console.log(`Storage keys of ${build}/:\n${report}`);
      expect(show(kept).length).toBeGreaterThan(0);
    });
  });
}

test('on a small screen the pages viewed are written when the navigation menu opens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('storybook/');
  await expect(page.frameLocator('#storybook-preview-iframe').locator('.sbdocs-content')).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500); // longer than the delay of the write, so that its absence means something
  expect(show(await keptKeys(page))).toEqual(['local @storybook/manager/store']);
  await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await waitForHistory(page, 'introduction--docs');
});

test("a story's automatic demonstration writes only declared keys", async ({ context, page }) => {
  const writes = await recordWrites(context);
  await page.goto('storybook/?path=/story/floorplans-list-report--scroll-restoration');
  const position = () => writes.some((k) => declaredBy(k.area, k.key, 'storybook')?.category === 'List position');
  await expect.poll(position, { timeout: 30_000 }).toBe(true);
  await page.waitForLoadState('networkidle');
  const undeclared = [...writes, ...(await keptKeys(page))].filter((k) => k.key !== TRANSIENT_KEY && !declaredBy(k.area, k.key, 'storybook'));
  expect(show(undeclared)).toEqual([]);
});

test('the scroll key carries the search text', async ({ page }) => {
  await page.goto('storybook/?path=/story/floorplans-list-report--smart-filter-bar-showcase-no-play');
  const search = page.frameLocator('#storybook-preview-iframe').getByRole('searchbox', { name: 'Search' });
  await search.fill('E-10');
  await search.press('Enter');
  await scrollTable(page);
  await expect.poll(async () => (await scrollKeys(page)).some((k) => k.key.includes('q=E-10')), { timeout: 5_000 }).toBe(true);
});

test('the inventory rejects an undeclared key', () => {
  for (const build of ['storybook', 'pro'] as const) {
    for (const area of ['local', 'session'] as const) {
      for (const key of ['', 'x-undeclared', '@storybook/undeclared', '@storybook/manager/store2', 'storybook/review/pre-review-return', 'rop:other:x']) {
        expect(declaredBy(area, key, build), `${area} ${key}`).toBeUndefined();
      }
    }
  }
  // the area counts, and so does the build
  expect(declaredBy('session', 'lastViewedStoryIds', 'storybook')).toBeUndefined();
  expect(declaredBy('local', `${SCROLL_PREFIX}x`, 'storybook')).toBeUndefined();
  expect(declaredBy('local', 'formrail.theme-builder.v1', 'pro')).toBeUndefined();
  for (const entry of INVENTORY) {
    expect([entry.key, entry.prefix].filter((k) => k !== undefined)).toHaveLength(1);
    expect(entry.prefix ?? entry.key).toMatch(/[A-Za-z]{3}/);
    expect(entry.observed || entry.ticket !== undefined, entry.category).toBe(true);
  }
});

test('every inventory category is described in the notice', async ({ page }) => {
  await page.goto('privacy/');
  const section = page.getByRole('region', { name: 'What the component documentation keeps in your browser' });
  const items = section.getByRole('listitem');
  await expect(items).toHaveCount(new Set(INVENTORY.map((e) => e.category)).size);
  for (const entry of INVENTORY) {
    const item = items.filter({ has: page.locator('strong', { hasText: new RegExp(`^${entry.category}$`) }) });
    await expect(item, entry.category).toHaveCount(1);
    await expect(item).toContainText(`${entry.area} storage`);
    if (!entry.observed) {
      await expect(item).toContainText('not in the documentation yet');
      await expect(item).toContainText(entry.prefix!);
    }
  }
});

test('the site pages keep nothing in the browser', async ({ browser }) => {
  const baseURL = test.info().project.use.baseURL!;
  const articles = existsSync(ARTICLES) ? readdirSync(ARTICLES, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `articles/${e.name}/`) : [];
  expect(articles.length).toBeGreaterThan(0);
  const pages: [string, number][] = [
    ...['', 'teams/', 'license/', 'refund/', 'privacy/', 'articles/', ...articles].map((url): [string, number] => [url, 200]),
    ['no-such-page', 404],
  ];
  for (const [url, status] of pages) {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    const response = await page.goto(url);
    expect(response?.status(), url).toBe(status);
    await page.waitForLoadState('networkidle');
    expect(await keptKeys(page), url).toEqual([]);
    if (url === 'privacy/') {
      // The probe does see keys: the same page, after the documentation has been opened in the same browser.
      await page.goto('storybook/');
      await waitForHistory(page, 'introduction--docs');
      await page.goto(url);
      expect((await keptKeys(page)).length).toBeGreaterThan(0);
    }
    await context.close();
  }
});
