import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOCS_LAZY_FOCUS_WAIT_MS, DOCS_LAZY_MARGIN, SHOWCASE_STORY_HEIGHT, docsLazyMount, docsLazyMountByParameter, useNearViewport } from './docs-lazy-mount';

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
    expect(block).toHaveAttribute('aria-label', 'Customer record page (loading)');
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
    ['the wheel (a touchpad scroll too)', () => document.body.dispatchEvent(new Event('wheel', { bubbles: true }))],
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
    named: block.getAttribute('aria-label') === 'Customer record page (loading)',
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
    expect(removed.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['keydown', 'pointerdown', 'wheel', 'focusout']));
    expect(blockRemoved.mock.calls.map((c) => c[0])).toContain('focusout');
  });

  it('the wheel listener is passive (it never delays a scroll) and on the capture phase, removed with the others', () => {
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    page();
    enter('Before');
    const wheel = added.mock.calls.find((c) => c[0] === 'wheel');
    expect(wheel?.[2]).toEqual({ capture: true, passive: true });
    act(() => document.body.dispatchEvent(new Event('wheel', { bubbles: true })));
    const off = removed.mock.calls.find((c) => c[0] === 'wheel');
    expect(off?.[1]).toBe(wheel?.[1]);
    expect(off?.[2]).toBe(true);
  });

  for (const [what, init] of [
    ...['Shift', 'Control', 'Alt', 'Meta'].map((key) => [`${key} alone`, { key }] as const),
    ['a key held down (a repeat)', { key: 'a', repeat: true }],
  ] as const) {
    it(`${what} before the controls arrive is no gesture: the wait goes on, the first control takes the focus`, async () => {
      page();
      enter('Before');
      act(() => document.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true })));
      await load();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
    });
  }

  it('a story that gets a single control: the focus goes to it and the block is plain at once', async () => {
    let one: () => void = () => undefined;
    function One() {
      const [loaded, setLoaded] = useState(false);
      one = () => setLoaded(true);
      return loaded ? <button type="button">Only</button> : <p>Loading …</p>;
    }
    render(
      <>
        <button type="button">Before</button>
        <div>{decorate(() => <One />, docs('Customer record page'))}</div>
      </>,
    );
    enter('Before');
    const block = mountedBlock();
    expect(document.activeElement).toBe(block);
    await act(async () => one());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Only' }));
    expect(held(block)).toEqual(PLAIN);
  });

  it('Shift+Tab: from the block to the last control, and on to the new last one as more controls arrive', async () => {
    let more: () => void = () => undefined;
    function Twice() {
      const [stage, setStage] = useState(0);
      more = () => setStage((n) => n + 1);
      if (stage === 0) return <p>Loading …</p>;
      return (
        <div>
          <button type="button">Status</button>
          {stage > 1 && <button type="button">Row action</button>}
        </div>
      );
    }
    render(
      <>
        <div>{decorate(() => <Twice />, docs('Customer record page'))}</div>
        <button type="button">After</button>
      </>,
    );
    enter('After');
    const block = mountedBlock();
    expect(document.activeElement).toBe(block);
    await act(async () => more());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Status' }));
    expect(held(block)).toEqual(PLAIN);
    await act(async () => more());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Row action' }));
  });

  it('the focus still on the block: a change that brings no control keeps the wait; a control enabled by an attribute only takes the focus', async () => {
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
      </>,
    );
    enter('Before');
    const block = mountedBlock();
    await act(async () => stage(1));
    expect(document.activeElement).toBe(block);
    await act(async () => stage(2));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Go' }));
    expect(held(block)).toEqual(PLAIN);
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

/** A list story: its toolbar at the first render, its rows (and, `lead`, a control before the toolbar) later. */
const list: { rows: (n: number) => void; lead: () => void } = { rows: () => undefined, lead: () => undefined };
function ListStory() {
  const [rows, setRows] = useState(0);
  const [lead, setLead] = useState(false);
  list.rows = setRows;
  list.lead = () => setLead(true);
  return (
    <div>
      {lead && <button type="button">Lead</button>}
      <button type="button">Search</button>
      <button type="button">Status</button>
      <ul>
        {Array.from({ length: rows }, (_, i) => (
          <li key={i}>
            <button type="button">{`Actions for row ${i + 1}`}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
const rowsArrive = (n: number) => act(async () => list.rows(n));

describe('the keyboard, on a story whose controls keep arriving after its first render (a list)', () => {
  const page = () =>
    render(
      <>
        <button type="button">Before</button>
        <div>{decorate(() => <ListStory />, docs('Customer list'))}</div>
        <button type="button">After</button>
      </>,
    );
  const enter = (from: 'Before' | 'After') => {
    screen.getByRole('button', { name: from }).focus();
    act(() => placeholders()[0]!.focus());
  };
  const focused = () => (document.activeElement as HTMLElement | null)?.textContent;

  it('Shift+Tab: the last control at mount, then the last row once the rows arrive, then the new last one', async () => {
    page();
    enter('After');
    expect(focused()).toBe('Status');
    await rowsArrive(3);
    expect(focused()).toBe('Actions for row 3');
    await rowsArrive(5);
    expect(focused()).toBe('Actions for row 5');
    // The block never became a group: the story had controls when it mounted.
    expect(document.querySelector('[data-docs-lazy-mounted]')).not.toHaveAttribute('role');
  });

  it('Tab: the first control stays when the rows arrive; a new first control takes the focus', async () => {
    page();
    enter('Before');
    expect(focused()).toBe('Search');
    const calls = nativeCalls.length;
    await rowsArrive(3);
    expect(focused()).toBe('Search');
    // Already on the first control: not focused again (a browser may scroll a focused control back into view).
    expect(nativeCalls.slice(calls).map((c) => c.el.textContent)).toEqual([]);
    await act(async () => list.lead());
    expect(focused()).toBe('Lead');
  });

  for (const [what, gesture] of [
    ['a key', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))],
    ['a pointer', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['the wheel', () => document.body.dispatchEvent(new Event('wheel', { bubbles: true }))],
    ['the focus moved elsewhere', () => screen.getByRole('button', { name: 'After' }).focus()],
    ['the focus moved to another control of the story', () => screen.getByRole('button', { name: 'Search' }).focus()],
  ] as const) {
    it(`Shift+Tab, then ${what} before the rows arrive: the focus stays where the reader left it`, async () => {
      page();
      enter('After');
      expect(focused()).toBe('Status');
      act(() => {
        gesture();
      });
      const at = document.activeElement;
      await rowsArrive(3);
      expect(document.activeElement).toBe(at);
      expect(document.activeElement).not.toBe(document.body);
    });
  }

  it('Shift+Tab, the focus followed to the last row, then moved away and back by the reader: the wait is over', async () => {
    page();
    enter('After');
    await rowsArrive(2);
    expect(focused()).toBe('Actions for row 2');
    const row = document.activeElement as HTMLElement;
    act(() => screen.getByRole('button', { name: 'Search' }).focus());
    act(() => row.focus());
    await rowsArrive(4);
    expect(document.activeElement).toBe(row);
  });

  it('Shift+Tab, the focus seen elsewhere once with no focus event (dropped silently): the wait is over even if it comes back', async () => {
    page();
    enter('After');
    const status = screen.getByRole('button', { name: 'Status' });
    expect(document.activeElement).toBe(status);
    const active = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(document.body);
    await rowsArrive(2);
    active.mockRestore();
    // Back on the control the wait chose, again with no focus event: a later change moves nothing.
    expect(document.activeElement).toBe(status);
    await rowsArrive(4);
    expect(document.activeElement).toBe(status);
  });

  for (const [what, init] of [
    ['Shift alone', { key: 'Shift' }],
    ['a key repeat', { key: 'Tab', shiftKey: true, repeat: true }],
  ] as const) {
    it(`Shift+Tab, then ${what}: no gesture, the last row takes the focus`, async () => {
      page();
      enter('After');
      act(() => document.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true })));
      await rowsArrive(2);
      expect(focused()).toBe('Actions for row 2');
    });
  }

  it(`the wait ends after DOCS_LAZY_FOCUS_WAIT_MS on a story that had controls at mount too`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      page();
      enter('After');
      act(() => vi.advanceTimersByTime(DOCS_LAZY_FOCUS_WAIT_MS - 1));
      await rowsArrive(1);
      expect(focused()).toBe('Actions for row 1');
      act(() => vi.advanceTimersByTime(1));
      await rowsArrive(4);
      expect(focused()).toBe('Actions for row 1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('unmounted while following: the observer is disconnected and the page listeners removed', () => {
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const removed = vi.spyOn(document, 'removeEventListener');
    const { unmount } = page();
    enter('After');
    expect(disconnect).not.toHaveBeenCalled();
    unmount();
    expect(disconnect).toHaveBeenCalled();
    expect(removed.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['keydown', 'pointerdown', 'wheel', 'focusout']));
  });

  it('mounted because it came into view: no wait, the rows never take the focus', async () => {
    page();
    const before = screen.getByRole('button', { name: 'Before' });
    before.focus();
    live()[0]!.fire(true);
    await rowsArrive(3);
    expect(document.activeElement).toBe(before);
  });
});

/** A small seeded generator (mulberry32): the same sequence on every run. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('the wait after a keyboard mount, random sequences (fixed seeds)', () => {
  let add: (where: 'front' | 'back') => void = () => undefined;
  function Arriving({ initial }: { initial: number }) {
    const [ids, setIds] = useState(() => Array.from({ length: initial }, (_, i) => i));
    const next = useRef(initial);
    add = (where) =>
      setIds((list) => {
        const id = next.current++;
        return where === 'front' ? [id, ...list] : [...list, id];
      });
    return (
      <div>
        {ids.length === 0 && <p>Loading …</p>}
        {ids.map((id) => (
          <button key={id} type="button">{`Control ${id}`}</button>
        ))}
      </div>
    );
  }
  type Step = 'arrive-front' | 'arrive-back' | 'key' | 'modifier' | 'repeat' | 'wheel' | 'pointer' | 'elsewhere';
  const STEPS: Step[] = ['arrive-front', 'arrive-back', 'arrive-front', 'arrive-back', 'key', 'modifier', 'repeat', 'wheel', 'pointer', 'elsewhere'];

  for (const seed of [1, 7, 11, 29, 42, 1112]) {
    for (const backwards of [false, true]) {
      it(`seed ${seed}, ${backwards ? 'Shift+Tab' : 'Tab'}: the focus is never on the page and never moves after a gesture of the reader`, async () => {
        const random = seeded(seed * 2 + (backwards ? 1 : 0));
        const initial = Math.floor(random() * 3);
        render(
          <>
            <button type="button">Before</button>
            <div>{decorate(() => <Arriving initial={initial} />, docs('Random'))}</div>
            <button type="button">After</button>
          </>,
        );
        screen.getByRole('button', { name: backwards ? 'After' : 'Before' }).focus();
        act(() => placeholders()[0]!.focus());
        const block = document.querySelector<HTMLElement>('[data-docs-lazy-mounted]')!;
        const controls = () => [...block.querySelectorAll('button')];
        const expected = () => (backwards ? controls().at(-1) : controls()[0]) ?? block;
        let acted: Element | null = null;
        const log: string[] = [];
        for (let i = 0; i < 30; i++) {
          const step = STEPS[Math.floor(random() * STEPS.length)]!;
          log.push(step);
          if (step === 'arrive-front' || step === 'arrive-back') await act(async () => add(step === 'arrive-front' ? 'front' : 'back'));
          else {
            act(() => {
              if (step === 'key') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
              else if (step === 'modifier') document.dispatchEvent(new KeyboardEvent('keydown', { key: ['Shift', 'Control', 'Alt', 'Meta'][i % 4], bubbles: true }));
              else if (step === 'repeat') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', repeat: true, bubbles: true }));
              else if (step === 'wheel') document.body.dispatchEvent(new Event('wheel', { bubbles: true }));
              else if (step === 'pointer') document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
              else screen.getByRole('button', { name: 'After' }).focus();
            });
            // A gesture of the reader: from now on the focus is only where the reader puts it.
            if (!['modifier', 'repeat'].includes(step)) acted = document.activeElement;
          }
          const where = `${log.join(' > ')}: focus on ${document.activeElement?.textContent || document.activeElement?.tagName}`;
          expect(document.activeElement, where).not.toBe(document.body);
          expect(document.activeElement, where).toBe(acted ?? expected());
        }
      });
    }
  }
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

describe('the pages of docsLazyMount', () => {
  // One Docs page is made of every stories file with its title: a file that does not ask for it would mount all its stories
  // at load (#1112).
  const root = resolve(__dirname, '../../..');
  const files = ['core/src', 'pro/src'].flatMap((dir) =>
    readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.stories.tsx'))
      .map((file) => {
        const text = readFileSync(join(root, dir, file), 'utf8');
        const meta = text.slice(text.search(/^const meta\b/m), text.indexOf('export default meta'));
        return { file: join(dir, file), title: /^ {2}title: '([^']+)'/m.exec(meta)?.[1], lazy: /^ {2}decorators: \[docsLazyMount\b|\bdocsLazyMount: true\b/m.test(meta) };
      }),
  );
  const lazyTitles = new Set(files.filter((f) => f.lazy).map((f) => f.title));

  it('the List Report page is one, made of several files', () => {
    expect(lazyTitles).toContain('Floorplans/List Report');
    expect(files.filter((f) => f.title === 'Floorplans/List Report').length).toBeGreaterThan(1);
  });

  it('every stories file of such a page asks for it in its meta (the decorator, or the parameter)', () => {
    expect(files.filter((f) => lazyTitles.has(f.title) && !f.lazy).map((f) => f.file)).toEqual([]);
  });
});

describe('docsLazyMountByParameter', () => {
  const story = () => <Counter label="A" />;
  const show = (context: Parameters<typeof docsLazyMountByParameter>[1]) => render(<>{docsLazyMountByParameter(story, context)}</>);

  it('waits on the Docs page for a story that asks for it', () => {
    show({ viewMode: 'docs', name: 'A', tags: ['autodocs'], parameters: { docsLazyMount: true, docsLazyHeight: '432px' } });
    expect(screen.queryByTestId('A')).toBeNull();
    expect(placeholders()[0]!.style.height).toBe('432px');
  });

  it.each([
    ['a story that does not ask for it', { viewMode: 'docs', name: 'A', parameters: {} }],
    ['the copy-paste example of a page that does', { viewMode: 'docs', name: 'A', tags: ['example'], parameters: { docsLazyMount: true } }],
    ['the story view', { viewMode: 'story', name: 'A', parameters: { docsLazyMount: true } }],
  ])('mounts at once, with no block of its own: %s', (_, context) => {
    const { container } = show(context);
    expect(container.firstElementChild).toBe(screen.getByTestId('A'));
    expect(FakeObserver.all).toHaveLength(0);
  });
});
