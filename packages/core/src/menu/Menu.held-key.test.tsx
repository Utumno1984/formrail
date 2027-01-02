import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../confirm-dialog/ConfirmDialog';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuLinkItem, MenuTrigger, type MenuPresentation } from './Menu';

// One press of a key is one gesture (ticket #1259). A key held down: a first `keydown`, then repeats on whatever has the
// focus by then.

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  // No press goes on into the next test.
  for (const key of ['Enter', ' ']) fireEvent.keyUp(window, { key });
});

const trigger = () => screen.getByRole('button', { name: 'Actions', hidden: true });
const item = (name: string) => screen.getByRole('menuitem', { name });
const settled = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
/** `false` when the key was cancelled: the browser would do nothing with it. */
const keyDown = (key: string, repeat = false) => fireEvent.keyDown(document.activeElement!, { key, repeat });
const keyUp = (key: string) => fireEvent.keyUp(document.activeElement!, { key });

async function repeat(key: string, times = 4) {
  for (let i = 0; i < times; i += 1) {
    keyDown(key, true);
    await settled();
  }
}

async function hold(key: string) {
  keyDown(key);
  await settled();
  await repeat(key);
}

async function openOn(name: string) {
  act(() => trigger().focus());
  keyDown('ArrowDown');
  keyUp('ArrowDown');
  await settled();
  act(() => item(name).focus());
}

function Demo({ presentation = 'menu', children }: { presentation?: MenuPresentation; children: ReactNode }) {
  return (
    <Menu>
      <MenuTrigger>Actions</MenuTrigger>
      <MenuContent presentation={presentation} title="Actions">
        {children}
      </MenuContent>
    </Menu>
  );
}

const presentations = ['menu', 'sheet'] as const;
const cases = presentations.flatMap((presentation) => ['Enter', ' '].map((key) => ({ presentation, key })));

describe.each(cases)('Menu, "$key" held down ($presentation)', ({ presentation, key }) => {
  it.each(['action', 'link'])('on the trigger: opens the menu and runs nothing, the first item being: %s', async (kind) => {
    const run = vi.fn();
    render(
      <Demo presentation={presentation}>
        {kind === 'action' ? (
          <MenuItem onSelect={run}>First</MenuItem>
        ) : (
          <MenuLinkItem href="#first" onNavigate={run}>
            First
          </MenuLinkItem>
        )}
      </Demo>,
    );
    act(() => trigger().focus());
    await hold(key);
    expect(item('First')).toHaveFocus();
    expect(run).not.toHaveBeenCalled();
    // Released, a second press works at once.
    keyUp(key);
    keyDown('Enter');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it.each(['First', 'Second'])('on the %s item: runs it once, and the menu does not open again', async (name) => {
    const run = vi.fn();
    render(
      <Demo presentation={presentation}>
        <MenuItem onSelect={() => run('First')}>First</MenuItem>
        <MenuItem onSelect={() => run('Second')}>Second</MenuItem>
      </Demo>,
    );
    await openOn(name);
    await hold(key);
    expect(run.mock.calls).toEqual([[name]]);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger()).toHaveFocus();
    keyUp(key);
    keyDown(key);
    await settled();
    expect(item('First')).toHaveFocus();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('on an item that keeps the menu open: runs it once', async () => {
    const run = vi.fn((event: Event) => event.preventDefault());
    render(
      <Demo presentation={presentation}>
        <MenuItem onSelect={run}>Stay</MenuItem>
      </Demo>,
    );
    await openOn('Stay');
    await hold(key);
    expect(run).toHaveBeenCalledTimes(1);
    expect(item('Stay')).toHaveFocus();
  });

  it('on a link item: Enter navigates once, Space does nothing', async () => {
    const run = vi.fn();
    render(
      <Demo presentation={presentation}>
        <MenuLinkItem href="#page" onNavigate={run}>
          Page
        </MenuLinkItem>
      </Demo>,
    );
    await openOn('Page');
    await hold(key);
    expect(run).toHaveBeenCalledTimes(key === 'Enter' ? 1 : 0);
    expect(screen.queryByRole('menu') === null).toBe(key === 'Enter');
  });

  it('the first press was made elsewhere (the application opened the menu on it): runs nothing', async () => {
    const run = vi.fn();
    render(
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent presentation={presentation} title="Actions">
          <MenuItem onSelect={run}>First</MenuItem>
        </MenuContent>
      </Menu>,
    );
    await settled();
    expect(item('First')).toHaveFocus();
    await repeat(key);
    expect(run).not.toHaveBeenCalled();
    expect(item('First')).toHaveFocus();
  });
});

it.each(['Enter', ' '])('"%s" held down on the button that closes the panel closes it once', async (key) => {
  const onOpenChange = vi.fn();
  render(
    <Menu onOpenChange={onOpenChange}>
      <MenuTrigger>Actions</MenuTrigger>
      <MenuContent presentation="sheet" title="Actions">
        <MenuItem>First</MenuItem>
      </MenuContent>
    </Menu>,
  );
  await openOn('Close');
  await hold(key);
  expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
});

describe('Menu, the keys that are not held back', () => {
  it('an arrow held down on the trigger opens the menu and goes on through the items', async () => {
    render(
      <Demo>
        <MenuItem>One</MenuItem>
        <MenuItem>Two</MenuItem>
        <MenuItem>Three</MenuItem>
      </Demo>,
    );
    act(() => trigger().focus());
    keyDown('ArrowDown');
    await settled();
    await repeat('ArrowDown', 2);
    expect(item('Three')).toHaveFocus();
    // Also when the press began before the trigger had the focus.
    keyDown('Escape');
    await settled();
    expect(trigger()).toHaveFocus();
    await repeat('ArrowDown', 1);
    expect(item('One')).toHaveFocus();
  });

  it('typing finds an item whose text has a space', async () => {
    const run = vi.fn();
    render(
      <Demo>
        <MenuItem onSelect={run}>New order</MenuItem>
        <MenuItem onSelect={run}>New invoice</MenuItem>
      </Demo>,
    );
    await openOn('New order');
    for (const key of 'new i') {
      keyDown(key);
      keyUp(key);
    }
    await settled();
    expect(item('New invoice')).toHaveFocus();
    expect(run).not.toHaveBeenCalled();
  });

  it('the handlers of the application get every event, repeats included', async () => {
    const seen: string[] = [];
    // A repeat is noted with what the handler finds: cancelled already, or not yet.
    const log = (part: string) => (event: KeyboardEvent) =>
      void seen.push(event.repeat ? `${part} repeat, ${event.defaultPrevented ? 'cancelled' : 'not cancelled'}` : part);
    render(
      <Menu>
        <MenuTrigger onKeyDown={log('trigger')}>Actions</MenuTrigger>
        <MenuContent onKeyDown={log('content')}>
          <MenuItem onKeyDown={log('item')}>First</MenuItem>
          <MenuLinkItem href="#page" onKeyDown={log('link')}>
            Page
          </MenuLinkItem>
        </MenuContent>
      </Menu>,
    );
    act(() => trigger().focus());
    keyDown('Enter', true);
    expect(screen.queryByRole('menu')).toBeNull();
    keyDown('Enter');
    await settled();
    keyDown('Enter', true);
    act(() => item('Page').focus());
    keyDown('Enter', true);
    expect(seen).toEqual([
      'trigger repeat, not cancelled',
      'trigger',
      'item repeat, cancelled',
      'content repeat, cancelled',
      'link repeat, cancelled',
      'content repeat, cancelled',
    ]);
  });
});

it('a field of the application inside the menu keeps its repeats: a Space held down types spaces', async () => {
  render(
    <Demo>
      <input aria-label="Filter" />
      <MenuItem>First</MenuItem>
    </Demo>,
  );
  await openOn('First');
  act(() => screen.getByRole('textbox').focus());
  expect(keyDown(' ')).toBe(true);
  expect(keyDown(' ', true)).toBe(true);
});

describe('Menu, an item that opens a dialog', () => {
  function OpensDialog({ onConfirmKey }: { onConfirmKey: (event: KeyboardEvent) => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Demo>
          <MenuItem onSelect={() => setOpen(true)}>Delete…</MenuItem>
          <MenuItem onSelect={() => setOpen(true)}>Archive…</MenuItem>
        </Demo>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Delete?</DialogTitle>
            {/* A control that keeps its keys for itself: the repeats are cancelled before they reach it. */}
            <button
              onKeyDown={(event) => {
                event.stopPropagation();
                onConfirmKey(event);
              }}
            >
              Confirm
            </button>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  async function openDialog(key: string, name = 'Delete…', onConfirmKey: (event: KeyboardEvent) => void = () => undefined) {
    render(<OpensDialog onConfirmKey={onConfirmKey} />);
    await openOn(name);
    keyDown(key);
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
  }

  it.each([
    ['Enter', 'Delete…'],
    [' ', 'Delete…'],
    ['Enter', 'Archive…'],
    [' ', 'Archive…'],
  ])('the repeats of "%s" on "%s" are cancelled in the dialog until the key is released', async (key, name) => {
    const heard = vi.fn();
    await openDialog(key, name, (event) => heard(event.repeat));
    expect(keyDown(key, true)).toBe(false);
    expect(keyDown(key, true)).toBe(false);
    // Cancelled, not withheld: the control still hears them.
    expect(heard.mock.calls).toEqual([[true], [true]]);
    keyUp(key);
    // Over with the release itself, not only with the next press.
    expect(keyDown(key, true)).toBe(true);
    expect(keyDown(key)).toBe(true);
    expect(keyDown(key, true)).toBe(true);
  });

  it('another key pressed and released meanwhile changes nothing, and its own repeats are not cancelled', async () => {
    await openDialog('Enter');
    expect(keyDown(' ')).toBe(true);
    expect(keyDown(' ', true)).toBe(true);
    keyUp(' ');
    expect(keyDown('Enter', true)).toBe(false);
  });

  it('a release that was never seen: the next press ends it', async () => {
    await openDialog('Enter');
    expect(keyDown('Enter')).toBe(true);
    expect(keyDown('Enter', true)).toBe(true);
  });
});

describe('Menu, an item that opens a ConfirmDialog whose confirm button takes the focus', () => {
  // jsdom presses no button from the keyboard. As in a browser: Enter clicks on a `keydown` that was not cancelled, Space
  // on the release of a button that had such a `keydown`.
  let armed: Element | null = null;
  function down(key: string, repeat = false) {
    const target = document.activeElement!;
    if (!keyDown(key, repeat) || !(target instanceof HTMLButtonElement)) return;
    if (key === ' ') armed = target;
    else fireEvent.click(target);
  }
  function up(key: string) {
    const target = document.activeElement!;
    if (keyUp(key) && key === ' ' && armed === target) fireEvent.click(target);
    armed = null;
  }

  function OpensConfirm({ onConfirm }: { onConfirm: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Demo>
          <MenuItem onSelect={() => setOpen(true)}>Approve…</MenuItem>
        </Demo>
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          title="Approve?"
          confirmLabel="Approve order"
          tone="default"
          onConfirm={onConfirm}
        />
      </>
    );
  }

  it.each(['Enter', ' '])('"%s" held down does not confirm, a new press confirms once', async (key) => {
    const onConfirm = vi.fn();
    render(<OpensConfirm onConfirm={onConfirm} />);
    await openOn('Approve…');
    down(key);
    const confirm = () => screen.getByRole('button', { name: 'Approve order' });
    await waitFor(() => expect(confirm()).toHaveFocus());
    for (let i = 0; i < 4; i += 1) {
      down(key, true);
      await settled();
    }
    up(key);
    await settled();
    expect(onConfirm).not.toHaveBeenCalled();
    expect(confirm()).toHaveFocus();
    down(key);
    up(key);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
