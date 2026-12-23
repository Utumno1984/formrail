import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE, pageCountOf, pageRange, toPage, toPageSize, toRowCount } from './page-state';

describe('page-state', () => {
  it('toPage: a whole number of at least 1', () => {
    expect(toPage(3)).toBe(3);
    expect(toPage(1)).toBe(1);
    expect(toPage(2.9)).toBe(2);
    expect(toPage(0)).toBe(1);
    expect(toPage(-4)).toBe(1);
    expect(toPage(Number.NaN)).toBe(1);
    expect(toPage(Number.POSITIVE_INFINITY)).toBe(1);
    expect(toPage(undefined)).toBe(1);
    expect(toPage('3')).toBe(1);
  });

  it('toPageSize: a whole number of at least 1, else null', () => {
    expect(toPageSize(25)).toBe(25);
    expect(toPageSize(1)).toBe(1);
    expect(toPageSize(10.7)).toBe(10);
    expect(toPageSize(0.5)).toBeNull();
    expect(toPageSize(0)).toBeNull();
    expect(toPageSize(-1)).toBeNull();
    expect(toPageSize(Number.NaN)).toBeNull();
    expect(toPageSize(undefined)).toBeNull();
    expect(DEFAULT_PAGE_SIZE).toBe(25);
  });

  it('toRowCount: null stays unknown, a number is a whole number of at least 0', () => {
    expect(toRowCount(null)).toBeNull();
    expect(toRowCount(0)).toBe(0);
    expect(toRowCount(42)).toBe(42);
    expect(toRowCount(42.9)).toBe(42);
    expect(toRowCount(-3)).toBe(0);
    expect(toRowCount(Number.NaN)).toBe(0);
  });

  it('pageCountOf: at least one page, null while unknown', () => {
    expect(pageCountOf(null, 25)).toBeNull();
    expect(pageCountOf(0, 25)).toBe(1);
    expect(pageCountOf(1, 25)).toBe(1);
    expect(pageCountOf(25, 25)).toBe(1);
    expect(pageCountOf(26, 25)).toBe(2);
    expect(pageCountOf(3, 1)).toBe(3);
  });

  it('pageRange: 1-based first and last row, 0 and 0 with none', () => {
    expect(pageRange(1, 25, 25)).toEqual({ firstRow: 1, lastRow: 25 });
    expect(pageRange(2, 25, 25)).toEqual({ firstRow: 26, lastRow: 50 });
    expect(pageRange(3, 25, 10)).toEqual({ firstRow: 51, lastRow: 60 });
    expect(pageRange(2, 1, 1)).toEqual({ firstRow: 2, lastRow: 2 });
    expect(pageRange(4, 25, 0)).toEqual({ firstRow: 0, lastRow: 0 });
  });
});
