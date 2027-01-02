// `labelDisplay="auto"` (#1117): which buttons take it, and the hint with the hidden label. jsdom applies no media query, so the
// private property the stylesheet sets in the compact form is set here by hand; the form itself is in
// e2e/button-label-display.spec.ts.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, type CSSProperties, type ReactElement } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDesignWarnings } from '../internal/design-warn';
import { HINT_DELAY } from '../internal/reason-hint';
import { Button, type ButtonProps } from './Button';

const icon = <svg viewBox="0 0 24 24" />;
const COMPACT = { '--rop-label-hidden': 1 } as CSSProperties;
const button = (name = 'Hide values') => screen.getByRole('button', { name });
const hint = () => screen.queryByRole('tooltip');
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const enter = (pointerType = 'mouse') => {
  fireEvent.pointerEnter(button(), { pointerType });
  fireEvent.pointerMove(button(), { pointerType });
};
const leave = () => fireEvent.pointerLeave(button(), { pointerType: 'mouse' });
const press = (pointerType = 'mouse') => {
  fireEvent.pointerDown(button(), { pointerType });
  fireEvent.click(button());
};

/** The compact form, as the stylesheet reports it. */
function Compact(props: Partial<ButtonProps>) {
  return (
    <Button {...({ labelDisplay: 'auto', leadingIcon: icon, style: COMPACT, children: 'Hide values', ...props } as ButtonProps)} />
  );
}

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  resetDesignWarnings();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  warn.mockRestore();
  error.mockRestore();
});

describe('Button labelDisplay: which buttons take the compact form', () => {
  const ADAPTIVE = 'rop-btn-auto';

  it('the text sizes with a leading icon and plain text, of one or more parts, each with its own height and icon', () => {
    const lists = (['sm', 'md', 'lg'] as const).map((size) => {
      render(
        <Button labelDisplay="auto" size={size} leadingIcon={icon}>
          {'Hide '}
          {3}
        </Button>,
      );
      const list = button('Hide 3').className;
      cleanup();
      return list;
    });
    for (const list of lists) expect(list.split(' ')).toContain(ADAPTIVE);
    expect(lists.map((list) => /\[--rop-btn-pad:\d+px\]/.exec(list)?.[0])).toEqual(['[--rop-btn-pad:12px]', '[--rop-btn-pad:16px]', '[--rop-btn-pad:24px]']);
    expect(lists.map((list) => /rop-compact:\S+/.exec(list)?.[0])).toEqual([
      'rop-compact:[--icon-rop-sm:var(--icon-rop-md)]',
      'rop-compact:[--icon-rop-sm:var(--icon-rop-lg)]',
      'rop-compact:[--icon-rop-md:var(--icon-rop-lg)]',
    ]);
    expect(warn).not.toHaveBeenCalled();
  });

  const invalid: [string, ReactElement, number][] = [
    ['no leadingIcon', <Button key="a" labelDisplay="auto">Save</Button>, 1],
    ['a leadingIcon that draws nothing', <Button key="b" labelDisplay="auto" leadingIcon={<></>}>Save</Button>, 2],
    ['a label that is an element', <Button key="c" labelDisplay="auto" leadingIcon={icon}><b>Save</b></Button>, 1],
    ['a blank label', <Button key="d" labelDisplay="auto" leadingIcon={icon} aria-label="Save"> </Button>, 1],
    ['asChild', <Button key="e" labelDisplay="auto" asChild leadingIcon={icon}><a href="#x">Save</a></Button>, 1],
    ['inline', <Button key="f" {...({ size: 'inline', labelDisplay: 'auto' } as unknown as ButtonProps)} leadingIcon={icon}>Save</Button>, 1],
    ['icon-only', <Button key="g" {...({ size: 'icon-md', labelDisplay: 'auto', 'aria-label': 'Save' } as unknown as ButtonProps)} leadingIcon={icon}>Save</Button>, 1],
  ];
  it.each(invalid)('%s: the text stays in view, with one warning, and no hint', (_, ui, warnings) => {
    vi.useFakeTimers();
    const { rerender, container } = render(<StrictMode>{ui}</StrictMode>);
    const control = container.querySelector<HTMLElement>('button, a')!;
    expect(control.className).not.toMatch(/rop-btn-auto|rop-compact/);
    // Even where the property is inherited from something around it.
    control.style.setProperty('--rop-label-hidden', '1');
    fireEvent.pointerEnter(control, { pointerType: 'mouse' });
    fireEvent.pointerMove(control, { pointerType: 'mouse' });
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
    rerender(<StrictMode>{ui}</StrictMode>);
    expect(warn).toHaveBeenCalledTimes(warnings);
    expect(warn.mock.calls.map(String).filter((text: string) => text.includes('"Save": `labelDisplay="auto"` is ignored') || text.includes('labelDisplay'))).toHaveLength(1);
  });

  it.each(invalid)('%s, in production: the text stays in view too, with no message', (_, ui) => {
    vi.stubEnv('NODE_ENV', 'production');
    const { container } = render(ui);
    expect(container.querySelector('button, a')!.className).not.toContain(ADAPTIVE);
    expect(container.querySelector('button, a')).toHaveTextContent(/^Save$|^$/);
  });

  it("'visible' and undefined: the markup of a button without the prop, and no warning", () => {
    const markup = (props: Partial<ButtonProps>) => {
      const { container } = render(<Button {...(props as ButtonProps)}>Save</Button>);
      const html = container.innerHTML;
      cleanup();
      return html;
    };
    const plain = markup({ leadingIcon: icon });
    expect(plain).not.toMatch(/rop-btn-auto|rop-compact|rop-btn-pad/);
    expect(markup({ leadingIcon: icon, labelDisplay: 'visible' })).toBe(plain);
    expect(markup({ leadingIcon: icon, labelDisplay: undefined })).toBe(plain);
    // `auto` adds classes and nothing else: no attribute, no node.
    expect(markup({ leadingIcon: icon, labelDisplay: 'auto' }).replace(/ rop-btn-auto \S+ \S+(?=")/, '')).toBe(plain);
    expect(warn).not.toHaveBeenCalled();
  });

  // The types take it with every size (at runtime `inline` and the icon-only sizes keep the text and warn): a wrapper
  // that spreads the props of a Button and sets the size itself must compile (`tsc` checks this file).
  it('the types let a wrapper spread the props and set any size', () => {
    const wrappers = [
      (p: Omit<ButtonProps, 'size'>) => <Button {...p} size="inline" />,
      (p: Omit<ButtonProps, 'size'>) => <Button {...p} size="icon-md" aria-label="x" />,
      ({ size, ...p }: ButtonProps) => <Button {...p} size={size as 'sm' | 'inline'} />,
      ({ compact, ...p }: ButtonProps & { compact?: boolean }) => <Button {...p} size={compact ? 'sm' : 'inline'} />,
    ];
    expect(wrappers).toHaveLength(4);
  });

  it('the server markup is the client markup, and hydrates with nothing logged, also in StrictMode', async () => {
    const ui = (
      <StrictMode>
        <Button labelDisplay="auto" leadingIcon={icon} trailingIcon={icon}>
          Hide values
        </Button>
        <Button labelDisplay="auto" leadingIcon={icon} disabledReason="Nothing to hide">
          Hide all
        </Button>
      </StrictMode>
    );
    const host = document.body.appendChild(document.createElement('div'));
    host.innerHTML = renderToString(ui);
    const markup = host.innerHTML;
    const node = button();
    const root = hydrateRoot(host, ui);
    await act(async () => {});
    expect(button()).toBe(node);
    expect(host.innerHTML).toBe(markup);
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    act(() => root.unmount());
    host.remove();
  });

  it('taking the icon away and back, or changing the value, keeps the node and its focus', () => {
    const { rerender } = render(<Compact />);
    const node = button();
    act(() => node.focus());
    for (const props of [{ leadingIcon: undefined }, {}, { labelDisplay: 'visible' }, {}, { children: <b>Hide values</b> }, {}] as Partial<ButtonProps>[]) {
      rerender(<Compact {...props} />);
      expect(button()).toBe(node);
      expect(node).toHaveFocus();
    }
  });
});

describe('Button labelDisplay: the hint', () => {
  it('compact: the label, after the delay, on a move; a description is never added', () => {
    vi.useFakeTimers();
    render(<Compact />);
    enter();
    wait(HINT_DELAY - 1);
    expect(hint()).toBeNull();
    wait(1);
    expect(hint()).toHaveTextContent(/^Hide values$/);
    expect(button()).not.toHaveAttribute('aria-describedby');
  });

  it('with an aria-label the name is that one, and the hint has the text', async () => {
    render(<Compact aria-label="Hide the values of the chart" />);
    await userEvent.tab();
    expect(button('Hide the values of the chart')).toHaveFocus();
    expect(hint()).toHaveTextContent(/^Hide values$/);
  });

  it('with the text in view: none on hover, pen, tap or keyboard, and one tap is one click', async () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<Compact style={{}} onClick={onClick} />);
    for (const pointerType of ['mouse', 'pen', 'touch']) {
      enter(pointerType);
      wait(HINT_DELAY * 2);
      expect(hint(), pointerType).toBeNull();
      leave();
    }
    press('touch');
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(hint()).toBeNull();
    vi.useRealTimers();
    await userEvent.tab();
    expect(button()).toHaveFocus();
    expect(hint()).toBeNull();
  });

  it('a press cancels the one that waits and closes the one that shows, until the pointer leaves and comes back', () => {
    vi.useFakeTimers();
    const onClick = vi.fn();
    render(<Compact onClick={onClick} />);
    enter();
    wait(200);
    press();
    wait(800);
    expect(hint()).toBeNull();
    fireEvent.pointerMove(button(), { pointerType: 'mouse' });
    wait(800);
    expect(hint()).toBeNull();
    leave();
    enter();
    wait(HINT_DELAY);
    expect(hint()).not.toBeNull();
    press();
    expect(hint()).toBeNull();
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it.each(['{Enter}', ' '])('the key %j closes it', async (key) => {
    const onClick = vi.fn();
    render(<Compact onClick={onClick} />);
    await userEvent.tab();
    expect(hint()).not.toBeNull();
    await userEvent.keyboard(key);
    expect(hint()).toBeNull();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ 'aria-haspopup': 'menu', 'data-state': 'open' }, false],
    [{ 'aria-haspopup': 'menu', 'data-state': 'closed' }, true],
    [{ 'aria-haspopup': 'false', 'data-state': 'open' }, true],
    [{ 'aria-expanded': true, 'data-state': 'open' }, true],
    [{ 'aria-expanded': true }, true],
  ])('with %j it shows: %s', async (props, shows) => {
    render(<Compact {...(props as Partial<ButtonProps>)} />);
    await userEvent.tab();
    expect(hint() !== null).toBe(shows);
  });

  it('the popup that opens while the hint waits stops it', () => {
    vi.useFakeTimers();
    const popup = (state: string) => <Compact {...({ 'aria-haspopup': 'menu', 'data-state': state } as Partial<ButtonProps>)} />;
    const { rerender } = render(popup('closed'));
    enter();
    wait(200);
    rerender(popup('open'));
    wait(800);
    expect(hint()).toBeNull();
  });

  it('disabled closes it, and enabled again it does not come back; disabled, none', async () => {
    vi.useFakeTimers();
    const { rerender } = render(<Compact />);
    enter();
    wait(HINT_DELAY);
    expect(hint()).not.toBeNull();
    rerender(<Compact disabled />);
    expect(hint()).toBeNull();
    enter();
    wait(800);
    expect(hint()).toBeNull();
    rerender(<Compact />);
    wait(800);
    expect(hint()).toBeNull();
  });

  it('disabled and enabled again while it waits: it does not show', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Compact />);
    enter();
    wait(200);
    rerender(<Compact disabled />);
    rerender(<Compact />);
    wait(800);
    expect(hint()).toBeNull();
  });

  it('inside a disabled fieldset: none', () => {
    vi.useFakeTimers();
    render(
      <fieldset disabled>
        <Compact />
      </fieldset>,
    );
    enter();
    wait(800);
    expect(hint()).toBeNull();
  });

  it('with a reason: both in the compact form, the reason alone with the text in view; the description is the reason', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Compact disabledReason="Already hidden">Hide values…</Compact>);
    const control = button('Hide values…');
    const open = () => {
      fireEvent.pointerEnter(control, { pointerType: 'mouse' });
      wait(HINT_DELAY);
    };
    open();
    expect(hint()).toHaveTextContent(/^Hide values: Already hidden$/);
    expect(control).toHaveAccessibleDescription('Already hidden');
    fireEvent.pointerLeave(control, { pointerType: 'mouse' });
    wait(1000);
    rerender(<Compact disabledReason="Already hidden" style={{}}>Hide values…</Compact>);
    open();
    expect(hint()).toHaveTextContent(/^Already hidden$/);
    expect(control).toHaveAccessibleDescription('Already hidden');
  });

  it.each([COMPACT, {}])('with a reason a tap shows it, and runs nothing (%j)', (style) => {
    const onClick = vi.fn();
    render(<Compact disabledReason="Already hidden" style={style} onClick={onClick} />);
    press('touch');
    expect(hint()).toHaveTextContent(/Already hidden$/);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('a hint the keyboard opened stays when the pointer comes and goes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<Compact />);
    wait(10);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).tab();
    expect(hint()).not.toBeNull();
    enter();
    wait(800);
    leave();
    wait(800);
    expect(hint()).toHaveTextContent(/^Hide values$/);
  });

  it('disabled with a reason, compact: focusable, and its hint names it and says why', async () => {
    render(
      <Compact disabled disabledReason="Archived">
        Delete
      </Compact>,
    );
    await userEvent.tab();
    expect(button('Delete')).toHaveFocus();
    expect(hint()).toHaveTextContent(/^Delete: Archived$/);
  });

  it('a hover still waiting does not reopen the hint that Tab opened and Escape closed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    render(<Compact />);
    wait(10);
    enter();
    wait(100);
    fireEvent.keyDown(document.body, { key: 'Tab' });
    act(() => button().focus());
    expect(hint()).not.toBeNull();
    fireEvent.keyDown(button(), { key: 'Escape' });
    expect(hint()).toBeNull();
    wait(HINT_DELAY * 2);
    expect(hint()).toBeNull();
  });

  it('with a reason and no labelDisplay, a click on the hint reaches what contains the button, as before', async () => {
    const onCard = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onCard}>
        <Button disabledReason="Already hidden">Hide values</Button>
      </div>,
    );
    await userEvent.tab();
    fireEvent.click(hint()!);
    expect(onCard).toHaveBeenCalledTimes(1);
  });

  it('a button with a reason and no labelDisplay shows its reason as ever, whatever it inherits', async () => {
    render(
      <div style={COMPACT}>
        <Button disabledReason="Already hidden" style={COMPACT} aria-haspopup="menu" {...{ 'data-state': 'open' }}>
          Hide values
        </Button>
      </div>,
    );
    await userEvent.tab();
    expect(hint()).toHaveTextContent(/^Already hidden$/);
  });

  it('a click on the hint does not reach what contains the button', async () => {
    const onCard = vi.fn();
    render(
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <div onClick={onCard}>
        <Compact />
      </div>,
    );
    await userEvent.tab();
    fireEvent.click(hint()!);
    expect(onCard).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(onCard).toHaveBeenCalledTimes(1);
  });

  it('your handlers are called, once each, pending included for those it lets through', () => {
    const calls: string[] = [];
    const log = (name: string) => () => void calls.push(name);
    render(
      <Compact onPointerEnter={log('enter')} onPointerMove={log('move')} onPointerDown={log('down')} onClick={log('click')} onPointerLeave={log('leave')} onFocus={log('focus')} onBlur={log('blur')} />,
    );
    enter();
    press();
    leave();
    act(() => button().focus());
    act(() => button().blur());
    expect(calls).toEqual(['enter', 'move', 'down', 'click', 'leave', 'focus', 'blur']);
  });
});
