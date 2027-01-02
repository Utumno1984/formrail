import type { ReactNode, RefObject } from 'react';

export type ListReportSortDirection = 'asc' | 'desc';

/** Single-column sort state. `null` = no sort (the input order). */
export type ListReportSort = {
  /** `id` of the sorted column. */
  columnId: string;
  /** `asc` or `desc`. */
  direction: ListReportSortDirection;
} | null;

export interface ListReportColumn<Row> {
  /** Unique, stable id of the column. */
  id: string;
  /** Content of the column header (inside its sort button when the column is sortable). */
  header: ReactNode;
  /**
   * Value used for sorting (and, in the future, filtering and searching). Without `cell` it is also
   * the text of the cell: the rules on `cell` about memoized rows apply to it in that role.
   */
  accessor?: (row: Row) => unknown;
  /**
   * Cell content for the table that consumes the hook; the hook itself never calls it.
   *
   * Table rows are memoized, so a render of the parent alone does not call `cell`. It runs for a row
   * only when that row renders: when the row object or the `columns` array is a different one, when
   * the row becomes selected or deselected, or when its id, its selection label or the function
   * `labels.selectRow` changes.
   *
   * - **Compute the content from `row` and from values `columns` was built with.** With the same
   *   `columns` array, a value read in any other way (a ref, a module variable such as the current
   *   language, a store snapshot, `Date.now()`, the selection of other rows) stays on screen as it was
   *   when the row last rendered, even if the parent renders with a new value. To refresh every row,
   *   make that value a dependency of the `useMemo` that builds `columns`. To refresh only a part of
   *   the cell, return a component that subscribes to the value itself (context, store hook): it
   *   updates on its own, without a render of the row.
   * - **Replace a changed row, never mutate it.** `row.status = 'paid'` followed by a render of the
   *   parent shows the old status, because the object is the same: pass a new object in `rows`
   *   (`rows.map((r) => (r.id === id ? { ...r, status: 'paid' } : r))`).
   */
  cell?: (row: Row) => ReactNode;
  /** Sortable only with an `accessor` or a `compare`; `false` opts out. */
  sortable?: boolean;
  /**
   * Replaces the default comparator. The hook applies the direction (it negates the result for
   * `desc`) and keeps the sort stable. Empty values go last only with the default comparator: a
   * custom `compare` receives every row and decides on its own.
   */
  compare?: (a: Row, b: Row) => number;
  /**
   * Included in the text search when `accessor` returns a string or a number (default: yes);
   * `false` opts out. Numbers are searched as `String(value)`: no localized formatting.
   */
  searchable?: boolean;
  /** Direction of the first click on this column. Default: `'asc'`. The cycle is first -> opposite -> none. */
  firstSortDirection?: ListReportSortDirection;
  // Layout fields: only declared here, consumed by the table component.
  /**
   * Horizontal alignment of the header and of the cells (e.g. `end` for amounts). `end` also gives tabular figures,
   * so that the digits of a numeric column stack and an updated value keeps its width. Default `'start'`.
   */
  align?: 'start' | 'center' | 'end';
  /** Column width: a number (px) or a CSS length/percentage. Columns without one share the remaining space equally. */
  width?: number | string;
  /**
   * Counted in the minimum width of the whole table (default 120px) so that a narrow container
   * scrolls instead of squeezing the columns. It does not reserve space for this column alone:
   * columns without a `width` share what is left equally.
   */
  minWidth?: number | string;
  /**
   * Truncate text cells with an ellipsis (default `true`). With `false` the text wraps and the row
   * grows beyond `--rop-list-report-row-height`.
   */
  truncate?: boolean;
}

/**
 * One single-choice filter pill. Without `predicate` it keeps every row (e.g. "All") when the hook filters on
 * the client; with `manualFiltering` the server decides what each pill keeps (see `manualFiltering`).
 */
export interface ListReportFilter<Row> {
  /** Unique, stable id: the value of `filter`, `defaultFilter` and `onFilterChange`. */
  id: string;
  /** Text of the pill. */
  label: string;
  /** Keeps a row when it returns `true`. Memoize it with `filters`: a new function recomputes the results. */
  predicate?: (row: Row) => boolean;
}

export interface UseListReportOptions<Row> {
  /**
   * The rows arrive already filtered (e.g. by a server): the hook does not apply the `predicate` of the
   * active filter. `filter`, `setFilter` and `onFilterChange` work as usual, and a filter needs no
   * `predicate`: the unfiltered pill is then the first one without a `predicate`, so put "All" first.
   * Fetching and filtering are yours. `totalCount` is the number of rows you give, not of the records
   * behind them, so under a narrowed list the default count reads only the number of results (`labels.resultCount`)
   * when the two are equal; a custom `labels.count` is always used as it is.
   * Default `false`.
   *
   * ```tsx
   * const [data, setData] = useState<Invoice[]>([]);
   * const [status, setStatus] = useState<ListReportTableStatus>('loading');
   * const table = useListReport({
   *   rows: data, columns, getRowId, filters,
   *   manualFiltering: true, manualSearch: true, manualSorting: true,
   * });
   * // Fetch on change: `query` is the same object until one of its fields changes.
   * useEffect(() => {
   *   const abort = new AbortController();
   *   setStatus('loading');
   *   fetchInvoices(table.query, abort.signal)
   *     .then((rows) => { setData(rows); setStatus('ready'); })
   *     .catch((error) => { if (error.name !== 'AbortError') setStatus('error'); });
   *   return () => abort.abort();
   * }, [table.query]);
   * return <ListReport title="Invoices" table={table} status={status} />;
   * ```
   */
  manualFiltering?: boolean;
  /**
   * The rows arrive already searched: the hook does not apply the text search (`getSearchText` and
   * `searchable` are ignored). `searchQuery`, `setSearchDraft`, `commitSearch` and `onSearchQueryChange`
   * work as usual; matching the text is yours. See `manualFiltering` for the fetch-on-change pattern.
   * Default `false`.
   */
  manualSearch?: boolean;
  /**
   * The rows arrive already sorted: the hook keeps their order. `sort`, `toggleSort`, `setSort`,
   * `onSortChange`, the header's cycle and `aria-sort` work as usual, and a column is sortable by the
   * same rule (it has an `accessor` or a `compare`). Ordering is yours, and it must be stable (break
   * ties with a unique field), or equal rows move between requests. See `manualFiltering` for the
   * fetch-on-change pattern. Default `false`.
   */
  manualSorting?: boolean;
  /**
   * Client-side pagination, for data already in the browser: the hook filters, searches and sorts every row of
   * `rows`, then returns the current page in `rows` (`pageSize` rows from `pagination.firstRow`). `totalCount` and
   * `resultCount` keep counting every row and every result, and `pagination.rowCount` is `resultCount`. A sort,
   * filter or search gesture goes back to page 1. `rowCount` and `hasNextPage` are ignored (with a development
   * warning): they come from the results. For a large dataset, page on the server instead (`manualPagination`).
   * Default `false`.
   */
  paginated?: boolean;
  /**
   * Server-side pagination: `rows` is one page of the result, and `query` is the request for it. Implies
   * `paginated`, `manualFiltering`, `manualSearch` and `manualSorting` (an explicit `false` for one of them is
   * ignored, with a development warning: filtering or sorting one page on the client would be wrong). Give the
   * matching row count in `rowCount` (or `null` and `hasNextPage`). Passing more rows than `pageSize` logs a
   * development warning. Default `false`.
   *
   * While the next page loads, keep the previous rows (a `ListReport` keeps them with `status="loading"`) and pass
   * `rowCount` and `hasNextPage` as `undefined` or as the previous values: the range, the count and the rows then
   * change together when the answer arrives, and Next does not switch off in between.
   *
   * ```tsx
   * const [result, setResult] = useState<{ rows: Invoice[]; total: number }>();
   * const table = useListReport({
   *   rows: result?.rows ?? [], columns, getRowId, filters, manualPagination: true, rowCount: result?.total,
   * });
   * useEffect(() => {
   *   const abort = new AbortController();
   *   // offset/pageSize, sort, filter and searchQuery: e.g. `$skip`, `$top`, `$orderby`, `$filter`, `$search`.
   *   fetchInvoices(table.query, abort.signal).then(setResult, () => {});
   *   return () => abort.abort();
   * }, [table.query]);
   * ```
   */
  manualPagination?: boolean;
  /**
   * Controlled 1-based page (with `paginated` or `manualPagination`). `undefined` leaves the hook uncontrolled.
   * A controlled page beyond the last one is kept as it is (with a development warning): move it yourself.
   * Fractions are floored; below 1 or not a number is page 1.
   */
  page?: number;
  /** Initial page when uncontrolled. Default 1. */
  defaultPage?: number;
  /**
   * Called only for a gesture: `pagination.setPage`, and the reset to page 1 that a sort, filter or search
   * gesture (also the delayed commit and `clearFilters`) causes on another page, in the same batch as the
   * gesture's own callback (so a parent that applies both renders once, with one new `query`). Never when
   * `page` changes from outside, nor when the hook itself moves an uncontrolled page (a new `pageSize`, a page
   * beyond the last).
   */
  onPageChange?: (page: number) => void;
  /**
   * Rows per page. Default 25 (also for a value that is not a whole number of at least 1, with a development
   * warning). A change takes an uncontrolled page back to 1, with no callback.
   */
  pageSize?: number;
  /**
   * With `manualPagination`: the rows that match the current filter and search on the server, ignoring the page
   * (OData `$count`). A number is known; `null` = the server gives no total (cursor paging): `hasNextPage`
   * decides, and the total stays unknown (`pagination.pageCount` `null`) even on the last page; `undefined` =
   * not known yet (the first load, or a page loading): the last value received is kept, and the page never moves.
   * An uncontrolled page beyond the last one after the count shrinks becomes the last one, with no callback.
   *
   * Cursor recipe (an API that takes `after` and `limit`, sends no total, and one row more than asked when a next
   * page exists): show `pageSize` rows, and pass `rowCount: null` with `hasNextPage` = whether the extra row came
   * (`undefined` for both until the first answer). Keep a page → cursor map
   * (page 1: no cursor; each answer stores the cursor of the page after it) and ask for `query.page` after its cursor.
   * Control `page`, and apply `onPageChange` only for a page in the map: Next can be pressed before the answer that
   * brings its cursor. Start a new map, on page 1, when the sort, the filter, the search or the page size change (a new
   * `pageSize` does not move a controlled page). The
   * story "Server-side pagination, unknown total" of `Floorplans/List Report` is the complete example.
   */
  rowCount?: number | null;
  /**
   * With `manualPagination` and `rowCount: null`: whether a page after the current one exists. `undefined` keeps
   * the last value received (default `false`). Ignored with a numeric `rowCount`.
   */
  hasNextPage?: boolean;
  /**
   * The data, in input order. Never mutated; replace a changed row with a new object (see `ListReportColumn.cell`).
   * With pagination keep its identity stable between renders (`useMemo`, or the query's data): a new array on every
   * render is taken as new rows, so the range and the counts follow the new page at once instead of the rows on screen.
   */
  rows: readonly Row[];
  /** The columns. Memoize the array (`useMemo` or a module constant): a new one each render defeats the memoization. */
  columns: readonly ListReportColumn<Row>[];
  /** Unique, stable id of a row (a duplicate is reported with a development warning). */
  getRowId: (row: Row) => string;
  /** Controlled sort (`null` = none). `undefined` leaves the hook uncontrolled. */
  sort?: ListReportSort;
  /** Initial sort when uncontrolled. On a column not there yet it stays pending until the column appears. Default: none. */
  defaultSort?: ListReportSort;
  /** Called only for a gesture (`toggleSort`, `setSort`), never when `sort` changes from outside. */
  onSortChange?: (sort: ListReportSort) => void;
  /** Locale of the default string comparator (`Intl.Collator`). Default: the runtime locale. */
  locale?: string | string[];
  /** Single-choice filters. The active one defaults to `defaultFilter`, else the first. */
  filters?: readonly ListReportFilter<Row>[];
  /** Controlled filter id. `undefined` leaves the hook uncontrolled. */
  filter?: string;
  /** Initial filter id when uncontrolled, and the one `clearFilters` goes back to. Default: the first filter. */
  defaultFilter?: string;
  /** Called only for a gesture (`setFilter`, `clearFilters`), never when `filter` changes from outside. */
  onFilterChange?: (filter: string) => void;
  /** Controlled committed search query. `undefined` leaves the hook uncontrolled. */
  searchQuery?: string;
  /** Initial committed query (and draft) when uncontrolled. Default `''`. */
  defaultSearchQuery?: string;
  /** Called only when the query is committed by the hook (`commitSearch`, the delay, `clearFilters`). */
  onSearchQueryChange?: (query: string) => void;
  /**
   * Milliseconds after the last `setSearchDraft` before the draft is committed. Default 300;
   * `null` = only `commitSearch()` commits. A change applies from the next draft edit.
   */
  searchCommitDelay?: number | null;
  /** Replaces the per-column search text of a row (`searchable` and `accessor` are then ignored). */
  getSearchText?: (row: Row) => string;
  /**
   * Multiple selection on the data (ids, never the DOM). Default `false`: `selection.enabled` is
   * `false`, no selection is computed and `ListReportTable`/`ListReport` render exactly as without it.
   */
  selectable?: boolean;
  /**
   * Controlled selected ids. `undefined` leaves the hook uncontrolled. The hook never mutates it: pass
   * a new `Set` for every change (e.g. the one `onSelectedIdsChange` gave you).
   */
  selectedIds?: ReadonlySet<string>;
  /** Initial selected ids when uncontrolled. Default: none. */
  defaultSelectedIds?: ReadonlySet<string>;
  /**
   * Called only for a gesture (`toggle`, `toggleAllResults`, `clearSelection`, `setSelectedIds`), never
   * when `selectedIds` changes from outside. Always receives a new `Set`.
   */
  onSelectedIdsChange?: (ids: ReadonlySet<string>) => void;
  /**
   * Name of a row, used for the accessible names of its controls: its checkbox with `selectable`
   * ("Select INV-0001") and the trigger of its actions menu with `rowActions` ("Actions for
   * INV-0001"). Resolved with or without `selectable`. Default: the text of the first column with an
   * `accessor` (`String(accessor(row))`), else `getRowId(row)`. Memoize it like `columns`.
   */
  getRowLabel?: (row: Row) => string;
}

/** What `ListReportRowAction.onSelect` receives. */
export interface ListReportRowActionContext {
  /**
   * The element that should get the focus back when an overlay opened by the action closes: the
   * control that was used (the trigger of the row's actions menu, or the action's inline button with
   * `rowActionsInline`) while it is in the document; the visible control of the same row when the
   * table changed form in the meantime (inline ↔ menu); the table's scroll container once it is gone
   * (the action deleted the row, e.g. after `await confirm(…)`). Read it when the focus is returned,
   * not when the action runs. Pass it as the `returnFocusRef` of a `Dialog`, a `ConfirmDialog` or
   * `useConfirmDialog`'s `confirm()`.
   */
  returnFocusRef: RefObject<HTMLElement | null>;
}

/** One action of a row, an item of its actions menu (`rowActions` of `ListReportTable`/`ListReport`). */
export interface ListReportRowAction {
  /** Unique within the row and stable (the React key of the item). A duplicate is reported with a development error. */
  id: string;
  /** Text of the menu item. Name the action ("Delete…"), it is the item's accessible name. */
  label: string;
  /**
   * Decorative icon shown before the label (an `<svg>`, sized by the item). With `rowActionsInline`
   * only an action with an icon can be an inline icon button (its label is then the tooltip, and part
   * of the button's name through `labels.rowAction`).
   */
  icon?: ReactNode;
  /**
   * Called once per click, Enter or Space on the enabled item (before the menu closes) or on the
   * enabled inline button. Never called while `disabled`.
   */
  onSelect: (context: ListReportRowActionContext) => void;
  /**
   * Shown but not selectable, by pointer or keyboard (the arrow keys skip it); `aria-disabled` on the
   * item. Inline: `aria-disabled`, still focusable (its tooltip still shows), click/Enter/Space do nothing.
   * Give a `disabledReason` whenever the user may wonder why: a disabled action with no reason logs a
   * development warning (`[formrail] design: disabled-reason`), once per action.
   */
  disabled?: boolean;
  /**
   * Why the action is unavailable for this row (e.g. "Archived records cannot be deleted"). Given, the action is
   * disabled (with or without `disabled`: `onSelect` is never called) and both forms explain it with the same
   * reason:
   * - the inline button stays focusable and `aria-disabled`, is described by the reason (`aria-describedby`; its
   *   name does not change), and its tooltip reads `<label>: <reason>` (a trailing ellipsis of the label left out:
   *   "Delete: …", not "Delete…: …"), on hover, on keyboard focus and on a tap;
   * - the menu item stays reachable with the arrow keys (it explains itself), is `aria-disabled`, shows the reason as
   *   secondary text and is described by it (see `MenuItem` `disabledReason`).
   *
   * Plain text only.
   * `false`, `null`, `undefined` and a blank string count as no reason, so `!selected && reason` can be passed as is.
   */
  disabledReason?: string | false | null | undefined;
  /** `danger`: a destructive action (the item's danger tone). Default `'default'`. */
  tone?: 'default' | 'danger';
}

/**
 * The actions of each row, for the actions column of `ListReportTable`/`ListReport`. An empty array
 * leaves the row's cell empty (the column stays). Called while a row renders, and rows are memoized:
 * the same rules as `ListReportColumn.cell` apply — compute the actions from `row` and from values
 * the function was built with, and memoize the function (`useCallback`) with those values as
 * dependencies: a new function re-renders every row (correct, only slower), a stable one reading
 * other values leaves the rows on screen as they were.
 */
export type ListReportRowActions<Row> = (row: Row) => readonly ListReportRowAction[];

/**
 * Selection state and gestures (`UseListReportReturn.selection`). The effective selection is
 * "selected ∩ current results": ids hidden by the filter or the search stay selected (going back to
 * the pill shows them again), but they are not counted in `allResultsState`/`selectedResultCount` and
 * never returned by `getSelectedRows()`, so a bulk action only acts on rows the user can see. Ids no
 * longer in the data are ignored by every count and kept in `selectedIds` (pruning them would be a
 * change that is not a gesture): a consumer that deletes rows updates the selection itself.
 *
 * With pagination (`paginated` or `manualPagination`) the selection is kept by id across pages: paging, sorting,
 * filtering and searching never change it. The page level is apart: `getSelectedRows()`, `allPageRowsState` and
 * `toggleAllPageRows` see only the rows of the current page, `otherPagesSelectedCount` counts the others.
 * Server-side (`manualPagination`) the client has only the rows of the page, so every selected id that is not on
 * it counts as a result on another page (the server filters: nothing is "hidden by filters", and an id the server no
 * longer returns cannot be told apart from one on another page); `allResultsState` and `toggleAllResults` work on
 * the page there.
 *
 * Bulk actions: a server-side action on every selected row sends `selectedIds`; an action on the rows the user
 * sees takes `getSelectedRows()`. Client-side `selectedIds` also holds the ids hidden by the filters or the search
 * (`hiddenSelectedCount`): an action meant for the current results only keeps the ids of `getSelectedRows()` per page, or
 * filters `selectedIds` itself.
 *
 * @example
 * ```tsx
 * <ListReport
 *   table={table}
 *   bulkActions={(selection) => (
 *     <>
 *       <Button disabled={selection.selectedResultCount === 0} onClick={() => archive([...selection.selectedIds])}>
 *         Archive
 *       </Button>
 *       <Button disabled={selection.getSelectedRows().length === 0} onClick={() => print(selection.getSelectedRows())}>
 *         Print this page's rows
 *       </Button>
 *     </>
 *   )}
 * />
 * ```
 */
export interface ListReportSelection<Row> {
  /** The `selectable` option. */
  enabled: boolean;
  /** The selected ids as they are (including hidden or missing ones). */
  selectedIds: ReadonlySet<string>;
  /** O(1). */
  isSelected: (id: string) => boolean;
  /** Gesture: adds or removes one id. */
  toggle: (id: string) => void;
  /** Gesture: replaces the whole selection (a primitive for extensions, e.g. range selection). */
  setSelectedIds: (ids: ReadonlySet<string>) => void;
  /**
   * Gesture: when every current result is selected, removes the results (ids hidden by the filters
   * stay selected); otherwise adds every current result. No-op with no results.
   */
  toggleAllResults: () => void;
  /** Gesture: empties the selection, hidden ids included. No-op when already empty. */
  clearSelection: () => void;
  /**
   * Gesture: when every row of the current page is selected, removes them; otherwise adds every row of the page.
   * The ids of the other pages, and those hidden by the filters, stay as they are. No-op with no row on the page.
   * Without pagination the page is every current result: the same as `toggleAllResults`.
   */
  toggleAllPageRows: () => void;
  /** State of the "select all results" checkbox, over the current results only (`false` with none). */
  allResultsState: boolean | 'indeterminate';
  /**
   * State of the header checkbox with pagination ("Select all rows on this page"), over the rows of the current page
   * only (`false` with none). Without pagination the same as `allResultsState`.
   */
  allPageRowsState: boolean | 'indeterminate';
  /**
   * Selected ids among the current results (filter + search), on every page. Server-side: every selected id (those
   * not on the page are on the server's other pages).
   */
  selectedResultCount: number;
  /** Selected ids present in the data but hidden by the filter or the search. */
  hiddenSelectedCount: number;
  /**
   * Of `selectedResultCount`, the ids that are not on the current page (`0` without pagination): the selection bar
   * says them ("3 selected (2 on other pages)").
   */
  otherPagesSelectedCount: number;
  /**
   * The selected rows of the current page (without pagination: among the current results), in the order of `rows`.
   * Every selected id, the other pages included, is in `selectedIds`.
   */
  getSelectedRows: () => readonly Row[];
  /** The `getRowLabel` option, resolved (with its default), also when `enabled` is `false`. */
  getRowLabel: (row: Row) => string;
}

export interface ListReportHeaderProps {
  /** Present only on the sorted column. */
  'aria-sort'?: 'ascending' | 'descending';
}

export interface ListReportSortButtonProps {
  /** `'button'` (never a form submit); absent for a non-sortable column. */
  type?: 'button';
  /** Calls `toggleSort` for the column; absent for a non-sortable column. */
  onClick?: () => void;
}

/**
 * What the rows are asked for: the state to derive a server request from. Serializable (plain JSON
 * values), and the same object until one of its fields changes, so it can be an effect dependency or a
 * cache key.
 */
export interface ListReportQuery {
  /** 1-based page. `1` without `paginated` or `manualPagination`. */
  page: number;
  /** Rows per page; `null` = no page limit (without `paginated` or `manualPagination`: ask for every matching row). */
  pageSize: number | null;
  /** Rows to skip: `(page - 1) * pageSize`, `0` without pagination. */
  offset: number;
  /** The effective sort (`UseListReportReturn.sort`). */
  sort: ListReportSort;
  /** Id of the active filter, `null` when there are no filters. */
  filter: string | null;
  /** The committed search query, as typed (not trimmed): trim it, and treat a blank one as no search, in the request. */
  searchQuery: string;
}

/**
 * The page state (`UseListReportReturn.pagination`), with `paginated` or `manualPagination`: what a `Pagination`
 * and a range summary ("26–50 of 1,234") need.
 */
export interface ListReportPagination {
  /** The current 1-based page. It moves at once on a gesture, before the rows of the new page arrive. */
  page: number;
  /** Rows per page. */
  pageSize: number;
  /** Number of pages, at least 1; `null` while the total is unknown (`rowCount: null`), also on the last page. */
  pageCount: number | null;
  /** Rows matching the filter and the search: `resultCount` client-side, the last `rowCount` received server-side. */
  rowCount: number | null;
  /** Whether a page after the current one exists: from `pageCount` when known, else the last `hasNextPage` received. */
  hasNextPage: boolean;
  /** `page > 1`. */
  hasPreviousPage: boolean;
  /**
   * 1-based number of the first row of `rows`, `0` with none. Server-side it belongs to the page the rows were
   * received for: while the next page loads (same `rows`), it still describes the rows on screen.
   */
  firstRow: number;
  /** 1-based number of the last row of `rows`, `0` with none (same rule as `firstRow`). */
  lastRow: number;
  /**
   * Gesture: goes to a page and calls `onPageChange` (controlled: only reports it). Fractions are floored, below
   * 1 is page 1 and, with a known total, beyond the last is the last page (client-side with no rows yet, the page
   * asked for is kept for when they arrive). No-op on the current page.
   */
  setPage: (page: number) => void;
}

export interface UseListReportReturn<Row> {
  /**
   * The rows after the stages the hook runs: the input array itself when no filter, search or sort
   * changes it (the input is never mutated). With `paginated`, only the current page of them.
   */
  rows: readonly Row[];
  /** The `columns` option, handed back for the table. */
  columns: readonly ListReportColumn<Row>[];
  /** The `getRowId` option, handed back so a table can key its rows. */
  getRowId: (row: Row) => string;
  /**
   * The `locale` option, handed back (`undefined` when not given) so the floorplans format the numbers
   * of their default texts (count, selection bar, "Select all N results") with `Intl.NumberFormat` in
   * the same locale. With server rendering pass `locale`: the runtime default can differ between server and client.
   */
  locale: string | string[] | undefined;
  /** The effective sort: `null` when the requested column is missing or not sortable. */
  sort: ListReportSort;
  /** Next step of the cycle for a column; no-op for an unknown or non-sortable column. */
  toggleSort: (columnId: string) => void;
  /** Gesture: sets the sort (`null` = none) and calls `onSortChange`. Controlled: only reports it, the parent applies it. */
  setSort: (sort: ListReportSort) => void;
  /** `aria-sort` only on the sorted column. Spread it on the `<th>`. */
  getHeaderProps: (columnId: string) => ListReportHeaderProps;
  /** `type` and `onClick` for the button inside the header; `{}` for a non-sortable column. */
  getSortButtonProps: (columnId: string) => ListReportSortButtonProps;
  /** The `filters` option (`[]` without it). */
  filters: readonly ListReportFilter<Row>[];
  /** Id of the active filter (`null` when there are no filters). Unknown ids apply no filter. */
  filter: string | null;
  /** No-op for the active filter or an unknown id. */
  setFilter: (filter: string) => void;
  /** The committed query, the one the rows are filtered with. */
  searchQuery: string;
  /** What the user typed; it never goes back on its own while it differs from the committed query. */
  searchDraft: string;
  /** Gesture: stores what the user typed and commits it `searchCommitDelay` ms later (wire it to the search box). */
  setSearchDraft: (draft: string) => void;
  /** Commits the draft now and cancels the pending timer. No-op when equal to the committed query. */
  commitSearch: () => void;
  /**
   * Back to the default filter and an empty search, notifying only the values that actually
   * change. When the search is already empty and the default filter already chosen, goes to the
   * unfiltered pill (the first without a `predicate`, else the first) instead, so it is not a
   * no-op while a pill still narrows the list. On the client, a default filter that would leave
   * nothing to see (rows exist, none matches its predicate) goes there at once — one decision,
   * taken from the current `rows`/`filters`, never from a later render. Rows a server filtered,
   * or searched with a non-empty applied query, say nothing about the default filter: then it
   * goes back to the default filter.
   */
  clearFilters: () => void;
  /** The state to derive a server request from (see `manualFiltering`, `manualSearch`, `manualSorting`). */
  query: ListReportQuery;
  /** The page state; `null` without `paginated` or `manualPagination`. */
  pagination: ListReportPagination | null;
  /** @internal `manualFiltering` or `manualSearch`: an empty input may be what the filters leave. */
  manualNarrowing?: boolean;
  /** @internal `manualFiltering`: a pill without a `predicate` may narrow the rows. */
  manualFiltering?: boolean;
  /** @internal `manualPagination`: `rows` is one page of a server-side result, which arrives after the gesture. */
  manualPagination?: boolean;
  /** @internal Whether `clearFilters` would change the filter, the search or the draft ("Clear filters" is shown only then). */
  canClearFilters?: boolean;
  /** Rows in input. */
  totalCount: number;
  /** Rows after filter and search (the length of `rows`, or of every page of them with `paginated`). */
  resultCount: number;
  /** Multiple selection (always present; `enabled` is `false` without `selectable`). */
  selection: ListReportSelection<Row>;
}
