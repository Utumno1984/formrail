import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ROW_PITCH_EXTRA_PX } from '../list-report-table-styles';
import { MORE_ROOM } from './MoreTags';
import { tagsCell, type TagsCellOptions } from './tags-cell';

interface Row {
  tags: unknown;
}

const cell = (options: Partial<TagsCellOptions<Row>> = {}) => tagsCell<Row>({ value: (row) => row.tags as string[], ...options });
const show = (node: ReactNode) => render(<>{node}</>).container;
const shownTags = (container: HTMLElement) => [...container.querySelectorAll('[dir="auto"]')].map((tag) => tag.textContent);
const warnings = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);
const tooltip = () => screen.queryByRole('tooltip');

afterEach(() => vi.restoreAllMocks());

describe('tagsCell', () => {
  it('overflow count and name', () => {
    const container = show(cell()({ tags: ['a', 'b', 'c', 'd', 'e'] }));
    expect(shownTags(container)).toEqual(['a', 'b']);
    const more = screen.getByRole('button', { name: '3 more: c, d, e' });
    expect(more.textContent).toBe('+3');
    expect(more.getAttribute('type')).toBe('button');
    const three = show(cell({ max: 3 })({ tags: ['a', 'b', 'c', 'd'] }));
    expect(shownTags(three)).toEqual(['a', 'b', 'c']);
    expect(three.querySelector('button')!.textContent).toBe('+1');
  });

  it('edges of max', () => {
    const tags = ['a', 'b', 'c'];
    // Exactly `max`: no button. One more: "+1".
    expect(show(cell({ max: 3 })({ tags })).querySelector('button')).toBeNull();
    expect(show(cell({ max: 1 })({ tags })).querySelector('button')!.textContent).toBe('+2');
    for (const max of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '3' as never, null as never]) {
      const warn = warnings();
      const render1 = cell({ max });
      expect(shownTags(show(render1({ tags })))).toEqual(['a', 'b']);
      show(render1({ tags }));
      expect(warn, String(max)).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain('tagsCell: `max` must be a whole number');
      warn.mockRestore();
    }
  });

  it('only the cell with the "+N" takes the room of its hit area', () => {
    const room = (tags: string[]) => show(cell()({ tags })).firstElementChild!.className.includes('min-h-');
    expect(room(['a', 'b', 'c'])).toBe(true);
    expect(room(['a', 'b'])).toBe(false);
  });

  it('under a finger, the room of the hit area leaves out the padding and the line of the cell', () => {
    expect(MORE_ROOM).toContain(`calc(var(--rop-list-report-row-height,2.75rem)-${ROW_PITCH_EXTRA_PX}px)`);
  });

  it('no tags: the dash, without a warning', () => {
    const warn = warnings();
    for (const tags of [null, undefined, []]) {
      const container = show(cell({ empty: 'No tags' })({ tags }));
      expect(container.querySelector('[role="img"]')!.getAttribute('aria-label')).toBe('No tags');
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('duplicates are shown as given', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const container = show(cell()({ tags: ['a', 'a', 'a', 'a'] }));
    expect(shownTags(container)).toEqual(['a', 'a']);
    expect(container.querySelector('button')!.getAttribute('aria-label')).toBe('2 more: a, a');
    fireEvent.click(container.querySelector('button')!);
    expect(tooltip()).toHaveTextContent('a, a');
    expect(error).not.toHaveBeenCalled();
  });

  it('blank tags are left out, also from the count, and other values are shown, with one warning', () => {
    const warn = warnings();
    const render1 = cell();
    // eslint-disable-next-line no-sparse-arrays
    const tags = ['a', null, '', '  ', undefined, , 'b', 0, 'c'];
    const container = show(render1({ tags }));
    show(render1({ tags }));
    expect(shownTags(container)).toEqual(['a', 'b']);
    expect(container.querySelector('button')!.getAttribute('aria-label')).toBe('2 more: 0, c');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(show(cell({ empty: 'No tags' })({ tags: [null, ' '] })).textContent).toBe('—');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(shownTags(show(cell()({ tags: ['a', ' '] })))).toEqual(['a']);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('a value that is not an array is shown as it is, never letter by letter', () => {
    for (const [tags, shown] of [['Urgent', 'Urgent'], [12, '12'], ['', '—'], [Number.NaN, '—'], [Object.create(null), '—']] as const) {
      const warn = warnings();
      const render1 = cell();
      show(render1({ tags }));
      const container = show(render1({ tags }));
      expect(container.textContent).toBe(shown);
      expect(container.querySelector('button')).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain('not an array');
      warn.mockRestore();
    }
  });

  it('labels.more names the button; a blank name falls back to the default one', () => {
    const more = vi.fn((hidden: readonly string[]) => `Altri ${hidden.length}`);
    expect(show(cell({ labels: { more } })({ tags: ['a', 'b', 'c'] })).querySelector('button')!.getAttribute('aria-label')).toBe('Altri 1');
    expect(more).toHaveBeenCalledWith(['c']);
    for (const name of ['', ' ', undefined as never]) {
      const warn = warnings();
      expect(show(cell({ labels: { more: () => name } })({ tags: ['a', 'b', 'c'] })).querySelector('button')!.getAttribute('aria-label')).toBe('1 more: c');
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    }
  });
});

describe('the "+N" button', () => {
  const mount = () => {
    show(cell()({ tags: ['a', 'b', 'c', 'd'] }));
    return screen.getByRole('button');
  };
  const press = (button: HTMLElement, detail: number) => {
    if (detail > 0) fireEvent.pointerDown(button, { pointerType: 'mouse' });
    if (detail > 0) fireEvent.pointerUp(button, { pointerType: 'mouse' });
    fireEvent.click(button, { detail });
  };

  for (const [name, detail] of [['a press', 1], ['the keyboard', 0]] as const) {
    it(`${name} toggles the panel, which is not there before`, () => {
      const button = mount();
      expect(tooltip()).toBeNull();
      press(button, detail);
      expect(tooltip()).toHaveTextContent('c, d');
      expect(button.hasAttribute('aria-describedby')).toBe(false);
      expect(button.getAttribute('aria-label')).toBe('2 more: c, d');
      press(button, detail);
      expect(tooltip()).toBeNull();
      press(button, detail);
      expect(tooltip()).not.toBeNull();
    });
  }

  it('a click keeps the panel the hover has just opened, and the next one closes it', () => {
    vi.useFakeTimers();
    try {
      const button = mount();
      fireEvent.pointerMove(button, { pointerType: 'mouse' });
      act(() => void vi.advanceTimersByTime(600));
      expect(tooltip()).not.toBeNull();
      fireEvent.pointerDown(button, { pointerType: 'mouse' });
      // Not closed by the press either: no flash.
      expect(tooltip()).not.toBeNull();
      fireEvent.click(button, { detail: 1 });
      expect(tooltip()).not.toBeNull();
      press(button, 1);
      expect(tooltip()).toBeNull();
      // Closed for good: no delayed opening is left behind.
      act(() => void vi.advanceTimersByTime(2000));
      expect(tooltip()).toBeNull();
      // The next hover starts again: its panel is kept by the first click.
      fireEvent.pointerLeave(button, { pointerType: 'mouse' });
      fireEvent.pointerMove(button, { pointerType: 'mouse' });
      act(() => void vi.advanceTimersByTime(600));
      press(button, 1);
      expect(tooltip()).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a press that ends outside the button does not leave the panel stuck open', () => {
    const button = mount();
    press(button, 1);
    fireEvent.pointerDown(button, { pointerType: 'mouse' });
    fireEvent.pointerLeave(button, { pointerType: 'mouse' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(tooltip()).toBeNull();
  });

  // A press without a click: the panel must not stay deaf to what closes it. The pointer never leaves the button.
  for (const [name, button, end] of [
    ['the right button', 2, 'contextMenu'],
    ['the right button, still down', 2, null],
    ['the middle button, still down', 1, null],
    ['a press that opens the context menu', 0, 'contextMenu'],
    ['a cancelled press', 0, 'pointerCancel'],
    ['a press released without a click', 0, 'pointerUp'],
  ] as const) {
    for (const close of ['Escape', 'blur'] as const) {
      it(`${name}: ${close} still closes the panel`, () => {
        const more = mount();
        fireEvent.keyDown(document.body, { key: 'Tab' });
        act(() => more.focus());
        expect(tooltip()).not.toBeNull();
        fireEvent.pointerDown(more, { button, pointerType: 'mouse' });
        if (end) fireEvent[end](more, { button });
        if (close === 'Escape') fireEvent.keyDown(document.body, { key: 'Escape' });
        else act(() => more.blur());
        expect(tooltip()).toBeNull();
      });
    }
  }

  it('a click made before the hover delay ends opens the panel, and the next click, after it, closes it', () => {
    vi.useFakeTimers();
    try {
      const more = mount();
      for (let round = 0; round < 2; round++) {
        fireEvent.pointerMove(more, { pointerType: 'mouse' });
        act(() => void vi.advanceTimersByTime(100));
        press(more, 1);
        expect(tooltip()).not.toBeNull();
        // The delay of the hover ends with the panel already open.
        act(() => void vi.advanceTimersByTime(1000));
        expect(tooltip()).not.toBeNull();
        press(more, 1);
        expect(tooltip()).toBeNull();
        fireEvent.pointerLeave(more, { pointerType: 'mouse' });
        act(() => void vi.advanceTimersByTime(1000));
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('a press on the closed panel does not hold open the one the hover opens during it', () => {
    vi.useFakeTimers();
    try {
      const more = mount();
      fireEvent.pointerMove(more, { pointerType: 'mouse' });
      fireEvent.pointerDown(more, { button: 0, pointerType: 'mouse' });
      act(() => void vi.advanceTimersByTime(600));
      expect(tooltip()).not.toBeNull();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(tooltip()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('the blur of a press (Safari does not focus a pressed button) leaves the panel to the click', () => {
    const more = mount();
    act(() => more.focus());
    press(more, 0);
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerDown(more, { button: 0, pointerType: 'mouse' });
    act(() => more.blur());
    expect(tooltip()).not.toBeNull();
    fireEvent.pointerUp(more, { button: 0, pointerType: 'mouse' });
    fireEvent.click(more, { detail: 1 });
    expect(tooltip()).toBeNull();
  });

  it('opened from the keyboard, it closes the tooltip of the cut tag under the pointer', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(300);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    vi.useFakeTimers();
    try {
      const more = mount();
      fireEvent.pointerMove(screen.getByText('a'), { pointerType: 'mouse' });
      act(() => void vi.advanceTimersByTime(600));
      expect(tooltip()).toHaveTextContent(/^a$/);
      press(more, 0);
      expect(screen.getAllByRole('tooltip')).toHaveLength(1);
      expect(tooltip()).toHaveTextContent('c, d');
    } finally {
      vi.useRealTimers();
    }
  });

  it('each tag of the panel keeps its own direction', () => {
    const more = mount();
    press(more, 1);
    expect([...tooltip()!.querySelectorAll('bdi')].map((tag) => tag.textContent)).toEqual(['c', 'd']);
  });

  it('the keyboard focus opens it, Enter closes it, a focus moved by a script opens nothing', () => {
    const button = mount();
    act(() => button.focus());
    expect(tooltip()).toBeNull();
    act(() => button.blur());
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => button.focus());
    expect(tooltip()).not.toBeNull();
    press(button, 0);
    expect(tooltip()).toBeNull();
    act(() => button.blur());
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => button.focus());
    act(() => button.blur());
    expect(tooltip()).toBeNull();
  });
});
