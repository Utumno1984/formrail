import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef, StrictMode, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type SyntheticEvent } from 'react';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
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
      <Input ref={fieldRef} data-testid="field" inputMode="none" onClick={(event) => openInGesture(event, () => setOpen(true), searchRef, fieldRef)} />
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

  it.each([
    ['during a composition', { isComposing: true }],
    ['right after it, as some engines send it', { keyCode: 229 }],
  ])('Escape %s is for the IME: the sheet stays; the next one closes it', (_, init) => {
    render(<Host />);
    open();
    fireEvent.keyDown(searchBox(), { key: 'Escape', ...init });
    expect(panel()).toBeInTheDocument();
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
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

  it('with no footer there is none to watch', async () => {
    const observe = vi.fn((el: unknown) => {
      if (!(el instanceof Element)) throw new TypeError('not an element');
    });
    vi.stubGlobal('ResizeObserver', class { observe = observe; disconnect() {} });
    render(<Host />);
    open();
    expect(await screen.findByRole('button', { name: 'Close: City' })).toBeInTheDocument();
    expect(observe).toHaveBeenCalled();
  });

  it('openInGesture opens also when there is nothing to focus', () => {
    const show = vi.fn();
    expect(() => openInGesture({ nativeEvent: new Event('click') } as SyntheticEvent, show, createRef<HTMLElement>(), createRef<HTMLElement>())).not.toThrow();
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
    expect(panel().querySelectorAll('*')).toHaveLength(parts + 3); // The search, the line it shares with the title, and the footer.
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

  it.each([
    ['nothing', () => document.body.focus()],
    ['another element, as a label in WebKit leaves it', () => screen.getByRole('main').focus()],
  ])('openInGesture with the focus on %s: the field takes it first, once and with no scroll, and gets it back at the close', async (_, before) => {
    const seen: string[] = [];
    render(
      <main tabIndex={-1}>
        <Host onFieldFocus={(event) => seen.push(event.type)} />
      </main>,
    );
    const field = screen.getByTestId('field');
    act(before);
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    open();
    expect(searchBox()).toHaveFocus();
    expect(focus.mock.contexts[0]).toBe(field);
    expect(focus.mock.calls[0]).toEqual([{ preventScroll: true }]);
    expect(seen).toEqual(['focus', 'blur']);
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    await waitFor(() => expect(field).toHaveFocus());
  });

  describe('a panel that has to scroll', () => {
    /** The visible heights: a panel at 0, and in it, from the top of its content, the parts below. */
    const PARTS = { close: [16, 40], link: [100, 130], search: [460, 540], list: [540, 640], row: [540, 584], far: [1000, 1044], done: [650, 690] } as const;
    const CONTENT = 700;
    const LIST_CONTENT = 600;

    /** jsdom has no layout: this one follows the two scroll positions, with the search that sticks to the top. */
    function layout() {
      const observers = new Map<Element, () => void>();
      const watched = new Map<Element, ResizeObserverOptions | undefined>();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          private readonly targets = new Set<Element>();
          constructor(private readonly run: () => void) {}
          observe(el: Element, options?: ResizeObserverOptions) {
            this.targets.add(el);
            watched.set(el, options);
            observers.set(el, () => {
              if (this.targets.has(el)) this.run();
            });
          }
          unobserve(el: Element) {
            this.targets.delete(el);
          }
          disconnect() {
            this.targets.forEach((el) => watched.delete(el));
            this.targets.clear();
          }
        },
      );
      const host = () => (
        <Host title={<button type="button">City</button>} footer={<button type="button">Done</button>}>
          <button type="button">Rome</button>
          <button type="button">Milan</button>
        </Host>
      );
      const { rerender } = render(host());
      const size = { height: 300, content: CONTENT, list: 100 };
      const scroller = (el: HTMLElement, content: () => number, visible: () => number) => {
        let position = 0;
        const max = () => Math.max(0, content() - visible());
        Object.defineProperties(el, {
          scrollHeight: { get: () => Math.max(content(), visible()) },
          clientHeight: { get: visible },
          // With less to scroll the browser takes it back, for good.
          scrollTop: { get: () => (position = Math.min(position, max())), set: (to: number) => (position = Math.max(0, Math.min(to, max()))) },
        });
      };
      open();
      const dialog = panel();
      const list = screen.getByText('Rome').parentElement!;
      const row = searchBox().parentElement!;
      scroller(dialog, () => size.content, () => size.height);
      scroller(list, () => LIST_CONTENT, () => size.list);
      list.style.overflowY = 'auto';
      const place = (el: Element, part: keyof typeof PARTS, inList = false) => {
        el.getBoundingClientRect = () => {
          const [from, to] = PARTS[part];
          let top = from - dialog.scrollTop - (inList ? list.scrollTop : 0);
          if (part === 'search') top = Math.max(top, -8);
          return new DOMRect(0, top, 100, to - from);
        };
      };
      dialog.getBoundingClientRect = () => new DOMRect(0, 0, 100, size.height);
      const close = dialog.querySelector<HTMLElement>('[data-rop-picker-close]')!;
      const done = screen.getByText('Done');
      place(close, 'close');
      place(screen.getByRole('button', { name: 'City' }), 'link');
      place(row, 'search');
      place(searchBox(), 'search');
      place(list, 'list');
      place(screen.getByText('Rome'), 'row', true);
      place(screen.getByText('Milan'), 'far', true);
      place(done, 'done');
      const resize = (height: number = size.height) => {
        size.height = height;
        act(() => observers.get(dialog)!());
      };
      /** The list gets taller or shorter in a panel that keeps its height. */
      const resizeList = (content: number) => {
        size.content = content;
        act(() => observers.get(list.parentElement!)!());
      };
      const footer = done.parentElement!;
      /** The footer gets another height, and with it what the panel has to scroll. */
      const resizeFooter = (content: number) => {
        size.content = content;
        act(() => observers.get(footer)!());
      };
      return { dialog, list, close, done, footer, size, resize, resizeList, resizeFooter, watched, rerender: () => rerender(host()) };
    }
    const focus = (el: HTMLElement) => act(() => el.focus({ preventScroll: true }));

    it('starts from its end, and comes back to it with the search focused', () => {
      const { dialog, resize } = layout();
      resize();
      expect(dialog.scrollTop).toBe(400);
      dialog.scrollTop = 0;
      resize(200);
      expect(dialog.scrollTop).toBe(500);
      // Also with the search in view already.
      dialog.scrollTop = 440;
      resize(210);
      expect(dialog.scrollTop).toBe(490);
    });

    it('stays at its end with the focus elsewhere, at each step of a keyboard that comes and goes', () => {
      const { dialog, done, resize } = layout();
      resize();
      focus(done);
      for (const height of [290, 250, 200, 250, 300]) {
        resize(height);
        expect(dialog.scrollTop).toBe(CONTENT - height);
      }
    });

    it('scrolled away from its end, it stays there when its height changes', () => {
      const { dialog, close, resize } = layout();
      resize();
      focus(close);
      dialog.scrollTop = 4;
      for (const height of [299, 250, 300]) {
        resize(height);
        expect(dialog.scrollTop).toBe(4);
      }
    });

    it('with room for everything it does not move, and the close button is in view as soon as there is not', () => {
      const { dialog, close, resize } = layout();
      resize(700);
      focus(close);
      expect(dialog.scrollTop).toBe(0);
      resize(690);
      expect(dialog.scrollTop).toBe(10);
      resize(600);
      expect(dialog.scrollTop).toBe(8);
      resize(300);
      expect(dialog.scrollTop).toBe(8);
    });

    it('the element that takes the focus is brought into view, one in view moves nothing', () => {
      const { dialog, list, close, done, resize } = layout();
      resize();
      focus(close);
      // 8px above it.
      expect(dialog.scrollTop).toBe(8);
      focus(done);
      expect(dialog.scrollTop).toBe(398);
      // All it needs is there already.
      focus(list.querySelector('button')!);
      expect(dialog.scrollTop).toBe(398);
      focus(close);
      // The search brings the end with it.
      focus(searchBox());
      expect(dialog.scrollTop).toBe(400);
      dialog.scrollTop = 390;
      focus(done);
      focus(searchBox());
      expect(dialog.scrollTop).toBe(390);
    });

    it('an element of the title, above the search, is not taken as under it', () => {
      const { dialog, resize } = layout();
      resize();
      focus(screen.getByRole('button', { name: 'City' }));
      expect(dialog.scrollTop).toBe(92);
      resize(290);
      expect(dialog.scrollTop).toBe(92);
    });

    it('a scroller in the row of the search moves by what is needed, not to its end', () => {
      const { dialog, done, resize } = layout();
      resize();
      const row = searchBox().parentElement!;
      row.style.overflowY = 'auto';
      row.scrollTop = 30;
      const { height, top } = row.getBoundingClientRect();
      searchBox().getBoundingClientRect = () => new DOMRect(0, top - 10, 100, height / 2);
      Object.defineProperty(row, 'scrollHeight', { value: 500 });
      focus(done);
      focus(searchBox());
      expect(row.scrollTop).toBe(12);
      expect(dialog.scrollTop).toBe(400);
    });

    it('an element under the search, which stays in place, is not in view', () => {
      const { dialog, done, list, resize } = layout();
      // 72px of search and 28px of list.
      resize(100);
      expect(dialog.scrollTop).toBe(600);
      focus(done);
      // Done starts at 50, under the search: it goes to 72 + 8.
      expect(dialog.scrollTop).toBe(570);
      expect(list.scrollTop).toBe(0);
    });

    it('a row out of the list is brought into view in the list', () => {
      const { dialog, list, resize } = layout();
      resize();
      focus(screen.getByText('Milan'));
      expect(list.scrollTop).toBe(412);
      expect(dialog.scrollTop).toBe(400);
      list.scrollTop = 0;
      resize();
      expect(list.scrollTop).toBe(412);
    });

    it('an element taller than its room shows its start', () => {
      const { dialog, list, resize } = layout();
      // 28px below the search, for a list of 100.
      resize(200);
      dialog.scrollTop = 430;
      focus(list.querySelector('button')!);
      dialog.scrollTop = 420;
      resize(140);
      // The row, 540 to 584, has 60px of room.
      expect(dialog.scrollTop).toBe(452);
      act(() => list.setAttribute('tabindex', '0'));
      focus(list);
      // The list, 540 to 640, is taller: its top is at the search.
      expect(dialog.scrollTop).toBe(460);
    });

    it('a focus given by a press moves nothing: the click would miss what was pressed', () => {
      const { dialog, close, done, resize } = layout();
      resize();
      fireEvent.pointerDown(done);
      focus(close);
      expect(dialog.scrollTop).toBe(400);
      fireEvent.pointerUp(done);
      focus(done);
      focus(close);
      expect(dialog.scrollTop).toBe(400);
      fireEvent.click(done);
      // The next one, not of the press, does; so does one given by the click itself, as "Clear" gives it.
      focus(done);
      focus(close);
      expect(dialog.scrollTop).toBe(8);
    });

    it('a panel that has the focus itself, or none in it, is not moved', () => {
      const { dialog, resize } = layout();
      resize();
      dialog.scrollTop = 100;
      // What is around the panel can scroll, and what has the focus is out of it.
      const around = [document.documentElement, document.body];
      for (const [i, el] of around.entries()) {
        el.style.overflowY = 'auto';
        vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 1000 * (i + 1), 100, 100));
      }
      onTestFinished(() => around.forEach((el) => el.removeAttribute('style')));
      focus(dialog);
      resize(290);
      expect(dialog.scrollTop).toBe(100);
      focus(screen.getByText('Done'));
      dialog.scrollTop = 100;
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
      resize(300);
      expect(dialog.scrollTop).toBe(100);
      expect(around.map((el) => el.scrollTop)).toEqual([0, 0]);
    });

    it('the chosen row, out of view, is in the middle at the opening and after a keyboard, until the user scrolls', () => {
      const { list, resize } = layout();
      const row = screen.getByText('Milan');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'true');
      // What has the focus is as tall as all the rows, as a list is: it must not be brought back to its start.
      const rows = screen.getByText('Rome');
      rows.getBoundingClientRect = () => new DOMRect(0, 540 - 400 - list.scrollTop, 100, 600);
      focus(rows);
      resize();
      // 1000 to 1044, in a list of 540 to 640.
      expect(list.scrollTop).toBe(432);
      row.getBoundingClientRect = () => new DOMRect(0, 1100 - 400 - list.scrollTop, 100, 44);
      resize(290);
      expect(list.scrollTop).toBe(500);
      list.scrollTop = 20;
      resize(300);
      expect(list.scrollTop).toBe(20);
    });

    /** Makes a chosen row of "Milan": where it starts in the list, how tall it is, the title of the group over it. */
    function choose(list: HTMLElement, from: number, height: number, title = 0) {
      const row = screen.getByText('Milan');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'true');
      row.style.scrollMarginTop = `${title}px`;
      row.getBoundingClientRect = () => new DOMRect(0, list.getBoundingClientRect().top + from - list.scrollTop, 100, height);
    }

    it.each([
      // In a list of 100: in the middle, unless its start would be out of view, or under the title.
      ['in the middle', 44, 0, 260 - 28],
      ['taller than the list', 130, 0, 260],
      ['with room, but not in the middle', 86, 10, 250],
      ['taller than what the title leaves', 130, 10, 250],
    ])('a chosen row, %s', (_, height, title, expected) => {
      const { list, resize } = layout();
      choose(list, 260, height, title);
      resize();
      expect(list.scrollTop).toBe(expected);
    });

    it('a chosen row in view is not moved as long as the height is the same, one under the title of its group is', () => {
      const { list, resize } = layout();
      choose(list, 260, 44);
      resize();
      expect(list.scrollTop).toBe(232);
      choose(list, 232, 90);
      resize();
      expect(list.scrollTop).toBe(232);
      choose(list, 236, 90, 10);
      resize();
      expect(list.scrollTop).toBe(226);
    });

    it('a keyboard that comes takes a chosen row in view back to the middle, until the user types; one that goes does not', () => {
      const { list, resize } = layout();
      resize();
      // 40 to 84, in a list of 100: in view, at the edge.
      choose(list, 40, 44);
      resize();
      expect(list.scrollTop).toBe(0);
      resize(290);
      expect(list.scrollTop).toBe(12);
      choose(list, 62, 44);
      resize(300);
      expect(list.scrollTop).toBe(12);
      list.scrollTop = 14;
      resize(290);
      expect(list.scrollTop).toBe(14);
      // Where it was put.
      list.scrollTop = 12;
      fireEvent.input(searchBox(), { target: { value: 'm' } });
      resize(280);
      expect(list.scrollTop).toBe(12);
    });

    describe('a press that is on', () => {
      /** The chosen row at the edge of the list, and a keyboard that comes with a finger on another row: it waits. */
      function pressed(init: PointerEventInit = {}) {
        const parts = layout();
        parts.resize();
        choose(parts.list, 40, 44);
        parts.resize();
        const row = screen.getByText('Rome');
        row.setAttribute('role', 'option');
        // No layout: a choice would close the panel.
        row.addEventListener('click', (event) => event.stopPropagation());
        vi.useFakeTimers();
        onTestFinished(() => void vi.useRealTimers());
        fireEvent.pointerDown(row, { pointerId: 1, isPrimary: true, ...init });
        parts.resize(290);
        expect(parts.list.scrollTop).toBe(0);
        const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
        return { ...parts, row, wait };
      }

      describe('a click that is for something else than what was pressed', () => {
        /** A click of a pointer, as `fireEvent.click` is one of the keyboard: `detail` is 0 there. */
        const clickOn = (el: Element, detail = 1) => {
          const heard = vi.fn();
          el.addEventListener('click', heard, { once: true });
          const isAllowed = fireEvent.click(el, { detail });
          el.removeEventListener('click', heard);
          expect(isAllowed).toBe(heard.mock.calls.length === 1);
          return isAllowed;
        };
        /** Options as they are: no button, and nothing that takes the focus. */
        const withOptions = (init?: PointerEventInit) => {
          const parts = pressed(init);
          const add = (text: string) => {
            const option = document.createElement('div');
            option.setAttribute('role', 'option');
            option.innerHTML = `<b>${text}</b><i></i>`;
            parts.list.append(option);
            return option;
          };
          const [first, second] = [add('First'), add('Second')];
          const down = (el: Element, pointerId: number, isPrimary = true) => fireEvent.pointerDown(el, { pointerId, isPrimary });
          const up = (el: Element, pointerId: number) => fireEvent.pointerUp(el, { pointerId });
          return { ...parts, first, second, down, up };
        };

        it.each(['touch', 'pen', 'mouse'])('does nothing, with a %s, and the press ends', (pointerType) => {
          const { list, row, done, up } = withOptions({ pointerType });
          up(row, 1);
          expect(clickOn(done)).toBe(false);
          expect(list.scrollTop).toBe(12);
          // The next one is not of that press.
          expect(clickOn(done)).toBe(true);
        });

        it('another option is not chosen: the list is not where the user took it', () => {
          const { list, row, first, up } = withOptions();
          up(row, 1);
          expect(clickOn(first)).toBe(false);
          expect(list.scrollTop).toBe(12);
        });

        it('two options are two controls, and the parts of one are one', () => {
          const { first, second, row, down, up } = withOptions();
          up(row, 1);
          clickOn(row);
          down(first.querySelector('b')!, 2);
          up(first, 2);
          expect(clickOn(second)).toBe(false);
          down(first.querySelector('b')!, 3);
          up(first, 3);
          expect(clickOn(first.querySelector('i')!)).toBe(true);
        });

        it('two buttons are two controls, and the search is another', () => {
          const { row, done, close, down, up } = withOptions();
          up(row, 1);
          clickOn(row);
          for (const [from, to] of [[close, done], [done, close], [searchBox(), done]] as const) {
            down(from, 2);
            up(to, 2);
            expect(clickOn(to)).toBe(false);
          }
        });

        it('what an earlier press was on does not count', () => {
          const { first, row, done, down, up, wait } = withOptions();
          up(row, 1);
          wait(400);
          down(done, 2);
          up(done, 2);
          expect(clickOn(done)).toBe(true);
          down(first, 3);
          up(done, 3);
          expect(clickOn(done)).toBe(false);
        });

        it('a click with no pointer is done, also during a press and while its click may come', () => {
          const { row, done, up } = withOptions();
          expect(clickOn(done, 0)).toBe(true);
          up(row, 1);
          expect(clickOn(done, 0)).toBe(true);
        });

        it('a click that no press came before is done, and so is one after the wait', () => {
          const { row, done, close, up, wait } = withOptions();
          up(row, 1);
          wait(400);
          expect(clickOn(done)).toBe(true);
          expect(clickOn(close)).toBe(true);
        });

        it('a finger beside a button, on nothing: the click that the browser gives it is done, if the button was there and has not moved; the one of a row never is', () => {
          const { list, footer, done, first, row, down, up } = withOptions();
          const place = done.getBoundingClientRect.bind(done);
          let moved = [0, 0];
          done.getBoundingClientRect = () => {
            const { left, top, width, height } = place();
            return new DOMRect(left + moved[0]!, top + moved[1]!, width, height);
          };
          up(row, 1);
          clickOn(row);
          const beside = (control: Element, meanwhile?: () => void) => {
            down(list, 2);
            meanwhile?.();
            up(list, 2);
            return clickOn(control);
          };
          expect(beside(done)).toBe(true);
          expect(beside(done, () => (moved = [0.5, 0.5]))).toBe(true);
          for (const to of [[1.5, 0.5], [0.5, -0.5]]) {
            moved = [0.5, 0.5];
            expect(beside(done, () => (moved = to))).toBe(false);
          }
          // "Clear" comes with a value from outside.
          const clear = document.createElement('button');
          expect(beside(clear, () => footer.append(clear))).toBe(false);
          expect(beside(clear)).toBe(true);
          // A row that has just come, and one that was there; also one that can take the focus.
          expect(beside(first)).toBe(false);
          first.tabIndex = -1;
          expect(beside(first)).toBe(false);
          // An iPhone: the press is on the footer, just above "Clear", and the click on the row that is cut there.
          down(footer, 2);
          up(footer, 2);
          expect(clickOn(first)).toBe(false);
          // The same press, and the click on the button.
          down(footer, 2);
          up(footer, 2);
          expect(clickOn(done)).toBe(true);
          // A second finger does not say where the button was when the first came down.
          down(list, 3);
          moved = [0.5, 20];
          down(list, 4, false);
          up(list, 4);
          up(list, 3);
          expect(clickOn(done)).toBe(false);
        });

        it('two quick taps, the click of the first after the second has started or ended', () => {
          const { first, second, row, down, up } = withOptions();
          up(row, 1);
          clickOn(row);
          down(first, 2);
          up(first, 2);
          down(second, 3);
          up(second, 3);
          expect(clickOn(first)).toBe(true);
          expect(clickOn(second)).toBe(true);
        });

        it('a second finger on something else stops neither', () => {
          for (const isFirst of [true, false]) {
            const { first, second, row, down, up } = withOptions();
            up(row, 1);
            clickOn(row);
            down(first, 2);
            down(second, 3, false);
            up(second, 3);
            up(first, 2);
            expect(clickOn(isFirst ? first : second)).toBe(true);
            cleanup();
          }
        });
      });

      it('released with no click: what waited is done once the click can no longer come', () => {
        const { list, row, wait } = pressed();
        wait(5000);
        expect(list.scrollTop).toBe(0);
        fireEvent.pointerUp(row, { pointerId: 1 });
        wait(399);
        expect(list.scrollTop).toBe(0);
        wait(1);
        expect(list.scrollTop).toBe(12);
      });

      it('the click of something else than an option ends it at once', () => {
        const { dialog, list, done, wait } = pressed();
        fireEvent.pointerUp(done, { pointerId: 1 });
        fireEvent.click(done);
        expect(list.scrollTop).toBe(12);
        // Once: nothing is left for later.
        list.scrollTop = 12;
        dialog.scrollTop = 0;
        wait(1000);
        expect(dialog.scrollTop).toBe(0);
      });

      it.each([
        ['one that can be chosen: the list stays, also as the keyboard goes on', 'false', 0],
        ['one that cannot: it goes', 'true', 12],
      ])('the click of an option, %s', (_, disabled, expected) => {
        const { dialog, list, row, resize } = pressed();
        row.setAttribute('aria-disabled', disabled);
        fireEvent.pointerUp(row, { pointerId: 1 });
        fireEvent.click(row);
        expect(list.scrollTop).toBe(expected);
        // The panel did what it had to.
        expect(dialog.scrollTop).toBe(410);
        resize(280);
        expect(list.scrollTop).toBe(expected);
      });

      it('a choice while nothing waits is no scroll: a keyboard that comes later takes the chosen row to the middle', () => {
        const { list, row, resize } = pressed();
        fireEvent.pointerUp(screen.getByText('Done'), { pointerId: 1 });
        fireEvent.click(screen.getByText('Done'));
        fireEvent.pointerDown(row, { pointerId: 2, isPrimary: true });
        fireEvent.pointerUp(row, { pointerId: 2 });
        fireEvent.click(row);
        choose(list, 62, 44);
        resize(280);
        expect(list.scrollTop).toBe(34);
      });

      it('a finger that goes on to scroll: the panel follows, the list is where the user takes it', () => {
        const { dialog, list, row, resize } = pressed();
        fireEvent.pointerCancel(row, { pointerId: 1 });
        expect(dialog.scrollTop).toBe(410);
        resize(280);
        expect(dialog.scrollTop).toBe(420);
        expect(list.scrollTop).toBe(0);
      });

      it.each([
        ['mouse', 12],
        ['pen', 12],
        ['touch', 0],
      ])('the menu of the browser, with a %s: it ends any press but the one of a finger', (pointerType, expected) => {
        const { list, row } = pressed({ pointerType });
        fireEvent.contextMenu(row);
        expect(list.scrollTop).toBe(expected);
      });

      it.each([
        ['pointerUp', 1, 2],
        ['pointerUp', 2, 1],
        ['pointerCancel', 1, 2],
        ['pointerCancel', 2, 1],
      ] as const)('two fingers: the %s of number %i is not the end, as long as number %i is down', (type, first, last) => {
        const { list, row, done, wait } = pressed();
        fireEvent.pointerDown(done, { pointerId: 2, isPrimary: false });
        fireEvent[type](row, { pointerId: first });
        // Of a keyboard, with a finger down.
        fireEvent.click(done);
        wait(1000);
        expect(list.scrollTop).toBe(0);
        // Out of the panel, or on a row that is gone.
        fireEvent.pointerUp(document.body, { pointerId: last });
        wait(400);
        expect(list.scrollTop).toBe(12);
      });

      it('a finger that scrolls out of the panel says nothing about the list', () => {
        const { list, row, resize } = pressed();
        fireEvent.pointerUp(row, { pointerId: 1 });
        fireEvent.click(screen.getByText('Done'));
        choose(list, 62, 44);
        fireEvent.pointerCancel(document.body, { pointerId: 9 });
        resize(280);
        expect(list.scrollTop).toBe(34);
      });

      it('a press again before the end of the wait is waited for too', () => {
        const { list, row, wait } = pressed();
        fireEvent.pointerUp(row, { pointerId: 1 });
        wait(200);
        fireEvent.pointerDown(row, { pointerId: 2, isPrimary: true });
        wait(1000);
        expect(list.scrollTop).toBe(0);
        fireEvent.pointerUp(row, { pointerId: 2 });
        wait(400);
        expect(list.scrollTop).toBe(12);
      });

      it('one whose end nobody saw is over at the next first finger', () => {
        const { list, row, wait } = pressed();
        fireEvent.pointerDown(row, { pointerId: 2, isPrimary: true });
        fireEvent.pointerUp(row, { pointerId: 2 });
        wait(400);
        expect(list.scrollTop).toBe(12);
      });

      it('the list and the footer that change height wait as well', () => {
        const { dialog, list, row, resizeList, resizeFooter, wait } = pressed();
        fireEvent.pointerUp(row, { pointerId: 1 });
        wait(400);
        expect(dialog.scrollTop).toBe(410);
        for (const [i, change] of [resizeList, resizeFooter].entries()) {
          fireEvent.pointerDown(row, { pointerId: 3, isPrimary: true });
          const content = CONTENT + 50 * (i + 1);
          change(content);
          expect(dialog.scrollTop).toBe(content - 50 - 290);
          fireEvent.pointerUp(row, { pointerId: 3 });
          wait(400);
          expect(dialog.scrollTop).toBe(content - 290);
        }
        expect(list.scrollTop).toBe(12);
      });

      it('closed in the meantime: nothing of it is left', () => {
        const heard: unknown[] = [];
        const name = (target: EventTarget, type: string, handler: unknown) => `${target === document ? 'document' : 'panel'} ${type} ${(handler as () => void).name}`;
        const add = vi.spyOn(EventTarget.prototype, 'addEventListener');
        const { dialog, row, wait } = pressed();
        const ours = add.mock.calls.flatMap(([type, handler, capture], i) => {
          const target = add.mock.contexts[i] as EventTarget;
          return capture === true && /^on(Down|Series|Up|Cancel|Click|Menu)$/.test((handler as () => void).name) ? [[target, type, handler] as const] : [];
        });
        expect(ours.map((one) => name(...one))).toEqual(['panel pointerdown onDown', 'document pointerdown onSeries', 'document mousedown onSeries', 'document pointerup onUp', 'document pointercancel onCancel', 'document click onClick', 'document contextmenu onMenu']);
        const remove = vi.spyOn(EventTarget.prototype, 'removeEventListener');
        fireEvent.pointerUp(row, { pointerId: 1 });
        fireEvent.keyDown(searchBox(), { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        for (const [target, type, handler] of ours) {
          if (remove.mock.calls.some(([t, h, capture], i) => remove.mock.contexts[i] === target && t === type && h === handler && capture === true)) heard.push(type);
        }
        expect(heard).toEqual(['pointerdown', 'pointerdown', 'mousedown', 'pointerup', 'pointercancel', 'click', 'contextmenu']);
        const before = dialog.scrollTop;
        wait(1000);
        expect(dialog.scrollTop).toBe(before);
      });
    });

    describe('the size that the parts have with a keyboard', () => {
      function withKeyboard() {
        const view = Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight, offsetTop: 0 });
        vi.stubGlobal('visualViewport', view);
        const keyboard = (height: number) =>
          act(() => {
            view.height = window.innerHeight - height;
            view.dispatchEvent(new Event('resize'));
          });
        const parts = layout();
        const down = (pointerId = 1) => fireEvent.pointerDown(screen.getByText('Done'), { pointerId, isPrimary: true });
        const up = (pointerId = 1) => fireEvent.pointerUp(screen.getByText('Done'), { pointerId });
        vi.useFakeTimers();
        onTestFinished(() => void vi.useRealTimers());
        return { ...parts, keyboard, down, up };
      }

      it('comes after the press', () => {
        const { keyboard, down, up } = withKeyboard();
        down();
        keyboard(300);
        expect(panel()).not.toHaveAttribute('data-keyboard');
        up();
        fireEvent.click(screen.getByText('Done'));
        expect(panel()).toHaveAttribute('data-keyboard');
      });

      it('closed with a press that is on, or whose click may still come: the next opening has its own', () => {
        const { keyboard, down, up } = withKeyboard();
        down();
        keyboard(300);
        up();
        fireEvent.keyDown(searchBox(), { key: 'Escape' });
        expect(screen.queryByRole('dialog')).toBeNull();
        keyboard(0);
        open();
        expect(panel()).not.toHaveAttribute('data-keyboard');
        // The wait of the press before is over too: it does not end this one.
        act(() => vi.advanceTimersByTime(200));
        down(2);
        keyboard(200);
        act(() => vi.advanceTimersByTime(1000));
        expect(panel()).not.toHaveAttribute('data-keyboard');
      });

      it('closed with something that waits for a press: the end of a press in the next opening does not do it', () => {
        const { keyboard, down, up } = withKeyboard();
        down();
        keyboard(300);
        fireEvent.keyDown(searchBox(), { key: 'Escape' });
        keyboard(0);
        open();
        down(2);
        up(2);
        fireEvent.click(screen.getByText('Done'));
        expect(panel()).not.toHaveAttribute('data-keyboard');
      });

      it('a press that starts just before they have it: the chosen row waits for its end', () => {
        const { list, resize, keyboard, down, up } = withKeyboard();
        resize();
        choose(list, 40, 44);
        resize();
        down();
        keyboard(300);
        up();
        act(() => {
          vi.advanceTimersByTime(400);
          down(2);
        });
        expect(panel()).toHaveAttribute('data-keyboard');
        expect(list.scrollTop).toBe(0);
        up(2);
        act(() => vi.advanceTimersByTime(400));
        expect(list.scrollTop).toBe(12);
      });
    });

    it('the parts that get smaller a moment after the panel leave the chosen row in the middle', () => {
      const view = Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight, offsetTop: 0 });
      vi.stubGlobal('visualViewport', view);
      const { dialog, list, resize, rerender } = layout();
      const keyboard = (height: number) =>
        act(() => {
          view.height = window.innerHeight - height;
          view.dispatchEvent(new Event('resize'));
        });
      resize();
      choose(list, 40, 44);
      resize();
      keyboard(300);
      expect(dialog).toHaveAttribute('data-keyboard');
      expect(list.scrollTop).toBe(12);
      // Only when it comes: not with a choice, nor when it goes.
      choose(list, 50, 44);
      rerender();
      expect(list.scrollTop).toBe(12);
      keyboard(0);
      expect(dialog).not.toHaveAttribute('data-keyboard');
      expect(list.scrollTop).toBe(12);
    });

    it('a list taken back because it has less to scroll is not one the user scrolled', () => {
      const { list, size, resize } = layout();
      choose(list, 556, 44);
      resize();
      expect(list.scrollTop).toBe(500);
      size.list = 300;
      resize(500);
      expect(list.scrollTop).toBe(300);
      size.list = 100;
      resize();
      resize(300);
      expect(list.scrollTop).toBe(500);
    });

    it('a footer that takes another line leaves the last action in view, if it was there or if the user is typing', () => {
      const { dialog, done, footer, resize, resizeFooter } = layout();
      // 16px below the last action, and 34 of safe area.
      footer.style.paddingBottom = '16px';
      Object.defineProperty(dialog.lastElementChild!, 'offsetHeight', { value: 34 });
      resize();
      dialog.scrollTop = 100;
      resizeFooter(CONTENT + 50);
      expect(dialog.scrollTop).toBe(450);
      focus(done);
      // The last one is out of view by more than half a pixel, and stays so.
      for (const [away, expected] of [
        [50, 500],
        [52, 398],
      ] as const) {
        resizeFooter(CONTENT + 50);
        dialog.scrollTop = 450 - away;
        resizeFooter(CONTENT + 100);
        expect(dialog.scrollTop, `${away}px from the end`).toBe(expected);
      }
      // That was an end of 500: 440 is a place the user took it to.
      dialog.scrollTop = 440;
      resizeFooter(CONTENT + 150);
      expect(dialog.scrollTop).toBe(440);
    });

    it('a footer that got smaller has taken the panel to its new end: from there another line is followed', () => {
      const { dialog, done, resize, resizeFooter } = layout();
      resize();
      focus(done);
      resizeFooter(CONTENT - 12);
      expect(dialog.scrollTop).toBe(388);
      resizeFooter(CONTENT + 50);
      expect(dialog.scrollTop).toBe(450);
    });

    it('the part of the list that is under the search has no row, as long as it is there', () => {
      const { dialog, list, resize } = layout();
      resize();
      expect(list.style.paddingTop).toBe('');
      // The list starts at 540 - 600, and the search ends at 72.
      resize(100);
      expect([list.style.paddingTop, list.style.scrollPaddingTop]).toEqual(['132px', '132px']);
      expect(list).toHaveAttribute('data-rop-picker-low');
      dialog.scrollTop = 560;
      fireEvent.scroll(dialog);
      expect(list.style.paddingTop).toBe('92px');
      dialog.scrollTop = 470;
      fireEvent.scroll(dialog);
      expect(list.style.paddingTop).toBe('2px');
      dialog.scrollTop = 468.5;
      fireEvent.scroll(dialog);
      expect(list.style.paddingTop).toBe('');
      expect(list).not.toHaveAttribute('data-rop-picker-low');
      // The edge of the panel, where nothing stays below it.
      dialog.scrollTop = 560;
      searchBox().parentElement!.getBoundingClientRect = () => new DOMRect(0, -100, 100, 80);
      fireEvent.scroll(dialog);
      expect(list.style.paddingTop).toBe('20px');
      const removed = vi.spyOn(dialog, 'removeEventListener');
      fireEvent.keyDown(searchBox(), { key: 'Escape' });
      expect(removed.mock.calls.filter(([type]) => type === 'scroll')).toHaveLength(1);
    });

    it('a chosen row is placed in what is left of the list by the search', () => {
      const { list, resize } = layout();
      choose(list, 260, 80);
      // The list is 40 to 140, and the search ends at 72.
      resize(200);
      expect(list.style.paddingTop).toBe('32px');
      // In the middle of 68px it would start above: its start is at 72.
      expect(list.scrollTop).toBe(228);
    });

    it('a list that has the focus, below the part of it that is covered, stays where it is', () => {
      const { list, resize } = layout();
      const rows = screen.getByText('Rome');
      // As tall as all the rows, and after the padding.
      rows.getBoundingClientRect = () => new DOMRect(0, list.getBoundingClientRect().top + (parseFloat(list.style.paddingTop) || 0) - list.scrollTop, 100, 600);
      focus(rows);
      resize(200);
      expect(list.style.paddingTop).toBe('32px');
      expect(list.scrollTop).toBe(0);
    });

    it('typing brings the panel to its end, where the search is whole; an input elsewhere does not', () => {
      const { dialog, resize } = layout();
      resize();
      dialog.scrollTop = 0;
      fireEvent.input(screen.getByText('Done'));
      expect(dialog.scrollTop).toBe(0);
      fireEvent.input(searchBox(), { target: { value: 'm' } });
      expect(dialog.scrollTop).toBe(400);
    });

    it('a list that changes height takes the panel to its end while the user is typing, and only then', () => {
      const { dialog, list, done, resize, resizeList } = layout();
      resize();
      for (const content of [650, CONTENT]) {
        dialog.scrollTop = 340;
        resizeList(content);
        expect(dialog.scrollTop).toBe(content - 300);
      }
      // The part under the search is measured again at once: the list starts at 540 - 400, and the search ends at 150.
      searchBox().parentElement!.getBoundingClientRect = () => new DOMRect(0, 100, 100, 50);
      resizeList(CONTENT);
      expect(list.style.paddingTop).toBe('10px');
      focus(done);
      dialog.scrollTop = 395;
      for (const content of [CONTENT + 50, CONTENT]) {
        resizeList(content);
        expect(dialog.scrollTop).toBe(395);
      }
    });

    it('a list that changes height does not bring the chosen row back to the middle', () => {
      const { list, resize, resizeList } = layout();
      resize();
      choose(list, 260, 44);
      resizeList(650);
      expect(list.scrollTop).toBe(0);
    });

    it('once the list has changed height while typing, the end is the new one', () => {
      const { dialog, done, resize, resizeList } = layout();
      resize();
      resizeList(650);
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(done);
      dialog.scrollTop = 350;
      resize(290);
      expect(dialog.scrollTop).toBe(360);
    });

    it('at its end with the focus elsewhere, a list that changes height moves nothing', () => {
      const { dialog, done, resize, resizeList } = layout();
      resize();
      focus(done);
      expect(dialog.scrollTop).toBe(400);
      resizeList(CONTENT + 50);
      expect(dialog.scrollTop).toBe(400);
    });

    it('the end is the one of the last height, also when the panel was away from it', () => {
      const { dialog, resize } = layout();
      resize();
      focus(dialog);
      dialog.scrollTop = 395;
      resize(200);
      // The end is now 500: this is a place the user took it to.
      dialog.scrollTop = 450;
      resize(210);
      expect(dialog.scrollTop).toBe(450);
    });

    it('is not watched any more once closed', () => {
      const { dialog, list, footer, resize, resizeList, watched } = layout();
      resize();
      const parts = [dialog, list.parentElement!, footer];
      expect(parts.map((el) => watched.has(el))).toEqual([true, true, true]);
      // The keyboard changes the padding of the footer and not what is in it.
      expect(watched.get(footer)).toEqual({ box: 'border-box' });
      const search = searchBox();
      const removed = vi.spyOn(dialog, 'removeEventListener');
      fireEvent.keyDown(search, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(parts.map((el) => watched.has(el))).toEqual([false, false, false]);
      expect(removed.mock.calls.filter(([type]) => type === 'input')).toHaveLength(1);
      resize(200);
      vi.spyOn(document, 'activeElement', 'get').mockReturnValue(search);
      resizeList(CONTENT + 50);
      expect(dialog.scrollTop).toBe(400);
    });
  });

  describe('a double tap on the field: the panel comes under the second tap', () => {
    const PLACE = [100, 100] as const;
    /** What a pointer does at a time and a place. `false`: its default was prevented. Later than the clock of the page, which the Sheet reads. */
    const send = (type: string, el: Element, timeStamp: number, [clientX, clientY]: readonly [number, number], init: object = {}) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY, detail: type === 'click' ? 1 : 0 });
      for (const [key, value] of Object.entries({ timeStamp: 1e8 + timeStamp, pointerId: 7, isPrimary: true, pointerType: 'touch', ...init })) Object.defineProperty(event, key, { value });
      return fireEvent(el, event);
    };
    const tap = (el: Element, time: number, place: readonly [number, number] = PLACE, init?: object) => {
      send('pointerdown', el, time, place, init);
      send('pointerup', el, time + 10, place, init);
      const keepsFocus = !send('mousedown', el, time + 11, place, init);
      return { keepsFocus, isDone: send('click', el, time + 11, place, init) };
    };
    const NOTHING = { keepsFocus: true, isDone: false };
    const DONE = { keepsFocus: false, isDone: true };
    const setup = async () => {
      const pressed = vi.fn();
      // jsdom has none, and without it the panel watches nothing.
      vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
      render(
        <Host footer={<button type="button">Done</button>}>
          <div role="option" aria-selected="false" tabIndex={-1} onClick={pressed} onKeyDown={pressed}>
            Rome
          </div>
        </Host>,
      );
      send('click', screen.getByTestId('field'), 1000, PLACE);
      // Radix listens to the page outside the panel a moment later.
      await act(() => new Promise((resolve) => setTimeout(resolve)));
      return { pressed, rome: screen.getByText('Rome') };
    };
    const isOpen = () => screen.queryByRole('dialog') !== null;

    it.each(['touch', 'pen', 'mouse'])('the second tap of a %s does nothing: on a row, a button, the search, the page above', async (pointerType) => {
      const { pressed, rome } = await setup();
      const backdrop = panel().previousElementSibling!;
      // All of them still in the series: each one follows the other by less than 500 ms.
      let time = 1000;
      for (const el of [rome, screen.getByText('Done'), screen.getByRole('button', { name: 'Close: City' }), searchBox(), backdrop]) {
        time += 300;
        expect(tap(el, time, PLACE, { pointerType }), el.outerHTML.slice(0, 80)).toEqual(NOTHING);
        await act(() => new Promise((resolve) => setTimeout(resolve)));
        expect(isOpen()).toBe(true);
      }
      expect(pressed).not.toHaveBeenCalled();
      // A tap of its own.
      expect(tap(rome, time + 600, PLACE, { pointerType })).toEqual(DONE);
      expect(pressed).toHaveBeenCalledTimes(1);
      tap(backdrop, time + 700, [300, 10], { pointerType });
      await act(() => new Promise((resolve) => setTimeout(resolve)));
      expect(isOpen()).toBe(false);
    });

    it.each([
      [1499, 100, 100, false],
      [1500, 100, 100, true],
      [1040, 124, 76, false],
      [1040, 125, 100, true],
      [1040, 100, 75, true],
      // No place: a script, or an assistive technology.
      [1040, 0, 0, true],
    ])('a tap at %i ms, at %i,%i, after the one at 1000 ms at 100,100, chooses: %s', async (time, x, y, chooses) => {
      const { pressed, rome } = await setup();
      expect(tap(rome, time, [x, y])).toEqual(chooses ? DONE : NOTHING);
      expect(pressed).toHaveBeenCalledTimes(chooses ? 1 : 0);
    });

    it('a second tap held still, and one that came down before the panel did', async () => {
      const { pressed, rome } = await setup();
      // Only its end is in the panel.
      send('pointerup', rome, 1040, PLACE);
      expect(send('click', rome, 1041, PLACE)).toBe(false);
      send('pointerdown', rome, 1400, PLACE);
      send('pointerup', rome, 1900, PLACE);
      expect(send('click', rome, 1901, PLACE)).toBe(false);
      expect(pressed).not.toHaveBeenCalled();
    });

    it('a click with no pointer (`detail` 0) is done at once', async () => {
      const { pressed, rome } = await setup();
      send('click', rome, 1040, PLACE, { detail: 0 });
      expect(pressed).toHaveBeenCalledTimes(1);
    });

    it('each opening has its own, and one that no pointer made has none', async () => {
      const { pressed, rome } = await setup();
      fireEvent.keyDown(searchBox(), { key: 'Escape' });
      await waitFor(() => expect(isOpen()).toBe(false));
      send('click', screen.getByTestId('field'), 5000, PLACE);
      expect(tap(screen.getByText('Rome'), 5200)).toEqual(NOTHING);
      fireEvent.keyDown(searchBox(), { key: 'Escape' });
      await waitFor(() => expect(isOpen()).toBe(false));
      act(() => openInGesture({ nativeEvent: new KeyboardEvent('keydown') } as unknown as SyntheticEvent, () => undefined, createRef(), createRef()));
      fireEvent.click(screen.getByText('Open from code'));
      await act(() => new Promise((resolve) => setTimeout(resolve)));
      expect(tap(screen.getByText('Rome'), 5300)).toEqual(DONE);
      expect(rome).not.toBeInTheDocument();
      expect(pressed).toHaveBeenCalledTimes(1);
    });
  });

  describe('a key on the list', () => {
    const press = (from: HTMLElement, key: string, init = {}) => {
      act(() => from.focus());
      fireEvent.keyDown(from, { key, ...init });
      return document.activeElement === searchBox();
    };

    it('a character goes to the search, with no scroll; a command, a space and a key that is taken do not', () => {
      render(
        <Host footer={<button type="button">Done</button>}>
          <button type="button">Rome</button>
          <button type="button" onKeyDown={(event) => event.preventDefault()}>
            Milan
          </button>
        </Host>,
      );
      open();
      const row = screen.getByText('Rome');
      for (const key of ['ArrowDown', 'Enter', ' ']) expect(press(row, key), key).toBe(false);
      for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) expect(press(row, 'a', { [modifier]: true }), modifier).toBe(false);
      expect(press(screen.getByText('Milan'), 'a')).toBe(false);
      expect(press(screen.getByText('Done'), 'a')).toBe(false);
      act(() => row.focus());
      const focus = vi.spyOn(HTMLElement.prototype, 'focus');
      fireEvent.keyDown(row, { key: 'a' });
      expect(searchBox()).toHaveFocus();
      expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    });

    it('with no search it stays', () => {
      render(<Host search={false} />);
      fireEvent.click(screen.getByText('Open from code'));
      const row = screen.getByText('Rome');
      fireEvent.keyDown(row, { key: 'a' });
      expect(row).toHaveFocus();
    });
  });

  it('a list that takes the focus itself has no scroller to stop at before it', () => {
    const { rerender } = render(<Host listTakesFocus />);
    open();
    expect(screen.getByText('Rome').parentElement).toHaveAttribute('tabindex', '-1');
    rerender(<Host />);
    expect(screen.getByText('Rome').parentElement).not.toHaveAttribute('tabindex');
  });

  it('the search does not take the id, the name and the state of the Field the sheet is rendered in', () => {
    render(<Host footer={<Input aria-label="Other" />} />);
    open();
    for (const input of [searchBox(), screen.getByRole('textbox', { name: 'Other' })]) {
      for (const attribute of ['id', 'aria-labelledby', 'aria-describedby', 'aria-invalid', 'data-rop-name']) expect(input).not.toHaveAttribute(attribute);
    }
  });

  it('a keyboard that is up counts only with a search, the one that brings it', () => {
    vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight - 300, offsetTop: 0 }));
    const { unmount } = render(<Host />);
    open();
    expect(panel()).toHaveAttribute('data-keyboard');
    unmount();
    render(<Host search={false} />);
    open();
    expect(panel()).not.toHaveAttribute('data-keyboard');
  });

  it('closed with the keyboard up and no animation, the next opening starts without the size of a keyboard', () => {
    const view = Object.assign(new EventTarget(), { scale: 1, height: window.innerHeight - 300, offsetTop: 0 });
    vi.stubGlobal('visualViewport', view);
    const mounted: boolean[] = [];
    function Probe() {
      const ref = useRef<HTMLSpanElement>(null);
      useLayoutEffect(() => void mounted.push(ref.current!.closest('[role="dialog"]')!.hasAttribute('data-keyboard')), []);
      return <span ref={ref} />;
    }
    render(
      <Host>
        <Probe />
      </Host>,
    );
    open();
    expect(panel()).toHaveAttribute('data-keyboard');
    fireEvent.keyDown(searchBox(), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => {
      view.height = window.innerHeight;
      view.dispatchEvent(new Event('resize'));
    });
    open();
    expect(mounted).toEqual([false, false]);
  });

  it('the last row has room below it only where nothing else comes after: no search and no footer', () => {
    const room = (props: HostProps) => {
      render(<Host {...props} />);
      open();
      const { className } = screen.getByText('Rome').parentElement!;
      cleanup();
      return className.split(' ').includes('pb-[16px]');
    };
    const footer = <button type="button">Done</button>;
    expect([room({ search: false }), room({ search: false, footer }), room({}), room({ footer })]).toEqual([true, false, false, false]);
  });

  it('title, search, list and footer, in this order, and one close button named from the title', async () => {
    const { unmount } = render(<Host footer={<button type="button">Done</button>} />);
    open();
    expect(panel()).toHaveAttribute('data-presentation', 'sheet');
    const parts = [screen.getByRole('heading', { name: 'City' }), searchBox(), screen.getByText('Rome'), screen.getByText('Done')];
    parts.reduce((before, after) => {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      return after;
    });
    expect(screen.getAllByRole('button', { name: /close/i })).toHaveLength(1);
    expect(await screen.findByRole('button', { name: 'Close: City' })).toBeInTheDocument();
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
