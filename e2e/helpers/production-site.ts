import type { BrowserContext, Request } from '@playwright/test';

/** Where the published pages send a visit (site-root/count.js). Nothing in the tests may ever reach it. */
export const COUNTER_ORIGIN = 'https://formrail.goatcounter.com';

/**
 * Second barrier behind `serveProductionSite`: the browser cannot resolve any host but the local server, so a
 * request that slipped past the routes fails instead of counting a visit. Use it as
 * `test.use({ launchOptions: { args: OFFLINE_ARGS } })`.
 */
export const OFFLINE_ARGS = ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'];

export interface ProductionSite {
  /** The requests to the counter, in order. */
  visits: Request[];
  /** The requests to any other origin (stopped). */
  foreign: string[];
}

/**
 * Serves the assembled site (through the local server of playwright.site.config.ts, 404 page and redirects
 * included) as if it were published at `origin`, and answers in place of the counter.
 */
export async function serveProductionSite(
  context: BrowserContext,
  baseURL: string,
  { origin = 'https://formrail.dev', counter = 'ok' }: { origin?: string; counter?: 'ok' | 'error' | 'blocked' } = {},
): Promise<ProductionSite> {
  const site: ProductionSite = { visits: [], foreign: [] };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      const response = await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href, maxRedirects: 0 });
      return route.fulfill({ response });
    }
    if (url.origin === COUNTER_ORIGIN) {
      site.visits.push(request);
      if (counter === 'blocked') return route.abort('blockedbyclient');
      return route.fulfill({ status: counter === 'ok' ? 200 : 500, contentType: 'image/gif', body: '' });
    }
    if (url.origin === new URL(baseURL).origin) return route.continue();
    site.foreign.push(request.url());
    return route.abort();
  });
  return site;
}
