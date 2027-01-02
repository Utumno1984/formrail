import { NO_REASONS, withStableIds } from '../../test/helpers/no-reason';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, createRef, Profiler, StrictMode, Suspense, use, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubLineLayout } from '../../test/helpers/line-layout';
import type { AsyncActionStatus } from '../async-action/async-action-status';
import { Button } from '../button/Button';
import { Dialog, DialogContent, DialogTitle } from '../dialog/Dialog';
import { resetDesignWarnings } from '../internal/design-warn';
import { LEAST_ROOM } from '../internal/measured-overflow';
import { setFocusHeir } from '../overlay/use-return-focus';
import { ActionBar, type ActionBarAction, type ActionBarInternalProps, type ActionBarProps } from './ActionBar';

const action = (id: string, rest: Partial<ActionBarAction> = {}): ActionBarAction => ({ id, label: id, onSelect: () => {}, ...rest });
// 10px per letter, no gap: aaaa 40, bbbb 40, cccc 40, More 40.
const three = () => [action('aaaa'), action('bbbb'), action('cccc')];

const Bar = (props: Partial<ActionBarProps>) => <ActionBar aria-label="Tools" actions={three()} labels={{ more: 'More' }} {...props} />;
const onLine = () => [...screen.getByRole('toolbar').querySelectorAll('button')].map((button) => button.textContent);
const inMenu = () => screen.getAllByRole('menuitem').map((item) => item.textContent);
const more = () => screen.getByRole('button', { name: 'More' });
const settled = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 20))));
const close = async () => {
  await userEvent.keyboard('{Escape}');
  await settled();
  expect(screen.queryByRole('menu')).toBeNull();
};

let page: ReturnType<typeof stubLineLayout>;
beforeEach(() => {
  page = stubLineLayout('[role="toolbar"]', 1000);
  resetDesignWarnings();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ActionBar', () => {
  it('a toolbar with a name; with no actions, nothing', () => {
    const { container, rerender } = render(<Bar />);
    expect(screen.getByRole('toolbar', { name: 'Tools' })).toBeTruthy();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
    rerender(<Bar actions={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('what does not fit goes into the menu, the lowest priority first, then the last; the primary last of all', () => {
    const actions = [action('aaaa', { label: 'aaaaaaaa', priority: -1 }), action('bbbb', { emphasis: 'primary', priority: -5 }), action('cccc'), action('dddd')];
    render(<Bar actions={actions} />);
    expect(onLine()).toEqual(['aaaaaaaa', 'cccc', 'dddd', 'bbbb']);
    page.resizeTo(199);
    expect(onLine()).toEqual(['cccc', 'dddd', 'More', 'bbbb']);
    page.resizeTo(159);
    expect(onLine()).toEqual(['cccc', 'More', 'bbbb']);
    page.resizeTo(119);
    expect(onLine()).toEqual(['More', 'bbbb']);
    page.resizeTo(79);
    expect(onLine()).toEqual(['More']);
    page.resizeTo(80);
    expect(onLine()).toEqual(['More', 'bbbb']);
  });

  it('each button counts for its own width, wherever the primary is in the data', () => {
    render(<Bar actions={[action('aaaa', { label: 'aaaaaaaa', emphasis: 'primary' }), action('bbbb'), action('cccc')]} />);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'aaaaaaaa']);
    page.resizeTo(159);
    expect(onLine()).toEqual(['More', 'aaaaaaaa']);
  });

  // Only the List Report asks for it (`ActionBarInternalProps`), on a phone.
  it('together: all the actions on the line, or the primary alone and the menu, or the menu alone', () => {
    const Together = (props: Partial<ActionBarProps>) => <Bar {...props} {...{ together: true }} />;
    const actions = [action('aaaa', { emphasis: 'primary' }), action('bbbb'), action('cccc'), action('dddd', { overflow: 'never' })];
    page.resizeTo(160);
    const { rerender } = render(<Together actions={actions} />);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'dddd', 'aaaa']);
    page.resizeTo(159);
    expect(onLine()).toEqual(['dddd', 'More', 'aaaa']);
    page.resizeTo(119);
    expect(onLine()).toEqual(['dddd', 'More']);
    rerender(<Together actions={three()} />);
    expect(onLine()).toEqual(['More']);
    rerender(<Together actions={[action('aaaa')]} />);
    expect(onLine()).toEqual(['aaaa']);
  });

  it('maxVisible caps the line; `always` and danger are in the menu at every width, `never` is not', async () => {
    const actions = [action('aaaa', { overflow: 'never' }), action('bbbb'), action('cccc', { tone: 'danger' }), action('dddd', { overflow: 'always' }), action('eeee', { tone: 'danger', overflow: 'never' })];
    const { rerender } = render(<Bar actions={actions} />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'eeee', 'More']);
    rerender(<Bar actions={actions} maxVisible={2} />);
    expect(onLine()).toEqual(['aaaa', 'eeee', 'More']);
    page.resizeTo(10);
    expect(onLine()).toEqual(['aaaa', 'eeee', 'More']);
    await userEvent.click(more());
    expect(inMenu()).toEqual(['bbbb', 'dddd', 'cccc']);
    expect([...screen.getByRole('menu').children].map((el) => el.getAttribute('role'))).toEqual(['menuitem', 'menuitem', 'separator', 'menuitem']);
  });

  it('a menu with only destructive actions has no separator', async () => {
    render(<Bar actions={[action('aaaa'), action('cccc', { tone: 'danger' })]} />);
    await userEvent.click(more());
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('a single action never goes into a menu', () => {
    page.resizeTo(10);
    render(<Bar actions={[action('aaaa', { emphasis: 'primary' })]} />);
    expect(onLine()).toEqual(['aaaa']);
  });

  it('calls onSelect once, from the button and from the menu item, by pointer, Enter and Space', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<Bar actions={[action('aaaa', { onSelect }), action('bbbb')]} />);
    await user.click(screen.getByRole('button', { name: 'aaaa' }));
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onSelect).toHaveBeenCalledTimes(3);
    rerender(<Bar actions={[action('aaaa', { onSelect, overflow: 'always' }), action('bbbb')]} />);
    for (const key of ['{Enter}', ' ']) {
      act(() => more().focus());
      await user.keyboard('{Enter}');
      await user.keyboard(key);
    }
    await user.click(more());
    await user.click(screen.getByRole('menuitem'));
    expect(onSelect).toHaveBeenCalledTimes(6);
  });

  it('disabledReason and disabled, on the line and in the menu: nothing runs, the reason is the description', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const actions = [action('aaaa', { onSelect, disabled: true, disabledReason: 'Why' }), action('bbbb', { onSelect, disabled: true }), action('cccc')];
    const { rerender } = render(<Bar actions={actions} />);
    const button = screen.getByRole('button', { name: 'aaaa' });
    expect(button).toHaveAccessibleDescription('Why');
    expect(button).not.toBeDisabled();
    expect(screen.getByRole('button', { name: 'bbbb' })).toBeDisabled();
    await user.click(button);
    await user.click(screen.getByRole('button', { name: 'bbbb' }));
    expect(warn).not.toHaveBeenCalled();
    rerender(<Bar actions={actions} maxVisible={0} />);
    await user.click(more());
    const item = screen.getByRole('menuitem', { name: 'aaaa' });
    expect(item).toHaveAccessibleDescription('Why');
    await user.click(item);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('a reason that comes and goes does not remount the button', () => {
    const { rerender } = render(<Bar actions={[action('aaaa'), action('bbbb')]} />);
    const button = screen.getByRole('button', { name: 'aaaa' });
    button.focus();
    rerender(<Bar actions={[action('aaaa', { disabledReason: 'Why' }), action('bbbb')]} />);
    expect(screen.getByRole('button', { name: 'aaaa' })).toBe(button);
    expect(button).toHaveFocus();
  });

  it('one primary: the one with the highest priority; the others are secondary, with a warning that names them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Bar actions={[action('aaaa', { emphasis: 'primary' }), action('bbbb', { emphasis: 'primary', priority: 1 }), action('cccc', { emphasis: 'primary' })]} />);
    const primary = screen.getAllByRole('button').filter((button) => button.className.includes('bg-rop-primary '));
    expect(primary.map((button) => button.textContent)).toEqual(['bbbb']);
    expect(warn.mock.calls.flat()).toEqual([expect.stringMatching(/^\[formrail\] design: single-primary: .*"aaaa", "cccc"/)]);
  });

  it('two primaries with the same priority: the first given is the primary, and each button counts for its own width', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<Bar actions={[action('aaaa', { emphasis: 'primary' }), action('bbbb'), action('cccc', { label: 'cccccccc', emphasis: 'primary' })]} />);
    expect(onLine()).toEqual(['bbbb', 'cccccccc', 'aaaa']);
    expect(screen.getAllByRole('button').filter((button) => button.className.includes('bg-rop-primary ')).map((button) => button.textContent)).toEqual(['aaaa']);
    page.resizeTo(159);
    expect(onLine()).toEqual(['bbbb', 'More', 'aaaa']);
    page.resizeTo(119);
    expect(onLine()).toEqual(['More', 'aaaa']);
  });

  it('no primary, or one: no warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { rerender } = render(<Bar />);
    rerender(<Bar actions={[action('aaaa', { emphasis: 'primary' }), action('bbbb')]} />);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a missing name is reported, an aria-labelledby is not missing', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(<Bar aria-label=" " aria-labelledby="title" />);
    expect(error).not.toHaveBeenCalled();
    rerender(<Bar aria-label=" " />);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('<ActionBar> needs an accessible name'));
  });

  it('labels.more and moreIcon change the button of the menu', () => {
    const { unmount } = render(<Bar maxVisible={1} labels={undefined} />);
    expect(onLine()).toEqual(['aaaa', 'More actions']);
    unmount();
    render(<Bar maxVisible={1} labels={{ more: 'Actions' }} moreIcon={<svg data-testid="bolt" />} />);
    expect(screen.getByRole('button', { name: 'Actions' }).contains(screen.getByTestId('bolt'))).toBe(true);
  });

  it('forwards the ref, className wins, and no prop of its own reaches the page', () => {
    const ref = createRef<HTMLDivElement>();
    render(<ActionBar aria-label="Tools" actions={three()} ref={ref} maxVisible={2} labels={{ more: 'x' }} moreIcon={<svg />} className="gap-4" id="bar" />);
    expect(ref.current).toBe(screen.getByRole('toolbar'));
    expect(ref.current!.className).toContain('gap-4');
    expect(ref.current!.className).not.toContain('gap-2');
    expect(ref.current!.getAttributeNames().sort()).toEqual(['aria-label', 'class', 'id', 'role']);
  });
});

describe('ActionBar: measuring', () => {
  it('shows the split at once, in StrictMode too', () => {
    page.resizeTo(100);
    render(
      <StrictMode>
        <Bar />
      </StrictMode>,
    );
    expect(onLine()).toEqual(['aaaa', 'More']);
  });

  it('a width of 0 is a width: everything goes into the menu', () => {
    render(<Bar />);
    page.resizeTo(0);
    expect(onLine()).toEqual(['More']);
  });

  it('a resize that changes nothing renders nothing, nor does an array that is new at every render', () => {
    const onRender = vi.fn();
    const view = () => (
      <Profiler id="bar" onRender={onRender}>
        <Bar />
      </Profiler>
    );
    const { rerender } = render(view());
    onRender.mockClear();
    page.notify();
    page.resizeTo(900);
    expect(onRender).not.toHaveBeenCalled();
    rerender(view());
    expect(onRender).toHaveBeenCalledTimes(1);
    page.resizeTo(100);
    expect(onLine()).toEqual(['aaaa', 'More']);
  });

  it('a container that gets wider when the split makes the line shorter settles, and does not go back and forth', () => {
    const onRender = vi.fn();
    // 110px for the three actions, not enough; 130px once one is in the menu, as if all three could come back.
    page.layout.room = (bar) => (bar.querySelector('[data-rop-overflow-more]') && bar.children.length < 4 ? 130 : 110);
    render(
      <Profiler id="bar" onRender={onRender}>
        <Bar />
      </Profiler>,
    );
    expect(onLine()).toEqual(['aaaa', 'More']);
    onRender.mockClear();
    page.notify();
    expect(onRender).not.toHaveBeenCalled();
  });

  it('measures again when a label changes, when an action is added, and when the font arrives', () => {
    page.resizeTo(120);
    const { rerender } = render(<Bar />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
    rerender(<Bar actions={[...three().slice(0, 2), action('cccc', { label: 'ccccccc' })]} />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More']);
    rerender(<Bar />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
    rerender(<Bar actions={[...three(), action('dddd')]} />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More']);
    rerender(<Bar />);
    page.layout.letter = 11;
    page.notify();
    expect(onLine()).toEqual(['aaaa', 'More']);
    page.layout.letter = 10;
    page.notify();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
  });

  // Only the List Report asks for it (`ActionBarInternalProps`).
  it('leastRef: told the least room before the line is split, and again when a text changes', () => {
    const leastRef = createRef<HTMLDivElement>();
    const Told = (props: Partial<ActionBarProps>) => (
      <div ref={leastRef}>
        <Bar {...props} {...{ leastRef }} />
      </div>
    );
    const least = () => leastRef.current!.style.getPropertyValue(LEAST_ROOM);
    // The room follows it, as in the selection bar.
    page.layout.room = () => Math.max(10, parseFloat(least()) || 0);
    const actions = [action('aaaa', { overflow: 'never' }), action('bbbb')];
    const { rerender } = render(<Told actions={actions} labels={{ more: 'Mo' }} />);
    expect(least()).toBe('60px');
    expect(onLine()).toEqual(['aaaa', 'Mo']);
    rerender(<Told actions={actions} labels={{ more: 'More actions' }} />);
    // The two actions take less than one and that button: they stay.
    expect(least()).toBe('80px');
    expect(onLine()).toEqual(['aaaa', 'bbbb']);
  });

  it('on a server: the primary and the button of the menu, so nothing comes and goes', () => {
    const html = renderToString(<Bar actions={[action('aaaa'), action('bbbb', { emphasis: 'primary' }), action('cccc', { overflow: 'never' })]} />);
    const box = document.createElement('div');
    box.innerHTML = html;
    expect([...box.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['cccc', 'More', 'bbbb']);
    for (const emphasis of ['primary', 'secondary'] as const) {
      const one = renderToString(<Bar actions={[action('aaaa', { emphasis })]} />);
      expect(one).toContain('aaaa');
      expect(one).not.toContain('More');
    }
  });
});

describe('ActionBar: focus', () => {
  it('on a server there is no focus to look at', () => {
    vi.stubGlobal('document', undefined);
    expect(renderToString(<Bar />)).toContain('More');
  });

  const tabStops = () => [...screen.getByRole('toolbar').querySelectorAll('[tabindex="0"]')].map((el) => el.textContent);
  const key = (name: string, init = {}) => fireEvent.keyDown(document.activeElement!, { key: name, ...init });

  it('the primary is the last stop, after the button of the menu: the keys follow what the eye sees', () => {
    const actions = [action('aaaa', { emphasis: 'primary' }), action('bbbb'), action('cccc')];
    render(<Bar actions={actions} maxVisible={1} />);
    expect(onLine()).toEqual(['More', 'aaaa']);
    expect(tabStops()).toEqual(['More']);
    screen.getByRole('button', { name: 'More' }).focus();
    key('ArrowRight');
    expect(document.activeElement).toHaveTextContent('aaaa');
    key('Home');
    expect(document.activeElement).toHaveTextContent('More');
    key('End');
    expect(document.activeElement).toHaveTextContent('aaaa');
  });

  it('one Tab stop, where the focus was last; a disabled button is not one', () => {
    render(<Bar actions={[action('aaaa', { disabled: true }), action('bbbb'), action('cccc')]} maxVisible={2} />);
    expect(tabStops()).toEqual(['bbbb']);
    act(() => screen.getByRole('button', { name: 'bbbb' }).focus());
    key('ArrowRight');
    expect(more()).toHaveFocus();
    expect(tabStops()).toEqual(['More']);
    page.resizeTo(10);
    expect(tabStops()).toEqual(['More']);
  });

  it('a button that is disabled with a reason is a Tab stop: the keyboard reaches the reason', () => {
    render(<Bar actions={[action('aaaa', { disabled: true, disabledReason: 'Not now' }), action('bbbb')]} />);
    expect(screen.getByRole('button', { name: 'aaaa' })).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'bbbb' })).toHaveAttribute('tabindex', '-1');
  });

  it('a Tab stop that leaves the line hands over to the first button', () => {
    render(<Bar />);
    act(() => screen.getByRole('button', { name: 'cccc' }).focus());
    act(() => (document.activeElement as HTMLElement).blur());
    expect(tabStops()).toEqual(['cccc']);
    page.resizeTo(100);
    expect(tabStops()).toEqual(['aaaa']);
  });

  it('arrows wrap, Home and End go to the ends, a key with a modifier is left alone, RTL mirrors the arrows', () => {
    render(<Bar />);
    const [a, b, c] = screen.getAllByRole('button') as [HTMLElement, HTMLElement, HTMLElement];
    act(() => a.focus());
    key('ArrowLeft');
    expect(c).toHaveFocus();
    key('ArrowRight');
    expect(a).toHaveFocus();
    key('End');
    expect(c).toHaveFocus();
    key('Home');
    expect(a).toHaveFocus();
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) key('ArrowRight', { [modifier]: true });
    key('ArrowDown');
    expect(a).toHaveFocus();
    screen.getByRole('toolbar').style.direction = 'rtl';
    key('ArrowLeft');
    expect(b).toHaveFocus();
    key('ArrowRight');
    expect(a).toHaveFocus();
  });

  it("a key the consumer handles, and the keys pressed in the menu, do not move the focus of the bar", async () => {
    const { rerender } = render(<Bar onKeyDown={(event) => event.preventDefault()} />);
    const a = screen.getByRole('button', { name: 'aaaa' });
    act(() => a.focus());
    key('End');
    expect(a).toHaveFocus();
    rerender(<Bar maxVisible={1} />);
    await userEvent.click(more());
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    key('ArrowRight');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
  });

  it('a focused button that goes into the menu gives the focus to the button of the menu, and no other does', () => {
    render(<Bar />);
    act(() => screen.getByRole('button', { name: 'aaaa' }).focus());
    page.resizeTo(100);
    expect(screen.getByRole('button', { name: 'aaaa' })).toHaveFocus();
    page.resizeTo(1000);
    act(() => screen.getByRole('button', { name: 'cccc' }).focus());
    page.resizeTo(100);
    expect(more()).toHaveFocus();
  });

  it('the button of the menu that goes away gives the focus to the last button; while it stays, it keeps it', () => {
    page.resizeTo(10);
    render(<Bar actions={[...three(), action('dddd', { disabled: true })]} />);
    act(() => more().focus());
    page.resizeTo(100);
    expect(more()).toHaveFocus();
    page.resizeTo(1000);
    expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
  });

  it('the button of the menu that goes away never gives the focus to the primary, which is the last one', () => {
    page.resizeTo(10);
    render(<Bar actions={[action('pppp', { emphasis: 'primary' }), ...three()]} />);
    act(() => more().focus());
    page.resizeTo(1000);
    expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
  });

  it('with nothing but the primary to take it, the focus of the button of the menu stays on the bar', () => {
    page.resizeTo(10);
    render(<Bar actions={[action('aaaa', { disabled: true }), action('pppp', { emphasis: 'primary' })]} />);
    act(() => more().focus());
    page.resizeTo(1000);
    const bar = screen.getByRole('toolbar');
    expect(bar).toHaveFocus();
    // Still there: Firefox does not focus an element that loses it while the focus moves (it says so from the one it leaves).
    fireEvent.focusOut(screen.getByRole('button', { name: 'pppp' }), { relatedTarget: bar });
    expect(bar).toHaveAttribute('tabindex', '-1');
    const removed = vi.spyOn(bar, 'removeEventListener');
    key('ArrowRight');
    expect(screen.getByRole('button', { name: 'pppp' })).toHaveFocus();
    expect(bar).not.toHaveAttribute('tabindex');
    expect(removed).toHaveBeenCalledWith('focusout', expect.any(Function));
  });

  describe('another primary', () => {
    const button = (name: string) => screen.getByRole('button', { name });
    const before = [action('pppp', { emphasis: 'primary' }), action('aaaa'), action('bbbb')];
    const after = [action('pppp'), action('aaaa'), action('bbbb'), action('ssss', { emphasis: 'primary' })];

    describe.each([['', false], [' (StrictMode)', true]])('the focused action gets to the other side of the menu%s', (_, reactStrictMode) => {
      it.each([
        ['the primary is no longer the primary', 'pppp', after, ['pppp', 'aaaa', 'bbbb', 'ssss']],
        ['another action becomes the primary', 'aaaa', [action('pppp'), action('aaaa', { emphasis: 'primary' }), action('bbbb')], ['pppp', 'bbbb', 'aaaa']],
      ])('its button on the line has the focus, and the page does not scroll; %s', (_, name, next, line) => {
        const { rerender } = render(<Bar actions={before} />, { reactStrictMode });
        act(() => button(name).focus());
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');
        rerender(<Bar actions={next} />);
        expect(onLine()).toEqual(line);
        expect(button(name)).toHaveFocus();
        expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
      });

      it('it goes into the menu: the focus goes to the button of the menu', () => {
        const { rerender } = render(<Bar actions={before} />, { reactStrictMode });
        act(() => button('pppp').focus());
        page.layout.room = 60;
        rerender(<Bar actions={after} />);
        expect(onLine()).toEqual(['More']);
        expect(more()).toHaveFocus();
      });
    });

    it('a button focused by the same handler that changes the actions counts', () => {
      const { rerender } = render(<Bar actions={before} />);
      act(() => {
        button('pppp').focus();
        rerender(<Bar actions={after} />);
      });
      expect(button('pppp')).toHaveFocus();
    });

    it('the buttons of the other actions, and the one of the menu, are neither moved nor mounted again', () => {
      const { rerender } = render(<Bar actions={before} maxVisible={2} />);
      expect(onLine()).toEqual(['aaaa', 'More', 'pppp']);
      const [a, trigger] = [button('aaaa'), more()];
      act(() => a.focus());
      const lost = vi.fn();
      a.addEventListener('focusout', lost);
      const observer = new MutationObserver(() => {});
      observer.observe(screen.getByRole('toolbar'), { childList: true });
      rerender(<Bar actions={after} maxVisible={3} />);
      const touched = observer.takeRecords().flatMap(({ addedNodes, removedNodes }) => [...addedNodes, ...removedNodes]);
      observer.disconnect();
      expect(onLine()).toEqual(['pppp', 'aaaa', 'More', 'ssss']);
      expect(touched).not.toContain(a);
      expect(touched).not.toContain(trigger);
      expect([button('aaaa'), more()]).toEqual([a, trigger]);
      expect(lost).not.toHaveBeenCalled();
      expect(a).toHaveFocus();
    });

    it.each([
      ['it goes into the menu: the focus goes to the button of the menu', 60, ['More'], 'More'],
      ['it stays on the line: it is still where the keyboard is', 1000, ['pppp', 'aaaa', 'bbbb', 'ssss'], 'aaaa'],
    ])('the focused button is disabled by the same change; %s', (_, room, line, focused) => {
      const { rerender } = render(<Bar actions={before} />);
      act(() => button('aaaa').focus());
      page.layout.room = room;
      rerender(<Bar actions={after.map((each) => (each.id === 'aaaa' ? { ...each, disabled: true } : each))} />);
      expect(onLine()).toEqual(line);
      expect(button(focused)).toHaveFocus();
    });

    it.each([['', false], [', and it is disabled while the dialog is open', true]])('a dialog opened by the same change gives the focus back to the button that opened it%s', async (_, disabled) => {
      const Page = () => {
        const [open, setOpen] = useState(false);
        const edit = action('aaaa', { onSelect: () => setOpen(true), disabled: open && disabled });
        return (
          <>
            <Bar actions={open ? [action('pppp'), edit, action('bbbb'), action('ssss', { emphasis: 'primary' })] : [action('pppp', { emphasis: 'primary' }), edit, action('bbbb')]} />
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogContent>
                <DialogTitle>Edit</DialogTitle>
              </DialogContent>
            </Dialog>
          </>
        );
      };
      render(<Page />);
      act(() => button('aaaa').focus());
      await userEvent.keyboard('{Enter}');
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(button('aaaa')).toHaveFocus());
    });

    describe('the bar takes no focus it did not have', () => {
      // A browser sends no event when a button loses the focus because it is disabled or hidden.
      const loseSilently = (name: string) => {
        window.addEventListener('focusout', (event) => event.stopImmediatePropagation(), { capture: true, once: true });
        act(() => button(name).blur());
        expect(document.body).toHaveFocus();
      };

      it('lost before the change', () => {
        const { rerender } = render(<Bar actions={before} />);
        act(() => button('pppp').focus());
        act(() => button('pppp').blur());
        rerender(<Bar actions={after} />);
        expect(document.body).toHaveFocus();
      });

      it('dropped after the bar is rendered and before the page changes', () => {
        const Drop = () => {
          button('pppp').blur();
          return null;
        };
        const view = (changed: boolean) => (
          <>
            <Bar actions={changed ? after : before} />
            {changed ? <Drop /> : null}
          </>
        );
        const { rerender } = render(view(false));
        act(() => button('pppp').focus());
        rerender(view(true));
        expect(document.body).toHaveFocus();
      });

      it('dropped by the same change from a button that is still there', () => {
        const view = (changed: boolean) => (
          <>
            {changed ? <i ref={() => button('aaaa').blur()} /> : null}
            <Bar actions={changed ? after : before} />
          </>
        );
        const { rerender } = render(view(false));
        act(() => button('aaaa').focus());
        rerender(view(true));
        expect(document.body).toHaveFocus();
      });

      it('lost before the change with no event', () => {
        const { rerender } = render(<Bar actions={before} />);
        act(() => button('pppp').focus());
        loseSilently('pppp');
        rerender(<Bar actions={after} />);
        expect(document.body).toHaveFocus();
      });

      it('lost with no event before the bar is hidden and shown again, with the same buttons', () => {
        const bar = <Bar actions={before} />;
        const view = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{bar}</Activity>;
        const { rerender } = render(view('visible'));
        act(() => button('pppp').focus());
        loseSilently('pppp');
        rerender(view('hidden'));
        rerender(view('visible'));
        expect(document.body).toHaveFocus();
      });

      it('put elsewhere by the same change', () => {
        const view = (changed: boolean) => (
          <>
            {changed ? <input ref={(input) => input?.focus()} aria-label="Name" /> : null}
            <Bar actions={changed ? after : before} />
          </>
        );
        const { rerender } = render(view(false));
        act(() => button('pppp').focus());
        rerender(view(true));
        expect(screen.getByRole('textbox')).toHaveFocus();
      });

      it('of a button outside the bar that goes away', () => {
        const view = (changed: boolean) => (
          <>
            {changed ? null : <button>outside</button>}
            <Bar actions={changed ? after : before} />
          </>
        );
        const { rerender } = render(view(false));
        act(() => button('pppp').focus());
        act(() => button('outside').focus());
        rerender(view(true));
        expect(document.body).toHaveFocus();
      });
    });
  });

  it('an action may have any id, the one of the button of the menu included', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Bar actions={[action('more'), action('bbbb'), action('cccc')]} maxVisible={1} />);
    expect(onLine()).toEqual(['more', 'More']);
    expect(error).not.toHaveBeenCalled();
  });

  it('a focused menu item keeps the focus when the line gets wider; closed, the focus goes to the line when nothing is left in the menu', async () => {
    page.resizeTo(10);
    render(<Bar />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    page.resizeTo(100);
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    page.resizeTo(1000);
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    expect(onLine()).toEqual(['More']);
    await close();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
    expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
  });

  it('with no room, the primary is in the menu too; focused there, it does not take the focus to the line', async () => {
    page.resizeTo(0);
    render(<Bar actions={[action('pppp', { emphasis: 'primary' }), ...three()]} />);
    expect(onLine()).toEqual(['More']);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{End}');
    page.resizeTo(1000);
    expect(screen.getByRole('menuitem', { name: 'pppp' })).toHaveFocus();
    await close();
    expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
  });

  // On a phone the menu is a panel, whose focus trap takes back a focus that moves out of it while it is there.
  describe.each([['menu', true], ['panel', false]])('nothing is left for the menu while it is open (%s)', (_, wide) => {
    beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} })));
    const open = async (keys = '') => {
      act(() => more().focus());
      await userEvent.keyboard(`{Enter}${keys}`);
      expect(screen.getByRole('menu').contains(document.activeElement)).toBe(true);
    };

    it('the bar gets wider: the focus stays, then goes to the line', async () => {
      page.resizeTo(10);
      render(<Bar />);
      await open('{ArrowDown}');
      page.resizeTo(1000);
      await settled();
      expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
      await close();
      expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
    });

    it('fewer actions, the focused one gone: the focus goes to the one that is left', async () => {
      page.resizeTo(10);
      const { rerender } = render(<Bar actions={three().slice(0, 2)} />);
      await open('{ArrowDown}');
      rerender(<Bar actions={three().slice(0, 1)} />);
      await settled();
      expect(screen.getByRole('menu').contains(document.activeElement)).toBe(true);
      await close();
      expect(screen.getByRole('button', { name: 'aaaa' })).toHaveFocus();
    });

    it('fewer actions, only the primary left: the focus stays on the bar', async () => {
      page.resizeTo(10);
      const primary = action('pppp', { emphasis: 'primary' });
      const { rerender } = render(<Bar actions={[action('aaaa'), primary]} />);
      await open();
      rerender(<Bar actions={[primary]} />);
      await settled();
      expect(screen.getByRole('menu').contains(document.activeElement)).toBe(true);
      await close();
      expect(screen.getByRole('toolbar')).toHaveFocus();
    });
  });

  // The focus that was given back is not given again: not when hidden content is shown again, which runs the layout
  // effects again with no new measure, and not at a later measure.
  describe.each([['only focused', false], ['open', true]])('the focus given back after the menu is gone, once (menu %s)', (_, opened) => {
    const pending = new Promise<never>(() => {});
    const Suspend = ({ when }: { when: boolean }): ReactNode => {
      if (when) use(pending);
      return null;
    };
    const widenAndBlur = async () => {
      act(() => more().focus());
      if (opened) await userEvent.keyboard('{Enter}');
      page.resizeTo(1000);
      if (opened) await close();
      await settled();
      expect(onLine()).toContain((document.activeElement as HTMLElement).textContent);
      act(() => (document.activeElement as HTMLElement).blur());
    };

    it.each(['Suspense', 'Activity'])('the bar hidden and shown again by <%s>: the focus stays on nothing', async (by) => {
      page.resizeTo(10);
      const Hideable = ({ hidden }: { hidden: boolean }) =>
        by === 'Activity' ? (
          <Activity mode={hidden ? 'hidden' : 'visible'}>
            <Bar />
          </Activity>
        ) : (
          <Suspense fallback="Loading">
            <Bar />
            <Suspend when={hidden} />
          </Suspense>
        );
      const { rerender } = render(<Hideable hidden={false} />);
      await widenAndBlur();
      await act(async () => rerender(<Hideable hidden />));
      await act(async () => rerender(<Hideable hidden={false} />));
      expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
      expect(document.body).toHaveFocus();
    });

    it('the line measured again: the focus stays on nothing', async () => {
      page.resizeTo(10);
      render(<Bar />);
      await widenAndBlur();
      page.resizeTo(100);
      page.resizeTo(1000);
      expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
      expect(document.body).toHaveFocus();
    });
  });

  it('the menu goes away because of a change that also moves the focus: it stays where the change put it', async () => {
    page.resizeTo(10);
    const Page = ({ count, hidden = false }: { count: number; hidden?: boolean }) => {
      const field = useRef<HTMLInputElement>(null);
      useLayoutEffect(() => {
        if (count === 1) field.current!.focus();
      }, [count]);
      return (
        <>
          <input ref={field} aria-label="Other" />
          <Activity mode={hidden ? 'hidden' : 'visible'}>
            <Bar actions={three().slice(0, count)} />
          </Activity>
        </>
      );
    };
    const { rerender } = render(<Page count={2} />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}');
    rerender(<Page count={1} />);
    await settled();
    expect(onLine()).toEqual(['aaaa']);
    expect(screen.getByRole('textbox')).toHaveFocus();
    // Nor later: the move nobody needed is not kept for when the bar is shown again.
    act(() => screen.getByRole('textbox').blur());
    await act(async () => rerender(<Page count={1} hidden />));
    await act(async () => rerender(<Page count={1} />));
    expect(document.body).toHaveFocus();
  });

  // The page answers a change with a second one from a layout effect: two measures with no commit between them.
  it('two changes in a row while the menu is open: the focus stays, then goes to the button of the menu', async () => {
    page.resizeTo(10);
    const Page = ({ wide }: { wide: boolean }) => {
      const [kept, setKept] = useState(false);
      useLayoutEffect(() => {
        if (wide) setKept(true);
      }, [wide]);
      const actions = three();
      if (kept) actions[2] = action('cccc', { overflow: 'always' });
      return <Bar actions={actions} maxVisible={wide ? undefined : 0} />;
    };
    page.layout.room = 1000;
    const { rerender } = render(<Page wide={false} />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    rerender(<Page wide />);
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    await close();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More']);
    expect(more()).toHaveFocus();
  });

  it.each([['menu', true], ['panel', false]])('the focused action gone with a second change: the focus goes to one that is left (%s)', async (_, wide) => {
    vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
    page.resizeTo(10);
    const Page = ({ grown }: { grown: boolean }) => {
      const [cut, setCut] = useState(false);
      useLayoutEffect(() => {
        if (grown) setCut(true);
      }, [grown]);
      return <Bar actions={three().filter(({ id }) => !cut || id !== 'bbbb')} maxVisible={grown ? undefined : 0} />;
    };
    page.layout.room = 1000;
    const { rerender } = render(<Page grown={false} />);
    act(() => more().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    rerender(<Page grown />);
    await settled();
    expect(screen.getByRole('menu').contains(document.activeElement)).toBe(true);
    await close();
    expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
  });

  it.each(['bbbb', 'cccc'])('%s back into the menu with a second change: the focus goes to the button of the menu', async (back) => {
    page.resizeTo(10);
    const Page = ({ grown }: { grown: boolean }) => {
      const [kept, setKept] = useState(false);
      useLayoutEffect(() => {
        if (grown) setKept(true);
      }, [grown]);
      const actions = three().map((item) => (kept && item.id === back ? { ...item, overflow: 'always' as const } : item));
      return <Bar actions={actions} maxVisible={grown ? undefined : 0} />;
    };
    page.layout.room = 1000;
    const { rerender } = render(<Page grown={false} />);
    act(() => more().focus());
    await userEvent.keyboard(back === 'bbbb' ? '{Enter}{ArrowDown}' : '{Enter}{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: back })).toHaveFocus();
    rerender(<Page grown />);
    expect(screen.getByRole('menuitem', { name: back })).toHaveFocus();
    await close();
    expect(more()).toHaveFocus();
  });

  it('a focus the page takes off the button of the menu, while the menu stays, is not given back', () => {
    const Page = ({ kept }: { kept: boolean }) => {
      useLayoutEffect(() => {
        if (kept) (document.activeElement as HTMLElement).blur();
      }, [kept]);
      return <Bar actions={kept ? [action('aaaa', { overflow: 'always' }), ...three().slice(1)] : three()} />;
    };
    const { rerender } = render(<Page kept={false} />);
    act(() => screen.getByRole('button', { name: 'aaaa' }).focus());
    rerender(<Page kept />);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'More']);
    expect(document.body).toHaveFocus();
  });

  // The second change also takes away what the focus was to go to, and takes the focus off the button of the menu.
  it.each([
    ['is gone', []],
    ['is disabled', [action('cccc', { disabled: true })]],
  ])('a focus that was to be given back to an action that %s is given to nothing', async (_, third) => {
    page.resizeTo(10);
    const Page = ({ wide }: { wide: boolean }) => {
      const [changed, setChanged] = useState(false);
      useLayoutEffect(() => {
        if (!wide) return;
        (document.activeElement as HTMLElement).blur();
        setChanged(true);
      }, [wide]);
      return <Bar actions={changed ? [...three().slice(0, 2), ...third] : three()} maxVisible={wide ? undefined : 0} />;
    };
    page.layout.room = 1000;
    const { rerender } = render(<Page wide={false} />);
    act(() => more().focus());
    rerender(<Page wide />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', ...third.map(() => 'cccc')]);
    expect(document.body).toHaveFocus();
  });

  it('with the menu closed, a focus that is nowhere stays there', () => {
    page.resizeTo(10);
    const { rerender } = render(<Bar />);
    expect(document.body).toHaveFocus();
    page.resizeTo(1000);
    page.resizeTo(10);
    rerender(<Bar actions={three().slice(0, 1)} />);
    expect(document.body).toHaveFocus();
  });

  it('a resize does not take a focus that is elsewhere', () => {
    render(
      <>
        <input aria-label="Other" />
        <Bar />
      </>,
    );
    const other = screen.getByRole('textbox');
    act(() => other.focus());
    page.resizeTo(10);
    page.resizeTo(1000);
    expect(other).toHaveFocus();
  });
});

// The split is held, by `id`, from the opening of the menu until the focus is back from it.
describe.each([['menu', true], ['panel', false]])('ActionBar: what changes while the menu is open (%s)', (_, wide) => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} })));
  const open = async (keys = '') => {
    act(() => more().focus());
    await userEvent.keyboard(`{Enter}${keys}`);
  };
  const item = (name: string) => screen.getByRole('menuitem', { name });
  const items = () => inMenu().filter(Boolean);
  const inside = () => screen.getByRole('menu').contains(document.activeElement);
  const five = () => ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee'].map((id) => action(id));
  const primary = (id: string) => action(id, { emphasis: 'primary' });
  const drawnAsPrimary = () => [...screen.getByRole('toolbar', { hidden: true }).querySelectorAll('button.bg-rop-primary')].map((el) => el.textContent);
  /** The buttons of the line, also behind a panel. */
  const line = () => [...screen.getByRole('toolbar', { hidden: true }).querySelectorAll('button')].map((el) => el.textContent);

  it.each([['', false], [' (StrictMode)', true]])('actions added, taken away and renamed, at the first opening and at the second%s', async (_mode, reactStrictMode) => {
    page.resizeTo(120);
    const { rerender } = render(<Bar actions={five()} />, { reactStrictMode });
    for (let opening = 0; opening < 2; opening += 1) {
      expect(line()).toEqual(['aaaa', 'bbbb', 'More']);
      await open('{ArrowDown}');
      const focused = item('dddd');
      expect(focused).toHaveFocus();
      const steps: [ActionBarAction[], string[], string[]][] = [
        [[action('xxxx'), ...five()], ['aaaa', 'bbbb', 'More'], ['xxxx', 'cccc', 'dddd', 'eeee']],
        [five().slice(1), ['bbbb', 'More'], ['cccc', 'dddd', 'eeee']],
        [five().slice(3), ['More'], ['dddd', 'eeee']],
        [five().map((a) => ({ ...a, label: `${a.id}!` })), ['aaaa!', 'bbbb!', 'More'], ['cccc!', 'dddd!', 'eeee!']],
        [five().reverse(), ['bbbb', 'aaaa', 'More'], ['eeee', 'dddd', 'cccc']],
      ];
      for (const [actions, expected, menu] of steps) {
        rerender(<Bar actions={actions} />);
        await settled();
        expect(line()).toEqual(expected);
        expect(items()).toEqual(menu);
        expect(focused).toHaveFocus();
      }
      await close();
      expect(line()).toEqual(['eeee', 'dddd', 'More']);
      expect(more()).toHaveFocus();
      rerender(<Bar actions={five()} />);
    }
  });

  it.each([
    ['an action of the line', ['aaaa', 'bbbb', 'More'], 'aaaa', undefined, ['bbbb', 'More', 'aaaa']],
    ['an action of the menu', ['aaaa', 'bbbb', 'More'], 'dddd', undefined, ['aaaa', 'More', 'dddd']],
    ['another one than the primary', ['aaaa', 'More', 'eeee'], 'aaaa', 'eeee', ['bbbb', 'More', 'aaaa']],
    ['none any more', ['aaaa', 'More', 'eeee'], undefined, 'eeee', ['aaaa', 'bbbb', 'More']],
  ])('the primary becomes %s: nothing moves until the menu is closed', async (_case, before, next, first, after) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    page.resizeTo(120);
    const having = (id?: string) => five().map((a) => (a.id === id ? primary(id) : a));
    const { rerender } = render(<Bar actions={having(first)} />);
    await open('{ArrowDown}');
    const focused = document.activeElement;
    rerender(<Bar actions={having(next)} />);
    await settled();
    expect(line()).toEqual(before);
    expect(focused).toHaveFocus();
    // Drawn as what it is, where it is.
    expect(drawnAsPrimary()).toEqual(before.filter((name) => name === next));
    await close();
    expect(line()).toEqual(after);
    expect(more()).toHaveFocus();
    expect(warn).not.toHaveBeenCalled();
  });

  it('the focused item goes away: the focus stays in the menu, and nothing runs', async () => {
    const onSelect = vi.fn();
    const all = five().map((a) => ({ ...a, onSelect }));
    page.resizeTo(120);
    const { rerender } = render(<Bar actions={all} />);
    await open('{ArrowDown}');
    rerender(<Bar actions={all.filter(({ id }) => id !== 'dddd')} />);
    expect(inside()).toBe(true);
    await settled();
    expect(inside()).toBe(true);
    // Once more, from the item that has it now.
    await userEvent.keyboard('{Home}{ArrowDown}');
    expect(item('eeee')).toHaveFocus();
    rerender(<Bar actions={all.slice(0, 4)} />);
    expect(inside()).toBe(true);
    await close();
    expect(more()).toHaveFocus();
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('every item goes away: the menu closes and the focus goes to the line; a new one gets a closed menu', async () => {
    page.resizeTo(120);
    const { rerender } = render(<Bar actions={five()} />);
    await open();
    rerender(<Bar actions={five().slice(0, 2)} />);
    await settled();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onLine()).toEqual(['aaaa', 'bbbb']);
    expect(screen.getByRole('button', { name: 'bbbb' })).toHaveFocus();
    rerender(<Bar actions={five()} />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More']);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the bar gets narrower: the line is kept, cut at the end of the bar, and split again when the menu closes', async () => {
    page.resizeTo(120);
    render(<Bar actions={five()} />);
    expect(screen.getByRole('toolbar')).not.toHaveClass('overflow-x-clip');
    await open();
    page.resizeTo(10);
    expect(line()).toEqual(['aaaa', 'bbbb', 'More']);
    expect(item('cccc')).toHaveFocus();
    expect(screen.getByRole('toolbar', { hidden: true })).toHaveClass('overflow-x-clip');
    await close();
    expect(onLine()).toEqual(['More']);
    expect(more()).toHaveFocus();
    expect(screen.getByRole('toolbar')).not.toHaveClass('overflow-x-clip');
  });

  it('opened again before the focus is back: the line is still the one of the first opening', async () => {
    page.resizeTo(120);
    render(<Bar actions={five()} />);
    await open();
    page.resizeTo(1000);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'More', hidden: true }), { key: 'ArrowUp' });
    await settled();
    expect(line()).toEqual(['aaaa', 'bbbb', 'More']);
    expect(inside()).toBe(true);
    await close();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee']);
    expect(screen.getByRole('button', { name: 'eeee' })).toHaveFocus();
  });

  it.each<[string, boolean, string, number, boolean?]>([
    ['the button of the menu is gone: the focus goes to the bar', false, 'aaaa', 1000],
    // As the selection bar of the List Report does.
    ['the bar is gone: the focus goes where the part of the page around it says', true, 'Heir', 1000],
    // The search went round for ever when the bar answered with this same button.
    ['the bar is gone with the button of the menu, its Tab stop: the same', true, 'Heir', 120],
    ['the bar is gone, opened from the line: the same', true, 'Heir', 120, true],
  ])('a dialog opened from the menu, closed when %s', async (_case, barGoes, to, room, fromLine = false) => {
    page.resizeTo(120);
    const Page = ({ gone = false }) => {
      const [asks, setAsks] = useState(false);
      return (
        <>
          <button>Heir</button>
          {gone ? null : (
            <div ref={(el) => void (el && setFocusHeir(el, () => [screen.getByText('Heir')]))}>
              <Bar actions={five().map((a) => ({ ...a, onSelect: () => setAsks(true) }))} />
            </div>
          )}
          <Dialog open={asks} onOpenChange={setAsks}>
            <DialogContent aria-describedby={undefined}>
              <DialogTitle>Sure?</DialogTitle>
            </DialogContent>
          </Dialog>
        </>
      );
    };
    const { rerender } = render(<Page />);
    if (fromLine) act(() => screen.getByRole('button', { name: 'aaaa' }).focus());
    else await open();
    page.resizeTo(room);
    await userEvent.keyboard('{Enter}');
    await settled();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    rerender(<Page gone={barGoes} />);
    await userEvent.keyboard('{Escape}');
    await settled();
    if (!barGoes) expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee']);
    expect(screen.getByRole('button', { name: to })).toHaveFocus();
  });

  const PageWithDialog = ({ actions, children }: { actions: ActionBarAction[]; children?: ReactNode }) => {
    const [asks, setAsks] = useState(false);
    return (
      <>
        <Bar actions={actions.map((a) => ({ ...a, onSelect: () => (a.onSelect(), setAsks(true)) }))} />
        {children}
        <Dialog open={asks} onOpenChange={setAsks}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Sure?</DialogTitle>
          </DialogContent>
        </Dialog>
      </>
    );
  };
  it.each([
    ['only the primary is left: the bar has it, then the primary with an arrow key', [primary('pppp')]],
    ['only a disabled action is left, with the primary', [action('aaaa', { disabled: true }), primary('pppp')]],
    ['only disabled actions are left: the bar has it', [action('aaaa', { disabled: true }), action('pppp', { disabled: true })]],
  ])('a dialog opened from the menu, closed when %s', async (_case, left) => {
    page.resizeTo(80);
    const { rerender } = render(<PageWithDialog actions={[...five(), primary('pppp')]} />);
    expect(line()).toEqual(['More', 'pppp']);
    await open('{Enter}');
    await settled();
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
    rerender(<PageWithDialog actions={left} />);
    await userEvent.keyboard('{Escape}');
    await settled();
    const bar = screen.getByRole('toolbar');
    expect(bar).toHaveFocus();
    expect(bar).toHaveAttribute('tabindex', '-1');
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).toBeNull();
    if (left.every(({ disabled }) => disabled)) return;
    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'pppp' })).toHaveFocus();
    expect(bar).not.toHaveAttribute('tabindex');
  });

  it('a dialog opened from a menu opened by a press, with the primary as the Tab stop, closed when everything fits: the focus goes to another action', async () => {
    page.resizeTo(80);
    render(<PageWithDialog actions={[...five(), primary('pppp')]} />);
    act(() => screen.getByRole('button', { name: 'pppp' }).focus());
    await userEvent.click(more());
    await userEvent.click(item('bbbb'));
    await settled();
    page.resizeTo(1000);
    await userEvent.keyboard('{Escape}');
    await settled();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'pppp']);
    expect(screen.getByRole('button', { name: 'eeee' })).toHaveFocus();
  });

  it.each<[string, string, string, string[], () => ActionBarAction[]]>([
    ['the action is in the menu', 'bbbb', 'More', ['aaaa', 'More'], five],
    ['the action took itself away', 'bbbb', 'More', ['aaaa', 'More'], () => five().filter(({ id }) => id !== 'bbbb')],
    ['the action is gone with the menu', 'bbbb', 'aaaa', ['aaaa'], () => five().slice(0, 1)],
  ])('a dialog opened from the line, closed when %s', async (_case, from, to, left, actions) => {
    page.resizeTo(120);
    const { rerender } = render(<PageWithDialog actions={five()} />);
    act(() => screen.getByRole('button', { name: from }).focus());
    await userEvent.keyboard('{Enter}');
    page.resizeTo(80);
    rerender(<PageWithDialog actions={actions()} />);
    await userEvent.keyboard('{Escape}');
    await settled();
    expect(onLine()).toEqual(left);
    expect(screen.getByRole('button', { name: to })).toHaveFocus();
  });

  it('a dialog closed when the bar cannot take the focus leaves no Tab stop on it', async () => {
    page.resizeTo(80);
    const { rerender } = render(<PageWithDialog actions={[...five(), primary('pppp')]} />);
    await open('{Enter}');
    await settled();
    rerender(<PageWithDialog actions={[primary('pppp')]} />);
    const bar = screen.getByRole('toolbar', { hidden: true });
    // What a browser does with an element that is not rendered.
    bar.focus = () => {};
    await userEvent.keyboard('{Escape}');
    await settled();
    expect(document.body).toHaveFocus();
    expect(bar).not.toHaveAttribute('tabindex');
  });

  it('Escape: the line is split again in the frame that gives the focus back', async () => {
    page.resizeTo(120);
    render(<Bar actions={five()} />);
    await open();
    page.resizeTo(1000);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    // Registered after the one of the bar: the same frame.
    const seen = await new Promise((resolve) => requestAnimationFrame(() => resolve([line(), document.activeElement?.textContent])));
    expect(seen).toEqual([['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee'], 'eeee']);
    await settled();
  });

  it('a resize and other actions at once, then the actions of before: the resize counts when the menu closes', async () => {
    page.resizeTo(120);
    const { rerender } = render(<Bar actions={five()} />);
    await open();
    page.layout.room = 1000;
    rerender(<Bar actions={five().slice(1)} />);
    page.notify();
    rerender(<Bar actions={five()} />);
    await close();
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee']);
  });

  it('the menu closed with nothing changed measures nothing', async () => {
    page.resizeTo(120);
    render(<Bar actions={five()} />);
    await open();
    const seen = new Set<string>();
    const observer = new MutationObserver(() => seen.add(line().join()));
    observer.observe(screen.getByRole('toolbar', { hidden: true }), { childList: true });
    await close();
    observer.disconnect();
    expect([...seen]).toEqual([]);
  });
});

describe('ActionBar: a press on the line closes the menu', () => {
  const frozen = ['aaaa', 'More', 'pppp'];
  const fresh = ['aaaa', 'bbbb', 'cccc', 'pppp'];
  const button = (name: string) => screen.getByRole('button', { name });
  const start = async (props: Partial<ActionBarProps> = {}) => {
    page.resizeTo(120);
    render(<Bar actions={[...three(), action('pppp', { emphasis: 'primary' })]} {...props} />);
    await userEvent.click(more());
    page.resizeTo(1000);
    await settled();
    expect(onLine()).toEqual(frozen);
  };
  const press = async (name: string, init = {}) => {
    fireEvent.pointerDown(button(name), { button: 0, buttons: 1, ...init });
    expect(screen.queryByRole('menu')).toBeNull();
    await settled();
  };
  const waited = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  it.each(['mouse', 'touch', 'pen'])('nothing moves until the click, which runs the action once (%s)', async (pointerType) => {
    const onSelect = vi.fn();
    const onPointerDownCapture = vi.fn();
    await start({ actions: [...three(), action('pppp', { emphasis: 'primary', onSelect })], onPointerDownCapture });
    onPointerDownCapture.mockClear();
    const pressed = button('pppp');
    await press('pppp', { pointerType });
    expect(onPointerDownCapture).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(pressed, { buttons: 1 });
    await waited(500);
    expect(onLine()).toEqual(frozen);
    fireEvent.pointerUp(pressed, { pointerType });
    // The click of a finger can come some frames later.
    await waited(100);
    expect(onLine()).toEqual(frozen);
    fireEvent.click(pressed);
    await settled();
    expect(onLine()).toEqual(frozen);
    await waited(500);
    expect(onLine()).toEqual(fresh);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  // The second press of a double click comes before the line is split again, and starts the wait again however long it is.
  it.each(['click', 'press'])('a double click is on the same button: the wait starts again at its second %s', async (at) => {
    const onSelect = vi.fn();
    await start({ actions: [...three(), action('pppp', { emphasis: 'primary', onSelect })] });
    const pressed = button('pppp');
    await press('pppp');
    fireEvent.pointerUp(pressed);
    fireEvent.click(pressed);
    await waited(250);
    fireEvent.pointerDown(pressed, { button: 0, buttons: 1 });
    if (at === 'press') await waited(500);
    expect(onLine()).toEqual(frozen);
    fireEvent.pointerUp(pressed);
    fireEvent.click(pressed);
    await waited(250);
    expect(onLine()).toEqual(frozen);
    await waited(250);
    expect(onLine()).toEqual(fresh);
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  // "Edit" that puts "Save" and "Cancel" in its place: with the pressed button gone there is nothing to wait for.
  describe('the click puts other actions in the place of these', () => {
    const replace = async (later = 0) => {
      const save = vi.fn();
      const onClickCapture = vi.fn();
      const next = [action('undo'), action('save', { emphasis: 'primary', onSelect: save })];
      const Swapped = () => {
        const [edits, setEdits] = useState(false);
        const edit = () => (later ? void setTimeout(() => act(() => setEdits(true)), later) : setEdits(true));
        return <Bar actions={edits ? next : [action('aaaa', { onSelect: edit }), ...three().slice(1), action('pppp', { emphasis: 'primary' })]} onClickCapture={onClickCapture} />;
      };
      page.resizeTo(120);
      render(<Swapped />);
      await userEvent.click(more());
      page.resizeTo(1000);
      await settled();
      expect(onLine()).toEqual(frozen);
      await press('aaaa');
      fireEvent.pointerUp(button('aaaa'));
      fireEvent.click(button('aaaa'), { detail: 1 });
      return { save, onClickCapture };
    };

    it('they are split at once, and the second click of a double one runs none of them', async () => {
      const { save, onClickCapture } = await replace();
      expect(onLine()).toEqual(['undo', 'save']);
      onClickCapture.mockClear();
      fireEvent.click(button('save'), { detail: 2 });
      expect(save).not.toHaveBeenCalled();
      expect(onClickCapture).toHaveBeenCalledTimes(1);
      // A key is not a double click.
      fireEvent.click(button('save'), { detail: 0 });
      expect(save).toHaveBeenCalledTimes(1);
      await waited(450);
      fireEvent.click(button('save'), { detail: 1 });
      expect(save).toHaveBeenCalledTimes(2);
    });

    it('with no menu open before, the new ones take a click at once, as always', () => {
      const save = vi.fn();
      const Swapped = () => {
        const [edits, setEdits] = useState(false);
        return <Bar actions={edits ? [action('save', { onSelect: save })] : [action('aaaa', { onSelect: () => setEdits(true) })]} />;
      };
      render(<Swapped />);
      fireEvent.pointerDown(button('aaaa'), { button: 0, buttons: 1 });
      fireEvent.click(button('aaaa'), { detail: 1 });
      fireEvent.click(button('save'), { detail: 1 });
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('also when they come some time after the click', async () => {
      const { save } = await replace(100);
      expect(onLine()).toEqual(frozen);
      await waited(150);
      expect(onLine()).toEqual(['undo', 'save']);
      fireEvent.click(button('save'), { detail: 2 });
      expect(save).not.toHaveBeenCalled();
    });
  });

  // The press is on the drawing of a button, and the click of that press replaces the drawing: the button is still there.
  it('a press on an icon that its click replaces: the line waits, and the second click of a double one runs the action', async () => {
    const run = vi.fn();
    const Idle = () => <svg data-testid="idle" />;
    const Busy = () => <svg data-testid="busy" />;
    const Swapped = () => {
      const [busy, set] = useState(false);
      const act = () => (run(), set(true));
      return <Bar actions={[action('aaaa', { icon: busy ? <Busy /> : <Idle />, onSelect: act }), ...three().slice(1), action('pppp', { emphasis: 'primary' })]} />;
    };
    page.resizeTo(120);
    render(<Swapped />);
    await userEvent.click(more());
    page.resizeTo(1000);
    await settled();
    expect(onLine()).toEqual(frozen);
    const icon = screen.getByTestId('idle');
    fireEvent.pointerDown(icon, { button: 0, buttons: 1 });
    await settled();
    fireEvent.pointerUp(icon);
    fireEvent.click(icon, { detail: 1 });
    expect(icon).not.toBeInTheDocument();
    expect(screen.getByTestId('busy')).toBeInTheDocument();
    expect(onLine()).toEqual(frozen);
    fireEvent.click(button('aaaa'), { detail: 2 });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('on the button of the menu too: it stays until its click', async () => {
    await start();
    await press('More');
    expect(onLine()).toEqual(frozen);
    fireEvent.pointerUp(more());
    fireEvent.click(more());
    await waited(500);
    expect(onLine()).toEqual(fresh);
  });

  it.each<[string, () => void]>([
    ['released outside the bar', () => fireEvent.pointerUp(document.body)],
    ['cancelled', () => fireEvent.pointerCancel(document.body)],
    ['released where the page does not see it, then the pointer moves', () => fireEvent.pointerMove(document.body)],
    ['released with another button still down', () => fireEvent.pointerMove(document.body, { buttons: 2 })],
    ['cut by another window, then the page has the focus again', () => fireEvent.focus(window)],
  ])('%s, with no click: the line is split again', async (_, end) => {
    await start();
    await press('aaaa');
    // Longer than the wait for the click: it starts at the end of the press. A focus that moves is not one.
    fireEvent.focus(button('aaaa'));
    await waited(500);
    expect(onLine()).toEqual(frozen);
    end();
    await waited(500);
    expect(onLine()).toEqual(fresh);
  });

  it.each<[string, () => void]>([
    ['with another button', () => fireEvent.pointerDown(button('aaaa'), { button: 2, buttons: 2 })],
    ['outside the bar', () => fireEvent.pointerDown(document.body, { button: 0, buttons: 1 })],
  ])('a press %s waits for nothing', async (_, down) => {
    await start();
    down();
    await settled();
    expect(onLine()).toEqual(fresh);
  });

  it('the menu opened again and closed by a key during the press: no wait is left', async () => {
    await start();
    await press('aaaa');
    fireEvent.keyDown(more(), { key: 'ArrowUp' });
    await settled();
    await close();
    expect(onLine()).toEqual(fresh);
  });

  it.each<[string, () => void]>([
    ['the wait for a click', () => (fireEvent.pointerUp(document.body), fireEvent.pointerMove(document.body))],
    ['a click', () => (fireEvent.click(button('aaaa')), fireEvent.click(button('aaaa')))],
  ])('the menu opened again right after %s: nothing moves while it is open', async (_, end) => {
    await start();
    await press('aaaa');
    end();
    fireEvent.keyDown(more(), { key: 'ArrowUp' });
    await waited(500);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(onLine()).toEqual(frozen);
    await close();
    expect(onLine()).toEqual(fresh);
  });

  it('a press in the menu waits for nothing', async () => {
    await start();
    await userEvent.click(screen.getByRole('menuitem', { name: 'bbbb' }));
    await settled();
    expect(onLine()).toEqual(fresh);
  });

  // The item is gone with the menu: it is not an action of the line that gives its place to another one.
  it('a press in the menu, then a click on the line at once: its action runs', async () => {
    const save = vi.fn();
    await start({ actions: [...three(), action('pppp', { emphasis: 'primary', onSelect: save })] });
    const item = screen.getByRole('menuitem', { name: 'bbbb' });
    fireEvent.pointerDown(item, { button: 0, buttons: 1 });
    fireEvent.pointerUp(item);
    fireEvent.click(item, { detail: 1 });
    await settled();
    expect(onLine()).toEqual(fresh);
    fireEvent.click(button('pppp'), { detail: 1 });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('the bar gone during the press: nothing is left listening', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const remove = vi.fn();
    const add = window.addEventListener.bind(window);
    await start();
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: unknown, options: unknown) => {
      (options as AddEventListenerOptions)?.signal?.addEventListener('abort', () => remove(type));
      add(type, listener as EventListener, options as AddEventListenerOptions);
    });
    await press('aaaa');
    cleanup();
    expect(remove.mock.calls.flat().sort()).toEqual(['click', 'focus', 'pointercancel', 'pointerdown', 'pointermove', 'pointerup']);
    expect(error).not.toHaveBeenCalled();
  });
});

// What the header of a page asks for (`ActionBarInternalProps`): the bar is as wide as its content, its room is another element's.
describe('ActionBar: with a room of its own and a pinned action', () => {
  // Higher in the page than the bar, as `roomOf` asks.
  const roomOf = (bar: HTMLElement) => bar.parentElement!.previousElementSibling;
  const dots = <svg><text>dots</text></svg>;
  const Header = (props: Partial<ActionBarProps & ActionBarInternalProps>) => (
    <>
      <i data-room="" />
      <div>
        <Bar moreIcon={dots} {...{ pinned: true, roomOf, slack: 8, moreName: (count: number) => `More, ${count}` }} {...props} />
      </div>
    </>
  );
  const danger = (id: string, rest: Partial<ActionBarAction> = {}) => action(id, { tone: 'danger', ...rest });
  const trigger = () => screen.getByRole('button', { name: /^More, / });
  beforeEach(() => {
    page = stubLineLayout('[data-room]', 1000);
  });

  it('the room is the one of the given element, and an action comes back with 8px to spare', () => {
    const observe = vi.spyOn(ResizeObserver.prototype, 'observe');
    render(<Header />);
    expect(observe).toHaveBeenCalledWith(document.querySelector('[data-room]'));
    expect(onLine()).toEqual(['bbbb', 'cccc', 'aaaa']);
    page.resizeTo(120);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'aaaa']);
    page.resizeTo(119);
    expect(onLine()).toEqual(['dots', 'aaaa']);
    page.resizeTo(127);
    expect(onLine()).toEqual(['dots', 'aaaa']);
    page.resizeTo(128);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'aaaa']);
  });

  it('an action whose room is still there stays when another one leaves, and a resize that changes nothing renders nothing', () => {
    const onRender = vi.fn();
    page.resizeTo(168);
    render(
      <Profiler id="bar" onRender={onRender}>
        <Header actions={[action('aaaa'), action('bbbb'), action('cccc', { label: 'cccccccc' })]} />
      </Profiler>,
    );
    page.resizeTo(125);
    expect(onLine()).toEqual(['bbbb', 'dots', 'aaaa']);
    onRender.mockClear();
    page.resizeTo(167);
    expect(onRender).not.toHaveBeenCalled();
  });

  it('other actions are split as on a new page: with the room to spare', () => {
    page.resizeTo(123);
    const { rerender } = render(<Header actions={three().slice(0, 2)} />);
    rerender(<Header />);
    expect(onLine()).toEqual(['dots', 'aaaa']);
  });

  it('with no such element, the room is the one of the bar', () => {
    page = stubLineLayout('[role="toolbar"]', 100);
    render(<Bar labels={{ more: 'More' }} {...{ roomOf: () => null, slack: 8 }} />);
    expect(onLine()).toEqual(['aaaa', 'More']);
    page.resizeTo(128);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'cccc']);
  });

  it.each([
    ['the primary', [action('aaaa'), action('pppp', { emphasis: 'primary', priority: -9 }), action('cccc', { priority: 9 })], 'pppp'],
    ['a primary said to be in the menu', [action('aaaa'), action('pppp', { emphasis: 'primary', overflow: 'always' })], 'pppp'],
    ['with none, the highest priority', [action('aaaa'), action('bbbb', { priority: 2 }), danger('dddd', { priority: 9 })], 'bbbb'],
    ['of equal ones, the first', [danger('dddd'), action('aaaa'), action('bbbb')], 'aaaa'],
    ['never one that asks to be in the menu', [action('aaaa', { overflow: 'always', priority: 9 }), action('bbbb')], 'bbbb'],
  ])('one action never goes into the menu, whatever the room: %s', async (_, actions, pinned) => {
    page.resizeTo(1);
    render(<Header actions={actions} />);
    expect(onLine()).toEqual(['dots', pinned]);
    await userEvent.click(trigger());
    expect(inMenu()).not.toContain(pinned);
  });

  it('a single action never goes into the menu, a destructive one or one that asks for it included', () => {
    page.resizeTo(1);
    const { rerender } = render(<Header actions={[danger('dddd')]} />);
    expect(onLine()).toEqual(['dddd']);
    rerender(<Header actions={[action('aaaa', { overflow: 'always' })]} />);
    expect(onLine()).toEqual(['aaaa']);
  });

  it('two actions: both when they fit, else one and a menu of one; all destructive: the menu alone', () => {
    page.resizeTo(88);
    const { rerender } = render(<Header actions={[action('aaaa'), action('bbbb')]} />);
    expect(onLine()).toEqual(['bbbb', 'aaaa']);
    page.resizeTo(79);
    expect(onLine()).toEqual(['dots', 'aaaa']);
    expect(trigger()).toHaveAccessibleName('More, 1');
    page.resizeTo(1000);
    rerender(<Header actions={[danger('dddd'), danger('eeee', { priority: 1 })]} />);
    expect(onLine()).toEqual(['dots']);
    expect(trigger()).toHaveAccessibleName('More, 2');
  });

  it('the name follows the number of actions in the menu; the title of the panel does not have it', async () => {
    page.resizeTo(1);
    const { rerender } = render(<Header presentation={() => 'sheet'} />);
    expect(trigger()).toHaveAccessibleName('More, 2');
    await userEvent.click(trigger());
    rerender(<Header presentation={() => 'sheet'} actions={[...three(), action('dddd')]} />);
    expect(document.querySelector('[data-rop-overflow-more]')).toHaveAttribute('aria-label', 'More, 3');
    expect(screen.getByRole('menu')).toHaveAccessibleName('More');
  });

  it('what the menu opens as is asked at each opening, and kept while it is open; the rows of a panel are tall', async () => {
    page.resizeTo(1);
    const view = (form: 'menu' | 'sheet') => <Header presentation={() => form} />;
    const panel = () => screen.getByRole('menu').getAttribute('data-presentation') === 'sheet';
    const tall = () => screen.getAllByRole('menuitem', { name: /bbbb|cccc/ }).map((item) => item.classList.contains('min-h-8') && item.classList.contains('box-content!'));
    const { rerender } = render(view('sheet'));
    act(() => trigger().focus());
    await userEvent.keyboard('{Enter}{ArrowDown}');
    const item = screen.getByRole('menuitem', { name: 'cccc' });
    expect(panel()).toBe(true);
    expect(tall()).toEqual([true, true]);
    rerender(view('menu'));
    page.notify();
    expect(panel()).toBe(true);
    expect(screen.getByRole('menuitem', { name: 'cccc' })).toBe(item);
    expect(item).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await settled();
    expect(trigger()).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(panel()).toBe(false);
    expect(tall()).toEqual([false, false]);
  });

  it('the rows are not tall when the menu is left to choose what it opens as', async () => {
    page.resizeTo(1);
    render(<Header />);
    act(() => trigger().focus());
    await userEvent.keyboard('{Enter}');
    expect(screen.getAllByRole('menuitem').filter((item) => item.classList.contains('min-h-8'))).toEqual([]);
  });

  it('100 renders with equal data measure nothing', () => {
    const { rerender } = render(<Header />);
    const measured = vi.mocked(Element.prototype.getBoundingClientRect);
    measured.mockClear();
    for (let i = 0; i < 100; i += 1) rerender(<Header actions={three()} />);
    expect(measured).not.toHaveBeenCalled();
  });

  it('no room (a page that is hidden): the split is kept, and made when there is some', () => {
    page.resizeTo(0);
    const { rerender } = render(<Header />);
    expect(onLine()).toEqual(['dots', 'aaaa']);
    page.resizeTo(128);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'aaaa']);
    page.resizeTo(0);
    page.resizeTo(121);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'aaaa']);
    page.resizeTo(0);
    rerender(<Header actions={[...three(), action('dddd')]} />);
    page.resizeTo(1000);
    expect(onLine()).toEqual(['bbbb', 'cccc', 'dddd', 'aaaa']);
  });

  it('the focus of an action that goes into the menu goes to its button; back on the line, to the last one but the pinned', () => {
    render(<Header />);
    act(() => screen.getByRole('button', { name: 'cccc' }).focus());
    page.resizeTo(1);
    expect(trigger()).toHaveFocus();
    page.resizeTo(1000);
    expect(screen.getByRole('button', { name: 'cccc' })).toHaveFocus();
  });

  // The pinned action is gone, and the focused one of the menu takes its place.
  it.each([
    ['the menu stays: to its button', 128, () => document.activeElement === trigger()],
    ['the menu goes: to another action', 1000, () => document.activeElement === screen.getByRole('button', { name: 'cccc' })],
  ])('a focused menu item that becomes the pinned action does not take the focus to the line; %s', async (_, room, kept) => {
    page.resizeTo(1);
    const actions = [action('aaaa', { priority: 2 }), action('xxxx', { disabled: true }), action('bbbb', { priority: 1 }), action('dddd', { priority: 0.5 }), action('cccc')];
    const { rerender } = render(<Header actions={actions} />);
    act(() => trigger().focus());
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    page.layout.room = room;
    rerender(<Header actions={actions.slice(1)} />);
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    await close();
    expect(onLine()).toEqual(room === 128 ? ['dddd', 'dots', 'bbbb'] : ['xxxx', 'dddd', 'cccc', 'bbbb']);
    expect(kept()).toBe(true);
  });

  it.each([['menu', true], ['panel', false]])('a focused menu item that becomes the pinned action, with only disabled ones left in the menu: the focus goes to its button once it is closed (%s)', async (_, wide) => {
    vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
    page.resizeTo(1);
    const actions = [action('aaaa', { priority: 2 }), action('bbbb', { priority: 1 }), action('xxxx', { disabled: true }), action('yyyy', { disabled: true })];
    const { rerender } = render(<Header actions={actions} />);
    act(() => trigger().focus());
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    rerender(<Header actions={actions.slice(1)} />);
    await settled();
    expect(screen.getByRole('menuitem', { name: 'bbbb' })).toHaveFocus();
    await close();
    expect(onLine()).toEqual(['dots', 'bbbb']);
    expect(trigger()).toHaveFocus();
  });

  it.each([
    ['no room for it: to the button of the menu', 60, 'aaaa', [...three(), action('pppp', { emphasis: 'primary' })], ['dots', 'pppp'], 'dots'],
    ['room for all: it stays', 1000, 'aaaa', [...three(), action('pppp', { emphasis: 'primary' })], ['aaaa', 'bbbb', 'cccc', 'pppp'], 'aaaa'],
    ['the focused one becomes the pinned: it stays', 1000, 'cccc', [action('cccc'), action('dddd')], ['dddd', 'cccc'], 'cccc'],
  ])('another action is pinned while a button has the focus; %s', (_, room, focused, next, line, kept) => {
    page.resizeTo(room);
    const { rerender } = render(<Header />);
    act(() => screen.getByRole('button', { name: focused }).focus());
    rerender(<Header actions={next} />);
    expect(onLine()).toEqual(line);
    expect(screen.getAllByRole('button').find((button) => button.textContent === kept)).toHaveFocus();
  });

  it('on a server: the pinned action and the button of the menu', () => {
    const box = document.createElement('div');
    box.innerHTML = renderToString(<Header />);
    expect([...box.querySelectorAll('button')].map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual(['More, 2', 'aaaa']);
  });
});

describe('ActionBar: a disabledReason that counts as none', () => {
  it.each(NO_REASONS)('$name gives the markup of no reason, and the action works', ({ value }) => {
    const onSelect = vi.fn();
    render(<Bar actions={[action('aaaa', { onSelect })]} />);
    const expected = withStableIds(document.body.innerHTML);
    cleanup();
    render(<Bar actions={[action('aaaa', { onSelect, disabledReason: value })]} />);
    expect(withStableIds(document.body.innerHTML)).toBe(expected);
    fireEvent.click(screen.getByRole('button', { name: 'aaaa' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it.each(NO_REASONS)('$name leaves `disabled` in charge: the button is disabled and holds no Tab stop', ({ value }) => {
    render(<Bar actions={[action('aaaa', { disabled: true, disabledReason: value }), action('bbbb')]} />);
    expect(screen.getByRole('button', { name: 'aaaa' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'bbbb' })).toHaveAttribute('tabindex', '0');
  });
});

describe('ActionBar: the status of an action', () => {
  const STATUSES = ['idle', 'pending', 'success', 'error', 'partial'] as const;
  const icon = <svg data-own="" />;
  const item = (name: string) => screen.getByRole('menuitem', { name });
  const shape = (el: HTMLElement) => el.querySelector('svg')!.innerHTML;
  /** What is drawn on a Button with this status: the reference of both places. */
  const drawn = (actionStatus: (typeof STATUSES)[number]) => {
    const { container, unmount } = render(<Button leadingIcon={icon} actionStatus={actionStatus}>Reference</Button>);
    const html = shape(container);
    unmount();
    return html;
  };

  it('on the line: the button shows it, pending does nothing; the button, the focus, the line and its measure do not change', async () => {
    const onSelect = vi.fn();
    const shapes = STATUSES.map(drawn);
    expect(new Set(shapes).size).toBe(5);
    page.resizeTo(120);
    const actions = (actionStatus: AsyncActionStatus) => [action('aaaa'), action('bbbb', { onSelect, icon, actionStatus }), action('cccc'), action('dddd', { priority: -1 })];
    const { rerender } = render(<Bar actions={actions('idle')} />);
    expect(onLine()).toEqual(['aaaa', 'bbbb', 'More']);
    const button = screen.getByRole('button', { name: 'bbbb' });
    act(() => button.focus());
    const measured = vi.mocked(Element.prototype.getBoundingClientRect);
    measured.mockClear();
    for (const [index, status] of STATUSES.entries()) {
      onSelect.mockClear();
      rerender(<Bar actions={actions(status)} />);
      expect(shape(button)).toBe(shapes[index]);
      expect(button.getAttribute('aria-busy')).toBe(status === 'pending' ? 'true' : null);
      fireEvent.click(button);
      expect(onSelect).toHaveBeenCalledTimes(status === 'pending' ? 0 : 1);
      expect(button).toHaveFocus();
      expect(onLine()).toEqual(['aaaa', 'bbbb', 'More']);
    }
    expect(measured).not.toHaveBeenCalled();
  });

  it('the line is measured again only when the room for a status comes or goes', () => {
    const bar = (rest: Partial<ActionBarAction>) => <Bar actions={[action('aaaa', rest), action('bbbb')]} />;
    const { rerender } = render(bar({}));
    const measured = vi.mocked(Element.prototype.getBoundingClientRect);
    const measures = (rest: Partial<ActionBarAction>) => {
      measured.mockClear();
      rerender(bar(rest));
      return measured.mock.calls.length > 0;
    };
    // A word that is not a status, from JavaScript, is no status.
    expect(measures({ actionStatus: 'loading' as never })).toBe(false);
    expect(measures({ actionStatus: 'pending' })).toBe(true);
    expect(measures({ actionStatus: 'success' })).toBe(false);
    expect(measures({})).toBe(true);
    expect(measures({ icon })).toBe(true);
    expect(measures({ icon, actionStatus: 'pending' })).toBe(false);
  });

  it('in the menu: the item follows it while the menu is open; pending does nothing and keeps the menu open and the focus', async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    const shapes = STATUSES.map(drawn);
    const bar = (actionStatus?: AsyncActionStatus) => <Bar maxVisible={1} actions={[action('aaaa'), action('bbbb', { onSelect, icon, actionStatus }), action('cccc')]} />;
    const { rerender } = render(bar('idle'));
    await user.click(more());
    const row = item('bbbb');
    act(() => row.focus());
    for (const [index, status] of STATUSES.entries()) {
      rerender(bar(status));
      expect(item('bbbb')).toBe(row);
      expect(shape(row)).toBe(shapes[index]);
      for (const name of ['aria-busy', 'aria-disabled']) expect(row.getAttribute(name), `${name}, ${status}`).toBe(status === 'pending' ? 'true' : null);
      expect(row).toHaveFocus();
    }
    rerender(bar('pending'));
    await user.click(row);
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onSelect).not.toHaveBeenCalled();
    expect(row.isConnected).toBe(true);
    expect(row).toHaveFocus();
    rerender(bar('error'));
    await user.click(row);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('in the menu, a key held down runs an action once, with a status or without: its repeats do nothing', async () => {
    const onSelect = vi.fn();
    render(<Bar maxVisible={1} actions={[action('aaaa'), action('bbbb', { onSelect, actionStatus: 'idle' }), action('cccc', { onSelect })]} />);
    await userEvent.click(more());
    for (const key of ['Enter', ' ']) {
      act(() => item('bbbb').focus());
      fireEvent.keyDown(item('bbbb'), { key, repeat: true });
      expect(onSelect).not.toHaveBeenCalled();
    }
    // The other keys still go to the menu when they repeat.
    fireEvent.keyDown(item('bbbb'), { key: 'ArrowDown', repeat: true });
    await settled();
    expect(item('cccc')).toHaveFocus();
    act(() => item('bbbb').focus());
    fireEvent.keyDown(item('bbbb'), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.keyUp(document.activeElement!, { key: 'Enter' });
    // The same with no status (#1259): a repeat runs nothing, a new press runs the action.
    await userEvent.click(more());
    act(() => item('cccc').focus());
    fireEvent.keyDown(item('cccc'), { key: 'Enter', repeat: true });
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(item('cccc'), { key: 'Enter' });
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it.each(['', '  '])('in the menu, a reason of "%s" is none: the action is pending', async (disabledReason) => {
    const onSelect = vi.fn();
    render(<Bar maxVisible={1} actions={[action('aaaa'), action('bbbb', { onSelect, disabledReason, actionStatus: 'pending' }), action('cccc')]} />);
    await userEvent.click(more());
    expect(item('bbbb')).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(item('bbbb'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it.each([
    ['disabled', { disabled: true }],
    ['disabled with a reason', { disabled: true, disabledReason: 'Why' }],
  ])('on the line, an outcome is drawn on an action that is %s', (_, unavailable) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const success = drawn('success');
    render(<Bar actions={[action('aaaa', { icon, actionStatus: 'success', ...unavailable })]} />);
    expect(shape(screen.getByRole('button', { name: 'aaaa' }))).toBe(success);
  });

  it.each([
    ['disabled', { disabled: true }],
    ['a reason', { disabledReason: 'Why' }],
  ])('in the menu, %s wins over pending, and an outcome is still drawn', async (_, unavailable) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const [idle, , success] = STATUSES.map(drawn);
    const bar = (actionStatus: AsyncActionStatus) => <Bar maxVisible={1} actions={[action('aaaa'), action('bbbb', { icon, actionStatus, ...unavailable }), action('cccc')]} />;
    const { rerender } = render(bar('pending'));
    await userEvent.click(more());
    const row = () => screen.getByRole('menuitem', { name: 'bbbb' });
    expect(shape(row())).toBe(idle);
    expect(row()).not.toHaveAttribute('aria-busy');
    expect(row()).toHaveAttribute('aria-disabled', 'true');
    rerender(bar('success'));
    expect(shape(row())).toBe(success);
    expect(row()).toHaveAttribute('aria-disabled', 'true');
  });

  it('in the menu, an item without an icon keeps an empty space, and a destructive one its bin', async () => {
    const danger = (id: string, rest: Partial<ActionBarAction>) => action(id, { tone: 'danger', ...rest });
    render(<Bar actions={[action('aaaa'), action('bbbb', { overflow: 'always' }), action('cccc', { overflow: 'always', actionStatus: 'idle' }), danger('dddd', { actionStatus: 'pending' }), danger('eeee', { actionStatus: 'pending', icon }), danger('ffff', { actionStatus: 'idle', icon: <span /> }), action('gggg', { overflow: 'always', actionStatus: 'loading' as never })]} />);
    await userEvent.click(more());
    expect(item('bbbb').querySelector('svg')).toBeNull();
    // A value that is no status is none.
    expect(item('gggg').querySelector('svg')).toBeNull();
    expect(shape(item('cccc'))).toBe('');
    // The bin is hidden by an `svg` without the mark (Menu).
    const unmarked = (name: string) => item(name).querySelectorAll('svg:not([data-rop-menu-danger])').length;
    // An `icon` that draws no svg is no icon of its own.
    expect([unmarked('dddd'), unmarked('eeee'), unmarked('ffff')]).toEqual([0, 1, 0]);
  });
});
