import { act } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * A layout for jsdom, for what measures a line of items: an element that matches `line` is `room` px wide, any other
 * is 10px per character of its text. `room` may follow what is on the line. `resizeTo` changes the room and fires every ResizeObserver.
 */
export function stubLineLayout(line: string, room: number) {
  const layout: { room: number | ((line: Element) => number); letter: number } = { room, letter: 10 };
  const observers = new Set<(entries: never[]) => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: (entries: never[]) => void) {}
      observe() {
        observers.add(this.callback);
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.callback);
      }
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { width: this.matches(line) ? (typeof layout.room === 'function' ? layout.room(this) : layout.room) : (this.textContent ?? '').length * layout.letter } as DOMRect;
  });
  const notify = () => act(() => [...observers].forEach((callback) => callback([])));
  return {
    layout,
    notify,
    resizeTo: (width: number) => {
      layout.room = width;
      notify();
    },
  };
}
