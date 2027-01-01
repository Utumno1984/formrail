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
    expect(list).toHaveClass('[scrollbar-width:none]', 'scroll-px-12');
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
