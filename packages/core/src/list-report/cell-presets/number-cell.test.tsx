import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { numberCell, type NumberCellOptions } from './number-cell';

interface Row {
  value: unknown;
  currency?: string;
}

const value = (row: Row) => row.value as number;

/** The text the cell of one row renders. */
function textOfCell(node: ReactNode): string {
  const { container, unmount } = render(<>{node}</>);
  const text = container.textContent ?? '';
  unmount();
  return text;
}

const textFor = (options: Omit<NumberCellOptions<Row>, 'value'>, number: unknown, currency?: string) =>
  textOfCell(numberCell<Row>({ value, ...options })({ value: number, currency }));

const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

describe('numberCell', () => {
  afterEach(() => vi.restoreAllMocks());

  it('absent and zero', () => {
    const cell = numberCell<Row>({ value, empty: 'No amount' });
    for (const absent of [null, undefined]) {
      const { unmount } = render(<>{cell({ value: absent })}</>);
      expect(screen.getByRole('img', { name: 'No amount' })).toHaveTextContent('—');
      unmount();
    }
    render(<>{numberCell<Row>({ value })({ value: null })}</>);
    expect(screen.getByRole('img', { name: 'Empty' })).toBeInTheDocument();
    expect(textOfCell(cell({ value: 0 }))).toBe('0');
    expect(textOfCell(cell({ value: 0n }))).toBe('0');
    expect(textOfCell(cell({ value: -0 }))).toBe(new Intl.NumberFormat().format(-0));
  });

  it.each<[string, Omit<NumberCellOptions<Row>, 'value' | 'currency'> & { currency?: string }, number | bigint]>([
    ['decimal', { style: 'decimal', minimumFractionDigits: 3 }, 1234.5],
    ['percent', { style: 'percent', maximumFractionDigits: 1 }, 0.4567],
    ['EUR', { style: 'currency', currency: 'EUR' }, -1234.5],
    ['JPY', { style: 'currency', currency: 'JPY' }, 1234.5],
    ['unit', { style: 'unit', unit: 'kilogram', unitDisplay: 'long' }, 12],
    ['bigint', { useGrouping: true }, 12345678901234567890n],
  ])('matches Intl output (%s)', (_name, options, number) => {
    const expected = new Intl.NumberFormat('de-DE', options).format(number);
    expect(textFor({ ...options, locale: 'de-DE' }, number)).toBe(expected);
  });

  it('writes the decimals of the currency', () => {
    expect(textFor({ style: 'currency', currency: 'EUR', locale: 'en-US' }, 5)).toBe('€5.00');
    expect(textFor({ style: 'currency', currency: 'JPY', locale: 'en-US' }, 5)).toBe('¥5');
  });

  it('currency per row', () => {
    const cell = numberCell<Row>({ value, style: 'currency', currency: (row) => row.currency!, locale: 'en-US' });
    const texts = ['EUR', 'USD', 'EUR'].map((currency) => textOfCell(cell({ value: 2, currency })));
    expect(texts).toEqual(['€2.00', '$2.00', '€2.00']);
  });

  it('NaN, Infinity and a string', () => {
    const warn = warnings();
    const cell = numberCell<Row>({ value, locale: 'en-US' });
    render(<>{cell({ value: NaN })}</>);
    expect(screen.getByRole('img', { name: 'Empty' })).toBeInTheDocument();
    expect(textOfCell(cell({ value: Infinity }))).toBe('∞');
    expect(warn).not.toHaveBeenCalled();
    expect(textOfCell(cell({ value: '12.50' }))).toBe('12.50');
    expect(textOfCell(cell({ value: '7.00' }))).toBe('7.00');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('[formrail] numberCell:');
    // One per preset, not one for the page.
    textOfCell(numberCell<Row>({ value })({ value: '1' }));
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it.each<[string, unknown]>([
    ['an empty string', ''],
    ['an empty array', []],
  ])('%s has no text: the dash, with one warning', (_name, raw) => {
    const warn = warnings();
    const cell = numberCell<Row>({ value, empty: 'No amount' });
    render(<>{cell({ value: raw })}</>);
    expect(screen.getByRole('img', { name: 'No amount' })).toHaveTextContent('—');
    expect(textOfCell(cell({ value: raw }))).toBe('—');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('the dash is shown');
  });

  it('a currency without the currency style is ignored, with one warning', () => {
    const warn = warnings();
    const cell = numberCell<Row>({ value, currency: 'EUR', locale: 'en-US' });
    expect([textOfCell(cell({ value: 2 })), textOfCell(cell({ value: 3 }))]).toEqual(['2', '3']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('[formrail] numberCell: `currency` is ignored');
    numberCell<Row>({ value, style: 'percent', currency: () => 'EUR' });
    expect(warn).toHaveBeenCalledTimes(2);
    numberCell<Row>({ value, style: 'currency', currency: 'EUR' });
    numberCell<Row>({ value });
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it.each<[string, string]>([
    ['an invalid code', 'EURO'],
    ['an empty code', ''],
  ])('%s without the currency style does not reach Intl', (_name, currency) => {
    const warn = warnings();
    expect(textFor({ currency, locale: 'en-US' }, 1234.5)).toBe('1,234.5');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not call the currency function without the currency style', () => {
    const warn = warnings();
    const currency = vi.fn(() => '');
    const cell = numberCell<Row>({ value, style: 'percent', currency, locale: 'en-US' });
    expect([textOfCell(cell({ value: 0.5 })), textOfCell(cell({ value: 0.5 }))]).toEqual(['50%', '50%']);
    expect(currency).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it.each<[unknown, string]>([
    [' ', ' '],
    [false, 'false'],
  ])('a value %j that has a text is shown, not the dash', (raw, expected) => {
    const warn = warnings();
    const { container } = render(<>{numberCell<Row>({ value })({ value: raw })}</>);
    expect(container.textContent).toBe(expected);
    expect(container.firstElementChild).toHaveClass('text-ellipsis');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('shown as it is');
  });

  it.each<[string, Omit<NumberCellOptions<Row>, 'value'>]>([
    ['an invalid currency code', { style: 'currency', currency: 'EURO' }],
    ['a missing currency', { style: 'currency' }],
  ])('%s shows the raw value and warns once', (_name, options) => {
    const warn = warnings();
    const built = vi.spyOn(Intl, 'NumberFormat');
    const cell = numberCell<Row>({ value, ...options });
    expect(textOfCell(cell({ value: 1250.5 }))).toBe('1250.5');
    expect(textOfCell(cell({ value: 2 }))).toBe('2');
    expect(built).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a row with a bad currency does not stop the others', () => {
    warnings();
    const cell = numberCell<Row>({ value, style: 'currency', currency: (row) => row.currency!, locale: 'en-US' });
    expect(textOfCell(cell({ value: 2, currency: '' }))).toBe('2');
    expect(textOfCell(cell({ value: 2, currency: 'USD' }))).toBe('$2.00');
  });

  it('says nothing in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const warn = warnings();
    expect(textFor({}, '3')).toBe('3');
    expect(warn).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it('invalid locale', () => {
    const fallback = new Intl.NumberFormat().format(1234.5);
    expect(textFor({ locale: 'en_US' }, 1234.5)).toBe(fallback);
    expect(textFor({ locale: '' }, 1234.5)).toBe(fallback);
    expect(textFor({ locale: ['!!', 'de-DE'] }, 1234.5)).toBe('1.234,5');
  });

  it('passes the whole locale list to Intl', () => {
    expect(textFor({ locale: ['xx', 'de-DE'] }, 1234.5)).toBe('1.234,5');
  });

  it('follows a new row object and a new locale', () => {
    const en = numberCell<Row>({ value, locale: 'en-US' });
    const de = numberCell<Row>({ value, locale: 'de-DE' });
    expect([textOfCell(en({ value: 1.5 })), textOfCell(en({ value: 2.5 })), textOfCell(de({ value: 2.5 }))]).toEqual(['1.5', '2.5', '2,5']);
  });

  it('uses tabular figures', () => {
    const { container } = render(<>{numberCell<Row>({ value })({ value: 1 })}</>);
    expect(container.firstElementChild).toHaveClass('tabular-nums');
  });
});
