import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { booleanCell, type BooleanCellOptions } from './boolean-cell';

interface Row {
  flag: unknown;
}

const value = (row: Row) => row.flag as boolean;
const cell = (options: Partial<BooleanCellOptions<Row>> = {}) => booleanCell<Row>({ value, ...options });
const show = (node: ReactNode) => render(<>{node}</>).container;
const named = (container: HTMLElement) => container.querySelector('[role="img"]')?.getAttribute('aria-label');
const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

afterEach(() => vi.restoreAllMocks());

describe('booleanCell', () => {
  it('false, null and undefined are three states', () => {
    const warn = warnings();
    const render1 = cell({ empty: 'Unknown' });
    expect(show(render1({ flag: true })).textContent).toBe('Yes');
    expect(show(render1({ flag: false })).textContent).toBe('No');
    expect(named(show(render1({ flag: null })))).toBe('Unknown');
    expect(named(show(render1({ flag: undefined })))).toBe('Unknown');
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes the labels, and replaces a blank one with the default', () => {
    const warn = warnings();
    expect(show(cell({ labels: { yes: 'On', no: 'Off' } })({ flag: true })).textContent).toBe('On');
    expect(show(cell({ labels: { yes: 'On', no: 'Off' } })({ flag: false })).textContent).toBe('Off');
    expect(warn).not.toHaveBeenCalled();
    const blank = cell({ labels: { yes: '', no: ' ' } });
    expect(show(blank({ flag: true })).textContent).toBe('Yes');
    expect(show(blank({ flag: false })).textContent).toBe('No');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a value that is not a boolean is not turned into yes or no', () => {
    const warn = warnings();
    const render1 = cell();
    for (const flag of ['false', 'true', 0, 1]) expect(show(render1({ flag })).textContent).toBe(String(flag));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('booleanCell');
    expect(named(show(cell({ empty: 'Unknown' })({ flag: '' })))).toBe('Unknown');
  });

  it('icon variant is named and not colour-only', () => {
    const render1 = cell({ variant: 'icon', labels: { no: 'Inactive' } });
    const yes = show(render1({ flag: true }));
    const no = show(render1({ flag: false }));
    expect(named(yes)).toBe('Yes');
    expect(named(no)).toBe('Inactive');
    expect(yes.textContent).toBe('');
    // Two shapes, not one shape in two colours.
    expect(yes.querySelector('path')!.getAttribute('d')).not.toBe(no.querySelector('path')!.getAttribute('d'));
    expect(named(show(render1({ flag: null })))).toBe('Empty');
  });
});
