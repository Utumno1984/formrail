import type { ListReportFilter, UseListReportReturn } from './types';

/**
 * @internal Whether the chosen pill narrows the list: it has a `predicate` ("All" has none). With server-side
 * filtering (`manualFiltering`) pills need no `predicate`, so every pill but the unfiltered one (the first without a
 * `predicate`) narrows. A server that only searches (`manualSearch`) does not filter: a pill without a `predicate`
 * keeps every row there, as on the client.
 */
export function isFilterActive<Row>({ filters, filter, manualFiltering }: UseListReportReturn<Row>): boolean {
  const chosen = filters.find((f) => f.id === filter);
  if (!chosen) return false;
  if (chosen.predicate) return true;
  return manualFiltering === true && chosen !== filters.find((f) => !f.predicate);
}

/** @internal What `clearFilters` decides from. */
export interface ClearFiltersInput<Row> {
  filters: readonly ListReportFilter<Row>[];
  /** The active filter id. */
  filter: string | null;
  defaultFilterId: string | null;
  rows: readonly Row[];
  /** The search the rows were asked with (the applied query, not one emitted and not applied yet). */
  applied: string;
  draft: string;
  /** `rows` are the whole data: no server filtered them, nor searched them with a non-empty query. */
  wholeRows: boolean;
}

/**
 * @internal The filter `clearFilters` goes to. The search is cleared and the filter goes back to the default;
 * when the search is already empty and the default already chosen, the unfiltered pill (the first without a
 * `predicate`, else the first) instead, so the gesture is never a no-op while there is something to clear. On
 * the whole data, a default pill that leaves nothing (rows exist, none matches) also goes to the unfiltered pill.
 */
export function clearFiltersTarget<Row>(input: ClearFiltersInput<Row>): string | null {
  const { filters, filter, defaultFilterId, rows, applied, draft, wholeRows } = input;
  const unfiltered = (filters.find((f) => f.predicate === undefined) ?? filters[0])?.id;
  if (filter === defaultFilterId && applied === '' && draft === '') return unfiltered ?? defaultFilterId;
  const predicate = filters.find((f) => f.id === defaultFilterId)?.predicate;
  if (wholeRows && predicate && rows.length > 0 && !rows.some((row) => predicate(row))) return unfiltered ?? defaultFilterId;
  return defaultFilterId;
}

/** @internal Whether `clearFilters` would change anything: the filter, the applied search or the draft. */
export function clearFiltersChanges<Row>(input: ClearFiltersInput<Row>): boolean {
  const target = clearFiltersTarget(input);
  return (target !== null && target !== input.filter) || input.applied !== '' || input.draft !== '';
}
