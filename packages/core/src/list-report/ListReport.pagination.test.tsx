import { StrictMode, useState, type ReactElement } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListReport, type ListReportLabels, type ListReportProps } from './ListReport';
import { defaultRange } from './ListReportPaginationRow';
import type { ListReportColumn, ListReportFilter } from './types';
import { useListReport } from './use-list-report';
import { useListReportScrollRestoration } from './use-list-report-scroll-restoration';
import type { ListReportTableStatus } from './ListReportTableShell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface Item {
  id: string;
  name: string;
  open: boolean;
}
const ALL: Item[] = Array.from({ length: 60 }, (_, i) => ({ id: `r${i + 1}`, name: `Item ${i + 1}`, open: i % 2 === 0 }));
const COLUMNS: ListReportColumn<Item>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];
const FILTERS: ListReportFilter<Item>[] = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open', predicate: (r) => r.open },
];
// Server-side pills: no predicate, the server filters.
const SERVER_FILTERS: ListReportFilter<Item>[] = FILTERS.map(({ id, label }) => ({ id, label }));
const NONE: Item[] = [];
const CLOSED = ALL.filter((r) => !r.open);
// One array per page: server-side a new `rows` is new data.
const PAGE_1 = ALL.slice(0, 25);
const PAGE_2 = ALL.slice(25, 50);
const PAGE_SMALL = ALL.slice(0, 5);

interface FrameProps {
  title?: string;
  status?: ListReportTableStatus;
  labels?: Partial<ListReportLabels>;
  loadingRowCount?: number;
  errorMessage?: string;
}

function ClientHost({ title = 'Invoices', pageSize = 25, rows = ALL, defaultFilter, ...frame }: FrameProps & { pageSize?: number; rows?: Item[]; defaultFilter?: string }) {
  const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, locale: 'en-US', paginated: true, pageSize, defaultFilter });
  return <ListReport title={title} table={table} {...frame} />;
}

interface ServerProps extends FrameProps {
  rows: Item[];
  rowCount?: number | null;
  hasNextPage?: boolean;
  defaultPage?: number;
  pageSize?: number;
  defaultFilter?: string;
  locale?: string;
  selectable?: boolean;
}

function ServerHost({ rows, rowCount, hasNextPage, defaultPage, pageSize = 25, defaultFilter, locale = 'en-US', selectable, title = 'Invoices', ...frame }: ServerProps) {
  const table = useListReport<Item>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: SERVER_FILTERS,
    locale,
    manualPagination: true,
    pageSize,
    defaultPage,
    defaultFilter,
    rowCount,
    hasNextPage,
    selectable,
  });
  return <ListReport title={title} table={table} {...frame} />;
}

function PlainHost({ rows, defaultFilter, title = 'Invoices', ...frame }: FrameProps & { rows: Item[]; defaultFilter?: string }) {
  const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS, locale: 'en-US', defaultFilter });
  return <ListReport title={title} table={table} {...frame} />;
}

const row = () => document.querySelector<HTMLElement>('[data-rop-pagination-row]');
const range = () => document.querySelector<HTMLElement>('[data-rop-range]')!;
const pager = (title = 'Invoices') => screen.getByRole('navigation', { name: `Pagination ${title}` });
const bodyRows = (title = 'Invoices') => within(screen.getByRole('table', { name: title })).getAllByRole('row').slice(1);
/** The row's markup with the generated ids replaced (two renders have two `useId` prefixes). */
const markup = (el: Element) => el.outerHTML.replace(/_r_[^"\s-]*_?|:r[0-9a-z]+:/g, 'ID');

describe('defaultRange', () => {
  const fmt = (n: number) => new Intl.NumberFormat('en-US').format(n);
  it('a known total, an unknown one, a single row', () => {
    expect(defaultRange(fmt)(26, 50, 1234)).toBe('26–50 of 1,234');
    expect(defaultRange(fmt)(26, 50, null)).toBe('26–50 of more than 50');
    expect(defaultRange(fmt)(51, 51, 51)).toBe('51 of 51');
    expect(defaultRange(fmt)(1, 1, null)).toBe('1 of more than 1');
  });
});

describe('ListReport pagination row', () => {
  it('row only when paginated: the same row client-side and server-side, none without pagination', () => {
    const { unmount } = render(<ClientHost pageSize={10} />);
    expect(row()).not.toBeNull();
    expect(range()).toHaveTextContent('1–10 of 60');
    expect(within(pager()).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    expect(bodyRows()).toHaveLength(10);
    const client = markup(row()!);
    unmount();

    const server = render(<ServerHost rows={ALL.slice(0, 10)} rowCount={60} pageSize={10} />);
    expect(markup(row()!)).toBe(client);
    expect(bodyRows()).toHaveLength(10);
    server.unmount();

    function Plain() {
      const table = useListReport<Item>({ rows: PAGE_SMALL, columns: COLUMNS, getRowId: (r) => r.id, filters: FILTERS });
      return <ListReport title="Invoices" table={table} />;
    }
    render(<Plain />);
    expect(row()).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(bodyRows()).toHaveLength(5);
  });

  it('takes the place of the count under the table while a pill narrows the list', () => {
    render(<ClientHost defaultFilter="open" />);
    expect(document.querySelector('[data-rop-count]')).toBeNull();
    expect(range()).toHaveTextContent('1–25 of 30');
  });

  it('landmark names: two reports, two names built from the title, each controlling its own table', () => {
    render(
      <>
        <ClientHost title="Invoices" />
        <ServerHost title="Customers" rows={ALL.slice(0, 25)} rowCount={60} />
      </>,
    );
    for (const title of ['Invoices', 'Customers']) {
      const controlled = document.getElementById(pager(title).getAttribute('aria-controls')!);
      expect(controlled).not.toBeNull();
      expect(within(controlled!).getByRole('table', { name: title })).toBeInTheDocument();
    }
    expect(pager('Invoices').getAttribute('aria-controls')).not.toBe(pager('Customers').getAttribute('aria-controls'));
  });

  it('labels.pagination renames the landmark and the buttons; labels.range gets the raw numbers', () => {
    const rangeLabel = vi.fn((first: number, last: number, total: number | null) => `${first}/${last}/${total}`);
    render(<ServerHost rows={ALL.slice(25, 50)} rowCount={1234} defaultPage={2} labels={{ pagination: { navigation: 'Pages', next: 'Forward' }, range: rangeLabel }} />);
    expect(screen.getByRole('navigation', { name: 'Pages Invoices' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forward' })).toBeInTheDocument();
    expect(range()).toHaveTextContent('26/50/1234');
  });

  it('numbers in the locale of the report', () => {
    render(<ServerHost rows={ALL.slice(0, 25)} rowCount={1234} locale="de-DE" />);
    expect(range()).toHaveTextContent('1–25 of 1.234');
  });

  it('unknown total: "of more than", then the rows up to the last page', () => {
    const { rerender } = render(<ServerHost rows={ALL.slice(0, 25)} rowCount={null} hasNextPage />);
    expect(range()).toHaveTextContent('1–25 of more than 25');
    act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
    rerender(<ServerHost rows={ALL.slice(25, 50)} rowCount={null} hasNextPage={false} />);
    expect(range()).toHaveTextContent('26–50 of 50');
  });

  it('a single known page: the control is hidden (its space stays), the range shown', () => {
    render(<ServerHost rows={ALL.slice(0, 10)} rowCount={10} />);
    expect(pager()).toHaveClass('invisible');
    expect(range()).not.toHaveClass('invisible');
    expect(range()).toHaveTextContent('1–10 of 10');
  });

  it('more than one page: the control is shown', () => {
    render(<ServerHost rows={ALL.slice(0, 25)} rowCount={26} />);
    expect(pager()).not.toHaveClass('invisible');
  });

  it('first load (rowCount undefined): the row is there, the range hidden, every control disabled', () => {
    const { rerender } = render(<ServerHost rows={NONE} status="loading" />);
    expect(row()).not.toBeNull();
    expect(range()).toHaveClass('invisible');
    expect(range().textContent).toBe('\u00a0');
    const buttons = within(pager()).getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) expect(button).toBeDisabled();
    rerender(<ServerHost rows={ALL.slice(0, 25)} rowCount={60} />);
    expect(within(pager()).getByRole('button', { name: 'Next page' })).toBeEnabled();
  });

  it('first load with an unknown total announced (hasNextPage true): the controls are not held', () => {
    render(<ServerHost rows={NONE} status="loading" rowCount={null} hasNextPage />);
    expect(within(pager()).getByRole('button', { name: 'Next page' })).toBeEnabled();
  });

  it('only the first load holds the controls: not with a count already known, nor with rows, nor once ready', () => {
    const { unmount } = render(<ServerHost rows={NONE} status="loading" rowCount={60} />);
    expect(within(pager()).getByRole('button', { name: 'Next page' })).toBeEnabled();
    unmount();
    const reload = render(<ServerHost rows={PAGE_2} status="loading" rowCount={null} hasNextPage={false} defaultPage={2} />);
    expect(within(pager()).getByRole('button', { name: 'Previous page' })).toBeEnabled();
    reload.unmount();
    render(<ServerHost rows={NONE} rowCount={null} hasNextPage={false} defaultPage={2} />);
    expect(within(pager()).getByRole('button', { name: 'Previous page' })).toBeEnabled();
  });

  it('a known count with no rows yet (back on the last page) does not hold the controls', () => {
    render(<ServerHost rows={NONE} status="loading" rowCount={60} defaultPage={3} />);
    expect(within(pager()).getByRole('button', { name: 'Previous page' })).toBeEnabled();
  });

  it('a later page that loads keeps its rows and its controls enabled', () => {
    render(<ServerHost rows={ALL.slice(25, 50)} rowCount={60} defaultPage={2} status="loading" />);
    expect(bodyRows()).toHaveLength(25);
    expect(screen.getByRole('table', { name: 'Invoices' }).parentElement).toHaveAttribute('aria-busy', 'true');
    expect(range()).toHaveTextContent('26–50 of 60');
    expect(within(pager()).getByRole('button', { name: 'Next page' })).toBeEnabled();
    expect(within(pager()).getByRole('button', { name: 'Previous page' })).toBeEnabled();
  });

  it('an error replaces the rows: no range, the control stays usable', () => {
    render(<ServerHost rows={ALL.slice(25, 50)} rowCount={60} defaultPage={2} status="error" />);
    expect(range()).toHaveClass('invisible');
    expect(range().textContent).toBe('\u00a0');
    expect(within(pager()).getByRole('button', { name: 'Previous page' })).toBeEnabled();
    expect(within(pager()).getByRole('button', { name: 'Page 3' })).toBeEnabled();
  });

  it('loadingRowCount is pageSize when paginated and not given; an explicit value or no pagination keep theirs', () => {
    const skeleton = () => screen.getByRole('table', { name: 'Invoices' }).querySelectorAll('tbody > tr').length;
    const { unmount } = render(<ServerHost rows={NONE} status="loading" pageSize={10} />);
    expect(skeleton()).toBe(10);
    unmount();
    const explicit = render(<ServerHost rows={NONE} status="loading" pageSize={10} loadingRowCount={3} />);
    expect(skeleton()).toBe(3);
    explicit.unmount();
    function Plain() {
      const table = useListReport<Item>({ rows: NONE, columns: COLUMNS, getRowId: (r) => r.id });
      return <ListReport title="Invoices" table={table} status="loading" />;
    }
    render(<Plain />);
    expect(skeleton()).toBe(5);
  });

  describe('edge cases', () => {
    it('rowCount 0 without a filter: "No data", nothing to page', () => {
      render(<ServerHost rows={NONE} rowCount={0} />);
      expect(screen.getByText('No data')).toBeInTheDocument();
      expect(pager()).toHaveClass('invisible');
      expect(range()).toHaveClass('invisible');
    });

    it('rowCount 0 with an active filter: "No results"', () => {
      render(<ServerHost rows={NONE} rowCount={0} defaultFilter="open" />);
      expect(screen.getByText('No results for the current filters')).toBeInTheDocument();
      expect(screen.queryByText('No data')).toBeNull();
    });

    it('hasNextPage true on a page that comes back empty: "No results", Previous usable', async () => {
      render(<ServerHost rows={NONE} rowCount={null} hasNextPage defaultPage={2} />);
      expect(screen.getByText('No results for the current filters')).toBeInTheDocument();
      const previous = within(pager()).getByRole('button', { name: 'Previous page' });
      expect(previous).toBeEnabled();
      await userEvent.click(previous);
      expect(within(pager()).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');
    });

    it('the first page empty with no filter is still "No data" (only a later page is "No results")', () => {
      render(<ServerHost rows={NONE} rowCount={null} hasNextPage={false} />);
      expect(screen.getByText('No data')).toBeInTheDocument();
    });

    it('pageSize 1: one row a page, "2 of 3"', () => {
      render(<ServerHost rows={ALL.slice(1, 2)} rowCount={3} pageSize={1} defaultPage={2} />);
      expect(bodyRows()).toHaveLength(1);
      expect(range()).toHaveTextContent('2 of 3');
    });

    it('a selectable table: the range starts where the first text column does', () => {
      render(<ServerHost rows={ALL.slice(0, 25)} rowCount={60} selectable />);
      expect(range().className).toMatch(/ps-3\.75/);
    });
  });

  describe('narrow row', () => {
    // The form follows the width of the row in CSS (a container query under 20rem): both forms are in the markup, each
    // slot of one form only carrying the class that hides it in the other. jsdom applies no CSS: read the classes.
    const formOf = (which: 'wide' | 'narrow') =>
      Array.from(pager().querySelectorAll('li'))
        .filter((li) => !li.classList.contains(which === 'wide' ? 'hidden' : '@max-[20rem]/list-report-pages:hidden'))
        .map((li) => li.textContent)
        .filter((text) => text !== '');
    const pageButtons = () => within(pager()).getAllByRole('button', { name: /^Page \d+$/ }).map((b) => b.textContent);

    it('under 20rem no sibling of the current page, so the control keeps one line; from 20rem one on each side', () => {
      render(<ServerHost rows={ALL.slice(100, 125)} rowCount={1000} defaultPage={5} />);
      expect(formOf('narrow')).toEqual(['1', '…', '5', '…', '40']);
      expect(formOf('wide')).toEqual(['1', '…', '4', '5', '6', '…', '40']);
      expect(within(pager()).getAllByRole('listitem').filter((li) => li.className.includes('@max-[20rem]/list-report-pages:list-item'))).toEqual([]);
    });

    it('near the start each form has its own ellipsis: the narrow one hides 2 and 3, the wide one shows them', () => {
      render(<ServerHost rows={ALL.slice(75, 100)} rowCount={1000} defaultPage={4} />);
      expect(formOf('narrow')).toEqual(['1', '…', '4', '…', '40']);
      expect(formOf('wide')).toEqual(['1', '2', '3', '4', '5', '…', '40']);
      // The slots of the narrow form only are ellipses, out of the accessibility tree: the buttons are those of the wide form.
      expect(pageButtons()).toEqual(['1', '2', '3', '4', '5', '40']);
    });

    it('the slots of the narrow form only are hidden by default (no container query support: the wide form)', () => {
      render(<ServerHost rows={ALL.slice(75, 100)} rowCount={1000} defaultPage={4} />);
      const narrowOnly = Array.from(pager().querySelectorAll('li')).filter((li) => li.classList.contains('hidden'));
      expect(narrowOnly).toHaveLength(1);
      expect(narrowOnly[0]!.className).toMatch(/(^| )@max-\[20rem\]\/list-report-pages:list-item( |$)/);
      expect(narrowOnly[0]).toHaveAttribute('aria-hidden', 'true');
    });

    it('no internal prop of the control reaches the DOM', () => {
      render(<ServerHost rows={ALL.slice(100, 125)} rowCount={1000} defaultPage={5} />);
      expect(pager().getAttributeNames().filter((name) => /narrow/i.test(name))).toEqual([]);
      expect(pager().outerHTML).not.toMatch(/narrowform|\[object Object\]/i);
    });

    it('server rendering: the markup of the row is the one the client keeps after hydration, also on a narrow row', async () => {
      // A row laid out under 20rem: the measure the row used to take before paint would now change nothing.
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-rop-pagination-row') ? 300 : 0;
      });
      const host = <ServerHost rows={ALL.slice(100, 125)} rowCount={1000} defaultPage={5} />;
      const el = document.createElement('div');
      el.innerHTML = renderToString(host);
      document.body.append(el);
      const serverRow = el.querySelector('[data-rop-pagination-row]')!.outerHTML;
      expect(serverRow).toContain('aria-label="Page 4"');
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      let root: ReturnType<typeof hydrateRoot> | undefined;
      await act(async () => {
        root = hydrateRoot(el, host, { onRecoverableError: (e) => console.error(e) });
      });
      expect(error).not.toHaveBeenCalled();
      expect(el.querySelector('[data-rop-pagination-row]')!.outerHTML).toBe(serverRow);
      act(() => root!.unmount());
      el.remove();
    });
  });

  describe('scroller on page change', () => {
    const scroller = () => screen.getByRole('table', { name: 'Invoices' }).parentElement as HTMLElement;

    it('coming back to page 3 from a record: the restored position wins over the return to the top, a later page still resets', () => {
      // The position of page 3, saved before the user opened a record; the report mounts again with no rows, then
      // the rows of page 3 arrive with `ready` (scroll restoration and the return to the top look at the same commit).
      const storage = { getItem: vi.fn(() => JSON.stringify({ top: 300, left: 0 })), setItem: vi.fn(), removeItem: vi.fn() };
      function Back({ rows, ready }: { rows: Item[]; ready: boolean }) {
        const table = useListReport<Item>({
          rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', manualPagination: true, pageSize: 25, defaultPage: 3, rowCount: 60,
        });
        const scroll = useListReportScrollRestoration({ key: 'invoices', ready, storage });
        return <ListReport title="Invoices" table={table} status={ready ? 'ready' : 'loading'} scrollerRef={scroll.ref} />;
      }
      const { rerender } = render(<Back rows={NONE} ready={false} />);
      expect(scroller().scrollTop).toBe(0);
      rerender(<Back rows={ALL.slice(50, 60)} ready />);
      expect(range()).toHaveTextContent('51–60 of 60');
      expect(scroller().scrollTop).toBe(300);
      // A render with the same rows: nothing moves.
      rerender(<Back rows={ALL.slice(50, 60)} ready />);
      expect(scroller().scrollTop).toBe(300);
      // A real page change after it: back to the top when its rows arrive.
      act(() => within(pager()).getByRole('button', { name: 'Previous page' }).click());
      rerender(<Back rows={ALL.slice(25, 50)} ready />);
      expect(scroller().scrollTop).toBe(0);
    });

    it('coming back with the rows of another page shown first (a cache): the restored position still wins', () => {
      // The rows of page 1 on screen while page 3 loads: their replacement is a page change for the table, and its
      // return to the top runs before the restoration of the same commit, never after it.
      const storage = { getItem: vi.fn(() => JSON.stringify({ top: 300, left: 0 })), setItem: vi.fn(), removeItem: vi.fn() };
      function Back({ rows, ready }: { rows: Item[]; ready: boolean }) {
        const table = useListReport<Item>({
          rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', manualPagination: true, pageSize: 25, rowCount: 60,
        });
        const scroll = useListReportScrollRestoration({ key: 'invoices', ready, storage });
        return <ListReport title="Invoices" table={table} status={ready ? 'ready' : 'loading'} scrollerRef={scroll.ref} />;
      }
      const { rerender } = render(<Back rows={PAGE_1} ready={false} />);
      act(() => within(pager()).getByRole('button', { name: 'Page 3' }).click());
      rerender(<Back rows={ALL.slice(50, 60)} ready />);
      expect(range()).toHaveTextContent('51–60 of 60');
      expect(scroller().scrollTop).toBe(300);
    });

    it('goes back to the top when the rows of another page arrive, not at mount nor while the page loads', () => {
      const { rerender } = render(<ServerHost rows={PAGE_1} rowCount={60} />);
      scroller().scrollTop = 300;
      expect(scroller().scrollTop).toBe(300);
      rerender(<ServerHost rows={PAGE_1} rowCount={60} />);
      expect(scroller().scrollTop).toBe(300);
      act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
      rerender(<ServerHost rows={PAGE_1} rowCount={60} status="loading" />);
      expect(scroller().scrollTop).toBe(300);
      rerender(<ServerHost rows={PAGE_2} rowCount={60} />);
      expect(scroller().scrollTop).toBe(0);
    });

    it('a page with no rows in between: the next rows still go back to the top', () => {
      const { rerender } = render(<ServerHost rows={PAGE_1} rowCount={60} />);
      act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
      rerender(<ServerHost rows={PAGE_2} rowCount={60} />);
      scroller().scrollTop = 300;
      rerender(<ServerHost rows={NONE} rowCount={0} />);
      scroller().scrollTop = 300;
      rerender(<ServerHost rows={PAGE_1} rowCount={60} />);
      expect(scroller().scrollTop).toBe(0);
    });

    it('not at mount in StrictMode (effects run twice)', () => {
      const set = vi.spyOn(Element.prototype, 'scrollTop', 'set');
      render(
        <StrictMode>
          <ServerHost rows={PAGE_2} rowCount={60} defaultPage={2} />
        </StrictMode>,
      );
      expect(set).not.toHaveBeenCalled();
    });

    it('not when the first rows arrive after mount (scroll restoration on the way back)', () => {
      const { rerender } = render(<ServerHost rows={NONE} status="loading" defaultPage={3} />);
      scroller().scrollTop = 300;
      rerender(<ServerHost rows={ALL.slice(50, 60)} rowCount={60} defaultPage={3} />);
      expect(scroller().scrollTop).toBe(300);
    });
  });
});

describe('ListReport selection with pagination', () => {
  function SelectableHost({
    server = false, rows = ALL, pageSize = 25, defaultPage, rowCount, defaultFilter, paginated = true, onSelectedIdsChange, labels,
  }: {
    server?: boolean;
    rows?: Item[];
    pageSize?: number;
    defaultPage?: number;
    rowCount?: number | null;
    defaultFilter?: string;
    paginated?: boolean;
    onSelectedIdsChange?: (ids: ReadonlySet<string>) => void;
    labels?: Partial<ListReportLabels>;
  }) {
    const table = useListReport<Item>({
      rows,
      columns: COLUMNS,
      getRowId: (r) => r.id,
      filters: server ? SERVER_FILTERS : FILTERS,
      locale: 'en-US',
      selectable: true,
      onSelectedIdsChange,
      defaultFilter,
      ...(server ? { manualPagination: true, pageSize, defaultPage, rowCount } : paginated ? { paginated: true, pageSize, defaultPage } : {}),
    });
    return <ListReport title="Invoices" table={table} labels={labels} />;
  }
  const bar = () => document.querySelector('[data-rop-selection-count]')?.textContent ?? null;
  const box = (name: string) => screen.getByRole('checkbox', { name: `Select ${name}` });
  const header = () => screen.getByRole('checkbox', { name: 'Select all rows on this page' });
  const go = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(within(pager()).getByRole('button', { name }));
  const checkedOnPage = () => bodyRows().filter((r) => within(r).getByRole('checkbox').matches(':checked')).length;

  describe('selection on other pages', () => {
    it('client-side: "3 selected (2 on other pages)", the second part dropped when there are none', async () => {
      const user = userEvent.setup();
      render(<SelectableHost />);
      await user.click(box('Item 1'));
      await user.click(box('Item 2'));
      expect(bar()).toBe('2 selected');
      await go(user, 'Next page');
      expect(bar()).toBe('2 selected (2 on other pages)');
      await user.click(box('Item 26'));
      expect(bar()).toBe('3 selected (2 on other pages)');
      await go(user, 'Previous page');
      expect(box('Item 1')).toBeChecked();
      expect(box('Item 2')).toBeChecked();
      expect(bar()).toBe('3 selected (1 on other pages)');
      await user.click(box('Item 1'));
      await user.click(box('Item 2'));
      // Only page 2 is left: the bar is there, on page 1, with the row of page 2.
      expect(bar()).toBe('1 selected (1 on other pages)');
      await go(user, 'Next page');
      expect(bar()).toBe('1 selected');
    });

    it('server-side: the bar stays on a page without the selected rows and counts them', async () => {
      const user = userEvent.setup();
      const onSelectedIdsChange = vi.fn();
      const { rerender } = render(<SelectableHost server rows={PAGE_1} rowCount={60} onSelectedIdsChange={onSelectedIdsChange} />);
      await user.click(box('Item 1'));
      await user.click(box('Item 2'));
      await go(user, 'Next page');
      rerender(<SelectableHost server rows={PAGE_2} rowCount={60} onSelectedIdsChange={onSelectedIdsChange} />);
      expect(bar()).toBe('2 selected (2 on other pages)');
      await user.click(box('Item 26'));
      expect(bar()).toBe('3 selected (2 on other pages)');
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['r1', 'r2', 'r26']));
      await go(user, 'Previous page');
      rerender(<SelectableHost server rows={PAGE_1} rowCount={60} onSelectedIdsChange={onSelectedIdsChange} />);
      expect(box('Item 1')).toBeChecked();
      expect(box('Item 2')).toBeChecked();
      expect(bar()).toBe('3 selected (1 on other pages)');
    });

    it('with ids hidden by the filters too, both are said; labels.selectionOtherPages gets the raw numbers', async () => {
      const user = userEvent.setup();
      // Open: the odd items (1, 3, 5, ...); pages of 10 of them.
      const { unmount } = render(<SelectableHost pageSize={10} />);
      await user.click(box('Item 2'));
      await user.click(box('Item 3'));
      await go(user, 'Next page');
      await user.click(box('Item 11'));
      await user.click(screen.getByRole('radio', { name: 'Open' }));
      // Item 2 is hidden by the pill; items 3 and 11 are on page 1 of the open ones (1, 3, ... 19).
      expect(bar()).toBe('2 selected (1 hidden by filters)');
      await go(user, 'Next page');
      expect(bar()).toBe('2 selected (2 on other pages, 1 hidden by filters)');
      unmount();

      const selectionOtherPages = vi.fn((selected: number, other: number, hidden: number) => `${selected}/${other}/${hidden}`);
      render(<SelectableHost pageSize={10} labels={{ selectionOtherPages }} />);
      await user.click(box('Item 1'));
      expect(bar()).toBe('1 selected');
      expect(selectionOtherPages).not.toHaveBeenCalled();
      await go(user, 'Next page');
      expect(bar()).toBe('1/1/0');
    });

    it('numbers in the locale of the report', async () => {
      function Big() {
        const rows = Array.from({ length: 1200 }, (_, i) => ({ id: `r${i + 1}`, name: `Item ${i + 1}`, open: true }));
        const table = useListReport<Item>({
          rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'de-DE', selectable: true, paginated: true, pageSize: 10,
          defaultSelectedIds: new Set(rows.slice(0, 1100).map((r) => r.id)),
        });
        return <ListReport title="Invoices" table={table} />;
      }
      render(<Big />);
      expect(bar()).toBe('1.100 selected (1.090 on other pages)');
    });
  });

  describe('select all on this page', () => {
    it('is named "Select all rows on this page" when paginated, in both modes; "Select all results" without pagination', () => {
      const { unmount } = render(<SelectableHost />);
      expect(header()).toBeTruthy();
      expect(screen.queryByRole('checkbox', { name: 'Select all results' })).toBeNull();
      unmount();
      const server = render(<SelectableHost server rows={PAGE_1} rowCount={60} />);
      expect(header()).toBeTruthy();
      server.unmount();
      render(<SelectableHost paginated={false} />);
      expect(screen.getByRole('checkbox', { name: 'Select all results' })).toBeTruthy();
      expect(screen.queryByRole('checkbox', { name: 'Select all rows on this page' })).toBeNull();
    });

    it('client-side: selects, then clears, only the current page; the ids of the other pages stay', async () => {
      const user = userEvent.setup();
      const onSelectedIdsChange = vi.fn();
      render(<SelectableHost onSelectedIdsChange={onSelectedIdsChange} />);
      await user.click(box('Item 1'));
      await go(user, 'Next page');
      expect(header()).not.toBeChecked();
      expect(header()).not.toBePartiallyChecked();
      await user.click(header());
      expect(checkedOnPage()).toBe(25);
      expect(header()).toBeChecked();
      expect(bar()).toBe('26 selected (1 on other pages)');
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['r1', ...PAGE_2.map((r) => r.id)]));
      await user.click(box('Item 30'));
      expect(header()).toBePartiallyChecked();
      // Partly selected: the page is completed.
      await user.click(header());
      expect(checkedOnPage()).toBe(25);
      await user.click(header());
      expect(checkedOnPage()).toBe(0);
      expect(bar()).toBe('1 selected (1 on other pages)');
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['r1']));
      await go(user, 'Previous page');
      expect(box('Item 1')).toBeChecked();
      expect(header()).toBePartiallyChecked();
    });

    it('server-side: the same, on the rows the server sent', async () => {
      const user = userEvent.setup();
      const onSelectedIdsChange = vi.fn();
      const { rerender } = render(<SelectableHost server rows={PAGE_1} rowCount={60} onSelectedIdsChange={onSelectedIdsChange} />);
      await user.click(box('Item 1'));
      await go(user, 'Next page');
      rerender(<SelectableHost server rows={PAGE_2} rowCount={60} onSelectedIdsChange={onSelectedIdsChange} />);
      await user.click(header());
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['r1', ...PAGE_2.map((r) => r.id)]));
      expect(bar()).toBe('26 selected (1 on other pages)');
      await user.click(header());
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(['r1']));
      expect(bar()).toBe('1 selected (1 on other pages)');
    });

    it('disabled while the page has no row (first load); labels.selectAllOnPage renames it', () => {
      const { unmount } = render(<SelectableHost server rows={NONE} rowCount={undefined} />);
      expect(header()).toBeDisabled();
      unmount();
      render(<SelectableHost labels={{ selectAllOnPage: 'Whole page' }} />);
      expect(screen.getByRole('checkbox', { name: 'Whole page' })).toBeEnabled();
    });

    it('disabled on a controlled page beyond the last one: no row on the page, although there are results', () => {
      function Beyond() {
        const table = useListReport<Item>({ rows: ALL, columns: COLUMNS, getRowId: (r) => r.id, selectable: true, paginated: true, pageSize: 25, page: 9 });
        return <ListReport title="Invoices" table={table} />;
      }
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      render(<Beyond />);
      expect(header()).toBeDisabled();
    });

    it('a label explicitly undefined keeps the default name', () => {
      render(<SelectableHost labels={{ selectAllOnPage: undefined }} />);
      expect(header()).toBeTruthy();
    });
  });

  describe('"Select all N results" (client-side pagination)', () => {
    const action = () => document.querySelector<HTMLButtonElement>('[data-rop-select-all-results]');
    // With client-side pagination the action is out of the layout while not offered: its line has the `hidden` attribute.
    const offered = () => action() !== null && action()!.style.visibility !== 'hidden' && action()!.closest('[hidden]') === null;

    it('offered once the whole page is selected and other results are not: it selects every page, at every width', async () => {
      const user = userEvent.setup();
      const onSelectedIdsChange = vi.fn();
      render(<SelectableHost onSelectedIdsChange={onSelectedIdsChange} />);
      await user.click(box('Item 1'));
      // A part of the page: the action is not offered, and out of the layout (it takes no room from the count).
      expect(action()).not.toBeNull();
      expect(offered()).toBe(false);
      expect(action()).not.toBeVisible();
      await user.click(header());
      expect(offered()).toBe(true);
      const button = screen.getByRole('button', { name: 'Select all 60 results' });
      expect(button).toBe(action());
      // The bar has an action, though the consumer gave none.
      expect(button.closest('[data-rop-selection-bar]')).toHaveAttribute('data-rop-bulk-actions', 'true');
      // Not hidden below 640px: with pagination the header checkbox selects only the page.
      expect(button.closest('[data-rop-select-all-line]')?.parentElement?.className).not.toContain('max-sm:[&>[data-rop-select-all-results]]:hidden');
      // A shorter text below 640px; the name stays the long one, which starts with it.
      expect(button.querySelector('.sm\\:hidden')?.textContent).toBe('Select all 60');
      expect(button.querySelector('.max-sm\\:hidden')?.textContent).toBe('Select all 60 results');
      await user.click(button);
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(ALL.map((r) => r.id)));
      expect(bar()).toBe('60 selected (35 on other pages)');
      expect(offered()).toBe(false);
      // The action hides itself: the focus goes to the header checkbox, not to the body.
      expect(header()).toHaveFocus();
    });

    it('offered on any page whose rows are all selected; not when every result already is', async () => {
      const user = userEvent.setup();
      render(<SelectableHost />);
      await go(user, 'Page 3');
      // The last page: 10 rows.
      await user.click(header());
      expect(offered()).toBe(true);
      expect(bar()).toBe('10 selected');
      await user.click(action()!);
      expect(bar()).toBe('60 selected (50 on other pages)');
      expect(offered()).toBe(false);
      await user.click(box('Item 55'));
      expect(offered()).toBe(false);
    });

    it('counts the current results only: ids hidden by the filters are neither counted nor added', async () => {
      const user = userEvent.setup();
      const onSelectedIdsChange = vi.fn();
      render(<SelectableHost defaultFilter="open" pageSize={10} onSelectedIdsChange={onSelectedIdsChange} />);
      await user.click(header());
      await user.click(screen.getByRole('button', { name: 'Select all 30 results' }));
      expect(onSelectedIdsChange).toHaveBeenLastCalledWith(new Set(ALL.filter((r) => r.open).map((r) => r.id)));
    });

    it('a single page of results: never offered (the page is every result)', async () => {
      const user = userEvent.setup();
      render(<SelectableHost rows={PAGE_SMALL} />);
      await user.click(header());
      expect(offered()).toBe(false);
    });

    it('not there server-side (the ids of the other pages are not known) nor without pagination', async () => {
      const user = userEvent.setup();
      const { unmount } = render(<SelectableHost server rows={PAGE_1} rowCount={60} />);
      await user.click(header());
      expect(action()).toBeNull();
      unmount();
      render(<SelectableHost paginated={false} />);
      await user.click(screen.getByRole('checkbox', { name: 'Select all results' }));
      await user.click(box('Item 1'));
      expect(action()).toBeNull();
    });

    it('labels: both texts get the raw number; a custom long text without a short one is used at every width', async () => {
      const user = userEvent.setup();
      const { unmount } = render(
        <SelectableHost labels={{ selectAllResultsAction: (n) => `Choose all ${n} rows`, selectAllResultsActionShort: (n) => `All ${n}` }} />,
      );
      await user.click(header());
      const button = screen.getByRole('button', { name: 'Choose all 60 rows' });
      expect(button.querySelector('.sm\\:hidden')?.textContent).toBe('All 60');
      unmount();
      render(<SelectableHost labels={{ selectAllResultsAction: (n) => `Choose all ${n} rows` }} />);
      await user.click(header());
      const only = screen.getByRole('button', { name: 'Choose all 60 rows' });
      expect(only).not.toHaveAttribute('aria-label');
      expect(only.querySelector('.sm\\:hidden')).toBeNull();
      expect(only).toHaveTextContent(/^Choose all 60 rows$/);
    });

    it('numbers in the locale of the report', async () => {
      function German() {
        const rows = Array.from({ length: 1500 }, (_, i) => ({ id: `g${i}`, name: `G ${i}`, open: true }));
        const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'de-DE', selectable: true, paginated: true, pageSize: 25 });
        return <ListReport title="Invoices" table={table} />;
      }
      const user = userEvent.setup();
      render(<German />);
      await user.click(header());
      const button = screen.getByRole('button', { name: 'Select all 1.500 results' });
      expect(button.querySelector('.sm\\:hidden')?.textContent).toBe('Select all 1.500');
    });

    describe('the focus when it goes away because of a change from outside', () => {
      const page = (n: number) => ALL.slice(0, n).map((r) => r.id);
      function Controlled({ ids, rows = ALL, outsideHidden }: { ids: readonly string[] | ReadonlySet<string>; rows?: Item[]; outsideHidden?: boolean }) {
        const table = useListReport<Item>({
          rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true, paginated: true, pageSize: 25, selectedIds: ids instanceof Set ? ids : new Set(ids),
        });
        return (
          <>
            <div hidden={outsideHidden}>
              <input aria-label="Outside" />
            </div>
            <ListReport title="Invoices" table={table} bulkActions={() => <button type="button">Archive</button>} />
          </>
        );
      }
      const line = () => document.querySelector<HTMLElement>('[data-rop-select-all-line]');
      const changes: [string, { ids: readonly string[]; rows?: Item[] }][] = [
        ['everything selected', { ids: ALL.map((r) => r.id) }],
        ['a row removed from the selection', { ids: page(24) }],
        ['other rows on the page', { ids: page(25), rows: [...ALL].reverse() }],
      ];

      it.each(changes)('%s, with the focus on it: the header checkbox of the table', (_, next) => {
        const { rerender } = render(<Controlled ids={page(25)} />, { wrapper: StrictMode });
        act(() => action()!.focus());
        expect(action()).toHaveFocus();
        rerender(<Controlled {...next} />);
        expect(line()).toHaveAttribute('hidden');
        expect(header()).toHaveFocus();
      });

      it('other rows on the page and the very same `Set` of ids, with the focus on it: the header checkbox of the table', () => {
        const same: ReadonlySet<string> = new Set(page(25));
        const { rerender } = render(<Controlled ids={same} />);
        act(() => action()!.focus());
        expect(action()).toHaveFocus();
        rerender(<Controlled ids={same} rows={[...ALL].reverse()} />);
        expect(line()).toHaveAttribute('hidden');
        expect(header()).toHaveFocus();
      });

      it.each(changes)('%s, with the focus elsewhere: it does not move', (_, next) => {
        const { rerender } = render(<Controlled ids={page(25)} />);
        for (const el of [screen.getByRole('button', { name: 'Archive' }), screen.getByRole('textbox', { name: 'Outside' })]) {
          act(() => action()!.focus());
          act(() => el.focus());
          rerender(<Controlled {...next} />);
          expect(line()).toHaveAttribute('hidden');
          expect(el).toHaveFocus();
          rerender(<Controlled ids={page(25)} />);
        }
      });

      it('the focus on a field of the page that is hidden by the same change: not the business of the report', () => {
        const { rerender } = render(<Controlled ids={page(25)} />);
        const field = screen.getByRole('textbox', { name: 'Outside' });
        act(() => action()!.focus());
        act(() => field.focus());
        rerender(<Controlled ids={page(24)} outsideHidden />);
        expect(field).toHaveFocus();
      });

      it('the selection cleared, the whole bar with it: the header checkbox, as before', () => {
        const { rerender } = render(<Controlled ids={page(25)} />);
        act(() => action()!.focus());
        rerender(<Controlled ids={[]} />);
        expect(line()).toBeNull();
        expect(header()).toHaveFocus();
      });

      it('still offered after the change: the focus stays on it', () => {
        const { rerender } = render(<Controlled ids={page(25)} />);
        act(() => action()!.focus());
        rerender(<Controlled ids={page(30)} />);
        expect(line()).not.toHaveAttribute('hidden');
        expect(action()).toHaveFocus();
      });
    });

    describe('a line of its own at the bottom of the bar, at every width', () => {
      const line = () => document.querySelector<HTMLElement>('[data-rop-select-all-line]')!;
      const selectionBar = () => document.querySelector<HTMLElement>('[data-rop-selection-bar]')!;
      const count = () => document.querySelector<HTMLElement>('[data-rop-selection-count]')!;
      const row = () => count().parentElement!;
      const slot = () => screen.getByRole('button', { name: 'Archive' }).parentElement!;
      const archive = () => <button type="button">Archive</button>;
      const ITEMS = [{ id: 'approve', label: 'Approve', onSelect: () => {} }];

      function WithActions({ bulkActions, items = false, server = false }: { bulkActions?: ListReportProps<Item>['bulkActions']; items?: boolean; server?: boolean }) {
        const table = useListReport<Item>({
          rows: server ? PAGE_1 : ALL, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true,
          ...(server ? { manualPagination: true, rowCount: 60, pageSize: 25 } : { paginated: true }),
        });
        return <ListReport title="Invoices" table={table} bulkActions={bulkActions} bulkActionItems={items ? () => ITEMS : undefined} />;
      }

      it('not offered: out of the layout; offered: the last child of the bar; the row of the bar is the same box', async () => {
        const user = userEvent.setup();
        render(<WithActions bulkActions={archive} />);
        await user.click(box('Item 1'));
        const atRest = { bar: selectionBar().className, row: row().className, slot: slot().className, node: slot() };
        expect(line()).toHaveAttribute('hidden');
        expect(line().className).toBe('');
        await user.click(header());
        expect(line()).not.toHaveAttribute('hidden');
        expect(line().className).toBe('flex ps-11.5');
        expect(line().parentElement).toBe(selectionBar());
        expect(selectionBar().lastElementChild).toBe(line());
        // A box at every width: nothing of the row changes with the line.
        expect({ bar: selectionBar().className, row: row().className, slot: slot().className, node: slot() }).toEqual(atRest);
        expect(selectionBar()).toHaveClass('flex-col', 'items-stretch');
        expect(selectionBar().innerHTML).not.toMatch(/(^|[\s":])(contents|order-)/);
        // Not in the slot: its own touch height.
        expect(action()!.className).toContain('pointer-coarse:min-h-11');
        await user.click(action()!);
        expect(line()).toHaveAttribute('hidden');
        expect({ bar: selectionBar().className, row: row().className, slot: slot().className, node: slot() }).toEqual(atRest);
      });

      it.each([
        ['bulkActions', { bulkActions: archive }, ['Clear selection', 'Archive', 'Select all 60 results']],
        ['bulkActionItems', { items: true }, ['Clear selection', 'Approve', 'Select all 60 results']],
        ['both', { bulkActions: archive, items: true }, ['Clear selection', 'Archive', 'Approve', 'Select all 60 results']],
        ['no action', {}, ['Clear selection', 'Select all 60 results']],
      ])('%s: DOM order = Tab order, "Select all N results" last', async (_, props, names) => {
        const user = userEvent.setup();
        render(<WithActions {...props} />);
        await user.click(header());
        const nameOf = (el: Element | null) => el?.getAttribute('aria-label') ?? el?.textContent;
        expect(within(selectionBar()).getAllByRole('button').map(nameOf)).toEqual(names);
        act(() => screen.getByRole('button', { name: 'Clear selection' }).focus());
        const visited = [nameOf(document.activeElement)];
        for (let n = 1; n < names.length; n += 1) {
          await user.tab();
          visited.push(nameOf(document.activeElement));
        }
        expect(visited).toEqual(names);
      });

      it('no empty slot without actions of the consumer, nor while they render nothing', async () => {
        const user = userEvent.setup();
        const { rerender } = render(<WithActions />);
        await user.click(header());
        // The button that clears and the count.
        expect(row().children).toHaveLength(2);
        rerender(<WithActions bulkActions={() => null} />);
        expect(row().children).toHaveLength(2);
        rerender(<WithActions bulkActions={archive} />);
        expect(row().children).toHaveLength(3);
        expect(row().lastElementChild).toBe(slot());
      });

      it('without pagination the count and the actions share the one line, which below 640px wraps only when they do not fit (#1161)', async () => {
        const user = userEvent.setup();
        function Unpaged() {
          const table = useListReport<Item>({ rows: PAGE_SMALL, columns: COLUMNS, getRowId: (r) => r.id, selectable: true });
          return <ListReport title="Invoices" table={table} bulkActions={archive} bulkActionItems={() => ITEMS} />;
        }
        render(<Unpaged />);
        await user.click(box('Item 1'));
        expect(count().parentElement).toBe(selectionBar());
        expect(slot().parentElement).toBe(selectionBar());
        expect(selectionBar()).toHaveClass('max-sm:flex-wrap');
        // Nothing else of the layout with pagination: no part takes a line of its own whatever its width.
        expect(selectionBar().outerHTML.replace('max-sm:flex-wrap', '')).not.toMatch(/max-sm:(flex-wrap|basis-full|whitespace-normal)|flex-col/);
      });

      it.each([
        ['client-side', false],
        ['server-side', true],
      ])('%s: below 640px the count is never cut and the actions are on the next line, with every kind of actions', async (_, server) => {
        const user = userEvent.setup();
        const wrapping = () => (server ? selectionBar() : row());
        for (const props of [{}, { bulkActions: archive }, { items: true }]) {
          const { unmount } = render(<WithActions server={server} {...props} />);
          await user.click(box('Item 1'));
          expect(wrapping()).toHaveClass('max-sm:flex-wrap');
          expect(count()).toHaveClass('max-sm:whitespace-normal', 'max-sm:grow', 'max-sm:basis-0');
          if (props.bulkActions) expect(slot()).toHaveClass('max-sm:basis-full');
          if (props.items) expect(screen.getByRole('toolbar', { name: 'Selection' }).closest('.min-w-28')).toHaveClass('max-sm:basis-full');
          unmount();
        }
        // Free actions and actions as data together: a line each, never the shared one of the bar without pagination.
        const { unmount } = render(<WithActions server={server} bulkActions={archive} items />);
        await user.click(box('Item 1'));
        expect(selectionBar().querySelectorAll('.max-sm\\:basis-full')).toHaveLength(2);
        expect(selectionBar().outerHTML).not.toMatch(/max-sm:(justify-end|ps-2|-ms-2|me-auto|max-w-|not-has-)/);
        unmount();
        // A slot that has nothing in it takes no line.
        render(<WithActions server={server} bulkActions={() => null} />);
        await user.click(box('Item 1'));
        expect(selectionBar().querySelector('.max-sm\\:basis-full')).toBeNull();
      });
    });

    describe('the live region of the table says the new count (the action toggles no checkbox)', () => {
      const live = () => document.querySelector<HTMLElement>('[aria-live="polite"]')!;

      it('nothing at mount nor for the header checkbox; the count after the action, once', async () => {
        const user = userEvent.setup();
        render(<SelectableHost />);
        expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
        expect(live().textContent).toBe('');
        await user.click(header());
        expect(live().textContent).toBe('');
        expect(header()).toBeChecked();
        await user.click(action()!);
        // The header checkbox, which gets the focus, was already checked: it says nothing new.
        expect(header()).toHaveFocus();
        expect(header()).toBeChecked();
        expect(live().textContent).toBe('60 selected (35 on other pages)');
      });

      it('the same count twice in a row is read again; a change of the table replaces it', async () => {
        const user = userEvent.setup();
        render(<SelectableHost />);
        await user.click(header());
        await user.click(action()!);
        expect(live().textContent).toBe('60 selected (35 on other pages)');
        await user.click(box('Item 1'));
        // A row toggled: its checkbox says it, the region does not change.
        expect(bar()).toBe('59 selected (35 on other pages)');
        expect(live().textContent).toBe('60 selected (35 on other pages)');
        await user.click(screen.getByRole('button', { name: 'Clear selection' }));
        await user.click(header());
        expect(live().textContent).toBe('60 selected (35 on other pages)');
        await user.click(action()!);
        expect(live().textContent).toBe('60 selected (35 on other pages)\u00a0');
        await go(user, 'Next page');
        expect(live().textContent).toBe('Page 2 of 3');
        await user.click(screen.getByRole('button', { name: 'Clear selection' }));
        await user.click(header());
        await user.click(action()!);
        expect(live().textContent).toBe('60 selected (35 on other pages)');
      });

      it('in the texts of the report: a custom selectionOtherPages, numbers in its locale', async () => {
        function German() {
          const rows = Array.from({ length: 1500 }, (_, i) => ({ id: `g${i}`, name: `G ${i}`, open: true }));
          const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'de-DE', selectable: true, paginated: true, pageSize: 25 });
          return <ListReport title="Invoices" table={table} labels={{ selectionOtherPages: (n, other) => `${n} ausgewählt (${other} auf anderen Seiten)` }} />;
        }
        const user = userEvent.setup();
        const { unmount } = render(<German />);
        await user.click(header());
        await user.click(action()!);
        expect(live().textContent).toBe('1500 ausgewählt (1475 auf anderen Seiten)');
        unmount();
        function GermanDefault() {
          const rows = Array.from({ length: 1500 }, (_, i) => ({ id: `g${i}`, name: `G ${i}`, open: true }));
          const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'de-DE', selectable: true, paginated: true, pageSize: 25 });
          return <ListReport title="Invoices" table={table} />;
        }
        render(<GermanDefault />);
        await user.click(header());
        await user.click(action()!);
        expect(live().textContent).toBe('1.500 selected (1.475 on other pages)');
      });

      it('a selection changed from outside says nothing; controlled, the action says the count the parent stored', async () => {
        const user = userEvent.setup();
        function Controlled() {
          const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
          const table = useListReport<Item>({
            rows: ALL, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true, paginated: true,
            selectedIds: ids, onSelectedIdsChange: setIds,
          });
          return (
            <>
              <button type="button" onClick={() => setIds(new Set(ALL.slice(0, 59).map((r) => r.id)))}>All but one</button>
              <button type="button" onClick={() => setIds(new Set(ALL.slice(0, 30).map((r) => r.id)))}>Thirty</button>
              <ListReport title="Invoices" table={table} />
            </>
          );
        }
        render(<Controlled />);
        await user.click(screen.getByRole('button', { name: 'All but one' }));
        expect(bar()).toBe('59 selected (34 on other pages)');
        // The page is whole, the action offered: changed from outside, nothing said.
        expect(offered()).toBe(true);
        expect(live().textContent).toBe('');
        await user.click(action()!);
        expect(bar()).toBe('60 selected (35 on other pages)');
        expect(live().textContent).toBe('60 selected (35 on other pages)');
        await user.click(screen.getByRole('button', { name: 'Thirty' }));
        expect(bar()).toBe('30 selected (5 on other pages)');
        expect(live().textContent).toBe('60 selected (35 on other pages)');
      });

      describe('a parent that stores the selection later', () => {
        const PAGE_IDS = PAGE_1.map((r) => r.id);
        let store: (ids: ReadonlySet<string>) => void;
        const requested = vi.fn<(ids: ReadonlySet<string>) => void>();
        let refresh: () => void;
        function Late() {
          const [ids, setIds] = useState<readonly string[]>(PAGE_IDS);
          const [, tick] = useState(0);
          store = (next) => setIds([...next]);
          refresh = () => tick((n) => n + 1);
          const table = useListReport<Item>({
            rows: ALL, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true, paginated: true,
            // A new set at each render, as a parent that keeps an array does.
            selectedIds: new Set(ids), onSelectedIdsChange: requested,
          });
          return <ListReport title="Invoices" table={table} />;
        }
        const use = () => {
          requested.mockClear();
          act(() => action()!.click());
          return requested.mock.calls[0]![0];
        };
        const SAID = '60 selected (35 on other pages)';

        it.each([['strict', true], ['not strict', false]])('nothing until the selection comes, then its count, once (%s)', (_, strict) => {
          render(strict ? <StrictMode><Late /></StrictMode> : <Late />);
          const next = use();
          expect(bar()).toBe('25 selected');
          expect(live().textContent).toBe('');
          act(() => refresh());
          expect(live().textContent).toBe('');
          act(() => store(next));
          expect(bar()).toBe(SAID);
          expect(live().textContent).toBe(SAID);
          // Once: a later change from outside, back to every result, is not said again (it would get a no-break space).
          act(() => store(new Set(PAGE_IDS)));
          act(() => store(next));
          expect(live().textContent).toBe(SAID);
        });

        it('refused: nothing, also when the parent stores the same ids again', () => {
          render(<Late />);
          use();
          act(() => store(new Set(PAGE_IDS)));
          expect(bar()).toBe('25 selected');
          expect(live().textContent).toBe('');
        });

        it('another selection comes first: the wait ends, and every result selected afterwards says nothing', () => {
          render(<Late />);
          const next = use();
          // As many ids, one of them different.
          act(() => store(new Set([...PAGE_IDS.slice(1), 'r40'])));
          expect(live().textContent).toBe('');
          act(() => store(next));
          expect(bar()).toBe(SAID);
          expect(live().textContent).toBe('');
        });

        it('the whole page plus one other row comes first: not every result, so nothing is said', () => {
          render(<Late />);
          use();
          act(() => store(new Set([...PAGE_IDS, 'r40'])));
          expect(bar()).toBe('26 selected (1 on other pages)');
          expect(live().textContent).toBe('');
        });
      });
    });
  });
});

describe('message of a paginated table without rows', () => {
  const stateRow = () => document.querySelector<HTMLElement>('tr[data-rop-state]')!;
  const stateCell = () => stateRow().querySelector<HTMLElement>('td')!;
  const messageBox = () => stateCell().firstElementChild as HTMLElement;
  /** How many rows a declared height stands for: "calc((<row> + 3px) * N - …)"; none declared: `null`. */
  const rowsOf = (height: string) => (height === '' ? null : Number(/\* (\d+) -/.exec(height)?.[1]));
  const footprint = () => ({ rows: rowsOf(stateCell().style.height), messageRows: rowsOf(messageBox().style.minHeight), top: stateCell().className.includes('align-top') });
  const PAGE_TALL = { rows: 25, messageRows: 5, top: true };

  for (const [state, text, status, narrowed] of [
    ['empty', 'No data', 'ready', false],
    ['noResults', 'No results for the current filters', 'ready', true],
    ['error', 'Unable to load data', 'error', false],
  ] as const) {
    const defaultFilter = narrowed ? 'open' : undefined;
    const clientRows = narrowed ? CLOSED : NONE;

    it(`${state}: in the first 5 rows of a body still a page tall, client-side and server-side`, () => {
      for (const element of [
        <ClientHost key="client" rows={clientRows} defaultFilter={defaultFilter} status={status} />,
        <ServerHost key="server" rows={NONE} rowCount={0} defaultFilter={defaultFilter} status={status} />,
      ]) {
        const { unmount } = render(element);
        expect(messageBox()).toHaveTextContent(text);
        expect(footprint()).toEqual(PAGE_TALL);
        // No other row, not even a hidden one: no line in the empty space.
        expect(stateRow().parentElement!.children).toHaveLength(1);
        unmount();
      }
    });

    it(`${state}: a page of 5 rows or fewer, an explicit loadingRowCount and no pagination keep the message in the middle of the body`, () => {
      for (const [element, rows] of [
        [<ServerHost key="3" rows={NONE} rowCount={0} status={status} defaultFilter={defaultFilter} pageSize={3} />, 3],
        [<ServerHost key="5" rows={NONE} rowCount={0} status={status} defaultFilter={defaultFilter} pageSize={5} />, 5],
        [<ServerHost key="12" rows={NONE} rowCount={0} status={status} defaultFilter={defaultFilter} loadingRowCount={12} />, 12],
        [<PlainHost key="plain" rows={clientRows} status={status} defaultFilter={defaultFilter} />, 5],
      ] as const) {
        const { unmount } = render(element);
        expect(messageBox()).toHaveTextContent(text);
        expect(footprint()).toEqual({ rows, messageRows: null, top: false });
        unmount();
      }
    });
  }

  it('a page of 6 rows: 5 for the message', () => {
    render(<ServerHost rows={NONE} rowCount={0} pageSize={6} />);
    expect(footprint()).toEqual({ rows: 6, messageRows: 5, top: true });
  });

  const scroller = () => screen.getByRole('table', { name: 'Invoices' }).parentElement!;

  it('a message that replaces the rows of a scrolled table takes it back to the top; loading and the rows do not', () => {
    const { rerender } = render(<ServerHost rows={PAGE_1} rowCount={60} />);
    scroller().scrollTop = 400;
    rerender(<ServerHost rows={PAGE_1} rowCount={60} status="loading" />);
    expect(scroller().scrollTop).toBe(400);
    rerender(<ServerHost rows={PAGE_1} rowCount={60} status="error" />);
    expect(scroller().scrollTop).toBe(0);
    // The same error still there: a scroll of the user is kept.
    scroller().scrollTop = 300;
    rerender(<ServerHost rows={PAGE_1} rowCount={60} status="error" errorMessage="Unable to load data, again" />);
    expect(scroller().scrollTop).toBe(300);
    // One message for another.
    rerender(<ServerHost rows={NONE} rowCount={0} />);
    expect(scroller().scrollTop).toBe(0);
    scroller().scrollTop = 200;
    rerender(<ServerHost rows={PAGE_1} rowCount={60} />);
    expect(scroller().scrollTop).toBe(200);
  });

  it('the scroll is left alone where the message is in the middle of the body (explicit loadingRowCount)', () => {
    const { rerender } = render(<ServerHost rows={PAGE_1} rowCount={60} loadingRowCount={12} />);
    scroller().scrollTop = 400;
    rerender(<ServerHost rows={PAGE_1} rowCount={60} loadingRowCount={12} status="error" />);
    expect(scroller().scrollTop).toBe(400);
  });

  it('loadingRowCount={0}: a message still has a body one row tall', () => {
    render(<ServerHost rows={NONE} rowCount={0} loadingRowCount={0} />);
    expect(footprint()).toEqual({ rows: 1, messageRows: null, top: false });
  });

  it('the scroll sideways is kept when a message arrives', () => {
    const { rerender } = render(<ServerHost rows={PAGE_1} rowCount={60} />);
    scroller().scrollTop = 400;
    scroller().scrollLeft = 150;
    rerender(<ServerHost rows={PAGE_1} rowCount={60} status="error" />);
    expect(scroller().scrollTop).toBe(0);
    expect(scroller().scrollLeft).toBe(150);
  });

  describe('in the flow of a page', () => {
    // jsdom lays nothing out: a screen of 1000 x 700, the table from `top` (1200 tall), the message 100 px under its top.
    let top = -600;
    const shown = vi.fn();
    const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    beforeEach(() => {
      top = -600;
      shown.mockReset();
      const rect = (y: number, height: number, width = 1000) => new DOMRect(0, y, width, height);
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(700);
      vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('[data-rop-state] *')) return rect(top + 100, 50);
        return rect(top, 1200);
      });
      // What a browser does, for the page alone: nothing in view, else the least that brings it there.
      Element.prototype.scrollIntoView = function (this: Element, options) {
        shown(this, options);
        const { top: y, bottom } = this.getBoundingClientRect();
        if (y < 0) top -= y;
        else if (bottom > 700) top -= bottom - 700;
      };
    });
    afterEach(() => {
      vi.restoreAllMocks();
      if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
      else delete (Element.prototype as Partial<Element>).scrollIntoView;
    });
    const rows = <ServerHost rows={PAGE_1} rowCount={60} />;
    const failed = <ServerHost rows={PAGE_1} rowCount={60} status="error" />;
    const moved = () => top !== -600;

    it('a message that replaces the rows is brought in view, once, sideways too by the least', () => {
      const { rerender } = render(rows);
      expect(shown).not.toHaveBeenCalled();
      rerender(failed);
      expect(moved()).toBe(true);
      expect(shown.mock.calls.some(([el]) => el === messageBox())).toBe(true);
      for (const [, options] of shown.mock.calls) expect(options).toEqual({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      // The user scrolls away: a later render leaves the page there.
      top = -600;
      shown.mockReset();
      rerender(<ServerHost rows={PAGE_1} rowCount={60} status="error" errorMessage="Again" />);
      expect(shown).not.toHaveBeenCalled();
      // Another message is an arrival.
      rerender(<ServerHost rows={NONE} rowCount={0} />);
      expect(moved()).toBe(true);
    });

    it('also when the rows are dropped while the page loads', () => {
      const { rerender } = render(rows);
      rerender(<ServerHost rows={NONE} rowCount={60} status="loading" />);
      expect(shown).not.toHaveBeenCalled();
      rerender(<ServerHost rows={NONE} rowCount={60} status="error" />);
      expect(moved()).toBe(true);
    });

    it('also when the same request fails again after its message gave way to the loading rows', () => {
      const { rerender } = render(<ServerHost rows={NONE} rowCount={60} status="error" />);
      rerender(<ServerHost rows={NONE} rowCount={60} status="loading" />);
      expect(shown).not.toHaveBeenCalled();
      rerender(<ServerHost rows={NONE} rowCount={60} status="error" />);
      expect(moved()).toBe(true);
    });

    it('never at mount, nor for the outcome of the first load, also in StrictMode', () => {
      for (const strict of [false, true]) {
        const wrap = (node: ReactElement) => (strict ? <StrictMode>{node}</StrictMode> : node);
        const first = render(wrap(failed));
        first.unmount();
        const { rerender, unmount } = render(wrap(<ServerHost rows={NONE} status="loading" />));
        rerender(wrap(<ServerHost rows={NONE} status="error" />));
        expect(shown).not.toHaveBeenCalled();
        unmount();
      }
    });

    it('never with the table wholly off screen, above or below, touching its edge included', () => {
      for (const y of [-1200, 700]) {
        const { rerender, unmount } = render(rows);
        top = y;
        rerender(failed);
        expect(shown).not.toHaveBeenCalled();
        unmount();
      }
    });

    it('not in an area that hides the table, although it is within the screen', () => {
      const area = (child: ReactElement) => <div data-testid="area" style={{ overflow: 'hidden' }}>{child}</div>;
      const { rerender } = render(area(rows));
      const box = screen.getByTestId('area');
      box.getBoundingClientRect = () => new DOMRect(0, 620, 1000, 80);
      rerender(area(failed));
      expect(shown).not.toHaveBeenCalled();
    });

    it('a message in view asks for no scroll of its box: the empty space around it may be cut', () => {
      const { rerender } = render(rows);
      top = -50;
      rerender(failed);
      expect(top).toBe(-50);
      expect(shown.mock.calls.some(([el]) => el === messageBox())).toBe(false);
    });

    it('a page of 5 rows or fewer, an explicit loadingRowCount and no pagination leave the page alone', () => {
      for (const host of [
        (status?: 'error') => <ServerHost rows={PAGE_1.slice(0, 5)} rowCount={60} pageSize={5} status={status} />,
        (status?: 'error') => <ServerHost rows={PAGE_1} rowCount={60} loadingRowCount={12} status={status} />,
        (status?: 'error') => <PlainHost rows={PAGE_1} status={status} />,
      ]) {
        const { rerender, unmount } = render(host());
        rerender(host('error'));
        expect(shown).not.toHaveBeenCalled();
        unmount();
      }
    });
  });
});
