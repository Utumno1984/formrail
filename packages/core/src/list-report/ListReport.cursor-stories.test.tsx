import type { ReactElement } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

  it('on the last page reached again, a second Next in a row asks for no page after it', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalNoPlay, argsOf(50));
    await answered();
    await userEvent.click(screen.getByRole('radio', { name: 'Pending' }));
    await answered();
    for (let page = 2; page <= 5; page++) await go('Next page');
    expect(pager().getByRole('button', { name: 'Next page' })).toHaveProperty('disabled', true);
    await go('Previous page');
    // Both clicks land before the answer of page 5: the second one asks for a page 6 that no cursor leads to.
    fireEvent.click(pager().getByRole('button', { name: 'Next page' }));
    fireEvent.click(pager().getByRole('button', { name: 'Next page' }));
    await answered();
    expect(pager().getByRole('button', { name: 'Page 5' }).getAttribute('aria-current')).toBe('page');
    expect(request()).toBe('after=rec-896&limit=50');
    expect(range()).toBe('201–226 of 226');
  }, 30_000);

  const onPage = (n: number) => expect(pager().getByRole('button', { name: `Page ${n}` }).getAttribute('aria-current')).toBe('page');
  const next = () => pager().getByRole('button', { name: 'Next page' });
  const failed = () => within(table()).queryByText('Unable to load data');

  it('Next pressed again before the answer brings the cursor is ignored', async () => {
    const { args } = renderStory(stories.ServerSidePaginationUnknownTotalSlowPage);
    await answered();
    await userEvent.click(next());
    await userEvent.click(next());
    await answered();
    onPage(2);
    expect(failed()).toBeNull();
    expect(request()).toBe('after=rec-25&limit=25');
    expect(firstCode()).toContain('REC-00026');
    expect(document.activeElement).toBe(next());
    expect(args.onPageChange).toHaveBeenLastCalledWith(3);
    // Once the answer is in, the same gesture moves.
    await go('Next page');
    expect(request()).toBe('after=rec-50&limit=25');
  }, 30_000);

  it('a sort and at once Next stays on page 1 of the new order', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalSlowPage);
    await answered();
    await userEvent.click(screen.getByRole('button', { name: 'Amount' }));
    await userEvent.click(next());
    await answered();
    onPage(1);
    expect(failed()).toBeNull();
    expect(request()).toBe('after=&limit=25');
    expect(map()).toMatch(/^1 → start, 2 → rec-\d+$/);
    expect(map()).not.toBe('1 → start, 2 → rec-25');
    expect(document.activeElement).toBe(next());
  }, 30_000);

  it('Next on a failed page stays on it, and Retry gets its rows', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalSlowPage);
    await answered();
    await userEvent.click(screen.getByLabelText('Fail requests'));
    await go('Next page');
    await userEvent.click(screen.getByLabelText('Fail requests'));
    await userEvent.click(next());
    await answered();
    onPage(2);
    expect(request()).toBe('after=rec-25&limit=25');
    expect(document.activeElement).toBe(next());
    await userEvent.click(within(table()).getByRole('button', { name: 'Retry' }));
    await answered();
    onPage(2);
    expect(failed()).toBeNull();
    expect(firstCode()).toContain('REC-00026');
  }, 30_000);

  it('a late answer of page 2 is dropped once Previous went back to page 1', async () => {
    renderStory(stories.ServerSidePaginationUnknownTotalSlowPage);
    await answered();
    await userEvent.click(next());
    await go('Previous page');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 1_700));
    });
    onPage(1);
    expect(busy()).toBe(false);
    expect(firstCode()).toContain('REC-00001');
    expect(map()).toBe('1 → start, 2 → rec-25');
  }, 30_000);

  it('a new page size from page 3 starts the map and the request again on page 1', async () => {
    const view = renderStory(stories.ServerSidePaginationUnknownTotalNoPlay);
    await answered();
    await go('Next page');
    await go('Next page');
    const args = { ...view.args, pageSize: 10 as const };
    view.args.onPageChange.mockClear();
    view.rerender((stories.ServerSidePaginationUnknownTotalNoPlay.render as (a: typeof args, c: unknown) => ReactElement)(args, {}));
    await answered();
    onPage(1);
    expect(request()).toBe('after=&limit=10');
    expect(map()).toBe('1 → start, 2 → rec-10');
    expect(firstCode()).toContain('REC-00001');
    expect(view.args.onPageChange).not.toHaveBeenCalled();
    await go('Next page');
    expect(request()).toBe('after=rec-10&limit=10');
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

type StubMode = boolean | 'none' | 'bad' | 'http-500' | 'no-total' | 'one-incomplete';

/** A stub of `fetch` for the people API: 208 made-up people (23 for a search); `fail` rejects as a network error. */
function stubApi(fail: () => StubMode = () => false) {
  const calls: Call[] = [];
  const stub = vi.fn((input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push({ url, signal: init?.signal ?? undefined });
    const mode = fail();
    if (mode === true) return Promise.reject(new TypeError('Failed to fetch'));
    const total = url.pathname.endsWith('/search') ? 23 : 208;
    const skip = Number(url.searchParams.get('skip'));
    const limit = Number(url.searchParams.get('limit'));
    const users = Array.from({ length: Math.max(0, Math.min(limit, total - skip)) }, (_, i) => ({
      id: skip + i + 1, firstName: `First ${skip + i + 1}`, lastName: 'Last', email: 'a@example.com', age: 20 + (i % 50),
    }));
    const answers: Partial<Record<Exclude<StubMode, boolean>, unknown>> = {
      none: { users: [], total: 0 },
      bad: { users: [{ id: 1 }], total },
      'no-total': { users, skip, limit },
      'one-incomplete': { users: [users[0], { id: 2 }], total },
    };
    const body = (typeof mode === 'string' ? answers[mode] : undefined) ?? { users, total, skip, limit };
    const status = mode === 'http-500' ? 500 : 200;
    return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  });
  vi.stubGlobal('fetch', stub);
  return calls;
}

const params = (call: Call | undefined) => Object.fromEntries(call?.url.searchParams ?? []);

describe('Server-side pagination, public API', () => {
  it('sends nothing before Connect, then offset, total, sort and search; a newer query aborts the older request', async () => {
    const calls = stubApi();
    renderStory(stories.ServerSidePaginationPublicApi);
    expect(within(screen.getByRole('group', { name: 'Demo' })).getByText('https://dummyjson.com/users')).toBeTruthy();
    expect(within(table('People')).getByText('Not connected: press Connect to load the people')).toBeTruthy();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(calls).toHaveLength(0);

    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await answered('People');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url.origin + calls[0]!.url.pathname).toBe('https://dummyjson.com/users');
    expect(params(calls[0])).toMatchObject({ limit: '25', skip: '0' });
    expect(range()).toBe('1–25 of 208');
    expect(screen.getByRole('button', { name: 'Connect' })).toHaveProperty('disabled', true);

    await go('Next page', 'People');
    expect(params(calls.at(-1))).toMatchObject({ limit: '25', skip: '25' });
    expect(calls.at(-2)?.signal?.aborted).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Age' }));
    await answered('People');
    expect(params(calls.at(-1))).toMatchObject({ skip: '0', sortBy: 'age', order: 'desc' });
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'phone{Enter}');
    await answered('People');
    expect(calls.at(-1)?.url.pathname).toBe('/users/search');
    expect(params(calls.at(-1))).toMatchObject({ q: 'phone', skip: '0', sortBy: 'age', order: 'desc' });
    expect(range()).toBe('1–23 of 23');
  }, 30_000);

  it('a first sort by a name column is sent ascending, with its field name', async () => {
    const calls = stubApi();
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await answered('People');
    await userEvent.click(screen.getByRole('button', { name: 'First name' }));
    await answered('People');
    expect(params(calls.at(-1))).toMatchObject({ sortBy: 'firstName', order: 'asc' });
  }, 30_000);

  it('after Connect, a search that finds nobody says no result, not that the story is not connected', async () => {
    let mode: StubMode = false;
    stubApi(() => mode);
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await answered('People');
    mode = 'none';
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'nobody{Enter}');
    await answered('People');
    expect(within(table('People')).getByText('No results for the current filters')).toBeTruthy();
    expect(within(table('People')).queryByText(/Not connected/)).toBeNull();
  }, 30_000);

  it('a network error and an unexpected answer show the error state; Retry sends the same request again', async () => {
    let mode: boolean | 'bad' = true;
    const calls = stubApi(() => mode);
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(within(table('People')).getByText('Unable to load data')).toBeTruthy());
    mode = 'bad';
    await userEvent.click(within(table('People')).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    await waitFor(() => expect(within(table('People')).getByText('Unable to load data')).toBeTruthy());
    expect(within(table('People')).queryByText('First 1')).toBeNull();
    mode = false;
    await userEvent.click(within(table('People')).getByRole('button', { name: 'Retry' }));
    await answered('People');
    expect(calls).toHaveLength(3);
    expect(calls[2]?.url.href).toBe(calls[0]?.url.href);
    expect(range()).toBe('1–25 of 208');
  }, 30_000);

  it.each(['no-total', 'one-incomplete', 'http-500'] as const)('an answer %s is the error state, with no row', async (mode) => {
    stubApi(() => mode);
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(within(table('People')).getByText('Unable to load data')).toBeTruthy());
    expect(within(table('People')).queryByText('First 1')).toBeNull();
  });

  it('the search is sent trimmed, and a blank one is no search', async () => {
    const calls = stubApi();
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await answered('People');
    const box = screen.getByRole('searchbox', { name: 'Search' });
    await userEvent.type(box, '  phone  {Enter}');
    await answered('People');
    expect(params(calls.at(-1)).q).toBe('phone');
    await userEvent.clear(box);
    await userEvent.type(box, '   {Enter}');
    await answered('People');
    expect(calls.at(-1)?.url.pathname).toBe('/users');
    expect(params(calls.at(-1)).q).toBeUndefined();
  }, 30_000);

  it('the rejection of an aborted request does not touch the newer answer', async () => {
    const answer = () => new Response(JSON.stringify({ users: [], total: 0 }), { status: 200 });
    // An aborted request here rejects late, after the newer one has answered.
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string, init?: RequestInit) =>
        input.includes('q=') || init?.signal?.aborted
          ? Promise.resolve(answer())
          : new Promise<Response>((_, reject) => {
              init?.signal?.addEventListener('abort', () => setTimeout(() => reject(new DOMException('Aborted', 'AbortError')), 50));
            }),
      ),
    );
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'a{Enter}');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    expect(busy('People')).toBe(false);
    expect(within(table('People')).queryByText('Unable to load data')).toBeNull();
  }, 30_000);

  it('a search before Connect still says it is not connected', async () => {
    const calls = stubApi();
    renderStory(stories.ServerSidePaginationPublicApi);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'phone{Enter}');
    expect(within(table('People')).getByText('Not connected: press Connect to load the people')).toBeTruthy();
    expect(within(table('People')).queryByText(/No results/)).toBeNull();
    expect(calls).toHaveLength(0);
  }, 30_000);
});
