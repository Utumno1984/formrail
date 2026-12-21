import { act, render, screen } from '@testing-library/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOCS_LAZY_MARGIN, SHOWCASE_STORY_HEIGHT, docsLazyMount, useNearViewport } from './docs-lazy-mount';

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
