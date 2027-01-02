import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
    const log = (part: string) => (event: KeyboardEvent) => void seen.push(`${part}${event.repeat ? ' repeat' : ''}`);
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
    expect(seen).toEqual(['trigger repeat', 'trigger', 'item repeat', 'content repeat', 'link repeat', 'content repeat']);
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
  function OpensDialog() {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Demo>
          <MenuItem onSelect={() => setOpen(true)}>Delete…</MenuItem>
        </Demo>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Delete?</DialogTitle>
            {/* A control that keeps its keys for itself: the repeats are cancelled before they reach it. */}
            <button onKeyDown={(event) => event.stopPropagation()}>Confirm</button>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  async function openDialog(key: string) {
    render(<OpensDialog />);
    await openOn('Delete…');
    keyDown(key);
    await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
  }

  it.each(['Enter', ' '])('the repeats of "%s" are cancelled in the dialog until the key is released', async (key) => {
    await openDialog(key);
    expect(keyDown(key, true)).toBe(false);
    expect(keyDown(key, true)).toBe(false);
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
