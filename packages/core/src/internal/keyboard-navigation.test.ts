// #775: `followsKeyboardNavigation`, which tells a focus moved by a navigation key (also a roving group's deferred
// focus, after the key's release) from one moved by a script or a pointer. `performance.now()` is driven by the test.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followsKeyboardNavigation, trackKeyboardNavigation } from './keyboard-navigation';

let time = 0;
let stop: () => void = () => undefined;
beforeEach(() => {
  time = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => time);
  stop = trackKeyboardNavigation();
});
afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

/** The control's mount time, before the key goes down. */
const MOUNTED = 900;
/** Tab pressed and released at once (as a script or a fast typist does): the focus follows after the keyup. */
function tabPressed() {
  fireEvent.keyDown(document, { key: 'Tab' });
  fireEvent.keyUp(document, { key: 'Tab' });
}

describe('followsKeyboardNavigation', () => {
  it('while the key is held, and within 100 ms of it after the release: true', () => {
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(followsKeyboardNavigation(MOUNTED)).toBe(true);
    fireEvent.keyUp(document, { key: 'Tab' });
    time += 99;
    expect(followsKeyboardNavigation(MOUNTED)).toBe(true);
  });

  it('100 ms or more after the key: false', () => {
    tabPressed();
    time += 100;
    expect(followsKeyboardNavigation(MOUNTED)).toBe(false);
    time += 1000;
    expect(followsKeyboardNavigation(MOUNTED)).toBe(false);
  });

  it('a pointer press in between: false', () => {
    tabPressed();
    time += 10;
    fireEvent.pointerDown(document.body);
    expect(followsKeyboardNavigation(MOUNTED)).toBe(false);
  });

  it('another key in between: false', () => {
    tabPressed();
    time += 10;
    fireEvent.keyDown(document, { key: 'a' });
    fireEvent.keyUp(document, { key: 'a' });
    expect(followsKeyboardNavigation(MOUNTED)).toBe(false);
  });

  it('an element mounted after the key went down (focused by the app in reaction to it): false, held or released', () => {
    fireEvent.keyDown(document, { key: 'ArrowDown' });
    time += 5;
    const mountedAfter = time;
    expect(followsKeyboardNavigation(mountedAfter)).toBe(false);
    fireEvent.keyUp(document, { key: 'ArrowDown' });
    time += 5;
    expect(followsKeyboardNavigation(mountedAfter)).toBe(false);
    // The same moment, an element that was already there: true.
    expect(followsKeyboardNavigation(MOUNTED)).toBe(true);
  });
});
