import { createRef, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageLayout } from '../page-layout/PageLayout';
import { DEFAULT_LABELS, PageInfo, type PageInfoItem } from './PageInfo';
import { FOCUS_RING_INSET_OVER_CHILD } from '../internal/focus-ring';

afterEach(cleanup);

const ITEMS: PageInfoItem[] = [
  { id: 'open', label: 'Open', value: 12 },
  { id: 'overdue', label: 'Overdue', value: 3 },
  { id: 'total', label: 'Total', value: '€ 4,200' },
];

const Icon = () => (
  <svg data-testid="icon" viewBox="0 0 16 16">
    <circle cx="8" cy="8" r="6" />
  </svg>
);

const list = () => screen.getByRole('list');
const items = () => within(list()).getAllByRole('listitem');
const valueOf = (li: HTMLElement) => li.querySelector('[data-rop-page-info-value]') as HTMLElement;

// --- A jsdom layout for the cards scroller: the element whose first child is the list. ---------------

interface Layout {
  scrollWidth: number;
  clientWidth: number;
}
const isScroller = (el: Element) => el.firstElementChild?.tagName === 'UL';

function mockLayout(initial: Layout) {
  const layout = { ...initial };
  const lefts = new WeakMap<Element, number>();
  const proto = Element.prototype;
  const names = ['scrollWidth', 'clientWidth', 'scrollLeft'] as const;
  const saved = names.map((name) => [name, Object.getOwnPropertyDescriptor(proto, name)] as const);
  Object.defineProperty(proto, 'scrollWidth', { configurable: true, get: function (this: Element) { return isScroller(this) ? layout.scrollWidth : 0; } });
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: function (this: Element) { return isScroller(this) ? layout.clientWidth : 0; } });
  Object.defineProperty(proto, 'scrollLeft', {
    configurable: true,
    get: function (this: Element) { return lefts.get(this) ?? 0; },
    set: function (this: Element, v: number) { lefts.set(this, Math.max(0, Math.min(v, layout.scrollWidth - layout.clientWidth))); },
  });
  return {
    layout,
    restore: () => {
      for (const [name, desc] of saved) {
        if (desc) Object.defineProperty(proto, name, desc);
        else delete (proto as unknown as Record<string, unknown>)[name];
      }
    },
  };
}

describe('PageInfo: the list', () => {
  it('renders N items in a list named by `label`, each label read with its value', () => {
    render(<PageInfo items={ITEMS} label="Records summary" />);
    expect(screen.getByRole('list', { name: 'Records summary' })).toBeInTheDocument();
    expect(items()).toHaveLength(3);
    expect(items().map((li) => li.textContent)).toEqual(['Open 12', '·Overdue 3', '·Total € 4,200']);
    // The separator is decorative: the text read is the label then the value.
    for (const li of items().slice(1)) expect(li.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(list().tagName).toBe('UL');
  });

  it('is named "Summary" by default, and by `labels.list` without `label`', () => {
    expect(DEFAULT_LABELS.list).toBe('Summary');
    const { rerender } = render(<PageInfo items={ITEMS} />);
    expect(screen.getByRole('list', { name: 'Summary' })).toBeInTheDocument();
    rerender(<PageInfo items={ITEMS} labels={{ list: 'Riepilogo' }} />);
    expect(screen.getByRole('list', { name: 'Riepilogo' })).toBeInTheDocument();
    rerender(<PageInfo items={ITEMS} label="Totals" labels={{ list: 'Riepilogo' }} />);
    expect(screen.getByRole('list', { name: 'Totals' })).toBeInTheDocument();
  });

  it('renders one item alone, with no separator', () => {
    render(<PageInfo items={ITEMS.slice(0, 1)} />);
    expect(items()).toHaveLength(1);
    expect(items()[0]!.textContent).toBe('Open 12');
  });

  it('renders nothing for an empty list, and the PageLayout info slot stays empty', () => {
    const { container } = render(<PageInfo items={[]} />);
    expect(container).toBeEmptyDOMElement();
    cleanup();
    render(<PageLayout data-testid="layout" title="Reports" info={<PageInfo items={[]} />} filters={<input aria-label="Search" />} />);
    expect(screen.queryByRole('list')).toBeNull();
    const layout = screen.getByTestId('layout');
    // Title area, info slot (empty: hidden by its `:empty` rule), filters, body.
    expect(layout.children[1]).toBeEmptyDOMElement();
    expect(layout.children[1]!.className).toContain('empty:hidden');
  });

  it('mounts from empty to filled and back', () => {
    const { rerender, container } = render(<PageInfo items={[]} variant="cards" />);
    rerender(<PageInfo items={ITEMS} variant="cards" />);
    expect(items()).toHaveLength(3);
    rerender(<PageInfo items={[]} variant="cards" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PageInfo: values', () => {
  it('formats a number with Intl.NumberFormat in `locale`, and shows strings and nodes as they are', () => {
    const node = <strong data-testid="node">7 days</strong>;
    render(
      <PageInfo
        locale="de-DE"
        items={[
          { id: 'n', label: 'Count', value: 1234.5 },
          { id: 's', label: 'Text', value: '1234.5' },
          { id: 'e', label: 'Node', value: node },
          { id: 'z', label: 'Zero', value: 0 },
        ]}
      />,
    );
    expect(valueOf(items()[0]!).textContent).toBe(new Intl.NumberFormat('de-DE').format(1234.5));
    expect(valueOf(items()[0]!).textContent).toBe('1.234,5');
    expect(valueOf(items()[1]!).textContent).toBe('1234.5');
    expect(within(valueOf(items()[2]!)).getByTestId('node')).toBeInTheDocument();
    expect(valueOf(items()[3]!).textContent).toBe('0');
  });

  it('formats with the runtime default locale without `locale`', () => {
    render(<PageInfo items={[{ id: 'n', label: 'Count', value: 1234567 }]} />);
    expect(valueOf(items()[0]!).textContent).toBe(new Intl.NumberFormat(undefined).format(1234567));
  });

  // Presentation only (Absent-values rule, spec §1.13.1): a value that would render nothing is shown as absent.
  it.each<[string, ReactNode]>([
    ['null', null],
    ['undefined', undefined],
    ['an empty string', ''],
    ['a blank string', '   '],
    ['false', false],
    ['true', true],
    ['an empty fragment', <></>],
  ])('shows an absent value (%s) as a dash read as `labels.empty`, never as text of the value', (_, value) => {
    const { rerender } = render(<PageInfo items={[{ id: 'a', label: 'Due', value }]} />);
    const el = valueOf(items()[0]!);
    expect(el.textContent).toBe(`—${DEFAULT_LABELS.empty}`);
    expect(DEFAULT_LABELS.empty).toBe('Not available');
    expect(within(el).getByText('—')).toHaveAttribute('aria-hidden', 'true');
    expect(within(el).getByText('Not available')).toHaveClass('sr-only');
    expect(items()[0]!.textContent).toBe(`Due —${DEFAULT_LABELS.empty}`);
    rerender(<PageInfo items={[{ id: 'a', label: 'Due', value }]} labels={{ empty: 'Nessun valore' }} />);
    expect(within(valueOf(items()[0]!)).getByText('Nessun valore')).toBeInTheDocument();
  });

  it('keeps the value node when a value changes or loads (placeholder, then the value)', () => {
    const { rerender } = render(<PageInfo items={[{ id: 'a', label: 'Open', value: null }]} variant="cards" />);
    const before = valueOf(items()[0]!);
    rerender(<PageInfo items={[{ id: 'a', label: 'Open', value: 12 }]} variant="cards" />);
    expect(valueOf(items()[0]!)).toBe(before);
    rerender(<PageInfo items={[{ id: 'a', label: 'Open', value: 1234 }]} variant="cards" locale="en-US" />);
    expect(valueOf(items()[0]!)).toBe(before);
    expect(before.textContent).toBe('1,234');
  });

  it('hydrates server markup with an explicit locale without a mismatch', async () => {
    const el = <PageInfo items={[{ id: 'n', label: 'Total', value: 1234567.89 }]} locale="de-DE" variant="cards" />;
    const host = document.createElement('div');
    host.innerHTML = renderToString(el);
    document.body.appendChild(host);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const recoverable = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;
    await act(async () => {
      root = hydrateRoot(host, el, { onRecoverableError: recoverable });
    });
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
    expect(host.textContent).toContain('1.234.567,89');
    act(() => root!.unmount());
    host.remove();
    errors.mockRestore();
  });
});

describe('PageInfo: icons', () => {
  it('hides the icon from assistive technology and sizes it by the small icon step', () => {
    render(<PageInfo items={[{ id: 'a', label: 'Open', value: 1, icon: <Icon /> }, { id: 'b', label: 'Total', value: 2 }]} />);
    const slot = screen.getByTestId('icon').closest('[aria-hidden="true"]') as HTMLElement;
    expect(slot).not.toBeNull();
    expect(items()[0]!.contains(slot)).toBe(true);
    expect(slot.className).toContain('[&_svg]:size-(--icon-rop-sm)');
    // No icon given: no slot.
    expect(items()[1]!.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });

  it('flat: the icon is part of the text line, 0.25rem before the label; cards: a box of the card, with no extra margin', () => {
    const one = [{ id: 'a', label: 'Open', value: 1, icon: <Icon /> }];
    const { rerender } = render(<PageInfo items={one} />);
    const slotClasses = () => (screen.getByTestId('icon').closest('[aria-hidden="true"]') as HTMLElement).className.split(' ');
    expect(slotClasses()).toEqual(expect.arrayContaining(['inline-block', 'me-1']));
    // tailwind-merge drops the slot's own display: one display only.
    expect(slotClasses()).not.toContain('block');
    rerender(<PageInfo items={one} variant="cards" />);
    expect(slotClasses()).toContain('block');
    expect(slotClasses()).not.toContain('inline-block');
    expect(slotClasses()).not.toContain('me-1');
  });
});

describe('PageInfo: a label that renders a block element', () => {
  // The layout is measured in e2e/page-info-flat-block-label.spec.ts: jsdom has none.
  it('flat: the label carries the rule that lays the block out inline, the markup as given; cards: no such rule', () => {
    const withDiv = [{ id: 'status', label: <div data-testid="block">Status</div>, value: 3 }];
    const { rerender } = render(<PageInfo items={withDiv} />);
    const block = screen.getByTestId('block');
    const inlineRule = () => (block.parentElement as HTMLElement).className.split(' ').filter((cls) => cls.endsWith(':inline'));
    expect(inlineRule()).toEqual(['[:where(&_:is(div,p):only-child:not(:empty,[hidden],[popover],[class],[style]))]:inline']);
    expect(block).not.toHaveAttribute('class');
    expect(items()[0]).toHaveTextContent('Status 3');
    rerender(<PageInfo items={withDiv} variant="cards" />);
    expect(screen.getByTestId('block')).toBe(block);
    expect(inlineRule()).toEqual([]);
  });
});

describe('PageInfo: variants', () => {
  it('keeps every item and value node when `variant` changes after mount', () => {
    const { rerender } = render(<PageInfo items={ITEMS} />);
    const lis = items();
    const values = lis.map(valueOf);
    const ul = list();
    rerender(<PageInfo items={ITEMS} variant="cards" />);
    expect(list()).toBe(ul);
    expect(items()).toEqual(lis);
    expect(items().map(valueOf)).toEqual(values);
    rerender(<PageInfo items={ITEMS} variant="flat" />);
    expect(items().map(valueOf)).toEqual(values);
  });

  it('cards: no separator, two edge shades hidden from assistive technology; flat: no shades', () => {
    const { container, rerender } = render(<PageInfo items={ITEMS} variant="cards" />);
    expect(items().map((li) => li.textContent)).toEqual(['Open 12', 'Overdue 3', 'Total € 4,200']);
    const shades = container.querySelectorAll('[data-rop-page-info-edge]');
    expect(Array.from(shades, (s) => s.getAttribute('data-rop-page-info-edge'))).toEqual(['start', 'end']);
    for (const shade of shades) expect(shade).toHaveAttribute('aria-hidden', 'true');
    rerender(<PageInfo items={ITEMS} />);
    expect(container.querySelectorAll('[data-rop-page-info-edge]')).toHaveLength(0);
  });

  it('never uses a title size or the primary colour for a value (principle 8)', () => {
    const { rerender } = render(<PageInfo items={ITEMS} variant="cards" />);
    const check = () => {
      for (const li of items()) {
        const cls = valueOf(li).className + ' ' + li.className;
        expect(cls).not.toMatch(/text-rop-title-(md|lg)|text-rop-primary-text/);
      }
    };
    check();
    expect(valueOf(items()[0]!).className).toContain('text-rop-title-sm');
    rerender(<PageInfo items={ITEMS} />);
    check();
    expect(valueOf(items()[0]!).className).not.toContain('text-rop-title');
  });
});

describe('PageInfo: the cards scroller', () => {
  let mock: ReturnType<typeof mockLayout>;
  beforeEach(() => {
    mock = mockLayout({ scrollWidth: 600, clientWidth: 300 });
  });
  afterEach(() => mock.restore());

  const scroller = () => list().parentElement as HTMLElement;

  it('is a named, focusable region while the cards overflow, with the end edge marked', () => {
    render(<PageInfo items={ITEMS} variant="cards" />);
    const region = screen.getByRole('region', { name: 'Summary' });
    expect(region).toBe(scroller());
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveAttribute('data-rop-overflow-end');
    expect(region).not.toHaveAttribute('data-rop-overflow-start');
  });

  it('moves the edge mark to the start when scrolled to the end, and to both sides in between', () => {
    render(<PageInfo items={ITEMS} variant="cards" />);
    const el = scroller();
    el.scrollLeft = 150;
    fireEvent.scroll(el);
    expect(el).toHaveAttribute('data-rop-overflow-start');
    expect(el).toHaveAttribute('data-rop-overflow-end');
    el.scrollLeft = 300;
    fireEvent.scroll(el);
    expect(el).toHaveAttribute('data-rop-overflow-start');
    expect(el).not.toHaveAttribute('data-rop-overflow-end');
  });

  it('scrolls by 40px per arrow key (right towards the end, left back), and ignores modified and other keys', () => {
    render(<PageInfo items={ITEMS} variant="cards" />);
    const el = screen.getByRole('region');
    expect(fireEvent.keyDown(el, { key: 'ArrowRight' })).toBe(false);
    expect(el.scrollLeft).toBe(40);
    fireEvent.keyDown(el, { key: 'ArrowRight' });
    fireEvent.keyDown(el, { key: 'ArrowLeft' });
    expect(el.scrollLeft).toBe(40);
    for (const mod of ['altKey', 'ctrlKey', 'metaKey']) {
      expect(fireEvent.keyDown(el, { key: 'ArrowRight', [mod]: true })).toBe(true);
    }
    expect(fireEvent.keyDown(el, { key: 'ArrowDown' })).toBe(true);
    expect(fireEvent.keyDown(el, { key: 'Enter' })).toBe(true);
    expect(el.scrollLeft).toBe(40);
    // Ten presses reach the end (300px) and stop there; the end mark moves to the start.
    for (let i = 0; i < 10; i++) fireEvent.keyDown(el, { key: 'ArrowRight' });
    fireEvent.scroll(el);
    expect(el.scrollLeft).toBe(300);
    expect(el).toHaveAttribute('data-rop-overflow-start');
    expect(el).not.toHaveAttribute('data-rop-overflow-end');
  });

  it('draws the focus line of the cards scroller on the root, above the row, and none in the flat mode (principle 6)', () => {
    const { container, rerender } = render(<PageInfo items={ITEMS} variant="cards" />);
    const root = () => container.firstElementChild as HTMLElement;
    const classes = () => root().className.split(' ');
    // The ring of the focus module for a marked child (a 2px line 2px inside the box of the root, in the focus colour
    // while the scroller has the keyboard focus, in the system colour under forced colours), on a pseudo-element that
    // is always a box over the root.
    for (const cls of [...FOCUS_RING_INSET_OVER_CHILD.split(' '), 'after:absolute', 'after:inset-0', 'supports-[forced-color-adjust:none]:after:forced-color-adjust-none'])
      expect(classes()).toContain(cls);
    // The line is in the root's 4px padding, around the scroller, which clips the cards at its own edge. From 40rem
    // (no region) the scroller fills that padding, so the cards line up with the page, except while it keeps the focus.
    expect(classes()).toContain('p-1');
    for (const cls of ['@min-[39.5rem]:-m-1', '@min-[39.5rem]:focus:m-0']) expect(scroller().className.split(' ')).toContain(cls);
    expect(scroller().className.split(' ')).not.toContain('p-1');
    // The selector of the root reaches the scroller, and the scroller draws no line of its own.
    expect(root().querySelector(':scope > [data-rop-focus-child]')).toBe(scroller());
    expect(scroller().className.split(' ')).toContain('[outline:none]');
    expect(scroller().className).not.toMatch(/focus-visible/);
    // While it scrolls it is on a compositor layer of its own from the start, so taking the focus does not redraw it.
    expect(scroller().className.split(' ')).toContain('[will-change:scroll-position]');
    rerender(<PageInfo items={ITEMS} />);
    expect(root().className).not.toMatch(/outline/);
  });

  it('does not take the arrow keys while it does not scroll', () => {
    mock.layout.scrollWidth = 300;
    render(<PageInfo items={ITEMS} variant="cards" />);
    expect(fireEvent.keyDown(scroller(), { key: 'ArrowRight' })).toBe(true);
  });

  it('is neither a region nor a focus stop when everything fits', () => {
    mock.layout.scrollWidth = 300;
    render(<PageInfo items={ITEMS} variant="cards" />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(scroller()).not.toHaveAttribute('tabindex');
    // A name on a plain container is not allowed (no role to carry it): the name stays on the list only.
    expect(scroller()).not.toHaveAttribute('aria-label');
    expect(scroller()).not.toHaveAttribute('data-rop-overflow-end');
  });

  it('stops being a region when the cards come to fit (a wider container), and becomes one again', () => {
    render(<PageInfo items={ITEMS} variant="cards" />);
    const el = scroller();
    expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
    // The engine measures on a scroll that moves: scrolled first, then the content fits and the scroll is back at 0.
    el.scrollLeft = 150;
    fireEvent.scroll(el);
    mock.layout.scrollWidth = 300;
    el.scrollLeft = 0;
    fireEvent.scroll(el);
    expect(screen.queryByRole('region')).toBeNull();
    expect(el).not.toHaveAttribute('tabindex');
    expect(el).not.toHaveAttribute('aria-label');
    mock.layout.scrollWidth = 600;
    el.scrollLeft = 100;
    fireEvent.scroll(el);
    expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
  });

  it('keeps the focus: a focused region that comes to fit stays a focusable region until it loses the focus', () => {
    render(
      <>
        <PageInfo items={ITEMS} variant="cards" />
        <button type="button">After</button>
      </>,
    );
    const el = scroller();
    act(() => el.focus());
    expect(el).toHaveFocus();
    // The container grows past 40rem: the cards come to fit.
    el.scrollLeft = 150;
    fireEvent.scroll(el);
    mock.layout.scrollWidth = 300;
    el.scrollLeft = 0;
    fireEvent.scroll(el);
    expect(el).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
    expect(el).toHaveAttribute('tabindex', '0');
    // It no longer scrolls, so it no longer takes the arrow keys.
    expect(fireEvent.keyDown(el, { key: 'ArrowRight' })).toBe(true);
    // Once the focus leaves it, it is a plain container again.
    act(() => screen.getByRole('button', { name: 'After' }).focus());
    expect(screen.queryByRole('region')).toBeNull();
    expect(el).not.toHaveAttribute('tabindex');
    expect(el).not.toHaveAttribute('aria-label');
  });

  it('keeps the focus when the variant changes to flat while the region has it, until the focus leaves', () => {
    const { rerender } = render(<PageInfo items={ITEMS} variant="cards" />);
    const el = scroller();
    act(() => el.focus());
    rerender(<PageInfo items={ITEMS} variant="flat" />);
    expect(el).toHaveFocus();
    expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
    // Flat text does not scroll: the arrow keys are left to the page.
    expect(fireEvent.keyDown(el, { key: 'ArrowRight' })).toBe(true);
    act(() => el.blur());
    expect(screen.queryByRole('region')).toBeNull();
    expect(el).not.toHaveAttribute('tabindex');
  });

  describe('a blur of the window does not end the focus hold', () => {
    // A region that had the focus and then came to fit (its container grew past 40rem).
    const heldRegion = () => {
      render(
        <>
          <PageInfo items={ITEMS} variant="cards" />
          <button type="button">After</button>
        </>,
      );
      const el = scroller();
      act(() => el.focus());
      el.scrollLeft = 150;
      fireEvent.scroll(el);
      mock.layout.scrollWidth = 300;
      el.scrollLeft = 0;
      fireEvent.scroll(el);
      expect(el).toHaveFocus();
      return el;
    };
    const windowFocus = (focused: boolean) => vi.spyOn(document, 'hasFocus').mockReturnValue(focused);
    afterEach(() => vi.restoreAllMocks());

    it('the window loses the focus: the scroller, still the active element, stays a focusable region', () => {
      const el = heldRegion();
      windowFocus(false);
      // The browser blurs the scroller and leaves it the active element of its document.
      fireEvent.blur(el);
      expect(document.activeElement).toBe(el);
      expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
      expect(el).toHaveAttribute('tabindex', '0');
      // The window comes back, then the focus really leaves: the hold ends.
      windowFocus(true);
      fireEvent.focus(el);
      act(() => screen.getByRole('button', { name: 'After' }).focus());
      expect(screen.queryByRole('region')).toBeNull();
      expect(el).not.toHaveAttribute('tabindex');
    });

    // While the window is in the background, Chromium sends the scroller no `blur`/`focusout` when a script moves the
    // focus: the test stops those events on the document before React sees them, as the browser does.
    const withoutFocusEvents = (move: () => void, doc: Document = document) => {
      const types = ['blur', 'focusout', 'focus', 'focusin'];
      const stop = (event: Event) => event.stopPropagation();
      for (const type of types) doc.addEventListener(type, stop, true);
      try {
        act(move);
      } finally {
        for (const type of types) doc.removeEventListener(type, stop, true);
      }
    };
    const windowGetsTheFocus = (win: Window = window) => act(() => void win.dispatchEvent(new FocusEvent('focus')));
    const focusListeners = (win: Window = window) => {
      const add = vi.spyOn(win, 'addEventListener');
      const remove = vi.spyOn(win, 'removeEventListener');
      const of = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === 'focus').map(([, listener]) => listener);
      return { added: () => of(add), removed: () => of(remove) };
    };

    it('a focus moved away while the window is in the background ends the hold when the window has the focus again', () => {
      const el = heldRegion();
      const after = screen.getByRole('button', { name: 'After' });
      windowFocus(false);
      fireEvent.blur(el);
      withoutFocusEvents(() => after.focus());
      expect(document.activeElement).toBe(after);
      // No event reached the scroller: the hold is still on while the window is in the background.
      expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
      windowFocus(true);
      windowGetsTheFocus();
      expect(document.activeElement).toBe(after);
      expect(screen.queryByRole('region')).toBeNull();
      expect(el).not.toHaveAttribute('tabindex');
      expect(el).not.toHaveAttribute('aria-label');
    });

    it('a script that drops the focus while the window is in the background: the hold ends when the window has the focus again', () => {
      const el = heldRegion();
      windowFocus(false);
      fireEvent.blur(el);
      withoutFocusEvents(() => el.blur());
      expect(document.activeElement).toBe(document.body);
      expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
      windowFocus(true);
      windowGetsTheFocus();
      expect(document.activeElement).toBe(document.body);
      expect(screen.queryByRole('region')).toBeNull();
      expect(el).not.toHaveAttribute('tabindex');
    });

    it('the window gets the focus back with the scroller still the active element: the hold stays', () => {
      const el = heldRegion();
      windowFocus(false);
      fireEvent.blur(el);
      windowFocus(true);
      windowGetsTheFocus();
      expect(document.activeElement).toBe(el);
      expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
      expect(el).toHaveAttribute('tabindex', '0');
      // The hold no longer waits for the window: a later window focus with the focus elsewhere leaves it alone, and
      // a real loss of focus ends it.
      act(() => screen.getByRole('button', { name: 'After' }).focus());
      expect(screen.queryByRole('region')).toBeNull();
    });

    it('one window listener while the hold waits for the window, removed when the window has the focus again', () => {
      const listeners = focusListeners();
      const el = heldRegion();
      expect(listeners.added()).toHaveLength(0);
      windowFocus(false);
      fireEvent.blur(el);
      // A second window blur while the hold already waits registers nothing more.
      fireEvent.blur(el);
      expect(listeners.added()).toHaveLength(1);
      expect(listeners.removed()).toHaveLength(0);
      windowFocus(true);
      windowGetsTheFocus();
      expect(listeners.removed()).toEqual(listeners.added());
      // Back to a plain hold: the next window blur waits again, with one new listener.
      windowFocus(false);
      fireEvent.blur(el);
      expect(listeners.added()).toHaveLength(2);
    });

    it('the window listener is removed when the hold ends another way, and on unmount', () => {
      const listeners = focusListeners();
      const el = heldRegion();
      windowFocus(false);
      fireEvent.blur(el);
      // The focus comes back to the scroller first: the hold no longer waits for the window.
      fireEvent.focus(el);
      expect(listeners.removed()).toEqual(listeners.added());
      expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
      // A loss of focus that the browser does report, while the window is in the background, ends the hold.
      fireEvent.blur(el);
      expect(listeners.added()).toHaveLength(2);
      act(() => el.blur());
      expect(screen.queryByRole('region')).toBeNull();
      expect(listeners.removed()).toEqual(listeners.added());
      // Unmount while the hold waits for the window.
      cleanup();
      mock.layout.scrollWidth = 600;
      const again = heldRegion();
      fireEvent.blur(again);
      expect(listeners.added()).toHaveLength(3);
      cleanup();
      expect(listeners.removed()).toEqual(listeners.added());
    });

    it('a variant change while the hold waits for the window keeps one listener, and the window still ends the hold', () => {
      const listeners = focusListeners();
      const { rerender } = render(
        <>
          <PageInfo items={ITEMS} variant="cards" />
          <button type="button">After</button>
        </>,
      );
      const el = scroller();
      act(() => el.focus());
      windowFocus(false);
      fireEvent.blur(el);
      rerender(
        <>
          <PageInfo items={ITEMS} variant="flat" />
          <button type="button">After</button>
        </>,
      );
      expect(scroller()).toBe(el);
      expect(screen.getByRole('region', { name: 'Summary' })).toBe(el);
      expect(listeners.added()).toHaveLength(1);
      expect(listeners.removed()).toHaveLength(0);
      withoutFocusEvents(() => screen.getByRole('button', { name: 'After' }).focus());
      windowFocus(true);
      windowGetsTheFocus();
      expect(screen.queryByRole('region')).toBeNull();
      expect(listeners.removed()).toEqual(listeners.added());
    });

    it("listens on the window of the scroller's own document (a frame), not on the top window", () => {
      const frame = document.createElement('iframe');
      document.body.append(frame);
      const frameWindow = frame.contentWindow as Window & typeof globalThis;
      const frameDocument = frameWindow.document;
      try {
        const container = frameDocument.createElement('div');
        frameDocument.body.append(container);
        const after = frameDocument.createElement('button');
        frameDocument.body.append(after);
        const view = render(<PageInfo items={ITEMS} variant="cards" />, { container });
        const el = container.firstElementChild?.firstElementChild as HTMLElement;
        // The layout mock patches the top window's `Element`: the frame's scroller gets its widths on the node.
        const box = { scrollWidth: 600, scrollLeft: 100 };
        Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => box.scrollWidth });
        Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 300 });
        Object.defineProperty(el, 'scrollLeft', { configurable: true, get: () => box.scrollLeft });
        fireEvent.scroll(el);
        act(() => el.focus());
        // The frame grows: the cards fit, the region keeps the focus.
        Object.assign(box, { scrollWidth: 300, scrollLeft: 0 });
        fireEvent.scroll(el);
        expect(frameDocument.activeElement).toBe(el);
        vi.spyOn(frameDocument, 'hasFocus').mockReturnValue(false);
        // The top document keeps the focus: only the frame is in the background.
        windowFocus(true);
        fireEvent.blur(el);
        expect(el).toHaveAttribute('role', 'region');
        // The frame gets the focus back with the scroller still its active element: the hold stays (the top
        // document's active element is not the scroller).
        windowGetsTheFocus(frameWindow);
        expect(el).toHaveAttribute('role', 'region');
        fireEvent.blur(el);
        withoutFocusEvents(() => after.focus(), frameDocument);
        expect(frameDocument.activeElement).toBe(after);
        expect(el).toHaveAttribute('role', 'region');
        // The top window getting the focus says nothing about the frame.
        windowGetsTheFocus();
        expect(el).toHaveAttribute('role', 'region');
        windowGetsTheFocus(frameWindow);
        expect(el).not.toHaveAttribute('role');
        expect(el).not.toHaveAttribute('tabindex');
        view.unmount();
      } finally {
        frame.remove();
      }
    });

    it('a blur while the window has the focus ends the hold', () => {
      const el = heldRegion();
      windowFocus(true);
      fireEvent.blur(el);
      expect(screen.queryByRole('region')).toBeNull();
      expect(el).not.toHaveAttribute('tabindex');
    });
  });

  it('a focus that enters a child of the scroller does not hold the region', () => {
    mock.layout.scrollWidth = 300;
    render(<PageInfo items={[{ id: 'a', label: 'Link', value: <a href="#x">Open</a> }]} variant="cards" />);
    act(() => screen.getByRole('link').focus());
    expect(screen.queryByRole('region')).toBeNull();
    expect(scroller()).not.toHaveAttribute('tabindex');
  });

  it('is never a region in the flat mode, even when the content is measured wider', () => {
    render(<PageInfo items={ITEMS} />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(scroller()).not.toHaveAttribute('tabindex');
    expect(scroller()).not.toHaveAttribute('aria-label');
  });

  it('removes its scroll listener on unmount', () => {
    const remove = vi.spyOn(HTMLElement.prototype, 'removeEventListener');
    const { unmount } = render(<PageInfo items={ITEMS} variant="cards" />);
    const el = scroller();
    unmount();
    expect(remove.mock.contexts.some((ctx, i) => ctx === el && remove.mock.calls[i]![0] === 'scroll')).toBe(true);
    remove.mockRestore();
  });
});

describe('PageInfo: identity, props and refs', () => {
  it('warns in development about a repeated id and still renders every item', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<PageInfo items={[ITEMS[0]!, { ...ITEMS[1]!, id: 'open' }, ITEMS[2]!]} />);
    expect(items()).toHaveLength(3);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[formrail] <PageInfo> duplicate item id "open"'));
    expect(warn).toHaveBeenCalledTimes(1);
    // No React key warning: the repeated id gets a key of its own.
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  it('does not warn when every id is unique', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<PageInfo items={ITEMS} />);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('leaks no non-DOM prop, merges className and forwards the ref to the root', () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <PageInfo
        ref={ref}
        items={ITEMS}
        variant="cards"
        labels={{ list: 'X' }}
        locale="en-US"
        className="max-w-none"
        data-testid="root"
        {...({} as { children?: ReactNode })}
      />,
    );
    const root = screen.getByTestId('root');
    expect(ref.current).toBe(root);
    expect(container.firstElementChild).toBe(root);
    for (const name of ['items', 'variant', 'labels', 'locale', 'label']) expect(root.hasAttribute(name)).toBe(false);
    // tailwind-merge: the consumer's max width replaces the component's, it is not appended to it.
    expect(root.className.split(' ')).toContain('max-w-none');
    expect(root.className.split(' ')).not.toContain('max-w-full');
  });
});
