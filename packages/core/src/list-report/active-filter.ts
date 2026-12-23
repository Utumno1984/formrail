import type { UseListReportReturn } from './types';

/**
 * @internal Whether the chosen pill narrows the list: it has a `predicate` ("All" has none). With server-side
 * filtering pills need no `predicate`, so every pill but the unfiltered one (the first without a `predicate`)
 * narrows.
 */
export function isFilterActive<Row>({ filters, filter, manualNarrowing }: UseListReportReturn<Row>): boolean {
  const chosen = filters.find((f) => f.id === filter);
  if (!chosen) return false;
  if (chosen.predicate) return true;
  return manualNarrowing === true && chosen !== filters.find((f) => !f.predicate);
}
