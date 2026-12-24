import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { compareKeys, createCollator, toSortKey } from './compare';
import { matchesSearch, parseSearchTerms } from './search';
import { clearFiltersChanges, clearFiltersTarget } from './active-filter';
import { DEFAULT_PAGE_SIZE, pageCountOf, pageRange, toPage, toPageSize, toRowCount } from './page-state';
import type {
  ListReportColumn,
  ListReportFilter,
  ListReportHeaderProps,
  ListReportPagination,
  ListReportQuery,
  ListReportSelection,
  ListReportSort,
  ListReportSortButtonProps,
  ListReportSortDirection,
  UseListReportOptions,
  UseListReportReturn,
} from './types';

const NO_FILTERS: readonly never[] = [];
const IMPLIED_STAGES = ['manualFiltering', 'manualSearch', 'manualSorting'] as const;
const DEFAULT_COMMIT_DELAY = 300;

const isSortable = <Row,>(column: ListReportColumn<Row>): boolean =>
  column.sortable !== false && (column.accessor !== undefined || column.compare !== undefined);

const opposite = (direction: ListReportSortDirection): ListReportSortDirection =>
  direction === 'asc' ? 'desc' : 'asc';

/** A comparable key for a sort (`''` = none). */
const sortToKey = (sort: ListReportSort | undefined): string => (sort ? `${sort.columnId}\u0000${sort.direction}` : '');

/** `value` is one we emitted: forget it and the older ones, true. Otherwise forget them all, false. */
const acknowledge = (emitted: string[], value: string): boolean => {
  const index = emitted.indexOf(value);
  if (index >= 0) emitted.splice(0, index + 1);
  else emitted.length = 0;
  return index >= 0;
};

/**
 * Headless List Report engine (columns + single-column sort). No DOM, no style.
 *
 * - Click cycle: `firstSortDirection` (default `'asc'`) -> the opposite -> no sort.
 * - Default comparator: numbers numerically, strings with `Intl.Collator` (numeric, case and
 *   diacritics insensitive), dates by time, booleans `false < true`, mixed types as `String(...)`.
 *   `null`, `undefined`, `''`, `NaN` and invalid dates always go last, in both directions. A
 *   custom `compare` replaces it and does not get that guarantee.
 *   The mixed-type fallback is not a total order (it is not transitive across types): do not rely
 *   on a specific order for columns that mix types.
 * - Memoize `columns` (e.g. `useMemo` or a module constant): a new array each render defeats the
 *   memoization of the handlers, of the sorted rows and of the table rows. See `ListReportColumn.cell`
 *   for what a memoized table row does not pick up.
 * - An uncontrolled `defaultSort`/`setSort` on a column that is not there yet stays pending until the
 *   column appears (it warns in development if `columns` is not empty); it resets to no sort only if
 *   a column that was active is removed. A `sortable: true` column with neither `accessor` nor
 *   `compare` is treated as not sortable.
 * - The sort is stable and never mutates `rows`.
 * - Pipeline: single-choice filter -> text search -> sort. `rows` is the result of all three.
 * - Server-side data: `manualFiltering`, `manualSearch` and `manualSorting` each turn their stage off (the
 *   rows go through as received); the state, the gestures and the callbacks stay the same. `query` is the
 *   one object to derive the request from.
 * - Filter: the active one is `filter` / the uncontrolled choice / `defaultFilter` / the first. An id
 *   that matches no filter applies no filter (all rows), is returned as `filter` and warns in
 *   development; `setFilter` with an unknown id is a no-op that warns in development.
 * - Search: `setSearchDraft` stores what the user typed; the rows follow the committed `searchQuery`,
 *   set by `commitSearch()` or `searchCommitDelay` ms after the last draft edit. The committed query is
 *   trimmed and split on whitespace; every term must be a case/diacritics-insensitive substring of a
 *   searchable column (or of `getSearchText`). A committed query changed from outside never overwrites
 *   a draft the user is editing, and drops its pending delayed commit (the draft is committed at the
 *   next edit or `commitSearch()`). So does a controlled `filter` or `sort` that changes from outside
 *   (not as the echo of a value the hook reported), e.g. Back in the browser moving only the pill.
 * - `onFilterChange`/`onSearchQueryChange` are called only for gestures, never for outside changes.
 * - Controlled `searchQuery`: the hook assumes the parent applies what `onSearchQueryChange` reports. A
 *   late echo of a reported value (e.g. a router that applies it asynchronously) never overwrites the
 *   draft; a parent that refuses a reported value should not rely on the same text being reported again,
 *   and an outside change equal to a reported, not yet applied value is treated as that echo.
 * - Memoize `getSearchText` (like `columns`): the search is recomputed whenever it changes.
 * - `onSortChange` is called only for a gesture (`toggleSort`/`setSort`), never when a controlled
 *   `sort` changes from outside.
 * - Selection (`selectable`): a set of ids on the data, controlled (`selectedIds`) or not
 *   (`defaultSelectedIds`), with the same contract: `onSelectedIdsChange` only for gestures, always a new
 *   `Set`, the received one never mutated. Sorting, filtering, searching, paging and new data never change it;
 *   the derived counts follow the current results and page (see `ListReportSelection`). The gestures are no-ops
 *   while `selectable` is off.
 *
 * @param options The rows, the columns and the optional sort, filter, search and selection state.
 * @returns The rows to show and the state and gestures that `ListReportTable` / `ListReport` render
 *   (pass the whole object as their `table` prop).
 */
export function useListReport<Row>(options: UseListReportOptions<Row>): UseListReportReturn<Row> {
  const {
    rows, columns, getRowId, sort: controlledSort, defaultSort, onSortChange, locale,
    filters: filtersOption, filter: controlledFilter, defaultFilter, onFilterChange,
    searchQuery: controlledQuery, defaultSearchQuery, onSearchQueryChange,
    searchCommitDelay, getSearchText,
    selectable, selectedIds: controlledSelected, defaultSelectedIds, onSelectedIdsChange, getRowLabel: getRowLabelOption,
    manualPagination = false, paginated: paginatedOption = false,
    page: controlledPageOption, defaultPage, onPageChange, pageSize: pageSizeOption,
    rowCount: rowCountOption, hasNextPage: hasNextPageOption,
  } = options;
  // A page of a server-side result: filtering, searching or sorting it on the client would be wrong.
  const manualFiltering = manualPagination || (options.manualFiltering ?? false);
  const manualSearch = manualPagination || (options.manualSearch ?? false);
  const manualSorting = manualPagination || (options.manualSorting ?? false);
  const paginated = manualPagination || paginatedOption;
  const controlled = controlledSort !== undefined;

  const [internalSort, setInternalSort] = useState<ListReportSort>(defaultSort ?? null);
  // Id of the uncontrolled sort column once it has actually been present and sortable.
  const [seenColumnId, setSeenColumnId] = useState<string | null>(null);
  const requested = controlled ? controlledSort : internalSort;

  const activeColumn = useMemo(() => {
    if (!requested) return undefined;
    const column = columns.find((c) => c.id === requested.columnId);
    return column && isSortable(column) ? column : undefined;
  }, [columns, requested]);
  const sort: ListReportSort = requested && activeColumn ? requested : null;

  // Uncontrolled: a sort whose column has not appeared yet (e.g. columns loaded asynchronously) stays
  // pending. Once the column was active and then goes away (or stops being sortable) the state goes
  // back to "no sort" instead of resurrecting if the column comes back.
  if (!controlled && internalSort !== null) {
    if (activeColumn && seenColumnId !== internalSort.columnId) setSeenColumnId(internalSort.columnId);
    else if (!activeColumn && seenColumnId === internalSort.columnId) {
      setInternalSort(null);
      setSeenColumnId(null);
    }
  }

  // --- Filter (single choice) ---
  const filters: readonly ListReportFilter<Row>[] = filtersOption ?? NO_FILTERS;
  const filterControlled = controlledFilter !== undefined;
  const [internalFilter, setInternalFilter] = useState<string | undefined>(defaultFilter);
  const defaultFilterId = defaultFilter ?? filters[0]?.id ?? null;
  const requestedFilter = (filterControlled ? controlledFilter : internalFilter) ?? defaultFilterId;
  const activeFilter = useMemo(
    () => (requestedFilter === null ? undefined : filters.find((f) => f.id === requestedFilter)),
    [filters, requestedFilter],
  );
  const predicate = manualFiltering ? undefined : activeFilter?.predicate;

  const filteredRows = useMemo<readonly Row[]>(
    () => (predicate ? rows.filter((row) => predicate(row)) : rows),
    [rows, predicate],
  );

  // --- Search: a draft (what the user typed) and a committed query (what filters the rows) ---
  const searchControlled = controlledQuery !== undefined;
  const [internalQuery, setInternalQuery] = useState(defaultSearchQuery ?? '');
  const committed = (searchControlled ? controlledQuery : internalQuery) ?? '';
  const [draft, setDraft] = useState(committed);
  const [seenCommitted, setSeenCommitted] = useState(committed);
  // Controlled mode: queries this hook emitted that the parent has not applied yet, oldest first.
  const inflight = useRef<string[]>([]);
  // Set when the committed query changed from outside: the effect below drops a pending commit.
  const outsideChange = useRef(false);
  // The committed query changed. A value we emitted coming back (a late echo) never touches the draft:
  // the user may have kept typing, or cleared the field, in the meantime. An outside change makes the
  // draft follow it if the user was not editing (draft equal to the previous committed query); if they
  // typed something else, their text stays: no "going back". Its pending delayed commit is dropped,
  // though: the outside value (e.g. Back in the browser) wins until the user edits again or commits,
  // so the timer does not overwrite it behind the user's back.
  if (committed !== seenCommitted) {
    setSeenCommitted(committed);
    const echo = inflight.current.indexOf(committed);
    if (echo >= 0) inflight.current.splice(0, echo + 1);
    else {
      inflight.current = [];
      // Uncontrolled, only our own commits move the committed query (they are not tracked in `inflight`).
      if (searchControlled) outsideChange.current = true;
      if (draft === seenCommitted) setDraft(committed);
    }
  }

  // Controlled filter and sort: the values this hook emitted that the parent has not applied yet (oldest
  // first) and the last value seen. A change that is not one of them comes from outside (e.g. Back that
  // only moves the pill): like an outside change of the query, it drops the pending delayed commit, so
  // the timer does not write the search on top of the navigation. The draft itself is left alone.
  const emittedFilters = useRef<string[]>([]);
  const emittedSorts = useRef<string[]>([]);
  const filterKey = controlledFilter !== undefined ? controlledFilter : null;
  const sortKey = controlledSort !== undefined ? sortToKey(controlledSort) : null;
  const seenControlled = useRef<{ filter: string | null; sort: string | null; page: string | null }>({
    filter: filterKey, sort: sortKey, page: null,
  });
  if (filterKey !== seenControlled.current.filter) {
    // Going from uncontrolled to controlled (or back) is not a change of value.
    if (filterKey !== null && seenControlled.current.filter !== null && !acknowledge(emittedFilters.current, filterKey)) {
      outsideChange.current = true;
    }
    seenControlled.current.filter = filterKey;
  }
  if (sortKey !== seenControlled.current.sort) {
    if (sortKey !== null && seenControlled.current.sort !== null && !acknowledge(emittedSorts.current, sortKey)) {
      outsideChange.current = true;
    }
    seenControlled.current.sort = sortKey;
  }

  const terms = useMemo(() => parseSearchTerms(committed), [committed]);
  const searchedRows = useMemo<readonly Row[]>(
    () =>
      manualSearch || terms.length === 0
        ? filteredRows
        : filteredRows.filter((row) => matchesSearch(row, terms, columns, getSearchText)),
    [manualSearch, filteredRows, terms, columns, getSearchText],
  );

  // --- Page (`paginated` / `manualPagination`) ---
  const pageSize = toPageSize(pageSizeOption) ?? DEFAULT_PAGE_SIZE;
  // Server-side: the last row count and "has next page" received. `undefined` keeps them (a page is loading),
  // so the page is never reset and Next does not switch off and on again while the next page loads.
  const [known, setKnown] = useState<{ rowCount: number | null; hasNextPage: boolean }>({ rowCount: null, hasNextPage: false });
  const receivedRowCount = rowCountOption === undefined ? known.rowCount : toRowCount(rowCountOption);
  const receivedHasNextPage = hasNextPageOption === undefined ? known.hasNextPage : hasNextPageOption;
  if (manualPagination && (receivedRowCount !== known.rowCount || receivedHasNextPage !== known.hasNextPage)) {
    setKnown({ rowCount: receivedRowCount, hasNextPage: receivedHasNextPage });
  }
  // Client-side the count is the results'; server-side `null` (the server gives no total) stays unknown even on
  // the last page, so `Pagination` keeps its compact form.
  const rowCount = manualPagination ? receivedRowCount : searchedRows.length;
  const pageCount = pageCountOf(rowCount, pageSize);
  const pageControlled = paginated && controlledPageOption !== undefined;
  const [internalPage, setInternalPage] = useState(() => toPage(defaultPage));
  const [seenPageSize, setSeenPageSize] = useState(pageSize);
  // Client-side with no rows at all (not loaded yet, or an empty reload) nothing is known, like `rowCount: undefined`
  // server-side: the page is limited for display only, never stored, and nothing warns. `defaultPage` or the page
  // the user was on comes back with the rows.
  const nothingKnown = !manualPagination && rows.length === 0;
  // `page` is the page on screen; `statePage` is the page the state holds, which the gestures start from. They
  // differ only uncontrolled with nothing known: page 1 on screen, the stored page kept for the rows.
  let page = 1;
  let statePage = 1;
  if (pageControlled) page = statePage = toPage(controlledPageOption);
  else if (paginated) {
    // Neither is a gesture, so no callback: a new page size starts again from the first page, and a page beyond
    // the last one (rows deleted, fewer results) becomes the last one.
    const start = pageSize !== seenPageSize ? 1 : internalPage;
    page = pageCount !== null && start > pageCount ? pageCount : start;
    const stored = nothingKnown ? start : page;
    if (stored !== internalPage) setInternalPage(stored);
    statePage = stored;
  }
  if (pageSize !== seenPageSize) setSeenPageSize(pageSize);
  const hasNextPage = paginated && (pageCount === null ? receivedHasNextPage : page < pageCount);

  // Controlled page: like the filter and the sort, a value that is not the echo of one this hook reported comes
  // from outside (Back in the browser) and drops the pending delayed commit of the search.
  const emittedPages = useRef<string[]>([]);
  const pageKey = pageControlled ? String(page) : null;
  if (pageKey !== seenControlled.current.page) {
    if (pageKey !== null && seenControlled.current.page !== null && !acknowledge(emittedPages.current, pageKey)) {
      outsideChange.current = true;
    }
    seenControlled.current.page = pageKey;
  }

  // Server-side, the rows on screen belong to the page they were received for: while the next one loads (the
  // same `rows`), the range still describes them, so the range and the rows change together. Kept in a ref
  // written after the commit, not in state: a `rows` built inline (`data?.rows ?? []`) is a new array on every
  // render, and a state update for it would render again forever.
  const shown = useRef({ rows, page, pageSize });
  const shownAt = manualPagination && shown.current.rows === rows ? shown.current : { page, pageSize };
  useEffect(() => {
    if (shown.current.rows !== rows) shown.current = { rows, page, pageSize };
  }, [rows, page, pageSize]);

  // Latest page state for the gestures (assigned during render). `page` is the page the state holds, not the one on
  // screen: uncontrolled with no rows yet (a first load, an empty reload), a sort, a filter or a search still resets
  // the stored page to 1, like the page index of other table libraries, where the limit to the last page is for
  // display only. A second gesture in the same batch (`clearFilters`: the filter, then the search) starts from the
  // page the first one reported, so page 1 is not reported twice. Uncontrolled, that page is written into `page`
  // (the state follows it). Controlled, the parent may refuse it, so it goes into `reported` instead, which lasts
  // only until the end of the batch (a microtask) or the next render: the next gesture starts again from the page on
  // screen, and a refused change is reported again.
  const pg = useRef({ paginated, controlled: pageControlled, page: statePage, pageCount, onPageChange, reported: null as number | null });
  // With nothing known there is no last page to limit `setPage` to: the page asked for waits for the rows.
  pg.current = { paginated, controlled: pageControlled, page: statePage, pageCount: nothingKnown ? null : pageCount, onPageChange, reported: null };
  const emitPage = useCallback((next: number) => {
    const current = pg.current;
    if (!current.controlled) {
      setInternalPage(next);
      current.page = next;
    } else {
      emittedPages.current.push(String(next));
      if (current.reported === null) queueMicrotask(() => { current.reported = null; });
      current.reported = next;
    }
    current.onPageChange?.(next);
  }, []);
  /** After a sort, filter or search gesture: back to page 1, in the same batch as the gesture's own callback. */
  const resetPage = useCallback(() => {
    const current = pg.current;
    if (current.paginated && (current.reported ?? current.page) !== 1) emitPage(1);
  }, [emitPage]);
  const setPage = useCallback(
    (next: number) => {
      const current = pg.current;
      if (!current.paginated) return;
      const target = current.pageCount === null ? toPage(next) : Math.min(toPage(next), current.pageCount);
      if (target !== (current.reported ?? current.page)) emitPage(target);
    },
    [emitPage],
  );

  // Latest values for the handlers (assigned during render so they never see a stale value).
  const fs = useRef({
    rows, filterControlled, filters, filter: requestedFilter, defaultFilterId, onFilterChange,
    searchControlled, committed, draft, delay: searchCommitDelay, onSearchQueryChange,
    manualFiltering, manualSearch,
  });
  fs.current = {
    rows, filterControlled, filters, filter: requestedFilter, defaultFilterId, onFilterChange,
    searchControlled, committed, draft, delay: searchCommitDelay, onSearchQueryChange,
    manualFiltering, manualSearch,
  };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => clearTimer, [clearTimer]);

  const commitQuery = useCallback((next: string) => {
    const current = fs.current;
    if (!current.searchControlled) {
      setInternalQuery(next);
      current.committed = next;
    } else inflight.current.push(next);
    current.onSearchQueryChange?.(next);
    resetPage();
  }, [resetPage]);

  /** The last query committed or emitted, whether or not the parent has applied it yet. */
  const lastCommitted = useCallback((): string => inflight.current.at(-1) ?? fs.current.committed, []);
  // The committed query moved under a draft that now equals it, or the query, the filter or the sort
  // changed from outside: nothing left to commit on a timer.
  useEffect(() => {
    if (outsideChange.current || fs.current.draft === lastCommitted()) clearTimer();
    outsideChange.current = false;
  }, [committed, draft, filterKey, sortKey, pageKey, clearTimer, lastCommitted]);

  const commitSearch = useCallback(() => {
    clearTimer();
    const text = fs.current.draft;
    if (text !== lastCommitted()) commitQuery(text);
  }, [clearTimer, commitQuery, lastCommitted]);

  const setSearchDraft = useCallback(
    (next: string) => {
      clearTimer();
      setDraft(next);
      const current = fs.current;
      current.draft = next;
      if (current.delay !== null && next !== lastCommitted()) {
        timer.current = setTimeout(() => {
          timer.current = null;
          commitSearch();
        }, current.delay ?? DEFAULT_COMMIT_DELAY);
      }
    },
    [clearTimer, commitSearch, lastCommitted],
  );

  const changeFilter = useCallback((id: string) => {
    const current = fs.current;
    if (!current.filterControlled) {
      setInternalFilter(id);
      current.filter = id;
    } else emittedFilters.current.push(id);
    current.onFilterChange?.(id);
    resetPage();
  }, [resetPage]);

  const setFilter = useCallback(
    (id: string) => {
      const current = fs.current;
      if (id === current.filter) return;
      if (!current.filters.some((f) => f.id === id)) {
        if (process.env.NODE_ENV !== 'production') {
          console.warn(`[formrail] useListReport: setFilter("${id}") ignored, no such filter.`);
        }
        return;
      }
      changeFilter(id);
    },
    [changeFilter],
  );

  const clearFilters = useCallback(() => {
    clearTimer();
    const current = fs.current;
    // The search is cleared too, so only the pill decides what is left: one decision, one `onFilterChange`,
    // taken from the current inputs and not from a later render (see `clearFiltersTarget`). The rows match the
    // applied query, not one emitted that the parent has not applied yet.
    const target = clearFiltersTarget({
      filters: current.filters, filter: current.filter, defaultFilterId: current.defaultFilterId, rows: current.rows,
      applied: current.committed, draft: current.draft,
      wholeRows: !(current.manualFiltering || (current.manualSearch && current.committed !== '')),
    });
    if (target !== null && target !== current.filter) changeFilter(target);
    setDraft('');
    current.draft = '';
    if (lastCommitted() !== '') commitQuery('');
  }, [clearTimer, changeFilter, commitQuery, lastCommitted]);

  // Whether "Clear filters" would change anything: without it the button is a dead end, so it is not shown.
  const canClearFilters = useMemo(
    () =>
      clearFiltersChanges({
        filters, filter: requestedFilter, defaultFilterId, rows, applied: committed, draft,
        wholeRows: !(manualFiltering || (manualSearch && committed !== '')),
      }),
    [filters, requestedFilter, defaultFilterId, rows, committed, draft, manualFiltering, manualSearch],
  );

  const direction = sort?.direction;
  const hasActive = activeColumn !== undefined;
  const accessor = activeColumn?.accessor;
  const compare = activeColumn?.compare;
  const collator = useMemo(() => createCollator(locale), [locale]);

  const sortedRows = useMemo<readonly Row[]>(() => {
    if (manualSorting || !direction || !hasActive) return searchedRows;
    const sign = direction === 'asc' ? 1 : -1;
    if (compare) {
      return searchedRows
        .map((row, index) => ({ row, index }))
        .sort((a, b) => compare(a.row, b.row) * sign || a.index - b.index)
        .map((entry) => entry.row);
    }
    const entries = searchedRows.map((row, index) => ({ row, index, key: toSortKey(accessor?.(row)) }));
    const filled = entries.filter((e) => !e.key.empty);
    const empty = entries.filter((e) => e.key.empty);
    filled.sort((a, b) => compareKeys(a.key, b.key, collator) * sign || a.index - b.index);
    return [...filled, ...empty].map((entry) => entry.row);
  }, [manualSorting, searchedRows, direction, hasActive, accessor, compare, collator]);

  // Client-side pagination pages the sorted results; server-side `rows` already is one page.
  const clientPaging = paginated && !manualPagination;
  const offset = paginated ? (page - 1) * pageSize : 0;
  const pageRows = useMemo<readonly Row[]>(
    () => (clientPaging ? sortedRows.slice(offset, offset + pageSize) : sortedRows),
    [clientPaging, sortedRows, offset, pageSize],
  );
  const { firstRow, lastRow } = pageRange(shownAt.page, shownAt.pageSize, pageRows.length);
  const pagination = useMemo<ListReportPagination | null>(
    () =>
      paginated
        ? { page, pageSize, pageCount, rowCount, hasNextPage, hasPreviousPage: page > 1, firstRow, lastRow, setPage }
        : null,
    [paginated, page, pageSize, pageCount, rowCount, hasNextPage, firstRow, lastRow, setPage],
  );

  // One object per distinct request: built from primitives, so that a `sort` object recreated with the
  // same value (a controlled literal) does not give a new query.
  const sortedColumnId = sort?.columnId;
  const query = useMemo<ListReportQuery>(
    () => ({
      page,
      pageSize: paginated ? pageSize : null,
      offset,
      sort: sortedColumnId !== undefined && direction ? { columnId: sortedColumnId, direction } : null,
      filter: requestedFilter,
      searchQuery: committed,
    }),
    [page, paginated, pageSize, offset, sortedColumnId, direction, requestedFilter, committed],
  );

  // Latest values for the handlers, so their identity does not depend on inline callbacks.
  // Assigned during render (not in an effect) so handlers never see a stale value.
  const latest = useRef({ columns, sort, controlled, onSortChange });
  latest.current = { columns, sort, controlled, onSortChange };

  const setSort = useCallback((next: ListReportSort) => {
    if (!latest.current.controlled) {
      setInternalSort(next);
      // Make a second gesture in the same batch start from this one, before the next render.
      const column = next && latest.current.columns.find((c) => c.id === next.columnId);
      latest.current.sort = column && isSortable(column) ? next : null;
    } else emittedSorts.current.push(sortToKey(next));
    latest.current.onSortChange?.(next);
    resetPage();
  }, [resetPage]);

  const toggleSort = useCallback(
    (columnId: string) => {
      const { columns: cols, sort: current } = latest.current;
      const column = cols.find((c) => c.id === columnId);
      if (!column || !isSortable(column)) return;
      const first = column.firstSortDirection ?? 'asc';
      let next: ListReportSort;
      if (current?.columnId === columnId && current.direction !== first) next = null;
      else if (current?.columnId === columnId) next = { columnId, direction: opposite(first) };
      else next = { columnId, direction: first };
      setSort(next);
    },
    [setSort],
  );

  const getHeaderProps = useCallback(
    (columnId: string): ListReportHeaderProps => {
      if (sortedColumnId !== columnId || !direction) return {};
      return { 'aria-sort': direction === 'asc' ? 'ascending' : 'descending' };
    },
    [sortedColumnId, direction],
  );

  const getSortButtonProps = useCallback(
    (columnId: string): ListReportSortButtonProps => {
      const column = columns.find((c) => c.id === columnId);
      if (!column || !isSortable(column)) return {};
      return { type: 'button', onClick: () => toggleSort(columnId) };
    },
    [columns, toggleSort],
  );

  // Development warnings, once per distinct problem.
  const warned = useRef(new Set<string>());
  const invalidId = requested && !activeColumn ? requested.columnId : null;
  // Like columns: no filters yet (asynchronous loading) is expected, not a mistake.
  const unknownFilter = requestedFilter !== null && !activeFilter && filters.length > 0 ? requestedFilter : null;
  // Stages `manualPagination` turns on although the options turn them off (names joined: a stable dependency).
  const overriddenStages = manualPagination ? IMPLIED_STAGES.filter((stage) => options[stage] === false).join(', ') : '';
  const pageOptionsWithoutPaging =
    !paginated &&
    (controlledPageOption !== undefined || defaultPage !== undefined || onPageChange !== undefined ||
      pageSizeOption !== undefined || rowCountOption !== undefined || hasNextPageOption !== undefined);
  const serverCountOnClient = clientPaging && (rowCountOption !== undefined || hasNextPageOption !== undefined);
  const invalidPageSize = pageSizeOption !== undefined && toPageSize(pageSizeOption) === null ? String(pageSizeOption) : null;
  const wholeDataset = manualPagination && rows.length > shownAt.pageSize;
  const pageBeyondEnd = pageControlled && !nothingKnown && pageCount !== null && page > pageCount ? page : null;
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const warnOnce = (key: string, message: string) => {
      if (warned.current.has(key)) return;
      warned.current.add(key);
      console.warn(`[formrail] useListReport: ${message}`);
    };
    // No columns yet (asynchronous loading): a pending sort is expected, not a mistake.
    if (invalidId !== null && columns.length > 0) {
      warnOnce(
        `sort:${invalidId}`,
        `the sort points at "${invalidId}", which is missing or not sortable; rows keep the input order.`,
      );
    }
    if (unknownFilter !== null) {
      warnOnce(`filter:${unknownFilter}`, `the filter "${unknownFilter}" does not exist; no filter is applied.`);
    }
    const columnIds = new Set<string>();
    for (const column of columns) {
      if (column.sortable === true && !column.accessor && !column.compare) {
        warnOnce(
          `nosort:${column.id}`,
          `column "${column.id}" is \`sortable\` but has no \`accessor\` or \`compare\`; it is treated as not sortable.`,
        );
      }
      if (columnIds.has(column.id)) warnOnce(`column:${column.id}`, `duplicate column id "${column.id}".`);
      columnIds.add(column.id);
    }
    const rowIds = new Set<string>();
    for (const row of rows) {
      const id = getRowId(row);
      if (rowIds.has(id)) warnOnce(`row:${id}`, `\`getRowId\` returned the duplicate id "${id}".`);
      rowIds.add(id);
    }
    for (const stage of overriddenStages === '' ? [] : overriddenStages.split(', ')) {
      warnOnce(`implied:${stage}`, `\`manualPagination\` implies \`${stage}\`; \`${stage}: false\` is ignored.`);
    }
    if (pageOptionsWithoutPaging) {
      warnOnce('page-options', 'the page options (`page`, `pageSize`, ...) are ignored without `paginated` or `manualPagination`.');
    }
    if (serverCountOnClient) {
      warnOnce('client-row-count', '`rowCount` and `hasNextPage` are ignored with client-side pagination: the results give them.');
    }
    if (invalidPageSize !== null) {
      warnOnce(`page-size:${invalidPageSize}`, `\`pageSize\` ${invalidPageSize} is not a whole number of at least 1; ${DEFAULT_PAGE_SIZE} is used.`);
    }
    if (wholeDataset) {
      warnOnce('whole-dataset', 'with `manualPagination`, `rows` is longer than `pageSize`: pass one page of the result, not the whole dataset.');
    }
    if (pageBeyondEnd !== null) {
      warnOnce(`page-range:${pageBeyondEnd}`, `the controlled \`page\` ${pageBeyondEnd} is beyond the last page; it is kept.`);
    }
  }, [invalidId, unknownFilter, columns, rows, getRowId, overriddenStages, pageOptionsWithoutPaging, serverCountOnClient, invalidPageSize, wholeDataset, pageBeyondEnd]);

  const selection = useSelection({
    enabled: selectable === true,
    rows,
    resultRows: sortedRows,
    pageRows,
    serverPaging: manualPagination,
    columns,
    getRowId,
    controlledSelected,
    defaultSelectedIds,
    onSelectedIdsChange,
    getRowLabel: getRowLabelOption,
  });

  return {
    rows: pageRows,
    columns,
    getRowId,
    locale,
    sort,
    toggleSort,
    setSort,
    getHeaderProps,
    getSortButtonProps,
    filters,
    filter: requestedFilter,
    setFilter,
    searchQuery: committed,
    searchDraft: draft,
    setSearchDraft,
    commitSearch,
    clearFilters,
    totalCount: rows.length,
    resultCount: searchedRows.length,
    query,
    pagination,
    manualNarrowing: manualFiltering || manualSearch,
    manualFiltering,
    manualPagination,
    canClearFilters,
    selection,
  };
}

/** @internal The shared empty id set (never mutated). Not re-exported by the package index. */
export const EMPTY_IDS: ReadonlySet<string> = new Set<string>();
const NO_IDS: readonly string[] = [];

interface SelectionInput<Row> {
  enabled: boolean;
  rows: readonly Row[];
  resultRows: readonly Row[];
  /** The rows of the current page: `resultRows` itself without client-side pagination. */
  pageRows: readonly Row[];
  /** `manualPagination`: the results the client has are one page of the server's. */
  serverPaging: boolean;
  columns: readonly ListReportColumn<Row>[];
  getRowId: (row: Row) => string;
  controlledSelected: ReadonlySet<string> | undefined;
  defaultSelectedIds: ReadonlySet<string> | undefined;
  onSelectedIdsChange: ((ids: ReadonlySet<string>) => void) | undefined;
  getRowLabel: ((row: Row) => string) | undefined;
}

/** Number of ids of `a` that are in `b`, walking the smaller of the two. */
function countShared(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let n = 0;
  for (const id of small) if (large.has(id)) n++;
  return n;
}

/**
 * The selection: a set of ids on the data, never the DOM. The ids of the input and of the results are
 * computed once per change of the data/results (one `getRowId` per row); a change of the selection only
 * walks the selected ids (or the result ids, whichever is smaller), never calls `getRowId` and never does
 * work per rendered row. With `enabled: false` nothing is computed. The page level (client-side pagination)
 * walks only the rows of the page; without it the page is the results, and nothing more is computed.
 */
function useSelection<Row>(input: SelectionInput<Row>): ListReportSelection<Row> {
  const { enabled, rows, resultRows, pageRows, serverPaging, columns, getRowId, controlledSelected, defaultSelectedIds, onSelectedIdsChange } = input;
  const getRowLabelOption = input.getRowLabel;
  const controlled = controlledSelected !== undefined;
  const [internalSelected, setInternalSelected] = useState<ReadonlySet<string>>(defaultSelectedIds ?? EMPTY_IDS);
  const selectedIds = (controlled ? controlledSelected : internalSelected) ?? EMPTY_IDS;

  // Ids of the input rows and of the results (in the order of the results), per change of the data.
  const inputIds = useMemo<ReadonlySet<string>>(
    () => (enabled ? new Set(rows.map((row) => getRowId(row))) : EMPTY_IDS),
    [enabled, rows, getRowId],
  );
  const resultIds = useMemo<readonly string[]>(
    () => (enabled ? resultRows.map((row) => getRowId(row)) : NO_IDS),
    [enabled, resultRows, getRowId],
  );
  const resultIdSet = useMemo<ReadonlySet<string>>(() => (enabled ? new Set(resultIds) : EMPTY_IDS), [enabled, resultIds]);
  // The page: the results themselves unless client-side pagination slices them.
  const onePage = pageRows === resultRows;
  const pageIds = useMemo<readonly string[]>(
    () => (onePage ? resultIds : enabled ? pageRows.map((row) => getRowId(row)) : NO_IDS),
    [onePage, resultIds, enabled, pageRows, getRowId],
  );
  const pageIdSet = useMemo<ReadonlySet<string>>(
    () => (onePage ? resultIdSet : enabled ? new Set(pageIds) : EMPTY_IDS),
    [onePage, resultIdSet, enabled, pageIds],
  );

  // Two levels, so that a change of page walks only the rows of the page, never the results again.
  const counts = useMemo(() => {
    if (!enabled || selectedIds.size === 0) return { known: 0, inResults: 0, hidden: 0 };
    // Selected among the results the client has; server-side the others are on the server's other pages.
    const known = countShared(selectedIds, resultIdSet);
    const hidden = countShared(selectedIds, inputIds) - known;
    return { known, inResults: serverPaging ? selectedIds.size : known, hidden };
  }, [enabled, selectedIds, resultIdSet, inputIds, serverPaging]);
  const onPage = useMemo(
    () => (!enabled || selectedIds.size === 0 ? 0 : onePage ? counts.known : countShared(selectedIds, pageIdSet)),
    [enabled, selectedIds, onePage, counts.known, pageIdSet],
  );

  const stateOf = (selected: number, size: number): boolean | 'indeterminate' =>
    size === 0 || selected === 0 ? false : selected === size ? true : 'indeterminate';
  const allResultsState = stateOf(counts.known, resultIdSet.size);
  const allPageRowsState = stateOf(onPage, pageIdSet.size);

  // Latest values for the gestures (assigned during render; a gesture also updates `selectedIds` right
  // away when uncontrolled, so a second gesture in the same batch starts from the first).
  const latest = useRef({ enabled, controlled, selectedIds, resultIds, pageIds, onSelectedIdsChange });
  latest.current = { enabled, controlled, selectedIds, resultIds, pageIds, onSelectedIdsChange };

  const emit = useCallback((next: ReadonlySet<string>) => {
    const current = latest.current;
    if (!current.controlled) {
      setInternalSelected(next);
      current.selectedIds = next;
    }
    current.onSelectedIdsChange?.(next);
  }, []);

  const toggle = useCallback(
    (id: string) => {
      const current = latest.current;
      if (!current.enabled) return;
      const next = new Set(current.selectedIds);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      emit(next);
    },
    [emit],
  );

  const setSelectedIds = useCallback(
    (ids: ReadonlySet<string>) => {
      if (!latest.current.enabled) return;
      // A copy: a later mutation of the caller's set must not change the state behind the hook's back.
      emit(new Set(ids));
    },
    [emit],
  );

  // Adds every id of `ids`, or removes them when all are selected; the other selected ids stay.
  const toggleAll = useCallback(
    (ids: readonly string[]) => {
      const current = latest.current;
      if (!current.enabled || ids.length === 0) return;
      const allSelected = ids.every((id) => current.selectedIds.has(id));
      const next = new Set(current.selectedIds);
      if (allSelected) for (const id of ids) next.delete(id);
      else for (const id of ids) next.add(id);
      emit(next);
    },
    [emit],
  );
  const toggleAllResults = useCallback(() => toggleAll(latest.current.resultIds), [toggleAll]);
  const toggleAllPageRows = useCallback(() => toggleAll(latest.current.pageIds), [toggleAll]);

  const clearSelection = useCallback(() => {
    const current = latest.current;
    if (!current.enabled || current.selectedIds.size === 0) return;
    emit(new Set<string>());
  }, [emit]);

  const isSelected = useCallback((id: string) => enabled && selectedIds.has(id), [enabled, selectedIds]);

  const getSelectedRows = useCallback(
    (): readonly Row[] => (enabled && selectedIds.size > 0 ? pageRows.filter((_, index) => selectedIds.has(pageIds[index] as string)) : []),
    [enabled, selectedIds, pageRows, pageIds],
  );

  const labelColumn = useMemo(() => columns.find((column) => column.accessor !== undefined), [columns]);
  const getRowLabel = useCallback(
    (row: Row): string => {
      if (getRowLabelOption) return getRowLabelOption(row);
      const value = labelColumn?.accessor?.(row);
      const text = value === null || value === undefined ? '' : String(value).trim();
      return text !== '' ? text : getRowId(row);
    },
    [getRowLabelOption, labelColumn, getRowId],
  );

  return useMemo(
    () => ({
      enabled,
      selectedIds,
      isSelected,
      toggle,
      setSelectedIds,
      toggleAllResults,
      toggleAllPageRows,
      clearSelection,
      allResultsState,
      allPageRowsState,
      selectedResultCount: counts.inResults,
      hiddenSelectedCount: counts.hidden,
      otherPagesSelectedCount: counts.inResults - onPage,
      getSelectedRows,
      getRowLabel,
    }),
    [
      enabled, selectedIds, isSelected, toggle, setSelectedIds, toggleAllResults, toggleAllPageRows, clearSelection,
      allResultsState, allPageRowsState, counts, onPage, getSelectedRows, getRowLabel,
    ],
  );
}
