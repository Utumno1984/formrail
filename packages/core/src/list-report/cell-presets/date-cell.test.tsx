import { render, screen } from '@testing-library/react';
import { createElement, Fragment, type ReactNode } from 'react';
import { dateCell, dateTimeCell, type DateTimeCellOptions } from './date-cell';

interface Row {
  value: unknown;
}

const value = (row: Row) => row.value as string;
type Options = Omit<DateTimeCellOptions<Row>, 'value'>;

/** The text of the cell of one row and the `dateTime` of its `<time>`. */
function shown(node: ReactNode): [string, string | null] {
  const { container, unmount } = render(<>{node}</>);
  const result: [string, string | null] = [container.textContent ?? '', container.querySelector('time')?.getAttribute('datetime') ?? null];
  unmount();
  return result;
}

const textOf = (cell: (row: Row) => ReactNode, raw: unknown) => shown(cell({ value: raw }))[0];
const date = (options: Options = {}) => dateCell<Row>({ value, locale: 'en-US', ...options });
const dateTime = (options: Options = {}) => dateTimeCell<Row>({ value, locale: 'en-US', ...options });
const expected = (time: string, options: Intl.DateTimeFormatOptions, locale = 'en-US') =>
  new Intl.DateTimeFormat(locale, options).format(new Date(time));
const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

/** Runs `check` with the runtime time zone set to `zone`, and a module with an empty formatter cache. */
async function inZone(zone: string, check: (cells: typeof import('./date-cell')) => void) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  vi.resetModules();
  try {
    // The change must really reach `Intl`, or the test proves nothing.
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
    check(await import('./date-cell'));
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

describe('dateCell and dateTimeCell', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['America/Los_Angeles', 'Pacific/Kiritimati', 'UTC'])('calendar date in any time zone (%s)', async (zone) => {
    await inZone(zone, ({ dateCell: cell }) => {
      expect(shown(cell<Row>({ value, locale: 'en-US' })({ value: '2026-06-12' }))).toEqual(['Jun 12, 2026', '2026-06-12']);
      expect(shown(cell<Row>({ value, locale: 'en-US', timeZone: 'Pacific/Pago_Pago' })({ value: '2026-06-12' }))[0]).toBe('Jun 12, 2026');
    });
  });

  it('a time without an offset is local time', async () => {
    await inZone('America/Los_Angeles', ({ dateTimeCell: cell }) => {
      const [text, iso] = shown(cell<Row>({ value, locale: 'en-US' })({ value: '2026-06-12T09:30' }));
      expect(iso).toBe('2026-06-12T16:30:00.000Z');
      expect(text).toBe(expected(iso!, { dateStyle: 'medium', timeStyle: 'short' }));
    });
  });

  const INSTANT = '2026-06-12T00:30:00.000Z';
  it.each<[string, unknown]>([
    ['a Date', new Date(INSTANT)],
    ['epoch milliseconds', Date.parse(INSTANT)],
    ['a string with Z', '2026-06-12T00:30Z'],
    ['a string with an offset', '2026-06-12T02:30:00+02:00'],
    ['a string with a negative offset', '2026-06-11T20:30:00-04:00'],
    ['microseconds', '2026-06-12T00:30:00.000999Z'],
  ])('instant in the given time zone (%s)', (_name, raw) => {
    const [text, iso] = shown(date({ timeZone: 'America/New_York' })({ value: raw }));
    expect(text).toBe('Jun 11, 2026');
    expect(iso).toBe(INSTANT);
    expect(textOf(date({ timeZone: 'Asia/Tokyo' }), raw)).toBe('Jun 12, 2026');
  });

  it('reads a short fraction as a fraction of a second', () => {
    expect(shown(date()({ value: '2026-06-12T00:30:00.5Z' }))[1]).toBe('2026-06-12T00:30:00.500Z');
  });

  it('follows daylight saving time', () => {
    const cell = dateTime({ timeZone: 'Europe/Rome', dateStyle: 'short' });
    expect(textOf(cell, '2026-03-29T00:30:00Z')).toContain('1:30');
    expect(textOf(cell, '2026-03-29T01:30:00Z')).toContain('3:30');
  });

  it('time element', () => {
    const { container } = render(<>{date()({ value: '2026-06-12' })}</>);
    const time = container.querySelector('time')!;
    expect(time).toHaveAttribute('datetime', '2026-06-12');
    expect(time).toHaveTextContent('Jun 12, 2026');
  });

  it('matches Intl output with the default and the given styles', () => {
    const utc = { timeZone: 'UTC' };
    expect(textOf(date(utc), INSTANT)).toBe(expected(INSTANT, { dateStyle: 'medium', ...utc }));
    expect(textOf(date({ dateStyle: 'full', ...utc }), INSTANT)).toBe(expected(INSTANT, { dateStyle: 'full', ...utc }));
    expect(textOf(date({ dateStyle: 'long' }), '2026-06-12')).toBe(expected(INSTANT, { dateStyle: 'long', ...utc }));
    expect(textOf(dateTime(utc), INSTANT)).toBe(expected(INSTANT, { dateStyle: 'medium', timeStyle: 'short', ...utc }));
    expect(textOf(dateTime({ dateStyle: 'short', timeStyle: 'full', ...utc }), INSTANT)).toBe(
      expected(INSTANT, { dateStyle: 'short', timeStyle: 'full', ...utc }),
    );
  });

  it('dateCell shows no time, also with a timeStyle that came with a spread', () => {
    const shared: Options = { timeStyle: 'short', timeZone: 'UTC' };
    expect(textOf(date(shared), INSTANT)).toBe('Jun 12, 2026');
  });

  it('gives the whole locale list to Intl and drops an invalid tag', () => {
    const german = expected(INSTANT, { dateStyle: 'medium', timeZone: 'UTC' }, 'de-DE');
    expect(textOf(date({ locale: ['xx', 'de-DE'] }), '2026-06-12')).toBe(german);
    expect(textOf(date({ locale: ['!!', 'de-DE'] }), '2026-06-12')).toBe(german);
    expect(textOf(date({ locale: 'en_US' }), '2026-06-12')).toBe(new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(2026, 5, 12)));
  });

  it('absent values show the named dash, without a warning', () => {
    const warn = warnings();
    const cell = date({ empty: 'No date' });
    for (const absent of [null, undefined]) {
      const { unmount } = render(<>{cell({ value: absent })}</>);
      expect(screen.getByRole('img', { name: 'No date' })).toHaveTextContent('—');
      unmount();
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('epoch 0 is a date', () => {
    expect(shown(date({ timeZone: 'UTC' })({ value: 0 }))).toEqual(['Jan 1, 1970', '1970-01-01T00:00:00.000Z']);
  });

  it('the first and the last supported day', () => {
    for (const [raw, year] of [
      ['0001-01-01', '1'],
      ['9999-12-31', '9999'],
      ['0001-01-01T00:00:00Z', '1'],
      ['9999-12-31T23:59:59Z', '9999'],
    ] as const) {
      const [text, iso] = shown(date({ timeZone: 'UTC' })({ value: raw }));
      expect(text.endsWith(`, ${year}`)).toBe(true);
      expect(iso!.slice(0, 4)).toBe(raw.slice(0, 4));
    }
  });

  it.each<[string, unknown]>([
    ['an invalid Date', new Date('nope')],
    ['NaN', NaN],
    ['Infinity', Infinity],
    ['an epoch out of range', 1e18],
    ['year 10000', Date.UTC(10000, 0, 1)],
    ['year 0', '0000-06-01'],
    ['year 0 once in UTC', '0001-01-01T00:00:00+01:00'],
    ['a day that does not exist', '2026-02-30'],
    ['a time on a day that does not exist', '2026-02-30T10:00:00Z'],
    ['an hour that does not exist', '2026-02-01T25:00:00Z'],
    ['a free text', 'June 12, 2026'],
    ['a text before the date', 'on 2026-06-12T10:00Z'],
    ['a text after the time', '2026-06-12T10:00Z today'],
    ['a space instead of T', '2026-06-12 10:00Z'],
    // Forms an engine reads on its own, outside the accepted ones.
    ['a six-digit year', '+002026-06-12T10:00Z'],
    ['an offset without a colon', '2026-06-12T10:00+0200'],
    ['an empty string', ''],
    ['a blank', ' '],
  ])('invalid dates: %s shows the dash and warns once', (_name, raw) => {
    const warn = warnings();
    const cell = date({ empty: 'No date' });
    render(<>{cell({ value: raw })}</>);
    expect(screen.getByRole('img', { name: 'No date' })).toHaveTextContent('—');
    expect(textOf(cell, raw)).toBe('—');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('[formrail] dateCell:');
    expect(warn.mock.calls[0]![0]).toContain('cannot be read');
  });

  it.each<[unknown, string, string]>([
    [false, 'false', 'shown as it is'],
    [0n, '0', 'shown as it is'],
    [[], '—', 'the dash is shown'],
  ])('a value %s that is not a date is not taken for absent when it has a text', (raw, text, message) => {
    const warn = warnings();
    expect(shown(date()({ value: raw }))).toEqual([text, null]);
    expect(warn.mock.calls[0]![0]).toContain(message);
    if (text !== '—') {
      const { container } = render(<>{date()({ value: raw })}</>);
      expect(container.firstElementChild).toHaveClass('text-ellipsis');
    }
  });

  it('date-only value in dateTimeCell', () => {
    const warn = warnings();
    // Neither the time style nor the time zone reaches `Intl` for a calendar date: invalid ones change nothing.
    const cell = dateTime({ timeStyle: 'huge' as 'full', timeZone: 'Nowhere/City' });
    expect(shown(cell({ value: '2026-06-12' }))).toEqual(['Jun 12, 2026', '2026-06-12']);
    expect(textOf(cell, '2026-06-13')).toBe('Jun 13, 2026');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('[formrail] dateTimeCell: a date without a time (2026-06-12)');
  });

  it('says nothing about a date-only value in dateCell', () => {
    const warn = warnings();
    textOf(date(), '2026-06-12');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each<[string, Options]>([
    ['an unknown time zone', { timeZone: 'Nowhere/City' }],
    ['an empty time zone', { timeZone: '' }],
    ['an unknown style', { dateStyle: 'huge' as 'full' }],
  ])('%s shows the ISO text and warns once', (_name, options) => {
    const warn = warnings();
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    const cell = dateTime(options);
    expect(shown(cell({ value: 0 }))).toEqual(['1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z']);
    expect(textOf(cell, 60_000)).toBe('1970-01-01T00:01:00.000Z');
    expect(built).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('Intl.DateTimeFormat refused the options');
  });

  it('one formatter per locale and options, not one per row or per preset', async () => {
    vi.resetModules();
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    const cells = await import('./date-cell');
    const rows = Array.from({ length: 200 }, (_, i): Row => ({ value: i % 2 ? '2026-06-12' : i }));
    const paint = () => {
      const cell = cells.dateCell<Row>({ value, locale: 'en-US', timeZone: 'Asia/Tokyo' });
      render(createElement(Fragment, null, ...rows.map((row) => cell(row) as null))).unmount();
    };
    paint();
    paint();
    // One for the calendar dates (UTC), one for the instants (the given zone).
    expect(built.mock.calls.map((call) => call[1]?.timeZone)).toEqual(['Asia/Tokyo', 'UTC']);
  });
});

it('dateTimeCell names the dash with `empty`', () => {
  render(<>{dateTime({ empty: 'Never updated' })({ value: null })}</>);
  expect(screen.getByRole('img', { name: 'Never updated' })).toBeInTheDocument();
});
