import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { Field } from '../field/Field';
import { Calendar, type CalendarProps } from './Calendar';
import { dayOfWeek } from './date-math';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const BASE = { locale: 'en-US', today: '2026-03-10' } as const;
const grid = () => screen.getByRole('grid');
const day = (name: string) => screen.getByRole('gridcell', { name });
const tabStops = () => Array.from(grid().querySelectorAll('[tabindex="0"]'));
const tabStopIso = () => {
  const stops = tabStops();
  expect(stops).toHaveLength(1);
  return stops[0]?.getAttribute('data-iso');
};
const heading = () => screen.getByText(/^[A-Z][a-z]+ \d{4}$/);
const press = (key: string, init: Partial<KeyboardEventInit> = {}) => {
  fireEvent.keyDown(document.activeElement as Element, { key, ...init });
};

describe('Calendar: structure', () => {
  it('heading is a polite live region naming the grid; month buttons; weekday headers; full-date cell names', () => {
    render(<Calendar {...BASE} aria-label="Due date" defaultValue="2026-03-17" />);
    expect(screen.getByRole('group', { name: 'Due date' })).toBeInTheDocument();
    expect(heading()).toHaveTextContent('March 2026');
    expect(heading()).toHaveAttribute('aria-live', 'polite');
    expect(grid()).toHaveAccessibleName('March 2026');
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled();
    const headers = screen.getAllByRole('columnheader');
    expect(headers.map((h) => h.getAttribute('aria-label'))).toEqual([
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ]);
    expect(headers.map((h) => h.textContent)).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    const cell = day('Tuesday, March 3, 2026');
    expect(cell).toHaveAttribute('data-iso', '2026-03-03');
    expect(cell).toHaveTextContent('3');
    expect(day('Tuesday, March 17, 2026')).toHaveAttribute('aria-selected', 'true');
    expect(cell).toHaveAttribute('aria-selected', 'false');
    expect(day('Tuesday, March 10, 2026')).toHaveAttribute('aria-current', 'date');
    expect(cell).not.toHaveAttribute('aria-current');
    expect(screen.getAllByRole('gridcell', { name: /March \d+, 2026/ })).toHaveLength(31);
  });

  it('always 6 body rows: February 2026 (4 weeks with Sunday first) and August 2026 (6 weeks)', () => {
    const { rerender } = render(<Calendar {...BASE} month="2026-02" />);
    expect(within(grid()).getAllByRole('row')).toHaveLength(7); // header + 6
    rerender(<Calendar {...BASE} month="2026-08" />);
    expect(within(grid()).getAllByRole('row')).toHaveLength(7);
  });

  it('labels are merged key by key with the English defaults', () => {
    render(<Calendar {...BASE} labels={{ previousMonth: 'Go back one month', nextMonth: undefined }} />);
    expect(screen.getByRole('button', { name: 'Go back one month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeInTheDocument();
  });

  // The it-IT case below is deliberately kept in Italian: the localized names are the subject of the test.
  it('en-US: Sunday first and English names; weekStartsOn wins over the locale', () => {
    const { rerender } = render(<Calendar locale="en-US" today="2026-03-10" />);
    expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-label', 'Sunday');
    expect(screen.getByText('March 2026')).toBeInTheDocument();
    expect(day('Tuesday, March 3, 2026')).toBeInTheDocument();
    rerender(<Calendar locale="en-US" today="2026-03-10" weekStartsOn={3} />);
    expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-label', 'Wednesday');
  });

  it('it-IT: Monday first and Italian names; weekStartsOn wins over the locale', () => {
    const { rerender } = render(<Calendar locale="it-IT" today="2026-03-10" />);
    expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-label', 'lunedì');
    expect(screen.getByText('marzo 2026')).toBeInTheDocument();
    expect(day('martedì 3 marzo 2026')).toBeInTheDocument();
    rerender(<Calendar locale="it-IT" today="2026-03-10" weekStartsOn={3} />);
    expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-label', 'mercoledì');
  });

  it('every day sits under the header of its weekday', () => {
    for (const start of [0, 1, 6] as const) {
      cleanup();
      render(<Calendar {...BASE} weekStartsOn={start} month="2026-05" />);
      for (const row of within(grid()).getAllByRole('row').slice(1)) {
        row.querySelectorAll('td').forEach((td, c) => {
          const iso = td.getAttribute('data-iso');
          if (iso) expect(dayOfWeek(iso)).toBe((start + c) % 7);
        });
      }
    }
  });
});

describe('Calendar: tab stop (roving tabindex)', () => {
  it('selected, else today, else the first selectable day', () => {
    const { rerender } = render(<Calendar {...BASE} value="2026-03-17" />);
    expect(tabStopIso()).toBe('2026-03-17');
    rerender(<Calendar {...BASE} value={null} />);
    expect(tabStopIso()).toBe('2026-03-10');
    rerender(<Calendar {...BASE} value={null} month="2026-04" />);
    expect(tabStopIso()).toBe('2026-04-01');
    rerender(<Calendar {...BASE} value={null} month="2026-04" isDateDisabled={(d) => d < '2026-04-06'} />);
    expect(tabStopIso()).toBe('2026-04-06');
  });

  it('Tab reaches the grid once (after the arrows and the title) and leaves it for "Today"', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Calendar {...BASE} />
        <button type="button">after</button>
      </>,
    );
    for (const name of ['Previous year', 'Previous month', 'Choose month, March, Mar', 'Choose year, 2026', 'Next month', 'Next year']) {
      await user.tab();
      expect(screen.getByRole('button', { name })).toHaveFocus();
    }
    await user.tab();
    expect(day('Tuesday, March 10, 2026')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Today' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
  });
});

describe('Calendar: keyboard', () => {
  function setup(props: Partial<CalendarProps> = {}) {
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} onValueChange={onValueChange} onMonthChange={onMonthChange} {...props} />);
    act(() => (grid().querySelector('[tabindex="0"]') as HTMLElement).focus());
    return { onValueChange, onMonthChange };
  }
  const focusedIso = () => document.activeElement?.getAttribute('data-iso');

  it('arrows ±1 day / ±7 days, crossing months', () => {
    const { onMonthChange } = setup({ defaultValue: '2026-03-01' });
    expect(focusedIso()).toBe('2026-03-01');
    press('ArrowRight');
    expect(focusedIso()).toBe('2026-03-02');
    press('ArrowDown');
    expect(focusedIso()).toBe('2026-03-09');
    press('ArrowUp');
    press('ArrowUp');
    expect(focusedIso()).toBe('2026-02-23');
    expect(heading()).toHaveTextContent('February 2026');
    expect(onMonthChange).toHaveBeenLastCalledWith('2026-02');
    press('ArrowLeft');
    expect(focusedIso()).toBe('2026-02-22');
    expect(tabStops()).toHaveLength(1);
  });

  it('Home/End go to the start/end of the week of weekStartsOn', () => {
    setup({ defaultValue: '2026-03-04', weekStartsOn: 1 });
    press('Home');
    expect(focusedIso()).toBe('2026-03-02');
    press('End');
    expect(focusedIso()).toBe('2026-03-08');
  });

  it('PageDown from January 31 lands on February 28 (not March); Shift+PageUp/Down move a year', () => {
    const { onMonthChange } = setup({ defaultValue: '2026-01-31' });
    press('PageDown');
    expect(focusedIso()).toBe('2026-02-28');
    expect(heading()).toHaveTextContent('February 2026');
    press('PageUp');
    expect(focusedIso()).toBe('2026-01-28');
    press('PageDown', { shiftKey: true });
    expect(focusedIso()).toBe('2027-01-28');
    expect(heading()).toHaveTextContent('January 2027');
    press('PageUp', { shiftKey: true });
    expect(focusedIso()).toBe('2026-01-28');
    expect(onMonthChange.mock.calls.map((c) => c[0])).toEqual(['2026-02', '2026-01', '2027-01', '2026-01']);
  });

  it('a leap day + 1 year lands on February 28', () => {
    setup({ defaultValue: '2024-02-29', today: '2024-02-01' });
    press('PageDown', { shiftKey: true });
    expect(focusedIso()).toBe('2025-02-28');
  });

  it('Enter and Space select; selecting the selected date again reports nothing', () => {
    const { onValueChange } = setup();
    press('ArrowRight');
    press('Enter');
    expect(onValueChange).toHaveBeenLastCalledWith('2026-03-11');
    expect(day('Wednesday, March 11, 2026')).toHaveAttribute('aria-selected', 'true');
    press('ArrowRight');
    press(' ');
    expect(onValueChange).toHaveBeenLastCalledWith('2026-03-12');
    press('Enter');
    expect(onValueChange).toHaveBeenCalledTimes(2);
  });

  it('modifier keys and unrelated keys do nothing', () => {
    const { onMonthChange } = setup();
    press('ArrowRight', { ctrlKey: true });
    press('PageDown', { altKey: true });
    press('a');
    expect(focusedIso()).toBe('2026-03-10');
    expect(onMonthChange).not.toHaveBeenCalled();
  });

  it('cannot leave 0001-01-01 / 9999-12-31', () => {
    setup({ defaultValue: '0001-01-01', today: '0001-01-01' });
    press('ArrowLeft');
    press('PageUp');
    expect(focusedIso()).toBe('0001-01-01');
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    cleanup();
    setup({ defaultValue: '9999-12-31', today: '9999-12-31' });
    press('ArrowRight');
    press('PageDown', { shiftKey: true });
    expect(focusedIso()).toBe('9999-12-31');
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  });
});

describe('Calendar: mouse', () => {
  it('a click selects; the month buttons change month and report it', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    await user.click(day('Friday, March 20, 2026'));
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('2026-03-20');
    expect(day('Friday, March 20, 2026')).toHaveAttribute('aria-selected', 'true');
    expect(day('Friday, March 20, 2026')).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(heading()).toHaveTextContent('April 2026');
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(heading()).toHaveTextContent('February 2026');
    expect(onMonthChange.mock.calls.map((c) => c[0])).toEqual(['2026-04', '2026-03', '2026-02']);
    // Clicking an empty cell (outside the month) does nothing.
    const empty = grid().querySelector('td:not([data-iso])') as HTMLElement;
    await user.click(empty);
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });
});

describe('Calendar: controlled, no echo (rule of absent values)', () => {
  const absent: [string, Partial<CalendarProps>][] = [
    ['missing', {}],
    ['undefined', { value: undefined }],
    ['null', { value: null }],
  ];

  for (const [name, props] of absent) {
    it(`value ${name}: nothing selected, zero callbacks at mount and after changes`, () => {
      const onValueChange = vi.fn();
      const onMonthChange = vi.fn();
      const { rerender } = render(<Calendar {...BASE} {...props} onValueChange={onValueChange} onMonthChange={onMonthChange} />);
      expect(grid().querySelectorAll('[aria-selected="true"]')).toHaveLength(0);
      for (const next of absent) {
        rerender(<Calendar {...BASE} {...next[1]} onValueChange={onValueChange} onMonthChange={onMonthChange} />);
        expect(grid().querySelectorAll('[aria-selected="true"]')).toHaveLength(0);
      }
      expect(onValueChange).not.toHaveBeenCalled();
      expect(onMonthChange).not.toHaveBeenCalled();
    });
  }

  it("value '' (invalid): nothing selected, console.error, no callbacks, at mount and after", () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onValueChange = vi.fn();
    const { rerender } = render(<Calendar {...BASE} value="" onValueChange={onValueChange} />);
    expect(grid().querySelectorAll('[aria-selected="true"]')).toHaveLength(0);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('`value` "" is not a valid ISO date'));
    rerender(<Calendar {...BASE} value="2026-03-05" onValueChange={onValueChange} />);
    rerender(<Calendar {...BASE} value="" onValueChange={onValueChange} />);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it.each(['2026-02-30', '03/03/2026', '2026-3-3', 'tomorrow'])('invalid value %j: no selection, console.error, no crash', (bad) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onValueChange = vi.fn();
    render(<Calendar {...BASE} value={bad} onValueChange={onValueChange} />);
    expect(grid().querySelectorAll('[aria-selected="true"]')).toHaveLength(0);
    expect(heading()).toHaveTextContent('March 2026');
    expect(error).toHaveBeenCalledWith(expect.stringContaining(`\`value\` ${JSON.stringify(bad)}`));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a controlled value is not changed by a click until the parent applies it', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Calendar {...BASE} value="2026-03-05" onValueChange={onValueChange} />);
    await user.click(day('Friday, March 20, 2026'));
    expect(onValueChange).toHaveBeenCalledWith('2026-03-20');
    expect(day('Thursday, March 5, 2026')).toHaveAttribute('aria-selected', 'true');
    expect(day('Friday, March 20, 2026')).toHaveAttribute('aria-selected', 'false');
  });

  it('async hydration: a value arriving later in another month moves the month, no callback', () => {
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    const { rerender } = render(<Calendar {...BASE} value={null} onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    expect(heading()).toHaveTextContent('March 2026');
    rerender(<Calendar {...BASE} value="2026-07-14" onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    expect(heading()).toHaveTextContent('July 2026');
    expect(day('Tuesday, July 14, 2026')).toHaveAttribute('aria-selected', 'true');
    expect(tabStopIso()).toBe('2026-07-14');
    rerender(<Calendar {...BASE} value="2026-07-20" onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    expect(heading()).toHaveTextContent('July 2026');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onMonthChange).not.toHaveBeenCalled();
  });

  it('a controlled month is not moved by an external value', () => {
    const { rerender } = render(<Calendar {...BASE} month="2026-03" value={null} />);
    rerender(<Calendar {...BASE} month="2026-03" value="2026-07-14" />);
    expect(heading()).toHaveTextContent('March 2026');
  });

  it('controlled month: navigation only reports, the parent decides', async () => {
    const user = userEvent.setup();
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} month="2026-03" onMonthChange={onMonthChange} />);
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(onMonthChange).toHaveBeenCalledExactlyOnceWith('2026-04');
    expect(heading()).toHaveTextContent('March 2026');
  });

  it('changing the locale after mount re-formats without any callback', () => {
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    const { rerender } = render(<Calendar {...BASE} value="2026-03-17" onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    rerender(<Calendar {...BASE} locale="de-DE" value="2026-03-17" onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    expect(screen.getByText('März 2026')).toBeInTheDocument();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onMonthChange).not.toHaveBeenCalled();
  });

  it('defaultMonth, else the month of the value, else today moved inside min/max', () => {
    const cases: [Partial<CalendarProps>, string][] = [
      [{ defaultMonth: '2026-11' }, 'November 2026'],
      [{ defaultValue: '2026-06-01' }, 'June 2026'],
      [{ min: '2026-05-10' }, 'May 2026'],
      [{ max: '2025-12-24' }, 'December 2025'],
    ];
    for (const [props, expected] of cases) {
      cleanup();
      render(<Calendar {...BASE} {...props} />);
      expect(heading()).toHaveTextContent(expected);
    }
  });

  it('value and defaultValue together: value wins, console.error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Calendar {...BASE} value="2026-03-05" defaultValue="2026-03-06" />);
    expect(day('Thursday, March 5, 2026')).toHaveAttribute('aria-selected', 'true');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('both `value` and `defaultValue`'));
  });
});

describe('Calendar: limits', () => {
  it('dates outside min/max or disabled are reachable, not selectable; aria-disabled', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Calendar
        {...BASE}
        min="2026-03-05"
        max="2026-03-20"
        isDateDisabled={(d) => d === '2026-03-12'}
        onValueChange={onValueChange}
      />,
    );
    for (const name of ['Wednesday, March 4, 2026', 'Saturday, March 21, 2026', 'Thursday, March 12, 2026']) {
      expect(day(name)).toHaveAttribute('aria-disabled', 'true');
      await user.click(day(name));
      expect(day(name)).toHaveFocus();
    }
    expect(day('Tuesday, March 10, 2026')).not.toHaveAttribute('aria-disabled');
    // Keyboard: arrows reach the disabled 12th, Enter does nothing.
    act(() => day('Wednesday, March 11, 2026').focus());
    press('ArrowRight');
    expect(day('Thursday, March 12, 2026')).toHaveFocus();
    press('Enter');
    press(' ');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(grid().querySelectorAll('[aria-selected="true"]')).toHaveLength(0);
  });

  it('month buttons and PageUp/PageDown cannot reach a month entirely outside min/max', () => {
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} min="2026-03-05" max="2026-04-02" onMonthChange={onMonthChange} />);
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled();
    act(() => day('Tuesday, March 10, 2026').focus());
    press('PageUp');
    expect(day('Tuesday, March 10, 2026')).toHaveFocus();
    press('PageDown');
    expect(heading()).toHaveTextContent('April 2026');
    expect(document.activeElement).toHaveAttribute('data-iso', '2026-04-10');
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    press('PageDown');
    press('ArrowDown');
    press('ArrowDown');
    press('ArrowDown');
    expect(document.activeElement).toHaveAttribute('data-iso', '2026-04-24');
    expect(onMonthChange).toHaveBeenCalledExactlyOnceWith('2026-04');
  });

  it('the month button disabled by its own click passes the focus to the other one', async () => {
    const user = userEvent.setup();
    render(<Calendar {...BASE} max="2026-04-30" />);
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous month' })).toHaveFocus();
  });

  it('min > max: nothing selectable, console.error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Calendar {...BASE} min="2026-03-20" max="2026-03-05" onValueChange={onValueChange} />);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('`min` (2026-03-20) is after `max` (2026-03-05)'));
    expect(grid().querySelectorAll('[data-iso]:not([aria-disabled="true"])')).toHaveLength(0);
    await user.click(day('Tuesday, March 10, 2026'));
    expect(onValueChange).not.toHaveBeenCalled();
    expect(tabStopIso()).toBe('2026-03-10');
  });

  it('today outside min/max: marked but not selectable', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Calendar {...BASE} min="2026-03-15" onValueChange={onValueChange} />);
    const today = day('Tuesday, March 10, 2026');
    expect(today).toHaveAttribute('aria-current', 'date');
    expect(today).toHaveAttribute('aria-disabled', 'true');
    await user.click(today);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('invalid min/max/today/month are ignored with a console.error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Calendar locale="en-US" today="2026-13-01" min="x" max="2026-02-30" month="2026-3" />);
    for (const name of ['today', 'min', 'max']) {
      expect(error).toHaveBeenCalledWith(expect.stringContaining(`\`${name}\``));
    }
    expect(error).toHaveBeenCalledWith(expect.stringContaining('`month` "2026-3" is not a valid ISO month'));
    expect(grid().querySelectorAll('[aria-disabled="true"]')).toHaveLength(0);
  });
});

describe('Calendar: visible month outside min/max (never stuck)', () => {
  const limits = { min: '2026-01-01', max: '2026-03-31' } as const;

  it('value before the range: Next and PageDown move towards it, Previous/PageUp stay blocked', async () => {
    const user = userEvent.setup();
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} value="2024-05-10" {...limits} onMonthChange={onMonthChange} />);
    expect(heading()).toHaveTextContent('May 2024');
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(heading()).toHaveTextContent('June 2024');
    act(() => day('Monday, June 10, 2024').focus());
    press('PageUp');
    expect(heading()).toHaveTextContent('June 2024');
    press('PageDown', { shiftKey: true });
    expect(heading()).toHaveTextContent('June 2025');
    // A year more would overshoot max (June 2026): refused.
    press('PageDown', { shiftKey: true });
    expect(heading()).toHaveTextContent('June 2025');
    for (let i = 0; i < 7; i++) press('PageDown');
    expect(heading()).toHaveTextContent('January 2026');
    expect(onMonthChange.mock.calls.map((c) => c[0])).toEqual([
      '2024-06',
      '2025-06',
      '2025-07',
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
    ]);
    // Inside the range now: the usual rule (no going back out).
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
  });

  it('defaultMonth after the range: Previous moves back to it, Next stays blocked', async () => {
    const user = userEvent.setup();
    render(<Calendar {...BASE} defaultMonth="2026-06" {...limits} />);
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(heading()).toHaveTextContent('March 2026');
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
  });

  it('defaultMonth 2025-06 (before): arrows crossing the month boundary towards the range work', () => {
    render(<Calendar {...BASE} defaultMonth="2025-06" {...limits} />);
    act(() => day('Monday, June 30, 2025').focus());
    press('ArrowRight');
    expect(heading()).toHaveTextContent('July 2025');
    expect(document.activeElement).toHaveAttribute('data-iso', '2025-07-01');
    press('ArrowLeft');
    expect(heading()).toHaveTextContent('July 2025');
    expect(document.activeElement).toHaveAttribute('data-iso', '2025-07-01');
  });

  it('an async value out of range: the same', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Calendar {...BASE} value={null} {...limits} />);
    rerender(<Calendar {...BASE} value="2024-05-10" {...limits} />);
    expect(heading()).toHaveTextContent('May 2024');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(heading()).toHaveTextContent('June 2024');
  });
});

describe('Calendar: the tab stop follows an external value', () => {
  it('after the user moved the focus, a new value from outside becomes the tab stop', () => {
    const { rerender } = render(<Calendar {...BASE} value="2026-03-05" />);
    act(() => day('Thursday, March 5, 2026').focus());
    press('ArrowRight');
    press('ArrowRight');
    act(() => (document.activeElement as HTMLElement).blur());
    expect(tabStopIso()).toBe('2026-03-07');
    rerender(<Calendar {...BASE} value="2026-03-20" />);
    expect(tabStopIso()).toBe('2026-03-20');
    rerender(<Calendar {...BASE} value="2026-08-14" />);
    expect(heading()).toHaveTextContent('August 2026');
    expect(tabStopIso()).toBe('2026-08-14');
  });

  it('with the focus in the grid, the focus moves to the new value', () => {
    const { rerender } = render(<Calendar {...BASE} value="2026-03-05" />);
    act(() => day('Thursday, March 5, 2026').focus());
    press('ArrowDown');
    rerender(<Calendar {...BASE} value="2026-03-25" />);
    expect(document.activeElement).toHaveAttribute('data-iso', '2026-03-25');
  });
});

describe('Calendar: becoming disabled with the focus inside', () => {
  it.each(['a day', 'a month button'])('focus on %s moves to the container, which is out of the tab order', (where) => {
    const { rerender, container } = render(<Calendar {...BASE} aria-label="Due" />);
    const target = where === 'a day' ? day('Tuesday, March 10, 2026') : screen.getByRole('button', { name: 'Next month' });
    act(() => target.focus());
    rerender(<Calendar {...BASE} aria-label="Due" disabled />);
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveFocus();
    expect(root).toHaveAttribute('tabindex', '-1');
    rerender(<Calendar {...BASE} aria-label="Due" />);
    expect(root).not.toHaveAttribute('tabindex');
  });

  it('focus elsewhere is not touched', () => {
    const { rerender } = render(
      <>
        <button type="button">outside</button>
        <Calendar {...BASE} aria-label="Due" />
      </>,
    );
    act(() => screen.getByRole('button', { name: 'outside' }).focus());
    rerender(
      <>
        <button type="button">outside</button>
        <Calendar {...BASE} aria-label="Due" disabled />
      </>,
    );
    expect(screen.getByRole('button', { name: 'outside' })).toHaveFocus();
  });
});

describe('Calendar: direction', () => {
  it('reads the computed direction once per locale, and at each navigation key', () => {
    const spy = vi.spyOn(window, 'getComputedStyle');
    const { rerender } = render(<Calendar {...BASE} />);
    const afterMount = spy.mock.calls.length;
    rerender(<Calendar {...BASE} value="2026-03-05" />);
    rerender(<Calendar {...BASE} value="2026-03-06" />);
    expect(spy.mock.calls.length).toBe(afterMount);
    rerender(<Calendar {...BASE} locale="de-DE" value="2026-03-06" />);
    expect(spy.mock.calls.length).toBe(afterMount + 1);
  });

  it('RTL picked up at key time: ArrowLeft moves forward', () => {
    // Inline on the root: jsdom does not inherit `direction` from an ancestor.
    const { rerender } = render(<Calendar {...BASE} value="2026-03-05" />);
    rerender(<Calendar {...BASE} value="2026-03-05" style={{ direction: 'rtl' }} />);
    act(() => day('Thursday, March 5, 2026').focus());
    press('ArrowLeft');
    expect(document.activeElement).toHaveAttribute('data-iso', '2026-03-06');
  });
});

describe('Calendar: disabled and readOnly', () => {
  it('disabled: no tab stop, buttons disabled, clicks and keys do nothing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} disabled value="2026-03-05" onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    expect(grid()).toHaveAttribute('aria-disabled', 'true');
    expect(grid().querySelectorAll('[tabindex]')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next month' })).toBeDisabled();
    await user.click(day('Friday, March 20, 2026'));
    fireEvent.keyDown(day('Thursday, March 5, 2026'), { key: 'Enter' });
    fireEvent.keyDown(day('Thursday, March 5, 2026'), { key: 'PageDown' });
    await user.tab();
    expect(document.body).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onMonthChange).not.toHaveBeenCalled();
  });

  it('readOnly: navigable (tab stop, arrows, months) but nothing is selected', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    render(<Calendar {...BASE} readOnly value="2026-03-05" onValueChange={onValueChange} onMonthChange={onMonthChange} />);
    expect(grid()).toHaveAttribute('aria-readonly', 'true');
    expect(tabStopIso()).toBe('2026-03-05');
    act(() => day('Thursday, March 5, 2026').focus());
    press('ArrowRight');
    press('Enter');
    press(' ');
    await user.click(day('Friday, March 20, 2026'));
    expect(onValueChange).not.toHaveBeenCalled();
    expect(day('Thursday, March 5, 2026')).toHaveAttribute('aria-selected', 'true');
    await user.click(screen.getByRole('button', { name: 'Next month' }));
    expect(onMonthChange).toHaveBeenCalledWith('2026-04');
  });
});

describe('Calendar: inside a Field', () => {
  it('group named and described by the Field; data-rop-name on the tab-stop day', () => {
    render(
      <Field label="Due date" name="dueDate" help="Business days only." error="Pick a date.">
        <Calendar {...BASE} />
      </Field>,
    );
    const group = screen.getByRole('group', { name: 'Due date' });
    // #729: the Field's messages in the order shown: the help, then the error.
    expect(group).toHaveAccessibleDescription('Business days only. Pick a date.');
    expect(group.id).not.toBe('');
    expect(group).toHaveAttribute('data-invalid', 'true');
    expect(group).not.toHaveAttribute('aria-invalid');
    expect(group).not.toHaveAttribute('aria-required');
    const named = document.querySelectorAll('[data-rop-name="dueDate"]');
    expect(named).toHaveLength(1);
    expect(named[0]).toHaveAttribute('tabindex', '0');
  });

  it.each(['forced', 'locked'] as const)('%s: read-only grid, nothing selectable, still focusable', async (state) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Field label="Due date" state={state} stateReason="Set by the contract.">
        <Calendar {...BASE} defaultValue="2026-03-05" onValueChange={onValueChange} />
      </Field>,
    );
    expect(grid()).toHaveAttribute('aria-readonly', 'true');
    expect(screen.getByRole('group', { name: 'Due date' })).toHaveAccessibleDescription(/Set by the contract/);
    await user.click(day('Friday, March 20, 2026'));
    press('Enter');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(tabStops()).toHaveLength(1);
  });

  it('a disabled Field disables the calendar', () => {
    render(
      <Field label="Due date" state="disabled">
        <Calendar {...BASE} />
      </Field>,
    );
    expect(grid()).toHaveAttribute('aria-disabled', 'true');
    expect(grid().querySelectorAll('[tabindex]')).toHaveLength(0);
  });
});

describe('Calendar: the frame and today when disabled (#876)', () => {
  const frame = () => screen.getByRole('group', { name: 'Due date' });

  it('invalid and enabled: the frame is in the error colour', () => {
    render(
      <Field label="Due date" error="Pick a date.">
        <Calendar {...BASE} />
      </Field>,
    );
    expect(frame()).toHaveAttribute('data-invalid', 'true');
    expect(frame().className).toContain('border-rop-error');
  });

  it('invalid and disabled: the frame keeps the disabled grey, never the error colour', () => {
    render(
      <Field label="Due date" error="Pick a date.">
        <Calendar {...BASE} disabled />
      </Field>,
    );
    expect(frame()).toHaveAttribute('data-invalid', 'true');
    expect(grid()).toHaveAttribute('aria-disabled', 'true');
    expect(frame().className).toContain('border-rop-disabled-content');
    expect(frame().className).not.toContain('border-rop-error');
  });

  it("today, not selected: primary when enabled, the disabled grey when disabled", () => {
    const todaySpan = () => day('Tuesday, March 10, 2026').querySelector('span')!;
    render(<Calendar {...BASE} aria-label="Due" />);
    expect(todaySpan().className).toContain('border-rop-primary');
    expect(todaySpan().className).not.toContain('border-rop-disabled-content');
    cleanup();
    render(<Calendar {...BASE} aria-label="Due" disabled />);
    expect(todaySpan().className).toContain('border-rop-disabled-content');
    expect(todaySpan().className).not.toContain('border-rop-primary');
  });
});

describe('Calendar: focus while the month changes from outside', () => {
  function Demo() {
    const [month, setMonth] = useState('2026-01');
    return (
      <>
        <Calendar {...BASE} month={month} onMonthChange={setMonth} />
        <output data-testid="month">{month}</output>
        <button type="button" onClick={() => setMonth('2026-02')}>
          external
        </button>
      </>
    );
  }

  it('focus stays in the grid, on the same day of the new month or its last day', () => {
    render(<Demo />);
    act(() => day('Saturday, January 31, 2026').focus());
    // External change while the focus is in the grid (no click: that would move the focus).
    act(() => (screen.getByRole('button', { name: 'external' }) as HTMLButtonElement).click());
    expect(heading()).toHaveTextContent('February 2026');
    expect(document.activeElement).toHaveAttribute('data-iso', '2026-02-28');
    expect(tabStopIso()).toBe('2026-02-28');
  });

  it('keyboard navigation in a controlled month follows the parent', () => {
    render(<Demo />);
    act(() => day('Saturday, January 31, 2026').focus());
    press('ArrowRight');
    expect(screen.getByTestId('month')).toHaveTextContent('2026-02');
    expect(document.activeElement).toHaveAttribute('data-iso', '2026-02-01');
  });
});

describe('Calendar: DOM contract', () => {
  it('no non-DOM prop leaks to the DOM; className merged with cn; ref forwarded; rest props kept', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <Calendar
        ref={ref}
        {...BASE}
        value="2026-03-05"
        defaultMonth="2026-03"
        min="2026-01-01"
        max="2026-12-31"
        isDateDisabled={() => false}
        weekStartsOn={1}
        readOnly={false}
        disabled={false}
        labels={{ previousMonth: 'Prev' }}
        onValueChange={() => {}}
        onMonthChange={() => {}}
        className="p-6 custom"
        data-testid="cal"
        aria-label="Due"
      />,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(ref.current).toBe(root);
    expect(root).toHaveAttribute('data-testid', 'cal');
    expect(root.className).toContain('custom');
    expect(root.className).toContain('p-6');
    expect(root.className).not.toMatch(/(^|\s)p-3(\s|$)/);
    const attributes = Array.from(container.querySelectorAll('*')).flatMap((el) => Array.from(el.attributes).map((a) => a.name));
    for (const leaked of [
      'value',
      'defaultvalue',
      'month',
      'defaultmonth',
      'min',
      'max',
      'isdatedisabled',
      'today',
      'locale',
      'weekstartson',
      'readonly',
      'disabled',
      'labels',
      'onvaluechange',
      'onmonthchange',
    ]) {
      expect(attributes).not.toContain(leaked);
    }
  });
});

describe('Calendar: SSR', () => {
  it('renderToString + hydrateRoot with explicit locale and today: no hydration error', async () => {
    const element = <Calendar locale="it-IT" today="2026-03-10" defaultValue="2026-03-17" aria-label="Date" />;
    const html = renderToString(element);
    expect(html).toContain('marzo 2026');
    expect(html).toContain('aria-selected="true"');
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.append(host);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { hydrateRoot } = await import('react-dom/client');
    let root: ReturnType<typeof hydrateRoot> | undefined;
    act(() => {
      root = hydrateRoot(host, element, { onRecoverableError: (e) => console.error(e) });
    });
    expect(error).not.toHaveBeenCalled();
    expect(host.querySelector('[aria-selected="true"]')).toHaveAttribute('data-iso', '2026-03-17');
    act(() => root?.unmount());
    host.remove();
  });
});

describe('Calendar: time zones (no day shift)', () => {
  const ZONES = ['America/Sao_Paulo', 'Europe/Rome', 'Pacific/Kiritimati', 'America/Los_Angeles'];
  const MONTHS = ['2026-03', '2026-10', '2026-11', '2024-02', '2025-10'];
  const original = process.env.TZ;
  afterEach(() => {
    process.env.TZ = original;
  });

  for (const zone of ZONES) {
    it(`${zone}: every day of DST months selects exactly its own ISO string, none duplicated or missing`, () => {
      process.env.TZ = zone;
      for (const month of MONTHS) {
        const onValueChange = vi.fn();
        const { unmount } = render(<Calendar {...BASE} month={month} onValueChange={onValueChange} />);
        const cells = Array.from(grid().querySelectorAll<HTMLElement>('[data-iso]'));
        const isos = cells.map((c) => c.getAttribute('data-iso'));
        const [y, m] = month.split('-').map(Number) as [number, number];
        const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
        expect(isos).toEqual(Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`));
        cells.forEach((cell, i) => {
          expect(cell.textContent).toBe(String(i + 1));
          expect(cell.getAttribute('aria-label')).toContain(` ${i + 1}, ${y}`);
          fireEvent.click(cell);
          expect(onValueChange).toHaveBeenLastCalledWith(isos[i]);
        });
        unmount();
      }
      // Full-DOM integration: renders 5 months and clicks every cell (about 1s alone); wall time scales with CPU contention.
    }, 20_000);

    it(`${zone}: the default today is the local wall-clock date`, () => {
      process.env.TZ = zone;
      vi.useFakeTimers({ toFake: ['Date'] });
      // 2026-03-08 10:30 UTC, the morning of the US DST change: March 8 everywhere but Kiritimati (UTC+14, March 9).
      vi.setSystemTime(new Date(Date.UTC(2026, 2, 8, 10, 30)));
      const expected = { 'America/Sao_Paulo': '2026-03-08', 'Europe/Rome': '2026-03-08', 'Pacific/Kiritimati': '2026-03-09', 'America/Los_Angeles': '2026-03-08' }[zone];
      render(<Calendar locale="en-US" />);
      expect(grid().querySelector('[aria-current="date"]')).toHaveAttribute('data-iso', expected);
    });
  }

  it('America/Los_Angeles just before midnight UTC: today is still the local date', () => {
    process.env.TZ = 'America/Los_Angeles';
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.UTC(2026, 2, 9, 3, 0))); // 2026-03-08 20:00 PDT
    render(<Calendar locale="en-US" />);
    expect(grid().querySelector('[aria-current="date"]')).toHaveAttribute('data-iso', '2026-03-08');
  });
});

describe('Calendar: months, years and Today', () => {
  const click = async (name: string) => act(async () => screen.getByRole('button', { name }).click());
  const cell = (name: string) => screen.getByRole('gridcell', { name });
  const button = (name: string) => screen.getByRole('button', { name });

  function setup(props: Partial<CalendarProps> = {}) {
    const onValueChange = vi.fn();
    const onMonthChange = vi.fn();
    const all = { ...BASE, onValueChange, onMonthChange, ...props };
    const { rerender } = render(<Calendar {...all} />);
    return { onValueChange, onMonthChange, months: () => onMonthChange.mock.calls.map((c) => c[0]), update: (next: Partial<CalendarProps>) => rerender(<Calendar {...all} {...next} />) };
  }

  it('2026 to 1984 in four presses: same month, one onMonthChange, nothing selected, the focus back on the year', async () => {
    const { onValueChange, months } = setup();
    await click('Choose year, 2026');
    expect(cell('2026')).toHaveFocus();
    expect(cell('2026')).toHaveAttribute('aria-selected', 'true');
    expect(within(grid()).getAllByRole('row')).toHaveLength(6);
    expect(screen.getByText('2016 – 2039')).toHaveAttribute('aria-live', 'polite');
    await click('Previous years');
    await click('Previous years');
    expect(months()).toEqual([]);
    await act(async () => cell('1984').click());
    expect(heading()).toHaveTextContent('March 1984');
    expect(months()).toEqual(['1984-03']);
    expect(onValueChange).not.toHaveBeenCalled();
    act(() => button('Choose year, 1984').click());
    act(() => cell('1990').focus());
    press('Enter');
    expect(button('Choose year, 1990')).toHaveFocus();
  });

  it('a month: the focus goes to the visible one and back to the title; the same month reports nothing', async () => {
    const { months } = setup();
    await click('Choose month, March, Mar');
    expect(button('Choose month, March, Mar')).toHaveAttribute('aria-expanded', 'true');
    expect(cell('March 2026, Mar')).toHaveFocus();
    press('Enter');
    expect(button('Choose month, March, Mar')).toHaveFocus();
    expect(button('Choose month, March, Mar')).toHaveAttribute('aria-expanded', 'false');
    expect(months()).toEqual([]);
    await click('Choose month, March, Mar');
    press('End');
    press('ArrowDown');
    expect(cell('June 2026, Jun')).toHaveFocus();
    press('Enter', { repeat: true });
    expect(cell('June 2026, Jun')).toHaveFocus();
    press(' ');
    expect(months()).toEqual(['2026-06']);
    expect(button('Choose month, June, Jun')).toHaveFocus();
  });

  it('keys: one tab stop, arrows stop at the ends of the year, Page Up/Down and arrows turn the page of years', async () => {
    setup();
    await click('Choose month, March, Mar');
    press('ArrowUp');
    expect(cell('March 2026, Mar')).toHaveFocus();
    press('Home');
    press('ArrowLeft');
    expect(cell('January 2026, Jan')).toHaveFocus();
    expect(tabStops()).toHaveLength(1);
    // The focus leaves without a choice: the tab stop is the month shown again.
    act(() => button('Next year').focus());
    expect(tabStops()).toEqual([cell('March 2026, Mar')]);
    // From the months to the years.
    await click('Choose year, 2026');
    press('PageDown');
    expect(cell('2050')).toHaveFocus();
    expect(screen.getByText('2040 – 2063')).toBeInTheDocument();
    press('PageUp');
    press('PageUp');
    expect(cell('2002')).toHaveFocus();
    press('End');
    expect(cell('2003')).toHaveFocus();
    for (let i = 0; i < 4; i++) press('ArrowDown');
    expect(cell('2019')).toHaveFocus();
    press('ArrowUp');
    expect(cell('2015')).toHaveFocus();
    press('ArrowDown', { ctrlKey: true });
    expect(cell('2015')).toHaveFocus();
    expect(grid().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  });

  it('RTL: ArrowLeft moves forward in the panels', async () => {
    setup({ style: { direction: 'rtl' } });
    await click('Choose month, March, Mar');
    press('ArrowLeft');
    expect(cell('April 2026, Apr')).toHaveFocus();
  });

  it('limits: outside is disabled and chooses nothing; a limit year goes to its nearest month', async () => {
    const { months } = setup({ min: '2025-09-10', max: '2026-06-20' });
    await click('Choose month, March, Mar');
    expect(cell('July 2026, Jul')).toHaveAttribute('aria-disabled', 'true');
    expect(cell('June 2026, Jun')).not.toHaveAttribute('aria-disabled');
    await act(async () => cell('July 2026, Jul').click());
    expect(cell('July 2026, Jul')).toBeInTheDocument();
    await click('Choose year, 2026');
    expect(cell('2024')).toHaveAttribute('aria-disabled', 'true');
    expect(cell('2027')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Previous years')).toBeDisabled();
    press('PageUp');
    expect(cell('2026')).toHaveFocus();
    await act(async () => cell('2025').click());
    expect(months()).toEqual(['2025-09']);
  });

  it('the previous year goes to the nearest allowed month; disabled by its own press, it gives the focus to the next year', async () => {
    const user = userEvent.setup();
    const { months } = setup({ min: '2025-09-10' });
    await user.click(button('Previous year'));
    expect(months()).toEqual(['2025-09']);
    expect(button('Previous year')).toBeDisabled();
    expect(button('Next year')).toHaveFocus();
  });

  it('both opposite buttons disabled under the focus: it goes to the year', () => {
    const { update } = setup();
    act(() => button('Next month').focus());
    update({ min: '2026-03-01', max: '2026-03-31' });
    expect(button('Choose year, 2026')).toHaveFocus();
    act(() => button('Today').focus());
    update({ min: '2026-03-20', max: '2026-03-31' });
    expect(button('Choose year, 2026')).toHaveFocus();
  });

  it('Escape goes back to the days, from the panel or from what is around it, never from elsewhere', async () => {
    const outer = vi.fn();
    document.addEventListener('keydown', outer, true);
    try {
      render(<input aria-label="elsewhere" />);
      setup();
      await click('Choose year, 2026');
      act(() => screen.getByRole('textbox').focus());
      press('Escape');
      expect(outer.mock.lastCall![0].defaultPrevented).toBe(false);
      expect(cell('2026')).toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(outer.mock.lastCall![0].defaultPrevented).toBe(true);
      expect(day('Tuesday, March 10, 2026')).toBeInTheDocument();
      // The focus was elsewhere: it stays there.
      expect(screen.getByRole('textbox')).toHaveFocus();
      await click('Choose year, 2026');
      // Taken by something else before (a hint over the calendar).
      const taken = (event: Event) => event.preventDefault();
      window.addEventListener('keydown', taken, { capture: true, once: true });
      await click('Choose year, 2026');
      await click('Choose year, 2026');
      press('Escape');
      expect(cell('2026')).toHaveFocus();
      press('Escape');
      expect(button('Choose year, 2026')).toHaveFocus();
      press('Escape');
      expect(outer.mock.lastCall![0].defaultPrevented).toBe(false);
    } finally {
      document.removeEventListener('keydown', outer, true);
    }
  });

  it('a calendar in a Dialog: Escape in the years leaves the Dialog open', async () => {
    render(
      <Dialog defaultOpen>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Edit</DialogTitle>
          <Calendar {...BASE} />
        </DialogContent>
      </Dialog>,
    );
    await click('Choose year, 2026');
    press('Escape');
    expect(button('Choose year, 2026')).toHaveFocus();
    expect(screen.getByRole('dialog', { name: 'Edit' })).toBeInTheDocument();
    press('Escape');
    expect(screen.queryByRole('dialog', { name: 'Edit' })).toBeNull();
  });

  it('a value from outside with the years open: its days, no callback, the focus on the title', async () => {
    const { onValueChange, months, update } = setup({ value: null });
    await click('Choose year, 2026');
    update({ value: '2030-07-14' });
    expect(day('Sunday, July 14, 2030')).toHaveAttribute('aria-selected', 'true');
    expect(button('Choose year, 2030')).toHaveFocus();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(months()).toEqual([]);
  });

  it('Today selects today and shows its month; already selected, it only shows it', async () => {
    const { onValueChange, months } = setup({ defaultMonth: '1984-05' });
    await click('Choose year, 1984');
    await click('Today');
    expect(day('Tuesday, March 10, 2026')).toHaveAttribute('aria-selected', 'true');
    expect(button('Today')).toHaveFocus();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('2026-03-10');
    expect(months()).toEqual(['2026-03']);
    await click('Next month');
    await click('Today');
    expect(heading()).toHaveTextContent('March 2026');
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Partial<CalendarProps>]>([
    ['before min', { min: '2026-03-11' }],
    ['after max', { max: '2026-03-09' }],
    ['refused by isDateDisabled', { isDateDisabled: (d) => d === '2026-03-10' }],
    ['read-only', { readOnly: true }],
    ['disabled', { disabled: true }],
  ])('Today is disabled: %s', (_, props) => {
    setup(props);
    expect(button('Today')).toBeDisabled();
  });

  it('read-only still moves between months and years; disabled closes the panel, the focus stays in the calendar', async () => {
    const { months, update } = setup({ readOnly: true });
    await click('Choose year, 2026');
    await act(async () => cell('2020').click());
    expect(months()).toEqual(['2020-03']);
    await click('Choose year, 2020');
    update({ readOnly: false, disabled: true });
    expect(grid()).toHaveAccessibleName('March 2020');
    expect(document.activeElement).toHaveAttribute('aria-disabled', 'true');
    for (const b of screen.getAllByRole('button')) expect(b).toBeDisabled();
  });

  it('the first and the last years: no year 0 nor 10000', async () => {
    setup({ defaultMonth: '0005-05' });
    await click('Choose year, 0005');
    expect(within(grid()).getAllByRole('gridcell')[0]).toBeEmptyDOMElement();
    expect(screen.getByText('0001 – 0023')).toBeInTheDocument();
    expect(button('Previous years')).toBeDisabled();
    cleanup();
    setup({ defaultMonth: '9990-05' });
    await click('Choose year, 9990');
    expect(screen.getByText('9984 – 9999')).toBeInTheDocument();
    expect(button('Next years')).toBeDisabled();
    cleanup();
    // A page back from the year 24 there is no year 0: the first one.
    setup({ defaultMonth: '0024-05' });
    await click('Choose year, 0024');
    press('PageUp');
    expect(cell('0001')).toHaveFocus();
    cleanup();
    setup({ defaultMonth: '9983-05' });
    await click('Choose year, 9983');
    press('PageDown');
    expect(cell('9999')).toHaveFocus();
  });

  it('no allowed page that way: the focus stays on the year it is on', async () => {
    setup({ max: '2028-12-31' });
    await click('Choose year, 2026');
    press('ArrowRight');
    press('PageDown');
    expect(cell('2027')).toHaveFocus();
  });

  it('a panel closed by a value from outside takes no focus from elsewhere', async () => {
    const { update } = setup({ value: '2026-03-05' });
    await click('Choose year, 2026');
    act(() => button('Previous years').focus());
    // Even for a moment: React puts the focus back after a commit, but the focus events have gone out.
    const passing = vi.fn();
    button('Choose year, 2026').addEventListener('focus', passing);
    update({ value: '2024-07-05' });
    expect(grid()).toHaveAccessibleName('July 2024');
    expect(passing).not.toHaveBeenCalled();
    expect(button('Previous year')).toHaveFocus();
  });

  it('the short month shown is in the name once: "May" only, and "Mar" is not taken for a word of "March"', async () => {
    setup({ defaultMonth: '2026-05' });
    await click('Choose month, May');
    expect(cell('May 2026')).toHaveFocus();
    expect(cell('March 2026, Mar')).toBeInTheDocument();
  });

  // jsdom has no layout: the width of a month's cell and of its text are given.
  describe('a month name wider than its cell', () => {
    const widths = (cell: number, text: (month: string) => number) => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        return { width: this.matches('[data-value]') ? cell : 0 } as DOMRect;
      });
      Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
        configurable: true,
        value(this: Range) {
          return { width: text(this.startContainer.textContent!) };
        },
      });
    };
    afterEach(() => {
      vi.restoreAllMocks();
      delete (Range.prototype as Partial<Range>).getBoundingClientRect;
    });
    const rows = () => within(grid()).getAllByRole('row').map((row) => within(row).getAllByRole('gridcell').length);

    it('one is enough for 2 columns: the focus stays on the current month, and the arrows step by 2', async () => {
      widths(93, (month) => (month === 'Aug' ? 92 : 40));
      setup();
      await click('Choose month, March, Mar');
      expect(rows()).toEqual([2, 2, 2, 2, 2, 2]);
      expect(cell('March 2026, Mar')).toHaveFocus();
      press('ArrowDown');
      expect(cell('May 2026')).toHaveFocus();
      press('ArrowUp');
      expect(cell('March 2026, Mar')).toHaveFocus();
    });

    it('with 1px on each side there are 3 columns, and the arrows step by 3', async () => {
      widths(93, () => 91);
      setup();
      await click('Choose month, March, Mar');
      expect(rows()).toEqual([3, 3, 3, 3]);
      press('ArrowDown');
      expect(cell('June 2026, Jun')).toHaveFocus();
    });

    it('the years keep their 4 columns', async () => {
      widths(70, () => 90);
      setup();
      await click('Choose year, 2026');
      expect(rows()).toEqual([4, 4, 4, 4, 4, 4]);
    });
  });

  it('the year comes first where the locale writes it first', () => {
    setup({ locale: 'ja-JP' });
    const names = screen.getAllByRole('button').map((b) => b.textContent);
    expect(names.slice(2, 4)).toEqual(['2026年', '3月']);
  });

  const dayCell = '[data-iso="2026-05-14"]';
  const mouse = (el: Element, detail: number) => {
    const taken = !fireEvent.mouseDown(el, { detail });
    fireEvent.click(el, { detail });
    return taken;
  };

  it('a double click on a month: its second click, on a day, neither selects nor takes the focus; the next click does', async () => {
    const { onValueChange } = setup();
    await click('Choose month, March, Mar');
    mouse(cell('May 2026'), 1);
    const target = document.querySelector(dayCell)!;
    expect(mouse(target, 2)).toBe(true);
    // A third click of the same series is still the same gesture.
    expect(mouse(target, 3)).toBe(true);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(mouse(target, 1)).toBe(false);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('2026-05-14');
    // That click ended it: a double click between days is not taken for a choice.
    expect(mouse(day('Friday, May 15, 2026'), 2)).toBe(false);
    expect(onValueChange).toHaveBeenLastCalledWith('2026-05-15');
  });

  // A click as a pointer of that type makes it: `pointerdown`, then `click` at a time and a place.
  const at = (el: Element, timeStamp: number, pointerType: string, detail = 1, [clientX, clientY] = [100, 100]) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, detail, clientX, clientY });
    Object.defineProperty(event, 'timeStamp', { value: timeStamp });
    const down = new MouseEvent('pointerdown', { bubbles: true });
    Object.defineProperty(down, 'pointerType', { value: pointerType });
    fireEvent(el, down);
    fireEvent(el, event);
  };

  it.each(['touch', 'pen'])('two taps of a %s: the second one within 500 ms of the choice selects nothing, a later one does; a mouse is not timed', async (type) => {
    const { onValueChange } = setup();
    await click('Choose month, March, Mar');
    at(cell('May 2026'), 1000, type);
    at(document.querySelector(dayCell)!, 1499, type);
    expect(onValueChange).not.toHaveBeenCalled();
    at(document.querySelector(dayCell)!, 1500, type);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('2026-05-14');
    // A click made by a script or an assistive technology (`detail` 0, or no coordinates) is never the end of a double tap.
    await click('Choose month, May');
    at(cell('May 2026'), 1600, type);
    at(day('Friday, May 15, 2026'), 1700, type, 0);
    expect(onValueChange).toHaveBeenLastCalledWith('2026-05-15');
    await click('Choose month, May');
    at(cell('May 2026'), 1800, type, 1, [10, 10]);
    at(day('Saturday, May 16, 2026'), 1900, type, 1, [0, 0]);
    expect(onValueChange).toHaveBeenLastCalledWith('2026-05-16');
    // One coordinate at 0 is a place like any other: at the edge of the page.
    await click('Choose month, May');
    at(cell('May 2026'), 1920, type, 1, [10, 10]);
    at(day('Sunday, May 17, 2026'), 1940, type, 1, [0, 10]);
    at(day('Sunday, May 17, 2026'), 1960, type, 1, [10, 0]);
    expect(onValueChange).toHaveBeenLastCalledWith('2026-05-16');
    await click('Choose month, May');
    at(cell('June 2026, Jun'), 2000, 'mouse');
    at(day('Thursday, June 11, 2026'), 2100, 'mouse');
    expect(onValueChange).toHaveBeenLastCalledWith('2026-06-11');
  });

  it.each([
    [124, 100, false],
    [76, 100, false],
    [100, 124, false],
    [100, 76, false],
    [124, 124, false],
    [125, 100, true],
    [75, 100, true],
    [100, 125, true],
    [100, 75, true],
  ])('a tap at once after the choice at 100,100, at %i,%i: a day is selected: %s', async (x, y, selects) => {
    const { onValueChange } = setup();
    await click('Choose month, March, Mar');
    at(cell('May 2026'), 1000, 'touch');
    at(document.querySelector(dayCell)!, 1100, 'touch', 1, [x, y]);
    expect(onValueChange.mock.calls).toEqual(selects ? [['2026-05-14']] : []);
  });

  it('a choice followed at once by a click on another day (as in a test) selects it; so does a key', async () => {
    const user = userEvent.setup();
    const { onValueChange } = setup();
    await user.click(button('Choose year, 2026'));
    await user.click(cell('2027'));
    await user.click(day('Friday, March 12, 2027'));
    expect(onValueChange).toHaveBeenLastCalledWith('2027-03-12');
    await user.click(button('Choose year, 2027'));
    await user.click(cell('2028'));
    act(() => day('Sunday, March 12, 2028').focus());
    press('Enter');
    expect(onValueChange).toHaveBeenLastCalledWith('2028-03-12');
  });

  it('a month chosen with a key: a double click on a day afterwards is not taken for it', async () => {
    const { onValueChange } = setup();
    await click('Choose month, March, Mar');
    mouse(cell('May 2026'), 1);
    await click('Choose month, May');
    press('Enter');
    mouse(document.querySelector(dayCell)!, 2);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith('2026-05-14');
  });

  it('the key that chose, still held down, does not open the title again; a new press does', async () => {
    setup();
    await click('Choose month, March, Mar');
    press('Enter');
    const month = button('Choose month, March, Mar');
    expect(month).toHaveFocus();
    // `false`: prevented, so the browser does not click the button.
    expect(fireEvent.keyDown(month, { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(month, { key: ' ', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(month, { key: 'Tab', repeat: true })).toBe(true);
    expect(fireEvent.keyDown(month, { key: 'Enter' })).toBe(true);
    expect(fireEvent.keyDown(month, { key: ' ' })).toBe(true);
  });

  // Calendars whose year starts in another month than January, and two that are not.
  describe.each(['fa-IR', 'ps-AF', 'ckb-IR', 'en-u-ca-islamic', 'th-TH', 'en-US'])('%s', (locale) => {
    const TITLE = { chooseMonth: () => 'choose the month', chooseYear: (y: string) => `year ${y}` };
    const titleYear = () => button(screen.getByRole('button', { name: /^year / }).getAttribute('aria-label')!);
    const shownYear = () => titleYear().textContent;
    const cells = () => within(grid()).getAllByRole('gridcell');
    const current = () => cells().find((c) => c.getAttribute('aria-selected') === 'true')!;

    it.each(['2026-01', '2026-03', '2026-09'])('%s: a year cell says the year the title then shows, the current one the title', async (month) => {
      const { months } = setup({ locale, defaultMonth: month, labels: TITLE });
      for (const step of [1, -2, 5]) {
        act(() => titleYear().click());
        expect(current().textContent).toBe(shownYear());
        const target = cells()[cells().indexOf(current()) + step]!;
        const said = target.textContent;
        act(() => target.click());
        expect(shownYear()).toBe(said);
      }
      expect(months()).toEqual([`2027-${month.slice(5)}`, `2025-${month.slice(5)}`, `2030-${month.slice(5)}`]);
    });

    it.each(['2026-01', '2026-03', '2026-09'])('%s: a month of another year than the title says it, the others do not', async (month) => {
      setup({ locale, defaultMonth: month, labels: TITLE });
      // Read by selector, not by role: a role query walks the whole calendar, and there are 36 of them in a case.
      const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;
      const year = () => find('button[id$="-years"]').textContent!;
      for (let i = 0; i < 12; i++) {
        const before = year();
        act(() => find('button[id$="-months"]').click());
        const target = document.querySelectorAll<HTMLElement>('[data-value]')[i]!;
        const [said, name] = [target.textContent!, target.getAttribute('aria-label')!];
        expect(name).toContain(said);
        act(() => target.click());
        const after = year();
        expect(said.split(' ').includes(after)).toBe(after !== before);
        cleanup();
        setup({ locale, defaultMonth: month, labels: TITLE });
      }
    });
  });

  it('a Persian year moved by a limit says the year of the month it reaches; one outside the limits its own', async () => {
    // January 2027 is in 1405, but only from May 2027 (1406) on is allowed; the title is January 2028 (1406).
    setup({ locale: 'fa-IR-u-nu-latn', defaultMonth: '2028-01', min: '2027-05-10', labels: { chooseYear: (y) => `year ${y}` } });
    await click('year 1406');
    const said = (iso: number) => document.querySelector(`[data-value="${iso}"]`)!;
    expect(said(2028)).toHaveTextContent('1406');
    expect(said(2027)).toHaveTextContent('1406');
    expect(said(2026)).toHaveTextContent('1404');
    act(() => (said(2027) as HTMLElement).click());
    expect(button('year 1406')).toHaveFocus();
    cleanup();
    // The visible month is itself outside: the current cell still says what the title says.
    setup({ locale: 'fa-IR-u-nu-latn', defaultMonth: '2027-01', min: '2027-05-10', labels: { chooseYear: (y) => `year ${y}` } });
    await click('year 1405');
    expect(said(2027)).toHaveTextContent('1405');
  });

  it.each([
    ['fa-IR-u-nu-latn', /^1405 \p{L}+$/u],
    ['en-u-ca-islamic', /^\p{L}.* 1448$/u],
  ])('%s: a month with its year, in the order of the title', async (locale, text) => {
    setup({ locale, defaultMonth: '2026-01', labels: { chooseMonth: () => 'choose the month' } });
    act(() => screen.getByRole('button', { name: /^choose the month/ }).click());
    expect(within(grid()).getAllByRole('gridcell')[8]!.textContent).toMatch(text);
  });

  it('years turned with the double arrow, then Escape: opened again, they show the current year', async () => {
    setup();
    await click('Choose year, 2026');
    await click('Previous years');
    await click('Previous years');
    expect(screen.getByText('1968 – 1991')).toBeInTheDocument();
    press('Escape');
    await click('Choose year, 2026');
    expect(cell('2026')).toHaveFocus();
  });

  it('a controlled month that changes from outside with the years open: the page and the focus follow the new year', async () => {
    const { months, update } = setup({ month: '2026-03' });
    await click('Choose year, 2026');
    update({ month: '1984-03' });
    expect(cell('1984')).toHaveFocus();
    expect(cell('1984')).toHaveAttribute('aria-selected', 'true');
    expect(months()).toEqual([]);
    // Another month of the same year leaves the page the user turned to.
    await click('Next years');
    update({ month: '1984-07' });
    expect(screen.getByText('1992 – 2015')).toBeInTheDocument();
  });

  it('the first and the last year: an arrow past them leaves the focus where it is', async () => {
    setup({ defaultMonth: '0005-05' });
    await click('Choose year, 0005');
    press('ArrowUp');
    expect(cell('0001')).toHaveFocus();
    press('ArrowLeft');
    expect(cell('0001')).toHaveFocus();
    cleanup();
    setup({ defaultMonth: '9998-05' });
    await click('Choose year, 9998');
    press('ArrowRight');
    press('ArrowRight');
    expect(cell('9999')).toHaveFocus();
  });

  it('December is reached with the arrows', async () => {
    setup({ defaultMonth: '2026-11' });
    await click('Choose month, November, Nov');
    press('ArrowRight');
    expect(cell('December 2026, Dec')).toHaveFocus();
    press('ArrowRight');
    expect(cell('December 2026, Dec')).toHaveFocus();
  });

  it('Today, already selected: the days come back from the years, and the tab stop is today again', async () => {
    setup({ defaultValue: '2026-03-10' });
    await click('Choose year, 2026');
    await click('Today');
    expect(grid()).toHaveAccessibleName('March 2026');
    expect(tabStopIso()).toBe('2026-03-10');
    act(() => day('Tuesday, March 10, 2026').focus());
    press('ArrowRight');
    expect(tabStopIso()).toBe('2026-03-11');
    await click('Today');
    expect(tabStopIso()).toBe('2026-03-10');
  });

  it('a visible month outside the limits: the months between it and the limit are disabled too', async () => {
    setup({ defaultMonth: '2026-10', max: '2026-06-20' });
    await click('Choose month, October, Oct');
    expect(within(grid()).getAllByRole('gridcell').map((c) => c.getAttribute('aria-disabled'))).toEqual([...Array(6).fill(null), ...Array(6).fill('true')]);
    cleanup();
    setup({ defaultMonth: '2030-07', max: '2026-06-20' });
    await click('Choose month, July, Jul');
    for (const c of within(grid()).getAllByRole('gridcell')) expect(c).toHaveAttribute('aria-disabled', 'true');
  });

  it('inside a Field, the name used to focus an invalid field is on the tab stop of what is shown', async () => {
    render(
      <Field label="Due date" name="dueDate">
        <Calendar {...BASE} />
      </Field>,
    );
    await click('Choose year, 2026');
    const named = document.querySelectorAll('[data-rop-name="dueDate"]');
    expect(named).toHaveLength(1);
    expect(named[0]).toBe(cell('2026'));
  });
});
