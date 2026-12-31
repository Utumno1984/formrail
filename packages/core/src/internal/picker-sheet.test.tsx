import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, StrictMode, useRef, useState, type FocusEvent, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { openInGesture, PickerSheet, type PickerSheetProps } from './picker-sheet';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface HostProps extends Partial<Omit<PickerSheetProps, 'open' | 'onOpenChange' | 'search'>> {
  search?: boolean;
  onOpenChange?: (open: boolean) => void;
  onFieldFocus?: (event: FocusEvent) => void;
}

function Host({ search = true, onOpenChange, onFieldFocus, children, ...rest }: HostProps) {
  const [open, setOpen] = useState(false);
  const fieldRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  return (
    <Field label="City" name="city" error="Required" onFocus={onFieldFocus} onBlur={onFieldFocus}>
      <Input ref={fieldRef} data-testid="field" inputMode="none" onClick={() => openInGesture(() => setOpen(true), searchRef)} />
      <button type="button" onClick={() => setOpen(true)}>
        Open from code
      </button>
      <PickerSheet
        open={open}
        onOpenChange={(next) => {
          onOpenChange?.(next);
          setOpen(next);
        }}
        title="City"
        initialFocusRef={searchRef}
        returnFocusRef={fieldRef}
        search={search ? <Input ref={searchRef} type="search" aria-label="Search" /> : undefined}
        {...rest}
      >
        {children ?? (
          <button type="button" onClick={() => setOpen(false)}>
            Rome
          </button>
        )}
      </PickerSheet>
    </Field>
  );
}

const open = () => act(() => screen.getByTestId('field').click());
const panel = () => screen.getByRole('dialog', { name: 'City' });
const searchBox = () => screen.getByRole('searchbox', { name: 'Search' });

describe('PickerSheet', () => {
  it.each<[string, (node: ReactNode) => ReactNode]>([
    ['', (node) => node],
    [' in StrictMode', (node) => <StrictMode>{node}</StrictMode>],
  ])('the search has the focus on the line after the click%s, at each opening, with no scroll of the page', (_, wrap) => {
    // Outside `act` on purpose: it would run what the handler left for later.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(wrap(<Host />));
    const field = screen.getByTestId('field');
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    for (let opening = 0; opening < 2; opening += 1) {
      act(() => field.focus());
      focus.mockClear();
      field.click();
      expect(document.activeElement).toBe(searchBox());
      const onSearch = focus.mock.calls.filter((_call, i) => focus.mock.contexts[i] === searchBox());
      expect(onSearch.length).toBeGreaterThan(0);
      for (const [options] of onSearch) expect(options).toMatchObject({ preventScroll: true });
      fireEvent.keyDown(searchBox(), { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('opened from code, the focus goes to the search, or to the element that is indicated, with no scroll of the page', () => {
    render(<Host />);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    fireEvent.click(screen.getByText('Open from code'));
    expect(searchBox()).toHaveFocus();
    expect(focus.mock.calls.at(-1)).toEqual([{ preventScroll: true }]);
    cleanup();

    function Indicated() {
      const row = useRef<HTMLButtonElement>(null);
      return (
        <Host initialFocusRef={row}>
          <button type="button">Rome</button>
          <button type="button" ref={row}>
            Milan
          </button>
        </Host>
      );
    }
    render(<Indicated />);
    fireEvent.click(screen.getByText('Open from code'));
    expect(screen.getByRole('button', { name: 'Milan' })).toHaveFocus();
  });

  it('with nothing indicated the focus goes to the first thing that can take it', () => {
    render(<Host search={false} />);
    fireEvent.click(screen.getByText('Open from code'));
    expect(screen.getByRole('button', { name: 'Rome' })).toHaveFocus();
  });

  it('a search that takes the focus as it mounts keeps it', () => {
    function Page() {
      const [isOpen, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open
          </button>
          {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
          <PickerSheet open={isOpen} onOpenChange={setOpen} title="City" search={<Input autoFocus type="search" aria-label="Search" />} />
        </>
      );
    }
    render(<Page />);
    fireEvent.click(screen.getByText('Open'));
    expect(searchBox()).toHaveFocus();
  });

  it('opened again while it is leaving, the search has the focus on the line after the click', () => {
    // jsdom has no animations: Radix keeps the panel for as long as it reads the name of one.
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const style = real(element, pseudo);
      if (!element.closest('[data-state]')) return style;
      return new Proxy(style, {
        get(target, key) {
          if (key === 'animationName') return element.getAttribute('data-state') === 'closed' ? 'out' : 'in';
          const value = Reflect.get(target, key) as unknown;
          return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
      });
    });
    render(<Host />);
    open();
    const dialog = panel();
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute('data-state', 'closed');
    open();
    expect(panel()).toBe(dialog);
    expect(searchBox()).toHaveFocus();
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(searchBox(), { key: 'Escape' })],
    ['a choice, with the focus still in the search', () => fireEvent.click(screen.getByText('Rome'))],
  ])('closed with %s, the search gives the focus to the panel, not to the page', (_, close) => {
    render(<Host />);
    open();
    const dialog = panel();
    const next: (EventTarget | null)[] = [];
    searchBox().addEventListener('focusout', (event) => next.push(event.relatedTarget));
    close();
    expect(next).toEqual([dialog]);
  });

  it('closed with the focus elsewhere in the panel, the focus is not moved to the panel', () => {
    render(<Host />);
    open();
    const dialog = panel();
    const focus = vi.fn();
    dialog.addEventListener('focus', focus);
    act(() => screen.getByText('Rome').focus());
    fireEvent.click(screen.getByText('Rome'));
    expect(focus).not.toHaveBeenCalled();
  });

  it('opened by something that never had the focus, the focus goes to the field at the close', async () => {
    render(<Host />);
    // The click of a label in WebKit: the field is clicked before it is focused.
    open();
    expect(searchBox()).toHaveFocus();
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('field')).toHaveFocus());
  });

  it('openInGesture opens also when there is nothing to focus', () => {
    const show = vi.fn();
    expect(() => openInGesture(show, createRef<HTMLElement>())).not.toThrow();
    expect(show).toHaveBeenCalledTimes(1);
  });

  it.each([undefined, null, false, ''])('search and footer given as %o are no part of the panel', (nothing) => {
    const { unmount } = render(<PickerSheet open onOpenChange={() => undefined} title="City" />);
    const [plain, parts] = [panel().className, panel().querySelectorAll('*').length];
    unmount();
    render(<PickerSheet open onOpenChange={() => undefined} title="City" search={nothing} footer={nothing} />);
    expect(panel().className).toBe(plain);
    expect(panel().querySelectorAll('*')).toHaveLength(parts);
    cleanup();
    render(<PickerSheet open onOpenChange={() => undefined} title="City" search={0} footer={0} />);
    expect(panel().querySelectorAll('*')).toHaveLength(parts + 2);
  });

  it('a focus that moves in the panel is not one of the Field, and the focus is still kept in the panel', () => {
    const seen: string[] = [];
    render(<Host onFieldFocus={(event) => seen.push(`${event.type} ${(event.target as HTMLElement).dataset.testid ?? 'panel'}`)} />);
    const field = screen.getByTestId('field');
    act(() => field.focus());
    open();
    act(() => screen.getByText('Rome').focus());
    act(() => searchBox().focus());
    expect(seen).toEqual(['focus field', 'blur field']);
    // The focus trap listens on the document: it still sees a focus that leaves.
    act(() => field.focus());
    expect(searchBox()).toHaveFocus();
  });

  it('a panel that has to scroll shows its end, at the opening and each time its height changes', () => {
    const observed = new Map<Element, () => void>();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly run: () => void) {}
        observe(el: Element) {
          observed.set(el, this.run);
        }
        unobserve() {}
        disconnect = disconnect;
      },
    );
    render(<Host />);
    open();
    const dialog = panel();
    Object.defineProperty(dialog, 'scrollHeight', { value: 700 });
    act(() => observed.get(dialog)!());
    expect(dialog.scrollTop).toBe(700);
    dialog.scrollTop = 0;
    act(() => observed.get(dialog)!());
    expect(dialog.scrollTop).toBe(700);
    disconnect.mockClear();
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    // The one of the panel and the one of the list.
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('the search does not take the id, the name and the state of the Field the sheet is rendered in', () => {
    render(<Host footer={<Input aria-label="Other" />} />);
    open();
    for (const input of [searchBox(), screen.getByRole('textbox', { name: 'Other' })]) {
      for (const attribute of ['id', 'aria-labelledby', 'aria-describedby', 'aria-invalid', 'data-rop-name']) expect(input).not.toHaveAttribute(attribute);
    }
  });

  it('title, search, list and footer, in this order, and one close button named from the title', () => {
    const { unmount } = render(<Host footer={<button type="button">Done</button>} />);
    open();
    expect(panel()).toHaveAttribute('data-presentation', 'sheet');
    const parts = [screen.getByRole('heading', { name: 'City' }), searchBox(), screen.getByText('Rome'), screen.getByText('Done')];
    parts.reduce((before, after) => {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      return after;
    });
    expect(screen.getAllByRole('button', { name: /close/i })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Close: City' })).toBeInTheDocument();
    unmount();
    render(<Host closeLabel="Chiudi" />);
    open();
    expect(screen.getByRole('button', { name: 'Chiudi' })).toBeInTheDocument();
  });

  it('no attribute of its own reaches the page, and no message is logged', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const onOpenChange = vi.fn();
    render(<Host onOpenChange={onOpenChange} closeLabel="Close" />);
    open();
    for (const name of panel().getAttributeNames()) expect(name).not.toMatch(/search|footer|closelabel|initialfocus|onopen/i);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange.mock.calls).toEqual([[false]]);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});
