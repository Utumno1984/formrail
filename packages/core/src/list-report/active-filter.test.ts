import { describe, expect, it } from 'vitest';
import { clearFiltersChanges, clearFiltersTarget, type ClearFiltersInput } from './active-filter';
import type { ListReportFilter } from './types';

interface Row {
  open: boolean;
}

const ALL: ListReportFilter<Row> = { id: 'all', label: 'All' };
const OPEN: ListReportFilter<Row> = { id: 'open', label: 'Open', predicate: (r) => r.open };
const CLOSED: ListReportFilter<Row> = { id: 'closed', label: 'Closed', predicate: (r) => !r.open };
const OPEN_ROWS: readonly Row[] = [{ open: true }, { open: true }];

const input = (overrides: Partial<ClearFiltersInput<Row>> = {}): ClearFiltersInput<Row> => ({
  filters: [OPEN, ALL, CLOSED],
  filter: 'open',
  defaultFilterId: 'open',
  rows: OPEN_ROWS,
  applied: '',
  draft: '',
  wholeRows: true,
  ...overrides,
});

describe('clearFiltersTarget', () => {
  it('goes back to the default pill from another pill', () => {
    expect(clearFiltersTarget(input({ filter: 'all' }))).toBe('open');
  });

  it('goes back to the default pill from a search on it', () => {
    expect(clearFiltersTarget(input({ applied: 'ro' }))).toBe('open');
    expect(clearFiltersTarget(input({ draft: 'ro' }))).toBe('open');
  });

  it('already on the default pill with no search: the unfiltered pill, the first without a predicate', () => {
    expect(clearFiltersTarget(input())).toBe('all');
    // Rows a server narrowed do not matter here: the step is taken from the state alone.
    expect(clearFiltersTarget(input({ wholeRows: false, rows: [] }))).toBe('all');
  });

  it('with no pill without a predicate, the unfiltered pill is the first', () => {
    expect(clearFiltersTarget(input({ filters: [CLOSED, OPEN], defaultFilterId: 'open' }))).toBe('closed');
  });

  it('with no filters, nothing', () => {
    expect(clearFiltersTarget(input({ filters: [], filter: null, defaultFilterId: null }))).toBeNull();
  });

  it('a default pill that leaves nothing of the whole data: the unfiltered pill at once', () => {
    expect(clearFiltersTarget(input({ filter: 'all', defaultFilterId: 'closed' }))).toBe('all');
    expect(clearFiltersTarget(input({ applied: 'ro', defaultFilterId: 'closed' }))).toBe('all');
  });

  it('rows that are not the whole data, or no rows, say nothing about the default pill', () => {
    expect(clearFiltersTarget(input({ filter: 'all', defaultFilterId: 'closed', wholeRows: false }))).toBe('closed');
    expect(clearFiltersTarget(input({ filter: 'all', defaultFilterId: 'closed', rows: [] }))).toBe('closed');
  });

  it('a default pill that keeps a row, or without a predicate, stays', () => {
    expect(clearFiltersTarget(input({ filter: 'closed', rows: [{ open: false }, { open: true }] }))).toBe('open');
    expect(clearFiltersTarget(input({ filters: [ALL, { id: 'mine', label: 'Mine' }], filter: 'all', defaultFilterId: 'mine' }))).toBe('mine');
  });
});

describe('clearFiltersChanges', () => {
  it('true when the filter would change', () => {
    expect(clearFiltersChanges(input())).toBe(true);
    expect(clearFiltersChanges(input({ filter: 'all' }))).toBe(true);
  });

  it('true when only the applied search or only the draft would be cleared', () => {
    const settled = { filters: [OPEN, CLOSED], filter: 'open', defaultFilterId: 'open' };
    expect(clearFiltersChanges(input(settled))).toBe(false);
    expect(clearFiltersChanges(input({ ...settled, applied: 'x' }))).toBe(true);
    expect(clearFiltersChanges(input({ ...settled, draft: 'x' }))).toBe(true);
  });

  it('false when the pill it would go to is the chosen one and there is no search', () => {
    expect(clearFiltersChanges(input({ filters: [OPEN, CLOSED] }))).toBe(false);
    expect(clearFiltersChanges(input({ filters: [ALL, OPEN], filter: 'all', defaultFilterId: 'all' }))).toBe(false);
  });

  it('false with no filters and no search, even with a requested id', () => {
    expect(clearFiltersChanges(input({ filters: [], filter: null, defaultFilterId: null }))).toBe(false);
    expect(clearFiltersChanges(input({ filters: [], filter: 'gone', defaultFilterId: null }))).toBe(false);
  });
});
