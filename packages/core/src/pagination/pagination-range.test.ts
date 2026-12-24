import { describe, expect, it } from 'vitest';
import { getPaginationForms, getPaginationRange, paginationSlotCount, toInt } from './pagination-range';

const run = (page: number, pageCount: number, siblingCount = 1, boundaryCount = 1) =>
  getPaginationRange({ page, pageCount, siblingCount, boundaryCount });

describe('getPaginationRange', () => {
  it('lists every page when they fit', () => {
    expect(run(1, 1)).toEqual([1]);
    expect(run(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('matches the known shapes for 120 pages', () => {
    expect(run(1, 120)).toEqual([1, 2, 3, 4, 5, 'end-ellipsis', 120]);
    expect(run(4, 120)).toEqual([1, 2, 3, 4, 5, 'end-ellipsis', 120]);
    expect(run(5, 120)).toEqual([1, 'start-ellipsis', 4, 5, 6, 'end-ellipsis', 120]);
    expect(run(60, 120)).toEqual([1, 'start-ellipsis', 59, 60, 61, 'end-ellipsis', 120]);
    expect(run(116, 120)).toEqual([1, 'start-ellipsis', 115, 116, 117, 'end-ellipsis', 120]);
    expect(run(117, 120)).toEqual([1, 'start-ellipsis', 116, 117, 118, 119, 120]);
    expect(run(120, 120)).toEqual([1, 'start-ellipsis', 116, 117, 118, 119, 120]);
  });

  it('has a constant number of slots for every page, every pageCount 1-50 and every sibling/boundary pair', () => {
    for (const siblingCount of [0, 1, 2, 3]) {
      for (const boundaryCount of [0, 1, 2, 3]) {
        const slots = paginationSlotCount(siblingCount, boundaryCount);
        for (let pageCount = 1; pageCount <= 50; pageCount++) {
          const expected = Math.min(pageCount, slots);
          for (let page = 1; page <= pageCount; page++) {
            const items = run(page, pageCount, siblingCount, boundaryCount);
            expect(items, `s${siblingCount} b${boundaryCount} ${page}/${pageCount}`).toHaveLength(expected);
            const numbers = items.filter((i): i is number => typeof i === 'number');
            // the current page is always visible, numbers ascend strictly, in range
            expect(numbers).toContain(page);
            expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
            expect(new Set(numbers).size).toBe(numbers.length);
            expect(numbers.every((n) => n >= 1 && n <= pageCount)).toBe(true);
            if (boundaryCount >= 1) {
              expect(numbers[0]).toBe(1);
              expect(numbers[numbers.length - 1]).toBe(pageCount);
            }
          }
        }
      }
    }
  }, 60_000);

  it('an ellipsis always hides at least two pages (otherwise the number is shown)', () => {
    for (let pageCount = 8; pageCount <= 40; pageCount++) {
      for (let page = 1; page <= pageCount; page++) {
        const items = run(page, pageCount);
        items.forEach((item, i) => {
          if (item === 'start-ellipsis' || item === 'end-ellipsis') {
            expect((items[i + 1] as number) - (items[i - 1] as number)).toBeGreaterThanOrEqual(3);
          }
        });
      }
    }
  });

  it('honours siblingCount and boundaryCount', () => {
    expect(run(50, 100, 2, 2)).toEqual([1, 2, 'start-ellipsis', 48, 49, 50, 51, 52, 'end-ellipsis', 99, 100]);
    expect(run(50, 100, 0, 1)).toEqual([1, 'start-ellipsis', 50, 'end-ellipsis', 100]);
    expect(run(50, 100, 1, 0)).toEqual(['start-ellipsis', 49, 50, 51, 'end-ellipsis']);
  });

  it('is cheap for a huge pageCount', () => {
    expect(run(5_000_000, 10_000_000)).toHaveLength(7);
  });
});

describe('toInt', () => {
  it('floors, clamps and replaces non-finite values', () => {
    expect(toInt(3.9, 1, 1)).toBe(3);
    expect(toInt(0, 1, 1)).toBe(1);
    expect(toInt(-4, 0, 0)).toBe(0);
    expect(toInt(Number.NaN, 7, 0)).toBe(7);
    expect(toInt(Infinity, 7, 0)).toBe(7);
    expect(toInt('5', 7, 0)).toBe(7);
    expect(toInt(undefined, 7, 0)).toBe(7);
  });
});

describe('getPaginationForms', () => {
  const forms = (page: number, pageCount: number, siblingCount = 1, narrowSiblingCount = 0, boundaryCount = 1) =>
    getPaginationForms({ page, pageCount, siblingCount, boundaryCount }, narrowSiblingCount);
  const shown = (slots: ReturnType<typeof forms>, form: 'wide' | 'narrow') =>
    slots.filter((s) => s.only === undefined || s.only === form).map((s) => s.item);

  it('tags the slots of one form only, in order', () => {
    expect(forms(5, 40)).toEqual([
      { item: 1 },
      { item: 'start-ellipsis' },
      { item: 4, only: 'wide' },
      { item: 5 },
      { item: 6, only: 'wide' },
      { item: 'end-ellipsis' },
      { item: 40 },
    ]);
    expect(forms(4, 40)).toEqual([
      { item: 1 },
      { item: 'start-ellipsis', only: 'narrow' },
      { item: 2, only: 'wide' },
      { item: 3, only: 'wide' },
      { item: 4 },
      { item: 5, only: 'wide' },
      { item: 'end-ellipsis' },
      { item: 40 },
    ]);
    expect(forms(37, 40)).toEqual([
      { item: 1 },
      { item: 'start-ellipsis' },
      { item: 36, only: 'wide' },
      { item: 37 },
      { item: 38, only: 'wide' },
      { item: 39, only: 'wide' },
      { item: 'end-ellipsis', only: 'narrow' },
      { item: 40 },
    ]);
  });

  it('a few pages: the same slots for both forms', () => {
    expect(forms(2, 5)).toEqual([1, 2, 3, 4, 5].map((item) => ({ item })));
  });

  it('each form, read from the list, is exactly the range of its sibling count, for every page, pageCount 1-50 and pair', () => {
    const mismatches: string[] = [];
    for (const [siblingCount, narrowSiblingCount] of [[1, 0], [2, 0], [2, 1], [3, 1]] as const) {
      for (const boundaryCount of [0, 1, 2]) {
        for (let pageCount = 1; pageCount <= 50; pageCount++) {
          for (let page = 1; page <= pageCount; page++) {
            const slots = forms(page, pageCount, siblingCount, narrowSiblingCount, boundaryCount);
            const wide = getPaginationRange({ page, pageCount, siblingCount, boundaryCount });
            const narrow = getPaginationRange({ page, pageCount, siblingCount: narrowSiblingCount, boundaryCount });
            // One assertion at the end (a list of the mismatches): thousands of cases stay fast.
            if (String(shown(slots, 'wide')) !== String(wide) || String(shown(slots, 'narrow')) !== String(narrow)) {
              mismatches.push(`${siblingCount}/${narrowSiblingCount} b${boundaryCount} ${page}/${pageCount}`);
            }
          }
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('the narrow form (no sibling) adds no page the wide one lacks: its own slots are ellipses only', () => {
    const pages: string[] = [];
    for (let pageCount = 1; pageCount <= 60; pageCount++) {
      for (let page = 1; page <= pageCount; page++) {
        if (forms(page, pageCount).some((s) => s.only === 'narrow' && typeof s.item === 'number')) pages.push(`${page}/${pageCount}`);
      }
    }
    expect(pages).toEqual([]);
  });
});
