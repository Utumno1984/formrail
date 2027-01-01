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
