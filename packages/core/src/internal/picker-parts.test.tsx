import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickerActions, PickerEmpty, PickerGroup, PickerLoading, PickerOption, PickerSearch } from './picker-parts';

afterEach(cleanup);

/** Whether the press leaves the focus where it is. */
const keepsFocus = (el: HTMLElement) => {
  const event = createEvent.mouseDown(el);
  fireEvent(el, event);
  return event.defaultPrevented;
};

describe('PickerSearch', () => {
  function Search({ start = '', onValue }: { start?: string; onValue?: (value: string) => void }) {
    const [value, setValue] = useState(start);
    return (
      <PickerSearch
        value={value}
        onValueChange={(next) => {
          onValue?.(next);
          setValue(next);
        }}
      />
    );
  }

  it('its button is there only with a text: it empties it and the focus is in the search, with no scroll', () => {
    const onValue = vi.fn();
    render(<Search onValue={onValue} />);
    const input = screen.getByRole('searchbox', { name: 'Search' });
    expect(input).toHaveAttribute('placeholder', 'Search');
    expect(screen.queryByRole('button')).toBeNull();
    fireEvent.change(input, { target: { value: 'mi' } });
    const clear = screen.getByRole('button', { name: 'Clear search' });
    expect(keepsFocus(clear)).toBe(true);
    const focus = vi.spyOn(input, 'focus');
    fireEvent.click(clear);
    expect(onValue.mock.calls).toEqual([['mi'], ['']]);
    expect(input).toHaveFocus();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives its input to the ref, and its names can be translated', () => {
    const ref = createRef<HTMLInputElement>();
    render(<PickerSearch ref={ref} value="a" onValueChange={() => undefined} label="Cerca" clearLabel="Svuota" />);
    expect(ref.current).toBe(screen.getByRole('searchbox', { name: 'Cerca' }));
    expect(screen.getByRole('button', { name: 'Svuota' })).toBeInTheDocument();
  });

  it('what the control gives reaches the input: its keys, the row they are on; not its type', () => {
    const onKeyDown = vi.fn();
    render(<PickerSearch value="" onValueChange={() => undefined} onKeyDown={onKeyDown} aria-activedescendant="row-1" {...{ type: 'text' }} />);
    const input = screen.getByRole('searchbox');
    expect(input).toHaveAttribute('aria-activedescendant', 'row-1');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});

describe('PickerOption', () => {
  const option = () => screen.getByRole('option');

  it('chosen or not, one or more: the state, and the mark that goes with it', () => {
    const { rerender } = render(<PickerOption label="Milan" selected={false} />);
    expect(option()).toHaveAttribute('aria-selected', 'false');
    expect(option().querySelector('svg')).toHaveClass('invisible');
    rerender(<PickerOption label="Milan" selected />);
    expect(option()).toHaveAttribute('aria-selected', 'true');
    expect(option().querySelector('svg')).not.toHaveClass('invisible');
    rerender(<PickerOption label="Milan" selected={false} multiple />);
    expect(option().querySelectorAll('svg')).toHaveLength(1);
    expect(option().querySelector('path')).toBeNull();
    rerender(<PickerOption label="Milan" selected multiple />);
    expect(option().querySelectorAll('path')).toHaveLength(1);
  });

  it('one that cannot be chosen says so; the name is the label once, and the second line', () => {
    const { rerender } = render(<PickerOption label="Milan" selected={false} />);
    expect(option()).toHaveAccessibleName('Milan');
    for (const name of ['aria-disabled', 'data-disabled', 'data-two-lines']) expect(option()).not.toHaveAttribute(name);
    rerender(<PickerOption label="Milan" description="Not available" selected={false} disabled />);
    expect(option()).toHaveAttribute('aria-disabled', 'true');
    for (const name of ['data-disabled', 'data-two-lines']) expect(option()).toHaveAttribute(name);
    expect(option()).toHaveTextContent(/^MilanNot available$/);
  });

  it('a group is named by its title', () => {
    render(
      <PickerGroup label="Italy">
        <PickerOption label="Milan" selected={false} />
      </PickerGroup>,
    );
    expect(screen.getByRole('group', { name: 'Italy' })).toContainElement(option());
  });
});

describe('PickerActions', () => {
  it('of one value: "Clear" alone, always available', () => {
    const onClear = vi.fn();
    render(<PickerActions count={0} onClear={onClear} />);
    const clear = screen.getByRole('button');
    expect(clear).toHaveTextContent('Clear');
    expect(clear).toBeEnabled();
    expect(keepsFocus(clear)).toBe(true);
    act(() => clear.focus());
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(clear).toHaveFocus();
  });

  it('of more values: "Done" counts them, "Clear" is disabled with none', () => {
    const onDone = vi.fn();
    const { rerender } = render(<PickerActions count={2} onClear={() => undefined} onDone={onDone} />);
    expect(screen.getByRole('button', { name: 'Clear' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Done (2)' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    rerender(<PickerActions count={0} onClear={() => undefined} onDone={onDone} />);
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
  });

  it('"Clear" gives the focus it has to "Done" before it is disabled, and takes none', () => {
    const { rerender } = render(<PickerActions count={2} onClear={() => undefined} onDone={() => undefined} />);
    const [clear, done] = screen.getAllByRole('button');
    fireEvent.click(clear!);
    expect(document.body).toHaveFocus();
    act(() => clear!.focus());
    fireEvent.click(clear!);
    expect(done).toHaveFocus();
    rerender(<PickerActions count={0} onClear={() => undefined} onDone={() => undefined} />);
    expect(done).toHaveFocus();
  });
});

describe('without rows', () => {
  it('"Clear search" gives the focus to the search of its panel, with no scroll, and empties it', () => {
    const onClear = vi.fn();
    render(
      <>
        <input type="search" aria-label="Of the page" />
        <div role="dialog" aria-label="City">
          <input type="search" aria-label="Search" />
          <PickerEmpty title="No results" help="Check the spelling" onClear={onClear} />
        </div>
      </>,
    );
    const search = screen.getByRole('searchbox', { name: 'Search' });
    const focus = vi.spyOn(search, 'focus');
    const clear = screen.getByRole('button', { name: 'Clear search' });
    expect(keepsFocus(clear)).toBe(true);
    fireEvent.click(clear);
    expect(search).toHaveFocus();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('with nothing to clear there is no button, and no empty help', () => {
    const { container } = render(<PickerEmpty title="No results" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(container.querySelectorAll('p')).toHaveLength(1);
  });

  it('eight rows while it loads, none for a screen reader', () => {
    const { container } = render(<PickerLoading twoLines />);
    const rows = [...container.children];
    expect(rows).toHaveLength(8);
    for (const row of rows) expect([row.getAttribute('aria-hidden'), row.hasAttribute('data-two-lines')]).toEqual(['true', true]);
  });
});
