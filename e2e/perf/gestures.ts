// The gestures of the `perf` gate (#1112): the names are the lines of perf-budget.json.
import { expect, type Locator, type Page } from '@playwright/test';
import { endState, readEndState, type Ctx, type Gesture } from '../helpers/perf';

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

// The end states run in the page (helpers/perf.ts `endState`): plain DOM reads, given their selectors as arguments. A
// link, a heading, a column header is told by its text, the accessible name the role queries of the set-up use; a field
// by the text of its label.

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
    done: endState((_, a) => document.querySelectorAll(a.rows).length === a.count && document.querySelector(a.pending) === null, {
      rows: DATA_ROWS,
      count: rows,
      pending: ROWS_PENDING,
    }),
  };
}

const nav = (page: Page, name: string) => page.getByRole('navigation', { name: 'Modules' }).getByRole('link', { name, exact: true });
/** In `scope`: the link `label` of the "Modules" bar is the current page and the list shows more than 10 rows. */
const listShown = (scope: string, label: string) =>
  endState(
    (_, a) => {
      const link = [...document.querySelectorAll(`${a.scope} nav[aria-label="Modules"] a`)].find((el) => el.textContent?.trim() === a.label);
      return link?.getAttribute('aria-current') === 'page' && document.querySelectorAll(`${a.scope} table tbody tr:not([aria-hidden])`).length > 10;
    },
    { scope, label },
  );
const REFERENCE = 'Customer reference';
const reference = (page: Page) => page.getByRole('textbox', { name: REFERENCE, exact: true });
const firstOrder = (page: Page) => page.locator('a[data-record-id]').first();
/**
 * The order `ctx.text` is open: one level-1 heading with its number, and the "Customer reference" field shown. With
 * `back`, the opposite and the list back (more than 10 rows).
 */
const orderOpen = (back: boolean) =>
  endState(
    (ctx, a) => {
      const headings = [...document.querySelectorAll('#storybook-root h1, #storybook-root [role="heading"][aria-level="1"]')];
      const label = [...document.querySelectorAll('#storybook-root label')].find((el) => el.textContent?.trim() === a.reference);
      const field = (label as HTMLLabelElement | undefined)?.control;
      const box = field?.getBoundingClientRect();
      const shown = !!field && !!box && box.width > 0 && box.height > 0 && getComputedStyle(field).visibility !== 'hidden';
      const open = headings.filter((el) => el.textContent?.trim() === ctx.text).length === 1 && shown;
      return a.back ? !open && document.querySelectorAll(a.rows).length > 10 : open;
    },
    { back, reference: REFERENCE, rows: DATA_ROWS },
  );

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
    done: listShown('#storybook-root', to === 'customers' ? 'Customers' : 'Sales orders'),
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
    done: endState(
      (ctx, a) => {
        const label = [...document.querySelectorAll('#storybook-root label')].find((el) => el.textContent?.trim() === a);
        return ((label as HTMLLabelElement | undefined)?.control as HTMLInputElement | null | undefined)?.value === `${ctx.text}x`;
      },
      REFERENCE,
    ),
  };
}

/**
 * Every story block of the Docs page is rendered (a placeholder or its story: Storybook renders them one after the other)
 * and the first copy shows its list.
 */
const docsReady = endState((_, first) => {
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
    await expect.poll(() => readEndState(page, docsReady), { timeout: 120_000 }).toBe(true);
    return centre(page.locator(FIRST_COPY).getByRole('navigation', { name: 'Modules' }).getByRole('link', { name: 'Customers', exact: true }));
  },
  act: click,
  done: listShown(FIRST_COPY, 'Customers'),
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
    done: orderOpen(false),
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
    done: orderOpen(true),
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
    done: endState(
      (_, a) => [...document.querySelectorAll(a)].find((el) => /Total/.test(el.textContent ?? ''))?.getAttribute('aria-sort') === 'descending',
      '#storybook-root th, #storybook-root [role="columnheader"]',
    ),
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
    done: endState(
      (ctx, rows) => new URL(location.href).searchParams.get('sales-orders.q') === ctx.text && document.querySelectorAll(`${rows} a[data-record-id]`).length === 197,
      DATA_ROWS,
    ),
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
    done: endState(() => document.querySelectorAll('[data-perf-end]').length === 1),
  };
}
