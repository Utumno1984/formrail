import { NO_REASONS, withStableIds } from '../../test/helpers/no-reason';
import { fireEvent, act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useRef, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { overlayLayer } from '../overlay/layers';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { Sheet, SheetContent, SheetTitle } from '../sheet/Sheet';
import { Menu, MenuContent, MenuGroup, MenuItem, MenuLabel, MenuLinkItem, MenuSeparator, MenuTrigger, type MenuProps } from './Menu';

// jsdom lacks what Radix measures and scrolls with.
beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.hasPointerCapture ??= () => false;
  proto.setPointerCapture ??= () => undefined;
  proto.releasePointerCapture ??= () => undefined;
  proto.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

interface DemoProps extends MenuProps {
  onEdit?: (e: Event) => void;
  onDup?: (e: Event) => void;
  onDelete?: (e: Event) => void;
  disabledDup?: boolean;
}

function Demo({ onEdit, onDup, onDelete, disabledDup, ...menu }: DemoProps) {
  return (
    <Menu {...menu}>
      <MenuTrigger>Actions</MenuTrigger>
      <MenuContent>
        <MenuGroup data-testid="group">
          <MenuLabel>Edit</MenuLabel>
          <MenuItem onSelect={onEdit}>Rename</MenuItem>
          <MenuItem onSelect={onDup} disabled={disabledDup}>
            Duplicate
          </MenuItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuItem tone="danger" onSelect={onDelete}>
          Delete…
        </MenuItem>
        <MenuItem>Archive</MenuItem>
      </MenuContent>
    </Menu>
  );
}

// `hidden`: an open modal menu hides everything outside itself, the trigger included.
const trigger = () => screen.getByRole('button', { name: 'Actions', hidden: true });

// An item that opens a Dialog (or a Sheet, the same modal path) whose `returnFocusRef` is "Other", not the trigger of
// the menu.
function ItemOpensDialog({ sheet = false, closeRef }: { sheet?: boolean; closeRef?: { current: () => void } }) {
  const [dlg, setDlg] = useState(false);
  if (closeRef) closeRef.current = () => setDlg(false);
  const other = useRef<HTMLButtonElement>(null);
  if (sheet) {
    return (
      <>
        <button ref={other}>Other</button>
        <Menu>
          <MenuTrigger>Actions</MenuTrigger>
          <MenuContent>
            <MenuItem onSelect={() => setDlg(true)}>Delete…</MenuItem>
          </MenuContent>
        </Menu>
        <Sheet open={dlg} onOpenChange={setDlg}>
          <SheetContent returnFocusRef={other} aria-describedby={undefined}>
            <SheetTitle>Confirm</SheetTitle>
            <button>Inside</button>
          </SheetContent>
        </Sheet>
      </>
    );
  }
  return (
    <>
      <button ref={other}>Other</button>
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={() => setDlg(true)}>Delete…</MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dlg} onOpenChange={setDlg}>
        <DialogContent returnFocusRef={other} aria-describedby={undefined}>
          <DialogTitle>Confirm</DialogTitle>
          <button>Inside</button>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Holds every animation frame in a queue that the test releases, in the order it chooses: the frames of a loaded
 * machine, without a real delay.
 */
function holdFrames() {
  const queue = new Map<number, FrameRequestCallback>();
  let next = 1;
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    queue.set(next, cb);
    return next++;
  });
  const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    queue.delete(id);
  });
  const run = (ids: number[]) =>
    act(() => {
      for (const id of ids) {
        const cb = queue.get(id);
        queue.delete(id);
        cb?.(performance.now());
      }
    });
  return {
    pending: () => [...queue.keys()],
    run,
    /** Runs what is left (and what those frames request), then gives the real frames back. */
    release() {
      for (let i = 0; i < 10 && queue.size; i += 1) run([...queue.keys()]);
      raf.mockRestore();
      caf.mockRestore();
    },
  };
}

/**
 * Opens the menu with the pointer, chooses the item, waits for the Dialog to hold the focus and closes it from the state
 * of the application, with every frame held from the choice of the item. Returns the frames requested before the close
 * (the menu's return among them) and after it (the Dialog's return). Not with Escape: closed by a key, the Dialog gives
 * the focus back at once and there is no frame to hold (see "closed by Escape").
 */
async function closeWithHeldFrames({ sheet = false }: { sheet?: boolean } = {}) {
  const user = userEvent.setup();
  const closeRef = { current: () => undefined as void };
  render(<ItemOpensDialog sheet={sheet} closeRef={closeRef} />);
  await user.click(screen.getByRole('button', { name: 'Actions' }));
  const item = await screen.findByRole('menuitem', { name: 'Delete…' });
  const frames = holdFrames();
  await user.click(item);
  const dialog = await screen.findByRole('dialog', { name: 'Confirm' });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  const beforeClose = frames.pending();
  act(() => closeRef.current());
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // The Dialog's return is scheduled once its panel has unmounted.
  await waitFor(() => expect(frames.pending().some((id) => !beforeClose.includes(id))).toBe(true));
  const afterClose = frames.pending().filter((id) => !beforeClose.includes(id));
  const menuFrames = frames.pending().filter((id) => beforeClose.includes(id));
  expect(menuFrames.length).toBeGreaterThan(0);
  // Both returns are still pending: the close came before any frame.
  expect(document.activeElement).toBe(document.body);
  return { frames, menuFrames, dialogFrames: afterClose };
}

/** Records the focus moves on the page as names: the item, the Dialog, or the button's text. */
function recordFocus() {
  const moves: string[] = [];
  const onFocusIn = (event: FocusEvent) => {
    const el = event.target as HTMLElement;
    const name = el.getAttribute('role') === 'menuitem' ? 'item' : el.closest('[role="dialog"]') ? 'dialog' : el.textContent ?? '';
    if (moves[moves.length - 1] !== name) moves.push(name);
  };
  document.addEventListener('focusin', onFocusIn);
  return { moves, stop: () => document.removeEventListener('focusin', onFocusIn) };
}

describe('Menu', () => {
  it('has the menu button roles and names', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    expect(trigger()).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger()).not.toHaveAttribute('aria-controls');
    await user.click(trigger());
    const menu = await screen.findByRole('menu', { name: 'Actions' });
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(trigger()).toHaveAttribute('aria-controls', menu.id);
    expect(screen.getAllByRole('menuitem')).toHaveLength(4);
    expect(screen.getByRole('separator')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByText('Edit')).not.toHaveAttribute('tabindex');
  });

  it('opens from the keyboard: Enter/Space/ArrowDown on the first enabled item, ArrowUp on the last', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
    await user.keyboard('{ArrowUp}');
    expect(await screen.findByRole('menuitem', { name: 'Archive' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger()).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger()).toHaveFocus());
    await user.keyboard(' ');
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toHaveFocus();
  });

  it('first enabled item gets the focus when the first one is disabled', async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabled>One</MenuItem>
          <MenuItem>Two</MenuItem>
        </MenuContent>
      </Menu>,
    );
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('menuitem', { name: 'Two' })).toHaveFocus();
  });

  it('loop={false}: arrows stop at the first and last item instead of wrapping', async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent loop={false}>
          <MenuItem>One</MenuItem>
          <MenuItem>Two</MenuItem>
        </MenuContent>
      </Menu>,
    );
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('menuitem', { name: 'One' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Two' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Two' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'One' })).toHaveFocus();
  });

  it('arrows wrap, skip disabled items; Home/End; typeahead', async () => {
    const user = userEvent.setup();
    render(<Demo disabledDup />);
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Delete…' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'Archive' })).toHaveFocus();
    await user.keyboard('d');
    expect(screen.getByRole('menuitem', { name: 'Delete…' })).toHaveFocus();
  });

  it('calls onSelect once per click, Enter and Space, then closes and returns the focus', async () => {
    const user = userEvent.setup();
    const onDup = vi.fn();
    render(<Demo onDup={onDup} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('menuitem', { name: 'Duplicate' }));
    expect(onDup).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());

    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onDup).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(trigger()).toHaveFocus());

    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{ArrowDown} ');
    expect(onDup).toHaveBeenCalledTimes(3);
  });

  it('disabled: aria-disabled, no onSelect by click, keyboard or typeahead; respected when it changes while open', async () => {
    const user = userEvent.setup();
    const onDup = vi.fn();
    const { rerender } = render(<Demo onDup={onDup} disabledDup />);
    await user.click(trigger());
    const dup = await screen.findByRole('menuitem', { name: 'Duplicate' });
    expect(dup).toHaveAttribute('aria-disabled', 'true');
    await user.click(dup);
    // Typeahead skips the disabled item (the focus goes to "Delete…", never to "Duplicate").
    await user.keyboard('du');
    expect(dup).not.toHaveFocus();
    expect(onDup).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();

    // enabled while open, then disabled again while open
    rerender(<Demo onDup={onDup} />);
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    expect(onDup).toHaveBeenCalledTimes(1);

    await user.click(trigger());
    const dup2 = await screen.findByRole('menuitem', { name: 'Duplicate' });
    rerender(<Demo onDup={onDup} disabledDup />);
    await user.click(dup2);
    expect(onDup).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('preventDefault in onSelect keeps the menu open', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn((e: Event) => e.preventDefault());
    render(<Demo onEdit={onEdit} />);
    await user.click(trigger());
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('Escape closes and returns the focus; Tab closes the menu', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Demo />
        <button>After</button>
      </>,
    );
    trigger().focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(trigger()).toHaveFocus());
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{Tab}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('click outside closes it and returns the focus to the trigger', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    await user.click(trigger());
    await screen.findByRole('menu');
    // The body is `pointer-events: none` while a modal menu is open (that is the point): bypass the check.
    await userEvent.setup({ pointerEventsCheck: 0 }).click(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  // #463: a pointer press on the trigger does not move the focus to it (Radix prevents its default).
  it('opened by a click while another control has the focus: Escape and an item return it to the trigger', async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    render(
      <>
        <button>Save</button>
        <Demo onEdit={onEdit} />
      </>,
    );
    const save = screen.getByRole('button', { name: 'Save', hidden: true });
    await user.click(save);
    expect(save).toHaveFocus();
    await user.click(trigger());
    await screen.findByRole('menu');
    expect(save).not.toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
    await user.click(save);
    await user.click(trigger());
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('opened from the open state while another control has the focus: the focus returns to that control', async () => {
    function Controlled() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open elsewhere</button>
          <Demo open={open} onOpenChange={setOpen} />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Controlled />);
    const elsewhere = screen.getByRole('button', { name: 'Open elsewhere', hidden: true });
    // A press on the trigger that opens nothing (right button) must not make the trigger the opener
    // of a later opening from state.
    await user.pointer({ keys: '[MouseRight]', target: trigger() });
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(elsewhere);
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(elsewhere).toHaveFocus());
  });

  it('a disabled trigger opens neither by click nor by keyboard', async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <MenuTrigger disabled>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem>One</MenuItem>
        </MenuContent>
      </Menu>,
    );
    await user.click(trigger());
    expect(screen.queryByRole('menu')).toBeNull();
    trigger().focus();
    await user.keyboard('{Enter}{ArrowDown}{ArrowUp}');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a menu without enabled items opens on the panel, Escape closes, no loop', async () => {
    const user = userEvent.setup();
    render(
      <Menu>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem disabled>One</MenuItem>
        </MenuContent>
      </Menu>,
    );
    trigger().focus();
    await user.keyboard('{ArrowDown}');
    const menu = await screen.findByRole('menu');
    expect(menu).toHaveFocus();
    await user.keyboard('{ArrowDown}{ArrowUp}');
    expect(menu).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('external state: focus on the first item, aria-expanded, and the focus returns to the trigger', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open elsewhere</button>
          <Demo open={open} onOpenChange={setOpen} />
        </>
      );
    }
    render(<Controlled />);
    const elsewhere = screen.getByRole('button', { name: 'Open elsewhere' });
    await user.click(elsewhere);
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toHaveFocus();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    // The opener was the button elsewhere: the focus goes back to what had it before.
    await waitFor(() => expect(elsewhere).toHaveFocus());
  });

  it('unmounting only the trigger while open closes the menu without moving the focus to an arbitrary node', async () => {
    const onOpenChange = vi.fn();
    function Host({ showTrigger }: { showTrigger: boolean }) {
      return (
        <Menu defaultOpen onOpenChange={onOpenChange}>
          {showTrigger ? <MenuTrigger>Actions</MenuTrigger> : null}
          <MenuContent>
            <MenuItem>One</MenuItem>
          </MenuContent>
        </Menu>
      );
    }
    const { rerender } = render(<Host showTrigger />);
    await screen.findByRole('menu');
    expect(onOpenChange).not.toHaveBeenCalled(); // not closed by the initial ref attach
    rerender(<Host showTrigger={false} />);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(document.body.style.pointerEvents).not.toBe('none');
  });

  it('rapid open/close leaves no pointer-events: none on the body', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    await user.dblClick(trigger());
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(document.body.style.pointerEvents).not.toBe('none'));
  });

  it('sits on the popover layer with no literal z-index, merges className and forwards refs', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLDivElement>();
    const tref = createRef<HTMLButtonElement>();
    const iref = createRef<HTMLDivElement>();
    render(
      <Menu>
        <MenuTrigger ref={tref}>Actions</MenuTrigger>
        <MenuContent ref={ref} className="bg-rop-surface-subtle" data-x="1">
          <MenuItem ref={iref} className="font-bold" tone="danger">
            Delete…
          </MenuItem>
        </MenuContent>
      </Menu>,
    );
    await user.click(trigger());
    const menu = await screen.findByRole('menu');
    expect(ref.current).toBe(menu);
    expect(tref.current).toBe(trigger());
    expect(menu.className).toContain(overlayLayer.popover);
    expect(menu.className).not.toMatch(/\bz-\d/);
    expect(menu.className).toContain('bg-rop-surface-subtle');
    expect(menu.className).not.toContain('bg-rop-surface ');
    expect(menu).toHaveAttribute('data-x', '1');
    const item = screen.getByRole('menuitem', { name: 'Delete…' });
    expect(iref.current).toBe(item);
    expect(item.className).toContain('font-bold');
  });

  it('does not leak non-DOM props', async () => {
    const user = userEvent.setup();
    render(<Demo onDelete={() => undefined} />);
    await user.click(trigger());
    const item = await screen.findByRole('menuitem', { name: 'Delete…' });
    expect(item).not.toHaveAttribute('tone');
    expect(item).not.toHaveAttribute('onselect');
    expect(item.getAttributeNames().filter((n) => /^on/i.test(n))).toEqual([]);
    expect(item).toHaveAttribute('data-tone', 'danger');
  });

  it('a dangerous item is marked by a decorative icon after its content, with or without a reason; the others are not', () => {
    render(
      <Menu defaultOpen>
        <MenuTrigger>x</MenuTrigger>
        <MenuContent>
          <MenuItem>Copy</MenuItem>
          <MenuItem tone="danger">Delete</MenuItem>
          <MenuItem tone="danger" disabledReason="Not yours">
            Purge
          </MenuItem>
          <MenuLinkItem href="#leave" tone="danger">
            Leave
          </MenuLinkItem>
        </MenuContent>
      </Menu>,
    );
    expect(screen.getByRole('menuitem', { name: 'Copy' }).querySelector('svg')).toBeNull();
    for (const name of ['Delete', 'Purge', 'Leave']) {
      const mark = screen.getByRole('menuitem', { name }).querySelector('svg')!;
      expect(mark).toHaveAttribute('aria-hidden', 'true');
      // The bin is inside the box that gives it its room: the box follows the content.
      expect(mark.parentElement!.previousSibling).toHaveTextContent(name);
    }
  });

  it('throws a clear error outside <Menu>', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<MenuTrigger>x</MenuTrigger>)).toThrow(/must be rendered inside <Menu>/);
  });

  it('an item that opens a controlled Dialog: the dialog gets the focus and returns it to the trigger', async () => {
    const user = userEvent.setup();
    function Host() {
      const [dlg, setDlg] = useState(false);
      const tref = createRef<HTMLButtonElement>();
      return (
        <>
          <Menu>
            <MenuTrigger ref={tref}>Actions</MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setDlg(true)}>Delete…</MenuItem>
            </MenuContent>
          </Menu>
          <Dialog open={dlg} onOpenChange={setDlg}>
            <DialogContent returnFocusRef={tref}>
              <DialogTitle>Confirm</DialogTitle>
              <button>Inside</button>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Host />);
    await user.click(trigger());
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
    expect(document.body.style.pointerEvents).not.toBe('none');
  });

  it('a Dialog opened from an item gives the focus to its returnFocusRef, before the trigger of the menu', async () => {
    const user = userEvent.setup();
    function Host() {
      const [dlg, setDlg] = useState(false);
      const other = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={other}>Other</button>
          <Menu>
            <MenuTrigger>Actions</MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setDlg(true)}>Delete…</MenuItem>
            </MenuContent>
          </Menu>
          <Dialog open={dlg} onOpenChange={setDlg}>
            <DialogContent returnFocusRef={other} aria-describedby={undefined}>
              <DialogTitle>Confirm</DialogTitle>
              <button>Inside</button>
            </DialogContent>
          </Dialog>
        </>
      );
    }
    render(<Host />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirm' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus());
  });

  it('a Dialog opened from an item returns to its returnFocusRef when the frames run after Escape, menu frame first', async () => {
    const { frames, menuFrames, dialogFrames } = await closeWithHeldFrames();
    frames.run(menuFrames);
    frames.run(dialogFrames);
    frames.release();
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
  });

  it('a Dialog opened from an item returns to its returnFocusRef when the frames run after Escape, Dialog frame first', async () => {
    const { frames, menuFrames, dialogFrames } = await closeWithHeldFrames();
    frames.run(dialogFrames);
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
    frames.run(menuFrames);
    frames.release();
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
  });

  it('a Dialog opened from an item: the trigger of the menu never takes the focus in between, whatever the frame timing', async () => {
    const user = userEvent.setup();
    // Normal frames: the reference sequence.
    render(<ItemOpensDialog />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const item = await screen.findByRole('menuitem', { name: 'Delete…' });
    const normal = recordFocus();
    await user.click(item);
    const dialog = await screen.findByRole('dialog', { name: 'Confirm' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    normal.stop();
    expect(normal.moves).toEqual(['item', 'dialog', 'Other']);
    cleanup();

    // Held frames, released in both orders: the same sequence, never the trigger.
    for (const order of ['menu first', 'Dialog first'] as const) {
      const moves = recordFocus();
      const { frames, menuFrames, dialogFrames } = await closeWithHeldFrames();
      if (order === 'menu first') {
        frames.run(menuFrames);
        frames.run(dialogFrames);
      } else {
        frames.run(dialogFrames);
        frames.run(menuFrames);
      }
      frames.release();
      moves.stop();
      expect({ order, moves: moves.moves.slice(moves.moves.indexOf('item')) }).toEqual({ order, moves: normal.moves });
      expect(moves.moves).not.toContain('Actions');
      cleanup();
    }
  });

  it('a Sheet opened from an item returns to its returnFocusRef in both frame orders, never through the trigger', async () => {
    for (const order of ['menu first', 'Sheet first'] as const) {
      const moves = recordFocus();
      const { frames, menuFrames, dialogFrames } = await closeWithHeldFrames({ sheet: true });
      if (order === 'menu first') {
        frames.run(menuFrames);
        frames.run(dialogFrames);
      } else {
        frames.run(dialogFrames);
        frames.run(menuFrames);
      }
      frames.release();
      moves.stop();
      expect({ order, focus: document.activeElement?.textContent }).toEqual({ order, focus: 'Other' });
      expect(moves.moves).not.toContain('Actions');
      cleanup();
    }
  });

  // The same cases closed by Escape: the Dialog (or the Sheet) gives the focus back in the task of the key, whatever
  // the frames do.
  it.each([
    ['Dialog', 'pointer'],
    ['Dialog', 'Enter'],
    ['Sheet', 'pointer'],
    ['Sheet', 'Enter'],
  ] as const)('a %s opened from an item (%s), closed by Escape with every frame held: at once to its returnFocusRef, never through the trigger', async (panel, how) => {
    const user = userEvent.setup();
    render(<ItemOpensDialog sheet={panel === 'Sheet'} />);
    for (let i = 0; i < 2; i += 1) {
      await user.click(trigger());
      const item = await screen.findByRole('menuitem', { name: 'Delete…' });
      const frames = holdFrames();
      const moves = recordFocus();
      if (how === 'pointer') await user.click(item);
      else await user.keyboard('{ArrowDown}{Enter}');
      const dialog = await screen.findByRole('dialog', { name: 'Confirm' });
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      await user.keyboard('{Escape}');
      const other = screen.getByRole('button', { name: 'Other' });
      expect(other).toHaveFocus();
      // What was held (the return of the menu closed by the pointer) changes nothing.
      frames.release();
      moves.stop();
      expect(other).toHaveFocus();
      expect(moves.moves).toEqual(['item', 'dialog', 'Other']);
    }
  });

  it.each(['{Escape}', '{Enter}', ' '])('closed by "%s" with every frame held: the focus is back on the trigger', async (key) => {
    const user = userEvent.setup();
    render(<Demo />);
    for (let i = 0; i < 2; i += 1) {
      act(() => trigger().focus());
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
      const frames = holdFrames();
      await user.keyboard(key);
      expect(trigger()).toHaveFocus();
      expect(screen.queryByRole('menu')).toBeNull();
      frames.release();
    }
  });

  it.each([
    ['{Tab}', 'After'],
    ['{Shift>}{Tab}{/Shift}', 'Before'],
  ])('%s with every frame held: the focus moves on to "%s", never through the trigger', async (key, to) => {
    const user = userEvent.setup();
    // jsdom has no layout, so nothing would be tabbable.
    const proto = Element.prototype as { checkVisibility?: () => boolean };
    const original = Object.getOwnPropertyDescriptor(proto, 'checkVisibility');
    proto.checkVisibility = () => true;
    onTestFinished(() => (original ? void Object.defineProperty(proto, 'checkVisibility', original) : void delete proto.checkVisibility));
    render(
      <>
        <button>Before</button>
        <Demo />
        <button>After</button>
      </>,
    );
    for (let i = 0; i < 2; i += 1) {
      act(() => trigger().focus());
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
      const frames = holdFrames();
      const moves = recordFocus();
      await user.keyboard(key);
      expect(screen.getByRole('button', { name: to })).toHaveFocus();
      frames.release();
      moves.stop();
      expect(moves.moves).toEqual([to]);
    }
  });

  it('Tab with nothing tabbable after the trigger: the focus leaves the page, it does not go back to the trigger', async () => {
    const user = userEvent.setup();
    // jsdom has no layout: nothing is tabbable, as after the last control of a page.
    render(<Demo />);
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
    const frames = holdFrames();
    const moves = recordFocus();
    await user.keyboard('{Tab}');
    expect(screen.queryByRole('menu')).toBeNull();
    frames.release();
    moves.stop();
    expect(moves.moves).toEqual([]);
    expect(document.body).toHaveFocus();
  });

  it('a Tab that the application refused to close on says nothing about the next close', async () => {
    const user = userEvent.setup();
    function Host() {
      const [open, setOpen] = useState(false);
      const [refuse, setRefuse] = useState(true);
      return (
        <>
          <Demo open={open} onOpenChange={(next) => (next || !refuse) && setOpen(next)} onDup={(e) => (e.preventDefault(), setRefuse(false))} />
          <button>After</button>
        </>
      );
    }
    render(<Host />);
    act(() => trigger().focus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
    await user.keyboard('{Tab}');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  describe('Tab in a controlled menu that the application closes later', () => {
    // The application decides when the menu closes: `asked` counts what it was asked, `set` is its own state.
    let app: { asked: number; set: (open: boolean) => void; onAsk: () => void };
    function Late({ modal, target = true }: { modal?: boolean; target?: boolean }) {
      const [open, setOpen] = useState(false);
      app.set = setOpen;
      return (
        <>
          <button>Before</button>
          <Demo
            open={open}
            modal={modal}
            onOpenChange={(next) => {
              if (next) return setOpen(true);
              app.asked += 1;
              app.onAsk();
            }}
          />
          {target && <button>After</button>}
          <button>Last</button>
          <p>Text</p>
        </>
      );
    }
    const button = (name: string) => screen.getByRole('button', { name, hidden: true });
    const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)));
    const close = async () => {
      act(() => app.set(false));
      expect(screen.queryByRole('menu')).toBeNull();
      // Longer than a frame: the focus has been returned.
      await wait(50);
    };
    async function openAndTab(user: ReturnType<typeof userEvent.setup>, key = '{Tab}') {
      act(() => trigger().focus());
      await user.keyboard('{Enter}');
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
      const { asked } = app;
      await user.keyboard(key);
      expect(app.asked).toBe(asked + 1);
    }

    beforeEach(() => {
      app = { asked: 0, set: () => undefined, onAsk: () => undefined };
      // jsdom has no layout, so nothing would be tabbable.
      const proto = Element.prototype as { checkVisibility?: () => boolean };
      const original = Object.getOwnPropertyDescriptor(proto, 'checkVisibility');
      proto.checkVisibility = () => true;
      onTestFinished(() => (original ? void Object.defineProperty(proto, 'checkVisibility', original) : void delete proto.checkVisibility));
    });

    for (const modal of [true, false])
      for (const delay of [0, 100])
        it.each([
          ['{Tab}', 'After'],
          ['{Shift>}{Tab}{/Shift}', 'Before'],
        ])(`modal={${modal}}, closed ${delay} ms after %s: the focus goes to "%s", never through the trigger`, async (key, to) => {
          const user = userEvent.setup();
          render(<Late modal={modal} />);
          for (let i = 0; i < 2; i += 1) {
            app.onAsk = () => void setTimeout(() => act(() => app.set(false)), delay);
            act(() => trigger().focus());
            await user.keyboard('{Enter}');
            await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
            const moves = recordFocus();
            await user.keyboard(key);
            await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
            await wait(50);
            moves.stop();
            expect(button(to)).toHaveFocus();
            expect(moves.moves).toEqual([to]);
          }
        });

    // The application kept the menu open after Tab: what the user does next closes it, and Tab no longer counts.
    it.each([
      ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
      ['Enter on an item', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Enter}')],
      ['a click on an item', (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('menuitem', { name: 'Duplicate' }))],
      // A screen reader can press an item with a click alone.
      ['a click on an item with no press', () => Promise.resolve(act(() => screen.getByRole('menuitem', { name: 'Duplicate' }).click()))],
      ['a press outside', (user: ReturnType<typeof userEvent.setup>) => user.pointer({ keys: '[MouseLeft]', target: screen.getByText('Text') })],
      ['a press on the trigger', (user: ReturnType<typeof userEvent.setup>) => user.pointer({ keys: '[MouseLeft]', target: trigger() })],
    ] as const)('refused after Tab, then closed by %s: the focus returns to the trigger', async (_, gesture) => {
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      for (const late of [false, true]) {
        render(<Late modal={false} />);
        await openAndTab(user);
        await wait(20);
        expect(screen.getByRole('menu')).toBeInTheDocument();
        app.onAsk = () => (late ? undefined : app.set(false));
        const { asked } = app;
        const moves = recordFocus();
        await gesture(user);
        expect(app.asked).toBeGreaterThan(asked);
        if (late) await close();
        else await wait(50);
        moves.stop();
        expect(screen.queryByRole('menu')).toBeNull();
        expect(trigger()).toHaveFocus();
        expect(moves.moves).not.toContain('After');
        app.onAsk = () => undefined;
        cleanup();
      }
    });

    it('refused after Tab, closed by Escape and opened again: a close from the state returns to the trigger', async () => {
      const user = userEvent.setup();
      render(<Late />);
      await openAndTab(user);
      await user.keyboard('{Escape}');
      await close();
      expect(trigger()).toHaveFocus();
      act(() => app.set(true));
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
      await close();
      expect(trigger()).toHaveFocus();
    });

    it('closed after Tab and opened again before the focus has moved on: nothing of that Tab is left', async () => {
      const user = userEvent.setup();
      render(<Late />);
      await openAndTab(user);
      const frames = holdFrames();
      act(() => app.set(false));
      expect(document.body).toHaveFocus();
      act(() => app.set(true));
      frames.release();
      await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
      await close();
      expect(trigger()).toHaveFocus();
    });

    it.each(['removed', 'disabled'])('the control it was going to is %s before the close: the focus returns to the trigger', async (how) => {
      const user = userEvent.setup();
      const { rerender } = render(<Late />);
      await openAndTab(user);
      if (how === 'removed') rerender(<Late target={false} />);
      else (button('After') as HTMLButtonElement).disabled = true;
      await close();
      expect(trigger()).toHaveFocus();
    });

    it.each(['the user', 'the application'])('a focus that %s moved elsewhere before the close stays there', async (who) => {
      const user = userEvent.setup();
      render(<Late modal={false} />);
      await openAndTab(user);
      if (who === 'the user') await user.click(button('Last'));
      else act(() => button('Last').focus());
      const moves = recordFocus();
      await close();
      moves.stop();
      expect(button('Last')).toHaveFocus();
      expect(moves.moves).toEqual([]);
    });
  });

  it('a focus moved elsewhere after the menu closed, before its frame, stays there', async () => {
    const user = userEvent.setup();
    render(<ItemOpensDialog />);
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await screen.findByRole('menuitem', { name: 'Delete…' });
    const frames = holdFrames();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    // Nothing held the focus outside the menu when it closed; something takes it before the menu's frame runs.
    const other = screen.getByRole('button', { name: 'Other' });
    act(() => other.focus());
    frames.release();
    expect(other).toHaveFocus();
  });

  it('the same opening and closing with slow frames ends on the returnFocusRef', async () => {
    // Every frame 60 ms late, as on a loaded machine: the menu's return and the Dialog's both run after Escape.
    const raf = window.requestAnimationFrame.bind(window);
    const caf = window.cancelAnimationFrame.bind(window);
    const waiting = new Set<number>();
    const slow = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      const id = raf((t) => {
        setTimeout(() => {
          if (waiting.delete(id)) cb(t);
        }, 60);
      });
      waiting.add(id);
      return id;
    });
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      waiting.delete(id);
      caf(id);
    });
    try {
      const user = userEvent.setup();
      render(<ItemOpensDialog />);
      await user.click(screen.getByRole('button', { name: 'Actions' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Delete…' }));
      const dialog = await screen.findByRole('dialog', { name: 'Confirm' });
      await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      // Every slow frame has run (the menu's return and the Dialog's): the focus has settled.
      await waitFor(() => expect(waiting.size).toBe(0));
      expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
    } finally {
      slow.mockRestore();
      cancel.mockRestore();
    }
  });

  it('a press that opens nothing does not make a later opening from state skip the first item', async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open elsewhere</button>
          {/* A consumer that refuses the user's opening and only opens from its own button. */}
          <Demo open={open} onOpenChange={(next) => !next && setOpen(false)} />
        </>
      );
    }
    render(<Controlled />);
    await user.click(trigger()); // refused: nothing opens
    expect(screen.queryByRole('menu')).toBeNull();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    await user.click(screen.getByRole('button', { name: 'Open elsewhere' }));
    expect(await screen.findByRole('menuitem', { name: 'Rename' })).toHaveFocus();
  });

  it('a right-button press on the trigger opens nothing', async () => {
    const user = userEvent.setup();
    render(<Demo />);
    await user.pointer({ keys: '[MouseRight>]', target: trigger() });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('every MenuLabel of a group names it, each with its own id', async () => {
    render(
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuGroup data-testid="group">
            <MenuLabel>First</MenuLabel>
            <MenuLabel>Second</MenuLabel>
            <MenuItem>One</MenuItem>
          </MenuGroup>
        </MenuContent>
      </Menu>,
    );
    const group = await screen.findByTestId('group');
    const ids = group.getAttribute('aria-labelledby')!.split(' ');
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(group).toHaveAccessibleName('First Second');
  });

  it('a consumer aria-labelledby composes with the MenuLabel ids instead of replacing them', async () => {
    render(
      <>
        <span id="shared-note">Shared note</span>
        <Menu defaultOpen>
          <MenuTrigger>Actions</MenuTrigger>
          <MenuContent>
            <MenuGroup data-testid="group" aria-labelledby="shared-note">
              <MenuLabel>Edit</MenuLabel>
              <MenuItem>One</MenuItem>
            </MenuGroup>
          </MenuContent>
        </Menu>
      </>,
    );
    const group = await screen.findByTestId('group');
    const ids = group.getAttribute('aria-labelledby')!.split(' ');
    expect(ids).toHaveLength(2);
    expect(ids).toContain('shared-note');
    expect(group).toHaveAccessibleName('Edit Shared note');
  });

  it('an unstable (inline) trigger ref does not close an open menu on re-render', async () => {
    const onOpenChange = vi.fn();
    function Host({ tick }: { tick: number }) {
      return (
        <Menu defaultOpen onOpenChange={onOpenChange}>
          <MenuTrigger ref={() => undefined} data-tick={tick}>
            Actions
          </MenuTrigger>
          <MenuContent>
            <MenuItem>One</MenuItem>
          </MenuContent>
        </Menu>
      );
    }
    const { rerender } = render(<Host tick={0} />);
    await screen.findByRole('menu');
    for (let i = 1; i <= 3; i++) rerender(<Host tick={i} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('unmounting the whole open Menu does not report a closing', async () => {
    const onOpenChange = vi.fn();
    const { unmount } = render(<Demo defaultOpen onOpenChange={onOpenChange} />);
    await screen.findByRole('menu');
    unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('reports each user opening and closing once', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<Demo onOpenChange={onOpenChange} />);
    await user.click(trigger());
    await screen.findByRole('menu');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });
});

describe('MenuItem: a disabledReason that counts as none', () => {
  it.each(NO_REASONS)('$name gives the markup of no reason, and the item works', ({ value }) => {
    const activated = vi.fn();
    const menu = (props: { disabledReason?: string | false | null | undefined }) => (
      <Menu defaultOpen>
        <MenuTrigger asChild>
          <button type="button">Actions</button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={activated} {...props}>
            Billing
          </MenuItem>
        </MenuContent>
      </Menu>
    );
    render(menu({}));
    const expected = withStableIds(document.body.innerHTML);
    cleanup();
    render(menu({ disabledReason: value }));
    expect(withStableIds(document.body.innerHTML)).toBe(expected);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Billing' }));
    expect(activated).toHaveBeenCalledTimes(1);
  });
});
