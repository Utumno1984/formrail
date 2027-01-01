import { createRef, type ReactNode } from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button, type ButtonProps } from './Button';

// #1039: the development warning for a transparent or icon-only button whose content colour is below 3:1 on the colour
// behind it. jsdom has no Tailwind, so the colours are given by a style sheet (the class names below) or inline.
let sheet: HTMLStyleElement;
beforeEach(() => {
  sheet = document.createElement('style');
  sheet.textContent =
    '.faint { color: #c4cdd6; } .fainter { color: #d7dee5; } .faint-twin { color: #c4cdd6; } .dark { color: #1d2d3e; } .panel { background-color: #f4f6f8; } ' +
    '.faint-panel { background-color: #c4cdd6; } .gradient { background-image: linear-gradient(red, blue); } ' +
    '.half { background-color: rgba(0, 0, 0, 0.5); }';
  document.head.append(sheet);
});
afterEach(() => {
  cleanup();
  sheet.remove();
  document.documentElement.style.removeProperty('--color-rop-surface');
  vi.restoreAllMocks();
});

const warnings = (spy: ReturnType<typeof spyWarn>) => spy.mock.calls.map((call) => String(call[0]));
const spyWarn = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);
const ghost = (props: Partial<ButtonProps> = {}, children: ReactNode = 'Save') => (
  <Button variant="ghost" {...(props as object)}>
    {children}
  </Button>
);

describe('Button content contrast warning (#1039)', () => {
  it('warns once below 3:1: the name, both colours and the ratio', () => {
    const warn = spyWarn();
    render(ghost({ className: 'faint' }));
    expect(warn).toHaveBeenCalledTimes(1);
    const message = warnings(warn)[0]!;
    expect(message).toContain('[formrail] <Button> "Save"');
    expect(message).toContain('#c4cdd6');
    expect(message).toContain('#ffffff');
    expect(message).toContain('1.6:1');
    expect(message).toContain('below 3:1');
  });

  it('no warning at the default colours, nor just above 3:1', () => {
    const warn = spyWarn();
    render(ghost({ className: 'dark' }));
    // #949494 on white is 3.03:1, just above the threshold.
    render(ghost({ style: { color: '#949494' } }, 'Edge'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns at 2.85:1 and not at 3.03:1 (the threshold is a ratio of 3)', () => {
    const warn = spyWarn();
    render(ghost({ style: { color: '#949494' } }, 'Just above'));
    expect(warn).not.toHaveBeenCalled();
    render(ghost({ style: { color: '#999999' } }, 'Just below'));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnings(warn)[0]).toContain('"Just below"');
  });

  it('a toggle that is on is compared with the colour around its plate, not with the plate (#1116)', () => {
    const warn = spyWarn();
    const plate = (color: string): Partial<ButtonProps> => ({ pressed: true, style: { color, backgroundColor: color } });
    render(ghost(plate('#1d2d3e'), 'Dark'));
    expect(warn).not.toHaveBeenCalled();
    render(ghost(plate('#c4cdd6'), 'Faint'));
    expect(warnings(warn)).toEqual([expect.stringContaining('#c4cdd6 on the background #ffffff')]);
  });

  it('a toggle that is on is checked also as text and inline: white of yours is a white plate (#1116)', () => {
    const warn = spyWarn();
    const white = { style: { color: '#ffffff' } };
    const button = (props: object, name: string) => render(<Button {...props}>{name}</Button>);
    button({ pressed: true, ...white }, 'Text');
    button({ pressed: true, size: 'inline', ...white }, 'Inline');
    button({ pressed: true, size: 'inline', variant: 'ghost', ...white }, 'Ghost inline');
    expect(warnings(warn)).toEqual(['Text', 'Inline', 'Ghost inline'].map((name) => expect.stringContaining(`"${name}": its content colour #ffffff on the background #ffffff`)));
    warn.mockClear();
    // Off, filled, disabled, or not a toggle: no such plate.
    button({ pressed: false, ...white }, 'Off');
    button({ pressed: false, size: 'inline', ...white }, 'Off inline');
    button({ pressed: true, variant: 'primary', ...white }, 'Filled');
    button({ pressed: true, disabled: true, ...white }, 'Disabled');
    render(
      <Button asChild pressed style={{ color: '#ffffff', backgroundColor: '#1d2d3e' }}>
        <a href="#x">Link</a>
      </Button>,
    );
    expect(warnings(warn).filter((text) => text.includes('content colour'))).toEqual([]);
  });

  describe('a toggle turned off: the look it settles in (#1116)', () => {
    // What jsdom does not have: the transitions of an element, `:active` and `:hover`.
    let running: Record<string, unknown>[];
    let states: string[];
    let frames: FrameRequestCallback[];
    beforeEach(() => {
      [running, states, frames] = [[], [], []];
      (Element.prototype as { getAnimations?: unknown }).getAnimations = function (this: Element) {
        return running.filter((animation) => animation.target === this);
      };
      const matches = Element.prototype.matches;
      vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector) {
        return /^:(active|hover)$/.test(selector) ? states.includes(selector) : matches.call(this, selector);
      });
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    });
    afterEach(() => {
      delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
    });
    const frame = () => frames.splice(0).forEach((callback) => callback(0));
    const transition = (target: Element) => {
      let end!: () => void;
      let cancel!: () => void;
      const finished = new Promise<void>((resolve, reject) => ([end, cancel] = [resolve, () => reject(new Error('cancelled'))]));
      const animation = { target, transitionProperty: 'background-color', finished };
      running.push(animation);
      const stop = (settle: () => void) => async () => {
        running.splice(running.indexOf(animation), 1);
        settle();
        // `finished`, `allSettled`, `then`.
        await new Promise((done) => setTimeout(done));
      };
      return { end: stop(end), cancel: stop(cancel) };
    };
    const INK = '#1d2d3e';
    const WHITE = { color: INK, backgroundColor: '#ffffff' };
    const PLATE = { color: INK, backgroundColor: INK };
    const ui = (pressed: boolean, style: object, rest: object = {}) => <div className="panel">{ghost({ pressed, style, ...rest })}</div>;
    const own = (view: ReturnType<typeof render>) => view.getByRole('button');
    const FAILS = [expect.stringContaining(`${INK} on the background ${INK}`)];

    it('waits for the transition of the button or of what is around it, ended or cancelled; an animation is not waited for', async () => {
      const warn = spyWarn();
      const view = render(ui(true, PLATE));
      for (const target of [own(view), own(view).parentElement!]) {
        for (const how of ['end', 'cancel'] as const) {
          view.rerender(ui(true, PLATE));
          const moving = transition(target);
          // Off, and still the colour of the plate.
          view.rerender(ui(false, PLATE));
          expect(warn).not.toHaveBeenCalled();
          own(view).style.backgroundColor = '#ffffff';
          await moving[how]();
          expect(warn).not.toHaveBeenCalled();
          own(view).style.backgroundColor = INK;
        }
      }
      // A true one: the same colour once the transition has ended, and next to a keyframe animation that does not end.
      running.push({ target: own(view), animationName: 'pulse', finished: new Promise(() => undefined) });
      view.rerender(ui(true, PLATE));
      const moving = transition(own(view));
      view.rerender(ui(false, PLATE));
      expect(warn).not.toHaveBeenCalled();
      await moving.end();
      expect(warnings(warn)).toEqual(FAILS);
    });

    it('a transition that ends after the button is on again, or gone, reads nothing', async () => {
      const warn = spyWarn();
      const view = render(ui(true, PLATE));
      let moving = transition(own(view));
      view.rerender(ui(false, PLATE));
      view.rerender(ui(true, PLATE));
      await moving.end();
      expect(warn).not.toHaveBeenCalled();
      moving = transition(own(view));
      view.rerender(ui(false, PLATE));
      view.unmount();
      await moving.end();
      expect(warn).not.toHaveBeenCalled();
    });

    it('held down it waits for the release; a toggle that is on does not', () => {
      const warn = spyWarn();
      states = [':active'];
      const view = render(ui(true, { color: '#f4f6f8' }));
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockClear();
      view.rerender(ui(false, PLATE));
      frame();
      frame();
      expect(warn).not.toHaveBeenCalled();
      states = [];
      frame();
      expect(warnings(warn)).toEqual(FAILS);
      expect(frames).toEqual([]);
    });

    it('open it waits until it is closed', () => {
      const warn = spyWarn();
      const menu = (state: string) => ({ 'aria-haspopup': 'menu', 'data-state': state });
      const view = render(ui(true, PLATE, menu('open')));
      view.rerender(ui(false, PLATE, menu('open')));
      expect(warn).not.toHaveBeenCalled();
      view.rerender(ui(false, PLATE, menu('closed')));
      expect(warnings(warn)).toEqual(FAILS);
      // On, the plate is there anyway: nothing to wait for.
      warn.mockClear();
      view.rerender(ui(true, { color: '#f4f6f8' }, menu('open')));
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('under the pointer it is read now and when the pointer leaves, once, and no more when it is gone', () => {
      const warn = spyWarn();
      states = [':hover'];
      const view = render(ui(false, WHITE));
      const leave = () => own(view).dispatchEvent(new Event('pointerleave'));
      const button = own(view);
      states = [];
      button.style.backgroundColor = INK;
      expect(warn).not.toHaveBeenCalled();
      leave();
      frame();
      expect(warnings(warn)).toEqual(FAILS);
      leave();
      expect(frames).toEqual([]);
      // Read at once too.
      states = [':hover'];
      warn.mockClear();
      view.rerender(ui(false, { color: '#f4f6f8', backgroundColor: '#fefefe' }, { className: 'next' }));
      expect(warn).toHaveBeenCalledTimes(1);
      view.unmount();
      button.dispatchEvent(new Event('pointerleave'));
      expect(frames).toEqual([]);
    });
  });

  it('walks the ancestors to the first opaque background', () => {
    const warn = spyWarn();
    // #c4cdd6 on a #f4f6f8 panel: ~1.5:1; on the page surface (white) it is 1.6:1: the ratios tell which one was read.
    render(
      <div className="panel">
        <div>
          <div>{ghost({ className: 'faint' })}</div>
        </div>
      </div>,
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnings(warn)[0]).toContain('#f4f6f8');
    expect(warnings(warn)[0]).toContain('1.5:1');
  });

  it('takes --color-rop-surface when no ancestor has an opaque background', () => {
    const warn = spyWarn();
    document.documentElement.style.setProperty('--color-rop-surface', '#202020');
    render(ghost({ className: 'dark' }));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnings(warn)[0]).toContain('#202020');
  });

  it('a background that cannot be known gives no warning: an image or gradient, a semi-transparent colour', () => {
    const warn = spyWarn();
    render(<div className="gradient">{ghost({ className: 'faint' }, 'Gradient')}</div>);
    render(<div className="half">{ghost({ className: 'faint' }, 'Half')}</div>);
    expect(warn).not.toHaveBeenCalled();
  });

  it('disabled buttons are not checked (disabled, aria-disabled and an unavailable reason)', () => {
    const warn = spyWarn();
    render(ghost({ className: 'faint', disabled: true }, 'Native'));
    render(ghost({ className: 'faint', 'aria-disabled': true }, 'Aria'));
    render(ghost({ className: 'faint', disabledReason: 'Select a record' }, 'Reason'));
    expect(warn).not.toHaveBeenCalled();
  });

  it('only the transparent family is checked', () => {
    const warn = spyWarn();
    for (const variant of ['primary', 'danger', 'secondary'] as const) {
      render(
        <Button variant={variant} className="faint">
          {variant}
        </Button>,
      );
    }
    render(
      <Button variant="ghost" size="inline" className="faint">
        Inline
      </Button>,
    );
    expect(warn).not.toHaveBeenCalled();
    // A filled variant stays out even when it is icon-only: its focus line is not in the colour of its content.
    for (const variant of ['primary', 'danger'] as const) {
      render(
        <Button variant={variant} size="icon-sm" aria-label={variant} className="faint">
          <svg />
        </Button>,
      );
    }
    expect(warn).not.toHaveBeenCalled();
    // An icon-only button is of the family, whatever its variant but the filled ones.
    render(
      <Button size="icon-sm" aria-label="Close" className="faint">
        <svg />
      </Button>,
    );
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnings(warn)[0]).toContain('"Close"');
  });

  it('one warning per button and colour: a re-render repeats nothing, another failing colour adds one', () => {
    const warn = spyWarn();
    const { rerender } = render(ghost({ className: 'faint' }));
    rerender(ghost({ className: 'faint' }));
    rerender(ghost({ className: 'faint', title: 'again' }));
    expect(warn).toHaveBeenCalledTimes(1);
    rerender(ghost({ className: 'fainter' }));
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warnings(warn)[1]).toContain('#d7dee5');
  });

  it('the check runs again on a class change and the same pair of colours is not warned twice', () => {
    const warn = spyWarn();
    const { rerender } = render(ghost({ className: 'faint' }));
    expect(warn).toHaveBeenCalledTimes(1);
    // Another class, the same colour on the same background: the effect runs again, the pair is already known.
    rerender(ghost({ className: 'faint-twin' }));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('runs after mount and on class change only, not on every render', () => {
    const warn = spyWarn();
    const getComputed = vi.spyOn(window, 'getComputedStyle');
    const { rerender } = render(ghost({ className: 'dark' }));
    const afterMount = getComputed.mock.calls.length;
    expect(afterMount).toBeGreaterThan(0);
    rerender(ghost({ className: 'dark', title: 'one' }));
    rerender(ghost({ className: 'dark', title: 'two' }));
    expect(getComputed.mock.calls.length).toBe(afterMount);
    rerender(ghost({ className: 'faint' }));
    expect(getComputed.mock.calls.length).toBeGreaterThan(afterMount);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a button whose own name is an aria-labelledby is named by that element', () => {
    const warn = spyWarn();
    render(
      <>
        <span id="lbl">Close panel</span>
        <Button size="icon-md" aria-labelledby="lbl" className="faint">
          <svg />
        </Button>
      </>,
    );
    expect(warnings(warn)[0]).toContain('"Close panel"');
  });

  it('an unreadable colour gives no warning and no exception (jsdom without a colour)', () => {
    const warn = spyWarn();
    expect(() => render(ghost({ style: { color: 'currentcolor' } }))).not.toThrow();
    expect(() => render(ghost({ style: { color: 'rgba(0, 0, 0, 0.3)' } }))).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the ref contract and changes nothing in the DOM', () => {
    spyWarn();
    const object = createRef<HTMLElement>();
    const { getByRole, rerender } = render(ghost({ ref: object } as object));
    expect(object.current).toBe(getByRole('button'));
    const callback = vi.fn();
    rerender(ghost({ ref: callback } as object));
    expect(callback).toHaveBeenCalledWith(getByRole('button'));
    // asChild takes the same ref.
    const link = createRef<HTMLElement>();
    const second = render(
      <Button variant="ghost" asChild ref={link}>
        <a href="#x">Link</a>
      </Button>,
    );
    expect(link.current).toBe(second.getByRole('link'));
  });
});
