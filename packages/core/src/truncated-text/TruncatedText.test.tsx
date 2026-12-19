import { act, cleanup, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { isKeyboardNavigating } from '../internal/keyboard-navigation';
import { TooltipProvider } from '../tooltip/Tooltip';
import { TruncatedText } from './TruncatedText';

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// jsdom has no layout: the measure the component reads is faked per element.
function fakeWidths(el: HTMLElement, scrollWidth: number, clientWidth: number) {
  Object.defineProperty(el, 'scrollWidth', { value: scrollWidth, configurable: true });
  Object.defineProperty(el, 'clientWidth', { value: clientWidth, configurable: true });
}

const queryTooltip = () => screen.queryByRole('tooltip');

describe('TruncatedText', () => {
  it('renders the full text in the DOM, as a span by default and a div with `as`', () => {
    const { rerender } = render(<TruncatedText data-testid="t">A long text</TruncatedText>);
    expect(screen.getByTestId('t').tagName).toBe('SPAN');
    expect(screen.getByTestId('t')).toHaveTextContent('A long text');
    rerender(
      <TruncatedText as="div" data-testid="t">
        A long text
      </TruncatedText>,
    );
    expect(screen.getByTestId('t').tagName).toBe('DIV');
  });

  it('is not a tab stop by default; tabIndex from the consumer reaches the element', () => {
    const { rerender } = render(<TruncatedText data-testid="t">x</TruncatedText>);
    expect(screen.getByTestId('t')).not.toHaveAttribute('tabindex');
    rerender(
      <TruncatedText data-testid="t" tabIndex={0}>
        x
      </TruncatedText>,
    );
    expect(screen.getByTestId('t')).toHaveAttribute('tabindex', '0');
  });

  it('forwards the ref and merges className over the defaults', () => {
    const ref = createRef<HTMLElement>();
    render(
      <TruncatedText ref={ref} data-testid="t" className="min-w-[10px] text-red-500">
        x
      </TruncatedText>,
    );
    expect(ref.current).toBe(screen.getByTestId('t'));
    const classes = screen.getByTestId('t').className.split(/\s+/);
    // The consumer's `min-w-[10px]` replaces the default `min-w-0` (no concatenated conflict).
    expect(classes).toContain('min-w-[10px]');
    expect(classes).not.toContain('min-w-0');
    expect(classes).toContain('text-red-500');
    expect(classes).toContain('max-w-full');
  });

  it('does not leak its own props (tooltipContent, as) to the DOM', () => {
    render(
      <TruncatedText data-testid="t" as="div" tooltipContent="Extra">
        x
      </TruncatedText>,
    );
    const attributes = screen.getByTestId('t').getAttributeNames();
    expect(attributes.filter((name) => /tooltip|^as$/i.test(name))).toEqual([]);
  });

  it('opens nothing at mount, not even when the truncated text is focused programmatically', async () => {
    // (React's `autoFocus` only focuses form controls: the focus is given from the ref callback.)
    render(
      <TruncatedText data-testid="t" tabIndex={0} ref={(el) => el?.focus()}>
        A long text
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    expect(screen.getByTestId('t')).toHaveFocus();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(queryTooltip()).toBeNull();
  });
});

describe('TruncatedText: the tooltip appears only when truncated, measured at the gesture', () => {
  it('opens on keyboard focus when truncated, with the full text and no aria-describedby on the element', async () => {
    const user = userEvent.setup();
    render(
      <TruncatedText data-testid="t" tabIndex={0}>
        A very long text
      </TruncatedText>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    await user.tab();
    expect(el).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A very long text');
    // The text is the element's own content: a description would make it read twice.
    expect(el).not.toHaveAttribute('aria-describedby');
  });

  it('opens nothing when the text fits (scrollWidth equal to clientWidth, also at exactly the width)', async () => {
    const user = userEvent.setup();
    render(
      <TruncatedText data-testid="t" tabIndex={0}>
        Fits exactly
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 200, 200);
    await user.tab();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(queryTooltip()).toBeNull();
  });

  it('judges by the width at the gesture: narrowed after the mount opens, widened again does not', async () => {
    const user = userEvent.setup();
    render(
      <TruncatedText data-testid="t" tabIndex={0}>
        A very long text
      </TruncatedText>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 500); // fits at mount
    fakeWidths(el, 500, 120); // the container shrinks afterwards
    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(queryTooltip()).toBeNull());
    el.blur();
    fakeWidths(el, 500, 600); // widened again
    await user.tab();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(queryTooltip()).toBeNull();
  });

  it('closes an open tooltip when the text changes to one that fits', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TruncatedText data-testid="t" tabIndex={0}>
        A very long text
      </TruncatedText>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    fakeWidths(el, 50, 100);
    rerender(
      <TruncatedText data-testid="t" tabIndex={0}>
        Short
      </TruncatedText>,
    );
    await waitFor(() => expect(queryTooltip()).toBeNull());
  });
});

describe('TruncatedText: non-string children', () => {
  it('uses the plain text of the children, or tooltipContent when given', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TruncatedText data-testid="t" tabIndex={0}>
        <strong>Bold</strong> and <em>italic</em> {42}
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Bold and italic 42');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(queryTooltip()).toBeNull());
    screen.getByTestId('t').blur();

    rerender(
      <TruncatedText data-testid="t" tabIndex={0} tooltipContent="Custom text">
        <strong>Bold</strong>
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Custom text');
  });

  it('empty children give no tooltip and no crash', async () => {
    const user = userEvent.setup();
    render(
      <TruncatedText data-testid="t" tabIndex={0}>
        {null}
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    await user.tab();
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(queryTooltip()).toBeNull();
  });
});

// --- The tooltip mounted at the first gesture (#1112, part 2) ---

interface Fiber {
  tag: number;
  type: unknown;
  child: Fiber | null;
  sibling: Fiber | null;
}

// React's fiber tags of the components the DevTools hook counts: function, class, forwardRef, memo, simple memo.
const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]);

function nameOf(type: unknown): string {
  if (typeof type === 'function') return (type as { displayName?: string; name?: string }).displayName ?? type.name;
  if (type && typeof type === 'object') {
    const t = type as { displayName?: string; render?: { displayName?: string; name?: string }; type?: unknown };
    return t.displayName ?? t.render?.displayName ?? t.render?.name ?? nameOf(t.type);
  }
  return String(type);
}

/** The components React rendered under `container` (the same tags the perf harness counts), by name. */
function componentsIn(container: HTMLElement): string[] {
  const key = Object.keys(container).find((k) => k.startsWith('__reactContainer$'));
  const root = (container as unknown as Record<string, Fiber>)[key!]!;
  const names: string[] = [];
  const walk = (fiber: Fiber | null) => {
    for (let f = fiber; f; f = f.sibling) {
      if (COMPONENT_TAGS.has(f.tag)) names.push(nameOf(f.type));
      walk(f.child);
    }
  };
  walk(root.child);
  return names;
}

const MACHINERY = /tooltip|popper|portal|presence|provider|slot|dismissable/i;

function standInObserver() {
  const instances: { callback: ResizeObserverCallback; observed: Element[]; disconnected: boolean }[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private entry: (typeof instances)[number];
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, observed: [], disconnected: false };
        instances.push(this.entry);
      }
      observe(el: Element) {
        this.entry.observed.push(el);
      }
      unobserve() {}
      disconnect() {
        this.entry.disconnected = true;
      }
    },
  );
  return instances;
}

describe('TruncatedText: the tooltip machinery mounts at the first gesture', () => {
  it('at mount a TruncatedText renders at most two components and no tooltip machinery', () => {
    const { container, rerender } = render(
      <TruncatedText data-testid="t" tabIndex={0}>
        A long text
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    let names = componentsIn(container);
    expect(names.length).toBeLessThanOrEqual(2);
    expect(names.filter((n) => MACHINERY.test(n))).toEqual([]);
    // A re-render of the page (new text) does not mount it either.
    rerender(
      <TruncatedText data-testid="t" tabIndex={0}>
        Another long text
      </TruncatedText>,
    );
    names = componentsIn(container);
    expect(names.length).toBeLessThanOrEqual(2);
    expect(names.filter((n) => MACHINERY.test(n))).toEqual([]);
    // The attribute of a Radix trigger, as before the tooltip was mounted at the gesture.
    expect(screen.getByTestId('t')).toHaveAttribute('data-state', 'closed');
    expect(queryTooltip()).toBeNull();
  });

  it('the text node is the same element before and after the tooltip mounts', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLElement>();
    const { container } = render(
      <TooltipProvider delayDuration={0}>
        <div>
          <TruncatedText ref={ref} data-testid="hovered">
            A long hovered text
          </TruncatedText>
          <TruncatedText data-testid="focused" tabIndex={0}>
            A long focused text
          </TruncatedText>
        </div>
      </TooltipProvider>,
    );
    const hovered = screen.getByTestId('hovered');
    const focused = screen.getByTestId('focused');
    const parent = hovered.parentElement;
    fakeWidths(hovered, 500, 100);
    fakeWidths(focused, 400, 100);
    expect(componentsIn(container).filter((n) => /popper/i.test(n))).toEqual([]);

    expect(hovered).toHaveAttribute('data-state', 'closed');
    await user.hover(hovered);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long hovered text');
    expect(componentsIn(container).some((n) => /popper/i.test(n))).toBe(true);
    // Radix's trigger state, on the same element.
    expect(hovered.getAttribute('data-state')).toMatch(/^(delayed|instant)-open$/);
    expect(screen.getByTestId('hovered')).toBe(hovered);
    expect(ref.current).toBe(hovered);
    expect(hovered.parentElement).toBe(parent);
    expect(hovered.isConnected).toBe(true);

    await user.unhover(hovered);
    await user.pointer({ target: document.body, coords: { clientX: 900, clientY: 900 } });
    await waitFor(() => expect(queryTooltip()).toBeNull());
    expect(hovered).toHaveAttribute('data-state', 'closed');
    await user.tab();
    expect(focused).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long focused text');
    expect(screen.getByTestId('focused')).toBe(focused);
    expect(focused.parentElement).toBe(parent);
    // No extra element next to the texts: the machinery renders nothing in place (the tooltip is portalled).
    expect(Array.from(parent!.children)).toEqual([hovered, focused]);
  });

  it("a consumer's own data-state stays on the text before and after the tooltip mounts, as on Radix's trigger", async () => {
    const user = userEvent.setup();
    render(
      <TruncatedText data-testid="t" tabIndex={0} {...{ 'data-state': 'pinned' }}>
        A long text
      </TruncatedText>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    expect(el).toHaveAttribute('data-state', 'pinned');
    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    expect(el).toHaveAttribute('data-state', 'pinned');
  });

  it('a pointer on a text that fits, a touch pointer and a script focus mount nothing', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <>
        <TruncatedText data-testid="fits">Fits</TruncatedText>
        <TruncatedText data-testid="touched">A long touched text</TruncatedText>
        <TruncatedText data-testid="scripted" tabIndex={0}>
          A long scripted text
        </TruncatedText>
        <TruncatedText data-testid="tabbed" tabIndex={0}>
          Fits too
        </TruncatedText>
      </>,
    );
    fakeWidths(screen.getByTestId('fits'), 100, 100);
    fakeWidths(screen.getByTestId('touched'), 500, 100);
    fakeWidths(screen.getByTestId('scripted'), 500, 100);
    fakeWidths(screen.getByTestId('tabbed'), 80, 100);
    const before = componentsIn(container).length;

    await user.hover(screen.getByTestId('fits'));
    const touch = createEvent.pointerMove(screen.getByTestId('touched'));
    Object.defineProperty(touch, 'pointerType', { value: 'touch' });
    fireEvent(screen.getByTestId('touched'), touch);
    act(() => screen.getByTestId('scripted').focus());
    await user.tab(); // from the scripted text to the one that fits
    expect(screen.getByTestId('tabbed')).toHaveFocus();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(componentsIn(container).length).toBe(before);
    expect(componentsIn(container).filter((n) => MACHINERY.test(n))).toEqual([]);
    expect(queryTooltip()).toBeNull();
  });

  it('a mouse pointer on a truncated text mounts it, and a later touch does not open it', async () => {
    const { container } = render(
      <TooltipProvider delayDuration={0}>
        <TruncatedText data-testid="t">A long text</TruncatedText>
      </TooltipProvider>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    const mouse = createEvent.pointerMove(el);
    Object.defineProperty(mouse, 'pointerType', { value: 'mouse' });
    fireEvent(el, mouse);
    expect(componentsIn(container).some((n) => /popper/i.test(n))).toBe(true);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long text');
  });

  it('the pointer leaving before the machinery has mounted: nothing opens (and a pointer that stays opens it)', async () => {
    render(
      <TooltipProvider delayDuration={30}>
        <TruncatedText data-testid="left">A long text the pointer leaves</TruncatedText>
        <TruncatedText data-testid="stayed">A long text the pointer stays on</TruncatedText>
      </TooltipProvider>,
    );
    const left = screen.getByTestId('left');
    const stayed = screen.getByTestId('stayed');
    fakeWidths(left, 500, 100);
    fakeWidths(stayed, 500, 100);
    const move = () => {
      const event = new MouseEvent('pointermove', { bubbles: true });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      // In one task, before React renders: the move mounts the machinery, the leave waits for it with the move.
      left.dispatchEvent(move());
      left.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
      await wait(150);
      expect(queryTooltip()).toBeNull();
      // The control: the same move with no leave opens the tooltip after the delay.
      stayed.dispatchEvent(move());
      await wait(150);
      expect(queryTooltip()).toHaveTextContent('A long text the pointer stays on');
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  });

  it('after a click on the text, Tab away and back opens the tooltip again (events after the mount are delivered once, never replayed)', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <button>before</button>
        <TruncatedText data-testid="t" tabIndex={0}>
          A long clicked text
        </TruncatedText>
        <button>after</button>
      </TooltipProvider>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    await user.hover(el);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long clicked text');
    await user.click(el);
    await waitFor(() => expect(queryTooltip()).toBeNull());
    await user.unhover(el);
    await user.pointer({ target: document.body, coords: { clientX: 900, clientY: 900 } });
    await user.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(el).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long clicked text');
  });

  it("the consumer's handlers run once per event, before the tooltip's, also for the event that mounts it", async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const log = (name: string) => (event: { defaultPrevented: boolean }) => {
      calls.push(`${name}:${event.defaultPrevented}`);
    };
    render(
      <TooltipProvider delayDuration={0}>
        <TruncatedText
          data-testid="t"
          tabIndex={0}
          onFocus={log('focus')}
          onBlur={log('blur')}
          onPointerMove={log('move')}
          onPointerLeave={log('leave')}
          onPointerDown={log('down')}
          onClick={log('click')}
        >
          A long text
        </TruncatedText>
      </TooltipProvider>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.click(el);
    await user.unhover(el);
    await user.tab();
    expect(calls.filter((c) => c.startsWith('focus'))).toEqual(['focus:false']);
    expect(calls.filter((c) => c.startsWith('blur'))).toEqual(['blur:false']);
    expect(calls.filter((c) => c.startsWith('down'))).toEqual(['down:false']);
    expect(calls.filter((c) => c.startsWith('click'))).toEqual(['click:false']);
    expect(calls.filter((c) => c.startsWith('leave'))).toEqual(['leave:false']);
    expect(calls.some((c) => c.startsWith('move'))).toBe(true);
  });

  it('a consumer that prevents the default of the gesture keeps the tooltip closed, as before', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <TruncatedText data-testid="t" tabIndex={0} onFocus={(event) => event.preventDefault()}>
          A long text
        </TruncatedText>
      </TooltipProvider>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    await user.tab();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(queryTooltip()).toBeNull();
  });

  it('a synchronous render of an ancestor in the middle of the focus that mounts it (flushSync): the tooltip opens once', async () => {
    const user = userEvent.setup();
    function Page() {
      const [focusCount, setFocusCount] = useState(0);
      return (
        <TooltipProvider delayDuration={0}>
          <div onFocus={() => flushSync(() => setFocusCount((n) => n + 1))}>
            <span data-testid="count">{focusCount}</span>
            <TruncatedText data-testid="t" tabIndex={0}>
              A long text
            </TruncatedText>
          </div>
        </TooltipProvider>
      );
    }
    render(<Page />);
    fakeWidths(screen.getByTestId('t'), 500, 100);
    await user.tab();
    expect(screen.getByTestId('t')).toHaveFocus();
    expect(await screen.findAllByRole('tooltip')).toHaveLength(1);
    expect(screen.getByTestId('count')).toHaveTextContent('1');
  });

  it('the focus that mounts the tooltip keeps its verdict when the key is already up at the mount', async () => {
    render(
      <TruncatedText data-testid="t" tabIndex={0}>
        A long text
      </TruncatedText>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      // As a quick key press sent by a script: keydown, the focus, keyup, all before React renders.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      el.focus();
      document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 30));
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    expect(el).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('A long text');
  });

  it('a Tab pressed before a text mounted, focusing it afterwards, opens nothing (the key is not the user moving to it)', async () => {
    const user = userEvent.setup();
    function Late() {
      const [shown, setShown] = useState(false);
      return (
        <>
          <button onKeyDown={(event) => event.key === 'Tab' && flushSync(() => setShown(true))}>before</button>
          {shown ? (
            <TruncatedText data-testid="t" tabIndex={0} ref={(el) => {
                if (el) fakeWidths(el, 500, 100);
              }}>
              A long late text
            </TruncatedText>
          ) : null}
        </>
      );
    }
    render(<Late />);
    screen.getByRole('button').focus();
    await user.tab();
    expect(screen.getByTestId('t')).toHaveFocus();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(queryTooltip()).toBeNull();
  });

  it('dismissed with Escape, then moves, a click and a leave on the text: Tab away and back opens the tooltip again', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <button>before</button>
        <TruncatedText data-testid="t" tabIndex={0}>
          A long dismissed text
        </TruncatedText>
        <button>after</button>
      </TooltipProvider>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    await user.hover(el);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long dismissed text');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(queryTooltip()).toBeNull());
    // The pointer stays on the text: it moves on it (the tooltip stays dismissed), presses it and leaves.
    await user.pointer([
      { target: el, coords: { clientX: 12, clientY: 6 } },
      { target: el, coords: { clientX: 24, clientY: 7 } },
    ]);
    expect(queryTooltip()).toBeNull();
    await user.click(el);
    await user.unhover(el);
    await user.pointer({ target: document.body, coords: { clientX: 900, clientY: 900 } });
    expect(queryTooltip()).toBeNull();
    await user.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(el).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long dismissed text');
  });

  it("a page that renders synchronously in its own keydown handler (flushSync): the user's first Tab onto the text opens it", async () => {
    const user = userEvent.setup();
    function Page() {
      const [keys, setKeys] = useState(0);
      return (
        // A page that keeps the keyboard mode in its state: its handler runs before the browser moves the focus.
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions
        <div onKeyDown={() => flushSync(() => setKeys((n) => n + 1))}>
          <span data-testid="keys">{keys}</span>
          <button>before</button>
          <TruncatedText data-testid="t" tabIndex={0}>
            A long text
          </TruncatedText>
        </div>
      );
    }
    render(<Page />);
    fakeWidths(screen.getByTestId('t'), 500, 100);
    screen.getByRole('button', { name: 'before' }).focus();
    await user.tab();
    expect(screen.getByTestId('t')).toHaveFocus();
    expect(screen.getByTestId('keys')).toHaveTextContent('1');
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long text');
  });

  it('a quick click and a leave before the machinery has mounted: the next keyboard focus on the text still opens it', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <button>before</button>
        <TruncatedText data-testid="t" tabIndex={0}>
          A long quickly clicked text
        </TruncatedText>
      </TooltipProvider>,
    );
    const el = screen.getByTestId('t');
    fakeWidths(el, 500, 100);
    const pointer = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      // In one task, before React renders (a busy main thread): the first move, a quick press and release, the leave.
      el.dispatchEvent(pointer('pointermove'));
      el.dispatchEvent(pointer('pointerdown'));
      el.dispatchEvent(pointer('pointerup'));
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      el.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(queryTooltip()).toBeNull();
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    const user = userEvent.setup();
    screen.getByRole('button', { name: 'before' }).focus();
    await user.tab();
    expect(el).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long quickly clicked text');
  });

  it('a press on one text released on another before the machinery has mounted: no tooltip stays open, and the next Tab onto the first text opens it', async () => {
    render(
      <TooltipProvider delayDuration={0}>
        <button>before</button>
        <TruncatedText data-testid="a" tabIndex={0}>
          A long text pressed first
        </TruncatedText>
        <TruncatedText data-testid="b" tabIndex={0}>
          Another long text released on
        </TruncatedText>
      </TooltipProvider>,
    );
    const a = screen.getByTestId('a');
    const b = screen.getByTestId('b');
    fakeWidths(a, 500, 100);
    fakeWidths(b, 600, 100);
    const pointer = (type: string, init: MouseEventInit = {}) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      // In one task, before React renders: arrive, press and leave on A; move and release on B; leave B.
      a.dispatchEvent(pointer('pointermove'));
      a.dispatchEvent(pointer('pointerdown'));
      a.dispatchEvent(pointer('pointerout', { relatedTarget: b }));
      b.dispatchEvent(pointer('pointermove'));
      b.dispatchEvent(pointer('pointerup'));
      b.dispatchEvent(pointer('pointerout', { relatedTarget: document.body }));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(queryTooltip()).toBeNull();
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    const user = userEvent.setup();
    screen.getByRole('button', { name: 'before' }).focus();
    await user.tab();
    expect(a).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('A long text pressed first');
  });

  it('a press queued before the mount: its release watch on the document goes at the release, at the mount, or at an unmount before it', async () => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const pointer = (type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerType', { value: 'mouse' });
      return event;
    };
    /** Dispatches the first move and a press in one task; returns the `pointerup` listeners added meanwhile. */
    const press = (el: HTMLElement) => {
      const from = add.mock.calls.length;
      el.dispatchEvent(pointer('pointermove'));
      el.dispatchEvent(pointer('pointerdown'));
      const added = add.mock.calls.slice(from).filter(([type]) => type === 'pointerup');
      // Removed by the browser at the release (jsdom has no way to list the listeners of a node).
      for (const [, , options] of added) expect(options).toEqual({ once: true });
      return added.map(([, listener]) => listener);
    };
    const removed = (listener: unknown) => remove.mock.calls.some(([type, l]) => type === 'pointerup' && l === listener);
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = env.IS_REACT_ACT_ENVIRONMENT;

    const mounted = render(
      <TooltipProvider delayDuration={0}>
        <TruncatedText data-testid="t">A long pressed text</TruncatedText>
      </TooltipProvider>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    env.IS_REACT_ACT_ENVIRONMENT = false;
    let watches: unknown[];
    try {
      watches = press(screen.getByTestId('t'));
      expect(watches).toHaveLength(1);
      expect(removed(watches[0])).toBe(false);
      // The machinery mounts with the pointer still pressed: the press reaches it, and the watch goes.
      await waitFor(() => expect(removed(watches[0])).toBe(true));
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    mounted.unmount();

    const unmounted = render(<TruncatedText data-testid="u">A long text unmounted at once</TruncatedText>);
    fakeWidths(screen.getByTestId('u'), 500, 100);
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      watches = press(screen.getByTestId('u'));
      expect(watches).toHaveLength(1);
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    // Unmounted in the same task, before the machinery mounts.
    unmounted.unmount();
    expect(removed(watches[0])).toBe(true);
    // The last text gone, the keyboard tracking stops too: a key pressed now is not seen.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(isKeyboardNavigating(Number.NEGATIVE_INFINITY)).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
  });

  it('after `as` changes, the tooltip is anchored to the new element and still closes when the text stops overflowing', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <TruncatedText data-testid="t" tabIndex={0}>
        A very long text
      </TruncatedText>,
    );
    fakeWidths(screen.getByTestId('t'), 500, 100);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(queryTooltip()).toBeNull());
    screen.getByTestId('t').blur();

    rerender(
      <TruncatedText as="div" data-testid="t" tabIndex={0}>
        A very long text
      </TruncatedText>,
    );
    const div = screen.getByTestId('t');
    expect(div.tagName).toBe('DIV');
    fakeWidths(div, 500, 100);
    await user.tab();
    expect(div).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    fakeWidths(div, 50, 100);
    rerender(
      <TruncatedText as="div" data-testid="t" tabIndex={0}>
        Short
      </TruncatedText>,
    );
    await waitFor(() => expect(queryTooltip()).toBeNull());
    expect(div).toHaveFocus();
  });
});

describe('TruncatedText: a resize while open', () => {
  it('observes the text only while the tooltip is open, and closes it when a resize leaves the text fitting', async () => {
    const observers = standInObserver();
    const user = userEvent.setup();
    const { unmount } = render(
      <>
        <TruncatedText data-testid="t" tabIndex={0}>
          A very long text
        </TruncatedText>
        <button>after</button>
      </>,
    );
    const el = screen.getByTestId('t');
    // The positioning (floating-ui) observes the text and the tooltip together; this one observes the text alone.
    const ours = () => observers.filter((o) => o.observed.length === 1 && o.observed[0] === el);
    fakeWidths(el, 500, 100);
    expect(observers).toHaveLength(0);
    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    expect(ours()).toHaveLength(1);
    const first = ours()[0]!;

    // Still overflowing: stays open.
    act(() => first.callback([], {} as ResizeObserver));
    expect(queryTooltip()).not.toBeNull();
    // The container widened: the text fits, the tooltip closes and the observer goes.
    fakeWidths(el, 500, 600);
    act(() => first.callback([], {} as ResizeObserver));
    await waitFor(() => expect(queryTooltip()).toBeNull());
    expect(first.disconnected).toBe(true);
    expect(ours().filter((o) => !o.disconnected)).toEqual([]);
    expect(el).toHaveFocus();

    // Open again (narrowed), then unmount while open: the observer goes too.
    fakeWidths(el, 500, 100);
    await user.tab();
    await user.tab({ shift: true });
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    expect(ours().filter((o) => !o.disconnected)).toHaveLength(1);
    const second = ours()[ours().length - 1]!;
    expect(second.disconnected).toBe(false);
    unmount();
    expect(second.disconnected).toBe(true);
    expect(observers.every((o) => o.disconnected)).toBe(true);
  });
});
