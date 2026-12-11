import {
  forwardRef,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type HTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from 'react';
import { ActionBar, type ActionBarAction, type ActionBarInternalProps, type ActionBarProps } from '../action-bar/ActionBar';
import { Button } from '../button/Button';
import { actionsIcon, internalIcons } from '../internal/icons';
import { hasContent } from '../internal/react-nodes';
import { Tooltip } from '../tooltip/Tooltip';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { Title, type TitleLevel } from '../typography/Title';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';
import { ListReportFilterBar, type ListReportFilterBarInternalProps, type ListReportFilterBarProps } from './ListReportFilterBar';
import { activeFilterCount, ListReportFiltersPanel } from './ListReportFiltersPanel';
import type { ListReportTableLabels } from './ListReportTableStates';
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
  countSelectableClass,
  countWrapClass,
  filterBarClass,
  headerClass,
  rootClass,
  selectionActionsClass,
  selectionActionsWideOnlyClass,
  selectionBarClass,
  selectionClearClass,
  selectionClearSlotClass,
  selectionCountClass,
  selectionCountFillClass,
  selectionItemsBarClass,
  selectionItemsClass,
  startClass,
  tableClass,
  titleClass,
  titleInPathClass,
  topClass,
} from './list-report-styles';
import type { ListReportRowActions, ListReportSelection, UseListReportReturn } from './types';
import { useChangeFlash } from './use-change-flash';
import { useSelectionBar } from './use-selection-bar';
import { getNumberFormat } from './number-format';

/** Texts of `ListReportFrame`: those of the table plus the count, the selection bar and the menus (the defaults are English). */
export interface ListReportFrameLabels extends ListReportTableLabels {
  /**
   * The count under the table, shown while a pill or the search narrows the list and nothing is selected. Default:
   * `n of m`, the numbers formatted in the `locale` of `useListReport` (`Intl.NumberFormat`; with SSR pass `locale`).
   * A custom function receives the raw numbers and formats them itself.
   */
  count: (resultCount: number, totalCount: number) => string;
  /**
   * Text of the selection bar (with `selectable`): the selected rows among the results and the selected
   * ones hidden by the filters. Default: "3 selected", "1,234 selected (2 hidden by filters)",
   * the numbers formatted in the `locale` of `useListReport`. A custom function receives the raw numbers and formats them itself.
   */
  selectionCount: (selectedCount: number, hiddenCount: number) => string;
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
}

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
   * Passed to `renderTable` as is.
   * @default 5
   */
  loadingRowCount?: number;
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
   * see. To have a menu for the ones that do not fit, use `bulkActionItems`. Never reaches the DOM.
   *
   * The bar is one row: where there is little room the count is cut first (its full text is a tooltip), then the buttons wrap.
   */
  bulkActions?: (selection: ListReportSelection<Row>) => ReactNode;
  /**
   * The bulk actions as data (see `ActionBar`), after `bulkActions`: the ones that do not fit go into the "More" menu.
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
   * The bulk actions exist from 640px only. Below 640px their slot is under `display: none`, decided by the CSS
   * at the bar's own breakpoint (no measure, no `matchMedia`, the same markup on the server): out of the layout,
   * of the accessibility tree and of the tab order. The bar then takes the one-line layout of a bar without
   * `bulkActions` (`data-rop-bulk-actions="false"`). From 640px nothing changes (the bar is one line either way).
   * `VirtualListReport` sets it when the consumer passes no `bulkActions`: its "Select all N results" is then
   * the only action, and below 640px the header checkbox does the same (it selects every result too).
   */
  bulkActionsWideOnly?: boolean;
  /**
   * The slot of the bulk actions: the element that wraps what `bulkActions` returns (null while there is none). Only
   * a ref: the rule "a focused control of the slot hidden or removed hands the focus to the header checkbox" lives
   * in `@formrail/pro` (`VirtualListReport`), which observes the slot through it, so the Free `ListReport` carries
   * none of that code and runs no observer.
   */
  bulkActionsSlotRef?: Ref<HTMLDivElement>;
}

// The two pieces with the props only this frame gives them.
const CommandBar = ActionBar as ComponentType<ActionBarProps & ActionBarInternalProps>;
const FilterBar = ListReportFilterBar as <Row>(
  props: ListReportFilterBarProps<Row> & ListReportFilterBarInternalProps & { ref?: Ref<HTMLDivElement> },
) => ReactElement | null;

/** `row` (a wide report) or `column` (a narrow one), as the CSS decided; `''` on a server and where there is no CSS. */
function useFlexDirection() {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [direction, setDirection] = useState('');
  useResizeAndMutationEffect(() => el ? { target: el, update: () => setDirection(getComputedStyle(el).flexDirection) } : undefined, [el]);
  return [ref, direction] as const;
}

function ListReportFrameImpl<Row>(props: ListReportFrameProps<Row> & ListReportFrameInternalProps, ref: Ref<HTMLDivElement>) {
  const {
    title,
    titleLevel = 2,
    table,
    breadcrumbs,
    toolbarStart,
    actions,
    actionItems,
    status,
    errorMessage,
    onRetry,
    onClearFilters,
    loadingRowCount,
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
    bulkActionsWideOnly = false,
    bulkActionsSlotRef,
    ...rest
  } = props;
  const baseId = useId();
  const nameId = `${baseId}-name`;
  const startRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, rootRef), [ref]);
  const { selection } = table;
  // The default texts format their numbers in the locale of `useListReport`; a custom function gets raw numbers.
  const numberFormat = getNumberFormat(table.locale);
  const fmt = (n: number) => numberFormat.format(n);
  const count = labels?.count ?? defaultCount(fmt);
  // The count eases to a stronger tone when the numbers change (not at mount); the text itself just changes.
  const countChanged = useChangeFlash(`${table.resultCount}/${table.totalCount}`);

  const [commandsRef, direction] = useFlexDirection();
  const wide = direction === 'row';
  const showBar = showSearch || table.filters.length > 0;
  const narrowed = table.searchQuery.trim() !== '' || activeFilterCount(table) > 0;
  // The count is hidden (not removed) while there is nothing true to say: no rows, or an error.
  const countShown = status !== 'error' && table.totalCount > 0;

  // The button that was clicked leaves with the state: the focus goes to the search box (without one, to the pill or
  // to the button of the filters, whichever is displayed), where the user goes on filtering, never to the body.
  const clearFilters = () => {
    table.clearFilters();
    // Only the start of the commands is searched (an `actions` slot may hold its own inputs).
    const start = startRef.current;
    const search = start?.querySelector<HTMLElement>('input[type="search"]');
    if (search) search.focus();
    else start?.querySelector<HTMLElement>(wide || !direction ? '[role="radio"]' : '[aria-haspopup="dialog"]')?.focus();
  };

  // The bar goes away with the selection: a focus inside it goes to the "select all results" checkbox of the table
  // (or, when it is disabled because there are no results, to the table container), never to the body. So does the one of
  // an overlay opened from the bar.
  const tableId = `${baseId}-table`;
  const focusTarget = () => {
    const root = rootRef.current;
    const header = root?.querySelector<HTMLInputElement>('th[data-rop-select] input');
    return header && !header.disabled ? header : root?.querySelector<HTMLElement>(`[id="${tableId}"]`);
  };
  const selected = selection.enabled && selection.selectedResultCount + selection.hiddenSelectedCount > 0;
  const selectionBar = useSelectionBar({ shown: selected, rootRef, tableId, focusTarget });
  const clearSelection = () => {
    selection.clearSelection();
    focusTarget()?.focus();
  };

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
            <ListReportFiltersPanel table={table} label={filtersLabel ?? 'Filters'} closeLabel={close} wide={wide} />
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
          together={direction === 'column'}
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
          <div ref={commandsRef} className={commandsClass}>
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
          role="group"
          aria-labelledby={`${baseId}-selection ${nameId}`}
          aria-controls={tableId}
          data-rop-selection-bar=""
          data-rop-bulk-actions={(bulkActions && !bulkActionsWideOnly) || bulkItems?.length ? 'true' : 'false'}
          className={selectionBarClass}
        >
          <span id={`${baseId}-selection`} hidden>
            {labels?.selectionBar ?? 'Selection'}
          </span>
          <div className={selectionClearSlotClass}>
            <Tooltip content={clearLabel}>
              <Button size="icon-md" variant="ghost" aria-label={clearLabel} onClick={clearSelection} className={selectionClearClass}>
                {internalIcons.close}
              </Button>
            </Tooltip>
          </div>
          <TruncatedText className={cn(selectionCountClass, !bulkItems?.length && selectionCountFillClass)} data-rop-selection-count="">
            {(labels?.selectionCount ?? defaultSelectionCount(fmt))(selection.selectedResultCount, selection.hiddenSelectedCount)}
          </TruncatedText>
          {bulkActions ? (
            <div
              ref={bulkActionsSlotRef}
              className={cn(selectionActionsClass, bulkActionsWideOnly && selectionActionsWideOnlyClass)}
            >
              {bulkActions(selection)}
            </div>
          ) : null}
          {bulkItems?.length ? (
            <div className={selectionItemsClass}>
              <ActionBar
                aria-label={labels?.selectionBar ?? 'Selection'}
                actions={bulkItems}
                labels={{ more: labels?.more ?? DEFAULT_LABELS.more, close }}
                className={selectionItemsBarClass}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      {renderTable({
        ref: scrollerRef,
        id: selection.enabled ? tableId : undefined,
        table,
        'aria-labelledby': nameId,
        className: tableClass,
        status,
        errorMessage,
        onRetry,
        onClearFilters: onClearFilters ?? clearFilters,
        loadingRowCount,
        labels,
        rowActions,
        rowActionsInline,
      })}
      {narrowed && !selected ? (
        <div
          data-rop-count=""
          data-changed={countChanged ? '' : undefined}
          className={cn(countClass, selection.enabled && countSelectableClass, labels?.count && countWrapClass, countChanged && countFlashClass, !countShown && countHiddenClass)}
        >
          {count(table.resultCount, table.totalCount)}
        </div>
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
