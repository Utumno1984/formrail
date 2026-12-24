// Story-only (#1112, part 7): on a Docs page, a story of the showcase mounts when its block comes near the viewport.
// A showcase Docs page holds about twenty copies of the app; mounted at load, they made a page of ~180,000 DOM nodes
// that froze for seconds and slowed every gesture in any copy (a style recalculation over the whole page). In the
// story view (one story per page) nothing changes: the story mounts at once.
//
// - Placeholder: an empty block of the story's own height (`parameters.docsLazyHeight`, by default the showcase's
//   `var(--rop-demo-viewport-height, 100dvh)`, the height every showcase story sets on its own root). The same CSS
//   expression, not a measure: it follows a window resize by itself, and the page never moves when a story mounts. The
//   mounted story keeps it as its block's `min-height`, so a short first render (a loading state) moves nothing either.
// - When: an `IntersectionObserver` on the placeholder, with DOCS_LAZY_MARGIN around the viewport, so a story mounts
//   a little before it comes into view (a story taller than the viewport mounts when its top comes near, not when it
//   is fully visible). Once mounted it stays mounted (its state, an open record, a typed value, is kept).
// - Focus and scroll (principle 1): a story mounted because the reader scrolled must take neither the focus nor the
//   scroll. What the focus and the scroll were is read right before the story's own effects run, and put back right
//   after them, for its layout effects and for its passive effects (`Snapshot` below). A focus a story moves LATER (after
//   a load, after a click) is the story's own behaviour and is left alone. E.g. the showcase's `focusTitleOnMount`
//   (`RecordPageShell`): the title takes the focus when the editor mounts on the creation route or after "Retry"; no copy
//   starts there, and one that did would have that first focus undone here when it mounts by scrolling.
// - Keyboard (principle 6): the placeholder is a tab stop. Tab (or Shift+Tab) onto it mounts the story and moves the
//   focus to the story's first (or last) control, so Tab from the top of the page reaches every story in order. A story
//   with no control yet (a record page still loading) gets the focus on its block instead, never lost to the page: the
//   block holds it (a group named "<story> (loading)", the system focus line). Then one bounded wait follows the controls
//   that arrive, so the focus ends where the keyboard would have put it on a story already loaded: the first control for
//   Tab, the last one for Shift+Tab (a list whose rows arrive after its toolbar). It moves the focus only while the focus
//   is still where the wait put it and the reader has done nothing: a real key (not a modifier alone, not a key repeat),
//   a pointer, the wheel, the focus leaving, unmounting or DOCS_LAZY_FOCUS_WAIT_MS end it. The block stays that group,
//   a programmatic focus target, while its story has no control and the block has the focus or had it: it becomes a
//   plain block once a control appears and the focus is not on it.
// - "Show code": Storybook prints a story's JSX from an effect of its innermost decorator, which runs only when the
//   story function is called during the page's render. The story function is called at once (cheap: it builds the
//   element), only the mounting of what it returns waits. So this decorator is listed BEFORE the router's, which calls it.
import {
  createElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import { focusFirst, isLaidOut } from '../internal/focus';
import { FOCUS_RING_INSET } from '../internal/focus-ring';
import { EXAMPLE_TAG } from '../internal/story-example';

/** How far outside the viewport a placeholder starts its story (`IntersectionObserver` `rootMargin`). */
export const DOCS_LAZY_MARGIN = '200px 0px';
/**
 * How long a story mounted by the keyboard keeps following the controls that arrive (a record page loads in 300 ms; past
 * this, the reader moves on by themselves).
 */
export const DOCS_LAZY_FOCUS_WAIT_MS = 10_000;
/** The height of a showcase story, the default of the placeholder. */
export const SHOWCASE_STORY_HEIGHT = 'var(--rop-demo-viewport-height, 100dvh)';

const TABBABLE =
  'a[href],button,input:not([type="hidden"]),select,textarea,summary,[tabindex],[contenteditable=""],[contenteditable="true"]';

/** Why a story mounted: its block came near the viewport, or the keyboard focus reached its placeholder. */
type Cause = 'view' | 'focus';
interface Saved {
  focus: Element | null;
  x: number;
  y: number;
}

const save = (): Saved => ({ focus: document.activeElement, x: window.scrollX, y: window.scrollY });

/** Puts back the focus and the scroll a story's mount effects changed. */
function restore(saved: Saved | null): void {
  releaseFocus();
  if (!saved) return;
  const now = document.activeElement;
  if (now !== saved.focus) {
    if (saved.focus instanceof HTMLElement && saved.focus !== document.body && saved.focus.isConnected) saved.focus.focus({ preventScroll: true });
    else if (now instanceof HTMLElement) now.blur();
  }
  if (window.scrollX !== saved.x || window.scrollY !== saved.y) window.scrollTo(saved.x, saved.y);
}

/**
 * While a story's mount effects run, `focus()` does not scroll (`preventScroll`): a focus that scrolled would also stop a
 * scroll of the reader still under way (the wheel's animation), which putting the position back afterwards cannot
 * resume. Undone by `restore`, and at the latest in the next microtask (a story effect that throws never leaves it on).
 */
const nativeFocus = HTMLElement.prototype.focus;
function holdScrollOnFocus(): void {
  HTMLElement.prototype.focus = function focus(this: HTMLElement, options?: FocusOptions) {
    nativeFocus.call(this, { ...options, preventScroll: true });
  };
  queueMicrotask(releaseFocus);
}
function releaseFocus(): void {
  HTMLElement.prototype.focus = nativeFocus;
}

/** Rendered before the story: its effects run right before the story's own ones (React runs siblings in order). */
function Snapshot({ into }: { into: MutableRefObject<Saved | null> }) {
  useLayoutEffect(() => {
    into.current = save();
    holdScrollOnFocus();
  }, [into]);
  useEffect(() => {
    into.current = save();
    holdScrollOnFocus();
  }, [into]);
  return null;
}

/**
 * Whether the element of `ref` has come within DOCS_LAZY_MARGIN of the viewport; once true it stays true. The listed
 * source files at the bottom of a showcase Docs page (.storybook/docs-page.tsx) are highlighted only from then on:
 * before, the same text in the same block (Storybook's `Source` with `language="text"`: one text node instead of a span
 * per token, the same font and line height, so the block keeps its height and find-in-page still sees the code).
 */
export function useNearViewport(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setNear(true);
      },
      { rootMargin: DOCS_LAZY_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}

/** The tab stops of a story, in document order. */
function tabStops(container: Element): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && isLaidOut(el),
  );
}

/** Focuses the first (or, `backwards`, the last) tab stop of a story; the one that took the focus. */
function focusStop(container: Element, backwards: boolean): HTMLElement | null {
  const stops = tabStops(container);
  return focusFirst(backwards ? stops.reverse() : stops);
}

/** The attributes that can turn an element into a tab stop: the waiting block looks again when one of them changes. */
const WAKE_ATTRIBUTES = ['disabled', 'inert', 'tabindex', 'hidden', 'style', 'class', 'href', 'type', 'contenteditable'];

const placeholderName = (label: string) => `${label} (story not loaded yet: it loads when it comes into view or takes the focus)`;
/** The name of the block that holds the focus while its story, mounted, has no control yet. */
const loadingName = (label: string) => `${label} (loading)`;

/** Keys that are no gesture of their own: pressed alone (or held, repeating) they leave the wait on. */
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta']);
/**
 * The gestures of the reader that end the wait besides a key. `wheel` (a touchpad scroll too): the reader scrolls away,
 * and a focus moved after it would scroll the page back to the story. A touch, a scrollbar drag or a middle-click
 * autoscroll start with `pointerdown`; a keyboard scroll is a key. `scroll` is not one: a scroll by script, or by the
 * wait's own `focus()`, fires it as well.
 */
const GESTURES = ['pointerdown', 'wheel'] as const;

/**
 * The wait after a mount by the keyboard: while the focus is still on `chosen` (where the mount put it: the story's first
 * or last control, or its block) and the reader has done nothing, each change inside `observed` moves the focus to the
 * story's first (`backwards`: last) control, if that is now another one. Ends on a real key, a pointer, the wheel, the
 * focus leaving what the wait chose, or DOCS_LAZY_FOCUS_WAIT_MS; returns its `stop`.
 */
function followArrivingControls(observed: Element, scope: Element, backwards: boolean, chosen: HTMLElement): () => void {
  let current = chosen;
  let moving = false;
  const observer = new MutationObserver(() => {
    // The focus seen anywhere else, even dropped with no focus event: the wait is over for good.
    if (document.activeElement !== current) return stop();
    const stops = tabStops(scope);
    if (backwards) stops.reverse();
    // Already there: no `focus()` again (a browser may scroll a focused control back into view).
    if (stops[0] === current) return;
    // Its own move: the focusout it fires is no gesture of the reader. No control yet, or one that refuses the focus,
    // leaves the focus where it was, and the wait goes on.
    moving = true;
    current = focusFirst(stops) ?? current;
    moving = false;
  });
  const timer = setTimeout(stop, DOCS_LAZY_FOCUS_WAIT_MS);
  const onKey = (event: KeyboardEvent) => {
    if (!event.repeat && !MODIFIERS.has(event.key)) stop();
  };
  const onLeave = () => {
    if (!moving) stop();
  };
  function stop() {
    observer.disconnect();
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey, true);
    for (const type of GESTURES) document.removeEventListener(type, stop, true);
    document.removeEventListener('focusout', onLeave, true);
  }
  observer.observe(observed, { childList: true, subtree: true, attributes: true, attributeFilter: WAKE_ATTRIBUTES });
  document.addEventListener('keydown', onKey, true);
  for (const type of GESTURES) document.addEventListener(type, stop, { capture: true, passive: true });
  document.addEventListener('focusout', onLeave, true);
  return stop;
}

export interface DocsLazyMountProps {
  /** The CSS height of the story once mounted, given to the placeholder. */
  height: string;
  /** The story's name: the placeholder's accessible name. */
  label: string;
  children?: ReactNode;
}

/** Mounts `children` once its placeholder comes near the viewport or takes the keyboard focus; never unmounts it. */
export function DocsLazyMount({ height, label, children }: DocsLazyMountProps): ReactElement {
  const [cause, setCause] = useState<Cause | null>(null);
  const placeholder = useRef<HTMLDivElement>(null);
  // Where the story renders (the placeholder's parent), and which way the keyboard came.
  const container = useRef<Element | null>(null);
  const backwards = useRef(false);
  const saved = useRef<Saved | null>(null);
  // The mounted block, and whether it holds the keyboard focus while its story has no control yet.
  const block = useRef<HTMLDivElement>(null);
  const [holding, setHolding] = useState(false);
  // The `stop` of the wait that follows the arriving controls after a mount by the keyboard.
  const wait = useRef<(() => void) | null>(null);

  useEffect(() => {
    const el = placeholder.current;
    if (cause || !el) return;
    container.current = el.parentElement;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setCause((c) => c ?? 'view');
      },
      { rootMargin: DOCS_LAZY_MARGIN },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [cause]);

  // After the story's own effects: undo what they did to the focus and the scroll (a mount by scrolling), or take the
  // keyboard into the story (a mount by Tab) and follow the controls that arrive after.
  useLayoutEffect(() => {
    releaseFocus();
    const el = block.current;
    const scope = container.current;
    if (cause === 'view') restore(saved.current);
    else if (cause === 'focus' && el && scope) {
      const stop = focusStop(scope, backwards.current);
      if (stop) wait.current = followArrivingControls(el, scope, backwards.current, stop);
      else setHolding(true);
    }
    return () => wait.current?.();
  }, [cause]);
  // No control yet: the block takes the focus (never left on the page) and the wait starts from it. The block stays a
  // (programmatic) focus target until the focus has left it and its story has a control.
  useLayoutEffect(() => {
    const el = block.current;
    const scope = container.current;
    if (!holding || !el || !scope) return;
    el.focus();
    wait.current = followArrivingControls(el, scope, backwards.current, el);
    // Still loading when the focus leaves: the block stays what it is (a group named as loading, a programmatic focus
    // target with the system focus line) until its first control appears, then becomes a plain block. Never while it has
    // the focus: taking a focused node's tabindex away would drop the focus on the page.
    let loaded: MutationObserver | null = null;
    const release = () => {
      if (document.activeElement === el || tabStops(scope).length === 0) return false;
      loaded?.disconnect();
      setHolding(false);
      return true;
    };
    const onLeave = (event: globalThis.FocusEvent) => {
      if (event.target !== el) return;
      // During its own focusout the block is still the active element: `release` would wait, so the check is made here.
      if (tabStops(scope).length > 0) {
        setHolding(false);
        return;
      }
      loaded ??= new MutationObserver(release);
      loaded.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: WAKE_ATTRIBUTES });
    };
    el.addEventListener('focusout', onLeave);
    return () => {
      loaded?.disconnect();
      el.removeEventListener('focusout', onLeave);
    };
  }, [holding]);
  useEffect(() => {
    releaseFocus();
    if (cause === 'view') restore(saved.current);
  }, [cause]);

  // Mounted, the story's block never gets shorter than its placeholder was (a `min-height`, not a height: a taller story
  // grows): a story that first renders a short state (a loading record page) stays inside a block of its full height, so
  // nothing below it moves when it mounts by scrolling (principle 1).
  if (cause) {
    const hold = holding ? { tabIndex: -1, role: 'group', 'aria-label': loadingName(label), className: FOCUS_RING_INSET } : {};
    // A block of its own (`key`), not the placeholder's node reused: what has the focus is always set here, never left
    // to how the browser treats a focused node that stops being a tab stop.
    return createElement('div', { key: 'mounted', ref: block, 'data-docs-lazy-mounted': '', style: { minHeight: height }, ...hold }, createElement(Snapshot, { into: saved }), children);
  }
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const from = event.relatedTarget;
    backwards.current = from instanceof Node && (event.currentTarget.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    setCause('focus');
  };
  return createElement('div', {
    key: 'placeholder',
    ref: placeholder,
    tabIndex: 0,
    role: 'group',
    'aria-label': placeholderName(label),
    'data-docs-lazy-placeholder': '',
    style: { height },
    onFocus,
  });
}

/**
 * The Storybook decorator: in the Docs view the story waits for `DocsLazyMount`; in the story view it mounts at once,
 * as before. List it before `showcaseDocsRouter` (`decorators: [docsLazyMount, showcaseDocsRouter]`).
 */
export const docsLazyMount = (
  Story: () => ReactNode,
  context: { viewMode: string; name: string; parameters?: { docsLazyHeight?: string } },
): ReactElement => {
  if (context.viewMode !== 'docs') return createElement(Story);
  // Called now, mounted later: see "Show code" above.
  const story = Story();
  return createElement(DocsLazyMount, { height: context.parameters?.docsLazyHeight ?? SHOWCASE_STORY_HEIGHT, label: context.name }, story);
};

/**
 * The same for a page of the library's own stories, as a decorator of .storybook/preview.ts: only the stories whose meta
 * asks for it (`parameters.docsLazyMount: true`), every other one is returned as it is. A parameter and not a decorator of
 * the meta, because a page that opens with a copy-paste example may have none (e2e/docs-source.spec.ts): the example (tag
 * `example`) is rendered as it is, at once.
 */
export const docsLazyMountByParameter = (
  Story: () => ReactElement,
  context: Parameters<typeof docsLazyMount>[1] & { tags?: string[]; parameters?: { docsLazyMount?: boolean } },
): ReactElement => (context.parameters?.docsLazyMount && !context.tags?.includes(EXAMPLE_TAG) ? docsLazyMount(Story, context) : Story());
