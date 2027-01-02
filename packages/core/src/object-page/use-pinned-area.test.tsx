import { act, render, screen } from '@testing-library/react';
import { cloneElement, useEffect, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYBOARD_INSET_EVENT } from '../internal/keyboard-inset';
import { Dialog, DialogBody, DialogContent, DialogTitle } from '../dialog/Dialog';
import { Field } from '../field/Field';
import type { FieldState } from '../field/FieldContext';
import { Input } from '../input/Input';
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

describe('pickArrangement: with a condensed header', () => {
  it.each([
    // header, bar, scroller, condensed, expected
    [53, 47, 250, 52, 'both'], // natural and bar at the cap (100): never condensed
    [96, 47, 247.5, 52, 'condensed-both'], // exactly the cap (99), although the header alone fits too
    [96, 47, 245, 52, 'header'], // 98: one px over
    [99, 47, 245, 52, 'condensed'],
    [96, 47, 130, 52, 'condensed'], // exactly the cap (52)
    [96, 47, 127.5, 52, 'bar'],
    [96, 0, 130, 52, 'condensed-both'], // no bar
    [0, 47, 600, 0, 'bar'], // no header
  ] as const)('header %d, bar %d in %d, condensed %d: %s', (header, bar, scroller, condensed, expected) => {
    expect(pickArrangement(header, bar, scroller, condensed)).toBe(expected);
  });
});

describe('pickArrangement: on a phone the row takes the place of a taller header, however tall the window is', () => {
  it.each([
    // header, bar, scroller, condensed, expected; a gain of more than a pixel
    [280, 47, 830, 52, 'condensed-both'], // within the cap (332) with the bar: natural on a wider window
    [96, 47, 2000, 52, 'condensed-both'], // a title on one line, its actions below
    [96, 47, 245, 52, 'condensed'], // the header alone fits too: still the row
    [96, 47, 127.5, 52, 'bar'], // the cap still limits the row
    [53.5, 47, 800, 52, 'condensed-both'],
    [53, 47, 800, 52, 'both'], // a pixel is not worth another form
    [52, 47, 800, 52, 'both'],
    [52, 47, 245, 52, 'header'],
    [280, 47, 830, undefined, 'both'], // the row not measured
    [0, 47, 830, 0, 'bar'], // no header
  ] as const)('header %d, bar %d in %d, condensed %d: %s', (header, bar, scroller, condensed, expected) => {
    expect(pickArrangement(header, bar, scroller, condensed, 1)).toBe(expected);
  });

  it.each([
    // header, condensed, gain, expected
    [56, 52, 17, 'both'], // the room above the title
    [68, 52, 17, 'both'], // and the gap above actions with nothing to see
    [69, 52, 17, 'both'], // exactly the gain
    [69.1, 52, 17, 'condensed-both'],
    [136, 104, 33, 'both'], // the same with text at 200%
    [138, 104, 33, 'condensed-both'],
    [330, 52, undefined, 'both'], // not a phone: the cap (332) alone
  ] as const)('header %d, condensed %d, worth more than %s: %s', (header, condensed, gain, expected) => {
    expect(pickArrangement(header, 0, 830, condensed, gain)).toBe(expected);
  });

  it('over the whole range of sizes: never a header taller than the row, never more than the cap, never less than what fits', () => {
    const wrong: string[] = [];
    let tried = 0;
    const heights = [...Array.from({ length: 91 }, (_, i) => 100 + i * 10), 479, 481, 731, 829, 830, 831, 915, 999, 1001];
    for (const scroller of heights) {
      for (const header of [48, 52, 52.4, 60, 84, 96, 120, 168, 240, 280, 330, 480]) {
        for (const row of [48, 52, 72, 104]) {
          for (const bar of [0, 47, 94]) {
            for (const phone of [true, false]) {
              tried += 1;
              const got = pickArrangement(header, bar, scroller, row, phone ? 1 : undefined);
              const cap = scroller * 0.4;
              const natural = got === 'both' || got === 'header';
              const pinned = got === 'bar' ? 0 : (natural ? header : row) + (got.endsWith('both') ? bar : 0);
              const least = phone && row + 1 < header ? row : Math.min(header, row);
              if (pinned > cap || (phone && natural && header > row + 1) || (got === 'bar' && least <= cap) || (!phone && header + bar <= cap && got !== 'both')) {
                wrong.push(`${header} + ${bar} in ${scroller}, row ${row}, ${phone ? 'phone' : 'wide'}: ${got}`);
              }
            }
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(tried).toBeGreaterThan(25_000);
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
  const HEADER = '[data-testid="header"], [data-testid="second"]';
  let heights: Record<string, number>;
  let clientHeight: number;
  /** The bottom padding the scroller had each time it was asked whether it grows with its content. */
  let asked: string[];
  let noHeight: boolean;
  let scrollerBottom: number;
  let fieldTop: number;
  let fieldHeight: number;
  let beside: boolean;
  let between: number;
  let observers: Map<() => void, Set<Element>>;
  /** Height of the title row in the condensed form. By default no window has room for it: what is tested is the natural form. */
  let condensedRow: number;
  /** How far the header has scrolled, in px. */
  let scrolled: number;
  let width: number;
  /** Times something was read with a condensed header that had not its natural height reserved: a page at its end would jump. */
  let unreserved: number;

  beforeEach(() => {
    heights = { NAV: 47, H1: 40, title: 32, subtitle: 20, actions: 36 };
    condensedRow = 9999;
    scrolled = 0;
    width = 375;
    unreserved = 0;
    clientHeight = 600;
    noHeight = false;
    asked = [];
    scrollerBottom = 600;
    fieldTop = 300;
    fieldHeight = 40;
    beside = false;
    between = 12;
    observers = new Map();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly targets = new Set<Element>();
        constructor(callback: () => void) {
          observers.set(callback, this.targets);
        }
        observe(element: Element) {
          this.targets.add(element);
        }
        disconnect() {
          this.targets.clear();
        }
      },
    );
    /** The natural height a condensed header keeps in the flow. */
    const reservedOf = (element: Element) => {
      if (!element.hasAttribute('data-object-page-condensed')) return null;
      return parseFloat((element as HTMLElement).style.getPropertyValue('--rop-object-page-header-reserved')) || 0;
    };
    // jsdom has no layout: actions below the title, 12px apart, in a header with 1rem and 0.5rem of padding.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const box = (top: number, bottom: number) => ({ height: bottom - top, top, bottom, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) });
      const condensed = document.querySelector<HTMLElement>('[data-object-page-condensed]');
      if (condensed && clientHeight && !condensed.style.getPropertyValue('--rop-object-page-header-reserved')) unreserved += 1;
      if (this.matches('[data-object-page-scroller]')) return box(0, scrollerBottom);
      if (this.matches('[data-testid="field"]')) return box(fieldTop, fieldTop + fieldHeight);
      const has = (part: string) => !!document.querySelector(`[data-part="${part}"]`);
      const room = parseFloat(document.querySelector<HTMLElement>('[data-object-page-scroller]')?.style.getPropertyValue('--rop-object-page-header-room') ?? '') || 0;
      const identity = heights.title! + (has('subtitle') ? 4 + heights.subtitle! : 0) + room;
      const header = this.matches(HEADER);
      const inner = this.querySelector<HTMLElement>(':scope > [data-part]')?.dataset.part;
      let height = heights[this.tagName] ?? 0;
      if (header && beside) height = 24 + Math.max(identity, heights.actions!);
      else if (header) height = 24 + identity + (has('actions') ? between + heights.actions! : 0);
      else if (this.parentElement?.matches(HEADER)) height = this === this.parentElement.firstElementChild ? identity : heights.actions!;
      else if (inner === 'subtitle') height = heights.subtitle!;
      else if (this.querySelector('h1') && this.parentElement?.parentElement?.matches(HEADER)) height = this.closest('[data-object-page-condensed]') ? condensedRow : heights.title!;
      if (header) height = reservedOf(this) ?? height;
      if (header) return { ...box(-scrolled, height - scrolled), height };
      return { height, top: 0, bottom: height, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    // A page of 2000px under the header.
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
      const header = this.querySelector(HEADER);
      return this.matches('[data-object-page-scroller]') ? 2000 + (header?.getBoundingClientRect().height ?? 0) : 0;
    });
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      // Without a height from the parent the scroller is as tall as its content, its own padding included.
      const probed = this.style.paddingBottom.includes('1px');
      if (probed) asked.push(this.style.paddingBottom);
      return clientHeight + (noHeight && probed ? 1 : 0);
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    expect(unreserved).toBe(0);
    Reflect.deleteProperty(window, 'visualViewport');
  });

  function Page({ sections = 2, subtitle = true, actions = true, field = false }: { sections?: number; subtitle?: boolean; actions?: boolean; field?: boolean | 'Field' }) {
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
        {field === 'Field' ? (
          <Field label="Field">
            <Input data-testid="field" />
          </Field>
        ) : field ? (
          <input data-testid="field" aria-label="Field" />
        ) : null}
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
  const scrollerElement = () => document.querySelector<HTMLElement>('[data-object-page-scroller]')!;
  /** These elements changed size: only who observes one of them is called. */
  const resize = (...elements: Element[]) =>
    act(() => {
      const changed = elements.length ? elements : [scrollerElement()];
      for (const [callback, targets] of observers) if (changed.some((element) => targets.has(element))) callback();
    });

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

  it('measures again when a part changes size by itself: the title, the subtitle, the actions, the bar', () => {
    render(<Page />);
    const [identity, actions] = Array.from(screen.getByTestId('header').children);
    const [title, subtitle] = Array.from(identity!.children);
    heights.title = 60;
    resize(title!);
    expect(pinned().offset).toBe('171px');
    heights.subtitle = 40;
    resize(subtitle!);
    expect([read('header-away'), pinned().offset]).toEqual(['44px', '171px']);
    heights.actions = 46;
    resize(actions!);
    expect(pinned().offset).toBe('181px');
    heights.NAV = 57;
    resize(screen.getByRole('navigation'));
    expect(pinned().offset).toBe('191px');
  });

  describe('a page without a height from its parent, taller than the window, never sticks: the published height is 0', () => {
    it.each([
      ['no height, taller than the window', true, 1, ''],
      ['no height, as tall as the window', true, 0, '143px'],
      ['a height taller than the window, whether its content fits or not', false, 1, '143px'],
    ] as const)('%s', (_name, none, over, offset) => {
      noHeight = none;
      clientHeight = window.innerHeight + over;
      render(<Page />);
      expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset });
    });

    it('no height from the parent, then one, then none again; what was asked leaves the padding as it was', () => {
      noHeight = true;
      clientHeight = 5000;
      render(<Page />);
      const padding = scrollerElement().style.paddingBottom;
      expect(padding).toContain('1rem');
      expect(padding).not.toContain('1px');
      // One pixel more than the padding already there, not one pixel in all: that could make the content shorter.
      expect(asked.at(-1)).toContain('1rem');
      expect(pinned().offset).toBe('');
      noHeight = false;
      clientHeight = 600;
      resize();
      expect(pinned().offset).toBe('143px');
      noHeight = true;
      clientHeight = 5000;
      resize();
      expect(pinned().offset).toBe('');
      expect(scrollerElement().style.paddingBottom).toBe(padding);
    });

    it.each([
      ['useEffect', useEffect],
      ['useLayoutEffect', useLayoutEffect],
    ] as const)('content added and scrolled to in the same commit (%s): the height is there already, before any observer', (_name, useAfter) => {
      const offsets: string[] = [];
      function Loader({ loaded }: { loaded: boolean }) {
        useAfter(() => {
          if (loaded) offsets.push(read('sticky-offset'));
        }, [loaded]);
        return (
          <ObjectPage>
            <ObjectPageHeader data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="Record" />
            <form style={{ display: 'contents' }}>
              <ObjectPageSection id="a" title="A" />
              <ObjectPageSection id="b" title="B">
                {loaded ? <p>Loaded</p> : null}
              </ObjectPageSection>
            </form>
          </ObjectPage>
        );
      }
      const { rerender } = render(<Loader loaded={false} />);
      rerender(<Loader loaded />);
      expect(offsets).toEqual(['95px']);
    });
  });

  it('two headers: the first one is pinned, whatever changes in the second; when it goes the second takes its place, and gives it back', () => {
    const page = (first: boolean, late: boolean) => (
      <ObjectPage>
        {first ? <ObjectPageHeader key="a" data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="First" subtitle={late ? 'Batch' : undefined} /> : null}
        <ObjectPageHeader key="b" data-testid="second" style={{ paddingTop: 16, paddingBottom: 8 }} title="Second" subtitle={late ? 'Batch' : undefined} />
        <ObjectPageSection id="a" title="A" />
        <ObjectPageSection id="b" title="B" />
      </ObjectPage>
    );
    const isPinned = (id: string) => screen.getByTestId(id).hasAttribute('data-object-page-pinned');
    const { rerender } = render(page(true, false));
    expect([isPinned('header'), isPinned('second')]).toEqual([true, false]);
    // Both register again: the order is the one of the page, not the one of the calls.
    rerender(page(true, true));
    expect([isPinned('header'), isPinned('second')]).toEqual([true, false]);
    rerender(page(false, true));
    expect(isPinned('second')).toBe(true);
    expect(screen.getByTestId('second').nextElementSibling).toBe(screen.getByRole('navigation'));
    // Mounted last, but first in the page.
    rerender(page(true, true));
    expect([isPinned('header'), isPinned('second')]).toEqual([true, false]);
    expect(screen.getByTestId('header').nextElementSibling).toBe(screen.getByRole('navigation'));
  });

  it('two headers without a bar: the one that gives the place back does not keep the bottom line', () => {
    const page = (first: boolean) => (
      <ObjectPage sectionNavigation="none">
        {first ? <ObjectPageHeader key="a" data-testid="header" title="First" /> : null}
        <ObjectPageHeader key="b" data-testid="second" title="Second" />
        <ObjectPageSection id="a" title="A" />
      </ObjectPage>
    );
    const edges = () => ['header', 'second'].map((id) => screen.queryByTestId(id)?.hasAttribute('data-object-page-edge'));
    const { rerender } = render(page(false));
    expect(edges()).toEqual([undefined, true]);
    rerender(page(true));
    expect(edges()).toEqual([true, false]);
  });

  it('two headers, the first one wrapped: nothing is pinned but the bar, first in the page; the second does not take its place', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    render(
      <ObjectPage>
        <div>
          <ObjectPageHeader data-testid="header" title="First" />
        </div>
        <ObjectPageHeader data-testid="second" title="Second" />
        <ObjectPageSection id="a" title="A" />
        <ObjectPageSection id="b" title="B" />
      </ObjectPage>,
    );
    expect(['header', 'second'].map((id) => screen.getByTestId(id).hasAttribute('data-object-page-pinned'))).toEqual([false, false]);
    expect(scrollerElement().firstElementChild).toBe(screen.getByRole('navigation'));
    expect(pinned().offset).toBe('47px');
  });

  it('actions beside the title and much taller: the room under the subtitle is published, and the header keeps them whole', () => {
    beside = true;
    heights.actions = 80;
    render(<Page />);
    expect([read('header-room'), read('header-away'), read('header-height')]).toEqual(['44px', '20px', '96px']);
    // The room is not taken for content the next time.
    resize();
    expect([read('header-room'), read('header-away'), read('header-height')]).toEqual(['44px', '20px', '96px']);
  });

  it('the room goes with the header: wrapped by the application, it is no longer pinned', () => {
    beside = true;
    heights.actions = 80;
    const page = (wrapped: boolean) => {
      const header = <ObjectPageHeader data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="Record" actions={<button data-part="actions">Edit</button>} subtitle={<span data-part="subtitle">Batch</span>} />;
      return (
        <ObjectPage>
          {wrapped ? <div>{header}</div> : header}
          <ObjectPageSection id="a" title="A" />
          <ObjectPageSection id="b" title="B" />
        </ObjectPage>
      );
    };
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(page(false));
    expect(read('header-room')).toBe('44px');
    rerender(page(true));
    expect(read('header-room')).toBe('');
  });

  describe('the cap is of the height that fits in the window, not of a scroller taller than it', () => {
    const height = window.innerHeight;
    const setWindow = (px: number) => Object.defineProperty(window, 'innerHeight', { value: px, configurable: true, writable: true });
    afterEach(() => setWindow(height));

    it.each([
      // 143px need 357.5px, the header's 96px need 240px: the scroller's 1000px would take both.
      [358, { header: '', bar: '', edge: false, offset: '143px' }],
      [357, { header: 'alone', bar: null, edge: true, offset: '96px' }],
      [239, { header: null, bar: '', edge: false, offset: '47px' }],
    ] as const)('window of %dpx', (window_, expected) => {
      setWindow(window_);
      clientHeight = 1000;
      scrollerBottom = 1000;
      render(<Page />);
      expect(pinned()).toEqual(expected);
    });

    it('less the virtual keyboard', () => {
      setWindow(600);
      clientHeight = 1000;
      scrollerBottom = 1000;
      const viewport = Object.assign(new EventTarget(), { height: 600 - 242, offsetTop: 0, scale: 1 });
      Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
      render(<Page />);
      expect(pinned().offset).toBe('143px');
      act(() => {
        viewport.height = 600 - 243;
        viewport.dispatchEvent(new Event('resize'));
      });
      expect(pinned()).toEqual({ header: 'alone', bar: null, edge: true, offset: '96px' });
    });
  });

  it('actions below the title with no gap (a class of the application), a rounding short: still below, so the whole subtitle scrolls away', () => {
    between = -0.01;
    render(<Page />);
    expect([read('header-away'), read('header-room')]).toEqual(['24px', '']);
  });

  it('does not observe the header itself, whose height it changes: the observer would report a loop', () => {
    render(<Page />);
    const observed = [...observers].filter(([, targets]) => targets.has(screen.getByTestId('header').children[1]!));
    expect(observed).toHaveLength(1);
    expect(observed[0]![1].has(screen.getByTestId('header'))).toBe(false);
  });

  it('observes nothing after the page is gone', () => {
    const { unmount } = render(<Page />);
    const element = scrollerElement();
    unmount();
    resize(element);
    expect(element.style.getPropertyValue('--rop-object-page-sticky-offset')).toBe('');
  });

  it('a Field reads the pinned height for its scroll margin; not in a dialog opened from the page, which has nothing pinned', () => {
    render(
      <ObjectPage>
        <ObjectPageHeader data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="Record" />
        <ObjectPageSection id="a" title="A">
          <Field label="On the page">
            <Input />
          </Field>
          <Dialog open>
            <DialogContent>
              <DialogTitle>Note</DialogTitle>
              <DialogBody>
                <Field label="In the dialog">
                  <Input />
                </Field>
              </DialogBody>
            </DialogContent>
          </Dialog>
        </ObjectPageSection>
      </ObjectPage>,
    );
    const reads = (name: string) => {
      const field = screen.getByLabelText(name).closest('[data-state]')!;
      return [scrollerElement().contains(field), getComputedStyle(field).getPropertyValue('--rop-object-page-sticky-offset')];
    };
    expect(reads('On the page')).toEqual([true, '48px']);
    expect(reads('In the dialog')).toEqual([false, '']);
  });

  it('the rule that raises the margin of the Fields reaches every state of a Field, and no other element with a `data-state`', () => {
    const states = { default: true, disabled: true, forced: true, locked: true } satisfies Record<FieldState, true>;
    render(
      <ObjectPage>
        <ObjectPageSection id="a" title="A">
          {(Object.keys(states) as FieldState[]).map((state) =>
            state === 'default' || state === 'disabled' ? (
              <Field key={state} label={state} state={state}>
                <Input />
              </Field>
            ) : (
              <Field key={state} label={state} state={state} stateReason="Reason">
                <Input />
              </Field>
            ),
          )}
          <Field label="own" style={{ scrollMarginTop: 200 }}>
            <Input />
          </Field>
          <div data-state="open" />
          <div data-state="checked" />
        </ObjectPageSection>
      </ObjectPage>,
    );
    const rule = Array.from(scrollerElement().classList).find((name) => name.endsWith(':scroll-mt-[calc(var(--rop-object-page-sticky-offset,0px)+0.5rem)]!'))!;
    const selector = rule.slice('[&_'.length, rule.indexOf(']:scroll-mt')).replaceAll('_', ' ');
    expect(Array.from(scrollerElement().querySelectorAll(selector), (el) => el.getAttribute('data-state'))).toEqual(Object.keys(states));
  });

  describe('a header too tall for the cap is condensed once its title has scrolled away (#791, part 2)', () => {
    let watchers: { report: (inView: boolean) => void; margin?: string; root?: unknown; target?: Element; off: boolean }[];
    beforeEach(() => {
      condensedRow = 32;
      // The cap is 96: not 143 (header and bar), nor the header alone at 96 before the condensed one with the bar, at 95.
      clientHeight = 240;
      watchers = [];
      vi.stubGlobal(
        'IntersectionObserver',
        class {
          readonly watcher: (typeof watchers)[number];
          constructor(callback: (entries: { isIntersecting: boolean }[]) => void, options: IntersectionObserverInit) {
            // The last entry is the news: an older one before it.
            this.watcher = { report: (inView) => act(() => callback([{ isIntersecting: !inView }, { isIntersecting: inView }])), margin: options.rootMargin, root: options.root, off: false };
            watchers.push(this.watcher);
          }
          observe(element: Element) {
            this.watcher.target = element;
          }
          disconnect() {
            this.watcher.off = true;
          }
        },
      );
    });
    const header = () => screen.getByTestId('header');
    const isCondensed = () => header().hasAttribute('data-object-page-condensed');
    const own = () => ['reserved', 'row'].map((name) => header().style.getPropertyValue(`--rop-object-page-header-${name}`));

    it('publishes the height of the row from the start, keeps the natural one, and is condensed when the observer tells', () => {
      render(<Page />);
      // 8 + 32 + 8 = 48, and the bar's 47. Natural: 16 + 56 + 12 + 36 + 8 = 128, of which 128 - 8 - 48 scroll away.
      expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset: '95px' });
      expect([read('header-height'), read('header-away'), ...own()]).toEqual(['48px', '72px', '128px', '32px']);
      expect(isCondensed()).toBe(false);
      // 56px are left under the title when it has gone (gap, actions, padding), and one more.
      expect(watchers).toMatchObject([{ margin: '-57px 0px 0px', off: false }]);
      expect([watchers[0]!.root, watchers[0]!.target]).toEqual([scrollerElement(), header()]);

      const style = vi.spyOn(scrollerElement().style, 'setProperty');
      watchers[0]!.report(false);
      expect(isCondensed()).toBe(true);
      watchers[0]!.report(true);
      expect(isCondensed()).toBe(false);
      expect(style, 'nothing inherited is written by the switch').not.toHaveBeenCalled();
      expect(watchers).toHaveLength(1);
    });

    it('alone when the bar does not fit too; actions taller than the title make the row; nothing fits: the bar', () => {
      heights.actions = 48;
      clientHeight = 160;
      render(<Page />);
      // 48 less the 8px the row of actions has for the focus lines.
      expect(pinned()).toEqual({ header: 'alone', bar: null, edge: true, offset: '56px' });
      expect(own()[1]).toBe('40px');
      clientHeight = 130;
      resize();
      expect(pinned()).toEqual({ header: null, bar: '', edge: false, offset: '47px' });
      expect([...own(), read('header-away')]).toEqual(['', '', '24px']);
      expect(watchers.every((w) => w.off)).toBe(true);
    });

    describe('on a phone, whatever the height of the window', () => {
      let phone: boolean;
      let asked: string[];
      beforeEach(() => {
        phone = true;
        asked = [];
        clientHeight = 600;
        vi.stubGlobal('matchMedia', (query: string) => {
          asked.push(query);
          return { matches: phone };
        });
      });

      it('the row is measured and published also when the natural header and the bar fit', () => {
        render(<Page />);
        // Natural, 96 + 47 in a cap of 240.
        expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset: '95px' });
        expect(own()).toEqual(['128px', '32px']);
        expect(isCondensed()).toBe(false);
        watchers[0]!.report(false);
        expect(isCondensed()).toBe(true);
        // The breakpoint of the `sm:` and `max-sm:` classes, in their own unit.
        expect(new Set(asked)).toEqual(new Set(['(width < 40rem)']));
      });

      it('tells the styles, before the row is measured, how tall the header can be with the bar pinned under it', () => {
        const cap = () => header().style.getPropertyValue('--rop-object-page-header-cap');
        const measured: string[] = [];
        const set = Element.prototype.setAttribute;
        vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
          if (name === 'data-object-page-condensed' && value === 'row') measured.push(cap());
          set.call(this, name, value);
        });
        const { rerender, unmount } = render(<Page />);
        // 240 less the bar's 47.
        expect(cap()).toBe('193px');
        // Another row does not change it: it cannot follow the form it decides.
        condensedRow = 80;
        resize();
        expect(cap()).toBe('193px');
        clientHeight = 500;
        resize();
        expect(cap()).toBe('153px');
        expect(measured).toEqual(['193px', '193px', '153px']);
        // No bar.
        rerender(<Page sections={0} />);
        expect(cap()).toBe('200px');
        const element = header();
        unmount();
        expect(element.style.getPropertyValue('--rop-object-page-header-cap')).toBe('');
      });

      it('a browser that moves the page for the instant the row is measured is put back; one that does not is left alone', () => {
        render(<Page />);
        const scroller = scrollerElement();
        let top = 300;
        const written: number[] = [];
        let moves = true;
        Object.defineProperty(scroller, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => written.push((top = value)) });
        const remove = Element.prototype.removeAttribute;
        vi.spyOn(Element.prototype, 'removeAttribute').mockImplementation(function (this: Element, name) {
          if (moves && name === 'data-object-page-condensed' && this.getAttribute(name) === 'row') top += 50;
          remove.call(this, name);
        });
        resize();
        expect([top, written]).toEqual([300, [300]]);
        moves = false;
        resize();
        expect([top, written]).toEqual([300, [300]]);
      });

      it('the same when the window grows and the header, condensed until then, fits', () => {
        phone = false;
        clientHeight = 300;
        render(<Page />);
        watchers[0]!.report(false);
        expect(isCondensed()).toBe(true);
        let top = 300;
        const written: number[] = [];
        Object.defineProperty(scrollerElement(), 'scrollTop', { configurable: true, get: () => top, set: (value: number) => written.push((top = value)) });
        const remove = Element.prototype.removeAttribute;
        vi.spyOn(Element.prototype, 'removeAttribute').mockImplementation(function (this: Element, name) {
          if (name === 'data-object-page-condensed' && this.getAttribute(name) === '') top += 104;
          remove.call(this, name);
        });
        clientHeight = 600;
        resize();
        expect([isCondensed(), top, written]).toEqual([false, 300, [300]]);
      });

      it('a header as short as the row stays natural, and nobody watches it', () => {
        render(<Page actions={false} />);
        expect(pinned()).toEqual({ header: '', bar: '', edge: false, offset: '95px' });
        expect([...own(), watchers.length]).toEqual(['', '', 0]);
      });

      it('a header taller than the row by no more than the padding, the room of actions with nothing to see, and a pixel stays natural', () => {
        // 48 pinned, with a title of 32; the row and the padding are 43, a gain of 17.
        condensedRow = 15;
        const { unmount } = render(<Page actions={false} />);
        expect([pinned().offset, ...own(), watchers.length]).toEqual(['95px', '', '', 0]);
        unmount();
        condensedRow = 14.5;
        render(<Page actions={false} />);
        expect([pinned().offset, own()[1]]).toEqual(['77.5px', '14.5px']);
      });

      it('on a wider window a header that fits is never given the other form, not even to be measured', () => {
        phone = false;
        const written = vi.spyOn(Element.prototype, 'setAttribute');
        render(<Page />);
        expect(pinned().offset).toBe('143px');
        expect(written.mock.calls.filter(([name]) => name === 'data-object-page-condensed')).toEqual([]);
      });

      it('on a wider window a header that fits alone, but not with the bar, is measured and stays whole', () => {
        phone = false;
        // 36px of row and 16 of padding, 52, less than the header's 96: a phone would take the row. The cap is 98.
        condensedRow = 36;
        clientHeight = 245;
        render(<Page />);
        expect(pinned()).toEqual({ header: 'alone', bar: null, edge: true, offset: '96px' });
        expect([isCondensed(), ...own(), watchers.length]).toEqual([false, '', '', 0]);
      });

      it('a `matchMedia` that answers nothing (a mock) counts as a wider window', () => {
        vi.stubGlobal('matchMedia', () => undefined);
        render(<Page />);
        expect(pinned().offset).toBe('143px');
      });

      it('another height, or the keyboard, while condensed: the same form, and nothing is watched again', () => {
        render(<Page />);
        watchers[0]!.report(false);
        const removed = vi.spyOn(header(), 'removeAttribute');
        for (clientHeight of [915, 830, 480, 380, 1000]) {
          resize();
          expect([isCondensed(), pinned().offset]).toEqual([true, '95px']);
        }
        expect(removed).not.toHaveBeenCalledWith('data-object-page-condensed');
        expect(watchers).toHaveLength(1);
      });

      it('wider, then a phone again, while scrolled: natural and pinned whole, then condensed', () => {
        scrolled = 400;
        render(<Page />);
        expect(isCondensed()).toBe(true);
        [phone, width] = [false, 700];
        resize();
        expect([isCondensed(), pinned().offset, ...own()]).toEqual([false, '143px', '', '']);
        [phone, width] = [true, 375];
        resize();
        expect([pinned().offset, ...own()]).toEqual(['95px', '128px', '32px']);
        watchers.at(-1)!.report(false);
        expect(isCondensed()).toBe(true);
        expect(watchers.filter((w) => !w.off)).toHaveLength(1);
      });
    });

    it('little left under the title: condensed only when the row is all that is left', () => {
      heights.actions = 10;
      heights.title = 100;
      heights.H1 = 108;
      clientHeight = 240;
      render(<Page />);
      // Under the title: 12 + 10 + 8 = 30, less than the 48 of the row.
      expect(watchers).toMatchObject([{ margin: '-49px 0px 0px' }]);
    });

    it('a status on a line of its own under the title is still in view when the title has gone', () => {
      heights.title = 60;
      render(<Page />);
      expect(watchers).toMatchObject([{ margin: '-85px 0px 0px' }]);
    });

    it.each([
      [71, false],
      [72, true],
    ])('mounted scrolled by %dpx: condensed in the first frame is %s', (px, expected) => {
      scrolled = px;
      render(<Page />);
      expect(isCondensed()).toBe(expected);
    });

    it('a part that changes size keeps the form, whatever the position: only the observer changes it', () => {
      render(<Page />);
      watchers[0]!.report(false);
      const title = header().querySelector('h1')!.parentElement!;
      // As in a browser: the row of actions loses its position as soon as the header is natural.
      const row = screen.getByRole('button').parentElement!;
      let left = 30;
      Object.defineProperty(row, 'scrollLeft', { configurable: true, get: () => left, set: (px: number) => (left = isCondensed() ? px : 0) });
      const removeAttribute = header().removeAttribute.bind(header());
      header().removeAttribute = (name) => {
        removeAttribute(name);
        if (name === 'data-object-page-condensed') left = 0;
      };
      const style = vi.spyOn(scrollerElement().style, 'setProperty');
      resize(title);
      expect(isCondensed()).toBe(true);
      expect(left).toBe(30);
      expect(style, 'the same heights are not written again').not.toHaveBeenCalled();
      expect(watchers).toHaveLength(1);
      watchers[0]!.report(true);
      scrolled = 100;
      resize(title);
      expect(isCondensed()).toBe(false);
      // Another height: another strip to watch, the old observer stops.
      heights.actions = 40;
      resize(title);
      expect(watchers).toMatchObject([{ off: true }, { margin: '-61px 0px 0px', off: false }]);
    });

    it('a hidden page is not a page scrolled away', () => {
      render(<Page />);
      clientHeight = 0;
      watchers[0]!.report(false);
      expect(isCondensed()).toBe(false);
    });

    it('room for the natural form again: not condensed, nothing left, nobody watching; too low again: watched again', () => {
      render(<Page />);
      watchers[0]!.report(false);
      clientHeight = 600;
      resize();
      expect(pinned().offset).toBe('143px');
      expect([isCondensed(), ...own(), read('header-away')]).toEqual([false, '', '', '24px']);
      expect(watchers).toMatchObject([{ off: true }]);
      clientHeight = 240;
      resize();
      expect(watchers).toMatchObject([{ off: true }, { margin: '-57px 0px 0px', off: false }]);
    });

    it('stops with the page, and leaves nothing on a header that is no longer the pinned one', () => {
      const page = (first: boolean) => (
        <ObjectPage>
          {first ? <ObjectPageHeader key="a" data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="First" /> : null}
          <ObjectPageHeader key="b" data-testid="second" style={{ paddingTop: 16, paddingBottom: 8 }} title="Second" />
          <ObjectPageSection id="a" title="A" />
          <ObjectPageSection id="b" title="B" />
        </ObjectPage>
      );
      heights.title = 90;
      const { rerender, unmount } = render(page(false));
      watchers.at(-1)!.report(false);
      const second = screen.getByTestId('second');
      expect(second.hasAttribute('data-object-page-condensed')).toBe(true);
      rerender(page(true));
      expect([second.hasAttribute('data-object-page-condensed'), second.style.cssText]).toEqual([false, 'padding-top: 16px; padding-bottom: 8px;']);
      unmount();
      expect(watchers.every((w) => w.off)).toBe(true);
    });

    describe('its content changes, which changes no size of a condensed header', () => {
      /** How many times the header has been measured, and what form it had each time it was given one. */
      const measures = () => {
        const set = vi.spyOn(header(), 'setAttribute');
        return () => set.mock.calls.filter(([, value]) => value === 'row').length;
      };
      /** Whether the header has left its condensed form, even for an instant. */
      const left = () => {
        const [remove, toggle] = [vi.spyOn(header(), 'removeAttribute'), vi.spyOn(header(), 'toggleAttribute')];
        return () => [...remove.mock.calls, ...toggle.mock.calls.filter(([, force]) => !force)].some(([name]) => name === 'data-object-page-condensed');
      };
      const change = (write: () => void) =>
        act(async () => {
          write();
          await new Promise((resolve) => setTimeout(resolve, 0));
        });

      it('a longer label: the row is measured again in place; the natural height when the header is natural again', async () => {
        render(<Page />);
        watchers[0]!.report(false);
        const gone = left();
        // 95.2px at most: the bar no longer fits with a taller row, nor does the natural header alone, at 96.
        clientHeight = 238;
        heights.actions = 56;
        await change(() => (screen.getByRole('button').firstChild!.nodeValue = 'Edit the whole record'));
        // 56 less 8 of the row's own padding.
        expect([...own(), pinned().offset]).toEqual(['128px', '48px', '64px']);
        expect([isCondensed(), gone()]).toEqual([true, false]);
        watchers.at(-1)!.report(true);
        // 20px more in the natural header.
        expect([...own(), pinned().offset]).toEqual(['148px', '48px', '64px']);
        expect(isCondensed()).toBe(false);
      });

      /** jsdom has every property, as a browser with scroll anchoring: here the scroller has not that one. */
      const withoutAnchoring = () => {
        const { style } = scrollerElement();
        const value = new Proxy(style, {
          has: (target, name) => name !== 'overflowAnchor' && name in target,
          get: (target, name) => {
            const found: unknown = Reflect.get(target, name);
            return typeof found === 'function' ? (found.bind(target) as unknown) : found;
          },
        });
        Object.defineProperty(scrollerElement(), 'style', { value });
      };

      const longer = async (top: number, anchoring = false) => {
        render(<Page />);
        if (!anchoring) withoutAnchoring();
        watchers[0]!.report(false);
        heights.title = 60;
        scrollerElement().scrollTop = 500;
        await change(() => (header().querySelector('h1')!.firstChild!.nodeValue = 'Record with a longer name'));
        expect([...own(), pinned().offset]).toEqual(['128px', '32px', '95px']);
        expect(scrollerElement().scrollTop, 'nothing moves while it is condensed').toBe(500);
        scrollerElement().scrollTop = top;
        watchers.at(-1)!.report(true);
        expect([...own(), pinned().offset, isCondensed()]).toEqual(['156px', '32px', '95px', false]);
      };

      it('a longer title: its height is taken when the header is natural again, and the content stays where it is', async () => {
        await longer(40);
        expect(scrollerElement().scrollTop).toBe(68);
      });

      it('a longer title, back at the top of the page: the title is whole, nothing is scrolled', async () => {
        await longer(0);
        expect(scrollerElement().scrollTop).toBe(0);
      });

      it('a longer title, in a browser with scroll anchoring: nothing is written, which would end a smooth scroll', async () => {
        await longer(40, true);
        expect(scrollerElement().scrollTop).toBe(40);
      });

      it('the same content, natural again: the position is not written', () => {
        render(<Page />);
        watchers[0]!.report(false);
        withoutAnchoring();
        const write = vi.fn();
        Object.defineProperty(scrollerElement(), 'scrollTop', { configurable: true, get: () => 40, set: write });
        watchers[0]!.report(true);
        expect(isCondensed()).toBe(false);
        expect(write).not.toHaveBeenCalled();
      });

      it('a title that wraps while the header is natural: it pushes the content, as in any page', () => {
        render(<Page />);
        withoutAnchoring();
        scrollerElement().scrollTop = 40;
        heights.title = 60;
        resize();
        expect([own()[0], isCondensed(), scrollerElement().scrollTop]).toEqual(['156px', false, 40]);
      });

      it('natural again with more under the title than is in view: the row stays, chosen in the same step', async () => {
        render(<Page />);
        watchers[0]!.report(false);
        heights.actions = 80;
        await change(() => (screen.getByRole('button').firstChild!.nodeValue = 'Edit the whole record'));
        // 172px natural, of which 82 are in view: 100 are under the title.
        scrolled = 90;
        watchers.at(-1)!.report(true);
        expect([own()[0], isCondensed()]).toEqual(['172px', true]);
        expect(watchers.at(-1)).toMatchObject({ margin: '-101px 0px 0px', off: false });
      });

      it('natural again before the position is corrected: a new observer, on the same strip, tells the form at the final position', async () => {
        // As much under the last line of the title with either name.
        Object.assign(heights, { title: 92, H1: 100 });
        render(<Page />);
        watchers[0]!.report(false);
        Object.assign(heights, { title: 60, H1: 68 });
        await change(() => (header().querySelector('h1')!.firstChild!.nodeValue = 'Record with a shorter name'));
        expect(watchers).toHaveLength(1);
        // 188px, of which 60 were in view; 32 less now, and 28 are not enough: the position has not followed yet.
        scrolled = 128;
        watchers[0]!.report(true);
        expect([own()[0], isCondensed()]).toEqual(['156px', true]);
        expect(watchers).toMatchObject([{ off: true }, { margin: '-57px 0px 0px', off: false }]);
        // Corrected: its first call finds the header in view.
        scrolled = 96;
        watchers[1]!.report(true);
        expect(isCondensed()).toBe(false);
        // Natural: that observer goes on, and at rest nothing is measured any more.
        const measured = measures();
        watchers[1]!.report(true);
        expect([watchers.length, watchers[1]!.off, measured()]).toEqual([2, false, 0]);
      });

      it('in view for the observer, not for the position (a page made smaller by CSS): asked once more, then believed', () => {
        render(<Page />);
        watchers[0]!.report(false);
        const measured = measures();
        // 38px of 128 in view, of the 57 that are needed.
        scrolled = 90;
        watchers[0]!.report(true);
        expect([watchers.length, isCondensed(), measured()]).toEqual([2, true, 1]);
        // As in a browser: the parts have changed size twice, and tell.
        resize();
        // Another height this time: a header that changes it at each measure must rest too.
        Object.assign(heights, { title: 60, H1: 68 });
        scrolled = 118;
        watchers[1]!.report(true);
        expect([own()[0], isCondensed()]).toEqual(['156px', false]);
        expect([watchers.length, measured()]).toEqual([2, 3]);
        // The observer was late, and the page is scrolled away: it tells at its next look.
        watchers[1]!.report(false);
        expect(isCondensed()).toBe(true);
      });

      it.each([
        ['agrees with the position', false],
        ['does not', true],
      ])('asked once more, the observer %s: the next time the position is read again', (_, inView) => {
        render(<Page />);
        watchers[0]!.report(false);
        scrolled = 90;
        watchers[0]!.report(true);
        watchers[1]!.report(inView);
        watchers[1]!.report(false);
        watchers[1]!.report(true);
        expect([watchers.length, isCondensed()]).toEqual([3, true]);
      });

      it('another height of the page, or the keyboard: the natural sizes are the remembered ones', () => {
        render(<Page />);
        watchers[0]!.report(false);
        const gone = left();
        heights.title = 60;
        clientHeight = 250;
        resize();
        expect([...own(), isCondensed(), gone()]).toEqual(['128px', '32px', true, false]);
      });

      it('another width: the natural sizes are read at once, and the form stays', () => {
        render(<Page />);
        watchers[0]!.report(false);
        heights.title = 60;
        width = 320;
        resize();
        expect([...own(), isCondensed()]).toEqual(['156px', '32px', true]);
        const gone = left();
        resize();
        expect(gone(), 'the same width').toBe(false);
      });

      it('a page that has room for the natural header it remembers, not for the one it has: read again, still condensed', () => {
        render(<Page />);
        watchers[0]!.report(false);
        heights.title = 100;
        // 143px need 357.5; with the new title, 211 need 527.5.
        clientHeight = 400;
        resize();
        expect([...own(), pinned().offset, isCondensed()]).toEqual(['196px', '32px', '95px', true]);
        clientHeight = 600;
        resize();
        expect([...own(), pinned().offset, isCondensed()]).toEqual(['', '', '211px', false]);
      });

      it('a shorter title that would fit: condensed until it is natural again, then pinned whole', async () => {
        heights.title = 100;
        clientHeight = 400;
        render(<Page />);
        watchers[0]!.report(false);
        heights.title = 32;
        await change(() => (header().querySelector('h1')!.firstChild!.nodeValue = 'R'));
        expect([own()[0], pinned().offset, isCondensed()]).toEqual(['196px', '95px', true]);
        watchers[0]!.report(true);
        expect([...own(), pinned().offset, isCondensed()]).toEqual(['', '', '143px', false]);
        expect(watchers.every((w) => w.off)).toBe(true);
      });

      it('hidden and shown again: condensed all along', () => {
        render(<Page />);
        watchers[0]!.report(false);
        const gone = left();
        [clientHeight, width] = [0, 0];
        resize();
        expect([...own(), pinned().offset]).toEqual(['128px', '32px', '95px']);
        [clientHeight, width] = [240, 375];
        resize();
        expect([...own(), pinned().offset, isCondensed(), gone()]).toEqual(['128px', '32px', '95px', true, false]);
      });

      it('an action more: measured once, not again for what the measure writes; nothing for what changes elsewhere', async () => {
        render(<Page />);
        watchers[0]!.report(false);
        const count = measures();
        clientHeight = 238;
        heights.actions = 56;
        await change(() => screen.getByRole('button').parentElement!.append(document.createElement('button')));
        expect(own()[1]).toBe('48px');
        expect(count()).toBe(1);
        await change(() => (document.querySelector('section h2')!.firstChild!.nodeValue = 'Another section'));
        expect(count()).toBe(1);
      });

      it.each([
        ['condensed', true],
        ['natural', false],
      ])('%s, the same sizes: the form, the row and the strip to watch stay as they are', async (_name, condensed) => {
        // Two lines of title in the natural form, one in the row.
        heights.title = 60;
        render(<Page />);
        if (condensed) watchers[0]!.report(false);
        const before = header().outerHTML;
        const [count, gone] = [measures(), left()];
        await change(() => (screen.getByRole('button').firstChild!.nodeValue = 'Send'));
        expect(count()).toBe(1);
        expect(header().outerHTML).toBe(before.replace('Edit', 'Send'));
        expect(watchers, 'the same strip is watched').toHaveLength(1);
        if (condensed) expect(gone()).toBe(false);
      });

      it('in place: while the row is read it has no height of its own', async () => {
        render(<Page />);
        watchers[0]!.report(false);
        const rows: string[] = [];
        const set = header().setAttribute.bind(header());
        header().setAttribute = (name, value) => {
          set(name, value);
          if (value === 'row') rows.push(own()[1]!);
        };
        await change(() => (screen.getByRole('button').firstChild!.nodeValue = 'Send'));
        expect(rows).toEqual(['']);
      });

      it('the content of the header is never copied, nor moved', async () => {
        const copy = vi.spyOn(Node.prototype, 'cloneNode');
        render(<Page />);
        watchers[0]!.report(false);
        await change(() => (screen.getByRole('button').firstChild!.nodeValue = 'Send'));
        watchers[0]!.report(true);
        expect(copy).not.toHaveBeenCalled();
      });

      it('a checked radio button in the header stays checked', async () => {
        render(<Page />);
        watchers[0]!.report(false);
        await change(() => screen.getByRole('button').insertAdjacentHTML('afterend', '<input type="radio" name="view" checked>'));
        await change(() => (screen.getByRole('button').firstChild!.nodeValue = 'Send'));
        expect(screen.getByRole('radio')).toBeChecked();
      });

      it('stops with the page', async () => {
        const { unmount } = render(<Page />);
        const element = header();
        const button = screen.getByRole('button');
        unmount();
        await change(() => button.append('!'));
        expect(element.hasAttribute('data-object-page-pinned')).toBe(false);
      });
    });

    it('without IntersectionObserver the page works, natural', () => {
      vi.stubGlobal('IntersectionObserver', undefined);
      render(<Page />);
      expect([pinned().offset, isCondensed()]).toEqual(['95px', false]);
    });

    describe('the focused action is whole in the row', () => {
      const at = (element: Element, left: number, right: number) => {
        element.getBoundingClientRect = () => ({ left, right, top: 0, bottom: 36, height: 36, width: right - left, x: left, y: 0, toJSON: () => ({}) });
      };
      /** A row from 100 to 300px, scrolled by 50, and an action. */
      const show = (left: number, right: number) => {
        render(<Page />);
        const button = screen.getByRole('button');
        const row = button.parentElement!;
        at(row, 100, 300);
        at(button, left, right);
        row.scrollLeft = 50;
        return { button, row };
      };
      it.each([
        ['past the right edge', 250, 340, 94],
        ['past the left edge', 80, 160, 26],
        ['whole, 4px from both edges', 104, 296, 50],
        ['a pixel closer to the right edge', 110, 297, 51],
        ['a pixel closer to the left edge', 103, 200, 49],
        ['larger than the row, cut at its start: its start', 90, 400, 36],
        ['larger than the row, cut at its end: its start', 110, 400, 56],
      ])('%s', (_name, left, right, expected) => {
        const { button, row } = show(left, right);
        act(() => button.focus());
        expect(row.scrollLeft, 'natural: no row to scroll').toBe(50);
        watchers[0]!.report(false);
        expect(row.scrollLeft).toBe(expected);
        row.scrollLeft = 50;
        act(() => button.blur());
        act(() => button.focus());
        expect(row.scrollLeft).toBe(expected);
      });
      it('measured again (a longer label, a narrower page): the focused action is brought back whole', () => {
        const { button, row } = show(110, 250);
        watchers[0]!.report(false);
        act(() => button.focus());
        expect(row.scrollLeft).toBe(50);
        at(button, 250, 340);
        resize();
        expect(row.scrollLeft).toBe(94);
      });
      /** The row scrolled by hand: the action moves with it. */
      const move = ({ button, row }: ReturnType<typeof show>, to: number) => {
        const { left, right } = button.getBoundingClientRect();
        at(button, left + row.scrollLeft - to, right + row.scrollLeft - to);
        row.scrollLeft = to;
      };
      it('measured again after the row has been moved by hand: it stays, until the focus arrives again', () => {
        const shown = show(110, 250);
        const { button, row } = shown;
        watchers[0]!.report(false);
        act(() => button.focus());
        move(shown, 120);
        resize();
        expect(row.scrollLeft).toBe(120);
        resize();
        expect(row.scrollLeft).toBe(120);
        // Now at 40px, 64 short of the place where it is whole in the row.
        act(() => button.blur());
        act(() => button.focus());
        expect(row.scrollLeft).toBe(56);
      });
      it('brought into view, then longer: whole again, from where it has been brought', () => {
        const { button, row } = show(250, 340);
        watchers[0]!.report(false);
        act(() => button.focus());
        expect(row.scrollLeft).toBe(94);
        // Where the scroll has brought it, 10px longer.
        at(button, 206, 306);
        resize();
        expect(row.scrollLeft).toBe(104);
      });
      it('whole already: the position is not written, which would end a smooth scroll', () => {
        const { button, row } = show(110, 250);
        watchers[0]!.report(false);
        const write = vi.fn();
        Object.defineProperty(row, 'scrollLeft', { configurable: true, get: () => 50, set: write });
        act(() => button.focus());
        resize();
        expect(write).not.toHaveBeenCalled();
        at(button, 110, 299);
        resize();
        expect(write).toHaveBeenCalledWith(53);
      });
      it('an action wider than the row, at its start: its start is kept in view', () => {
        const { button, row } = show(110, 400);
        watchers[0]!.report(false);
        act(() => button.focus());
        expect(row.scrollLeft).toBe(56);
        at(button, 104, 394);
        resize();
        at(button, 90, 500);
        resize();
        expect(row.scrollLeft).toBe(42);
      });
      it('another strip to watch: the first call of the new observer, which changes nothing, leaves the row', () => {
        const shown = show(110, 250);
        watchers[0]!.report(false);
        act(() => shown.button.focus());
        move(shown, 120);
        // A taller row: 60px, and its 16px of padding. The natural header alone, at 96, is just over the cap.
        clientHeight = 238;
        condensedRow = 60;
        resize();
        expect(watchers).toHaveLength(2);
        watchers[1]!.report(false);
        expect(shown.row.scrollLeft).toBe(120);
      });
      it('the focus on the row itself (a Tab stop in Firefox): it stays where it was scrolled', () => {
        const { row } = show(250, 340);
        watchers[0]!.report(false);
        row.tabIndex = 0;
        act(() => row.focus());
        expect(row).toHaveFocus();
        expect(row.scrollLeft).toBe(50);
      });
      it('focus elsewhere: the row stays', () => {
        const { row } = show(250, 340);
        watchers[0]!.report(false);
        expect(row.scrollLeft).toBe(50);
        act(() => header().querySelector('h1')!.focus());
        expect(row.scrollLeft).toBe(50);
      });
    });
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

  describe('a pinned area that grows does not cover the control in use (#791)', () => {
    const titleRow = () => screen.getByTestId('header').firstElementChild!.firstElementChild!;
    /** The page as the browser laid it out: the first call of an observer. */
    const laidOut = () => resize(...document.querySelectorAll('*'));
    /** The title wraps: 143px pinned become 171. */
    const wrap = () => {
      heights.title = 60;
      resize(titleRow());
      expect(pinned().offset).toBe('171px');
    };

    it('the title wraps: the field ends 8px below, once', () => {
      render(<Page field />);
      laidOut();
      act(() => screen.getByTestId('field').focus());
      scrollerElement().scrollTop = 500;
      fieldTop = 143;
      wrap();
      expect(scrollerElement().scrollTop).toBe(500 - 36);
      // The same height again, with a field that is under it by now: scrolled there by hand.
      fieldTop = 150;
      laidOut();
      expect(scrollerElement().scrollTop).toBe(500 - 36);
    });

    it.each([
      ['partly under it already', 142],
      ['clear of the new height', 171],
    ] as const)('%s: nothing moves', (_name, top) => {
      render(<Page field />);
      laidOut();
      act(() => screen.getByTestId('field').focus());
      scrollerElement().scrollTop = 500;
      fieldTop = top;
      wrap();
      expect(scrollerElement().scrollTop).toBe(500);
    });

    it.each([
      ['a control taller than the room left', 600 - 171 - 8 + 1],
      ['a control taller than the scroller', 900],
    ] as const)('%s (a text area) is cleared like any other: its first line must not stay under the header', (_name, height) => {
      render(<Page field />);
      laidOut();
      act(() => screen.getByTestId('field').focus());
      scrollerElement().scrollTop = 500;
      fieldTop = 143;
      fieldHeight = height;
      wrap();
      expect(scrollerElement().scrollTop).toBe(500 - 36);
    });

    it('a part appears: checked once the browser has laid the page out, not in the commit', () => {
      const { rerender } = render(<Page field actions={false} />);
      laidOut();
      act(() => screen.getByTestId('field').focus());
      scrollerElement().scrollTop = 500;
      // Pushed down by the header in the commit, then back in place (scroll anchoring).
      fieldTop = 148;
      rerender(<Page field />);
      expect(pinned().offset).toBe('143px');
      fieldTop = 100;
      laidOut();
      expect(scrollerElement().scrollTop).toBe(500 - 51);
    });

    it('the first measure moves nothing, nor does a page hidden and shown again', () => {
      render(<Page field />);
      act(() => screen.getByTestId('field').focus());
      scrollerElement().scrollTop = 500;
      fieldTop = 60;
      laidOut();
      clientHeight = 0;
      resize();
      expect(pinned().offset, 'what was measured is kept').toBe('143px');
      clientHeight = 600;
      resize();
      expect(pinned().offset).toBe('143px');
      expect(scrollerElement().scrollTop).toBe(500);
    });

    it('a title focused by a jump, or a control in a layer over the page: nothing moves; a page inside a dialog is a page', () => {
      const { unmount } = render(<Page field />);
      laidOut();
      scrollerElement().scrollTop = 500;
      fieldTop = 143;
      const field = screen.getByTestId('field');
      act(() => field.focus());
      field.tabIndex = -1;
      wrap();
      expect(scrollerElement().scrollTop).toBe(500);
      unmount();

      for (const inside of [true, false]) {
        heights.title = 32;
        const { unmount: close } = inside
          ? render(
              <ObjectPage>
                <ObjectPageHeader data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="Record" actions={<button data-part="actions">Edit</button>} />
                <ObjectPageSection id="a" title="A">
                  <div role="dialog" aria-label="Note">
                    <input data-testid="field" aria-label="Field" />
                  </div>
                </ObjectPageSection>
                <ObjectPageSection id="b" title="B" />
              </ObjectPage>,
            )
          : render(
              <div role="dialog" aria-label="Record">
                <Page field />
              </div>,
            );
        laidOut();
        act(() => screen.getByTestId('field').focus());
        scrollerElement().scrollTop = 500;
        wrap();
        expect(scrollerElement().scrollTop).toBe(inside ? 500 : 500 - 36);
        close();
      }
    });
  });

  it.each([
    ['a dialog element', <dialog key="l" open />],
    ['a popover', <div key="l" ref={(node) => node?.setAttribute('popover', 'manual')} style={{ display: 'block' }} />],
  ] as const)('a control in %s over the page: nothing moves when the pinned area grows', (_name, layer) => {
    render(
      <ObjectPage>
        <ObjectPageHeader data-testid="header" style={{ paddingTop: 16, paddingBottom: 8 }} title="Record" />
        {cloneElement(layer, {}, <input data-testid="field" aria-label="Field" />)}
        <ObjectPageSection id="a" title="A" />
      </ObjectPage>,
    );
    resize();
    act(() => screen.getByTestId('field').focus());
    expect(screen.getByTestId('field')).toHaveFocus();
    scrollerElement().scrollTop = 500;
    fieldTop = 60;
    heights.title = 60;
    resize();
    expect(pinned().offset).toBe('76px');
    expect(scrollerElement().scrollTop).toBe(500);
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
      ['the subtitle', { subtitle: false }],
      ['the actions', { actions: false }],
      ['a section', { sections: 1 }],
    ] as const)('closing after %s appeared with the focus in a Field, which hears of the keyboard first: the control ends below the header', (_name, without) => {
      const { rerender } = render(<Page field="Field" {...without} />);
      resize(...document.querySelectorAll('*'));
      act(() => screen.getByTestId('field').focus());
      keyboard(68 + 400);
      rerender(<Page field="Field" />);
      resize(...document.querySelectorAll('*'));
      expect(pinned().offset).toBe('47px');
      scrollerElement().scrollTop = 500;
      fieldTop = 47;
      keyboard(0);
      expect(pinned().offset).toBe('143px');
      expect(scrollerElement().scrollTop).toBe(500 - 104);
    });

    it('with the keyboard open, a control taller than the room above it is cleared too', () => {
      render(<Page field />);
      act(() => screen.getByTestId('field').focus());
      keyboard(68 + 100);
      scrollerElement().scrollTop = 500;
      fieldTop = 143;
      fieldHeight = 500 - 171 - 8 + 1;
      heights.title = 60;
      resize();
      expect(pinned().offset).toBe('171px');
      expect(scrollerElement().scrollTop).toBe(500 - 36);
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
