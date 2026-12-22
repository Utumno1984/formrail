// The gestures of the `perf` gate (#1112): the names are the lines of perf-budget.json.
import { expect, type Locator, type Page } from '@playwright/test';
import type { Ctx, Gesture } from '../helpers/perf';

export const LIST_SIMPLE = 'internal-perf-fixtures--list-simple';
export const LIST_FULL = 'internal-perf-fixtures--list-full';
export const CALIBRATION = 'internal-perf-fixtures--calibration-hundred';
export const SHOWCASE = 'internal-perf-fixtures--showcase';
export const MEASURED_STORIES = [LIST_SIMPLE, LIST_FULL, SHOWCASE];
/** The showcase Docs page (#1112, part 7) and its first copy, the block of the page's primary story. */
export const SHOWCASE_DOCS = 'showcase-record-editing--docs';
const FIRST_COPY = '#anchor--primary--showcase-record-editing--record-editing';

// Scoped to the story: the preview iframe also holds the (hidden) tables of the Docs root.
const SEARCH_TEXT = 'SO-2026';
/**
 * The data rows: not the spacer that stands for the rows still pending (`<tr aria-hidden data-rop-pending>`,
 * `progressiveRows`), nor a filler row.
 */
export const DATA_ROWS = '#storybook-root table tbody tr:not([aria-hidden])';
/** A table of the page still mounting its rows over the next frames (`progressiveRows`). */
export const ROWS_PENDING = '[data-rop-rows-pending]';

/** The centre of a locator, read before the measured window. */
async function centre(locator: Locator): Promise<Ctx> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`no box for ${String(locator)}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
const click = async (page: Page, ctx: Ctx) => page.mouse.click(ctx.x ?? 0, ctx.y ?? 0);
const visible = (l: Locator) => l.isVisible();
const rowCount = (page: Page) => page.locator(DATA_ROWS).count();

/**
 * "Open" mounts a List Report of `rows` rows: the end state is every row in the table, none still pending (the rows after
 * the first 30 arrive over the next frames).
 */
export function openList(rows: number, full: boolean, args = ''): Gesture {
  return {
    name: `list-${rows}-${full ? 'full' : 'simple'}`,
    story: full ? LIST_FULL : LIST_SIMPLE,
    args: `rows:${rows}${args}`,
    rows: DATA_ROWS,
    rowCounters: true,
    // "Open" mounts the list in the click's own commit: the components before the first frame are a budget counter.
    firstFrame: 'click',
    prepare: (page) => centre(page.getByRole('button', { name: 'Open', exact: true })),
    act: click,
    done: async (page) => (await rowCount(page)) === rows && (await page.locator(ROWS_PENDING).count()) === 0,
  };
}

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name, exact: true });
const listShown = async (page: Page, module: string) =>
  (await nav(page, module).getAttribute('aria-current')) === 'page' && (await rowCount(page)) > 10;
const reference = (page: Page) => page.getByRole('textbox', { name: 'Customer reference', exact: true });
const firstOrder = (page: Page) => page.locator('a[data-record-id]').first();
const orderOpen = async (page: Page, ctx: Ctx) =>
  (await page.getByRole('heading', { level: 1, name: ctx.text, exact: true }).count()) === 1 && (await visible(reference(page)));

async function listReady(page: Page): Promise<void> {
  await page.locator(DATA_ROWS).nth(10).waitFor();
}

function tab(from: string, to: string, name: string): Gesture {
  return {
    name,
    story: SHOWCASE,
    query: `module=${from}`,
    rows: DATA_ROWS,
    prepare: async (page) => {
      await listReady(page);
      return centre(nav(page, to === 'customers' ? 'Customers' : 'Sales orders'));
    },
    act: click,
    done: (page) => listShown(page, to === 'customers' ? 'Customers' : 'Sales orders'),
  };
}

function keystroke(record: string): Gesture {
  return {
    name: `showcase-keystroke-${record}`,
    story: SHOWCASE,
    query: `module=sales-orders&record=${record}`,
    prepare: async (page) => {
      await reference(page).focus();
      return { text: await reference(page).inputValue() };
    },
    act: (page) => page.keyboard.press('x'),
    done: async (page, ctx) => (await reference(page).inputValue()) === `${ctx.text}x`,
  };
}

/**
 * Every story block of the Docs page is rendered (a placeholder or its story: Storybook renders them one after the other)
 * and the first copy shows its list.
 */
const docsReady = (page: Page) =>
  page.evaluate((first) => {
    const blocks = [...document.querySelectorAll('.sbdocs-content .sb-story')];
    const rendered = blocks.length > 0 && blocks.every((el) => !!el.firstElementChild?.firstElementChild || !!el.querySelector('[data-docs-lazy-placeholder]'));
    return rendered && document.querySelectorAll(`${first} a[data-record-id]`).length > 10;
  }, FIRST_COPY);

/**
 * The load of the showcase Docs page: from a light story, the preview shows the Docs page in the same document, as the
 * sidebar of Storybook does (the observers and the hook of the measure stay in place). The end state is the page at rest:
 * every story block rendered, the first copy's list shown; the nodes are counted after the quiet wait.
 */
const docsLoad: Gesture = {
  name: 'showcase-docs-load',
  story: CALIBRATION,
  // At CPU 4x the page takes several times the 15 s a gesture is given.
  doneWithinMs: 120_000,
  // The ticket budgets the DOM nodes at rest; the component count is not deterministic (Storybook renders the blocks
  // one after the other, with its own observers), so it is only reported.
  counters: ['nodes'],
  prepare: async (page) => {
    await page.getByRole('button', { name: 'Open', exact: true }).waitFor();
    return {};
  },
  act: (page) =>
    page.evaluate((id) => {
      const preview = (window as unknown as { __STORYBOOK_PREVIEW__: { onSetCurrentStory: (s: { storyId: string; viewMode: string }) => void } }).__STORYBOOK_PREVIEW__;
      preview.onSetCurrentStory({ storyId: id, viewMode: 'docs' });
    }, SHOWCASE_DOCS),
  done: docsReady,
};

/** A tab switch in the first copy of the Docs page: the same gesture as `showcase-tab-orders-to-customers` in the story. */
const docsTab: Gesture = {
  name: 'showcase-docs-tab-orders-to-customers',
  story: SHOWCASE_DOCS,
  viewMode: 'docs',
  rows: `${FIRST_COPY} table tbody tr`,
  prepare: async (page) => {
    await expect.poll(() => docsReady(page), { timeout: 120_000 }).toBe(true);
    return centre(page.locator(FIRST_COPY).getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Customers', exact: true }));
  },
  act: click,
  done: async (page) => {
    const link = page.locator(FIRST_COPY).getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Customers', exact: true });
    return (await link.getAttribute('aria-current')) === 'page' && (await page.locator(`${FIRST_COPY} table tbody tr`).count()) > 10;
  },
};

export const GESTURES: Gesture[] = [
  openList(20, false),
  openList(50, false),
  openList(200, false),
  openList(20, true),
  openList(50, true),
  openList(200, true),
  tab('sales-orders', 'customers', 'showcase-tab-orders-to-customers'),
  tab('customers', 'sales-orders', 'showcase-tab-customers-to-orders'),
  {
    name: 'showcase-open-order',
    story: SHOWCASE,
    query: 'module=sales-orders',
    prepare: async (page) => {
      await listReady(page);
      return { ...(await centre(firstOrder(page))), text: (await firstOrder(page).textContent()) ?? '' };
    },
    act: click,
    done: orderOpen,
  },
  {
    name: 'showcase-back-to-list',
    story: SHOWCASE,
    query: 'module=sales-orders',
    rows: DATA_ROWS,
    prepare: async (page) => {
      await listReady(page);
      const text = (await firstOrder(page).textContent()) ?? '';
      await firstOrder(page).click();
      await reference(page).waitFor();
      return { ...(await centre(page.getByRole('button', { name: 'Back to list' }))), text };
    },
    act: click,
    done: async (page, ctx) => (await rowCount(page)) > 10 && !(await orderOpen(page, ctx)),
  },
  keystroke('so-15'),
  keystroke('so-27'),
  {
    name: 'showcase-sort',
    story: SHOWCASE,
    query: 'module=sales-orders',
    rows: DATA_ROWS,
    prepare: async (page) => {
      await listReady(page);
      return centre(page.getByRole('button', { name: 'Total', exact: true }));
    },
    act: click,
    done: async (page) => (await page.getByRole('columnheader', { name: /Total/ }).getAttribute('aria-sort')) === 'descending',
  },
  {
    name: 'showcase-search',
    story: SHOWCASE,
    query: 'module=sales-orders',
    rows: DATA_ROWS,
    // A text almost every order number contains (197 of 200), typed at once and applied with Enter: the search is
    // applied (it is in the URL) and nearly every row stays, so the gesture measures what an applied search re-renders.
    prepare: async (page) => {
      await listReady(page);
      await page.getByRole('searchbox', { name: 'Search' }).focus();
      return { text: SEARCH_TEXT };
    },
    act: async (page, ctx) => {
      await page.keyboard.insertText(ctx.text ?? '');
      await page.keyboard.press('Enter');
    },
    done: async (page, ctx) =>
      new URL(page.url()).searchParams.get('sales-orders.q') === ctx.text && (await page.locator(`${DATA_ROWS} a[data-record-id]`).count()) === 197,
  },
  docsLoad,
  docsTab,
];

/**
 * The calibration fixture: "Open" renders 101 components and mounts 100 rows (10 more leaves `lateMs` later;
 * `silentCommits` commits without a DOM change, 200 ms apart).
 */
export function calibration(lateMs = 0, silentCommits = 0): Gesture {
  const args = [lateMs ? `lateMs:${lateMs}` : '', silentCommits ? `silentCommits:${silentCommits}` : ''].filter(Boolean).join(';');
  return {
    name: 'calibration',
    story: CALIBRATION,
    ...(args ? { args } : {}),
    rows: '[data-perf-row]',
    prepare: (page) => centre(page.getByRole('button', { name: 'Open', exact: true })),
    act: click,
    done: async (page) => (await page.locator('[data-perf-end]').count()) === 1,
  };
}
