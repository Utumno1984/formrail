import { useState } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { ListReport, useListReport, type ListReportColumn, type ListReportTableStatus } from '@formrail/core';
import { VirtualListReport } from './VirtualListReport';
import { mockTableLayout, normalizeIds } from '../../test/virtual-table-utils';

// The pagination row of the free List Report, inherited through the shared frame.

interface Item {
  id: string;
  name: string;
}
const ALL: Item[] = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i + 1}`, name: `Item ${i + 1}` }));
const COLUMNS: ListReportColumn<Item>[] = [{ id: 'name', header: 'Name', accessor: (r) => r.name }];

let layout: ReturnType<typeof mockTableLayout>;
beforeEach(() => {
  layout = mockTableLayout();
});
afterEach(() => {
  cleanup();
  layout.restore();
});

interface HostProps {
  pro: boolean;
  rows: readonly Item[];
  rowCount?: number;
  status?: ListReportTableStatus;
  pageSize?: number;
  threshold?: number;
}

function ServerHost({ pro, rows, rowCount = 1000, status = 'ready', pageSize = 25, threshold }: HostProps) {
  const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', manualPagination: true, pageSize, rowCount, selectable: true });
  return pro ? (
    <VirtualListReport title="Items" table={table} status={status} virtualizeThreshold={threshold} />
  ) : (
    <ListReport title="Items" table={table} status={status} />
  );
}

function ClientHost() {
  const table = useListReport<Item>({ rows: ALL.slice(0, 60), columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', paginated: true, pageSize: 25, selectable: true });
  return <VirtualListReport title="Items" table={table} />;
}

const PAGE_1 = ALL.slice(0, 25);
const PAGE_2 = ALL.slice(25, 50);
const selectAllAction = () => document.querySelector<HTMLButtonElement>('[data-rop-select-all-results]')!;
const pager = () => screen.getByRole('navigation', { name: 'Pagination Items' });

describe('VirtualListReport with pagination', () => {
  it('inherits the free pagination: below its threshold the server story has the DOM of the free report', () => {
    const free = normalizeIds(render(<ServerHost pro={false} rows={PAGE_1} />).container.innerHTML);
    cleanup();
    const pro = normalizeIds(render(<ServerHost pro rows={PAGE_1} />).container.innerHTML);
    // The Pro bar adds its "Select all" action (hidden without a selection) and the description of the header checkbox.
    const strip = (html: string) =>
      html
        .replace(/<button[^>]*data-rop-select-all-results[^]*?<\/button>/, '')
        .replace(/<span[^>]*id="id\d+-select-all-description"[^>]*>[^<]*<\/span>/, '')
        .replace(/ aria-describedby="id\d+-select-all-description"/, '');
    expect(pro).toContain('data-rop-pagination-row');
    const row = (html: string) => html.slice(html.indexOf('<div data-rop-pagination-row'));
    expect(row(pro)).toBe(row(free));
    expect(strip(pro).replace(/id\d+/g, 'ID')).toBe(strip(free).replace(/id\d+/g, 'ID'));
  });

  it('"Select all N rows on this page" server-side', () => {
    render(<ServerHost pro rows={PAGE_1} />);
    act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
    expect(selectAllAction()).toHaveTextContent('Select all 25 rows on this page');
  });

  it('client-side the action is unchanged: the client has every result', () => {
    render(<ClientHost />);
    act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
    expect(selectAllAction()).toHaveTextContent('Select all 60 results');
  });

  it('labels.selectAllOnPageAction renames it', () => {
    function Labelled() {
      const table = useListReport<Item>({ rows: PAGE_1, columns: COLUMNS, getRowId: (r) => r.id, manualPagination: true, rowCount: 1000, selectable: true });
      return <VirtualListReport title="Items" table={table} labels={{ selectAllOnPageAction: (n) => `All ${n} here` }} />;
    }
    render(<Labelled />);
    act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
    expect(selectAllAction()).toHaveTextContent('All 25 here');
  });

  it.each([
    {
      name: 'a custom "all results" text never renames the action on the page',
      labels: { selectAllResultsAction: (n: number) => `Every one of the ${n} results` },
      expected: 'Select all 25 rows on this page',
    },
    {
      name: 'labels.selectAllOnPageAction wins over labels.selectAllResultsAction',
      labels: { selectAllResultsAction: (n: number) => `Every one of the ${n} results`, selectAllOnPageAction: (n: number) => `All ${n} here` },
      expected: 'All 25 here',
    },
  ])('server-side: $name', ({ labels, expected }) => {
    function Labelled() {
      const table = useListReport<Item>({ rows: PAGE_1, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', manualPagination: true, rowCount: 1000, selectable: true });
      return <VirtualListReport title="Items" table={table} labels={labels} />;
    }
    render(<Labelled />);
    act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
    expect(selectAllAction()).toHaveAccessibleName(expected);
  });

  describe('selection across pages', () => {
    const header = () => screen.getByRole('checkbox', { name: 'Select all rows on this page' });
    const bar = () => document.querySelector('[data-rop-selection-count]')?.textContent ?? null;
    // Hidden in its box server-side; out of the layout with client-side pagination (its line has the `hidden` attribute).
    const shown = () => selectAllAction().style.visibility !== 'hidden' && selectAllAction().closest('[hidden]') === null;
    const live = () => document.querySelector<HTMLElement>('[aria-live="polite"]')!.textContent;

    it('the header checkbox says the same as the free one with manualPagination: the page, and no "all results" description', () => {
      render(<ServerHost pro rows={PAGE_1} threshold={10} />);
      expect(header()).not.toHaveAttribute('aria-describedby');
      expect(document.querySelector('[id$="-select-all-description"]')).toBeNull();
      expect(screen.queryByRole('checkbox', { name: 'Select all results' })).toBeNull();
      cleanup();
      render(<ClientHost />);
      expect(header()).not.toHaveAttribute('aria-describedby');
      expect(document.querySelector('[id$="-select-all-description"]')).toBeNull();
    });

    it('server-side: the bar counts the other pages, the action and the header act on the page only', () => {
      const { rerender } = render(<ServerHost pro rows={PAGE_1} />);
      act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
      act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
      rerender(<ServerHost pro rows={PAGE_2} />);
      expect(bar()).toBe('1 selected (1 on other pages)');
      // Nothing of this page is selected: "some but not all" of the page is false.
      expect(shown()).toBe(false);
      act(() => screen.getByRole('checkbox', { name: 'Select Item 26' }).click());
      expect(shown()).toBe(true);
      // The page that arrived, and nothing for the row toggled.
      expect(live()).toBe('Page 2 of 40');
      act(() => selectAllAction().click());
      expect(bar()).toBe('26 selected (1 on other pages)');
      // The header checkbox, mixed before and now checked, says it itself: the live region of the table says nothing more.
      expect(header()).toBeChecked();
      expect(live()).toBe('Page 2 of 40');
      expect(shown()).toBe(false);
      act(() => header().click());
      expect(bar()).toBe('1 selected (1 on other pages)');
      act(() => within(pager()).getByRole('button', { name: 'Previous page' }).click());
      rerender(<ServerHost pro rows={PAGE_1} />);
      expect(screen.getByRole('checkbox', { name: 'Select Item 3' })).toBeChecked();
      expect(bar()).toBe('1 selected');
    });

    it('client-side: the header selects the page, "Select all 60 results" every page', () => {
      render(<ClientHost />);
      act(() => header().click());
      expect(bar()).toBe('25 selected');
      act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
      expect(bar()).toBe('25 selected (25 on other pages)');
      expect(shown()).toBe(true);
      expect(live()).toBe('Page 2 of 3');
      act(() => selectAllAction().click());
      expect(bar()).toBe('60 selected (35 on other pages)');
      expect(header()).toBeChecked();
      // The header checkbox was already checked: the live region of the table (the core's, one for the floorplan) says it.
      expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
      expect(live()).toBe('60 selected (35 on other pages)');
      expect(shown()).toBe(false);
    });
  });

  describe('a wait is announced as in the free table, also virtualized', () => {
    const live = () => document.querySelector<HTMLElement>('[aria-live]')!.textContent;
    const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    function PlainHost({ status, rows }: { status: ListReportTableStatus; rows: readonly Item[] }) {
      const table = useListReport<Item>({ rows, columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US' });
      return <VirtualListReport title="Items" table={table} status={status} virtualizeThreshold={10} />;
    }

    it.each([
      ['no rows', []],
      ['virtualized rows', ALL],
    ])('without pagination, mounted loading with %s: on the next frame, then the count', (_name, rows) => {
      const { rerender } = render(<PlainHost status="loading" rows={rows} />);
      expect(live()).toBe('');
      advance(20);
      expect(live()).toBe('Loading…');
      rerender(<PlainHost status="ready" rows={ALL} />);
      expect(live()).toBe('1,000 results');
    });

    it('with pagination: after 1 second, then the page', () => {
      const { rerender } = render(<ServerHost pro rows={PAGE_1} threshold={10} />);
      act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
      rerender(<ServerHost pro rows={PAGE_1} threshold={10} status="loading" />);
      advance(999);
      expect(live()).toBe('');
      advance(1);
      expect(live()).toBe('Loading…');
      rerender(<ServerHost pro rows={PAGE_2} threshold={10} />);
      expect(live()).toBe('Page 2 of 40');
      expect(document.querySelectorAll('[aria-live]')).toHaveLength(1);
    });
  });

  describe('"Select all N results" below 640px', () => {
    const HIDDEN_NARROW = 'max-sm:[&>[data-rop-select-all-results]]:hidden';

    it('client-side the action is the core one, never hidden below 640px: the header checkbox selects only the page', () => {
      render(<ClientHost />);
      act(() => screen.getByRole('checkbox', { name: 'Select all rows on this page' }).click());
      const button = screen.getByRole('button', { name: 'Select all 60 results' });
      expect(button).toBe(selectAllAction());
      // On its line, the last of the bar: not in the slot that would carry the class.
      const bar = button.closest('[data-rop-selection-bar]')!;
      expect(bar.lastElementChild).toBe(button.closest('[data-rop-select-all-line]'));
      expect(bar.outerHTML.replaceAll('&gt;', '>').replaceAll('&amp;', '&')).not.toContain(HIDDEN_NARROW);
      expect(button.querySelector('.sm\\:hidden')?.textContent).toBe('Select all 60');
      // Exactly one action: the Pro does not add its own next to the core one.
      expect(document.querySelectorAll('[data-rop-select-all-results]')).toHaveLength(1);
      act(() => button.click());
      expect(document.querySelector('[data-rop-selection-count]')?.textContent).toBe('60 selected (35 on other pages)');
      expect(screen.getByRole('checkbox', { name: 'Select all rows on this page' })).toHaveFocus();
    });

    it('server-side and without pagination it stays hidden below 640px: the header checkbox does the same there', () => {
      render(<ServerHost pro rows={PAGE_1} />);
      act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
      expect(selectAllAction().parentElement?.className).toContain(HIDDEN_NARROW);
      expect(selectAllAction().querySelector('.sm\\:hidden')).toBeNull();
      cleanup();
      function Unpaged() {
        const table = useListReport<Item>({ rows: ALL.slice(0, 60), columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', selectable: true });
        return <VirtualListReport title="Items" table={table} />;
      }
      render(<Unpaged />);
      act(() => screen.getByRole('checkbox', { name: 'Select Item 3' }).click());
      expect(selectAllAction()).toHaveTextContent(/^Select all 60 results$/);
      expect(selectAllAction().parentElement?.className).toContain(HIDDEN_NARROW);
    });
  });

  describe('client-side: a focused control of the bar that goes away hands the focus to the header checkbox', () => {
    let select: (ids: ReadonlySet<string>) => void;
    function Host({ bulk }: { bulk: boolean }) {
      const [ids, setIds] = useState<ReadonlySet<string>>(new Set(PAGE_1.map((r) => r.id)));
      select = setIds;
      const table = useListReport<Item>({
        rows: ALL.slice(0, 60), columns: COLUMNS, getRowId: (r) => r.id, locale: 'en-US', paginated: true, pageSize: 25, selectable: true,
        selectedIds: ids, onSelectedIdsChange: setIds,
      });
      return <VirtualListReport title="Items" table={table} bulkActions={bulk ? () => <button type="button">Archive</button> : undefined} />;
    }
    const header = () => screen.getByRole('checkbox', { name: 'Select all rows on this page' });
    beforeEach(() => {
      // jsdom lays nothing out: an element is shown when it is in the document and not in a `hidden` one.
      Element.prototype.checkVisibility ??= () => false;
      vi.spyOn(Element.prototype, 'checkVisibility').mockImplementation(function (this: Element) {
        return this.isConnected && this.closest('[hidden]') === null;
      });
    });
    afterEach(() => vi.restoreAllMocks());

    it('"Select all N results", when every result gets selected from outside', async () => {
      render(<Host bulk />);
      act(() => selectAllAction().focus());
      expect(selectAllAction()).toHaveFocus();
      await act(async () => select(new Set(ALL.slice(0, 60).map((r) => r.id))));
      expect(header()).toHaveFocus();
    });

    it('an action of the consumer that is dropped, with its slot', async () => {
      const { rerender } = render(<Host bulk />);
      act(() => screen.getByRole('button', { name: 'Archive' }).focus());
      await act(async () => rerender(<Host bulk={false} />));
      expect(header()).toHaveFocus();
    });
  });

  it('scroller reset: above its threshold the virtualized scroller goes back to the top when the next page arrives', () => {
    const { rerender } = render(<ServerHost pro rows={PAGE_1} threshold={10} />);
    const scroller = screen.getByRole('table', { name: 'Items' }).parentElement as HTMLElement;
    expect(scroller.querySelector('[data-rop-spacer]')).not.toBeNull();
    scroller.scrollTop = 400;
    act(() => within(pager()).getByRole('button', { name: 'Next page' }).click());
    rerender(<ServerHost pro rows={PAGE_1} threshold={10} status="loading" />);
    expect(scroller.scrollTop).toBe(400);
    rerender(<ServerHost pro rows={PAGE_2} threshold={10} />);
    expect(scroller.scrollTop).toBe(0);
  });

  it('inherits the place of the message: the DOM of the free report, and a scrolled table goes back to the top', () => {
    const body = () => normalizeIds(screen.getByRole('table', { name: 'Items' }).querySelector('tbody')!.outerHTML);
    for (const props of [{ rows: [], rowCount: 0 }, { rows: PAGE_1, status: 'error' }] as const) {
      render(<ServerHost pro={false} {...props} />);
      const free = body();
      cleanup();
      render(<ServerHost pro {...props} />);
      expect(body()).toBe(free);
      expect(free).toContain('align-top');
      cleanup();
    }
    // Virtualized: a page of 200 rows, only a range of them mounted.
    const page = ALL.slice(0, 200);
    const { rerender } = render(<ServerHost pro rows={page} pageSize={200} threshold={1} />);
    const scroller = screen.getByRole('table', { name: 'Items' }).parentElement!;
    act(() => {
      scroller.scrollTop = 3000;
      scroller.dispatchEvent(new Event('scroll'));
    });
    rerender(<ServerHost pro rows={page} pageSize={200} threshold={1} status="error" />);
    expect(scroller.scrollTop).toBe(0);
  });

  it('inherits it in the flow of a page too: virtualized, a message out of view is brought on screen', () => {
    const page = ALL.slice(0, 200);
    const shown = vi.fn();
    const { rerender } = render(<ServerHost pro rows={page} pageSize={200} threshold={1} />);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(700);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -600, 1000, 9000));
    Element.prototype.scrollIntoView = shown;
    try {
      rerender(<ServerHost pro rows={page} pageSize={200} threshold={1} status="error" />);
      expect(shown).toHaveBeenCalled();
      expect((shown.mock.contexts[0] as Element).closest('[data-rop-state]')).not.toBeNull();
    } finally {
      vi.restoreAllMocks();
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});
