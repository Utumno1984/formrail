import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRecords, type DemoRecord } from '../internal/demo-data';
import { ListReport } from './ListReport';
import { countClass, countFlashClass } from './list-report-styles';
import type { ListReportColumn } from './types';
import { CHANGE_FLASH_MS } from './use-change-flash';
import { useListReport } from './use-list-report';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const COLUMNS: ListReportColumn<DemoRecord>[] = [{ id: 'code', header: 'Numero', accessor: (r) => r.code }];

// A search that every row matches: the count is there, with both numbers the same.
function Host({ rows }: { rows: readonly DemoRecord[] }) {
  const table = useListReport<DemoRecord>({ rows, columns: COLUMNS, getRowId: (r) => r.id, searchCommitDelay: null, defaultSearchQuery: 'REC' });
  return <ListReport table={table} title="Fatture" />;
}

const ROWS = makeRecords(40);
const pill = () => screen.getByText(/^\d+ of \d+$/);
const flashing = () => pill().hasAttribute('data-changed');

describe('<ListReport> count pill', () => {
  it('is small muted text with no box (only the line that closes the table), and a token-driven transition', () => {
    render(<Host rows={ROWS} />);
    expect(pill()).toHaveClass('text-rop-caption', 'text-rop-text-muted');
    expect(pill().className).not.toMatch(/(^|\s)(bg-|border(?!-t |-rop-border-subtle )|rounded|p[xy]?-)/);
    // duration and easing come from the motion tokens, never from literals; reduced motion switches it off
    expect(countClass).toContain('duration-[var(--motion-rop-feedback-duration)]');
    expect(countClass).toContain('ease-[var(--motion-rop-feedback-easing)]');
    expect(countClass).toContain('motion-reduce:transition-none');
    expect(countClass).not.toMatch(/duration-\d/);
    // under reduced motion the "changed" tone falls back to the resting one
    expect(countFlashClass).toContain('motion-reduce:text-rop-text-muted');
  });

  it('does not flash at mount', () => {
    render(<Host rows={ROWS} />);
    expect(flashing()).toBe(false);
    expect(pill()).not.toHaveClass('text-rop-text');
    act(() => {
      vi.advanceTimersByTime(CHANGE_FLASH_MS * 3);
    });
    expect(flashing()).toBe(false);
  });

  it('flashes when the count changes, for CHANGE_FLASH_MS, then goes back to rest', () => {
    const { rerender } = render(<Host rows={ROWS} />);
    rerender(<Host rows={ROWS.slice(0, 10)} />);
    expect(pill()).toHaveTextContent('10 of 10');
    expect(flashing()).toBe(true);
    expect(pill()).toHaveClass('text-rop-text');
    act(() => {
      vi.advanceTimersByTime(CHANGE_FLASH_MS - 1);
    });
    expect(flashing()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(flashing()).toBe(false);
    expect(pill()).not.toHaveClass('text-rop-text');
    expect(pill()).toHaveClass('text-rop-text-muted');
  });

  it('flashes on the total count too, and does not flash when the numbers stay the same', () => {
    const { rerender } = render(<Host rows={ROWS} />);
    // a new array with the same length: same numbers, nothing changed
    rerender(<Host rows={[...ROWS]} />);
    expect(flashing()).toBe(false);
    rerender(<Host rows={makeRecords(41)} />);
    expect(flashing()).toBe(true);
  });

  it('restarts the flash when the value changes again while it is on', () => {
    const { rerender } = render(<Host rows={ROWS} />);
    rerender(<Host rows={ROWS.slice(0, 10)} />);
    act(() => {
      vi.advanceTimersByTime(CHANGE_FLASH_MS - 50);
    });
    rerender(<Host rows={ROWS.slice(0, 5)} />);
    act(() => {
      vi.advanceTimersByTime(CHANGE_FLASH_MS - 50);
    });
    expect(flashing()).toBe(true);
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(flashing()).toBe(false);
  });

  it('leaves no pending timer behind on unmount', () => {
    const { rerender, unmount } = render(<Host rows={ROWS} />);
    rerender(<Host rows={ROWS.slice(0, 10)} />);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not touch the live region: the count is not in it and its text is unchanged', () => {
    const { container, rerender } = render(<Host rows={ROWS} />);
    const live = container.querySelector('[aria-live]')!;
    expect(live).toHaveTextContent('');
    rerender(<Host rows={ROWS.slice(0, 10)} />);
    expect(live).toHaveTextContent('10 results');
    expect(live.contains(pill())).toBe(false);
  });
});
