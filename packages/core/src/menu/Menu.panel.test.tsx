import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent, { PointerEventsCheckLevel } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionBar } from '../action-bar/ActionBar';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage } from '../breadcrumb/Breadcrumb';
import { Menu, MenuContent, MenuItem, MenuTrigger, type MenuContentProps, type MenuProps } from './Menu';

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

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A screen of that width, for the queries on `min-width` in px. */
function screenWidth(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /^\(min-width: (\d+)px\)$/.exec(query);
    return { matches: min ? width >= Number(min[1]) : false, addEventListener() {}, removeEventListener() {} };
  });
}

interface DemoProps extends Omit<MenuContentProps, 'ref' | 'onSelect'> {
  menu?: MenuProps;
  trigger?: ReactNode;
  name?: string;
  onSelect?: () => void;
}

function Demo({ menu, trigger = 'Actions', name, onSelect, ...content }: DemoProps) {
  return (
    <Menu {...menu}>
      <MenuTrigger aria-label={name}>{trigger}</MenuTrigger>
      <MenuContent {...content}>
        <MenuItem onSelect={onSelect}>Rename</MenuItem>
        <MenuItem onSelect={onSelect}>Copy</MenuItem>
      </MenuContent>
    </Menu>
  );
}

const trigger = () => screen.getByRole('button', { hidden: true });
// `hidden`: one of the tests is about a menu that is.
const menu = () => screen.findByRole('menu', { hidden: true });
const isPanel = async () => (await menu()).getAttribute('data-presentation') === 'sheet';

describe('MenuContent presentation', () => {
  it.each([
    [undefined, 375, false],
    ['menu', 375, false],
    ['auto', 767, true],
    ['auto', 768, false],
    ['sheet', 1280, true],
  ] as const)('%s on a screen of %ipx: panel %s', async (presentation, width, panel) => {
    screenWidth(width);
    render(<Demo presentation={presentation} title="Record" />);
    await userEvent.click(trigger());
    expect(await isPanel()).toBe(panel);
    expect(document.querySelectorAll('[data-rop-menu-panel]')).toHaveLength(panel ? 1 : 0);
    expect(screen.queryAllByRole('menuitem', { name: 'Close' })).toHaveLength(panel ? 1 : 0);
  });

  it('auto where the width is not known: the menu', async () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<Demo presentation="auto" title="Record" />);
    await userEvent.click(trigger());
    expect(await isPanel()).toBe(false);
  });

  it('is decided when the menu opens: a screen that turns changes the next opening', async () => {
    screenWidth(375);
    const { rerender } = render(<Demo presentation="auto" title="Record" />);
    await userEvent.click(trigger());
    expect(await isPanel()).toBe(true);
    const before = await menu();
    screenWidth(900);
    rerender(<Demo presentation="auto" title="Record" />);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(await menu()).toBe(before);
    expect(await isPanel()).toBe(true);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await userEvent.click(trigger());
    expect(await isPanel()).toBe(false);
  });

  it('opened from state, at mount too', async () => {
    screenWidth(375);
    render(<Demo menu={{ defaultOpen: true }} presentation="auto" title="Record" />);
    expect(await isPanel()).toBe(true);
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
  });

  it('the menu keeps its own name, and its props never reach the page', async () => {
    render(<Demo presentation="menu" title="Record" labels={{ close: 'Done' }} />);
    await userEvent.click(trigger());
    expect(screen.getByRole('menu', { name: 'Actions' })).toBe(await menu());
    for (const name of ['title', 'labels', 'presentation', 'data-presentation']) expect(await menu()).not.toHaveAttribute(name);
  });
});

describe('the panel', () => {
  const open = async (props: DemoProps = {}) => {
    render(<Demo presentation="sheet" title="Record" {...props} />);
    await userEvent.click(trigger());
    return menu();
  };

  it('is named by its visible title', async () => {
    const panel = await open();
    expect(panel).toHaveAccessibleName('Record');
    expect(within(panel).getByText('Record')).toBeInTheDocument();
    expect(panel).not.toHaveAttribute('title');
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['its text', undefined, undefined, 'Actions'],
    ['its label', undefined, 'More actions', 'More actions'],
    ['its text, with a blank title', '  ', undefined, 'Actions'],
  ])('without a title: the name of the trigger (%s), and a warning in development', async (_, title, name, expected) => {
    const panel = await open({ title, name, trigger: 'Actions' });
    expect(panel).toHaveAccessibleName(expected);
    expect(within(panel).getByText(expected)).toBeInTheDocument();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[formrail] <MenuContent>'));
  });

  it('without a title, on a trigger whose name is not a text: that name all the same', async () => {
    const panel = await open({ title: undefined, trigger: <img alt="Actions" src="data:," /> });
    expect(panel).toHaveAccessibleName('Actions');
  });

  it('auto without a title warns on a wide screen too; menu without a title does not', () => {
    const { unmount } = render(<Demo />);
    expect(warn).not.toHaveBeenCalled();
    unmount();
    screenWidth(1280);
    render(<Demo presentation="auto" />);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('closes from its button, which runs nothing and comes last', async () => {
    const onSelect = vi.fn();
    const panel = await open({ onSelect });
    expect(within(panel).getAllByRole('menuitem').map((item) => item.getAttribute('aria-label') ?? item.textContent)).toEqual(['Rename', 'Copy', 'Close']);
    await userEvent.click(within(panel).getByRole('menuitem', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onSelect).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('names that button with labels.close; a missing one is the default', async () => {
    const panel = await open({ labels: { close: 'Done' } });
    expect(within(panel).getByRole('menuitem', { name: 'Done' })).toBeInTheDocument();
    cleanup();
    expect(within(await open({ labels: {} })).getByRole('menuitem', { name: 'Close' })).toBeInTheDocument();
  });

  it('that button never takes the focus on opening nor a typed letter, but the arrow keys reach it', async () => {
    const user = userEvent.setup();
    render(<Demo presentation="sheet" title="Record" />);
    trigger().focus();
    await user.keyboard('{ArrowUp}');
    const copy = await screen.findByRole('menuitem', { name: 'Copy' });
    await waitFor(() => expect(copy).toHaveFocus());
    await user.keyboard('cl');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(copy).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Close' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus();
  });

  it('is modal even with modal={false}; the menu is not', async () => {
    await open({ menu: { modal: false } });
    expect(trigger().closest('[aria-hidden="true"]')).not.toBeNull();
    expect(trigger()).toHaveAttribute('tabindex', '-1');
    cleanup();
    await open({ menu: { modal: false }, presentation: 'menu' });
    expect(trigger().closest('[aria-hidden="true"]')).toBeNull();
  });

  // jsdom has no stylesheet: it takes the backdrop for a part of the page, which the open menu makes inert.
  const user = userEvent.setup({ pointerEventsCheck: PointerEventsCheckLevel.Never });
  const backdrop = () => document.querySelector<HTMLElement>('[data-rop-menu-panel] > [aria-hidden]')!;

  it('a click on what is behind it closes it, once, and is nobody else\'s', async () => {
    const onOpenChange = vi.fn();
    const onClick = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onClick}>
        <Demo menu={{ onOpenChange }} presentation="sheet" title="Record" />
      </div>,
    );
    await userEvent.click(trigger());
    onClick.mockClear();
    await user.pointer({ target: backdrop(), keys: '[MouseLeft>]' });
    // Not on the press: the release would reach the page.
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await user.pointer({ target: backdrop(), keys: '[/MouseLeft]' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
    expect(onClick).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('a press on what is behind it leaves the focus where it is', async () => {
    render(<Demo menu={{ defaultOpen: true }} presentation="sheet" title="Record" />);
    const first = await screen.findByRole('menuitem', { name: 'Rename' });
    await waitFor(() => expect(first).toHaveFocus());
    await user.pointer({ target: backdrop(), keys: '[MouseLeft>]' });
    expect(first).toHaveFocus();
  });

  it.each(['onPointerDownOutside', 'onInteractOutside'] as const)('%s can keep it open', async (handler) => {
    let refuse = true;
    const onOutside = vi.fn((event: Event) => {
      if (refuse) event.preventDefault();
    });
    await open({ [handler]: onOutside });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await user.click(backdrop());
    expect(onOutside).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    refuse = false;
    await user.click(backdrop());
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('a touch outside it can be refused too', async () => {
    let refuse = true;
    const onPointerDownOutside = vi.fn((event: Event) => {
      if (refuse) event.preventDefault();
    });
    await open({ onPointerDownOutside });
    // Not on the trigger, which is 0 by 0 here.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await user.pointer({ target: backdrop(), keys: '[TouchA]', coords: { clientX: 5, clientY: 5 } });
    expect(onPointerDownOutside).toHaveBeenCalledTimes(1);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    refuse = false;
    await user.pointer({ target: backdrop(), keys: '[TouchA]', coords: { clientX: 5, clientY: 5 } });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it.each(['pointerDown', 'keyDown'] as const)('the press that opens it cannot choose an item; after a %s a click can', async (next) => {
    const onSelect = vi.fn();
    render(<Demo onSelect={onSelect} presentation="sheet" title="Record" />);
    fireEvent.pointerDown(trigger(), { button: 0 });
    const rename = await screen.findByRole('menuitem', { name: 'Rename' });
    const onClick = vi.fn();
    rename.addEventListener('click', onClick);
    // Nor follow a link.
    expect(fireEvent.click(rename)).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(rename);
    expect(onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    fireEvent.pointerDown(trigger(), { button: 0 });
    const again = await screen.findByRole('menuitem', { name: 'Rename' });
    fireEvent[next](next === 'keyDown' ? again : document.body);
    fireEvent.click(again);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it('opened from state, the first click counts; and nothing is left behind when it closes', async () => {
    const onSelect = vi.fn();
    const onClick = vi.fn();
    const { rerender } = render(<Demo menu={{ open: true }} onSelect={onSelect} presentation="sheet" title="Record" />);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    rerender(<Demo menu={{ open: false }} presentation="sheet" title="Record" />);
    fireEvent.pointerDown(trigger(), { button: 0 });
    rerender(<Demo menu={{ open: true }} presentation="sheet" title="Record" />);
    await menu();
    rerender(<Demo menu={{ open: false }} presentation="sheet" title="Record" />);
    trigger().addEventListener('click', onClick);
    fireEvent.click(trigger());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a trigger out of sight does not hide it', async () => {
    const wrapper = async (props: DemoProps) => (await open(props)).closest<HTMLElement>('[data-radix-popper-content-wrapper]')!;
    const anchored = await wrapper({ hideWhenDetached: true, presentation: 'menu' });
    await waitFor(() => expect(anchored.style.visibility).toBe('hidden'));
    cleanup();
    expect((await wrapper({ hideWhenDetached: true })).style.visibility).toBe('');
  });

  it('the sizes of className are the menu ones', async () => {
    const sizes = ['max-h-40', 'max-w-40', 'min-w-40', 'w-40', 'p-3'];
    const panel = await open({ className: [...sizes, 'bg-rop-surface-subtle'].join(' ') });
    for (const size of sizes) expect(panel).not.toHaveClass(size);
    expect(panel).toHaveClass('bg-rop-surface-subtle');
    cleanup();
    expect(await open({ className: sizes.join(' '), presentation: 'menu' })).toHaveClass(...sizes);
  });

  it('follows what is visible of the screen, and stops when it closes', async () => {
    const vv = Object.assign(new EventTarget(), { offsetTop: 0, height: 400 });
    vi.stubGlobal('visualViewport', vv);
    const root = (await open()).closest<HTMLElement>('[data-rop-menu-panel]')!;
    expect(root.style.getPropertyValue('--rop-vv-h')).toBe('400px');
    vv.height = 300;
    vv.dispatchEvent(new Event('resize'));
    expect(root.style.getPropertyValue('--rop-vv-h')).toBe('300px');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    vv.height = 200;
    vv.dispatchEvent(new Event('resize'));
    expect(root.style.getPropertyValue('--rop-vv-h')).toBe('300px');
  });
});

describe('the menus of the library on a phone', () => {
  it('ActionBar: a panel with the name of the button', async () => {
    screenWidth(375);
    const actions = [
      { id: 'save', label: 'Save', onSelect: () => undefined },
      { id: 'delete', label: 'Delete', tone: 'danger' as const, onSelect: () => undefined },
    ];
    render(<ActionBar aria-label="Record" actions={actions} labels={{ more: 'Other actions', close: 'Done' }} />);
    await userEvent.click(screen.getByRole('button', { name: 'Other actions' }));
    expect(await isPanel()).toBe(true);
    expect(within(await menu()).getByText('Other actions')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Done' })).toBeInTheDocument();
    expect(warn).not.toHaveBeenCalled();
  });

  it('Breadcrumb: a panel with the name of the button', async () => {
    screenWidth(375);
    // No room: every item that may go is in the menu.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { width: this.tagName === 'OL' ? 100 : 50 } as DOMRect;
    });
    render(
      <Breadcrumb labels={{ more: 'Hidden items', close: 'Done' }}>
        {['Home', 'Area', 'Folder'].map((label) => (
          <BreadcrumbItem key={label}>
            <BreadcrumbLink href={`#${label}`}>{label}</BreadcrumbLink>
          </BreadcrumbItem>
        ))}
        <BreadcrumbItem>
          <BreadcrumbPage>Record</BreadcrumbPage>
        </BreadcrumbItem>
      </Breadcrumb>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Hidden items' }));
    expect(await isPanel()).toBe(true);
    expect(within(await menu()).getByText('Hidden items')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Done' })).toBeInTheDocument();
    expect(warn).not.toHaveBeenCalled();
  });
});
