import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { statusCell, type StatusCellOptions } from './status-cell';

interface Row {
  status: unknown;
}

type Status = 'open' | 'done' | 'blank';
const STATUSES: StatusCellOptions<Row, Status>['statuses'] = {
  open: { label: 'Waiting', tone: 'warning', icon: <svg data-testid="icon" /> },
  done: { label: 'Completed', tone: 'success' },
  blank: { label: ' ', tone: 'error' },
};
const value = (row: Row) => row.status as Status;
const cell = (options: Partial<StatusCellOptions<Row, Status>> = {}) => statusCell<Row, Status>({ value, statuses: STATUSES, ...options });
const show = (node: ReactNode) => render(<>{node}</>).container;
const dot = (container: HTMLElement) => container.querySelector('[data-rop-status-dot]');
const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

afterEach(() => vi.restoreAllMocks());

describe('statusCell', () => {
  it('badge and dot carry the label', () => {
    const badge = show(cell()({ status: 'open' }));
    expect(badge.textContent).toBe('Waiting');
    expect(badge.firstElementChild!.className).toContain('outline-rop-warning');
    expect(screen.getByTestId('icon').closest('[aria-hidden="true"]')).not.toBeNull();
    expect(dot(badge)).toBeNull();

    const dotted = show(cell({ variant: 'dot' })({ status: 'open' }));
    expect(dotted.textContent).toBe('Waiting');
    expect(dot(dotted)!.getAttribute('data-rop-status-dot')).toBe('warning');
    expect(dot(dotted)!.className).toContain('bg-rop-warning');
    expect(dot(dotted)!.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(dotted.querySelector('svg')).toBeNull();
  });

  it('absent', () => {
    const warn = warnings();
    for (const status of [null, undefined]) {
      const container = show(cell({ empty: 'No status', variant: 'dot' })({ status }));
      expect(container.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('No status');
      expect(dot(container)).toBeNull();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('unknown status', () => {
    const warn = warnings();
    const render1 = cell();
    for (const status of ['archived', 'toString', 'constructor', '__proto__', 0, false]) {
      const container = show(render1({ status }));
      expect(container.textContent).toBe(String(status));
      expect(container.firstElementChild!.className).toContain('outline-rop-border');
    }
    expect(dot(show(cell({ variant: 'dot' })({ status: 'toString' })))!.getAttribute('data-rop-status-dot')).toBe('neutral');
    // One warning per preset, never one per row.
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]![0]).toContain('statusCell');
  });

  it('a value with nothing to show is the dash, with one warning per preset', () => {
    const warn = warnings();
    for (const variant of ['badge', 'dot'] as const) {
      for (const status of ['', [], ' ', '\t\n', Number.NaN, Object.create(null) as unknown]) {
        warn.mockClear();
        const render1 = cell({ empty: 'No status', variant });
        for (let row = 0; row < 2; row++) {
          const container = show(render1({ status }));
          expect(container.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('No status');
          expect(container.textContent).toBe('—');
          expect(dot(container)).toBeNull();
        }
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]![0]).toContain('the dash is shown');
      }
    }
  });

  it('only a string looks up `statuses`, and the warning says why', () => {
    const warn = warnings();
    const statuses = { ...STATUSES, '1': { label: 'One', tone: 'success' as const } };
    for (const status of [['open'], 1]) {
      warn.mockClear();
      const container = show(cell({ statuses })({ status }));
      expect(container.textContent).toBe(String(status));
      expect(container.firstElementChild!.className).toContain('outline-rop-border');
      expect(warn.mock.calls[0]![0]).toContain(`a value of type ${typeof status}, not a string`);
    }
    warn.mockClear();
    show(cell()({ status: 'archived' }));
    expect(warn.mock.calls[0]![0]).toContain('a status without a label');
  });

  it('an entry without a label is a missing one', () => {
    const warn = warnings();
    for (const open of [{ tone: 'success' }, { label: null, tone: 'success' }, null]) {
      const statuses = { ...STATUSES, open: open as never };
      const container = show(cell({ statuses })({ status: 'open' }));
      expect(container.textContent).toBe('open');
      expect(container.firstElementChild!.className).toContain('outline-rop-border');
    }
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('a blank label is a missing one; a tone outside the union is neutral', () => {
    const warn = warnings();
    const blank = show(cell()({ status: 'blank' }));
    expect(blank.textContent).toBe('blank');
    expect(blank.firstElementChild!.className).toContain('outline-rop-border');
    expect(warn).toHaveBeenCalledTimes(1);
    const statuses = { ...STATUSES, open: { label: 'Waiting', tone: 'toString' as never } };
    expect(dot(show(cell({ statuses, variant: 'dot' })({ status: 'open' })))!.getAttribute('data-rop-status-dot')).toBe('neutral');
  });
});
