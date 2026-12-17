import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { COUNTER_ORIGIN, OFFLINE_ARGS, serveProductionSite, type ProductionSite } from '../helpers/production-site';

// The visit counter (ticket #1028, site-root/count.js) on the assembled site served as https://formrail.dev, the only
// host where it sends something. The counter is always answered by the test: no visit is ever counted from here.

const SITE = 'https://formrail.dev/';
const ARTICLES = fileURLToPath(new URL('../../site/articles/', import.meta.url));
const ARTICLE = existsSync(ARTICLES) ? readdirSync(ARTICLES, { withFileTypes: true }).find((e) => e.isDirectory())?.name : undefined;
const COUNTED = ['', 'teams/', 'articles/', `articles/${ARTICLE}/`, 'storybook/', 'pro/'];
const REFERRER = 'https://news.example/posts/1';

test.use({ launchOptions: { args: OFFLINE_ARGS } });

const baseURL = () => test.info().project.use.baseURL!;

/** Opens a page and waits until it has been quiet for a while: whatever the counter had to send has left. */
async function open(page: Page, url: string, referer?: string) {
  await page.goto(url, { referer });
  await page.waitForLoadState('networkidle');
}

const params = (site: ProductionSite) => site.visits.map((r) => [...new URL(r.url()).searchParams.entries()]);

async function expectNothingStored(page: Page, context: BrowserContext) {
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length])).toEqual(['', 0, 0]);
}

test.describe('what is sent', () => {
  test('the site has an article to test', () => {
    expect(ARTICLE).toBeTruthy();
  });

  for (const path of COUNTED) {
    test(`one request, with the path and the referrer only: /${path}`, async ({ page, context }) => {
      const site = await serveProductionSite(context, baseURL());
      await open(page, SITE + path, REFERRER);
      await expect.poll(() => site.visits.length).toBe(1);
      const [visit] = site.visits;
      const url = new URL(visit!.url());
      expect(url.origin + url.pathname).toBe(`${COUNTER_ORIGIN}/count`);
      expect(params(site)).toEqual([[['p', `/${path}`], ['r', REFERRER]]]);
      expect(visit!.method()).toBe('POST');
      expect(visit!.postData() ?? '').toBe('');
      expect(site.foreign).toEqual([]);
    });
  }

  test('without a referrer, or with a page of the site as the referrer, only the path is sent', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await open(page, SITE);
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Pro for teams' }).click();
    await page.waitForURL(`${SITE}teams/`);
    await page.waitForLoadState('networkidle');
    expect(await page.evaluate(() => document.referrer)).toBe(SITE);
    expect(params(site)).toEqual([[['p', '/']], [['p', '/teams/']]]);
  });

  test('a referrer whose address only starts like the site is external', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await open(page, `${SITE}teams/`, 'https://formrail.dev.example/');
    expect(params(site)).toEqual([[['p', '/teams/'], ['r', 'https://formrail.dev.example/']]]);
  });

  for (const [name, referrer] of [
    ['with the address of this site further on is external', 'https://web.archive.org/web/2026/https://formrail.dev/'],
    ['with "&" and "=" in its path adds no parameter', 'https://news.example/a&p=/fake&t=title'],
  ] as const) {
    test(`a referrer ${name}`, async ({ page, context }) => {
      const site = await serveProductionSite(context, baseURL());
      await page.addInitScript((value) => Object.defineProperty(document, 'referrer', { get: () => value }), referrer);
      await open(page, `${SITE}teams/`);
      expect(params(site)).toEqual([[['p', '/teams/'], ['r', referrer]]]);
    });
  }

  test('never sends a query or a hash', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    // Browsers usually shorten a referrer from another site; the script is given the longest one it could get.
    await page.addInitScript(() => Object.defineProperty(document, 'referrer', { get: () => 'https://news.example/posts/1?marker=secret#marker' }));
    for (const path of ['', 'teams/', 'storybook/', 'pro/']) {
      const story = path === 'pro/' ? 'pro-changesummary--docs' : 'primitives-button--docs';
      const query = /storybook|pro/.test(path) ? `path=/docs/${story}&marker=secret` : 'marker=secret';
      site.visits.length = 0;
      await open(page, `${SITE}${path}?${query}#marker`);
      await expect.poll(() => site.visits.length).toBe(1);
      expect(params(site)).toEqual([[['p', `/${path}`], ['r', REFERRER]]]);
      const sent = site.visits[0]!.url() + JSON.stringify(await site.visits[0]!.allHeaders());
      for (const word of ['marker', 'secret', 'primitives', 'changesummary']) expect(sent, path).not.toContain(word);
    }
  });

  test('without sendBeacon the same request is sent with fetch, without credentials', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await context.addCookies([{ name: 'other', value: 'x', url: COUNTER_ORIGIN, sameSite: 'None', secure: true }]);
    for (const beacon of [undefined, () => false]) {
      const page2 = await context.newPage();
      await page2.addInitScript(
        (missing) => Object.defineProperty(navigator, 'sendBeacon', { value: missing ? undefined : () => false }),
        beacon === undefined,
      );
      site.visits.length = 0;
      await open(page2, `${SITE}teams/`, REFERRER);
      expect(params(site)).toEqual([[['p', '/teams/'], ['r', REFERRER]]]);
      expect(site.visits[0]!.method()).toBe('POST');
      expect(site.visits[0]!.resourceType()).toBe('fetch');
      expect((await site.visits[0]!.allHeaders()).cookie).toBeUndefined();
      await page2.close();
    }
    await page.close();
  });

  test('one visit per opening of the documentation', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await page.goto(`${SITE}storybook/`);
    await expect(page).toHaveURL(/path=\/docs\/introduction--docs/, { timeout: 30_000 });
    await page.locator('[data-item-id="primitives-button"]').click();
    await expect(page).toHaveURL(/path=\/docs\/primitives-button--docs/);
    await expect(page.frameLocator('#storybook-preview-iframe').getByRole('heading', { level: 1, name: 'Button' })).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle');
    expect(params(site)).toEqual([[['p', '/storybook/']]]);
  });

  test('an old link to the documentation counts the documentation, not the landing that forwards it', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    // The answer of the documentation is slow: the landing has the time to finish loading and to run its scripts.
    await context.route('https://formrail.dev/storybook/?path=**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.fallback();
    });
    await page.goto(`${SITE}?path=/docs/primitives-button--docs`);
    await page.waitForURL(`${SITE}storybook/?path=/docs/primitives-button--docs`);
    await page.waitForLoadState('networkidle');
    expect(params(site)).toEqual([[['p', '/storybook/']]]);
  });
});

test.describe('when nothing is sent', () => {
  test('with Global Privacy Control on', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }));
    for (const path of COUNTED) await open(page, SITE + path);
    expect(site.visits).toEqual([]);
  });

  test('with Do Not Track on; with Do Not Track explicitly off the visit counts', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await page.addInitScript(() => Object.defineProperty(navigator, 'doNotTrack', { get: () => (location.search === '?off' ? '0' : '1') }));
    for (const path of COUNTED) await open(page, SITE + path);
    expect(site.visits).toEqual([]);
    await open(page, `${SITE}teams/?off`);
    expect(params(site)).toEqual([[['p', '/teams/']]]);
  });

  test('on any other host: the local server, a preview, a copy', async ({ browser }) => {
    for (const origin of ['http://localhost', 'https://preview.formrail.dev', 'https://formrail.dev.example']) {
      const context = await browser.newContext();
      const site = await serveProductionSite(context, baseURL(), { origin });
      const page = await context.newPage();
      const root = origin === 'http://localhost' ? baseURL() : `${origin}/`;
      for (const path of ['', 'teams/', 'storybook/']) {
        await open(page, root + path);
        expect(await page.locator('script[src$="count.js"]').count(), root + path).toBe(1);
      }
      expect(site.visits, origin).toEqual([]);
      await context.close();
    }
  });

  test('in an iframe, on the site itself or elsewhere', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    for (const outer of [`${SITE}privacy/`, `${baseURL()}privacy/`]) {
      await open(page, outer);
      await page.evaluate((src) => {
        const frame = document.createElement('iframe');
        frame.src = src;
        document.body.append(frame);
      }, `${SITE}teams/`);
      await expect(page.frameLocator('iframe').getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
    expect(site.visits).toEqual([]);
  });

  test('while the page is only prerendered or hidden: it counts once, when it is shown', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    await page.addInitScript(() => {
      const state = window as unknown as { shown?: boolean };
      Object.defineProperty(document, 'visibilityState', { get: () => (state.shown ? 'visible' : 'hidden') });
    });
    await open(page, `${SITE}teams/`);
    expect(site.visits).toEqual([]);
    const toggle = (shown: boolean) =>
      page.evaluate((value) => {
        (window as unknown as { shown: boolean }).shown = value;
        document.dispatchEvent(new Event('visibilitychange'));
      }, shown);
    await toggle(true);
    await expect.poll(() => site.visits.length).toBe(1);
    await toggle(false);
    await toggle(true);
    await page.waitForLoadState('networkidle');
    expect(params(site)).toEqual([[['p', '/teams/']]]);
  });

  test('on the legal pages and the 404 page', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    for (const path of ['privacy/', 'license/', 'refund/', 'no-such-page']) {
      await open(page, SITE + path, REFERRER);
      await expect(page.locator('script'), path).toHaveCount(0);
    }
    expect(site.visits).toEqual([]);
    expect(site.foreign).toEqual([]);
  });
});

test.describe('what the visitor notices', () => {
  for (const counter of ['blocked', 'error'] as const) {
    test(`a blocked counter changes nothing (${counter})`, async ({ page, context }) => {
      const site = await serveProductionSite(context, baseURL(), { counter });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      // Once with sendBeacon, once with the fallback, whose promise is rejected.
      for (const fallback of [false, true]) {
        if (fallback) await page.addInitScript(() => Object.defineProperty(navigator, 'sendBeacon', { value: () => false }));
        site.visits.length = 0;
        for (const path of ['', 'teams/', 'storybook/']) await open(page, SITE + path);
        expect(site.visits).toHaveLength(3);
        await expect(page.frameLocator('#storybook-preview-iframe').locator('.sbdocs-content')).toBeVisible({ timeout: 30_000 });
      }
      await open(page, SITE);
      await expect(page.getByRole('button', { name: 'Copy command' })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }

  test('counting stores nothing in the browser', async ({ page, context }) => {
    const site = await serveProductionSite(context, baseURL());
    const paths = COUNTED.filter((path) => !/storybook|pro/.test(path));
    for (const path of paths) {
      await open(page, SITE + path, REFERRER);
      await expectNothingStored(page, context);
    }
    expect(site.visits).toHaveLength(paths.length);
  });
});
