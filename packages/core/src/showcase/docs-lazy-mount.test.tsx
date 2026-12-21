import { act, render, screen } from '@testing-library/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOCS_LAZY_FOCUS_WAIT_MS, DOCS_LAZY_MARGIN, SHOWCASE_STORY_HEIGHT, docsLazyMount, useNearViewport } from './docs-lazy-mount';

// Every call of the browser's own `focus()`, with its options: installed before the module under test is imported, so the
// wrapper's no-scroll `focus()` calls this one (what it passes is what the browser would get).
const nativeCalls = vi.hoisted(() => {
  const calls: { el: HTMLElement; options: FocusOptions | undefined }[] = [];
  const browserFocus = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
    calls.push({ el: this, options });
    browserFocus.call(this, options);
  };
  return calls;
});

// #1112, part 7: the Docs-only decorator of the showcase stories. jsdom has neither layout nor IntersectionObserver: the
// observer is a fake the test drives, the layout check (`checkVisibility`) says every element is laid out, and the
// scroll position is a pair of numbers `scrollTo` writes.

class FakeObserver {
  static all: FakeObserver[] = [];
  readonly targets: Element[] = [];
  disconnected = false;
  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit | undefined,
  ) {
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.targets.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
  /** Reports every target as intersecting (or not). */
  fire(isIntersecting: boolean) {
    const entries = this.targets.map((target) => ({ target, isIntersecting }) as IntersectionObserverEntry);
    act(() => this.callback(entries, this as unknown as IntersectionObserver));
  }
}
const live = () => FakeObserver.all.filter((o) => !o.disconnected);

let scroll = { x: 0, y: 0 };
beforeEach(() => {
  FakeObserver.all = [];
  scroll = { x: 0, y: 0 };
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  Object.defineProperty(window, 'scrollX', { configurable: true, get: () => scroll.x });
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scroll.y });
  vi.spyOn(window, 'scrollTo').mockImplementation(((x: number, y: number) => {
    scroll = { x, y };
  }) as typeof window.scrollTo);
  HTMLElement.prototype.checkVisibility = () => true;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as Partial<HTMLElement>).checkVisibility;
});

type Ctx = Parameters<typeof docsLazyMount>[1];
const docs = (name = 'Manual', parameters?: Ctx['parameters']): Ctx => ({ viewMode: 'docs', name, ...(parameters ? { parameters } : {}) });
/** What Storybook does with a decorator: calls it with the story function and the context. */
const decorate = (story: () => ReactNode, context: Ctx): ReactElement => docsLazyMount(story, context);
const placeholders = () => document.querySelectorAll<HTMLElement>('[data-docs-lazy-placeholder]');

function Counter({ label }: { label: string }) {
  const [n, setN] = useState(0);
  return (
    <div data-testid={label}>
      <button type="button" onClick={() => setN(n + 1)}>
        {label} {n}
      </button>
      <input aria-label={`${label} last`} />
    </div>
  );
}

describe('docsLazyMount in the story view', () => {
  it('mounts the story at once, with no placeholder and no observer', () => {
    render(decorate(() => <Counter label="A" />, { viewMode: 'story', name: 'A' }));
    expect(screen.getByTestId('A')).toBeInTheDocument();
    expect(placeholders()).toHaveLength(0);
    expect(FakeObserver.all).toHaveLength(0);
  });
});

describe('docsLazyMount in the Docs view', () => {
  it('calls the story function at once (Show code) but shows a placeholder of the story height until it comes near', () => {
    const story = vi.fn(() => <Counter label="A" />);
    render(decorate(story, docs('Record editing manual')));
    expect(story).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('A')).toBeNull();
    const [placeholder] = placeholders();
    expect(placeholder!.style.height).toBe(SHOWCASE_STORY_HEIGHT);
    expect(placeholder).toHaveAttribute('tabindex', '0');
    expect(placeholder).toHaveAttribute('role', 'group');
    expect(placeholder!.getAttribute('aria-label')).toMatch(/^Record editing manual \(story not loaded yet/);
    expect(live()).toHaveLength(1);
    expect(live()[0]!.options?.rootMargin).toBe('200px 0px');
    expect(DOCS_LAZY_MARGIN).toBe('200px 0px');
    // The height every showcase story sets on its own root (`RecordPageShell`, `list-page.ts`, `RecordApp`).
    expect(SHOWCASE_STORY_HEIGHT).toBe('var(--rop-demo-viewport-height, 100dvh)');
    expect(live()[0]!.targets).toEqual([placeholder]);
  });

  it('a story height of its own (`parameters.docsLazyHeight`) is the placeholder height', () => {
    render(decorate(() => <Counter label="A" />, docs('Tall', { docsLazyHeight: '150dvh' })));
    expect(placeholders()[0]!.style.height).toBe('150dvh');
  });

  it('mounted, the story sits in a block never shorter than its placeholder (a min-height, not a height)', () => {
    for (const [name, parameters, height] of [
      ['Default', undefined, SHOWCASE_STORY_HEIGHT],
      ['Tall', { docsLazyHeight: '150dvh' }, '150dvh'],
    ] as const) {
      const { unmount } = render(decorate(() => <Counter label={name} />, docs(name, parameters)));
      live()[0]!.fire(true);
      const block = screen.getByTestId(name).parentElement!;
      expect(block).toHaveAttribute('data-docs-lazy-mounted');
      expect(block.style.minHeight).toBe(height);
      expect(block.style.height).toBe('');
      unmount();
      FakeObserver.all = [];
    }
  });

  it('an entry that does not intersect mounts nothing; one that does mounts the story and stops observing', () => {
    render(decorate(() => <Counter label="A" />, docs()));
    const observer = live()[0]!;
    observer.fire(false);
    expect(screen.queryByTestId('A')).toBeNull();
    observer.fire(true);
    expect(screen.getByTestId('A')).toBeInTheDocument();
    expect(placeholders()).toHaveLength(0);
    expect(observer.disconnected).toBe(true);
    expect(live()).toHaveLength(0);
  });

  it('a mounted story stays mounted with its state: a later entry out of view and a new render change nothing', () => {
    const story = () => <Counter label="A" />;
    const { rerender } = render(decorate(story, docs()));
    const observer = live()[0]!;
    observer.fire(true);
    act(() => screen.getByRole('button', { name: 'A 0' }).click());
    expect(screen.getByRole('button', { name: 'A 1' })).toBeInTheDocument();
    // The callback of an observer already disconnected (an entry queued before) and a re-render with new args.
    observer.fire(false);
    rerender(decorate(story, docs()));
    expect(screen.getByRole('button', { name: 'A 1' })).toBeInTheDocument();
    expect(placeholders()).toHaveLength(0);
    expect(live()).toHaveLength(0);
  });
});

/** A story that moves the focus (and so the scroll) when it mounts, from a layout or a passive effect. */
const nativeFocus = HTMLElement.prototype.focus;
/** Per call of `grab`: whether `focus()` was the wrapper's no-scroll version at that moment. */
const heldScroll: boolean[] = [];
function grab(phase: string) {
  heldScroll.push(HTMLElement.prototype.focus !== nativeFocus);
  (document.getElementById(`grab-${phase}`) as HTMLInputElement).focus();
  window.scrollTo(0, 900);
}
function Grabber({ phase }: { phase: 'layout' | 'passive' }) {
  useLayoutEffect(() => {
    if (phase === 'layout') grab(phase);
  }, [phase]);
  useEffect(() => {
    if (phase === 'passive') grab(phase);
  }, [phase]);
  return <input id={`grab-${phase}`} aria-label="grabbed" />;
}

describe('a story that takes the focus when it mounts', () => {
  for (const phase of ['layout', 'passive'] as const) {
    it(`mounted because the reader scrolled: its ${phase} effect leaves the focus and the scroll where they were`, () => {
      render(
        <>
          <button type="button">Reader</button>
          {decorate(() => <Grabber phase={phase} />, docs())}
        </>,
      );
      const reader = screen.getByRole('button', { name: 'Reader' });
      reader.focus();
      scroll = { x: 0, y: 400 };
      live()[0]!.fire(true);
      expect(screen.getByRole('textbox', { name: 'grabbed' })).toBeInTheDocument();
      expect(document.activeElement).toBe(reader);
      expect(window.scrollY).toBe(400);
      // The story's focus was asked not to scroll, and `focus()` is the browser's own again.
      expect(heldScroll.at(-1)).toBe(true);
      expect(HTMLElement.prototype.focus).toBe(nativeFocus);
    });

    it(`with the focus on the page itself: its ${phase} effect leaves it there`, () => {
      render(decorate(() => <Grabber phase={phase} />, docs()));
      scroll = { x: 0, y: 250 };
      live()[0]!.fire(true);
      expect(document.activeElement).toBe(document.body);
      expect(window.scrollY).toBe(250);
    });
  }

  it('the focus the story asks for while it mounts by scrolling reaches the browser with preventScroll', () => {
    for (const phase of ['layout', 'passive'] as const) {
      const { unmount } = render(decorate(() => <Grabber phase={phase} />, docs()));
      nativeCalls.length = 0;
      live()[0]!.fire(true);
      const input = screen.getByRole('textbox', { name: 'grabbed' });
      const calls = nativeCalls.filter((c) => c.el === input);
      expect(calls, phase).toHaveLength(1);
      expect(calls[0]!.options, phase).toEqual({ preventScroll: true });
      unmount();
      FakeObserver.all = [];
    }
  });

  it('a scroll or a focus of the reader between the layout and the passive effects is kept', () => {
    // A sibling committed in the same update: its layout effect runs after the wrapper's, before every passive effect,
    // where the browser paints and the reader's wheel goes on.
    let move: (n: number) => void = () => undefined;
    function Reader() {
      const [n, setN] = useState(0);
      move = setN;
      useLayoutEffect(() => {
        if (n === 0) return;
        screen.getByRole('button', { name: 'Reader later' }).focus();
        window.scrollTo(0, 700);
      }, [n]);
      return null;
    }
    render(
      <>
        <button type="button">Reader</button>
        <button type="button">Reader later</button>
        {decorate(() => <Grabber phase="passive" />, docs())}
        <Reader />
      </>,
    );
    screen.getByRole('button', { name: 'Reader' }).focus();
    scroll = { x: 0, y: 400 };
    const observer = live()[0]!;
    act(() => {
      observer.callback([{ target: observer.targets[0]!, isIntersecting: true } as IntersectionObserverEntry], observer as unknown as IntersectionObserver);
      move(1);
    });
    expect(screen.getByRole('textbox', { name: 'grabbed' })).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reader later' }));
    expect(window.scrollY).toBe(700);
  });

  it('a saved focus the story removed while mounting is not given back: the story focus is dropped', () => {
    function Remover() {
      useLayoutEffect(() => {
        document.getElementById('reader')?.remove();
        (document.getElementById('taken') as HTMLInputElement).focus();
      }, []);
      return <input id="taken" aria-label="taken" />;
    }
    // Outside React's tree, so the story can remove it.
    const reader = document.createElement('button');
    reader.id = 'reader';
    document.body.append(reader);
    render(decorate(() => <Remover />, docs()));
    reader.focus();
    live()[0]!.fire(true);
    expect(screen.getByRole('textbox', { name: 'taken' })).toBeInTheDocument();
    expect(document.activeElement).toBe(document.body);
  });

  it('a focus the story moves later (after a click) is left alone', () => {
    function Later() {
      return (
        <button type="button" onClick={() => document.getElementById('later')?.focus()}>
          Go
          <input id="later" aria-label="later" />
        </button>
      );
    }
    render(decorate(() => <Later />, docs()));
    live()[0]!.fire(true);
    act(() => screen.getByRole('button', { name: /Go/ }).click());
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'later' }));
  });
});

describe('the keyboard', () => {
  const page = () =>
    render(
      <>
        <button type="button">Before</button>
        <div>{decorate(() => <Counter label="A" />, docs())}</div>
        <button type="button">After</button>
      </>,
    );

  it('Tab onto the placeholder mounts the story and moves the focus to its first control', () => {
    page();
    const before = screen.getByRole('button', { name: 'Before' });
    before.focus();
    act(() => placeholders()[0]!.focus());
    expect(screen.getByTestId('A')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'A 0' }));
    // The observer's late entry (queued before it was disconnected) changes nothing: the focus stays in the story.
    expect(live()).toHaveLength(0);
    FakeObserver.all[0]!.fire(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'A 0' }));
  });

  it('a late observer entry after a keyboard mount never puts back the focus or the scroll of the mount', () => {
    page();
    screen.getByRole('button', { name: 'Before' }).focus();
    act(() => placeholders()[0]!.focus());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'A 0' }));
    // The reader goes on before the entry arrives (an entry is delivered at the next frame): Tab inside the story, and
    // the page scrolls with it.
    const last = screen.getByRole('textbox', { name: 'A last' });
    last.focus();
    window.scrollTo(0, 640);
    FakeObserver.all[0]!.fire(true);
    expect(document.activeElement).toBe(last);
    expect(window.scrollY).toBe(640);
  });

  it('Shift+Tab onto it (from below) moves the focus to its last control', () => {
    page();
    screen.getByRole('button', { name: 'After' }).focus();
    act(() => placeholders()[0]!.focus());
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'A last' }));
  });

  it('mounted by the keyboard, `focus()` is the browser\'s own again once the effects ran', () => {
    page();
    act(() => placeholders()[0]!.focus());
    // Checked before any microtask: the passive effects themselves give it back.
    expect(HTMLElement.prototype.focus).toBe(nativeFocus);
  });

  it('skips the controls that take no keyboard focus', () => {
    render(
      decorate(
        () => (
          <div>
            <button type="button" disabled>
              Off
            </button>
            <span tabIndex={-1}>Not a stop</span>
            <div inert>
              <button type="button">Inert</button>
            </div>
            <button type="button">On</button>
          </div>
        ),
        docs(),
      ),
    );
    act(() => placeholders()[0]!.focus());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'On' }));
  });
});

/** A story with no control at its first render (a record page loading): `arrive()` renders them. */
let arrive: () => void = () => undefined;
function Loading() {
  const [loaded, setLoaded] = useState(false);
  arrive = () => setLoaded(true);
  if (!loaded) return <p>Loading …</p>;
  return (
    <div>
      <button type="button">First</button>
      <input aria-label="Last" />
    </div>
  );
}
/** `arrive()`, then the MutationObserver's delivery (a microtask). */
const load = () => act(async () => arrive());

describe('the keyboard, on a story with no control at its first render', () => {
  const page = () =>
    render(
      <>
        <button type="button">Before</button>
        <div>{decorate(() => <Loading />, docs('Customer record page'))}</div>
        <button type="button">After</button>
      </>,
    );
  const mountedBlock = () => document.querySelector<HTMLElement>('[data-docs-lazy-mounted]')!;
  const enter = (from: 'Before' | 'After') => {
    screen.getByRole('button', { name: from }).focus();
    act(() => placeholders()[0]!.focus());
  };

  it('Tab: the block holds the focus (never the page), then hands it to the first control when it appears', async () => {
    page();
    enter('Before');
    const block = mountedBlock();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBe(block);
    expect(block).toHaveAttribute('tabindex', '-1');
    expect(block).toHaveAttribute('role', 'group');
    expect(block.getAttribute('aria-label')).toMatch(/^Customer record page \(story not loaded yet/);
    expect(block).toHaveClass('rop-focus-inset');
    await load();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
    // The focus left the block: it is a plain block again.
    expect(block).not.toHaveAttribute('tabindex');
    expect(block).not.toHaveAttribute('role');
    expect(block).not.toHaveAttribute('aria-label');
  });

  it('Shift+Tab: the focus goes to the last control when they appear', async () => {
    page();
    enter('After');
    expect(document.activeElement).toBe(mountedBlock());
    await load();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Last' }));
  });

  for (const [what, act0] of [
    ['a key', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))],
    ['a pointer', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
  ] as const) {
    it(`${what} before the controls arrive: the focus is not moved, and the wait is over`, async () => {
      const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
      page();
      enter('Before');
      const block = mountedBlock();
      act0();
      expect(disconnect).toHaveBeenCalled();
      await load();
      expect(document.activeElement).toBe(block);
    });
  }

  it('the focus dropped without a focus event (the browser lets a node lose it silently): the controls do not take it', async () => {
    page();
    enter('Before');
    const first = vi.spyOn(HTMLButtonElement.prototype, 'focus');
    const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
    await load();
    active.mockRestore();
    expect(first.mock.contexts).not.toContain(screen.getByRole('button', { name: 'First' }));
  });

  it('the focus moved elsewhere before the controls arrive: it is not taken back', async () => {
    page();
    enter('Before');
    const after = screen.getByRole('button', { name: 'After' });
    act(() => after.focus());
    await load();
    expect(document.activeElement).toBe(after);
  });

  const held = (block: HTMLElement) => ({
    tabindex: block.getAttribute('tabindex'),
    role: block.getAttribute('role'),
    named: /\(story not loaded yet/.test(block.getAttribute('aria-label') ?? ''),
    ring: block.classList.contains('rop-focus-inset'),
  });
  const HELD = { tabindex: '-1', role: 'group', named: true, ring: true };
  const PLAIN = { tabindex: null, role: null, named: false, ring: false };

  for (const [how, leave] of [
    ['to another control', () => screen.getByRole('button', { name: 'After' }).focus()],
    ['to nothing (a click on the page, a script)', () => (document.activeElement as HTMLElement).blur()],
  ] as const) {
    it(`the focus left ${how} while loading: the block stays the group it was until a control appears, then is plain`, async () => {
      page();
      enter('Before');
      const block = mountedBlock();
      act(leave);
      expect(held(block)).toEqual(HELD);
      // Focusable again (a click, a script): the same group, with the same focus line.
      act(() => block.focus());
      expect(document.activeElement).toBe(block);
      act(() => block.blur());
      await load();
      expect(held(block)).toEqual(PLAIN);
      expect(document.activeElement).toBe(document.body);
    });
  }

  it('the focus back on the block when its controls arrive: it stays there and on the group, which is plain once left', async () => {
    page();
    enter('Before');
    const block = mountedBlock();
    act(() => screen.getByRole('button', { name: 'After' }).focus());
    act(() => block.focus());
    await load();
    expect(document.activeElement).toBe(block);
    expect(held(block)).toEqual(HELD);
    act(() => screen.getByRole('button', { name: 'After' }).focus());
    expect(held(block)).toEqual(PLAIN);
  });

  it('a control of its own arriving inside a block that kept the focus past the wait: the group goes once the focus leaves', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      page();
      enter('Before');
      act(() => vi.advanceTimersByTime(DOCS_LAZY_FOCUS_WAIT_MS));
      await load();
      const block = mountedBlock();
      expect(held(block)).toEqual(HELD);
      act(() => screen.getByRole('button', { name: 'After' }).focus());
      expect(held(block)).toEqual(PLAIN);
    } finally {
      vi.useRealTimers();
    }
  });

  it('unmounted after the focus left while loading: the observer waiting for its controls is disconnected', () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const { unmount } = page();
    enter('Before');
    act(() => screen.getByRole('button', { name: 'After' }).focus());
    const waiting = observe.mock.contexts.at(-1);
    expect(observe.mock.contexts.filter((o) => o === waiting)).toHaveLength(1);
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    unmount();
    expect(disconnect.mock.contexts).toContain(waiting);
  });

  it('the focus left the block twice while loading: one observer waits for its controls, disconnected on unmount', () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const { unmount } = page();
    enter('Before');
    const block = mountedBlock();
    const after = screen.getByRole('button', { name: 'After' });
    act(() => after.focus());
    act(() => block.focus());
    act(() => after.focus());
    unmount();
    const observers = new Set(observe.mock.contexts);
    expect(observers.size).toBeGreaterThan(0);
    for (const observer of observers) expect(disconnect.mock.contexts).toContain(observer);
  });

  it('the focus left while loading: a change that brings no control keeps the group; a control enabled later (an attribute only) ends it', async () => {
    let stage: (n: number) => void = () => undefined;
    function Staged() {
      const [n, setN] = useState(0);
      stage = setN;
      return (
        <div>
          {n === 0 ? <p>Loading …</p> : <p><span>Almost there</span></p>}
          <button type="button" disabled={n < 2}>
            Go
          </button>
        </div>
      );
    }
    render(
      <>
        <button type="button">Before</button>
        <div>{decorate(() => <Staged />, docs('Customer record page'))}</div>
        <button type="button">After</button>
      </>,
    );
    enter('Before');
    const block = mountedBlock();
    expect(document.activeElement).toBe(block);
    act(() => screen.getByRole('button', { name: 'After' }).focus());
    expect(held(block)).toEqual(HELD);
    // A change inside the block (a node added) with still no control: the block stays the group.
    await act(async () => stage(1));
    expect(held(block)).toEqual(HELD);
    // The button's `disabled` removed, nothing else changes: a control now, so a plain block.
    await act(async () => stage(2));
    expect(held(block)).toEqual(PLAIN);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));
  });

  it(`the wait ends after DOCS_LAZY_FOCUS_WAIT_MS (${DOCS_LAZY_FOCUS_WAIT_MS} ms)`, async () => {
    expect(DOCS_LAZY_FOCUS_WAIT_MS).toBe(10_000);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      page();
      enter('Before');
      act(() => vi.advanceTimersByTime(DOCS_LAZY_FOCUS_WAIT_MS - 1));
      await load();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
    } finally {
      vi.useRealTimers();
    }
    FakeObserver.all = [];
    document.body.innerHTML = '';
  });

  it('past DOCS_LAZY_FOCUS_WAIT_MS the focus stays on the block', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      page();
      enter('Before');
      act(() => vi.advanceTimersByTime(DOCS_LAZY_FOCUS_WAIT_MS));
      await load();
      expect(document.activeElement).toBe(mountedBlock());
    } finally {
      vi.useRealTimers();
    }
  });

  it('unmounted while waiting: the observer is disconnected and the page listeners removed', () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const removed = vi.spyOn(document, 'removeEventListener');
    const { unmount } = page();
    enter('Before');
    const blockRemoved = vi.spyOn(mountedBlock(), 'removeEventListener');
    expect(disconnect).not.toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(removed.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['keydown', 'pointerdown']));
    expect(blockRemoved.mock.calls.map((c) => c[0])).toContain('focusout');
  });

  it('a story that has controls when it mounts never holds the focus on its block', () => {
    render(
      <>
        <button type="button">Before</button>
        <div>{decorate(() => <Counter label="A" />, docs())}</div>
      </>,
    );
    enter('Before');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'A 0' }));
    const block = mountedBlock();
    for (const attr of ['tabindex', 'role', 'aria-label', 'class']) expect(block).not.toHaveAttribute(attr);
  });
});

/** What .storybook/docs-page.tsx does with a listed source file: plain until near the viewport, then highlighted. */
function Listed() {
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref);
  return <div ref={ref} data-testid="listed" data-near={String(near)} />;
}

describe('useNearViewport (the listed source files of a showcase Docs page)', () => {
  it('is false until an entry intersects within the margin, then true for good, and stops observing', () => {
    const { rerender } = render(<Listed />);
    const listed = screen.getByTestId('listed');
    const observer = live()[0]!;
    expect(observer.targets).toEqual([listed]);
    expect(observer.options?.rootMargin).toBe(DOCS_LAZY_MARGIN);
    expect(listed).toHaveAttribute('data-near', 'false');
    observer.fire(false);
    expect(listed).toHaveAttribute('data-near', 'false');
    observer.fire(true);
    expect(listed).toHaveAttribute('data-near', 'true');
    expect(observer.disconnected).toBe(true);
    observer.fire(false);
    rerender(<Listed />);
    expect(listed).toHaveAttribute('data-near', 'true');
    expect(live()).toHaveLength(0);
  });
});
