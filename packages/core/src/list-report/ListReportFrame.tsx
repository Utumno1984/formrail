import {
  forwardRef,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { ActionBar, overflowOf, type ActionBarAction, type ActionBarInternalProps, type ActionBarProps } from '../action-bar/ActionBar';
import type { PaginationLabels } from '../pagination/Pagination';
import { Button } from '../button/Button';
import { actionsIcon, internalIcons } from '../internal/icons';
import { hasContent } from '../internal/react-nodes';
import { Tooltip } from '../tooltip/Tooltip';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { Title, type TitleLevel } from '../typography/Title';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { ListReportFilterBar, type ListReportFilterBarInternalProps, type ListReportFilterBarProps } from './ListReportFilterBar';
import { activeFilterCount, ListReportFiltersPanel, useComputedStyle } from './ListReportFiltersPanel';
import { defaultResultCount, type ListReportTableLabels } from './ListReportTableStates';
import { defaultRange, ListReportPaginationRow } from './ListReportPaginationRow';
import type { ListReportTableStatus } from './ListReportTableShell';
import {
  actionBarClass,
  actionItemsClass,
  actionsClass,
  breadcrumbsClass,
  commandsClass,
  countClass,
  countFlashClass,
  countHiddenClass,
  countNoRowsClass,
  countSelectableClass,
  countWrapClass,
  filterBarClass,
  headerClass,
  rootClass,
  selectAllLongClass,
  selectAllShortClass,
  selectionActionsClass,
  selectAllInLineClass,
  selectAllLineClass,
  selectionActionsPagedClass,
  selectionActionsNarrowClass,
  selectionBarRowClass,
  selectionBarStackedClass,
  selectionWrapClass,
  selectionCountPagedClass,
  selectionMixedBarClass,
  selectionMixedClearClass,
  selectionMixedCountClass,
  selectionMixedFixedClass,
  selectionMixedOwnLineClass,
  selectionBarClass,
  selectionClearClass,
  selectionClearSlotClass,
  selectionCountClass,
  selectionCountFillClass,
  selectionItemsBarClass,
  selectionItemsClass,
  selectionItemsCountClass,
  selectionItemsEmptySlotClass,
  selectionItemsLeastClass,
  startClass,
  tableClass,
  titleClass,
  titleInPathClass,
  topClass,
} from './list-report-styles';
import type { ListReportRowActions, ListReportSelection, UseListReportReturn } from './types';
import { useChangeFlash } from './use-change-flash';
import { selectAllOutcome, SelectionAnnouncementContext, type SelectionAnnouncement } from './selection-announcement';
import { useSelectionBar } from './use-selection-bar';
import { getNumberFormat } from './number-format';

/** Texts of `ListReportFrame`: those of the table plus the count, the selection bar and the menus (the defaults are English). */
export interface ListReportFrameLabels extends ListReportTableLabels {
  /**
   * The count under the table, shown while a pill or the search narrows the list and nothing is selected (not with
   * pagination: the range of the pagination row says it). Default:
   * `n of m`, the numbers formatted in the `locale` of `useListReport` (`Intl.NumberFormat`; with SSR pass `locale`).
   * A custom function receives the raw numbers and formats them itself.
   * With `manualFiltering` or `manualSearch`, when the two numbers are equal the default is `resultCount` alone ("3 results"): the total of the server is unknown.
   */
  count: (resultCount: number, totalCount: number) => string;
  /**
   * Text of the selection bar (with `selectable`): the selected rows among the results and the selected
   * ones hidden by the filters. Default: "3 selected", "1,234 selected (2 hidden by filters)",
   * the numbers formatted in the `locale` of `useListReport`. A custom function receives the raw numbers and formats them itself.
   */
  selectionCount: (selectedCount: number, hiddenCount: number) => string;
  /**
   * Text of the selection bar with pagination, instead of `selectionCount`, while some selected rows are on other pages:
   * the selected rows among the results (every page), those on other pages and those hidden by the filters
   * (`selection.selectedResultCount`, `otherPagesSelectedCount`, `hiddenSelectedCount`).
   * Default: "3 selected (2 on other pages)", "3 selected (2 on other pages, 1 hidden by filters)",
   * the numbers formatted in the `locale` of `useListReport`. A custom function receives the raw numbers and formats them itself. Optional, as it has a default.
   * This text (or `selectionCount`) is also what the live region of the table says after "Select all N results".
   */
  selectionOtherPages?: (selectedCount: number, otherPagesCount: number, hiddenCount: number) => string;
  /**
   * The action of the selection bar that selects every result with client-side pagination (`paginated`), where the header
   * checkbox selects only the rows of the page: offered once every row of the page is selected while some of the other
   * results are not, it selects every current result, the other pages included (`selection.toggleAllResults`; ids hidden
   * by the filters are not added), then the live region of the table says the new count of the bar. Not offered, it
   * takes no room from the count; offered, it has a line of its own at the bottom of the bar. Never offered
   * server-side (`manualPagination`): the client does not know the ids of the other pages. Default: "Select all 1,234 results", the number formatted in the `locale` of `useListReport`. A
   * custom function receives the raw number and formats it itself. Optional, as it has a default.
   */
  selectAllResultsAction?: (resultCount: number) => string;
  /**
   * The text of the same action below 640px, where the bar has little room. The name of the button stays the long text
   * (`selectAllResultsAction`): keep the short one its start, so the visible text is in the name. Default:
   * "Select all 1,234". When only `selectAllResultsAction` is passed, its text is the one at every width. Optional, as it
   * has a default.
   */
  selectAllResultsActionShort?: (resultCount: number) => string;
  /** Name, and tooltip, of the icon button of the selection bar that empties the selection (hidden ids included). Default `Clear selection`. */
  clearSelection: string;
  /** Name of the selection bar, followed by the title ("Selection Invoices"). Default `Selection`. */
  selectionBar: string;
  /** Button of the menu of the `actionItems` that do not fit, and name of their toolbar. Default `Actions`. */
  actions?: string;
  /** Button of the menu of the `bulkActionItems` that do not fit: not the text of `actions`. Default `More`. */
  more?: string;
  /** Button that closes the panels of a phone (filters, actions). Default `Close`. */
  close?: string;
  /**
   * The range summary of the pagination row (with `paginated` or `manualPagination`): the rows on screen among the
   * results, the row count `null` while the total is unknown.
   * Default: "26–50 of 1,234", "26–50 of more than 50" and "51 of 51" (a single row), the numbers formatted in the
   * `locale` of `useListReport`. A custom function receives the raw numbers and formats them itself. Optional, as it
   * has a default.
   */
  range?: (firstRow: number, lastRow: number, rowCount: number | null) => string;
  /**
   * Texts of the `Pagination` of the pagination row (see `PaginationLabels`). Its navigation text starts the name of
   * the landmark, which the title ends ("Pagination Invoices"): two reports on one page have two distinct landmarks.
   * Default `Pagination`, `Previous page` and `Next page`, by member (navigation, previous, next); a page button is
   * named Page and its number. Optional, as it has defaults.
   */
  pagination?: PaginationLabels;
}

// SSR: useLayoutEffect warns on the server (React 18).
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

const defaultCount =
  (fmt: (n: number) => string) =>
  (resultCount: number, totalCount: number): string =>
    `${fmt(resultCount)} of ${fmt(totalCount)}`;

const defaultSelectionCount =
  (fmt: (n: number) => string) =>
  (selectedCount: number, hiddenCount: number): string =>
    hiddenCount > 0
      ? `${fmt(selectedCount)} selected (${fmt(hiddenCount)} hidden by filters)`
      : `${fmt(selectedCount)} selected`;

// The default texts of "Select all N results" (also those of the Pro `VirtualListReport`).
const defaultSelectAllAction =
  (fmt: (n: number) => string) =>
  (resultCount: number): string =>
    `Select all ${fmt(resultCount)} ${resultCount === 1 ? 'result' : 'results'}`;

const defaultSelectAllActionShort =
  (fmt: (n: number) => string) =>
  (resultCount: number): string =>
    `Select all ${fmt(resultCount)}`;

const defaultSelectionOtherPages =
  (fmt: (n: number) => string) =>
  (selectedCount: number, otherPagesCount: number, hiddenCount: number): string =>
    `${fmt(selectedCount)} selected (${fmt(otherPagesCount)} on other pages${hiddenCount > 0 ? `, ${fmt(hiddenCount)} hidden by filters` : ''})`;

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx). */
export const DEFAULT_LABELS = { actions: 'Actions', more: 'More', close: 'Close' };

/** @internal The props `ListReportFrame` computed for its table, handed to `renderTable`. */
export interface ListReportFrameTableProps<Row> {
  ref: Ref<HTMLDivElement> | undefined;
  id: string | undefined;
  table: UseListReportReturn<Row>;
  'aria-labelledby': string;
  className: string;
  status: ListReportTableStatus | undefined;
  errorMessage: ReactNode;
  onRetry: (() => void) | undefined;
  onClearFilters: () => void;
  loadingRowCount: number | undefined;
  scrollbarGutter: 'auto' | 'stable' | undefined;
  labels: Partial<ListReportFrameLabels> | undefined;
  rowActions: ListReportRowActions<Row> | undefined;
  rowActionsInline: number | undefined;
}

/** @internal Props of {@link ListReportFrame}. */
export type ListReportFrameProps<Row> = Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'title'> & {
  /** Heading of the report. Its text (and only its text) is the accessible name of the table. */
  title: ReactNode;
  /**
   * Heading level of the title.
   * @default 2
   */
  titleLevel?: TitleLevel;
  /** What `useListReport` returned. */
  table: UseListReportReturn<Row>;
  /**
   * The path above the report: a `Breadcrumb` whose last item (`BreadcrumbPage`) is the title. It takes the place of
   * the title, which stays a heading for screen readers.
   */
  breadcrumbs?: ReactNode;
  /**
   * Replaces the search and the pills at the start of the row of commands above the table (`null`: nothing there).
   */
  toolbarStart?: ReactNode;
  /**
   * The actions of the list as buttons of your own, at the end of the row of commands above the table. They wrap when
   * they do not fit; to have a menu instead, use `actionItems`.
   */
  actions?: ReactNode;
  /**
   * The actions of the list as data (see `ActionBar`), instead of `actions`: the ones that do not fit go into the
   * "Actions" menu, the primary last.
   */
  actionItems?: readonly ActionBarAction[];
  /**
   * Whether the count shows under the table while a pill or the search narrows the list. `false`: no count and no
   * room for it, for example when the rows are loaded page by page and their number is not a total. The live region of
   * the table still says the number of results when it changes (`labels.resultCount` words it). It has no effect on the
   * count of the selection bar, nor on the range of the pagination row.
   * @default true
   */
  showCount?: boolean;
  /**
   * Passed to `renderTable` as is.
   * @default 'ready'
   */
  status?: ListReportTableStatus;
  /** Passed to `renderTable` as is. */
  errorMessage?: ReactNode;
  /** Passed to `renderTable` as is. */
  onRetry?: () => void;
  /**
   * The "clear filters" button of the "no results" state. Without it, it clears the
   * filters and puts the focus on the search box (or, without one, on the first pill). Passing it replaces that default.
   * @default `table.clearFilters()` and focus on the search box
   */
  onClearFilters?: () => void;
  /**
   * Passed to `renderTable` as is. Not given, with `paginated` or `manualPagination`, the table takes `pageSize`: the
   * body keeps the height of a page in every state, so the pagination row under it does not move from page to page.
   * @default 5
   */
  loadingRowCount?: number;
  /**
   * Passed to `renderTable` as is. `stable` keeps the room of the vertical scrollbar of the table's container, so that
   * the columns do not move when the rows come and go in a report of bounded height (see `ListReportTable`).
   * @default 'auto'
   */
  scrollbarGutter?: 'auto' | 'stable';
  /** Texts of the table (passed as is) and of the count. */
  labels?: Partial<ListReportFrameLabels>;
  /**
   * Accessible name of the group of pills (see `ListReportFilterBar`).
   * @default 'Filters'
   */
  filtersLabel?: string;
  /**
   * Accessible name of the search box (see `ListReportFilterBar`).
   * @default 'Search'
   */
  searchLabel?: string;
  /**
   * Name of the button that clears the search (see `ListReportFilterBar`). `undefined` keeps the default;
   * an empty string is forwarded as is (a button without a name: up to the consumer).
   * @default 'Clear search'
   */
  clearSearchLabel?: string;
  /**
   * Placeholder of the search box (see `ListReportFilterBar`). Without it, the placeholder is `searchLabel`.
   */
  searchPlaceholder?: string;
  /**
   * Accessible name of the `search` landmark of the bar: reaches `ListReportFilterBar` as `aria-label`
   * (on the report itself `aria-label` goes on the root). With `filterBarLabelledBy` and without this one
   * the landmark has no `aria-label`. Without both, the name is "Filters and search".
   */
  filterBarLabel?: string;
  /**
   * Id of the element that names the `search` landmark: reaches `ListReportFilterBar` as `aria-labelledby`.
   */
  filterBarLabelledBy?: string;
  /**
   * Renders the search box. Without it and without `filters` there is no bar at all.
   * @default true
   */
  showSearch?: boolean;
  /**
   * Ref of the element that scrolls: the table's container (`overflow: auto`), the one the rendered
   * table forwards its `ref` to. Give it `useListReportScrollRestoration().ref`. Never reaches the DOM
   * as an attribute.
   */
  scrollerRef?: Ref<HTMLDivElement>;
  /**
   * Bulk actions of the selection bar (with `useListReport({ selectable: true })`), as buttons of your own. The bar is
   * there only with a selection, rows hidden by the filters included, so they decide themselves whether to be disabled
   * (`selection.selectedResultCount === 0`). Act on `selection.getSelectedRows()`: only the selected rows the user can
   * see (with pagination, those of the current page). A server-side action on every selected row, the other pages
   * included, sends `selection.selectedIds` (client-side, that also holds the ids hidden by the filters or the search,
   * `selection.hiddenSelectedCount`). To have a menu for the ones that do not fit, use `bulkActionItems`. Never
   * reaches the DOM.
   *
   * @example
   * ```tsx
   * bulkActions={(selection) => (
   *   <Button disabled={selection.selectedResultCount === 0} onClick={() => archiveOnServer([...selection.selectedIds])}>
   *     Archive
   *   </Button>
   * )}
   * ```
   *
   * The bar is one row: where there is little room the count is cut first (its full text is a tooltip), then the buttons wrap.
   * Below 640px, actions that do not fit beside the count take the next line, at the full width of the bar. With pagination
   * they always do, and the count is never cut: it has the first line with "Clear selection" (and wraps when it is wider).
   * With `bulkActionItems` too, those on the same line are next to yours, at the end of the bar.
   * With client-side pagination the offered "Select all N results" adds a line of its own at the bottom of the bar, last
   * in its Tab order: your actions keep their place in the bar.
   */
  bulkActions?: (selection: ListReportSelection<Row>) => ReactNode;
  /**
   * The bulk actions as data (see `ActionBar`), after `bulkActions`: the ones that do not fit go into the "More" menu.
   * Below 640px, without `bulkActions` nor pagination, they stay beside the count, which is cut first, and take the next line
   * only when what cannot go into the menu, and its button, does not fit there.
   */
  bulkActionItems?: (selection: ListReportSelection<Row>) => readonly ActionBarAction[];
  /**
   * Actions of each row, in a menu in a trailing sticky column of the table (see `ListReportTable`'s
   * `rowActions`). Passed to `renderTable` as is; never reaches the DOM.
   */
  rowActions?: ListReportRowActions<Row>;
  /**
   * How many actions with an `icon` are inline buttons when the table's container is at least 40rem
   * wide (see `ListReportTable`'s `rowActionsInline`). Passed to `renderTable` as is; never
   * reaches the DOM.
   * @default 0
   */
  rowActionsInline?: number;
  /** Renders the table from the props the floorplan computed for it (ref, id, status, labels, …). */
  renderTable: (tableProps: ListReportFrameTableProps<Row>) => ReactNode;
};

/**
 * @internal Props of {@link ListReportFrame} that only `@formrail/pro` passes (`VirtualListReport`, which always
 * hands the frame a `bulkActions` of its own: "Select all N results" followed by the consumer's actions). Not
 * part of `ListReportFrameProps`, so they are neither in the props of `ListReport` nor in those of
 * `VirtualListReport`; destructured like every prop, they never reach the DOM. `ListReport` never sets them:
 * without them the frame is exactly the one of before.
 */
export interface ListReportFrameInternalProps {
  /**
   * The slot of the bulk actions: the element that wraps what `bulkActions` returns (null while there is none). With
   * client-side pagination, the selection bar itself: "Select all N results" is outside the slot there. Only a ref: the rule "a focused control of the slot hidden or removed hands the focus to the header checkbox" lives
   * in `@formrail/pro` (`VirtualListReport`), which observes the slot through it, so the Free `ListReport` carries
   * none of that code and runs no observer.
   */
  bulkActionsSlotRef?: Ref<HTMLDivElement>;
  /**
   * The Pro's "Select all N results" (`VirtualListReport`): offered in every mode, not only with client-side pagination,
   * while some but not all of the results the client has are selected (server-side, those of the page). `label` is its
   * text outside client-side pagination (the Pro's server-side "Select all 25 rows on this page"); without it, and with
   * client-side pagination, the texts are `labels.selectAllResultsAction` and `labels.selectAllResultsActionShort`.
   */
  selectAllWhenPartial?: { label?: (count: number) => string };
}

// The two pieces with the props only this frame gives them.
const CommandBar = ActionBar as ComponentType<ActionBarProps & ActionBarInternalProps>;
const FilterBar = ListReportFilterBar as <Row>(
  props: ListReportFilterBarProps<Row> & ListReportFilterBarInternalProps & { ref?: Ref<HTMLDivElement> },
) => ReactElement | null;

function ListReportFrameImpl<Row>(props: ListReportFrameProps<Row> & ListReportFrameInternalProps, ref: Ref<HTMLDivElement>) {
  const {
    title,
    titleLevel = 2,
    table,
    showCount = true,
    breadcrumbs,
    toolbarStart,
    actions,
    actionItems,
    status,
    errorMessage,
    onRetry,
    onClearFilters,
    loadingRowCount,
    scrollbarGutter,
    labels,
    filtersLabel,
    searchLabel,
    clearSearchLabel,
    searchPlaceholder,
    filterBarLabel,
    filterBarLabelledBy,
    showSearch = true,
    scrollerRef,
    bulkActions,
    bulkActionItems,
    rowActions,
    rowActionsInline,
    renderTable,
    className,
    bulkActionsSlotRef,
    selectAllWhenPartial,
    ...rest
  } = props;
  const baseId = useId();
  const nameId = `${baseId}-name`;
  const startRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const bulkItemsRef = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, rootRef), [ref]);
  const { selection } = table;
  // The default texts format their numbers in the locale of `useListReport`; a custom function gets raw numbers.
  const numberFormat = getNumberFormat(table.locale);
  const fmt = (n: number) => numberFormat.format(n);
  // Rows a server has narrowed are all there is to count: "n of n" would state a total the report does not know.
  const bare = table.manualNarrowing === true && table.resultCount === table.totalCount;
  const count = labels?.count ?? (bare ? (labels?.resultCount ?? defaultResultCount(fmt)) : defaultCount(fmt));
  // A custom text can be any length, the defaults never are.
  const countWraps = labels?.count !== undefined || (bare && labels?.resultCount !== undefined);
  // The count eases to a stronger tone when the numbers change (not at mount); the text itself just changes.
  const countChanged = useChangeFlash(`${table.resultCount}/${table.totalCount}`);

  const [commands, setCommands] = useState<HTMLElement | null>(null);
  const stacked = useComputedStyle(commands, 'flexDirection') === 'column';
  const showBar = showSearch || table.filters.length > 0;
  const narrowed = table.searchQuery.trim() !== '' || activeFilterCount(table) > 0;
  // The count is hidden (not removed) while there is nothing true to say: no rows, or an error.
  const countShown = status !== 'error' && table.totalCount > 0;

  // The button that was clicked leaves with the state: the focus goes to the search box (without one, to the pill or
  // to the button of the filters: the pill that is not displayed takes no focus), where the user goes on filtering, never to the body.
  const clearFilters = () => {
    table.clearFilters();
    // Only the start of the commands is searched (an `actions` slot may hold its own inputs).
    const start = startRef.current;
    const find = (selector: string) => start?.querySelector<HTMLElement>(selector);
    const target = find('input[type="search"]') ?? find('[role="radio"]');
    target?.focus();
    if (!target?.matches(':focus')) find('[aria-haspopup="dialog"]')?.focus();
  };

  const tableId = `${baseId}-table`;
  const paging = table.pagination;
  const selected = selection.enabled && selection.selectedResultCount + selection.hiddenSelectedCount > 0;
  // "Select all N results". With client-side pagination the header checkbox selects only the page: once the page is whole
  // and other results are not selected, the bar offers every result, at every width. Server-side the client does not
  // know the ids of the other pages: never offered there (the Pro's action on the page aside). With client-side
  // pagination it is out of the layout while not offered and, offered, on a line of its own; in the Pro's other modes it is hidden, not removed (it keeps its box). Either way it leaves the
  // tab order.
  const clientPaged = paging != null && table.manualPagination !== true;
  const selectAllOffered = selection.enabled && (clientPaged || selectAllWhenPartial !== undefined);
  const selectAllShown =
    selectAllWhenPartial !== undefined
      ? selection.allResultsState === 'indeterminate'
      : selection.allPageRowsState === true && selection.allResultsState !== true;
  // The bar with the line of the action: taller, so the row just selected is revealed again.
  const selectAllLine = selectAllOffered && clientPaged && selectAllShown;
  const { bar: selectionBar, focusTable } = useSelectionBar({
    shown: selected,
    rootRef,
    tableId,
    grown: selectAllLine,
    selectedIds: selection.selectedIds,
  });
  const { ref: selectionBarRef } = selectionBar;
  const barRef = useMemo(
    () => composeRefs(selectionBarRef, clientPaged ? bulkActionsSlotRef : undefined),
    [selectionBarRef, clientPaged, bulkActionsSlotRef],
  );
  const clearSelection = () => {
    selection.clearSelection();
    focusTable();
  };

  // The table's scroller, also for the parent (`scrollerRef`). In a bounded frame it goes back to the top when the rows
  // of another page arrive; in the flow of the document it does not scroll, so neither does the page. Never at mount,
  // nor at the first rows after it (scroll restoration on the way back), only from one page of rows to another.
  const scroller = useRef<HTMLDivElement | null>(null);
  const tableRef = useMemo(() => composeRefs(scrollerRef, scroller), [scrollerRef]);
  const firstRow = paging?.firstRow ?? 0;
  const shownFirstRow = useRef(0);
  useIsomorphicLayoutEffect(() => {
    if (firstRow === 0) return;
    const previous = shownFirstRow.current;
    shownFirstRow.current = firstRow;
    if (previous !== 0 && previous !== firstRow && scroller.current) scroller.current.scrollTop = 0;
  }, [firstRow]);

  const actionsLabel = labels?.actions ?? DEFAULT_LABELS.actions;
  const close = labels?.close ?? DEFAULT_LABELS.close;
  const start =
    toolbarStart !== undefined ? (
      toolbarStart
    ) : showBar ? (
      <FilterBar
        table={table}
        filtersLabel={filtersLabel}
        searchLabel={searchLabel}
        clearSearchLabel={clearSearchLabel}
        searchPlaceholder={searchPlaceholder}
        aria-label={filterBarLabel}
        aria-labelledby={filterBarLabelledBy}
        showSearch={showSearch}
        panel={
          table.filters.length > 0 ? (
            <ListReportFiltersPanel table={table} label={filtersLabel ?? 'Filters'} closeLabel={close} />
          ) : undefined
        }
        className={filterBarClass}
      />
    ) : null;
  const end = actionItems ? (
    actionItems.length > 0 ? (
      <div className={actionItemsClass}>
        <CommandBar
          aria-label={actionsLabel}
          actions={actionItems}
          together={stacked}
          labels={{ more: actionsLabel, close }}
          moreIcon={actionsIcon}
          className={actionBarClass}
        />
      </div>
    ) : null
  ) : actions ? (
    <div className={actionsClass}>{actions}</div>
  ) : null;
  const clearLabel = labels?.clearSelection ?? 'Clear selection';
  const bulkItems = selected ? bulkActionItems?.(selection) : undefined;
  // The ids selected when "Select all N results" was used, until its selection comes, and the announcement of the last
  // one that did (see `countText`).
  const [selectAllFrom, setSelectAllFrom] = useState<ReadonlySet<string> | null>(null);
  const [selectAllSaid, setSelectAllSaid] = useState<SelectionAnnouncement | null>(null);

  const longSelectAll = labels?.selectAllResultsAction;
  const selectAllText = ((!clientPaged ? selectAllWhenPartial?.label : undefined) ?? longSelectAll ?? defaultSelectAllAction(fmt))(table.resultCount);
  // The short text only where the action stays below 640px, and never the English default next to a custom long text.
  const shortSelectAll = labels?.selectAllResultsActionShort ?? (longSelectAll === undefined ? defaultSelectAllActionShort(fmt) : undefined);
  const selectAllShort = clientPaged ? shortSelectAll?.(table.resultCount) : undefined;
  const selectAllResults = () => {
    selection.toggleAllResults();
    // Only where the header checkbox, which gets the focus, was already checked: elsewhere (the Pro's other modes) it goes
    // from mixed to checked and says the new state itself.
    if (clientPaged) setSelectAllFrom(selection.selectedIds);
    // The action hides itself (every result is selected): the focus goes to the header checkbox, never to the body.
    scroller.current?.querySelector<HTMLInputElement>('th[data-rop-select] input')?.focus();
  };
  const selectAllAction = selectAllOffered ? (
    <Button
      size="sm"
      variant="ghost"
      onClick={selectAllResults}
      data-rop-select-all-results=""
      aria-label={selectAllShort === undefined ? undefined : selectAllText}
      style={selectAllShown ? undefined : { visibility: 'hidden' }}
      className={clientPaged ? selectAllInLineClass : undefined}
    >
      {selectAllShort === undefined ? (
        selectAllText
      ) : (
        <>
          <span className={selectAllLongClass}>{selectAllText}</span>
          <span className={selectAllShortClass}>{selectAllShort}</span>
        </>
      )}
    </Button>
  ) : null;
  // With client-side pagination it is on the bar's last line, out of the layout while not offered; elsewhere in the slot
  // of the actions, before those of the consumer.
  const selectAllInSlot = clientPaged ? null : selectAllAction;
  const bulkContent = selected ? bulkActions?.(selection) : undefined;
  const hasBulkContent = hasContent(bulkContent);
  // No empty slot with client-side pagination, where nothing else is in it.
  const hasActionsSlot = clientPaged ? hasBulkContent : Boolean(bulkActions) || selectAllInSlot !== null;

  // The count of the bar, also said by the live region of the table after "Select all N results" with client-side
  // pagination: there the action toggles no checkbox (the header one was already checked), so nothing else would say it. Once per use, in the render
  // that has every result selected, which a parent that controls the selection may give later; never when it refuses it or
  // stores another one first, at mount, nor for a selection changed by anything else.
  const countText =
    selection.otherPagesSelectedCount > 0
      ? (labels?.selectionOtherPages ?? defaultSelectionOtherPages(fmt))(
          selection.selectedResultCount,
          selection.otherPagesSelectedCount,
          selection.hiddenSelectedCount,
        )
      : (labels?.selectionCount ?? defaultSelectionCount(fmt))(selection.selectedResultCount, selection.hiddenSelectedCount);
  if (selectAllFrom !== null) {
    const outcome = selectAllOutcome(selectAllFrom, selection.selectedIds, selection.allResultsState === true);
    if (outcome !== 'wait') setSelectAllFrom(null);
    if (outcome === 'say') setSelectAllSaid({ text: countText });
  }

  // Free actions and actions as data, without pagination: below 640px they share the lines of the bar.
  const mixed = paging == null && hasBulkContent && Boolean(bulkItems?.length);
  // Actions as data only: they stay beside the count while the narrowest form of their bar fits there.
  const onlyItems = paging == null && !hasBulkContent && Boolean(bulkItems?.length);
  const linesShared = mixed || onlyItems;
  // Only the actions passed decide where those as data go there, never a measure: the bar cannot go back and forth.
  // A single one has no menu to go into (see `ActionBar`).
  const comesAndGoes = (bulkItems?.length ?? 0) > 1 && bulkItems?.some((action) => overflowOf(action) === 'auto');
  const mixedItemsClass = comesAndGoes ? selectionMixedOwnLineClass : selectionMixedFixedClass;

  // The row of the bar: the button that clears, the count, the actions of the consumer.
  const barRow = selected ? (
    <>
      <div className={cn(selectionClearSlotClass, linesShared && selectionMixedClearClass)}>
        <Tooltip content={clearLabel} relationship="label">
          <Button size="icon-md" variant="ghost" aria-label={clearLabel} onClick={clearSelection} className={selectionClearClass}>
            {internalIcons.close}
          </Button>
        </Tooltip>
      </div>
      <TruncatedText
        className={cn(
          selectionCountClass,
          !bulkItems?.length && selectionCountFillClass,
          paging != null && selectionCountPagedClass,
          mixed && selectionMixedCountClass,
          onlyItems && selectionItemsCountClass,
        )}
        data-rop-selection-count=""
      >
        {countText}
      </TruncatedText>
      {hasActionsSlot ? (
        <div
          ref={clientPaged ? undefined : bulkActionsSlotRef}
          className={cn(selectionActionsClass, !clientPaged && selectionActionsNarrowClass, paging != null && hasBulkContent && selectionActionsPagedClass, onlyItems && selectionItemsEmptySlotClass)}
        >
          {/* Without the action the consumer's output is the slot's only child, as before: its nodes are kept when it changes shape. */}
          {selectAllInSlot === null ? (
            bulkContent
          ) : (
            <>
              {selectAllInSlot}
              {bulkContent}
            </>
          )}
        </div>
      ) : null}
      {bulkItems?.length ? (
        <div
          ref={bulkItemsRef}
          className={cn(selectionItemsClass, paging != null && selectionActionsPagedClass, mixed && mixedItemsClass, onlyItems && selectionItemsLeastClass)}
        >
          <CommandBar
            leastRef={bulkItemsRef}
            aria-label={labels?.selectionBar ?? 'Selection'}
            actions={bulkItems}
            labels={{ more: labels?.more ?? DEFAULT_LABELS.more, close }}
            className={selectionItemsBarClass}
          />
        </div>
      ) : null}
    </>
  ) : null;

  return (
    <div {...rest} ref={mergedRef} className={cn(rootClass, className)}>
      <div className={topClass}>
        <div className={headerClass}>
          {hasContent(breadcrumbs) ? <div className={breadcrumbsClass}>{breadcrumbs}</div> : null}
          <Title level={titleLevel} className={hasContent(breadcrumbs) ? titleInPathClass : titleClass}>
            <span id={nameId}>{title}</span>
          </Title>
        </div>
        {hasContent(start) || end ? (
          <div ref={setCommands} className={commandsClass}>
            {hasContent(start) ? (
              <div ref={startRef} className={startClass}>
                {start}
              </div>
            ) : null}
            {end}
          </div>
        ) : null}
      </div>
      {selected ? (
        <div
          {...selectionBar}
          ref={barRef}
          role="group"
          aria-labelledby={`${baseId}-selection ${nameId}`}
          aria-controls={tableId}
          data-rop-selection-bar=""
          data-rop-bulk-actions={bulkActions || selectAllAction || bulkItems?.length ? 'true' : 'false'}
          className={cn(selectionBarClass, clientPaged ? selectionBarStackedClass : (paging != null || hasBulkContent || onlyItems) && selectionWrapClass, linesShared && selectionMixedBarClass)}
        >
          <span id={`${baseId}-selection`} hidden>
            {labels?.selectionBar ?? 'Selection'}
          </span>
          {clientPaged ? (
            <>
              <div className={cn(selectionBarRowClass, selectionWrapClass)}>{barRow}</div>
              {selectAllAction !== null ? (
                <div hidden={!selectAllShown} data-rop-select-all-line="" className={selectAllShown ? selectAllLineClass : undefined}>
                  {selectAllAction}
                </div>
              ) : null}
            </>
          ) : (
            barRow
          )}
        </div>
      ) : null}
      <SelectionAnnouncementContext.Provider value={selectAllSaid}>
      {renderTable({
        ref: tableRef,
        id: selection.enabled || paging ? tableId : undefined,
        table,
        'aria-labelledby': nameId,
        className: tableClass,
        status,
        errorMessage,
        onRetry,
        onClearFilters: onClearFilters ?? clearFilters,
        loadingRowCount,
        scrollbarGutter,
        labels,
        rowActions,
        rowActionsInline,
      })}
      </SelectionAnnouncementContext.Provider>
      {showCount && narrowed && !selected && !paging ? (
        <div
          data-rop-count=""
          data-changed={countChanged ? '' : undefined}
          className={cn(countClass, selection.enabled && countSelectableClass, table.resultCount === 0 && countNoRowsClass, countWraps && countWrapClass, countChanged && countFlashClass, !countShown && countHiddenClass)}
        >
          {count(table.resultCount, table.totalCount)}
        </div>
      ) : null}
      {paging ? (
        <ListReportPaginationRow
          pagination={paging}
          status={status ?? 'ready'}
          range={labels?.range ?? defaultRange(fmt)}
          labels={labels?.pagination}
          nameStartId={`${baseId}-pages`}
          titleId={nameId}
          tableId={tableId}
          selectable={selection.enabled}
        />
      ) : null}
    </div>
  );
}

/**
 * @internal The List Report floorplan without a fixed table: the title or the path, the row of commands
 * (search, pills, actions), whatever `renderTable` returns for the table props the floorplan computed
 * (ref, id, `aria-labelledby`, status, labels, …) and, below it, the selection bar or the count.
 * `ListReport` is `ListReportFrame` with `renderTable` = `ListReportTable`; a virtualized floorplan
 * (`@formrail/pro`) renders a different table from the same props. Exported from
 * `@formrail/core/internal`; not public API, no semver guarantee.
 */
export const ListReportFrame = /* @__PURE__ */ forwardRef(ListReportFrameImpl) as <Row>(
  props: ListReportFrameProps<Row> & ListReportFrameInternalProps & { ref?: Ref<HTMLDivElement> },
) => ReactElement | null;
