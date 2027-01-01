import { act, cleanup, render, screen } from '@testing-library/react';
import { flushSync } from 'react-dom';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReturnFocus } from './use-return-focus';

// #1215: closed by a key or by the click of a mouse, the overlay gives the focus back in the task of that event. Every
// animation frame is held, so "the focus is back" can only come from that task.
let frames: FrameRequestCallback[] = [];
beforeEach(() => {
  frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => frames.push(cb));
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void (frames[id - 1] = () => undefined));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const runFrames = () => act(() => frames.splice(0).forEach((run) => run(0)));

let setOpen: (open: boolean) => void;
function Host({ skipWhen }: { skipWhen?: () => boolean }) {
  const [open, set] = useState(false);
  setOpen = set;
  useReturnFocus({ open, skipWhen });
  return (
    <>
      <button>opener</button>
      {open && <input aria-label="inside" />}
    </>
  );
}

const opener = () => screen.getByRole('button', { name: 'opener' });
const inside = () => screen.getByRole('textbox', { name: 'inside' });
function open() {
  act(() => opener().focus());
  act(() => setOpen(true));
  act(() => inside().focus());
}
const key = (name: string) => new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
const click = (pointerType?: string) => new PointerEvent('click', { bubbles: true, cancelable: true, pointerType });
const pointer = (type: 'pointerdown' | 'pointercancel', pointerType: string) =>
  new PointerEvent(type, { bubbles: true, pointerType });
/** A press inside the open overlay, as before the click of every pointer. */
const press = (pointerType: string) => void act(() => void inside().dispatchEvent(pointer('pointerdown', pointerType)));
/** Closes the overlay from a listener of the event, in the task that dispatches it. */
const closeBy = (event: Event, handle: (event: Event) => void = () => undefined) =>
  act(async () => {
    inside().addEventListener(
      event.type,
      (e) => {
        handle(e);
        setOpen(false);
      },
      { once: true },
    );
    inside().dispatchEvent(event);
  });
/** The return came with the frame, not before it. */
const expectInFrame = () => {
  expect(document.body).toHaveFocus();
  runFrames();
  expect(opener()).toHaveFocus();
};

describe('useReturnFocus, closed in a gesture', () => {
  it('Escape: the focus is back in the task of the key, at every opening', async () => {
    render(<Host />);
    for (let i = 0; i < 2; i += 1) {
      open();
      await closeBy(key('Escape'));
      expect(opener()).toHaveFocus();
      expect(frames).toHaveLength(0);
    }
  });

  it('a key whose default was prevented: in the task of the key', async () => {
    render(<Host />);
    open();
    await closeBy(key('Enter'), (event) => event.preventDefault());
    expect(opener()).toHaveFocus();
  });

  it('a key whose default is prevented by a later listener, after the close has rendered: in the task of the key', async () => {
    render(<Host />);
    open();
    const prevent = (event: Event) => event.preventDefault();
    window.addEventListener('keydown', prevent);
    await closeBy(key('Enter'), () => flushSync(() => setOpen(false)));
    window.removeEventListener('keydown', prevent);
    expect(opener()).toHaveFocus();
  });

  it('a key that still has its default to run: in the next frame, or that default would act on the opener', async () => {
    render(<Host />);
    open();
    await closeBy(key('Enter'));
    expectInFrame();
  });

  it('the click of a mouse: in the task of the click', async () => {
    render(<Host />);
    open();
    press('mouse');
    await closeBy(click('mouse'));
    expect(opener()).toHaveFocus();
  });

  it.each(['touch', 'pen', ''])('a click with pointerType "%s", also after a press of the mouse: in the next frame', async (type) => {
    render(<Host />);
    open();
    press('mouse');
    await closeBy(click(type));
    expectInFrame();
  });

  // WebKit: `pointerdown` says what pressed, the `click` of a tap or of a pen says "mouse".
  it.each(['touch', 'pen'])('a press with pointerType "%s" and a click that says "mouse": in the next frame', async (type) => {
    render(<Host />);
    open();
    press(type);
    await closeBy(click('mouse'));
    expectInFrame();
  });

  it('the mouse after a tap: in the task of the click', async () => {
    render(<Host />);
    open();
    press('touch');
    act(() => void inside().dispatchEvent(click('mouse')));
    press('mouse');
    await closeBy(click('mouse'));
    expect(opener()).toHaveFocus();
  });

  it('a tap after the mouse: in the next frame', async () => {
    render(<Host />);
    open();
    press('mouse');
    act(() => void inside().dispatchEvent(click('mouse')));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    press('touch');
    await closeBy(click('mouse'));
    expectInFrame();
  });

  it('a touch the browser took for a scroll: a later click with no press waits, one with its own press does not', async () => {
    render(<Host />);
    open();
    press('touch');
    act(() => void inside().dispatchEvent(pointer('pointercancel', 'touch')));
    await closeBy(click('mouse'));
    expectInFrame();
    open();
    press('touch');
    act(() => void inside().dispatchEvent(pointer('pointercancel', 'touch')));
    press('mouse');
    await closeBy(click('mouse'));
    expect(opener()).toHaveFocus();
  });

  it('a click that says "mouse" with no press since the opening: in the next frame, also after a press at the one before', async () => {
    render(<Host />);
    open();
    await closeBy(click('mouse'));
    expectInFrame();
    open();
    press('mouse');
    await closeBy(click('mouse'));
    expect(opener()).toHaveFocus();
    // The next click comes in a task of its own: the one before is forgotten in a timer.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    open();
    await closeBy(click('mouse'));
    expectInFrame();
  });

  it('a key whose default was prevented, then the click it makes: in the task of the key, also after a tap', async () => {
    render(<Host />);
    open();
    press('touch');
    await closeBy(key('Enter'), (event) => {
      event.preventDefault();
      (event.target as HTMLElement).click();
    });
    expect(opener()).toHaveFocus();
  });

  it('a press, also right after a key: in the next frame, after its mousedown', async () => {
    render(<Host />);
    open();
    await act(async () => {
      inside().dispatchEvent(key('Escape'));
      inside().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
      setOpen(false);
    });
    expectInFrame();
  });

  it('a close after the task of the key: in the next frame', async () => {
    render(<Host />);
    open();
    inside().dispatchEvent(key('Escape'));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve)));
    act(() => setOpen(false));
    expectInFrame();
  });

  it('closed and opened again by the same key: the focus stays where it is, and the next close returns it', async () => {
    render(<Host />);
    open();
    await act(async () => {
      inside().addEventListener('keydown', () => {
        flushSync(() => setOpen(false));
        flushSync(() => setOpen(true));
        inside().focus();
      });
      inside().dispatchEvent(key('Escape'));
    });
    expect(inside()).toHaveFocus();
    await closeBy(key('Escape'));
    expect(opener()).toHaveFocus();
  });

  it('skipWhen is asked in the task of the key too', async () => {
    render(<Host skipWhen={() => true} />);
    open();
    await closeBy(key('Escape'));
    expect(document.body).toHaveFocus();
    expect(frames).toHaveLength(0);
  });

  it.each([
    ['Escape', () => key('Escape')],
    ['the click of a mouse', () => click('mouse')],
  ])(
    '%s, closed by a capture listener of the application on document, added before the opening: in the task of the event',
    async (_name, event) => {
      render(<Host />);
      const { type } = event();
      const close = () => flushSync(() => setOpen(false));
      document.addEventListener(type, close, true);
      try {
        open();
        press('mouse');
        await act(async () => void inside().dispatchEvent(event()));
        expect(opener()).toHaveFocus();
        expect(frames).toHaveLength(0);
      } finally {
        document.removeEventListener(type, close, true);
      }
    },
  );

  it('listens to the key, the click and the press on window only while open', async () => {
    const types = ['keydown', 'click', 'pointerdown'];
    const attached = new Map(types.map((type) => [type, new Set<unknown>()]));
    const capture = (options: unknown) => options === true || (options as AddEventListenerOptions | undefined)?.capture;
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (capture(options)) attached.get(type)?.add(listener);
      add(type, listener, options);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
      if (capture(options)) attached.get(type)?.delete(listener);
      remove(type, listener, options);
    });
    const count = () => Object.fromEntries(types.map((type) => [type, attached.get(type)!.size]));
    const none = { keydown: 0, click: 0, pointerdown: 0 };
    const one = { keydown: 1, click: 1, pointerdown: 1 };

    const { unmount } = render(<Host />);
    expect(count()).toEqual(none);
    for (let i = 0; i < 3; i += 1) {
      open();
      expect(count()).toEqual(one);
      await closeBy(key('Escape'));
      expect(count()).toEqual(none);
    }
    open();
    expect(count()).toEqual(one);
    unmount();
    expect(count()).toEqual(none);
  });
});
