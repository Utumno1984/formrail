import { describe, expect, it } from 'vitest';
import { paginationSlotDigits, UNKNOWN_TOTAL_SLOT_DIGITS } from './pagination-range';

describe('paginationSlotDigits', () => {
  it('known total: the digits of the last page, whatever the current page', () => {
    expect(paginationSlotDigits(1, 1)).toBe(1);
    expect(paginationSlotDigits(1, 9)).toBe(1);
    expect(paginationSlotDigits(1, 10)).toBe(2);
    expect(paginationSlotDigits(7, 120)).toBe(3);
    expect(paginationSlotDigits(120, 120)).toBe(3);
    expect(paginationSlotDigits(3, 1200)).toBe(4);
  });

  it('unknown total: three digits from page 1 to 999, so the width never changes at 10 or 100', () => {
    expect(UNKNOWN_TOTAL_SLOT_DIGITS).toBe(3);
    for (const page of [1, 9, 10, 99, 100, 999]) expect(paginationSlotDigits(page, null), `page ${page}`).toBe(3);
  });

  it('unknown total beyond 999: the digits of the page', () => {
    expect(paginationSlotDigits(1000, null)).toBe(4);
    expect(paginationSlotDigits(12345, null)).toBe(5);
  });
});
