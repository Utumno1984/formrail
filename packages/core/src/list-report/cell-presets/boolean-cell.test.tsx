import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { internalIcons } from '../../internal/icons';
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
  });

  it('a value with nothing to show is the dash, with one warning per preset', () => {
    const warn = warnings();
    for (const variant of ['text', 'icon'] as const) {
      for (const flag of ['', [], ' ', '\t\n', Number.NaN, Object.create(null) as unknown]) {
        warn.mockClear();
        const render1 = cell({ empty: 'Unknown', variant });
        for (let row = 0; row < 2; row++) {
          const container = show(render1({ flag }));
          expect(named(container)).toBe('Unknown');
          expect(container.textContent).toBe('—');
        }
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]![0]).toContain('the dash is shown');
      }
    }
  });

  it('labels that are not a text fall back to the default', () => {
    const warn = warnings();
    const render1 = cell({ labels: { yes: null as never, no: 0 as never } });
    expect(show(render1({ flag: true })).textContent).toBe('Yes');
    expect(show(render1({ flag: false })).textContent).toBe('No');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('icon variant is named and not colour-only', () => {
    const render1 = cell({ variant: 'icon', labels: { no: 'Inactive' } });
    const yes = show(render1({ flag: true }));
    const no = show(render1({ flag: false }));
    expect(named(yes)).toBe('Yes');
    expect(named(no)).toBe('Inactive');
    expect(yes.textContent).toBe('');
    // The check for true and the cross for false: two shapes, not one shape in two colours.
    const shape = (container: HTMLElement) => container.querySelector('path')!.getAttribute('d');
    expect(shape(yes)).toBe(shape(show(internalIcons.check)));
    expect(shape(no)).toBe(shape(show(internalIcons.close)));
    expect(named(show(render1({ flag: null })))).toBe('Empty');
  });
});
