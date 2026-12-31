import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { ToastProvider } from '../toast/ToastProvider';
import { useToast } from '../toast/use-toast';
import { keepTabInside } from './tab-guard';

// #1215. The guard alone, with no focus trap around it: as when the trap is paused. jsdom has no layout, so an element is
// laid out unless it or an ancestor is `display: none`. `userEvent` moves the focus on Tab as a browser does.
const original = Object.getOwnPropertyDescriptor(Element.prototype, 'checkVisibility');
beforeEach(() => {
  Element.prototype.checkVisibility = function (this: Element) {
    return !this.closest('[style*="display: none"]');
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (original) Object.defineProperty(Element.prototype, 'checkVisibility', original);
  else delete (Element.prototype as { checkVisibility?: unknown }).checkVisibility;
});

const el = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const focused = () => document.activeElement!.getAttribute('aria-label');
const stop = (name: string, props = {}) => <button type="button" aria-label={name} {...props} />;
const TWO = (
  <>
    <h2 tabIndex={-1} aria-label="title">
      Title
    </h2>
    <input aria-label="first" defaultValue="one" />
    {stop('middle')}
    <input aria-label="last" defaultValue="two" />
  </>
);
const ONLY = <input aria-label="only" defaultValue="one" />;
const layer = (state: string, content: ReactNode) => (
  <div data-radix-popper-content-wrapper="">
    <div data-state={state}>{content}</div>
  </div>
);

function Page({ children, onKeyDown }: { children?: ReactNode; onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void }) {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <>
      {stop('page')}
      {layer('open', stop('under'))}
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- stands for the modal panel */}
      <div
        ref={panel}
        tabIndex={-1}
        aria-label="panel"
        onKeyDown={(event) => {
          onKeyDown?.(event);
          keepTabInside(event, panel.current);
        }}
      >
        {children}
      </div>
    </>
  );
}

/** Focuses `from`, presses the keys and says what has the focus. */
async function press(from: string, keys: string) {
  el(from).focus();
  await userEvent.setup().keyboard(keys);
  return focused();
}
const TAB = '{Tab}';
const BACK = '{Shift>}{Tab}{/Shift}';

it('wraps at both edges, selects the text of the field and does not scroll', async () => {
  render(<Page>{TWO}</Page>);
  const focus = vi.spyOn(HTMLElement.prototype, 'focus');
  expect(await press('last', TAB)).toBe('first');
  expect([el('first').selectionStart, el('first').selectionEnd]).toEqual([0, 3]);
  expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
  expect(await press('first', BACK)).toBe('last');
});

it('leaves a move inside the panel to the browser and brings back one that ends outside', async () => {
  render(<Page>{TWO}</Page>);
  expect(await press('first', TAB)).toBe('middle');
  expect(await press('middle', BACK)).toBe('first');
  expect(await press('title', BACK)).toBe('title');
});

it('does not count what cannot take the focus as an edge', async () => {
  render(
    <Page>
      {stop('disabled', { disabled: true })}
      {stop('gone', { style: { display: 'none' } })}
      {stop('invisible', { style: { visibility: 'hidden' } })}
      {TWO}
      {stop('not a stop', { tabIndex: -1 })}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('first');
  expect(await press('first', BACK)).toBe('last');
});

it('keeps the focus on the only stop without selecting its text, and on a panel with no stop', async () => {
  const { rerender } = render(<Page>{ONLY}</Page>);
  el('only').setSelectionRange(1, 1);
  expect(await press('only', TAB)).toBe('only');
  expect([el('only').selectionStart, el('only').selectionEnd]).toEqual([1, 1]);
  rerender(<Page />);
  expect(await press('panel', TAB)).toBe('panel');
});

it.each(['{Alt>}{Tab}{/Alt}', '{Control>}{Tab}{/Control}', '{Meta>}{Tab}{/Meta}', 'a'])('leaves %s alone', async (keys) => {
  const prevented: boolean[] = [];
  const onKey = (event: Event) => prevented.push(event.defaultPrevented);
  window.addEventListener('keydown', onKey);
  render(<Page>{TWO}</Page>);
  await press('last', keys);
  window.removeEventListener('keydown', onKey);
  expect(prevented).not.toContain(true);
});

it('goes on from where a handler of the same key has moved the focus, also outside the panel', async () => {
  const { rerender } = render(<Page onKeyDown={() => el('first').focus()}>{TWO}</Page>);
  expect(await press('last', TAB)).toBe('middle');
  rerender(<Page onKeyDown={() => el('page').focus()}>{TWO}</Page>);
  expect(await press('last', TAB)).toBe('under');
});

it('ignores a key that React brings from a layer in a portal', async () => {
  render(
    <Page>
      {TWO}
      {createPortal(stop('above', { onKeyDown: () => el('last').focus() }), document.body)}
    </Page>,
  );
  expect(await press('above', TAB)).toBe('above');
});

it('lets Tab go from the last stop into an open popover; Shift+Tab still wraps', async () => {
  render(
    <Page>
      {TWO}
      {createPortal(layer('open', stop('in popover')), document.body)}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('in popover');
  expect(await press('first', BACK)).toBe('last');
});

it('wraps with a popover open inside the panel, with no portal', async () => {
  render(
    <Page>
      <input aria-label="first" />
      {layer('open', stop('in popover'))}
      {stop('last')}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('first');
});

// A Radix `Dialog` with `modal={false}`: no popper around it.
const plainLayer = (
  <div role="dialog" data-state="open" tabIndex={-1}>
    {stop('in layer')}
    {stop('second in layer')}
  </div>
);

it('lets Tab go from the last stop into an open layer that is not a popover', async () => {
  render(
    <Page>
      {TWO}
      {createPortal(plainLayer, document.body)}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('in layer');
});

it.each([
  ['popover', layer('open', stop('in layer'))],
  ['layer', plainLayer],
])('goes into an open %s also when a notice of the page comes before it; Shift+Tab does not', async (_, content) => {
  render(
    <Page>
      {TWO}
      {createPortal(stop('notice'), document.body)}
      {createPortal(content, document.body)}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('in layer');
  expect(await press('title', BACK)).toBe('title');
});

it('leaves a move to any stop of the open layer alone', async () => {
  render(
    <Page>
      {TWO}
      {createPortal(plainLayer, document.body)}
    </Page>,
  );
  const enter = (event: Event) => {
    event.preventDefault();
    el('second in layer').focus();
  };
  window.addEventListener('keydown', enter, { once: true });
  expect(await press('middle', TAB)).toBe('second in layer');
});

it.each([
  ['a closed layer', { role: 'dialog', 'data-state': 'closed', tabIndex: -1 }],
  ['an open element that is not a dialog', { 'data-state': 'open', tabIndex: -1 }],
  ['a dialog that is not a focus scope', { role: 'dialog', 'data-state': 'open' }],
  // Hidden from assistive technology or inert, itself or through an ancestor: not a layer that is open to the user.
  ['a dialog that is aria-hidden', { role: 'dialog', 'data-state': 'open', tabIndex: -1, 'aria-hidden': true }],
  ['a dialog that is inert', { role: 'dialog', 'data-state': 'open', tabIndex: -1, inert: true }],
])('wraps with %s after the panel', async (_, props) => {
  render(
    <Page>
      {TWO}
      {createPortal(<div {...props}>{stop('x')}</div>, document.body)}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('first');
});

it.each([
  ['aria-hidden', { 'aria-hidden': true }],
  ['inert', { inert: true }],
])('wraps with a popover inside a part of the page that is %s', async (_, props) => {
  render(
    <Page>
      {TWO}
      {createPortal(<div {...props}>{layer('open', stop('x'))}</div>, document.body)}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('first');
});

it('goes into an open alert dialog, also one that says aria-hidden="false"', async () => {
  render(
    <Page>
      {TWO}
      {createPortal(
        <div role="alertdialog" data-state="open" tabIndex={-1} aria-hidden="false">
          {stop('in layer')}
        </div>,
        document.body,
      )}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('in layer');
});

function Saved() {
  const { show } = useToast();
  useEffect(() => void show({ description: 'Saved', action: { label: 'Undo', onClick: () => {} } }), [show]);
  return null;
}

it('wraps with a toast of the library after the panel', async () => {
  render(
    <>
      <Page>{TWO}</Page>
      <ToastProvider>
        <Saved />
      </ToastProvider>
    </>,
  );
  const action = await screen.findByRole('button', { name: 'Undo' });
  expect(el('panel').compareDocumentPosition(action)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(await press('last', TAB)).toBe('first');
});

it.each([
  ['closed', stop('x')],
  ['open', 'Text only'],
])('wraps with a popover that Tab cannot enter (%s)', async (state, content) => {
  render(
    <Page>
      {TWO}
      {createPortal(layer(state, content), document.body)}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('first');
});

it('stops watching when the key goes up, even if a control stops that event', async () => {
  render(
    <Page>
      {TWO}
      {stop('control', { onKeyUp: (event: KeyboardEvent) => event.nativeEvent.stopPropagation() })}
      {stop('end')}
    </Page>,
  );
  // A Tab that moves nothing: the page prevents it after the panel has seen it.
  window.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
  expect(await press('control', TAB)).toBe('control');
  el('page').focus();
  expect(focused()).toBe('page');
});

it('leaves the focus where the application puts it in the same key press', async () => {
  render(
    <Page>
      {TWO}
      {stop('sends out', { onFocus: () => el('page').focus() })}
      {stop('end')}
    </Page>,
  );
  expect(await press('last', TAB)).toBe('page');
  // To nowhere, as when Tab goes to the browser's own controls: `body` is then the active element (not yet in jsdom).
  const focus = vi.spyOn(el('title'), 'focus');
  const leave = () => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
    el('title').blur();
  };
  window.addEventListener('keydown', leave, { once: true });
  await press('title', TAB);
  expect(focus).toHaveBeenCalledOnce();
});

it('does not move a focus that the trap has already brought back', async () => {
  render(<Page>{TWO}</Page>);
  el('title').focus();
  document.addEventListener('focusout', () => el('middle').focus(), { once: true });
  expect(await press('title', BACK)).toBe('middle');
});

it('a Dialog runs the onKeyDown of the consumer first, and leaves a key it has handled alone', async () => {
  render(
    <Dialog defaultOpen>
      <DialogContent aria-describedby={undefined} onKeyDown={(event) => event.preventDefault()}>
        <DialogTitle>Panel</DialogTitle>
        {TWO}
      </DialogContent>
    </Dialog>,
  );
  const add = vi.spyOn(window, 'addEventListener');
  expect(await press('middle', TAB)).toBe('middle');
  expect(add).not.toHaveBeenCalledWith('focusout', expect.anything(), expect.anything());
});
