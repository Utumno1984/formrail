import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useReturnFocus } from './use-return-focus';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Waits for the animation frame in which the hook returns the focus. */
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

interface HostProps {
  open: boolean;
  exiting?: boolean;
  withFallback?: boolean;
  showOpener?: boolean;
  openerDisabled?: boolean;
  autoFocusInside?: boolean;
}

function Host({ open, exiting, withFallback, showOpener = true, openerDisabled, autoFocusInside }: HostProps) {
  const fallbackRef = useRef<HTMLButtonElement>(null);
  useReturnFocus({ open, exiting, fallbackRef: withFallback ? fallbackRef : undefined });
  return (
    <>
      {showOpener && (
        <button data-testid="opener" disabled={openerDisabled}>
          opener
        </button>
      )}
      <button ref={fallbackRef} data-testid="fallback">
        fallback
      </button>
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the autoFocus child is the case under test */}
      {open && <input data-testid="inside" autoFocus={autoFocusInside} />}
    </>
  );
}

function setup(props: HostProps) {
  const view = render(<Host {...props} />);
  const get = (id: string) => view.queryByTestId(id) as HTMLElement | null;
  const set = (next: Partial<HostProps>) => view.rerender(<Host {...props} {...next} />);
  return { get, set, view };
}

describe('useReturnFocus', () => {
  it('returns the focus to the opener, even when an autoFocus field inside the content mounts first', async () => {
    const { get, set } = setup({ open: false, autoFocusInside: true });
    act(() => get('opener')!.focus());
    set({ open: true });
    expect(document.activeElement).toBe(get('inside'));
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
  });

  it('remembers the element focused before an external open (no trigger involved)', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('fallback')!.focus());
    set({ open: true });
    act(() => get('inside')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('remembers an element that already had the focus when the hook mounted', async () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    const { get, set } = setup({ open: false });
    set({ open: true });
    act(() => get('inside')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('does not return to a stale element when the focus was lost to body before opening', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    act(() => get('opener')!.blur());
    expect(document.activeElement).toBe(document.body);
    set({ open: true });
    act(() => get('inside')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(document.body);
  });

  it('falls back to fallbackRef when the focus was lost to body before opening', async () => {
    const { get, set } = setup({ open: false, withFallback: true });
    act(() => get('opener')!.focus());
    act(() => get('opener')!.blur());
    set({ open: true });
    act(() => get('inside')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('does not track focus while open', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    act(() => get('fallback')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
  });

  it('goes to fallbackRef when the opener was unmounted', async () => {
    const { get, set } = setup({ open: false, withFallback: true });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, showOpener: false });
    set({ open: false, showOpener: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('goes to fallbackRef when the opener is disabled', async () => {
    const { get, set } = setup({ open: false, withFallback: true });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, openerDisabled: true });
    set({ open: false, openerDisabled: true });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('does not throw nor move the focus to an arbitrary node without a fallback', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, showOpener: false });
    act(() => get('inside')!.focus());
    set({ open: false, showOpener: false });
    await nextFrame();
    expect(document.activeElement).toBe(document.body);
  });

  it('with nothing focused before opening, leaves the focus alone (no fallback) or uses the fallback', async () => {
    const first = setup({ open: false });
    first.set({ open: true });
    first.set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(document.body);
    cleanup();

    const second = setup({ open: false, withFallback: true });
    second.set({ open: true });
    second.set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(second.get('fallback'));
  });

  it('does not return a stale focus when reopened before the next frame', async () => {
    const { get, set } = setup({ open: false });
    const opener = get('opener')!;
    act(() => opener.focus());
    set({ open: true });
    act(() => get('inside')!.focus());
    const focusSpy = vi.spyOn(opener, 'focus');
    set({ open: false });
    set({ open: true });
    await nextFrame();
    await nextFrame();
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(opener);
  });

  it('remembers the real opener across a close-reopen-close before the first frame fires (regression)', async () => {
    // The first close schedules a return-to-opener frame and, in the same transition, the
    // listener's cleanup would otherwise read `document.activeElement` (transiently `body`, the
    // content just unmounted) and overwrite `openerRef` with `null` before that frame runs.
    const { get, set } = setup({ open: false });
    const opener = get('opener')!;
    act(() => opener.focus());
    set({ open: true });
    act(() => get('inside')!.focus());
    set({ open: false }); // schedules a return, nothing focused in between (jsdom: activeElement -> body)
    set({ open: true }); // reopens before that frame: must not forget `opener`
    act(() => get('inside')!.focus());
    set({ open: false }); // second close: must still return to the real opener
    await nextFrame();
    expect(document.activeElement).toBe(opener);
  });

  it('a focus moved by another component while the return is pending does not become the opener', async () => {
    // Another overlay's deferred return (a menu whose item opened this one) can focus its own element after this
    // overlay has closed and before its frame: that element is not this overlay's opener.
    const other = document.createElement('button');
    document.body.append(other);
    try {
      // Opener still there: the focus goes back to it.
      const connected = setup({ open: false });
      const opener = connected.get('opener')!;
      act(() => opener.focus());
      connected.set({ open: true });
      act(() => connected.get('inside')!.focus());
      connected.set({ open: false });
      act(() => other.focus());
      await nextFrame();
      expect(document.activeElement).toBe(opener);
      cleanup();

      // Opener gone: the fallback, not the element focused in between.
      const gone = setup({ open: false, withFallback: true });
      act(() => gone.get('opener')!.focus());
      gone.set({ open: true });
      gone.set({ open: true, showOpener: false });
      gone.set({ open: false, showOpener: false });
      act(() => other.focus());
      await nextFrame();
      expect(document.activeElement).toBe(gone.get('fallback'));
      cleanup();

      // Opener disabled: the fallback too.
      const disabled = setup({ open: false, withFallback: true });
      act(() => disabled.get('opener')!.focus());
      disabled.set({ open: true });
      disabled.set({ open: true, openerDisabled: true });
      disabled.set({ open: false, openerDisabled: true });
      act(() => other.focus());
      await nextFrame();
      expect(document.activeElement).toBe(disabled.get('fallback'));
    } finally {
      other.remove();
    }
  });

  it('with no opener captured, a focus moved while the return is pending: the fallback, else nothing moves', async () => {
    const other = document.createElement('button');
    document.body.append(other);
    try {
      expect(document.activeElement).toBe(document.body);
      const plain = setup({ open: false });
      plain.set({ open: true });
      plain.set({ open: false });
      act(() => other.focus());
      const focusSpy = vi.spyOn(other, 'focus');
      await nextFrame();
      expect(focusSpy).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(other);
      cleanup();
      act(() => other.blur());

      const fallback = setup({ open: false, withFallback: true });
      fallback.set({ open: true });
      fallback.set({ open: false });
      act(() => other.focus());
      await nextFrame();
      expect(document.activeElement).toBe(fallback.get('fallback'));
    } finally {
      other.remove();
    }
  });

  it('the return is pending from the closing commit: a focus moved in a later layout effect of it is not the opener', async () => {
    // A sibling rendered after the overlay moves the focus in its layout effect, after the overlay's listener is
    // attached again and before the passive effect that schedules the frame.
    function MoveOnClose({ open }: { open: boolean }) {
      const ref = useRef<HTMLButtonElement>(null);
      useLayoutEffect(() => {
        if (!open) ref.current?.focus();
      }, [open]);
      return <button ref={ref} data-testid="mover" />;
    }
    const tree = (open: boolean) => (
      <>
        <Host open={open} />
        <MoveOnClose open={open} />
      </>
    );
    const view = render(tree(false));
    const opener = view.getByTestId('opener');
    act(() => opener.focus());
    view.rerender(tree(true));
    act(() => view.getByTestId('inside').focus());
    view.rerender(tree(false));
    expect(document.activeElement).toBe(view.getByTestId('mover'));
    await nextFrame();
    expect(document.activeElement).toBe(opener);
  });

  it('once its frame has returned the focus, the next opening captures the element focused since', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
    // The return is done: a focus moved now is the user's, and it is the opener of the next opening.
    act(() => get('fallback')!.focus());
    set({ open: true });
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('a focus the user moves with the pointer while the return is pending is the opener: the frame leaves it there', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: false });
    // Before the frame: the user clicks into another control (a pointer press, then the focus).
    act(() => {
      fireEvent.pointerDown(get('fallback')!);
      get('fallback')!.focus();
    });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('a focus the user moves with a key while the return is pending is the opener: the frame leaves it there', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: false });
    // Before the frame: the user presses Tab, the focus moves to the next control.
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Tab' });
      get('fallback')!.focus();
    });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('a key or pointer press before the overlay closed does not count as the user moving the focus after it', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    fireEvent.pointerDown(get('opener')!);
    set({ open: true });
    set({ open: false });
    act(() => get('fallback')!.focus());
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
  });

  it('a focus the user moves with the pointer during the exit animation is kept', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    act(() => {
      fireEvent.pointerDown(get('fallback')!);
      get('fallback')!.focus();
    });
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('a pointer pressed during the exit animation that moves the focus after it (a tap) is still the user', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    fireEvent.pointerDown(get('fallback')!);
    set({ open: false });
    act(() => get('fallback')!.focus());
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('a focus moved during the exit animation without a pointer press (by a component, or Tab) does not become the opener', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Tab' });
      get('fallback')!.focus();
    });
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
  });

  it('after a press during the exit, a focus a component moves is taken as the user\'s too, as while a return is pending', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    fireEvent.pointerDown(document.body);
    act(() => get('fallback')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('removes the listeners of the exit animation when it ends', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { set } = setup({ open: true });
    add.mockClear();
    set({ open: true, exiting: true });
    const added = add.mock.calls.map(([type, listener]) => [type, listener]);
    expect(added.map(([type]) => type)).toEqual(['pointerdown', 'mousedown', 'focusin']);
    remove.mockClear();
    set({ open: true });
    expect(remove.mock.calls.map(([type, listener]) => [type, listener])).toEqual(added);
  });

  /** A mouse press as the browser dispatches it: the click count is on `mousedown`, then the focus moves. */
  const press = (element: HTMLElement, detail: number) => {
    act(() => {
      fireEvent.pointerDown(element);
      fireEvent.mouseDown(element, { detail });
      element.focus();
    });
  };

  it('the second press of a double click that lands on the page during the exit chooses nothing', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    press(get('fallback')!, 2);
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
  });

  it('a double click that starts during the exit keeps the focus it moved with its first press', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    press(get('fallback')!, 1);
    press(get('fallback')!, 2);
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('fallback'));
  });

  it('a double click on a field during the exit does not take back the first press: a focus moved after it is kept', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    press(get('fallback')!, 1);
    press(get('fallback')!, 2);
    // Tab from the field, before the panel is gone.
    const other = document.createElement('button');
    document.body.append(other);
    act(() => other.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('body focused after a press on an empty area during the exit does not become the opener', async () => {
    document.body.tabIndex = -1;
    try {
      const { get, set } = setup({ open: false });
      act(() => get('opener')!.focus());
      set({ open: true });
      set({ open: true, exiting: true });
      press(document.body, 1);
      expect(document.activeElement).toBe(document.body);
      set({ open: false });
      await nextFrame();
      expect(document.activeElement).toBe(get('opener'));
    } finally {
      document.body.removeAttribute('tabindex');
    }
  });

  it('two single presses during one exit: the focus stays on the second element', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    const other = document.createElement('button');
    document.body.append(other);
    try {
      press(get('fallback')!, 1);
      press(other, 1);
      set({ open: false });
      await nextFrame();
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });

  it('the third press of a triple click that lands on the page during the exit chooses nothing either', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    press(get('fallback')!, 2);
    press(get('fallback')!, 3);
    // A focus a component moves afterwards is not the user's: none of the presses counted.
    const other = document.createElement('button');
    document.body.append(other);
    try {
      act(() => other.focus());
      set({ open: false });
      await nextFrame();
      expect(document.activeElement).toBe(get('opener'));
    } finally {
      other.remove();
    }
  });

  it.each([
    ['a single press', 1, 'pressed'],
    ['the second press of a double click', 2, 'opener'],
  ])('%s on an element that stops the propagation of the press is still seen', async (_case, detail, expected) => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    for (const type of ['pointerdown', 'mousedown']) {
      get('fallback')!.addEventListener(type, (event) => event.stopPropagation());
    }
    press(get('fallback')!, detail);
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get(expected === 'opener' ? 'opener' : 'fallback'));
  });

  it('a press during one exit does not count for the next one', async () => {
    const { get, set } = setup({ open: false });
    act(() => get('opener')!.focus());
    set({ open: true });
    set({ open: true, exiting: true });
    fireEvent.pointerDown(document.body);
    set({ open: true });
    set({ open: true, exiting: true });
    act(() => get('fallback')!.focus());
    set({ open: false });
    await nextFrame();
    expect(document.activeElement).toBe(get('opener'));
  });

  it('removes its pointer and key listeners on unmount', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { view } = setup({ open: false });
    for (const type of ['pointerdown', 'keydown']) {
      const added = add.mock.calls.filter(([t]) => t === type);
      expect(added).toHaveLength(1);
      expect(added[0]?.[2]).toBe(true);
    }
    view.unmount();
    for (const type of ['pointerdown', 'keydown']) {
      const added = add.mock.calls.filter(([t]) => t === type);
      const removed = remove.mock.calls.filter(([t]) => t === type);
      expect(removed).toHaveLength(1);
      expect(removed[0]?.[1]).toBe(added[0]?.[1]);
      expect(removed[0]?.[2]).toBe(true);
    }
  });

  it('removes its focusin listener on unmount, also when unmounted without passing through open=false', () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { view } = setup({ open: false });
    const added = add.mock.calls.filter(([type]) => type === 'focusin');
    expect(added).toHaveLength(1);
    view.unmount();
    const removed = remove.mock.calls.filter(([type]) => type === 'focusin');
    expect(removed).toHaveLength(1);
    expect(removed[0]?.[1]).toBe(added[0]?.[1]);
  });

  it('cancels a pending return when unmounted before the frame', async () => {
    const { get, set, view } = setup({ open: false });
    const opener = get('opener')!;
    act(() => opener.focus());
    set({ open: true });
    const focusSpy = vi.spyOn(opener, 'focus');
    set({ open: false });
    view.unmount();
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('two overlays opened in sequence: each returns to its own opener', async () => {
    function Two(): ReactElement {
      const [first, setFirst] = useState(false);
      const [second, setSecond] = useState(false);
      useReturnFocus({ open: first });
      return (
        <>
          <button data-testid="open-first" onClick={() => setFirst(true)} />
          {first && <FirstContent second={second} setSecond={setSecond} close={() => setFirst(false)} />}
        </>
      );
    }
    function FirstContent({
      second,
      setSecond,
      close,
    }: {
      second: boolean;
      setSecond: (v: boolean) => void;
      close: () => void;
    }) {
      useReturnFocus({ open: second });
      return (
        <div>
          <button data-testid="open-second" onClick={() => setSecond(true)} />
          <button data-testid="close-first" onClick={close} />
          {second && <button data-testid="close-second" onClick={() => setSecond(false)} />}
        </div>
      );
    }
    const view = render(<Two />);
    const q = (id: string) => view.getByTestId(id);
    act(() => q('open-first').focus());
    act(() => q('open-first').click());
    act(() => q('open-second').focus());
    act(() => q('open-second').click());
    act(() => q('close-second').focus());
    act(() => q('close-second').click());
    await nextFrame();
    expect(document.activeElement).toBe(q('open-second'));
    act(() => q('close-first').focus());
    act(() => q('close-first').click());
    await nextFrame();
    expect(document.activeElement).toBe(q('open-first'));
  });
});

describe('useReturnFocus: a field that brings no keyboard', () => {
  function Page({ open, inputMode, button }: { open: boolean; inputMode?: 'none' | 'numeric'; button?: boolean }) {
    useReturnFocus({ open });
    return (
      <>
        {button ? <button data-testid="opener">opener</button> : <input data-testid="opener" inputMode={inputMode} />}
        {open && <input data-testid="inside" />}
      </>
    );
  }

  /** Safari centres a text field that takes the focus, also one in view: no other engine does, so the call is checked. */
  async function returned(top: number, bottom: number, opener: { inputMode?: 'none' | 'numeric'; button?: boolean }) {
    vi.stubGlobal('innerHeight', 600);
    const view = render(<Page open={false} {...opener} />);
    const target = view.getByTestId('opener');
    target.getBoundingClientRect = () => ({ top, bottom }) as DOMRect;
    act(() => target.focus());
    view.rerender(<Page open {...opener} />);
    act(() => view.getByTestId('inside').focus());
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    view.rerender(<Page open={false} {...opener} />);
    await nextFrame();
    expect(document.activeElement).toBe(target);
    expect(focus.mock.contexts).toEqual([target]);
    return focus.mock.calls[0]![0];
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['in view', 200, 240],
    ['at the top edge', 0, 40],
    ['at the bottom edge', 560, 600],
  ])('%s: it takes the focus with no scroll', async (_where, top, bottom) => {
    expect(await returned(top, bottom, { inputMode: 'none' })).toEqual({ preventScroll: true });
  });

  it.each([
    ['above the window', -1, 39],
    ['below it', 561, 601],
  ])('%s: the browser brings it into view', async (_where, top, bottom) => {
    expect(await returned(top, bottom, { inputMode: 'none' })).toBeUndefined();
  });

  it.each([
    ['a field that brings the keyboard', {}],
    ['one with a keyboard of numbers', { inputMode: 'numeric' as const }],
    ['a button', { button: true }],
  ])('%s, in view: as before, the browser decides', async (_what, opener) => {
    expect(await returned(200, 240, opener)).toBeUndefined();
  });
});
