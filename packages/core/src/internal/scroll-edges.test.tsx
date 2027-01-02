import { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { SCROLL_EDGES_BOX, SCROLL_EDGES_LIST, useScrollEdges } from './scroll-edges';

// The mechanism shared by TabsList and the Anchor Bar (#1188). Its behaviour in a tab list is in tabs/Tabs.test.tsx; the
// painted line and the real scrolling in e2e/tabs-line.spec.ts.

const edge = (side: 'start' | 'end') => document.querySelector<HTMLElement>(`[data-rop-tabs-edge="${side}"]`);
const overflow = (list: HTMLElement, scrollLeft: number) => {
  Object.defineProperty(list, 'scrollWidth', { configurable: true, value: 900 });
  Object.defineProperty(list, 'clientWidth', { configurable: true, value: 300 });
  list.scrollLeft = scrollLeft;
  fireEvent.scroll(list);
};

describe('useScrollEdges', () => {
  it('is on by default, and off (and on again) with `enabled`', async () => {
    function Demo({ enabled }: { enabled?: boolean }) {
      const list = useRef<HTMLUListElement>(null);
      const edges = useScrollEdges(list, enabled);
      return (
        <div className={SCROLL_EDGES_BOX}>
          <ul ref={list} className={SCROLL_EDGES_LIST} />
          {edges}
        </div>
      );
    }
    const { rerender } = render(<Demo />);
    overflow(screen.getByRole('list'), 100);
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    expect([edge('start'), edge('end')]).not.toContain(null);
    rerender(<Demo enabled={false} />);
    expect([edge('start'), edge('end')]).toEqual([null, null]);
    rerender(<Demo enabled />);
    expect([edge('start'), edge('end')]).not.toContain(null);
  });
});

describe('the 1px tolerance at either end', () => {
  it('hides a side up to 1px from its end, and shows it beyond', async () => {
    function Demo() {
      const list = useRef<HTMLUListElement>(null);
      const edges = useScrollEdges(list);
      return (
        <div>
          <ul ref={list} />
          {edges}
        </div>
      );
    }
    render(<Demo />);
    // 900 wide in 300: the end is at 600.
    for (const [left, start, end] of [[1, false, true], [2, true, true], [598, true, true], [599, true, false]] as const) {
      overflow(screen.getByRole('list'), left);
      await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
      expect([edge('start') !== null, edge('end') !== null], `scrolled ${left}`).toEqual([start, end]);
    }
  });
});

describe('a `dir` changed after the mount, with no scroll and no resize', () => {
  it.each(['document', 'shadow root', 'host of the shadow root'])('mirrors the indicators: `dir` set in the %s', async (where) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = where === 'document' ? host : host.attachShadow({ mode: 'open' });
    const container = root.appendChild(document.createElement('div'));
    function Demo() {
      const list = useRef<HTMLUListElement>(null);
      const edges = useScrollEdges(list);
      return (
        <div>
          <ul ref={list} />
          {edges}
        </div>
      );
    }
    const { unmount } = render(<Demo />, { container });
    const list = container.querySelector('ul')!;
    const gradient = () => container.querySelector('[data-rop-tabs-edge="end"]')?.className.match(/bg-linear-to-./)?.[0];
    overflow(list, 0);
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    expect(gradient()).toBe('bg-linear-to-l');
    // jsdom does not derive the computed direction from `dir`: the style says it, the attribute announces it.
    list.style.direction = 'rtl';
    await act(async () => (where === 'host of the shadow root' ? host : container).setAttribute('dir', 'rtl'));
    expect(gradient()).toBe('bg-linear-to-r');
    unmount();
    host.remove();
  });
});

describe('after the unmount', () => {
  it('a `dir` is no longer watched', () => {
    const watching = new Set<MutationObserver>();
    const observe = vi.spyOn(MutationObserver.prototype, 'observe').mockImplementation(function (this: MutationObserver, _, options) {
      if (options?.attributeFilter?.includes('dir')) watching.add(this);
    });
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect').mockImplementation(function (this: MutationObserver) {
      watching.delete(this);
    });
    function Demo() {
      const list = useRef<HTMLUListElement>(null);
      const edges = useScrollEdges(list);
      return (
        <div>
          <ul ref={list} />
          {edges}
        </div>
      );
    }
    const { unmount } = render(<Demo />);
    expect(watching.size).toBe(1);
    unmount();
    expect(watching.size).toBe(0);
    observe.mockRestore();
    disconnect.mockRestore();
  });
});

describe('Anchor Bar: the indicators of Tabs', () => {
  const Page = () => (
    <ObjectPage>
      <ObjectPageSection id="a" title="A" />
      <ObjectPageSection id="b" title="B" />
    </ObjectPage>
  );

  it('are next to the list, inside the nav, hidden from assistive technology and not focusable', async () => {
    render(<Page />);
    const nav = screen.getByRole('navigation');
    const list = nav.querySelector('ul')!;
    expect(list).toHaveClass('[scrollbar-width:none]', 'scroll-px-[48px]');
    expect(nav.querySelector('[data-rop-tabs-edge]')).toBeNull();
    overflow(list, 100);
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
    for (const side of ['start', 'end'] as const) {
      expect(edge(side)!.parentElement).toBe(list.parentElement);
      expect(edge(side)).toHaveAttribute('aria-hidden', 'true');
      expect(edge(side)).not.toHaveAttribute('tabindex');
    }
  });

  it('a link is brought clear of them when the keyboard focuses it, not when a press does', () => {
    render(<Page />);
    const link = screen.getByRole('link', { name: 'B' });
    const scrollIntoView = vi.fn();
    link.scrollIntoView = scrollIntoView;
    const matches = vi.spyOn(link, 'matches').mockReturnValue(false);
    fireEvent.focus(link);
    expect(scrollIntoView).not.toHaveBeenCalled();
    matches.mockReturnValue(true);
    fireEvent.focus(link);
    expect(matches).toHaveBeenLastCalledWith(':focus-visible');
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest' });
  });
});
