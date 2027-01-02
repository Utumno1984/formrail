// #775: the internal hint of a `disabledReason` (Button, TabsTrigger, AccordionItem, inline row actions): its placement,
// and when it shows and goes. jsdom has no `showPopover`: these tests run the fallback (a fixed box on the `tooltip`
// level); the top layer is covered by the e2e tests in a real browser.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HINT_DELAY, HINT_GAP, HINT_MARGIN, labelWithReason, movedBy, placeHint, ReasonHint } from './reason-hint';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const viewport = { width: 400, height: 300 };
const size = { width: 100, height: 20 };
const anchorAt = (top: number, left: number, height = 30, width = 60) => ({ top, bottom: top + height, left, width });

describe('placeHint', () => {
  it('above the control, centred on it, when there is room', () => {
    expect(placeHint(anchorAt(100, 150), size, viewport)).toEqual({ top: 100 - HINT_GAP - 20, left: 130, side: 'top' });
  });

  it('below when it does not fit above', () => {
    expect(placeHint(anchorAt(10, 150), size, viewport)).toEqual({ top: 40 + HINT_GAP, left: 130, side: 'bottom' });
  });

  it('above again when it fits on neither side but there is more room above', () => {
    const tall = { width: 100, height: 200 };
    const placed = placeHint(anchorAt(160, 150), tall, viewport);
    expect(placed.side).toBe('top');
    expect(placed.top).toBe(HINT_MARGIN);
  });

  it('a control wider than the hint: at the start of its content (its padding), on the right in RTL', () => {
    const wide = anchorAt(100, 20, 40, 300);
    expect(placeHint(wide, size, viewport, { inset: 12, rtl: false }).left).toBe(32);
    expect(placeHint(wide, size, viewport, { inset: 12, rtl: true }).left).toBe(20 + 300 - 12 - 100);
    // As wide as the hint, or narrower: centred.
    expect(placeHint(anchorAt(100, 20, 40, 100), size, viewport, { inset: 12, rtl: false }).left).toBe(20);
  });

  it('kept inside the viewport on the inline axis, at both edges', () => {
    expect(placeHint(anchorAt(100, 0, 30, 20), size, viewport).left).toBe(HINT_MARGIN);
    expect(placeHint(anchorAt(100, 390, 30, 10), size, viewport).left).toBe(400 - HINT_MARGIN - 100);
  });
});

describe('movedBy', () => {
  const control = document.createElement('button');
  const scroller = document.createElement('div');
  scroller.append(control);
  const other = document.createElement('div');
  const at = { top: 100, left: 40 };

  it('a scroll of an element that holds the control, which moved it: true, on either axis', () => {
    expect(movedBy(scroller, control, at, { top: 60, left: 40 })).toBe(true);
    expect(movedBy(scroller, control, at, { top: 100, left: 10 })).toBe(true);
    // The page scrolling (its event targets the document).
    expect(movedBy(document, control, at, { top: 60, left: 40 })).toBe(false);
    document.body.append(scroller);
    expect(movedBy(document, control, at, { top: 60, left: 40 })).toBe(true);
    scroller.remove();
  });

  it('the control where it was (a sticky control, the scroll that brought it into view): false, sub-pixel included', () => {
    expect(movedBy(scroller, control, at, at)).toBe(false);
    expect(movedBy(scroller, control, at, { top: 100.4, left: 39.6 })).toBe(false);
  });

  it('another scroller, or no settled position yet: false', () => {
    expect(movedBy(other, control, at, { top: 0, left: 0 })).toBe(false);
    expect(movedBy(scroller, control, null, { top: 0, left: 0 })).toBe(false);
    expect(movedBy(null, control, at, { top: 0, left: 0 })).toBe(false);
  });
});

function Demo({ reason: given, focusOnMount = false }: { reason?: string | null; focusOnMount?: boolean }) {
  // `null`: no reason.
  const reason = given === null ? undefined : (given ?? 'Select at least one record');
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);
  return (
    <>
      <button type="button">Before</button>
      <ReasonHint reason={reason}>
        <button ref={ref} type="button" aria-disabled="true">
          Export
        </button>
      </ReasonHint>
    </>
  );
}

describe('labelWithReason', () => {
  it.each([
    ['Archive', 'Archive: Already archived'],
    ['Delete…', 'Delete: Already archived'],
    ['Export...', 'Export: Already archived'],
    ['Delete … ', 'Delete: Already archived'],
    // Only at the end, and only an ellipsis.
    ['Load… and close', 'Load… and close: Already archived'],
    ['Approve no.', 'Approve no.: Already archived'],
  ])('%j', (label, text) => {
    expect(labelWithReason(label, 'Already archived')).toBe(text);
  });
});

describe('ReasonHint closeOnPress: a control that acts when pressed', () => {
  function Acting({ onClick }: { onClick?: () => void }) {
    return (
      <ReasonHint reason="Hide values" closeOnPress>
        <button type="button" onClick={onClick}>
          Hide
        </button>
      </ReasonHint>
    );
  }
  const control = () => screen.getByRole('button', { name: 'Hide' });
  const arrive = (pointerType = 'mouse') => fireEvent.pointerEnter(control(), { pointerType });
  const move = (pointerType = 'mouse') => fireEvent.pointerMove(control(), { pointerType });
  // A pointer that comes onto the control: the entry and the first move.
  const enter = () => {
    arrive();
    move();
  };
  const leave = () => fireEvent.pointerLeave(control(), { pointerType: 'mouse' });
  const press = (pointerType = 'mouse', button = 0) => fireEvent.pointerDown(control(), { pointerType, button });
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
  const hint = () => screen.queryByRole('tooltip');

  it('an entry with no move (what the press opened closes over a pointer at rest) shows nothing; a move does', () => {
    vi.useFakeTimers();
    render(<Acting />);
    enter();
    wait(HINT_DELAY);
    press();
    fireEvent.click(control());
    leave();
    wait(HINT_DELAY);
    arrive();
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
    move();
    wait(HINT_DELAY);
    expect(hint()).toHaveTextContent('Hide values');
  });

  it('the delay runs from the first move: later moves do not start it again', () => {
    vi.useFakeTimers();
    render(<Acting />);
    arrive();
    wait(HINT_DELAY);
    move();
    wait(HINT_DELAY - 1);
    expect(hint()).toBeNull();
    move();
    wait(1);
    expect(hint()).toHaveTextContent('Hide values');
  });

  it.each([
    ['leaves', () => leave()],
    ['presses', () => press()],
    ['presses the right button', () => press('mouse', 2)],
  ])('the pointer %s before its first move: a move after that starts nothing', (_, gesture) => {
    vi.useFakeTimers();
    render(<Acting />);
    arrive();
    gesture();
    move();
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
  });

  it('the right button closes the hint shown too', () => {
    vi.useFakeTimers();
    render(<Acting />);
    enter();
    wait(HINT_DELAY);
    expect(hint()).not.toBeNull();
    press('mouse', 2);
    expect(hint()).toBeNull();
  });

  it('the move of a touch starts no hover', () => {
    vi.useFakeTimers();
    render(<Acting />);
    arrive('touch');
    move('touch');
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
  });

  it.each([true, false])('closeOnPress=%s: the handlers of the consumer for the pointer and the click are called', (closeOnPress) => {
    const handlers = { onPointerDown: vi.fn(), onPointerMove: vi.fn(), onClick: vi.fn() };
    render(
      <ReasonHint reason="Hide values" closeOnPress={closeOnPress} {...handlers}>
        <button type="button">Hide</button>
      </ReasonHint>,
    );
    press();
    move();
    fireEvent.click(control());
    expect(handlers.onPointerDown).toHaveBeenCalledTimes(1);
    expect(handlers.onPointerMove).toHaveBeenCalledTimes(1);
    expect(handlers.onClick).toHaveBeenCalledTimes(1);
  });

  it('a press cancels the hint waiting for its delay, before the click', () => {
    vi.useFakeTimers();
    render(<Acting />);
    enter();
    wait(200);
    press();
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
  });

  it('a press closes the hint shown; it opens again only once the pointer has left and come back', () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<Acting onClick={onClick} />);
    enter();
    wait(HINT_DELAY);
    expect(hint()).toHaveTextContent('Hide values');
    press();
    expect(hint()).toBeNull();
    fireEvent.click(control());
    expect(onClick).toHaveBeenCalledTimes(1);
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
    leave();
    wait(HINT_DELAY);
    enter();
    wait(HINT_DELAY);
    expect(hint()).toHaveTextContent('Hide values');
  });

  it('dragged out and back in before the release: the click cancels the delay that started again', () => {
    vi.useFakeTimers();
    render(<Acting />);
    enter();
    press();
    leave();
    enter();
    wait(200);
    fireEvent.click(control());
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
  });

  it.each(['{Enter}', ' '])('the key %j closes the hint that the keyboard focus opened, and the control keeps the focus', async (key) => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Acting onClick={onClick} />);
    await user.tab();
    expect(hint()).toHaveTextContent('Hide values');
    await user.keyboard(key);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(hint()).toBeNull();
    expect(control()).toHaveFocus();
  });

  it('a tap runs the action and opens nothing, and closes a hint shown', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Acting onClick={onClick} />);
    press('touch');
    fireEvent.click(control());
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(hint()).toBeNull();
    await user.tab();
    expect(hint()).not.toBeNull();
    press('touch');
    expect(hint()).toBeNull();
  });

  it.each([false, undefined])('closeOnPress=%s (an unavailable control): a press and a click keep the hint, shown or waiting', (closeOnPress) => {
    vi.useFakeTimers();
    render(
      <ReasonHint reason="Select at least one record" {...(closeOnPress === undefined ? {} : { closeOnPress })}>
        <button type="button">Hide</button>
      </ReasonHint>,
    );
    enter();
    wait(200);
    press();
    fireEvent.click(control());
    wait(HINT_DELAY);
    expect(hint()).not.toBeNull();
    press();
    fireEvent.click(control());
    expect(hint()).not.toBeNull();
  });

  it.each([false, undefined])('closeOnPress=%s: the delay runs from the entry, and a move does not start it again', (closeOnPress) => {
    vi.useFakeTimers();
    render(
      <ReasonHint reason="Select at least one record" {...(closeOnPress === undefined ? {} : { closeOnPress })}>
        <button type="button">Hide</button>
      </ReasonHint>,
    );
    arrive();
    wait(300);
    move();
    wait(HINT_DELAY - 301);
    expect(hint()).toBeNull();
    wait(1);
    expect(hint()).toHaveTextContent('Select at least one record');
  });

  it.each([true, false])('closeOnPress=%s: the handlers of the consumer for the entry and the exit are called', (closeOnPress) => {
    const handlers = { onPointerEnter: vi.fn(), onPointerLeave: vi.fn() };
    render(
      <ReasonHint reason="Hide values" closeOnPress={closeOnPress} {...handlers}>
        <button type="button">Hide</button>
      </ReasonHint>,
    );
    arrive();
    expect(handlers.onPointerEnter).toHaveBeenCalledTimes(1);
    leave();
    expect(handlers.onPointerLeave).toHaveBeenCalledTimes(1);
  });

  it('a reason that arrives after the entry shows nothing until the pointer comes back', () => {
    vi.useFakeTimers();
    const unavailable = (reason?: string) => (
      <ReasonHint reason={reason}>
        <button type="button">Hide</button>
      </ReasonHint>
    );
    const { rerender } = render(unavailable());
    arrive();
    wait(200);
    rerender(unavailable('Select at least one record'));
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
    leave();
    arrive();
    wait(HINT_DELAY);
    expect(hint()).toHaveTextContent('Select at least one record');
  });
});

describe('ReasonHint', () => {
  it('never at mount, nor on a focus moved by a script', () => {
    render(<Demo focusOnMount />);
    expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('keyboard focus: shown at once, outside the control (its name is unchanged), on the tooltip level, with no popover attribute where showPopover is missing', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    await user.tab();
    await user.tab();
    const hint = screen.getByRole('tooltip');
    expect(hint).toHaveTextContent('Select at least one record');
    expect(hint.parentElement).toBe(document.body);
    expect(hint).toHaveClass('fixed', 'z-rop-tooltip');
    expect(hint).not.toHaveAttribute('popover');
    expect(screen.getByRole('button', { name: 'Export' })).toHaveAccessibleName('Export');
    // Blur hides it.
    await user.tab({ shift: true });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('Escape hides only the hint: nothing outside hears the key', async () => {
    const user = userEvent.setup();
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    render(<Demo />);
    await user.tab();
    await user.tab();
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(outside.mock.calls.filter(([event]) => (event as KeyboardEvent).key === 'Escape')).toHaveLength(0);
    // Closed, Escape is the page's again.
    await user.keyboard('{Escape}');
    expect(outside.mock.calls.filter(([event]) => (event as KeyboardEvent).key === 'Escape')).toHaveLength(1);
    document.removeEventListener('keydown', outside);
  });

  it('hover: after the delay with a fine pointer, gone when the pointer leaves; a touch enter starts nothing', () => {
    vi.useFakeTimers();
    render(<Demo />);
    const button = screen.getByRole('button', { name: 'Export' });
    fireEvent.pointerEnter(button, { pointerType: 'touch' });
    act(() => vi.advanceTimersByTime(HINT_DELAY + 50));
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerEnter(button, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(HINT_DELAY - 50));
    expect(screen.queryByRole('tooltip')).toBeNull();
    act(() => vi.advanceTimersByTime(100));
    const hint = screen.getByRole('tooltip');
    // Onto the hint: it stays (hoverable).
    fireEvent.pointerLeave(button, { pointerType: 'mouse' });
    fireEvent.pointerEnter(hint, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.pointerLeave(hint, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(500));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a tap shows it; a press elsewhere hides it; a mouse click alone shows nothing', () => {
    render(<Demo />);
    const button = screen.getByRole('button', { name: 'Export' });
    fireEvent.pointerDown(button, { pointerType: 'mouse' });
    fireEvent.click(button);
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.pointerDown(button, { pointerType: 'touch' });
    fireEvent.click(button);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Before' }), { pointerType: 'touch' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('a reason that changes while shown updates it; a reason that goes hides it and does not come back with the next one', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Demo />);
    await user.tab();
    await user.tab();
    rerender(<Demo reason="Select at most 100 records" />);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Select at most 100 records');
    rerender(<Demo reason={null} />);
    expect(screen.queryByRole('tooltip')).toBeNull();
    // A new reason while the control keeps the focus: nothing shows until the next gesture.
    rerender(<Demo reason="Select a customer first" />);
    expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  describe('a scroll', () => {
    /** The control inside a scroller, beside another scroller; `top` is where the control's box is. */
    function ScrollDemo() {
      return (
        <>
          <div data-testid="other" style={{ overflow: 'auto', height: 40 }} />
          <div data-testid="scroller" style={{ overflow: 'auto', height: 40 }}>
            <Demo />
          </div>
        </>
      );
    }
    // A 1280 x 800 viewport (jsdom's is 0 x 0): the control stays inside it at every position below.
    beforeEach(() => {
      vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1280);
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
    });
    afterEach(() => vi.restoreAllMocks());
    const at = (top: number) => {
      const button = screen.getByRole('button', { name: 'Export' });
      button.getBoundingClientRect = () => DOMRect.fromRect({ x: 20, y: top, width: 80, height: 32 });
    };
    /** Opened from the keyboard, then one task later: the gesture is over. */
    async function openSettled() {
      const user = userEvent.setup();
      render(<ScrollDemo />);
      at(100);
      await user.tab();
      await user.tab();
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    }

    it('of a scroller that holds the control, which moves it: hidden (the control is clipped or under a sticky header)', async () => {
      await openSettled();
      at(60);
      fireEvent.scroll(screen.getByTestId('scroller'));
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('of the page, which moves the control: hidden', async () => {
      await openSettled();
      at(60);
      fireEvent.scroll(document);
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('that leaves the control where it was, or of another scroller: kept', async () => {
      await openSettled();
      fireEvent.scroll(screen.getByTestId('scroller'));
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      at(60);
      fireEvent.scroll(screen.getByTestId('other'));
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });

    it('that brought the focused control into view (before the gesture is over): kept', async () => {
      render(<ScrollDemo />);
      at(300);
      // Tab onto it within one task (no `userEvent`: its wrapper waits a task at the end of every action).
      const button = screen.getByRole('button', { name: 'Export' });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' });
      act(() => button.focus());
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      // The browser scrolled the control into view right after the focus event: its scroll event follows.
      at(100);
      fireEvent.scroll(screen.getByTestId('scroller'));
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      // That event arriving after the gesture is over finds the control where it settled.
      fireEvent.scroll(screen.getByTestId('scroller'));
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
    });
  });

  describe('a move of the control with no scroll (a layout shift, a resize)', () => {
    // jsdom has no IntersectionObserver nor ResizeObserver: stubs that keep their callbacks, run by the test the way a
    // browser runs them after a layout, and record whether they were disconnected.
    const observers: { callback: (entries: Partial<IntersectionObserverEntry>[]) => void; disconnected: boolean }[] = [];
    const resizeObservers: { disconnected: boolean }[] = [];
    beforeEach(() => {
      observers.length = 0;
      resizeObservers.length = 0;
      vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1280);
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          record: (typeof observers)[number];
          constructor(callback: (typeof observers)[number]['callback']) {
            this.record = { callback, disconnected: false };
            observers.push(this.record);
          }
          observe() {}
          disconnect() {
            this.record.disconnected = true;
          }
        },
      );
      vi.stubGlobal(
        'ResizeObserver',
        class {
          record = { disconnected: false };
          constructor() {
            resizeObservers.push(this.record);
          }
          observe() {}
          unobserve() {}
          disconnect() {
            this.record.disconnected = true;
          }
        },
      );
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });
    const at = (top: number) => {
      const button = screen.getByRole('button', { name: 'Export' });
      button.getBoundingClientRect = () => DOMRect.fromRect({ x: 20, y: top, width: 80, height: 32 });
    };
    /** The browser's layout pass after the control moved: every live observer reports. */
    const layout = () => act(() => observers.filter((o) => !o.disconnected).forEach((o) => o.callback([{ intersectionRatio: 1 }])));
    async function openSettled() {
      const user = userEvent.setup();
      const view = render(
        <div data-testid="scroller" style={{ overflow: 'auto', height: 40 }}>
          <Demo />
        </div>,
      );
      at(100);
      await user.tab();
      await user.tab();
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      return { user, view };
    }

    it('content inserted above it: the hint follows it at the same gap, and stays open', async () => {
      await openSettled();
      // jsdom measures the hint 0 px high: above the control by the gap alone.
      expect(screen.getByRole('tooltip').style.top).toBe(`${100 - HINT_GAP}px`);
      at(180);
      layout();
      expect(screen.getByRole('tooltip').style.top).toBe(`${180 - HINT_GAP}px`);
      // Its new spot is the one a scroll is checked against: a scroll that leaves it there keeps the hint ...
      fireEvent.scroll(screen.getByTestId('scroller'));
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      // ... one that moves it away closes it.
      at(140);
      fireEvent.scroll(screen.getByTestId('scroller'));
      expect(screen.queryByRole('tooltip')).toBeNull();
    });

    it('content inserted above it that leaves it in the viewport: followed; that takes it out: closed, the focus stays, the next gesture shows it again', async () => {
      const { user } = await openSettled();
      // +300 px: still inside the 800 px viewport.
      at(400);
      layout();
      expect(screen.getByRole('tooltip').style.top).toBe(`${400 - HINT_GAP}px`);
      // +800 px: below the viewport. Kept inside it, the hint would stay pinned to its bottom edge, away from the control.
      at(1200);
      layout();
      expect(screen.queryByRole('tooltip')).toBeNull();
      const button = screen.getByRole('button', { name: 'Export' });
      expect(button).toHaveFocus();
      // Brought back into view, the next keyboard gesture shows it again.
      at(100);
      await user.tab({ shift: true });
      await user.tab();
      expect(button).toHaveFocus();
      expect(screen.getByRole('tooltip').style.top).toBe(`${100 - HINT_GAP}px`);
    });

    describe('the edges of the viewport (1280 x 800; the control is 80 x 32)', () => {
      /** The control's box at `left`, `top`, then the layout pass that reports it. */
      const moveTo = (left: number, top: number) => {
        const button = screen.getByRole('button', { name: 'Export' });
        button.getBoundingClientRect = () => DOMRect.fromRect({ x: left, y: top, width: 80, height: 32 });
        layout();
      };
      it.each([
        ['its top on the bottom edge (top = 800)', false, 20, 800],
        ['its top a pixel above the bottom edge (top = 799)', true, 20, 799],
        ['its bottom on the top edge (bottom = 0)', false, 20, -32],
        ['its bottom a pixel below the top edge (bottom = 1)', true, 20, -31],
        ['its left on the right edge (left = 1280)', false, 1280, 100],
        ['its left a pixel left of the right edge (left = 1279)', true, 1279, 100],
        ['its right on the left edge (right = 0)', false, -80, 100],
        ['its right a pixel right of the left edge (right = 1)', true, -79, 100],
      ] as const)('%s: shown %s', async (_, shown, left, top) => {
        await openSettled();
        moveTo(left, top);
        if (shown) expect(screen.getByRole('tooltip')).toBeInTheDocument();
        else expect(screen.queryByRole('tooltip')).toBeNull();
      });
    });

    it('a resize of the window: followed while the control stays in the viewport, closed when it leaves it', async () => {
      await openSettled();
      at(300);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.getByRole('tooltip').style.top).toBe(`${300 - HINT_GAP}px`);
      // The window made shorter than the control's top: the control is below it.
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(250);
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.queryByRole('tooltip')).toBeNull();
      expect(screen.getByRole('button', { name: 'Export' })).toHaveFocus();
    });

    it('stops following when it closes or unmounts: no observer nor scroll/resize listener left', async () => {
      const addWindow = vi.spyOn(window, 'addEventListener');
      const removeWindow = vi.spyOn(window, 'removeEventListener');
      const { user, view } = await openSettled();
      const scroller = screen.getByTestId('scroller');
      expect(observers.length).toBeGreaterThan(0);
      expect(resizeObservers.length).toBeGreaterThan(0);
      // Closed (Tab away): every observer is disconnected, and a later layout shift places nothing.
      await user.tab();
      expect(screen.queryByRole('tooltip')).toBeNull();
      expect(observers.every((o) => o.disconnected)).toBe(true);
      expect(resizeObservers.every((o) => o.disconnected)).toBe(true);
      const names = (spy: typeof addWindow) => spy.mock.calls.map(([name]) => name).filter((name) => name === 'scroll' || name === 'resize');
      expect(names(removeWindow).sort()).toEqual(names(addWindow).sort());
      // Opened again, then unmounted while shown.
      const addScroller = vi.spyOn(scroller, 'addEventListener');
      const removeScroller = vi.spyOn(scroller, 'removeEventListener');
      await user.tab({ shift: true });
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      expect(names(addScroller)).toContain('scroll');
      view.unmount();
      expect(observers.every((o) => o.disconnected)).toBe(true);
      expect(resizeObservers.every((o) => o.disconnected)).toBe(true);
      expect(names(removeWindow).sort()).toEqual(names(addWindow).sort());
      expect(names(removeScroller).sort()).toEqual(names(addScroller).sort());
    });
  });

  it('cleans up: no listener left after it closes or unmounts', async () => {
    const user = userEvent.setup();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<Demo />);
    await user.tab();
    await user.tab();
    unmount();
    const names = (spy: typeof add) => spy.mock.calls.map(([name]) => name).filter((name) => name === 'scroll' || name === 'resize' || name === 'keydown');
    expect(names(remove).sort()).toEqual(names(add).sort());
  });
});
