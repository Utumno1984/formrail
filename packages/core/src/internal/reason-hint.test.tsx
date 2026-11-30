// #775: the internal hint of a `disabledReason` (Button, TabsTrigger, AccordionItem, inline row actions): its placement,
// and when it shows and goes. jsdom has no `showPopover`: these tests run the fallback (a fixed box on the `tooltip`
// level); the top layer is covered by the e2e tests in a real browser.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HINT_DELAY, HINT_GAP, HINT_MARGIN, placeHint, ReasonHint } from './reason-hint';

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
