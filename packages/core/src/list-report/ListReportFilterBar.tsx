import { forwardRef, type ComponentType, type HTMLAttributes, type ReactElement, type ReactNode, type Ref } from 'react';
import { cn } from '../utils/cn';
import { FilterPills } from './FilterPills';
import { barClass, barInReportClass, groupInPanelClass, searchFieldClass } from './list-report-filter-bar-styles';
import { SearchField, type SearchFieldInternalProps, type SearchFieldProps } from './SearchField';
import type { UseListReportReturn } from './types';

export type ListReportFilterBarProps<Row> = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  /** What `useListReport` returned: the bar only renders it and calls its setters. */
  table: UseListReportReturn<Row>;
  /**
   * Accessible name of the group of pills.
   * @default 'Filters'
   */
  filtersLabel?: string;
  /**
   * Accessible name of the search box (visually hidden).
   * @default 'Search'
   */
  searchLabel?: string;
  /**
   * Placeholder of the search box.
   * @default `searchLabel`
   */
  searchPlaceholder?: string;
  /**
   * Accessible name of the button that clears the search.
   * @default 'Clear search'
   */
  clearSearchLabel?: string;
  /**
   * Renders the search box.
   * @default true
   */
  showSearch?: boolean;
};

// The field with the prop only this bar gives it.
const BarSearchField = SearchField as ComponentType<SearchFieldProps & SearchFieldInternalProps>;

/** @internal Only `ListReportFrame` passes it: what replaces the pills in a narrow report. */
export interface ListReportFilterBarInternalProps {
  panel?: ReactNode;
}

function ListReportFilterBarImpl<Row>(props: ListReportFilterBarProps<Row> & ListReportFilterBarInternalProps, ref: Ref<HTMLDivElement>) {
  const {
    table,
    filtersLabel = 'Filters',
    searchLabel = 'Search',
    searchPlaceholder,
    clearSearchLabel = 'Clear search',
    showSearch = true,
    panel,
    className,
    'aria-label': ariaLabel,
    'aria-labelledby': ariaLabelledby,
    ...rest
  } = props;
  return (
    <div
      role="search"
      aria-label={ariaLabel ?? (ariaLabelledby ? undefined : 'Filters and search')}
      aria-labelledby={ariaLabelledby}
      {...rest}
      ref={ref}
      className={cn(barClass, panel ? barInReportClass : undefined, className)}
    >
      {showSearch ? (
        <BarSearchField
          table={table}
          label={searchLabel}
          placeholder={searchPlaceholder}
          clearLabel={clearSearchLabel}
          className={searchFieldClass}
          inBar
        />
      ) : null}
      <FilterPills table={table} label={filtersLabel} className={panel ? groupInPanelClass : undefined} />
      {panel}
    </div>
  );
}

/**
 * The List Report filter bar: a search box and single-choice pills, wired to `useListReport`. No
 * state of its own; everything goes through `table`. It is `SearchField` followed by `FilterPills`, which
 * hold the behaviour of each part and can be used on their own.
 *
 * - The bar is a `search` landmark; name it with `aria-label` / `aria-labelledby` (default "Filters and search").
 * - The search box comes first. From 640px it is an 18rem column before the pills; below, it takes the whole row.
 */
export const ListReportFilterBar = /* @__PURE__ */ forwardRef(ListReportFilterBarImpl) as <Row>(
  props: ListReportFilterBarProps<Row> & {
    /** The bar's root (the `role="search"` landmark). */
    ref?: Ref<HTMLDivElement>;
  },
) => ReactElement | null;
