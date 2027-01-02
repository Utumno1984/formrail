import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { Activity, StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLineLayout } from '../../test/helpers/line-layout';
import type { ActionBarAction } from '../action-bar/ActionBar';
import { Button } from '../button/Button';
import { ObjectPage } from './ObjectPage';
import { ObjectPageActions, type ObjectPageActionsProps } from './ObjectPageActions';
import { ObjectPageHeader } from './ObjectPageHeader';

const action = (id: string, rest: Partial<ActionBarAction> = {}): ActionBarAction => ({ id, label: id, onSelect: () => {}, ...rest });
// 10px per letter of a label; the button of the menu has no text: 0px. No gap.
const four = () => [action('aaaa'), action('bbbb'), action('pppp', { emphasis: 'primary' }), action('dddd', { tone: 'danger' })];
const Page = ({ title = 'Record', ...props }: Partial<ObjectPageActionsProps> & { title?: string }) => (
  <ObjectPage>
    <ObjectPageHeader title={title} actions={<ObjectPageActions items={four()} {...props} />} />
  </ObjectPage>
);
// Also behind an open panel, which hides the page from the accessibility tree.
const bar = () => screen.getByRole('toolbar', { hidden: true });
const onLine = () => [...bar().querySelectorAll('button')].map((button) => button.getAttribute('aria-label') ?? button.textContent);
const shares = () => [...document.querySelectorAll('.rop-op-header-share')];
const narrow = (matches: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(width < 40rem)' && matches, addEventListener() {}, removeEventListener() {} }));

let page: ReturnType<typeof stubLineLayout>;
beforeEach(() => {
  page = stubLineLayout('.rop-op-header-share', 1000);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ObjectPageActions', () => {
  it('the room is the share of the header: the primary stays, the others go and come back with 8px to spare', () => {
    render(<Page />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More actions, 1', 'pppp']);
    page.resizeTo(1);
    expect(onLine()).toEqual(['More actions, 3', 'pppp']);
    page.resizeTo(127);
    expect(onLine()).toEqual(['aaaa', 'More actions, 2', 'pppp']);
    page.resizeTo(128);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More actions, 1', 'pppp']);
  });

  it('the share is measured on an empty element, last in the header and higher than the bar, that goes with the bar', () => {
    const { rerender, unmount } = render(<StrictMode><Page /></StrictMode>);
    const header = screen.getByRole('heading').closest('.rop-op-header')!;
    expect(shares()).toEqual([header.lastElementChild]);
    expect(shares()[0]).toBeEmptyDOMElement();
    expect(shares()[0]).toHaveAttribute('aria-hidden', 'true');
    expect(header.children[1]).toContainElement(bar());
    rerender(<StrictMode><Page items={[]} /></StrictMode>);
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(shares()).toEqual([]);
    rerender(<StrictMode><Page /></StrictMode>);
    expect(shares()).toEqual([header.lastElementChild]);
    page.resizeTo(1);
    expect(onLine()).toEqual(['More actions, 3', 'pppp']);
    unmount();
    expect(shares()).toEqual([]);
  });

  it('the actions are measured at the width of their content: the bar, which shrinks to its row, does not shrink meanwhile', () => {
    render(<Page />);
    // The one of `stubLineLayout`.
    const read = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const seen: string[] = [];
    const real = read.getMockImplementation()!;
    read.mockImplementation(function (this: Element) {
      const style = bar().style;
      if (this.parentElement === bar()) seen.push([style.width, style.flexShrink, style.getPropertyPriority('flex-shrink'), style.flexWrap, style.getPropertyPriority('flex-wrap'), style.getPropertyValue('--rop-overflow-least'), style.getPropertyValue('--rop-overflow-wrap')].join(' '));
      return real.call(this);
    });
    page.resizeTo(1);
    // On one line, then at their longest word, with no word broken and none of the padding given up for the least room of before.
    expect(new Set(seen)).toEqual(new Set(['max-content 0 important nowrap important 0px break-word', 'min-content 0 important nowrap important 0px break-word']));
    expect(bar()).not.toHaveAttribute('style');
  });

  // 40px each, no gap: what the styles place the actions by.
  it('the header is told how wide all the actions are, whatever is behind "⋯", also when it is shown again; not after they are gone', () => {
    const view = (items: ActionBarAction[], mode: 'visible' | 'hidden' = 'visible') => <Activity mode={mode}><Page items={items} /></Activity>;
    const { rerender } = render(view(four()));
    const header = screen.getByRole('heading').closest<HTMLElement>('.rop-op-header')!;
    const all = () => header.style.getPropertyValue('--rop-object-page-actions-all');
    expect(all()).toBe('160px');
    page.resizeTo(1);
    expect(all()).toBe('160px');
    rerender(view([...four(), action('eeee')]));
    expect(all()).toBe('200px');
    rerender(view([...four(), action('eeee')], 'hidden'));
    expect(all()).toBe('');
    rerender(view([...four(), action('eeee')]));
    expect(all()).toBe('200px');
    rerender(view([]));
    expect(all()).toBe('');
  });

  // What the styles place the title by: "⋯" and the longest word of the main action; with more actions in view, their natural width.
  it('the header is told the least room of the actions in view, the main one alone wrapped between words; also with the menu open; not after they are gone', async () => {
    const read = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const real = read.getMockImplementation()!;
    read.mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-rop-overflow-more')) return { width: 36 } as DOMRect;
      if (this.parentElement !== bar() || bar().style.width !== 'min-content') return real.call(this);
      return { width: Math.max(...this.textContent!.split(' ').map((word) => word.length)) * 10 } as DOMRect;
    });
    const items = [action('Put on hold'), action('Duplicate the record'), action('Request more information', { emphasis: 'primary' })];
    const hold = 110;
    const request = 240;
    const { rerender } = render(<Page items={items} />);
    const header = screen.getByRole('heading').closest<HTMLElement>('.rop-op-header')!;
    const least = () => header.style.getPropertyValue('--rop-overflow-least');
    // How wide the same line is when no label wraps.
    const line = () => header.style.getPropertyValue('--rop-object-page-actions-line');
    expect(onLine()).toHaveLength(3);
    expect(least()).toBe(`${hold + 200 + request}px`);
    page.resizeTo(hold + 36 + request + 8);
    expect(onLine()).toEqual(['Put on hold', 'More actions, 1', 'Request more information']);
    expect(least()).toBe(`${hold + 36 + request}px`);
    // Kept on the line by the open menu, in any room; with another text, its own width.
    await userEvent.click(screen.getByRole('button', { name: 'More actions, 1' }));
    page.resizeTo(1);
    expect(least()).toBe(`${hold + 36 + request}px`);
    rerender(<Page items={[{ ...items[0]!, label: 'Hold' }, items[1]!, items[2]!]} />);
    expect(onLine()).toEqual(['Hold', 'More actions, 1', 'Request more information']);
    expect(least()).toBe(`${40 + 36 + request}px`);
    // The same text, in larger letters.
    page.layout.letter = 20;
    page.notify();
    expect(least()).toBe(`${80 + 36 + 2 * request}px`);
    expect(line()).toBe(least());
    page.layout.letter = 10;
    page.notify();
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => expect(onLine()).toEqual(['More actions, 2', 'Request more information']));
    expect(least()).toBe(`${36 + 110}px`);
    expect(line()).toBe(`${36 + request}px`);
    // A single action has no "⋯".
    rerender(<Page items={[action('Countersignature', { emphasis: 'primary' })]} />);
    expect(least()).toBe('160px');
    expect(line()).toBe('160px');
    rerender(<Page items={[]} />);
    expect(least()).toBe('');
    expect(line()).toBe('');
  });

  it('the width of all the actions, and of the ones in view, has a gap between each two, and none after the last', () => {
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) => {
      const style = real(el, pseudo);
      if (el.getAttribute('role') === 'toolbar') Object.defineProperty(style, 'columnGap', { value: '8px', configurable: true });
      return style;
    });
    const { rerender } = render(<Page />);
    const { style } = screen.getByRole('heading').closest<HTMLElement>('.rop-op-header')!;
    expect(style.getPropertyValue('--rop-object-page-actions-all')).toBe('184px');
    // The three in view; "⋯" is 0px wide here, and no gap is counted for it.
    expect(style.getPropertyValue('--rop-overflow-least')).toBe('136px');
    rerender(<Page items={[action('pppp')]} />);
    expect(style.getPropertyValue('--rop-overflow-least')).toBe('40px');
  });

  it('actions given as elements: nothing is added to the header', () => {
    const view = (data: boolean) => (
      <ObjectPage>
        <ObjectPageHeader title="Record" actions={data ? <ObjectPageActions items={four()} /> : <Button>Edit</Button>} />
      </ObjectPage>
    );
    const { rerender } = render(view(false));
    const header = screen.getByRole('heading').closest('.rop-op-header')!;
    expect(header.children).toHaveLength(2);
    rerender(view(true));
    expect(header.children).toHaveLength(3);
    rerender(view(false));
    expect(header.children).toHaveLength(2);
  });

  it('names: of the toolbar, of the button and of the menu, with the defaults and translated', async () => {
    narrow(true);
    page.resizeTo(1);
    const { rerender } = render(<Page />);
    expect(bar()).toHaveAccessibleName('Page actions');
    rerender(<Page aria-label="Azioni" labels={{ more: 'Altre azioni', close: 'Chiudi' }} />);
    expect(bar()).toHaveAccessibleName('Azioni');
    await userEvent.click(screen.getByRole('button', { name: 'Altre azioni, 3' }));
    expect(screen.getByRole('menu')).toHaveAccessibleName('Altre azioni');
    expect(screen.getByRole('menuitem', { name: 'Chiudi' })).toBeInTheDocument();
    rerender(<Page labels={{ moreCount: (count) => `${count} azioni` }} />);
    expect(onLine()[0]).toBe('3 azioni');
  });

  it.each([['a panel', true, 'sheet'], ['a menu', false, null]])('the menu is %s: below 640px or not', async (_, below, form) => {
    narrow(below);
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'More actions, 1' }));
    expect(screen.getByRole('menu').getAttribute('data-presentation')).toBe(form);
  });

  it('a single action has no menu, a destructive one included; two that are all destructive are behind it', () => {
    page.resizeTo(1);
    const { rerender } = render(<Page items={[action('dddd', { tone: 'danger' })]} />);
    expect(onLine()).toEqual(['dddd']);
    rerender(<Page items={[action('dddd', { tone: 'danger' }), action('eeee', { tone: 'danger' })]} />);
    expect(onLine()).toEqual(['More actions, 2']);
  });

  it('100 renders of the page with equal actions, and another title, measure nothing in the bar', () => {
    const { rerender } = render(<Page />);
    // Every measure of the bar reads the share.
    const measured = vi.fn(() => ({ width: 1000 }) as DOMRect);
    shares()[0]!.getBoundingClientRect = measured;
    for (let i = 0; i < 100; i += 1) rerender(<Page title={`Record ${i}`} />);
    expect(measured).not.toHaveBeenCalled();
    page.notify();
    expect(measured).toHaveBeenCalled();
  });

  it('on a server: the main action and the button of the menu; hydrated with no error', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = <StrictMode><Page /></StrictMode>;
    const box = document.body.appendChild(document.createElement('div'));
    box.innerHTML = renderToString(view);
    expect(onLine()).toEqual(['More actions, 3', 'pppp']);
    expect(shares()).toEqual([]);
    let root!: Root;
    act(() => void (root = hydrateRoot(box, view)));
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More actions, 1', 'pppp']);
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
    box.remove();
  });

  it('outside a header: a bar with the room it has, and a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    page = stubLineLayout('[role="toolbar"]', 88);
    render(<ObjectPageActions items={four()} />);
    expect(onLine()).toEqual(['aaaa', 'More actions, 2', 'pppp']);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('<ObjectPageActions>'));
  });
});
