import { createRef, type Ref } from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeRecords, type DemoRecord } from '../internal/demo-data';
import { ListReport, type ListReportProps } from './ListReport';
import { SEARCH_WORD } from './ListReport.stories-data';
import { rootClass } from './list-report-styles';
import type { ListReportColumn, ListReportFilter } from './types';
import { useListReport } from './use-list-report';

/**
 * The rows after the first 30 come over a few frames (`progressiveRows`): wait until none is pending. The scroll container
 * is found once: a role query walks the whole table, which costs jsdom hundreds of milliseconds per check with 200 rows.
 * The ceiling is above `waitFor`'s 1 s because jsdom takes one to two seconds to render 170 rows (the same work the first
 * render did before); the wait ends as soon as the attribute is gone.
 */
const rowsComplete = () => {
  const scroller = screen.getByRole('table').parentElement;
  return waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'), { timeout: 10_000 });
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const COLUMNS: ListReportColumn<DemoRecord>[] = [
  { id: 'code', header: 'Numero', accessor: (r) => r.code },
  { id: 'name', header: 'Fornitore', accessor: (r) => r.name },
  { id: 'amount', header: 'Importo', accessor: (r) => r.amountMinor, firstSortDirection: 'desc' },
];

const FILTERS: ListReportFilter<DemoRecord>[] = [
  { id: 'all', label: 'Tutte' },
  { id: 'pending', label: 'Da approvare', predicate: (r) => r.status === 'pending' },
];

const ROWS = makeRecords(40);

type HostProps = Partial<Omit<ListReportProps<DemoRecord>, 'table'>> & {
  rows?: readonly DemoRecord[];
  withFilters?: boolean;
  defaultFilter?: string;
  searchCommitDelay?: number | null;
  reportRef?: Ref<HTMLDivElement>;
  filters?: ListReportFilter<DemoRecord>[];
  onFilterChange?: (filter: string) => void;
};

function Host({
  rows = ROWS,
  withFilters = true,
  filters = FILTERS,
  onFilterChange,
  defaultFilter,
  searchCommitDelay = null,
  title = 'Fatture',
  reportRef,
  ...props
}: HostProps) {
  const table = useListReport<DemoRecord>({
    rows,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    filters: withFilters ? filters : undefined,
    onFilterChange,
    defaultFilter,
    searchCommitDelay,
  });
  return <ListReport ref={reportRef} table={table} title={title} {...props} />;
}

const heading = () => screen.getByRole('heading', { name: 'Fatture' });
const count = () => document.querySelector('[data-rop-count]');

describe('dataset demo', () => {
  it('is deterministic, with unique ids, and gives every scenario of the showcase some rows', () => {
    const a = makeRecords(200);
    expect(a).toHaveLength(200);
    expect(makeRecords(200)).toEqual(a);
    expect(new Set(a.map((r) => r.id)).size).toBe(200);
    expect(new Set(a.map((r) => r.status))).toEqual(new Set(['active', 'pending', 'on-hold', 'archived']));
    // names have accented letters (the stories search without the accent) and repeat across rows (there are only
    // 480 combinations of the two words): a search for one of them finds several records
    expect(a.some((r) => /\P{ASCII}/u.test(r.name))).toBe(true);
    expect(new Set(a.map((r) => r.name)).size).toBeLessThan(200);
    // the scenario of the play function: pending records whose name has one word
    expect(a.filter((r) => r.status === 'pending' && r.name.includes(SEARCH_WORD)).length).toBeGreaterThan(2);
  });
});

describe('<ListReport> header', () => {
  it('shows the title alone, with no count anywhere, and the actions slot', () => {
    render(<Host actions={<button type="button">Nuova</button>} />);
    expect(heading()).toHaveTextContent(/^Fatture$/);
    expect(count()).toBeNull();
    expect(screen.getByRole('button', { name: 'Nuova' })).toBeVisible();
    expect(screen.getByRole('search')).toBeVisible();
    expect(screen.getByRole('table', { name: 'Fatture' })).toBeVisible();
  });

  it('shows the count under the table while a pill or the search narrows the list, and none when they do not', async () => {
    const user = userEvent.setup();
    render(<Host />);
    const pending = ROWS.filter((r) => r.status === 'pending').length;
    await user.click(screen.getByRole('radio', { name: 'Da approvare' }));
    expect(count()).toHaveTextContent(`${pending} of 40`);
    expect(heading()).toHaveTextContent(/^Fatture$/);
    expect(screen.getByRole('table').compareDocumentPosition(count()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Tutte' }));
    expect(count()).toBeNull();
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), `${SEARCH_WORD}{Enter}`);
    const matching = ROWS.filter((r) => r.name.includes(SEARCH_WORD)).length;
    expect(count()).toHaveTextContent(`${matching} of 40`);
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), '   {Enter}');
    expect(count()).toBeNull();
  });

  it('uses the English count "n of m" by default: "0 of 40" when nothing matches, "40 of 40" when everything does', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'REC{Enter}');
    expect(count()?.textContent).toBe('40 of 40');
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz{Enter}');
    expect(count()?.textContent).toBe('0 of 40');
    expect(heading()).toHaveAccessibleName('Fatture');
    // the table keeps the title alone as its name, without the count
    expect(screen.getByRole('table', { name: 'Fatture' })).toBeInTheDocument();
  });

  it('never shows "0 of 0" with an empty dataset (totalCount 0): the line keeps its box', () => {
    render(<Host rows={[]} status="ready" defaultFilter="pending" />);
    expect(count()).toHaveClass('invisible');
  });

  it('formats the count with labels.count', () => {
    render(<Host defaultFilter="pending" labels={{ count: (n, m) => `[${n}/${m}]` }} />);
    expect(count()?.textContent).toBe(`[${ROWS.filter((r) => r.status === 'pending').length}/40]`);
  });

  it('takes the heading level from titleLevel (default 2)', () => {
    const { rerender } = render(<Host />);
    expect(screen.getByRole('heading', { level: 2 })).toBeVisible();
    rerender(<Host titleLevel={1} />);
    expect(screen.getByRole('heading', { level: 1 })).toBeVisible();
  });

  it('hides the count (but keeps its box) while loading without rows and on error', () => {
    const { rerender } = render(<Host rows={[]} status="loading" defaultFilter="pending" />);
    expect(count()).toHaveClass('invisible');
    rerender(<Host status="ready" />);
    expect(count()).not.toHaveClass('invisible');
    rerender(<Host status="error" />);
    expect(count()).toHaveClass('invisible');
    rerender(<Host status="loading" />);
    expect(count()).not.toHaveClass('invisible');
  });
});

describe('<ListReport> accessible name', () => {
  it('names the table with the title through aria-labelledby, without repeating the text', () => {
    render(<Host />);
    const table = screen.getByRole('table', { name: 'Fatture' });
    const labelledby = table.getAttribute('aria-labelledby');
    expect(labelledby).toBeTruthy();
    expect(table).not.toHaveAttribute('aria-label');
    const target = document.getElementById(labelledby!)!;
    expect(heading()).toContainElement(target);
    expect(target).toHaveTextContent(/^Fatture$/);
    // the count is not part of the name
    expect(screen.queryByRole('table', { name: /\(40\)/ })).toBeNull();
  });

  it('a title with an icon (a node) names the table with its text only', () => {
    render(
      <Host
        title={
          <>
            <svg aria-hidden="true" data-testid="icon" />
            Fatture
          </>
        }
      />,
    );
    expect(screen.getByRole('table', { name: 'Fatture' })).toBeVisible();
    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });

  it('two reports on one page have distinct ids and each table is named by its own title', () => {
    render(
      <>
        <Host title="Fatture" />
        <Host title="Note di credito" />
      </>,
    );
    const names = screen.getAllByRole('table').map((t) => t.getAttribute('aria-labelledby'));
    expect(new Set(names).size).toBe(2);
    expect(screen.getByRole('table', { name: 'Fatture' })).toBeVisible();
    expect(screen.getByRole('table', { name: 'Note di credito' })).toBeVisible();
  });
});

describe('<ListReport> announcements', () => {
  it('has exactly one live region in its subtree (the one of the table), and the count is not in it', async () => {
    const user = userEvent.setup();
    const { container } = render(<Host />);
    const live = () => container.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"]');
    expect(live()).toHaveLength(1);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz{Enter}');
    expect(live()).toHaveLength(1);
    // the table announces its change of state; the count is not a second announcement
    const region = live()[0] as HTMLElement;
    expect(region).toHaveTextContent('No results for the current filters');
    expect(region.textContent).not.toContain('of 40');
    expect(region.contains(count())).toBe(false);
  });
});

describe('<ListReport> clear filters', () => {
  it('"Clear filters" clears filter and search with no wiring, and the focus goes to the search box', async () => {
    const user = userEvent.setup();
    render(<Host />);
    await user.click(screen.getByRole('radio', { name: 'Da approvare' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz{Enter}');
    expect(within(screen.getByRole('table')).getByText('No results for the current filters')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await rowsComplete();
    expect(screen.getAllByRole('row')).toHaveLength(41);
    expect(count()).toBeNull();
    expect(screen.getByRole('radio', { name: 'Tutte' })).toBeChecked();
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
  });

  it('without a search box the focus goes to the first pill', async () => {
    const user = userEvent.setup();
    render(<Host showSearch={false} defaultFilter="pending" rows={ROWS.filter((r) => r.status !== 'pending')} />);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('radio', { name: 'Tutte' })).toHaveFocus();
    // the default pill was what left no result: the button is not dead, the rows are back
    expect(screen.getByRole('radio', { name: 'Tutte' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    await rowsComplete();
    expect(screen.getAllByRole('row')).toHaveLength(ROWS.filter((r) => r.status !== 'pending').length + 1);
    expect(count()).toBeNull();
  });

  it('goes back to the default pill (one filter change) when it has results, not to the unfiltered one', async () => {
    const user = userEvent.setup();
    const onFilterChange = vi.fn();
    const rows = ROWS.filter((r) => r.status !== 'archived');
    const filters: ListReportFilter<DemoRecord>[] = [
      ...FILTERS,
      { id: 'archived', label: 'Respinte', predicate: (r) => r.status === 'archived' },
    ];
    render(<Host rows={rows} filters={filters} defaultFilter="pending" onFilterChange={onFilterChange} />);
    await user.click(screen.getByRole('radio', { name: 'Respinte' }));
    onFilterChange.mockClear();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('radio', { name: 'Da approvare' })).toBeChecked();
    expect(onFilterChange.mock.calls).toEqual([['pending']]);
  });

  it('with a search and an empty default pill: the first click clears the search, then the unfiltered pill', async () => {
    const user = userEvent.setup();
    render(<Host showSearch defaultFilter="pending" rows={ROWS.filter((r) => r.status !== 'pending')} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), `${SEARCH_WORD}{Enter}`);
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Tutte' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('the focus goes to the search box of the bar, not to an input in the actions slot', async () => {
    const user = userEvent.setup();
    render(<Host actions={<input type="search" aria-label="Altro" />} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz{Enter}');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveFocus();
  });

  it('a custom onClearFilters replaces the default', async () => {
    const user = userEvent.setup();
    const onClearFilters = vi.fn();
    render(<Host onClearFilters={onClearFilters} />);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'zzz{Enter}');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
    // not cleared: only the consumer's callback ran
    expect(within(screen.getByRole('table')).getByText('No results for the current filters')).toBeVisible();
  });
});

describe('<ListReport> state props', () => {
  it('passes status, errorMessage and onRetry to the table unchanged', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(<Host status="error" errorMessage="Server non raggiungibile" onRetry={onRetry} />);
    expect(screen.getByText('Server non raggiungibile')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('passes status="loading" and loadingRowCount (skeleton rows, aria-busy)', () => {
    const { container } = render(<Host rows={[]} status="loading" loadingRowCount={7} />);
    expect(container.querySelectorAll('[data-rop-skeleton]')).toHaveLength(7);
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('passes labels to the table (and the count label does not get in the way)', () => {
    render(<Host rows={[]} labels={{ empty: 'Niente da vedere', count: () => '(x)' }} />);
    expect(screen.getByText('Niente da vedere')).toBeVisible();
  });

  it('keeps the filter and the typed search through loading -> ready', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Host />);
    await user.click(screen.getByRole('radio', { name: 'Da approvare' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'Fer');
    rerender(<Host rows={[]} status="loading" />);
    rerender(<Host />);
    expect(screen.getByRole('radio', { name: 'Da approvare' })).toBeChecked();
    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('Fer');
  });
});

describe('<ListReport> filter bar', () => {
  it('passes filtersLabel and searchLabel to the bar', () => {
    render(<Host filtersLabel="Stato" searchLabel="Cerca fornitore" />);
    expect(screen.getByRole('radiogroup', { name: 'Stato' })).toBeVisible();
    expect(screen.getByRole('searchbox', { name: 'Cerca fornitore' })).toBeVisible();
  });

  it('without filters and without a search box there is no bar at all (no empty space)', () => {
    render(<Host withFilters={false} showSearch={false} />);
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.getByRole('table', { name: 'Fatture' })).toBeVisible();
  });

  it('search only: the bar has the search box and no radiogroup', () => {
    render(<Host withFilters={false} />);
    expect(screen.getByRole('searchbox')).toBeVisible();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  describe('texts of the bar (#688)', () => {
    const typeIn = async (name: string, text = 'abc') => {
      const user = userEvent.setup();
      await user.type(screen.getByRole('searchbox', { name }), text);
      return user;
    };

    it('clearSearchLabel names the clear button and "Clear search" is gone', async () => {
      render(<Host clearSearchLabel="Cancella ricerca" searchLabel="Cerca" />);
      await typeIn('Cerca');
      expect(screen.getByRole('button', { name: 'Cancella ricerca' })).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    });

    it('searchPlaceholder is the placeholder, searchLabel stays the name', () => {
      render(<Host searchLabel="Cerca" searchPlaceholder="Cerca per numero o fornitore" />);
      const input = screen.getByRole('searchbox', { name: 'Cerca' });
      expect(input).toHaveAttribute('placeholder', 'Cerca per numero o fornitore');
    });

    it('without searchPlaceholder the placeholder is searchLabel', () => {
      render(<Host searchLabel="Cerca" />);
      expect(screen.getByRole('searchbox', { name: 'Cerca' })).toHaveAttribute('placeholder', 'Cerca');
    });

    it('filterBarLabel names the search landmark', () => {
      render(<Host filterBarLabel="Filtri e ricerca" />);
      expect(screen.getByRole('search', { name: 'Filtri e ricerca' })).toBeVisible();
      expect(screen.queryByRole('search', { name: 'Filters and search' })).toBeNull();
    });

    it('filterBarLabelledBy alone: aria-labelledby and no aria-label, named by the element', () => {
      render(
        <>
          <h3 id="bar-title">Filtri della lista</h3>
          <Host filterBarLabelledBy="bar-title" />
        </>,
      );
      const bar = screen.getByRole('search', { name: 'Filtri della lista' });
      expect(bar).toHaveAttribute('aria-labelledby', 'bar-title');
      expect(bar).not.toHaveAttribute('aria-label');
    });

    it('filterBarLabelledBy to a missing id: no exception, stable render', () => {
      render(<Host filterBarLabelledBy="missing" />);
      const bar = screen.getByRole('search');
      expect(bar).toHaveAttribute('aria-labelledby', 'missing');
      expect(screen.getByRole('searchbox')).toBeVisible();
    });

    it('filterBarLabel and filterBarLabelledBy together are both forwarded', () => {
      render(
        <>
          <h3 id="bar-title">Titolo</h3>
          <Host filterBarLabel="Etichetta" filterBarLabelledBy="bar-title" />
        </>,
      );
      const bar = screen.getByRole('search');
      expect(bar).toHaveAttribute('aria-label', 'Etichetta');
      expect(bar).toHaveAttribute('aria-labelledby', 'bar-title');
    });

    it('no new prop: the defaults are unchanged', async () => {
      render(<Host searchLabel="Cerca" />);
      expect(screen.getByRole('search', { name: 'Filters and search' })).toBeVisible();
      expect(screen.getByRole('searchbox', { name: 'Cerca' })).toHaveAttribute('placeholder', 'Cerca');
      await typeIn('Cerca');
      expect(screen.getByRole('button', { name: 'Clear search' })).toBeVisible();
    });

    it('empty strings are forwarded as is (undefined is the way to get the default)', async () => {
      render(<Host clearSearchLabel="" filterBarLabel="" searchLabel="Cerca" />);
      await typeIn('Cerca');
      const bar = screen.getByRole('search');
      expect(bar).toHaveAttribute('aria-label', '');
      expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
      expect(within(bar).getAllByRole('button').some((b) => b.getAttribute('aria-label') === '')).toBe(true);
    });

    it('showSearch={false}: no error, the landmark keeps the given name while there are pills', () => {
      render(<Host showSearch={false} clearSearchLabel="X" searchPlaceholder="Y" filterBarLabel="Filtri" />);
      expect(screen.queryByRole('searchbox')).toBeNull();
      expect(screen.getByRole('search', { name: 'Filtri' })).toBeVisible();
    });

    it('showSearch={false} and no pills: no bar, the props are ignored', () => {
      render(<Host showSearch={false} withFilters={false} clearSearchLabel="X" filterBarLabel="Filtri" />);
      expect(screen.queryByRole('search')).toBeNull();
    });

    it('a change after the mount updates the names and keeps the typed text and the focus', async () => {
      const { rerender } = render(<Host searchLabel="Cerca" clearSearchLabel="Cancella" />);
      await typeIn('Cerca', 'abc');
      const input = screen.getByRole('searchbox', { name: 'Cerca' });
      expect(input).toHaveFocus();
      rerender(<Host searchLabel="Cerca" clearSearchLabel="Clear it" filterBarLabel="Bar" />);
      expect(screen.getByRole('button', { name: 'Clear it' })).toBeVisible();
      expect(screen.getByRole('search', { name: 'Bar' })).toBeVisible();
      expect(screen.getByRole('searchbox', { name: 'Cerca' })).toHaveValue('abc');
      expect(input).toHaveFocus();
    });

    it('"Clear filters" still moves the focus to the search box with clearSearchLabel set', async () => {
      const user = userEvent.setup();
      render(<Host clearSearchLabel="Cancella ricerca" searchLabel="Cerca" />);
      await user.type(screen.getByRole('searchbox', { name: 'Cerca' }), 'zzz{Enter}');
      await user.click(screen.getByRole('button', { name: 'Clear filters' }));
      expect(screen.getByRole('searchbox', { name: 'Cerca' })).toHaveFocus();
    });
  });
});

describe('<ListReport> root', () => {
  it('is a flex column that fills its parent, with a zero minimum height', () => {
    const { container } = render(<Host />);
    const root = container.firstElementChild as HTMLElement;
    for (const cls of ['flex', 'flex-col', 'h-full', 'min-h-0']) expect(root).toHaveClass(cls);
    expect(rootClass).toContain('min-h-0');
    // the table container takes what is left of the column
    expect(screen.getByRole('table').parentElement).toHaveClass('flex-1', 'min-h-0');
  });

  it('className wins over the defaults, the ref is the root and HTML props land on it', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(<Host reportRef={ref} className="h-96 gap-8" data-testid="report" id="r1" />);
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root).toHaveAttribute('data-testid', 'report');
    expect(root).toHaveAttribute('id', 'r1');
    expect(root).toHaveClass('h-96', 'gap-8');
    expect(root).not.toHaveClass('h-full', 'gap-3');
  });

  it('does not leak its own props onto the DOM', () => {
    const { container } = render(
      <Host
        titleLevel={3}
        actions={<span />}
        status="ready"
        errorMessage="x"
        onRetry={() => {}}
        onClearFilters={() => {}}
        loadingRowCount={3}
        labels={{ count: () => '(c)' }}
        filtersLabel="F"
        searchLabel="S"
        clearSearchLabel="C"
        searchPlaceholder="P"
        filterBarLabel="L"
        filterBarLabelledBy="B"
        showSearch
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    for (const name of [
      'table',
      'title',
      'titlelevel',
      'actions',
      'status',
      'errormessage',
      'onretry',
      'onclearfilters',
      'loadingrowcount',
      'labels',
      'filterslabel',
      'searchlabel',
      'clearsearchlabel',
      'searchplaceholder',
      'filterbarlabel',
      'filterbarlabelledby',
      'showsearch',
    ]) {
      expect(root.hasAttribute(name), name).toBe(false);
    }
    expect(root.getAttributeNames()).toEqual(['class']);
  });
});
