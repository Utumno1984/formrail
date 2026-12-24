import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { Sheet, SheetContent, SheetTitle } from '../sheet/Sheet';

// #1157: the page takes the pointer while a Dialog or a Sheet plays its exit animation, and a focus moved then is not
// undone when the animation ends.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Gives the modal panels an exit animation that never ends (jsdom has no CSS): Radix's Presence reads `animationName`,
 * and the panel's safety net removes the nodes 500 ms later. Same helper as in `Sheet.touch-exit.test.tsx`.
 */
function animateModalExit() {
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = real(element, pseudo);
    const modal = element.matches('[role="dialog"]') || !!element.querySelector(':scope > [role="dialog"]');
    if (!modal) return style;
    return new Proxy(style, {
      get(target, key) {
        if (key === 'animationName') return element.getAttribute('data-state') === 'closed' ? 'rop-out' : 'rop-in';
        const value = Reflect.get(target, key) as unknown;
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
    });
  });
}

const PANELS = [
  ['Dialog', Dialog, DialogContent, DialogTitle],
  ['Sheet', Sheet, SheetContent, SheetTitle],
] as const;

describe.each(PANELS)('%s: a focus moved during the exit animation', (_name, Root, Content, Title) => {
  let close = () => {};

  function Page() {
    const [open, setOpen] = useState(false);
    close = () => setOpen(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Opener
        </button>
        <input aria-label="Field" />
        <p>Text</p>
        <Root open={open} onOpenChange={setOpen}>
          <Content aria-describedby={undefined}>
            <Title>Panel</Title>
            {/* The second one: the first has the focus already when the panel opens. */}
            <input aria-label="First inside" />
            <input aria-label="Inside" />
          </Content>
        </Root>
      </>
    );
  }

  /** Opens the panel from the opener and closes it: it is then playing its exit. */
  function openAndClose() {
    animateModalExit();
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'Opener' });
    const field = screen.getByLabelText('Field');
    act(() => opener.focus());
    fireEvent.click(opener);
    act(() => close());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    return { opener, field };
  }

  /** Waits for the panel to leave and for the frame that returns the focus. */
  async function exitEnds() {
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull(), { timeout: 3000 });
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  }

  it('stays on the field the user pressed', async () => {
    const { field } = openAndClose();
    act(() => {
      fireEvent.pointerDown(field);
      field.focus();
    });
    await exitEnds();
    expect(document.activeElement).toBe(field);
  });

  it('returns to the opener after the second press of a double click lands on the page', async () => {
    const { opener, field } = openAndClose();
    act(() => {
      fireEvent.pointerDown(field);
      fireEvent.mouseDown(field, { detail: 2 });
      field.focus();
    });
    await exitEnds();
    expect(document.activeElement).toBe(opener);
  });

  it('returns to the opener when nothing is pressed', async () => {
    const { opener } = openAndClose();
    await exitEnds();
    expect(document.activeElement).toBe(opener);
  });

  it('returns to the opener after a press that moves no focus', async () => {
    const { opener } = openAndClose();
    fireEvent.pointerDown(screen.getByText('Text'));
    await exitEnds();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves no listener of the exit on the document once the panel is closed and gone', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    openAndClose();
    await exitEnds();
    // Only the exit listens to `mousedown`.
    const listening = new Set<unknown>();
    add.mock.calls.forEach(([type, listener]) => type === 'mousedown' && listening.add(listener));
    expect(listening.size).toBeGreaterThan(0);
    remove.mock.calls.forEach(([type, listener]) => type === 'mousedown' && listening.delete(listener));
    expect(listening.size).toBe(0);
  });

  it('returns to the opener after presses inside the panel while it was open', async () => {
    animateModalExit();
    render(<Page />);
    const opener = screen.getByRole('button', { name: 'Opener' });
    act(() => opener.focus());
    fireEvent.click(opener);
    const inside = screen.getByLabelText('Inside');
    act(() => {
      fireEvent.pointerDown(inside);
      inside.focus();
    });
    act(() => close());
    await exitEnds();
    expect(document.activeElement).toBe(opener);
  });
});
