// One tooltip-like overlay at a time: the public `Tooltip` (Radix) and the hint of a `disabledReason` (`ReasonHint`)
// never show together, and the pointer moving from one trigger to the next opens the next one at once.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Tooltip, TOOLTIP_DEFAULT_SKIP_DELAY } from '../tooltip/Tooltip';
import { HINT_DELAY, HINT_GAP, HINT_MARGIN, placeHintBeside, ReasonHint } from './reason-hint';
import { SKIP_DELAY } from './tooltip-coordination';

beforeAll(() => {
  // jsdom has no ResizeObserver, which Radix's popper uses to measure the trigger and the content.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tooltips = () => screen.queryAllByRole('tooltip');
const texts = () => tooltips().map((node) => node.textContent);

/** "Edit" with the public `Tooltip`, then two controls with a reason hint. */
function Row({ tooltipDelay }: { tooltipDelay?: number }) {
  return (
    <>
      <Tooltip content="Edit record" delayDuration={tooltipDelay}>
        <button type="button">Edit</button>
      </Tooltip>
      <ReasonHint reason="Archived records cannot be deleted">
        <button type="button" aria-disabled="true">
          Delete
        </button>
      </ReasonHint>
      <ReasonHint reason="Only completed records can be archived">
        <button type="button" aria-disabled="true">
          Archive
        </button>
      </ReasonHint>
      <button type="button">After</button>
    </>
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const tap = (node: HTMLElement) => {
  fireEvent.pointerDown(node, { pointerType: 'touch' });
  fireEvent.click(node);
};

describe('one tooltip-like overlay at a time', () => {
  it('the skip window is the Tooltip one', () => {
    expect(SKIP_DELAY).toBe(TOOLTIP_DEFAULT_SKIP_DELAY);
  });

  it('a hint that opens closes the Tooltip open', async () => {
    const user = userEvent.setup();
    render(<Row tooltipDelay={0} />);
    await user.hover(button('Edit'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Edit record');
    // From the keyboard, with the pointer still on "Edit" (a press would close the tooltip by itself).
    button('After').focus();
    await user.tab({ shift: true });
    expect(button('Archive')).toHaveFocus();
    await waitFor(() => expect(texts()).toEqual(['Only completed records can be archived']));
  });

  it('a Tooltip that opens closes the hint open', async () => {
    const user = userEvent.setup();
    render(<Row />);
    // A tap leaves the focus where it was (on the body): Tab then reaches "Edit", whose tooltip opens through Radix.
    tap(button('Delete'));
    expect(texts()).toEqual(['Archived records cannot be deleted']);
    await user.tab();
    expect(button('Edit')).toHaveFocus();
    await waitFor(() => expect(texts()).toEqual(['Edit record']));
  });

  it('two hints: the one that opens closes the other', async () => {
    const user = userEvent.setup();
    render(<Row />);
    // "Delete" by a tap (the focus stays on the body), then "Archive" from the keyboard (no press closes the first).
    tap(button('Delete'));
    expect(texts()).toEqual(['Archived records cannot be deleted']);
    button('After').focus();
    await user.tab({ shift: true });
    expect(button('Archive')).toHaveFocus();
    expect(texts()).toEqual(['Only completed records can be archived']);
  });

  it('a hint opened by the keyboard focus gives way to a hover elsewhere, at once; the focus stays', async () => {
    const user = userEvent.setup();
    render(<Row />);
    await user.tab();
    await user.tab();
    expect(texts()).toEqual(['Archived records cannot be deleted']);
    vi.useFakeTimers();
    fireEvent.pointerEnter(button('Archive'), { pointerType: 'mouse' });
    // No hover delay: a hint is shown.
    expect(texts()).toEqual(['Only completed records can be archived']);
    expect(button('Delete')).toHaveFocus();
  });

  it('the pointer from a hint onto a Tooltip trigger: the tooltip opens at once and the hint closes', async () => {
    const user = userEvent.setup();
    // The Tooltip's own delay (500 ms by default) never runs: the move comes from a hint.
    render(<Row />);
    await user.tab();
    await user.tab();
    expect(texts()).toEqual(['Archived records cannot be deleted']);
    await user.hover(button('Edit'));
    expect(texts()).toEqual(['Edit record']);
    expect(button('Delete')).toHaveFocus();
  });

  it('the pointer from a Tooltip onto a hint trigger: the hint opens at once and the tooltip closes', async () => {
    const user = userEvent.setup();
    render(<Row tooltipDelay={0} />);
    await user.hover(button('Edit'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Edit record');
    vi.useFakeTimers();
    fireEvent.pointerEnter(button('Delete'), { pointerType: 'mouse' });
    expect(texts()).toEqual(['Archived records cannot be deleted']);
  });

  it('just after one goes, the next opens at once; once the skip window is over, after its delay', () => {
    vi.useFakeTimers();
    render(<Row />);
    const remove = button('Delete');
    const archive = button('Archive');
    tap(remove);
    // Gone (a press elsewhere): within the skip window the next hint opens on enter.
    fireEvent.pointerDown(button('After'), { pointerType: 'mouse' });
    expect(tooltips()).toHaveLength(0);
    fireEvent.pointerEnter(archive, { pointerType: 'mouse' });
    expect(texts()).toEqual(['Only completed records can be archived']);
    fireEvent.pointerDown(button('After'), { pointerType: 'mouse' });
    fireEvent.pointerLeave(archive, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(SKIP_DELAY + 10));
    fireEvent.pointerEnter(remove, { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(HINT_DELAY - 50));
    expect(tooltips()).toHaveLength(0);
    act(() => vi.advanceTimersByTime(100));
    expect(texts()).toEqual(['Archived records cannot be deleted']);
  });

  it('Escape closes the one shown, whichever it is, and nothing is left', async () => {
    const user = userEvent.setup();
    render(<Row />);
    // A hint opened by the keyboard focus, then the Tooltip by the pointer: the tooltip is the one shown.
    await user.tab();
    await user.tab();
    await user.hover(button('Edit'));
    expect(texts()).toEqual(['Edit record']);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(tooltips()).toHaveLength(0));
    // And the other way round: the hint shown, Escape closes it.
    tap(button('Archive'));
    expect(texts()).toEqual(['Only completed records can be archived']);
    await user.keyboard('{Escape}');
    expect(tooltips()).toHaveLength(0);
  });

  it('with no hint around, two Tooltips keep their own timing (a new provider each: no skip of the delay)', async () => {
    vi.useFakeTimers();
    render(
      <>
        <Tooltip content="First">
          <button type="button">One</button>
        </Tooltip>
        <Tooltip content="Second">
          <button type="button">Two</button>
        </Tooltip>
      </>,
    );
    fireEvent.pointerMove(button('One'), { pointerType: 'mouse' });
    act(() => vi.advanceTimersByTime(600));
    expect(texts()).toEqual(['First']);
    fireEvent.pointerLeave(button('One'), { pointerType: 'mouse' });
    fireEvent.pointerMove(button('Two'), { pointerType: 'mouse' });
    // Its own provider never saw "First": it waits its 500 ms, as before.
    act(() => vi.advanceTimersByTime(100));
    expect(texts()).not.toContain('Second');
    act(() => vi.advanceTimersByTime(500));
    expect(texts()).toContain('Second');
  });
});

describe('placeHintBeside', () => {
  const viewport = { width: 1000, height: 600 };
  const size = { width: 200, height: 40 };
  const control = { top: 300, height: 32 };
  const cell = { left: 800, right: 900 };

  it('on the inline-start side of the box (left), centred on the control line', () => {
    expect(placeHintBeside(control, cell, size, viewport, false)).toEqual({ top: 296, left: 800 - HINT_GAP - 200, side: 'left' });
  });

  it('on its right in RTL', () => {
    expect(placeHintBeside(control, { left: 100, right: 200 }, size, viewport, true)).toEqual({ top: 296, left: 200 + HINT_GAP, side: 'right' });
  });

  it('null when the hint does not fit whole on that side', () => {
    expect(placeHintBeside(control, { left: 150, right: 250 }, size, viewport, false)).toBeNull();
    expect(placeHintBeside(control, { left: 700, right: 800 }, size, viewport, true)).toBeNull();
  });

  it('kept inside the viewport vertically', () => {
    expect(placeHintBeside({ top: 0, height: 10 }, cell, size, viewport, false)?.top).toBe(HINT_MARGIN);
    expect(placeHintBeside({ top: 590, height: 10 }, cell, size, viewport, false)?.top).toBe(600 - HINT_MARGIN - 40);
  });
});

describe('ReasonHint preferredSide', () => {
  it('inline-start: placed beside the box of sideAnchor; without room there, above the control', async () => {
    const user = userEvent.setup();
    const rect = (left: number, top: number, width: number, height: number) =>
      ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    let cellLeft = 600;
    const cell = document.createElement('div');
    vi.spyOn(cell, 'getBoundingClientRect').mockImplementation(() => rect(cellLeft, 200, 100, 40));
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(24);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(1000);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(600);
    const { rerender } = render(
      <ReasonHint reason="Archived records cannot be deleted" preferredSide="inline-start" sideAnchor={() => cell}>
        <button type="button" aria-disabled="true">
          Delete
        </button>
      </ReasonHint>,
    );
    vi.spyOn(button('Delete'), 'getBoundingClientRect').mockReturnValue(rect(650, 204, 32, 32));
    await user.tab();
    const hint = screen.getByRole('tooltip');
    expect(hint.dataset.side).toBe('left');
    expect(hint.style.left).toBe(`${600 - HINT_GAP - 200}px`);
    expect(hint.style.top).toBe(`${204 + 16 - 12}px`);
    // No room on that side: above the control, as without the option.
    cellLeft = 100;
    rerender(
      <ReasonHint reason="Archived records cannot be deleted again" preferredSide="inline-start" sideAnchor={() => cell}>
        <button type="button" aria-disabled="true">
          Delete
        </button>
      </ReasonHint>,
    );
    expect(hint.dataset.side).toBe('top');
  });
});
