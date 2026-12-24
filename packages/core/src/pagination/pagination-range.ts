/** One slot of the pagination: a page number, or one of the two ellipses. */
export type PaginationItem = number | 'start-ellipsis' | 'end-ellipsis';

export interface PaginationRangeInput {
  /** Current page, already normalized (integer in `1..pageCount`). */
  page: number;
  /** Total pages, already normalized (integer >= 1). */
  pageCount: number;
  /** Pages shown on each side of the current one. */
  siblingCount: number;
  /** Pages always shown at each end. */
  boundaryCount: number;
}

const range = (from: number, to: number): number[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

/** Number of slots (numbers + ellipses) once `pageCount` exceeds it. */
export const paginationSlotCount = (siblingCount: number, boundaryCount: number): number =>
  2 * boundaryCount + 2 * siblingCount + 3;

/**
 * Pure: the list of slots to render. When `pageCount` fits in `paginationSlotCount` every page is
 * listed; otherwise the list ALWAYS has exactly that many slots, whatever `page` is (an ellipsis
 * that would hide a single page shows that page instead), so the control never changes width or
 * moves buttons while paging.
 */
export function getPaginationRange({
  page,
  pageCount,
  siblingCount,
  boundaryCount,
}: PaginationRangeInput): PaginationItem[] {
  if (pageCount <= paginationSlotCount(siblingCount, boundaryCount)) return range(1, pageCount);

  const startPages = range(1, boundaryCount);
  const endPages = range(pageCount - boundaryCount + 1, pageCount);

  const siblingsStart = Math.max(
    Math.min(page - siblingCount, pageCount - boundaryCount - siblingCount * 2 - 1),
    boundaryCount + 2,
  );
  const siblingsEnd = Math.min(
    Math.max(page + siblingCount, boundaryCount + siblingCount * 2 + 2),
    pageCount - boundaryCount - 1,
  );

  const startFiller: PaginationItem[] = siblingsStart > boundaryCount + 2 ? ['start-ellipsis'] : [boundaryCount + 1];
  const endFiller: PaginationItem[] =
    siblingsEnd < pageCount - boundaryCount - 1 ? ['end-ellipsis'] : [pageCount - boundaryCount];

  return [...startPages, ...startFiller, ...range(siblingsStart, siblingsEnd), ...endFiller, ...endPages];
}

/** A slot of a control with two forms, and the form that alone has it (`undefined`: both have it). */
export interface PaginationFormSlot {
  item: PaginationItem;
  only?: 'wide' | 'narrow';
}

/**
 * Pure: the slots of two forms of one control in a single list, in order: the wide form (`siblingCount`) and the
 * narrow one (`narrowSiblingCount`), each slot tagged with the form that alone has it. CSS shows one form at a time,
 * so the markup is the same whatever the width and each form keeps its own constant number of slots.
 */
export function getPaginationForms(input: PaginationRangeInput, narrowSiblingCount: number): PaginationFormSlot[] {
  const wide = getPaginationRange(input);
  const narrow = getPaginationRange({ ...input, siblingCount: narrowSiblingCount });
  // An ellipsis sits after the pages of its end, before any page the other form shows in its place.
  const position = (item: PaginationItem): number =>
    item === 'start-ellipsis'
      ? input.boundaryCount + 0.5
      : item === 'end-ellipsis'
        ? input.pageCount - input.boundaryCount + 0.5
        : item;
  const union = [...new Set([...wide, ...narrow])].sort((a, b) => position(a) - position(b));
  return union.map((item) => {
    if (!narrow.includes(item)) return { item, only: 'wide' };
    if (!wide.includes(item)) return { item, only: 'narrow' };
    return { item };
  });
}

/** Integer >= `min`; anything else (NaN, Infinity, non-number) becomes `fallback`. */
export function toInt(value: unknown, fallback: number, min: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.floor(value));
}

/** Digits every slot reserves when the total is unknown: pages 1 to 999 keep one width. */
export const UNKNOWN_TOTAL_SLOT_DIGITS = 3;

/**
 * Pure: how many digits every slot is wide. With a known total, the digits of the last page (the
 * widest number shown). With an unknown total (`null`), at least `UNKNOWN_TOTAL_SLOT_DIGITS`, so the
 * control does not widen at page 10 or 100, and the digits of the page beyond that.
 */
export function paginationSlotDigits(page: number, pageCount: number | null): number {
  if (pageCount === null) return Math.max(UNKNOWN_TOTAL_SLOT_DIGITS, String(page).length);
  return String(pageCount).length;
}
