/** Names of the URL parameters of a report (pill, search, sort, page). */
export interface ListReportParamNames {
  /** Default `filter`. */
  filter?: string;
  /** Default `q`. */
  search?: string;
  /** Default `sort`. */
  sort?: string;
  /** Default `page` (read and written by `useListReportUrlState` only with `paginated`). */
  page?: string;
}

/** The four parameter names of a report, with the `prefix` applied: shared by the URL state and the scroll restoration. */
export function listReportParamKeys(prefix?: string, params?: ListReportParamNames): [string, string, string, string] {
  const scope = prefix ? `${prefix}.` : '';
  const filterKey = scope + (params?.filter ?? 'filter');
  const searchKey = scope + (params?.search ?? 'q');
  const sortKey = scope + (params?.sort ?? 'sort');
  const pageKey = scope + (params?.page ?? 'page');
  return [filterKey, searchKey, sortKey, pageKey];
}
