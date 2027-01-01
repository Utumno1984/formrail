import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_POPOVER_QUERY, useOverlayPresentation, type OverlayPresentationPreference } from './presentation';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A screen whose width can change; `listeners` are the ones on its media queries, each with its event and function. */
function stubScreen(start: number) {
  let width = start;
  // Each `matchMedia` gives a new query, as in a browser; a listener goes away only for the event and function it was added with.
  const listeners = new Set<{ media: object; type: string; listener: () => void }>();
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = Number(/^\(min-width: (\d+)px\)$/.exec(query)![1]);
    const media = {
      get matches() {
        return width >= min;
      },
      addEventListener: (type: string, listener: () => void) => void listeners.add({ media, type, listener }),
      removeEventListener: (type: string, listener: () => void) =>
        listeners.forEach((entry) => {
          if (entry.media === media && entry.type === type && entry.listener === listener) listeners.delete(entry);
        }),
    };
    return media;
  });
  return {
    listeners,
    /** The width alone: the browser reports the crossing later, with its next frame. */
    set: (next: number) => {
      width = next;
    },
    resize: (next: number) =>
      act(() => {
        width = next;
        listeners.forEach((entry) => {
          if (entry.type === 'change') entry.listener();
        });
      }),
  };
}

const hook = (preference: OverlayPresentationPreference = 'auto', open = false) =>
  renderHook((props: { preference: OverlayPresentationPreference; open: boolean }) => useOverlayPresentation(props.preference, props.open), {
    initialProps: { preference, open },
  });

describe('useOverlayPresentation', () => {
  it.each([
    [320, 'sheet'],
    [767, 'sheet'],
    [768, 'popover'],
    [1280, 'popover'],
  ])('auto at %ipx: %s', (width, expected) => {
    stubScreen(width);
    expect(hook().result.current).toBe(expected);
  });

  it('a given form holds at every width', () => {
    const screen = stubScreen(375);
    const [popover, sheet] = [hook('popover'), hook('sheet')];
    for (const width of [375, 1280]) {
      screen.resize(width);
      expect(popover.result.current).toBe('popover');
      expect(sheet.result.current).toBe('sheet');
    }
  });

  it('closed it follows the screen, open it keeps the form of the opening, and the next opening decides again', () => {
    const screen = stubScreen(412);
    const { result, rerender } = hook();
    screen.resize(830);
    expect(result.current).toBe('popover');
    screen.resize(412);
    expect(result.current).toBe('sheet');
    rerender({ preference: 'auto', open: true });
    screen.resize(830);
    expect(result.current).toBe('sheet');
    rerender({ preference: 'popover', open: true });
    expect(result.current).toBe('sheet');
    rerender({ preference: 'auto', open: false });
    expect(result.current).toBe('popover');
    rerender({ preference: 'auto', open: true });
    expect(result.current).toBe('popover');
    screen.resize(412);
    expect(result.current).toBe('popover');
  });

  it('an opening reads the screen of that moment, also before the browser reports the crossing', () => {
    const screen = stubScreen(412);
    const { result, rerender } = hook();
    screen.set(830);
    rerender({ preference: 'auto', open: true });
    expect(result.current).toBe('popover');
  });

  it('mounted already open on a narrow screen it is the sheet, from the first render', () => {
    stubScreen(375);
    const seen: string[] = [];
    renderHook(() => seen.push(useOverlayPresentation('auto', true)));
    expect(new Set(seen)).toEqual(new Set(['sheet']));
  });

  it('a hundred controls share one listener, removed with the last of them', () => {
    const screen = stubScreen(412);
    const seen: string[] = [];
    function Control({ index }: { index: number }) {
      seen[index] = useOverlayPresentation('auto', false);
      return null;
    }
    const controls = (count: number) => Array.from({ length: count }, (_, index) => <Control key={index} index={index} />);
    const view = render(<>{controls(100)}</>);
    expect(screen.listeners.size).toBe(1);
    screen.resize(830);
    expect(new Set(seen)).toEqual(new Set(['popover']));
    view.rerender(<>{controls(1)}</>);
    expect(screen.listeners.size).toBe(1);
    screen.resize(412);
    expect(seen[0]).toBe('sheet');
    view.unmount();
    expect(screen.listeners.size).toBe(0);
    render(<>{controls(1)}</>);
    expect(screen.listeners.size).toBe(1);
  });

  it.each<[string, unknown]>([
    ['no matchMedia', undefined],
    ['one that throws', () => { throw new Error('restricted'); }],
    ['one that answers nothing', () => undefined],
    ['one without addEventListener', () => ({ matches: true })],
  ])('%s: the popover', (_, matchMedia) => {
    vi.stubGlobal('matchMedia', matchMedia);
    const { result, unmount } = hook();
    expect(result.current).toBe('popover');
    unmount();
  });

  it('hydrates from the popover with no warning, then follows the screen', async () => {
    stubScreen(375);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Control = () => <p>{useOverlayPresentation('auto', false)}</p>;
    const el = document.createElement('div');
    el.innerHTML = renderToString(<Control />);
    expect(el.textContent).toBe('popover');
    const recovered = vi.fn();
    const root = await act(async () => hydrateRoot(el, <Control />, { onRecoverableError: recovered }));
    expect(el.textContent).toBe('sheet');
    expect(recovered).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('is the query of Menu, until Menu reads this one', () => {
    const menu = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../menu/Menu.tsx'), 'utf8');
    expect([...menu.matchAll(/matchMedia\('([^']+)'\)/g)].map((match) => match[1])).toEqual([OVERLAY_POPOVER_QUERY]);
  });
});
