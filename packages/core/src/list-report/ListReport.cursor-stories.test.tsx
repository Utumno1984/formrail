import type { ReactElement } from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fn } from 'storybook/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as stories from './ListReport.with-pagination.stories';

// #400, part 4: the cursor recipe of "Server-side pagination, unknown total" and the public API example, run in jsdom
// (the e2e spec e2e/list-report-cursor.spec.ts runs them in the browser). The public API is never called: `fetch` is a
// stub here.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Story = (typeof stories)['ServerSidePaginationUnknownTotal'];
const argsOf = (pageSize: 10 | 25 | 50 = 25) => ({ pageSize, onPageChange: fn(), onSortChange: fn() });

function renderStory(story: Story, args = argsOf()) {
  const element = (story.render as (a: typeof args, c: unknown) => ReactElement)(args, {});
  const view = render(element);
  return { ...view, args };
}

async function runPlay(story: Story, args = argsOf()) {
  const { container } = renderStory(story, args);
  await (story.play as (c: unknown) => Promise<void>)({ args, canvasElement: container });
  return args;
}

const table = (name = 'Records') => screen.getByRole('table', { name });
const busy = (name = 'Records') => table(name).parentElement?.getAttribute('aria-busy') === 'true';
const answered = (name = 'Records') => waitFor(() => expect(busy(name)).toBe(false), { timeout: 5000 });
const pager = (name = 'Records') => within(screen.getByRole('navigation', { name: `Pagination ${name}` }));
const firstCode = () => within(table()).getAllByRole('row')[1]?.textContent ?? '';
const map = () => screen.getByTestId('cursor-map').textContent;
const request = () => screen.getByTestId('server-query').textContent;
const range = () => document.querySelector('[data-rop-range]')?.textContent;

async function go(name: string, report = 'Records') {
  await userEvent.click(pager(report).getByRole('button', { name }));
  await answered(report);
}

describe('Server-side pagination, unknown total (cursor)', () => {
  it('the play function passes: forward three times, back once, then a search starts the map again', async () => {
    const args = await runPlay(stories.ServerSidePaginationUnknownTotal);
    expect(args.onPageChange).toHaveBeenLastCalledWith(1);
  }, 30_000);

  it('the play function passes with pages of 10', async () => {
    await runPlay(stories.ServerSidePaginationUnknownTotal, argsOf(10));
  }, 30_000);

  it('Next and Previous ask after the right cursor; the range has no total', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalNoPlay);
    await answered();
    expect(request()).toBe('after=&limit=25');
    expect(map()).toBe('1 → start, 2 → rec-25');
    expect(range()).toBe('1–25 of more than 25');
    await go('Next page');
    await go('Next page');
    expect(request()).toBe('after=rec-50&limit=25');
    expect(firstCode()).toContain('REC-00051');
    expect(map()).toBe('1 → start, 2 → rec-25, 3 → rec-50, 4 → rec-75');
    await go('Previous page');
    expect(request()).toBe('after=rec-25&limit=25');
    expect(firstCode()).toContain('REC-00026');
    await go('Previous page');
    expect(request()).toBe('after=&limit=25');
  }, 30_000);

  it('a sort and a pill start a new map from page 1', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalNoPlay);
    await answered();
    await go('Next page');
    await go('Next page');
    await userEvent.click(screen.getByRole('button', { name: 'Amount' }));
    await answered();
    expect(request()).toBe('after=&limit=25');
    expect(map()).toMatch(/^1 → start, 2 → rec-\d+$/);
    expect(map()).not.toBe('1 → start, 2 → rec-25');
    await go('Next page');
    await userEvent.click(screen.getByRole('radio', { name: 'Pending' }));
    await answered();
    expect(request()).toBe('after=&limit=25');
    expect(map()).toMatch(/^1 → start, 2 → rec-\d+$/);
  }, 30_000);

  it('a failed page keeps the control; Retry asks after the same cursor', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalNoPlay);
    await answered();
    await userEvent.click(screen.getByLabelText('Fail requests'));
    await go('Next page');
    expect(within(table()).getByText('Unable to load data')).toBeTruthy();
    expect(pager().getByRole('button', { name: 'Previous page' })).toHaveProperty('disabled', false);
    await userEvent.click(screen.getByLabelText('Fail requests'));
    await userEvent.click(within(table()).getByRole('button', { name: 'Retry' }));
    await answered();
    expect(request()).toBe('after=rec-25&limit=25');
    expect(firstCode()).toContain('REC-00026');
  }, 30_000);

  it('the last page: no extra row, Next disabled, the range gives the rows seen', async () => {
    await runPlay(stories.ServerSidePaginationUnknownTotalLastPage);
    expect(pager().getByRole('button', { name: 'Next page' })).toHaveProperty('disabled', true);
    expect(within(table()).getAllByRole('row')).toHaveLength(11);
    expect(range()).toBe('51–60 of 60');
  }, 30_000);

  it('a last page exactly full has no next page (60 records, pages of 10)', async () => {
    await runPlay(stories.ServerSidePaginationUnknownTotalLastPage, argsOf(10));
    expect(pager().getByRole('button', { name: 'Next page' })).toHaveProperty('disabled', true);
    expect(within(table()).getAllByRole('row')).toHaveLength(11);
    expect(range()).toBe('51–60 of 60');
  }, 30_000);

  it('an empty server answers no row and no next page', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalEmpty);
    await answered();
    expect(within(table()).getByText('No data')).toBeTruthy();
    expect(pager().getByRole('button', { name: 'Next page' })).toHaveProperty('disabled', true);
  });
});

interface Call {
  url: URL;
  signal: AbortSignal | undefined;
}

/** A stub of `fetch` for the products API: 194 made-up products (23 for a search); `fail` rejects as a network error. */
function stubApi(fail: () => boolean | 'bad' = () => false) {
  const calls: Call[] = [];
  const stub = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, signal: init?.signal ?? undefined });
    const mode = fail();
    if (mode === true) return Promise.reject(new TypeError('Failed to fetch'));
    const total = url.pathname.endsWith('/search') ? 23 : 194;
    const skip = Number(url.searchParams.get('skip'));
    const limit = Number(url.searchParams.get('limit'));
    const products = Array.from({ length: Math.max(0, Math.min(limit, total - skip)) }, (_, i) => ({
      id: skip + i + 1, title: `Product ${skip + i + 1}`, brand: 'Brand', category: 'beauty', price: 10 + i, stock: 5,
    }));
    const body = mode === 'bad' ? { products: [{ id: 1 }], total } : { products, total, skip, limit };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
  });
  vi.stubGlobal('fetch', stub);
  return calls;
}

const params = (call: Call | undefined) => Object.fromEntries(call?.url.searchParams ?? []);

describe('Server-side pagination, public API', () => {
  it('sends nothing before Connect, then offset, total, sort and search; a newer query aborts the older request', async () => {
    const calls = stubApi();
    renderStory(stories.ServerSidePaginationPublicApi);
    expect(within(screen.getByRole('group', { name: 'Demo' })).getByText('https://dummyjson.com/products')).toBeTruthy();
    expect(within(table('Products')).getByText('Not connected: press Connect to load the products')).toBeTruthy();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(calls).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await answered('Products');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.origin + calls[0]!.url.pathname).toBe('https://dummyjson.com/products');
    expect(params(calls[0])).toMatchObject({ limit: '25', skip: '0' });
    expect(range()).toBe('1–25 of 194');
    expect(screen.getByRole('button', { name: 'Connect' })).toHaveProperty('disabled', true);

    await go('Next page', 'Products');
    expect(params(calls.at(-1))).toMatchObject({ limit: '25', skip: '25' });
    expect(calls.at(-2)?.signal?.aborted).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Price' }));
    await answered('Products');
    expect(params(calls.at(-1))).toMatchObject({ skip: '0', sortBy: 'price', order: 'desc' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'phone{Enter}');
    await answered('Products');
    expect(calls.at(-1)?.url.pathname).toBe('/products/search');
    expect(params(calls.at(-1))).toMatchObject({ q: 'phone', skip: '0', sortBy: 'price', order: 'desc' });
    expect(range()).toBe('1–23 of 23');
  }, 30_000);

  it('a network error and an unexpected answer show the error state; Retry sends the same request again', async () => {
    let mode: boolean | 'bad' = true;
    const calls = stubApi(() => mode);
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(within(table('Products')).getByText('Unable to load data')).toBeTruthy());
    mode = 'bad';
    await userEvent.click(within(table('Products')).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    await waitFor(() => expect(within(table('Products')).getByText('Unable to load data')).toBeTruthy());
    expect(within(table('Products')).queryByText('Product 1')).toBeNull();
    mode = false;
    await userEvent.click(within(table('Products')).getByRole('button', { name: 'Retry' }));
    await answered('Products');
    expect(calls).toHaveLength(3);
    expect(calls[2]?.url.href).toBe(calls[0]?.url.href);
    expect(range()).toBe('1–25 of 194');
  }, 30_000);
});
