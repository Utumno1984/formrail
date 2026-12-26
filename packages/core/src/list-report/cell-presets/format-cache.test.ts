import { render } from '@testing-library/react';
import { createElement, Fragment } from 'react';

// A fresh module per test: an empty cache. jsdom has a `window`, so the runtime default is cached too.
describe('formatter cache', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.restoreAllMocks());

  interface Row {
    total: number;
    currency: string;
  }
  const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({ total: i, currency: ['EUR', 'USD', 'JPY'][i % 3]! }));
  const total = (row: Row) => row.total;

  async function fresh() {
    const built = vi.spyOn(Intl, 'NumberFormat');
    const { numberCell } = await import('./number-cell');
    const paint = (cell: (row: Row) => unknown) => render(createElement(Fragment, null, ...rows.map((row) => cell(row) as null))).unmount();
    return { numberCell, paint, built };
  }

  it('one formatter per locale and options', async () => {
    const { numberCell, paint, built } = await fresh();
    paint(numberCell<Row>({ value: total }));
    paint(numberCell<Row>({ value: total }));
    expect(built).toHaveBeenCalledTimes(1);
    paint(numberCell<Row>({ value: total, style: 'percent', maximumFractionDigits: 1 }));
    // Equal options written in another order.
    paint(numberCell<Row>({ value: total, maximumFractionDigits: 1, style: 'percent' }));
    expect(built).toHaveBeenCalledTimes(2);
    // Another value of an option, another locale.
    paint(numberCell<Row>({ value: total, style: 'percent', maximumFractionDigits: 2 }));
    paint(numberCell<Row>({ value: total, locale: 'de-DE' }));
    paint(numberCell<Row>({ value: total, locale: ['de-DE'] }));
    expect(built).toHaveBeenCalledTimes(4);
  });

  it('one formatter per distinct currency, for every column that shows it', async () => {
    const { numberCell, paint, built } = await fresh();
    const options = { value: total, style: 'currency', currency: (row: Row) => row.currency } as const;
    paint(numberCell<Row>(options));
    paint(numberCell<Row>(options));
    expect(built.mock.calls.map((call) => call[1]?.currency)).toEqual(['EUR', 'USD', 'JPY']);
  });

  it('an option set to 0 or false is not the same as an option not set', async () => {
    const { numberCell } = await fresh();
    const textOf = (options: Intl.NumberFormatOptions) => {
      const cell = numberCell<Row>({ ...(options as { useGrouping?: boolean }), value: total, locale: 'en-US' });
      const { container, unmount } = render(createElement(Fragment, null, cell({ total: 1234.5, currency: 'EUR' }) as null));
      const text = container.textContent;
      unmount();
      return text;
    };
    expect([textOf({}), textOf({ maximumFractionDigits: 0 }), textOf({ useGrouping: false })]).toEqual(['1,234.5', '1,235', '1234.5']);
  });

  it('gives the whole locale list to the constructor', async () => {
    const { formatterCache } = await import('./format-cache');
    const make = vi.fn(() => ({}));
    formatterCache(make)(['de-DE', 'en-US'], {});
    expect(make).toHaveBeenCalledWith(['de-DE', 'en-US'], {});
  });

  it('an option set to undefined counts as not set', async () => {
    const { optionsKey } = await import('./format-cache');
    expect(optionsKey({ style: 'decimal', currency: undefined })).toBe(optionsKey({ style: 'decimal' }));
    expect(optionsKey({ a: 1, b: 2 })).toBe(optionsKey({ b: 2, a: 1 }));
    expect(optionsKey({ a: 1 })).not.toBe(optionsKey({ a: 2 }));
  });

  it('builds again on every call on a server without a locale', async () => {
    const { formatterCache } = await import('./format-cache');
    const make = vi.fn(() => ({}));
    const get = formatterCache(make);
    vi.stubGlobal('window', undefined);
    get(undefined, {});
    get(undefined, {});
    expect(make).toHaveBeenCalledTimes(2);
    get(['de-DE'], {});
    get(['de-DE'], {});
    expect(make).toHaveBeenCalledTimes(3);
    vi.unstubAllGlobals();
  });
});
