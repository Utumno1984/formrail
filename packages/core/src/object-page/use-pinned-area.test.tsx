import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYBOARD_INSET_EVENT } from '../internal/keyboard-inset';
import { ObjectPage } from './ObjectPage';
import { ObjectPageHeader } from './ObjectPageHeader';
import { ObjectPageSection } from './ObjectPageSection';
import { headerSplit, pickArrangement } from './use-pinned-area';

describe('pickArrangement: the first arrangement within 40% of the scroller', () => {
  it.each([
    // header, bar, scroller, expected
    [52, 47, 248, 'both'], // cap 99.2, pinned 99
    [53, 47, 250, 'both'], // exactly the cap (100)
    [54, 47, 250, 'header'], // 101, one px over: the bar gives way
    [100, 47, 250, 'header'], // the header alone, exactly the cap
    [101, 47, 250, 'bar'],
    [100, 0, 250, 'both'], // no bar
    [101, 0, 250, 'bar'],
    [0, 47, 600, 'bar'], // no header
    [52, 47, 0, 'bar'], // hidden page: nothing fits
  ] as const)('header %d, bar %d in %d: %s', (header, bar, scroller, expected) => {
    expect(pickArrangement(header, bar, scroller)).toBe(expected);
  });
});

describe('headerSplit: what scrolls away', () => {
  const sizes = { title: 32, subtitle: 24, actions: 36, gap: 4 };
  it('actions below the title: the subtitle and its gap', () => {
    expect(headerSplit(sizes, false)).toEqual({ away: 24, room: 0 });
  });
  it('actions beside, taller than the title by the gap at most: what leaves them whole', () => {
    expect(headerSplit(sizes, true)).toEqual({ away: 20, room: 0 });
    expect(headerSplit({ ...sizes, title: 40 }, true)).toEqual({ away: 24, room: 0 });
  });
  it('actions beside, much taller: room under the subtitle, so that it still goes behind the title', () => {
    expect(headerSplit({ ...sizes, actions: 50 }, true)).toEqual({ away: 20, room: 14 });
  });
  it('no subtitle: nothing', () => {
    expect(headerSplit({ ...sizes, subtitle: 0, actions: 80 }, true)).toEqual({ away: 0, room: 0 });
  });
});

describe('usePinnedArea', () => {
  let heights: Record<string, number>;
  let clientHeight: number;
  let scrollerBottom: number;
  let fieldTop: number;
  let resized: (() => void)[];

  beforeEach(() => {
    heights = { NAV: 47, title: 32, subtitle: 20, actions: 36 };
    clientHeight = 600;
    scrollerBottom = 600;
    fieldTop = 300;
    resized = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    // jsdom has no layout: actions below the title, 12px apart, in a header with 1rem and 0.5rem of padding.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const box = (top: number, bottom: number) => ({ height: bottom - top, top, bottom, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
      if (this.matches('[data-object-page-scroller]')) return box(0, scrollerBottom);
      if (this.matches('[data-testid="field"]')) return box(fieldTop, fieldTop + 40);
      const has = (part: string) => !!document.querySelector(`[data-part="${part}"]`);
      const identity = heights.title! + (has('subtitle') ? 4 + heights.subtitle! : 0);
      const header = this.matches('[data-testid="header"]');
      const inner = this.querySelector<HTMLElement>(':scope > [data-part]')?.dataset.part;
      let height = heights[this.tagName] ?? 0;
      if (header) height = 24 + identity + (has('actions') ? 12 + heights.actions! : 0);
      else if (this.parentElement?.matches('[data-testid="header"]')) height = this === this.parentElement.firstElementChild ? identity : heights.actions!;
      else if (inner === 'subtitle') height = heights.subtitle!;
      else if (this.querySelector('h1') && this.parentElement?.parentElement?.matches('[data-testid="header"]')) height = heights.title!;
      return { height, top: 0, bottom: height, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => clientHeight);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window, 'visualViewport');
  });

  function Page({ sections = 2, subtitle = true, actions = true, field = false }: { sections?: number; subtitle?: boolean; actions?: boolean; field?: boolean }) {
    return (
      <ObjectPage>
        <ObjectPageHeader
          data-testid="header"
          style={{ paddingTop: 16, paddingBottom: 8 }}
          title="Record"
          subtitle={subtitle ? <span data-part="subtitle">Batch</span> : undefined}
          actions={actions ? <button data-part="actions">Edit</button> : undefined}
        />
        {Array.from({ length: sections }, (_, i) => (
          <ObjectPageSection key={i} id={`s${i}`} title={`Section ${i}`} />
        ))}
        {field ? <input data-testid="field" aria-label="Field" /> : null}
      </ObjectPage>
    );
  }
  const read = (name: string) => document.querySelector<HTMLElement>('[data-object-page-scroller]')!.style.getPropertyValue(`--rop-object-page-${name}`);
  const pinned = () => ({
    header: screen.getByTestId('header').getAttribute('data-object-page-pinned'),
    bar: screen.queryByRole('navigation')?.getAttribute('data-object-page-pinned') ?? null,
    edge: screen.getByTestId('header').hasAttribute('data-object-page-edge'),
    offset: read('sticky-offset'),
  });
  const resize = () => act(() => resized.forEach((callback) => callback()));

  it('pins header and bar and publishes the sum of their heights', () => {
    render(<Page />);
    // 8 + 32 + 12 + 36 + 8 = 96, and the bar's 47.
    expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset: '143px' });
    expect(read('header-height')).toBe('96px');
    expect(read('header-away')).toBe('24px');
  });

  it('chooses again when the scroller changes height: the header alone, then the bar alone, and back', () => {
    render(<Page />);
    clientHeight = 300;
    resize();
    expect(pinned()).toEqual({ header: 'alone', bar: null, edge: true, offset: '96px' });
    clientHeight = 200;
    resize();
    expect(pinned()).toEqual({ header: null, bar: '', edge: false, offset: '47px' });
    expect(read('header-height')).toBe('');
    clientHeight = 600;
    resize();
    expect(pinned().offset).toBe('143px');
  });

  it('without a bar the header draws the bottom line, only when there is a section', () => {
    const { rerender } = render(<Page sections={1} />);
    expect(pinned()).toEqual({ header: '', bar: null, edge: true, offset: '96px' });
    rerender(<Page sections={0} />);
    expect(pinned().edge).toBe(false);
  });

  it('a hidden page is measured when it is shown', () => {
    clientHeight = 0;
    render(<Page />);
    expect(pinned().header).toBeNull();
    clientHeight = 600;
    resize();
    expect(pinned().offset).toBe('143px');
  });

  it('measures again when the subtitle or the actions come or go', () => {
    const { rerender } = render(<Page subtitle={false} />);
    expect([read('header-away'), pinned().offset]).toEqual(['', '143px']);
    rerender(<Page />);
    expect(read('header-away')).toBe('24px');
    rerender(<Page actions={false} />);
    expect(pinned().offset).toBe('95px');
  });

  it('leaves nothing behind when the header goes', () => {
    const { rerender } = render(<Page />);
    const header = screen.getByTestId('header');
    rerender(
      <ObjectPage>
        <ObjectPageSection id="a" title="A" />
      </ObjectPage>,
    );
    expect(header.hasAttribute('data-object-page-pinned')).toBe(false);
    expect([read('sticky-offset'), read('header-away'), read('header-height')]).toEqual(['', '', '']);
  });

  describe('measured now: the signal sent before a synchronous scroll (#791)', () => {
    const signal = (target: Element, bubbles: boolean) => act(() => void target.dispatchEvent(new Event(KEYBOARD_INSET_EVENT, { bubbles })));
    const scroller = () => document.querySelector<HTMLElement>('[data-object-page-scroller]')!;

    it('sent on the scroller itself (the notice above the page): the cap of the new height, before any observer', () => {
      render(<Page />);
      clientHeight = 200;
      signal(scroller(), false);
      expect(pinned()).toEqual({ header: null, bar: '', edge: false, offset: '47px' });
    });

    it('sent by a field: the pinned area is measured before the page scrolls that field on the same signal', () => {
      Object.defineProperty(window, 'visualViewport', { value: new EventTarget(), configurable: true });
      render(<Page field />);
      const offsets: string[] = [];
      const field = screen.getByTestId('field');
      field.scrollIntoView = () => void offsets.push(read('sticky-offset'));
      clientHeight = 200;
      scrollerBottom = 200;
      signal(field, true);
      expect(offsets).toEqual(['47px']);
    });

    it('stops with the page', () => {
      const { unmount } = render(<Page />);
      const element = scroller();
      unmount();
      signal(element, false);
      expect(element.style.getPropertyValue('--rop-object-page-sticky-offset')).toBe('');
    });
  });

  describe('the cap counts what is above the virtual keyboard (#791)', () => {
    let viewport: EventTarget & { height: number; offsetTop: number; scale: number };
    beforeEach(() => {
      viewport = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
      // 68px of save bar under the scroller, which the keyboard covers first.
      scrollerBottom = window.innerHeight - 68;
    });
    const keyboard = (px: number, scale = 1) =>
      act(() => {
        viewport.height = window.innerHeight - px;
        viewport.scale = scale;
        viewport.dispatchEvent(new Event('resize'));
      });

    it('open, higher, closed: 143px need 357.5px in view, so 242px of the 600 may be covered', () => {
      render(<Page />);
      expect(pinned().offset).toBe('143px');
      keyboard(68 + 242);
      expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset: '143px' });
      keyboard(68 + 243);
      expect(pinned()).toEqual({ header: 'alone', bar: null, edge: true, offset: '96px' });
      keyboard(68 + 400);
      expect(pinned()).toEqual({ header: null, bar: '', edge: false, offset: '47px' });
      // Closed with no field focused: no Field is there to say so.
      keyboard(0);
      expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset: '143px' });
    });

    it('a keyboard lower than the save bar covers nothing of the scroller', () => {
      clientHeight = 358;
      render(<Page />);
      keyboard(60);
      expect(pinned().offset).toBe('143px');
    });

    it('a page mounted with the keyboard open', () => {
      viewport.height = window.innerHeight - 468;
      render(<Page />);
      expect(pinned().offset).toBe('47px');
    });

    it('moving the visual viewport over the page changes nothing', () => {
      render(<Page />);
      keyboard(68 + 243);
      viewport.offsetTop = 200;
      keyboard(68 + 243);
      expect(pinned().offset).toBe('96px');
    });

    it('zoomed in with two fingers: no keyboard', () => {
      render(<Page />);
      keyboard(68 + 400, 2);
      expect(pinned().offset).toBe('143px');
    });

    it('closing with the focus in a field just below what was pinned: the field ends below the header that is back', () => {
      render(<Page field />);
      const scroller = document.querySelector<HTMLElement>('[data-object-page-scroller]')!;
      act(() => screen.getByTestId('field').focus());
      keyboard(68 + 400);
      scroller.scrollTop = 500;
      fieldTop = 47;
      keyboard(0);
      // From 47px to 143 + 8.
      expect(scroller.scrollTop).toBe(500 - 104);
    });

    it.each([
      ['clear of the header', 143, 'field'],
      ['scrolled away before', 46, 'field'],
      ['not focused', 60, null],
      ['the focus on a pinned action', 60, 'action'],
    ] as const)('closing, %s: nothing moves', (_name, top, focused) => {
      render(<Page field />);
      const scroller = document.querySelector<HTMLElement>('[data-object-page-scroller]')!;
      if (focused === 'field') act(() => screen.getByTestId('field').focus());
      keyboard(68 + 400);
      if (focused === 'action') {
        const action = screen.getByRole('button', { name: 'Edit' });
        act(() => action.focus());
        action.getBoundingClientRect = () => ({ top: 60, bottom: 96, height: 36 }) as DOMRect;
      }
      scroller.scrollTop = 500;
      fieldTop = top;
      keyboard(0);
      expect(pinned().offset).toBe('143px');
      expect(scroller.scrollTop).toBe(500);
    });

    it('closing with the focus on the scroller of a page with no bar, or outside the page: nothing moves', () => {
      render(
        <>
          <Page sections={1} />
          <input data-testid="field" aria-label="Outside" />
        </>,
      );
      const scroller = document.querySelector<HTMLElement>('[data-object-page-scroller]')!;
      fieldTop = 60;
      for (const target of [scroller, screen.getByTestId('field')]) {
        act(() => target.focus());
        keyboard(68 + 400);
        expect(pinned().offset).toBe('');
        scroller.scrollTop = 500;
        keyboard(0);
        expect(pinned().offset).toBe('96px');
        expect(scroller.scrollTop).toBe(500);
      }
    });

    it('listens to nothing after the page is gone, and never to a scroll', () => {
      const add = vi.spyOn(viewport, 'addEventListener');
      const { unmount } = render(<Page />);
      expect(new Set(add.mock.calls.map(([type]) => type))).toEqual(new Set(['resize']));
      const scroller = document.querySelector<HTMLElement>('[data-object-page-scroller]')!;
      unmount();
      keyboard(68 + 400);
      expect(scroller.style.getPropertyValue('--rop-object-page-sticky-offset')).toBe('');
    });
  });
});
