import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, StrictMode, Suspense, startTransition, useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Field, type FieldStateProps } from '../field/Field';
import { FOCUS_RING_INSET, FOCUS_RING_INVALID, FOCUS_RING_OUTSET } from '../internal/focus-ring';
import { NumberInput, type NumberInputProps } from './NumberInput';

afterEach(cleanup);

const spin = (name = 'Quantity') => screen.getByRole('spinbutton', { name });

function Controlled(props: Omit<NumberInputProps, 'value'> & { initial?: number | undefined }) {
  const { initial, onValueChange, ...rest } = props;
  const [value, setValue] = useState<number | undefined>(initial);
  return (
    <NumberInput
      aria-label="Quantity"
      {...rest}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange?.(next);
      }}
    />
  );
}

describe('NumberInput: Field wiring', () => {
  it('takes id, merged aria-describedby, aria-invalid, aria-required and data-rop-name from the Field; named by its label', () => {
    render(
      <>
        <span id="own-help">Own</span>
        <Field label="Quantity" name="qty" error="Too many." help="Units." required id="f">
          <NumberInput aria-describedby="own-help" />
        </Field>
      </>,
    );
    const input = spin();
    expect(input.id).toBe('f');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAttribute('data-rop-name', 'qty');
    // #729: the Field's messages in the order shown: the help, then the error.
    expect(input).toHaveAccessibleDescription('Units. Too many. Own');
    expect(input).not.toHaveAttribute('name');
  });

  it.each(['forced', 'locked'] as const)('%s: readOnly, aria-readonly, reason described', (state) => {
    render(
      <Field label="Quantity" state={state} stateReason="Set by contract.">
        <NumberInput defaultValue={3} />
      </Field>,
    );
    const input = spin();
    expect(input).toHaveAttribute('readonly');
    expect(input).toHaveAttribute('aria-readonly', 'true');
    expect(input).toHaveAccessibleDescription('Set by contract.');
    expect(input).toBeEnabled();
  });

  it('disabled: native disabled input and steppers', () => {
    render(
      <Field label="Quantity" state="disabled">
        <NumberInput defaultValue={3} />
      </Field>,
    );
    expect(spin()).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease' })).toBeDisabled();
  });
});

describe('NumberInput: spinbutton ARIA', () => {
  it('aria-valuenow / valuemin / valuemax / valuetext in the locale format', () => {
    render(<NumberInput aria-label="Quantity" locale="it-IT" defaultValue={12.5} min={0} max={100} />);
    const input = spin();
    expect(input).toHaveAttribute('aria-valuenow', '12.5');
    expect(input).toHaveAttribute('aria-valuemin', '0');
    expect(input).toHaveAttribute('aria-valuemax', '100');
    expect(input).toHaveAttribute('aria-valuetext', '12,5');
    expect(input).toHaveValue('12,5');
    expect(input).toHaveAttribute('type', 'text');
  });

  it('empty: no aria-valuenow / valuetext; no limits: no valuemin / valuemax', () => {
    render(<NumberInput aria-label="Quantity" />);
    const input = spin();
    for (const attr of ['aria-valuenow', 'aria-valuetext', 'aria-valuemin', 'aria-valuemax']) expect(input).not.toHaveAttribute(attr);
    expect(input).toHaveValue('');
  });

  it('inputMode: numeric for an integer step with min >= 0, decimal otherwise', () => {
    const { rerender } = render(<NumberInput aria-label="Quantity" min={0} />);
    expect(spin()).toHaveAttribute('inputmode', 'numeric');
    rerender(<NumberInput aria-label="Quantity" min={0} step={0.5} />);
    expect(spin()).toHaveAttribute('inputmode', 'decimal');
    rerender(<NumberInput aria-label="Quantity" />);
    expect(spin()).toHaveAttribute('inputmode', 'decimal');
    rerender(<NumberInput aria-label="Quantity" min={-5} />);
    expect(spin()).toHaveAttribute('inputmode', 'decimal');
  });
});

describe('NumberInput: typing commits on blur and Enter', () => {
  it.each([
    ['it-IT', '12,5'],
    ['it-IT', '12.5'],
    ['en-US', '12.5'],
  ])('%s: "%s" → 12.5 once, on blur, none per keystroke', async (locale, typed) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" locale={locale} onValueChange={onValueChange} />);
    await user.type(spin(), typed);
    expect(onValueChange).not.toHaveBeenCalled();
    await user.tab();
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onValueChange).toHaveBeenCalledWith(12.5);
    expect(spin()).toHaveValue(locale === 'it-IT' ? '12,5' : '12.5');
  });

  it('Enter commits too', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" onValueChange={onValueChange} />);
    await user.type(spin(), '7{Enter}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(7);
    await user.tab();
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it('non-numeric text stays as typed: undefined, then onInvalidInput(text, "unparsable") (#1078)', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const onValueChange = vi.fn((v: number | undefined) => calls.push(`value:${String(v)}`));
    const onInvalidInput = vi.fn((text: string, reason: string) => calls.push(`invalid:${text}:${reason}`));
    render(<NumberInput aria-label="Quantity" defaultValue={4} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    await user.clear(spin());
    await user.type(spin(), '4x');
    expect(spin()).toHaveValue('4x');
    expect(onInvalidInput).not.toHaveBeenCalled();
    await user.tab();
    expect(calls).toEqual(['value:undefined', 'invalid:4x:unparsable']);
    expect(spin()).toHaveValue('4x');
    expect(spin()).not.toHaveAttribute('aria-valuenow');
  });

  it.each(['-', '1.234,56', '+3', '1e3'])('"%s" is not valid (it-IT): kept, reported as unparsable', async (typed) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    render(<NumberInput aria-label="Quantity" locale="it-IT" defaultValue={2} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    await user.clear(spin());
    await user.type(spin(), typed);
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith(typed, 'unparsable');
    expect(spin()).toHaveValue(typed);
  });

  it('a negative number without min is accepted', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" onValueChange={onValueChange} />);
    await user.type(spin(), '-3{Enter}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(-3);
  });

  it('emptying the text and leaving gives exactly onValueChange(undefined)', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={5} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(spin()).toHaveValue('');
    expect(spin()).not.toHaveAttribute('aria-valuenow');
  });

  it('retyping the same value calls nothing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={5} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '5');
    await user.tab();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a typed value is not rounded to the step', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" locale="it-IT" step={0.5} onValueChange={onValueChange} />);
    await user.type(spin(), '12,37');
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(12.37);
  });
});

describe('NumberInput: limits', () => {
  it('typed 150 with max 100 and -5 with min 0 stay as typed: undefined, then out-of-range (#1078)', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith('150', 'out-of-range');
    expect(spin()).toHaveValue('150');
    expect(spin()).not.toHaveAttribute('aria-valuenow');
    await user.clear(spin());
    await user.type(spin(), '-5');
    await user.tab();
    // Already `undefined`: no second value call, the new text is reported.
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onInvalidInput).toHaveBeenLastCalledWith('-5', 'out-of-range');
    expect(onInvalidInput).toHaveBeenCalledTimes(2);
    expect(spin()).toHaveValue('-5');
  });

  it('the limits themselves are in range: 100 and 0 are accepted with no onInvalidInput', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    await user.clear(spin());
    await user.type(spin(), '100{Enter}');
    await user.clear(spin());
    await user.type(spin(), '0{Enter}');
    expect(onValueChange.mock.calls).toEqual([[100], [0]]);
    expect(onInvalidInput).not.toHaveBeenCalled();
  });

  it('an external value outside the limits is shown as it is, with no echo', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" min={0} max={100} value={150} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('150');
    expect(spin()).toHaveAttribute('aria-valuenow', '150');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
  });

  it('min > max: warns in dev, min wins (the only number in range), no exception', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    render(<NumberInput aria-label="Quantity" min={10} max={5} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('min (10) is greater than max (5)'));
    await user.type(spin(), '7{Enter}');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith('7', 'out-of-range');
    await user.clear(spin());
    await user.type(spin(), '10{Enter}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(10);
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
    await user.keyboard('{ArrowUp}');
    expect(onValueChange).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('min === max is a valid (fixed) range: no warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<NumberInput aria-label="Quantity" min={5} max={5} />);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('step %d: warns in dev, 1 is used', async (step) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" step={step} defaultValue={2} onValueChange={onValueChange} />);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not a finite number > 0'));
    await user.click(spin());
    await user.keyboard('{ArrowUp}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(3);
    warn.mockRestore();
  });
});

describe('NumberInput: keyboard', () => {
  const press = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    act(() => {
      spin().dispatchEvent(event);
    });
    return event;
  };

  it('ArrowUp/Down ± step, PageUp/Down ± 10 steps, Home/End → min/max; one call each, default prevented', () => {
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} step={2} initial={50} onValueChange={onValueChange} />);
    const cases: [string, number][] = [
      ['ArrowUp', 52],
      ['ArrowDown', 50],
      ['PageUp', 70],
      ['PageDown', 50],
      ['Home', 0],
      ['End', 100],
    ];
    for (const [key, expected] of cases) {
      onValueChange.mockClear();
      const event = press(key);
      expect(event.defaultPrevented, key).toBe(true);
      expect(onValueChange, key).toHaveBeenCalledExactlyOnceWith(expected);
    }
  });

  it('the limits hold: ArrowUp at max and PageDown near min', () => {
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={10} initial={10} onValueChange={onValueChange} />);
    press('ArrowUp');
    expect(onValueChange).not.toHaveBeenCalled();
    press('PageDown');
    expect(onValueChange).toHaveBeenLastCalledWith(0);
  });

  it('Home/End without min/max do nothing and keep the caret default', () => {
    const onValueChange = vi.fn();
    render(<Controlled initial={5} onValueChange={onValueChange} />);
    expect(press('Home').defaultPrevented).toBe(false);
    expect(press('End').defaultPrevented).toBe(false);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('from empty: ArrowUp/ArrowDown set min when defined, else 0', () => {
    const onValueChange = vi.fn();
    const { unmount } = render(<NumberInput aria-label="Quantity" min={3} onValueChange={onValueChange} />);
    press('ArrowUp');
    expect(onValueChange).toHaveBeenLastCalledWith(3);
    unmount();
    render(<NumberInput aria-label="Quantity" onValueChange={onValueChange} />);
    press('ArrowDown');
    expect(onValueChange).toHaveBeenLastCalledWith(0);
  });

  it('precision: step 0.1 from 0.2 → 0.3; step 0.01 from 19.99 → 20', () => {
    const onValueChange = vi.fn();
    const { unmount } = render(<NumberInput aria-label="Quantity" step={0.1} defaultValue={0.2} onValueChange={onValueChange} />);
    press('ArrowUp');
    expect(onValueChange).toHaveBeenLastCalledWith(0.3);
    expect(spin()).toHaveValue('0.3');
    unmount();
    render(<NumberInput aria-label="Quantity" step={0.01} defaultValue={19.99} onValueChange={onValueChange} />);
    press('ArrowUp');
    expect(onValueChange).toHaveBeenLastCalledWith(20);
  });

  it('a step that lands on zero through floating-point noise shows 0, never -0', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" step={0.07} defaultValue={0.7} onValueChange={onValueChange} />);
    press('PageDown');
    expect(onValueChange).toHaveBeenCalledOnce();
    expect(Object.is(onValueChange.mock.calls[0]![0], 0)).toBe(true);
    expect(spin()).toHaveValue('0');
    expect(spin()).toHaveAttribute('aria-valuetext', '0');
  });

  it('a cleared text is an empty field: the next step starts from min (or 0), not from the old value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { unmount } = render(<NumberInput aria-label="Quantity" min={3} defaultValue={8} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.keyboard('{ArrowUp}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(3);
    unmount();
    onValueChange.mockClear();
    render(<NumberInput aria-label="Quantity" defaultValue={8} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.keyboard('{ArrowUp}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('from empty with only a max below 0, the first step is limited by max', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" max={-5} onValueChange={onValueChange} />);
    press('ArrowUp');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(-5);
  });

  it('a keydown flagged isComposing (no compositionstart seen) neither commits nor steps', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={1} onValueChange={onValueChange} />);
    fireEvent.change(spin(), { target: { value: '5' } });
    fireEvent.keyDown(spin(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(spin(), { key: 'ArrowUp', isComposing: true });
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a step from a pending draft starts from the typed value and commits once', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" locale="it-IT" defaultValue={1} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '7,5');
    await user.keyboard('{ArrowUp}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(8.5);
    await user.tab();
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it('IME: Enter and the arrows during a composition neither commit nor step', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={1} onValueChange={onValueChange} />);
    const input = spin();
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowUp', isComposing: true });
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(onValueChange).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(5);
  });

  it('a consumer onKeyDown that prevents default stops the built-in handling', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={1} onValueChange={onValueChange} onKeyDown={(e) => e.preventDefault()} />);
    fireEvent.keyDown(spin(), { key: 'ArrowUp' });
    expect(onValueChange).not.toHaveBeenCalled();
  });
});

describe('NumberInput: steppers', () => {
  it('click ± step, the focus stays on the input; named Increase / Decrease, out of the tab order', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled initial={5} step={0.5} onValueChange={onValueChange} />);
    const inc = screen.getByRole('button', { name: 'Increase' });
    const dec = screen.getByRole('button', { name: 'Decrease' });
    expect(inc).toHaveAttribute('tabindex', '-1');
    expect(dec).toHaveAttribute('type', 'button');
    await user.click(spin());
    await user.click(inc);
    expect(onValueChange).toHaveBeenLastCalledWith(5.5);
    expect(spin()).toHaveFocus();
    await user.click(dec);
    await user.click(dec);
    expect(onValueChange).toHaveBeenLastCalledWith(4.5);
    expect(spin()).toHaveFocus();
    expect(onValueChange).toHaveBeenCalledTimes(3);
  });

  it('disabled at the limit, and a click there does nothing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled initial={1} min={0} max={1} onValueChange={onValueChange} />);
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Increase' }));
    expect(onValueChange).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Decrease' }));
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(0);
    expect(screen.getByRole('button', { name: 'Decrease' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase' })).toBeEnabled();
  });

  it('a press on the steppers (a disabled one included, which lets it through to its group) never takes the focus', () => {
    render(<NumberInput aria-label="Quantity" defaultValue={1} max={1} />);
    const inc = screen.getByRole('button', { name: 'Increase' });
    expect(inc).toBeDisabled();
    expect(inc).toHaveClass('disabled:pointer-events-none');
    // fireEvent returns false when the default action was prevented.
    expect(fireEvent.mouseDown(inc.parentElement!)).toBe(false);
    expect(fireEvent.mouseDown(screen.getByRole('button', { name: 'Decrease' }))).toBe(false);
  });

  it('labels rename the buttons', () => {
    render(<NumberInput aria-label="Quantity" labels={{ increment: 'Aumenta' }} />);
    expect(screen.getByRole('button', { name: 'Aumenta' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Decrease' })).toBeInTheDocument();
  });

  it('a stepper click while typing starts from the draft', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={1} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '9');
    await user.click(screen.getByRole('button', { name: 'Increase' }));
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(10);
    expect(spin()).toHaveValue('10');
  });
});

describe('NumberInput: a committed text that is not accepted (#1078)', () => {
  it('out of range: onValueChange(undefined) comes before onInvalidInput, each once; Tab after Enter reports nothing more', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    render(
      <Controlled
        min={0}
        max={100}
        initial={7}
        onValueChange={(v) => calls.push(`value:${String(v)}`)}
        onInvalidInput={(text, reason) => calls.push(`invalid:${text}:${reason}`)}
      />,
    );
    await user.clear(spin());
    await user.type(spin(), '150');
    expect(calls).toEqual([]);
    await user.keyboard('{Enter}');
    expect(calls).toEqual(['value:undefined', 'invalid:150:out-of-range']);
    await user.tab();
    // Focusing the kept text again and leaving without typing commits nothing either.
    await user.click(spin());
    await user.tab();
    expect(calls).toEqual(['value:undefined', 'invalid:150:out-of-range']);
    expect(spin()).toHaveValue('150');
  });

  it('a decimal just past the limit is out of range, not rounded in (100.5 with max 100)', async () => {
    const user = userEvent.setup();
    const onInvalidInput = vi.fn();
    render(<NumberInput aria-label="Quantity" max={100} onInvalidInput={onInvalidInput} />);
    await user.type(spin(), '100.5{Enter}');
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith('100.5', 'out-of-range');
  });

  it('without onInvalidInput the text is still kept and the value is undefined', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { container } = render(
      <form>
        <NumberInput aria-label="Quantity" name="qty" defaultValue={5} max={10} onValueChange={onValueChange} />
      </form>,
    );
    await user.clear(spin());
    await user.type(spin(), '50');
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(spin()).toHaveValue('50');
    expect(new FormData(container.querySelector('form')!).get('qty')).toBe('');
  });

  it('a parent that keeps its value refuses the undefined: the text stays (#1085)', async () => {
    const user = userEvent.setup();
    const onInvalidInput = vi.fn();
    render(<NumberInput aria-label="Quantity" value={40} max={100} onValueChange={() => {}} onInvalidInput={onInvalidInput} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith('150', 'out-of-range');
    expect(spin()).toHaveValue('150');
  });

  it('a value set from outside replaces the kept text, and a later undefined from outside shows an empty field', () => {
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const props = { 'aria-label': 'Quantity', max: 100, onValueChange, onInvalidInput };
    const { rerender } = render(<NumberInput {...props} value={undefined} />);
    fireEvent.change(spin(), { target: { value: '150' } });
    fireEvent.blur(spin());
    expect(spin()).toHaveValue('150');
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith('150', 'out-of-range');
    rerender(<NumberInput {...props} value={8} />);
    expect(spin()).toHaveValue('8');
    rerender(<NumberInput {...props} value={undefined} />);
    expect(spin()).toHaveValue('');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it('emptying the kept text and leaving gives an empty field with no further call', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={5} max={10} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    await user.clear(spin());
    await user.type(spin(), '50{Enter}');
    await user.clear(spin());
    await user.tab();
    expect(spin()).toHaveValue('');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it('a valid text after a kept one is accepted, and the kept text is gone for good', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled max={10} initial={5} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '50{Enter}');
    await user.clear(spin());
    await user.type(spin(), '9{Enter}');
    expect(onValueChange.mock.calls).toEqual([[undefined], [9]]);
    expect(spin()).toHaveValue('9');
  });

  it('a pending draft dropped by a blocked Field reports nothing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    function Harness({ locked }: { locked: boolean }) {
      return (
        <Field label="Quantity" {...((locked ? { state: 'locked', stateReason: 'Locked.' } : {}) as FieldStateProps)}>
          <NumberInput defaultValue={1} max={10} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />
        </Field>
      );
    }
    const { rerender } = render(<Harness locked={false} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    rerender(<Harness locked />);
    await user.tab();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).not.toHaveBeenCalled();
    expect(spin()).toHaveValue('1');
  });

  it('an external value outside the limits, at mount and after a change, reports nothing (no echo)', () => {
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const props = { 'aria-label': 'Quantity', min: 0, max: 100, onValueChange, onInvalidInput };
    const { rerender } = render(<NumberInput {...props} value={150} />);
    rerender(<NumberInput {...props} value={-3} />);
    rerender(<NumberInput {...props} value={undefined} />);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).not.toHaveBeenCalled();
  });

  it('form.reset() drops a kept text and shows defaultValue', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <form>
        <Field label="Quantity" name="qty">
          <NumberInput defaultValue={4} max={10} />
        </Field>
      </form>,
    );
    await user.clear(spin());
    await user.type(spin(), '50{Enter}');
    expect(spin()).toHaveValue('50');
    act(() => {
      container.querySelector('form')!.reset();
      vi.runAllTimers();
    });
    expect(spin()).toHaveValue('4');
    vi.useRealTimers();
  });

  it('a step or Home/End the parent does not apply drops the kept text: the field shows the value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    // A parent that never changes its `undefined` value.
    render(<NumberInput aria-label="Quantity" value={undefined} min={0} max={100} onValueChange={onValueChange} />);
    await user.type(spin(), '150{Enter}');
    expect(spin()).toHaveValue('150');
    await user.keyboard('{ArrowDown}');
    expect(onValueChange).toHaveBeenLastCalledWith(100);
    expect(spin()).toHaveValue('');
    await user.type(spin(), '-5{Enter}');
    expect(spin()).toHaveValue('-5');
    await user.keyboard('{End}');
    expect(onValueChange).toHaveBeenLastCalledWith(100);
    expect(spin()).toHaveValue('');
  });

  it('form.reset() drops a kept text of a controlled field too: the field shows the value', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { container } = render(
      <form>
        <NumberInput aria-label="Quantity" value={undefined} max={10} onValueChange={() => {}} />
      </form>,
    );
    await user.type(spin(), '50{Enter}');
    expect(spin()).toHaveValue('50');
    act(() => {
      container.querySelector('form')!.reset();
      vi.runAllTimers();
    });
    expect(spin()).toHaveValue('');
    vi.useRealTimers();
  });

  it('Home/End replace a kept text with the limit', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" min={0} max={100} defaultValue={5} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '150{Enter}');
    await user.keyboard('{Home}');
    expect(spin()).toHaveValue('0');
    expect(onValueChange).toHaveBeenLastCalledWith(0);
  });
});

describe('NumberInput: the steppers start from the same value as the keys (#1078)', () => {
  const inc = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Increase' });
  const dec = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Decrease' });

  it('committed 100, draft 50: Increase is enabled and a click gives 51, like ArrowUp', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={100} onValueChange={onValueChange} />);
    expect(inc()).toBeDisabled();
    await user.clear(spin());
    await user.type(spin(), '50');
    expect(inc()).toBeEnabled();
    await user.click(inc());
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(51);
    expect(spin()).toHaveValue('51');
    expect(spin()).toHaveFocus();
  });

  it('committed 100, draft 50: ArrowUp gives 51', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={100} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '50{ArrowUp}');
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(51);
  });

  it('committed 0, draft 50: Decrease is enabled and gives 49, like ArrowDown', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={0} onValueChange={onValueChange} />);
    expect(dec()).toBeDisabled();
    await user.clear(spin());
    await user.type(spin(), '50');
    expect(dec()).toBeEnabled();
    await user.click(dec());
    expect(onValueChange.mock.calls).toEqual([[49]]);
    // Back to a committed 0, then the same draft with the key.
    await user.keyboard('{Home}');
    await user.clear(spin());
    await user.type(spin(), '50{ArrowDown}');
    expect(onValueChange.mock.calls).toEqual([[49], [0], [49]]);
  });

  it('draft 150 above max 100: Increase disabled; Decrease and ArrowUp give 100 (steps are clamped)', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    expect(inc()).toBeDisabled();
    expect(dec()).toBeEnabled();
    await user.click(dec());
    expect(onValueChange).toHaveBeenLastCalledWith(100);
    await user.clear(spin());
    await user.type(spin(), '150{ArrowUp}');
    expect(onValueChange.mock.calls).toEqual([[100]]);
    expect(spin()).toHaveValue('100');
  });

  it('draft -5 below min 0: Decrease disabled; Increase gives 0', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '-5');
    expect(dec()).toBeDisabled();
    expect(inc()).toBeEnabled();
    await user.click(inc());
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('committed text 150 (not accepted): Increase disabled, Decrease gives 100 and the text shows it', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    expect(spin()).toHaveValue('150');
    expect(inc()).toBeDisabled();
    expect(dec()).toBeEnabled();
    await user.click(dec());
    expect(onValueChange.mock.calls).toEqual([[undefined], [100]]);
    expect(spin()).toHaveValue('100');
  });

  it('committed text -5 (not accepted): Decrease disabled, ArrowUp gives 0', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '-5{Enter}');
    expect(dec()).toBeDisabled();
    await user.keyboard('{ArrowUp}');
    expect(onValueChange.mock.calls).toEqual([[undefined], [0]]);
  });

  it('a text not a number (draft or committed) steps from the committed value or, when there is none, from the start', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={100} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), 'abc');
    // Draft not a number: the committed 100 is the base.
    expect(inc()).toBeDisabled();
    await user.keyboard('{Enter}');
    // Committed and not accepted: the value is undefined, the next step starts from min.
    expect(inc()).toBeEnabled();
    expect(dec()).toBeEnabled();
    await user.click(inc());
    expect(onValueChange.mock.calls).toEqual([[undefined], [0]]);
  });

  it('a draft that is not a number over a kept 150 still steps from 150', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={50} onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '150{Enter}');
    await user.type(spin(), 'x');
    expect(spin()).toHaveValue('150x');
    expect(inc()).toBeDisabled();
    await user.keyboard('{ArrowDown}');
    expect(onValueChange).toHaveBeenLastCalledWith(100);
  });

  it('an emptied draft enables both steppers; the first step sets min', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Controlled min={0} max={100} initial={100} onValueChange={onValueChange} />);
    await user.clear(spin());
    expect(inc()).toBeEnabled();
    expect(dec()).toBeEnabled();
    await user.click(inc());
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('the disabled state follows each keystroke and the focus never leaves the input', async () => {
    const user = userEvent.setup();
    render(<Controlled min={0} max={100} initial={50} />);
    await user.clear(spin());
    const states: string[] = [];
    const record = () => states.push(`${(spin() as HTMLInputElement).value}:${inc().disabled ? 'off' : 'on'}`);
    for (const key of ['1', '0', '0']) {
      await user.keyboard(key);
      record();
      expect(spin()).toHaveFocus();
    }
    await user.keyboard('{Backspace}');
    record();
    expect(states).toEqual(['1:on', '10:on', '100:off', '10:on']);
    expect(spin()).toHaveFocus();
  });
});

describe('NumberInput: forced / locked block every channel', () => {
  it.each(['forced', 'locked'] as const)('%s: typing, paste, keys and steppers change nothing', async (state) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Field label="Quantity" state={state} stateReason="Set by contract.">
        <NumberInput defaultValue={5} min={0} max={10} onValueChange={onValueChange} />
      </Field>,
    );
    const input = spin();
    await user.click(input);
    expect(input).toHaveFocus();
    await user.type(input, '9');
    await user.paste('7');
    for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Enter']) await user.keyboard(`{${key}}`);
    // A synthetic change (what a script or an extension could fire) is ignored too.
    fireEvent.change(input, { target: { value: '3' } });
    expect(input).toHaveValue('5');
    fireEvent.blur(input);
    const inc = screen.getByRole('button', { name: 'Increase' });
    const dec = screen.getByRole('button', { name: 'Decrease' });
    expect(inc).toBeDisabled();
    expect(dec).toBeDisabled();
    fireEvent.click(inc);
    fireEvent.click(dec);
    await user.tab();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(input).toHaveValue('5');
  });

  it('disabled outside a Field disables the steppers too', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" disabled defaultValue={5} min={0} max={10} onValueChange={onValueChange} />);
    expect(spin()).toBeDisabled();
    const inc = screen.getByRole('button', { name: 'Increase' });
    const dec = screen.getByRole('button', { name: 'Decrease' });
    expect(inc).toBeDisabled();
    expect(dec).toBeDisabled();
    fireEvent.click(inc);
    fireEvent.click(dec);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(spin()).toHaveValue('5');
  });

  it('readOnly outside a Field blocks the keys and the steppers too', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" readOnly defaultValue={5} onValueChange={onValueChange} />);
    fireEvent.keyDown(spin(), { key: 'ArrowUp' });
    expect(screen.getByRole('button', { name: 'Increase' })).toBeDisabled();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('a Field that becomes locked during a draft drops the draft on blur', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    function Harness({ locked }: { locked: boolean }) {
      return (
        <Field label="Quantity" {...((locked ? { state: 'locked', stateReason: 'Locked.' } : {}) as FieldStateProps)}>
          <NumberInput defaultValue={1} onValueChange={onValueChange} />
        </Field>
      );
    }
    const { rerender } = render(<Harness locked={false} />);
    await user.clear(spin());
    await user.type(spin(), '42');
    rerender(<Harness locked />);
    await user.tab();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(spin()).toHaveValue('1');
  });
});

describe('NumberInput: no echo and absent values (§1.13.1)', () => {
  const ABSENT: [string, Partial<NumberInputProps>][] = [
    ['undefined', { value: undefined }],
    ['null', { value: null as unknown as undefined }],
    ['NaN', { value: Number.NaN }],
    ['missing', {}],
  ];

  it.each(ABSENT)('%s at mount and after a change: no callback, empty', (_, absent) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onValueChange = vi.fn();
    const { rerender } = render(<NumberInput aria-label="Quantity" {...absent} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('');
    rerender(<NumberInput aria-label="Quantity" value={7} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('7');
    rerender(<NumberInput aria-label="Quantity" {...absent} onValueChange={onValueChange} />);
    if ('value' in absent) expect(spin()).toHaveValue('');
    expect(onValueChange).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])('%d is shown empty with a dev warning', (bad) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(<NumberInput aria-label="Quantity" value={bad} onValueChange={() => {}} />);
    expect(spin()).toHaveValue('');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('is not a finite number: shown as empty'));
    warn.mockRestore();
  });

  it('value={undefined} is controlled-empty, not uncontrolled: a commit is reported but the text follows the prop', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" value={undefined} onValueChange={onValueChange} />);
    await user.type(spin(), '5');
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(5);
    // The parent did not update `value`: the field stays empty.
    expect(spin()).toHaveValue('');
    expect(spin()).not.toHaveAttribute('aria-valuenow');
  });

  it('floating-point noise from outside is shown as Intl formats it and not echoed', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" locale="it-IT" value={0.1 + 0.2} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('0,30000000000000004');
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('an external change while typing keeps the draft; without a draft the text follows at once', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { rerender } = render(<NumberInput aria-label="Quantity" value={1} onValueChange={onValueChange} />);
    rerender(<NumberInput aria-label="Quantity" value={2} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('2');
    await user.clear(spin());
    await user.type(spin(), '33');
    rerender(<NumberInput aria-label="Quantity" value={4} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('33');
    await user.tab();
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(33);
  });

  it('a locale change reformats the text with no callback', () => {
    const onValueChange = vi.fn();
    const { rerender } = render(<NumberInput aria-label="Quantity" locale="en-US" value={1.5} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('1.5');
    rerender(<NumberInput aria-label="Quantity" locale="de-DE" value={1.5} onValueChange={onValueChange} />);
    expect(spin()).toHaveValue('1,5');
    expect(spin()).toHaveAttribute('aria-valuetext', '1,5');
    expect(onValueChange).not.toHaveBeenCalled();
  });

  const EMPTY_VALUES: [string, Partial<NumberInputProps>][] = [
    ['undefined', { value: undefined }],
    ['null', { value: null as unknown as undefined }],
    ['missing', {}],
  ];
  const PAIRS = EMPTY_VALUES.flatMap((from) => EMPTY_VALUES.filter((to) => to !== from).map((to) => [from[0], to[0], from[1], to[1]] as const));

  it.each(PAIRS)('a kept text (#1085), the value from %s to %s: both are the empty value, the text stays, no callback', async (_from, _to, from, to) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const props = { 'aria-label': 'Quantity', max: 100, onValueChange, onInvalidInput };
    const { rerender } = render(<NumberInput {...props} {...from} />);
    await user.type(spin(), '150');
    await user.tab();
    rerender(<NumberInput {...props} {...to} />);
    expect(spin()).toHaveValue('150');
    rerender(<NumberInput {...props} {...from} />);
    expect(spin()).toHaveValue('150');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it.each(EMPTY_VALUES)('a kept text over a value the parent kept, then the value %s from outside: the empty value, the text stays (#1085)', async (_name, absent) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const props = { 'aria-label': 'Quantity', max: 100, onValueChange, onInvalidInput };
    const { rerender } = render(<NumberInput {...props} value={10} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    rerender(<NumberInput {...props} {...absent} />);
    expect(spin()).toHaveValue('150');
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it.each(EMPTY_VALUES)('dropping a kept text or a draft calls nothing (#1085), value %s', async (_name, absent) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const props = { 'aria-label': 'Quantity', onValueChange, onInvalidInput, ...absent };
    const { rerender } = render(<NumberInput {...props} max={100} />);
    await user.type(spin(), '150');
    await user.tab();
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
    // Decision 3: new limits commit nothing.
    rerender(<NumberInput {...props} max={200} />);
    rerender(<NumberInput {...props} max={300} min={-5} />);
    // Decision 2: a block drops the kept text, then a draft.
    rerender(<NumberInput {...props} max={300} readOnly />);
    expect(spin()).toHaveValue('');
    rerender(<NumberInput {...props} max={300} />);
    await user.type(spin(), '42');
    rerender(<NumberInput {...props} max={300} disabled />);
    expect(spin()).toHaveValue('');
    rerender(<NumberInput {...props} max={300} />);
    fireEvent.blur(spin());
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it('an invalid locale falls back to the runtime default without throwing', () => {
    render(<NumberInput aria-label="Quantity" locale="en_US!!" defaultValue={2} />);
    expect(spin()).toHaveValue(new Intl.NumberFormat().format(2));
  });
});

describe('NumberInput: native form', () => {
  it('a name puts a hidden input with the canonical value; FormData gets "12.5" in it-IT', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <form>
        <Field label="Quantity" name="qty">
          <NumberInput locale="it-IT" />
        </Field>
      </form>,
    );
    const form = container.querySelector('form')!;
    expect(new FormData(form).get('qty')).toBe('');
    await user.type(spin(), '12,5');
    await user.tab();
    expect(new FormData(form).get('qty')).toBe('12.5');
    expect([...new FormData(form).keys()]).toEqual(['qty']);
  });

  it.each(['150', 'abc'])('a kept text that is not accepted ("%s") submits an empty value, never the previous one (#1078)', async (text) => {
    const user = userEvent.setup();
    const { container } = render(
      <form>
        <NumberInput aria-label="Quantity" name="qty" defaultValue={10} min={0} max={100} locale="en-US" />
      </form>,
    );
    const form = container.querySelector('form')!;
    expect(new FormData(form).get('qty')).toBe('10');
    await user.clear(spin());
    await user.type(spin(), text);
    await user.tab();
    expect(spin()).toHaveValue(text);
    expect(new FormData(form).get('qty')).toBe('');
  });

  it('no name, no hidden input', () => {
    const { container } = render(<NumberInput aria-label="Quantity" defaultValue={1} />);
    expect(container.querySelector('input[type="hidden"]')).toBeNull();
  });

  it('own name wins over the Field one; disabled excludes it from FormData', () => {
    const { container, rerender } = render(
      <form>
        <Field label="Quantity" name="field-name">
          <NumberInput name="own" defaultValue={3} />
        </Field>
      </form>,
    );
    expect(new FormData(container.querySelector('form')!).get('own')).toBe('3');
    rerender(
      <form>
        <Field label="Quantity" name="field-name" state="disabled">
          <NumberInput name="own" defaultValue={3} />
        </Field>
      </form>,
    );
    expect(new FormData(container.querySelector('form')!).get('own')).toBeNull();
  });

  it('form.reset() restores defaultValue (text and hidden value) without onValueChange', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onValueChange = vi.fn();
    const { container } = render(
      <form>
        <Field label="Quantity" name="qty">
          <NumberInput defaultValue={4} onValueChange={onValueChange} />
        </Field>
      </form>,
    );
    const form = container.querySelector('form')!;
    await user.click(screen.getByRole('button', { name: 'Increase' }));
    expect(spin()).toHaveValue('5');
    onValueChange.mockClear();
    act(() => {
      form.reset();
      vi.runAllTimers();
    });
    expect(spin()).toHaveValue('4');
    expect(new FormData(form).get('qty')).toBe('4');
    expect(onValueChange).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});

describe('NumberInput: native form reset with a pending draft', () => {
  it('a programmatic form.reset() while typing drops the draft and shows defaultValue', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onValueChange = vi.fn();
    const { container } = render(
      <form>
        <Field label="Quantity" name="qty">
          <NumberInput defaultValue={4} onValueChange={onValueChange} />
        </Field>
      </form>,
    );
    const form = container.querySelector('form')!;
    await user.clear(spin());
    await user.type(spin(), '42');
    expect(spin()).toHaveFocus();
    act(() => {
      form.reset();
      vi.runAllTimers();
    });
    expect(spin()).toHaveValue('4');
    // The draft is gone: leaving the field commits nothing.
    await user.tab();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(new FormData(form).get('qty')).toBe('4');
    vi.useRealTimers();
  });
});

describe('NumberInput: the wheel, refs, classes and leaks', () => {
  it('the wheel never changes the value (focused or not)', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" defaultValue={5} onValueChange={onValueChange} />);
    fireEvent.wheel(spin(), { deltaY: -100 });
    spin().focus();
    fireEvent.wheel(spin(), { deltaY: 100 });
    expect(spin()).toHaveValue('5');
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('ref is the visible input; className wins through cn', () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<NumberInput ref={ref} aria-label="Quantity" className="py-4" size="sm" />);
    expect(ref.current).toBe(spin());
    expect(spin()).toHaveClass('py-4');
    expect(spin()).not.toHaveClass('py-[5px]');
  });

  it('className and style stay on the input; the steppers hang from a zero-width box right after it, inside its end (#1076)', () => {
    render(<NumberInput aria-label="Quantity" className="w-64" style={{ width: 256 }} />);
    expect(spin()).toHaveStyle({ width: '256px' });
    // A width class replaces the default width (the container's), instead of losing to it or winning by source order.
    expect(spin().className.split(' ').filter((c) => c.startsWith('w-'))).toEqual(['w-64']);
    const edge = spin().nextElementSibling!;
    expect(edge).toHaveClass('relative', 'w-0');
    const group = edge.firstElementChild!;
    expect(group).toHaveClass('absolute', 'inset-y-[3px]', 'end-[3px]');
    expect(group).toContainElement(screen.getByRole('button', { name: 'Increase' }));
    // The root is positioned too, but only so that the input paints in the same order as its steppers.
    expect(spin().parentElement).toHaveClass('relative');
    expect(spin().parentElement).not.toHaveClass('w-64');
    expect(spin().parentElement).not.toHaveAttribute('style');
  });

  it('by default the input is as wide as its container, whatever its className', () => {
    render(<NumberInput aria-label="Quantity" className="text-end" />);
    expect(spin()).toHaveClass('w-[var(--rop-fill-max-w,100%)]');
  });

  describe('the width of the field, for the steppers under a finger (#725)', () => {
    const observers: { callback: () => void; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
    beforeEach(() => {
      observers.length = 0;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe = vi.fn();
          disconnect = vi.fn();
          constructor(readonly callback: () => void) {
            observers.push(this);
          }
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    const widthOf = (input: HTMLElement) => input.parentElement!.style.getPropertyValue('--rop-number-input-width');

    it('is the border box of the input, followed without a render, and no longer after the unmount', () => {
      const onRender = vi.fn();
      const { unmount } = render(
        <Profiler id="field" onRender={onRender}>
          <NumberInput aria-label="Quantity" style={{ width: 96 }} />
        </Profiler>,
      );
      expect(observers).toHaveLength(1);
      const [observer] = observers;
      expect(observer!.observe).toHaveBeenCalledExactlyOnceWith(spin(), { box: 'border-box' });
      // Nothing is measured at the mount: the steppers have their full width until the observer calls back.
      expect(widthOf(spin())).toBe('');
      const width = vi.spyOn(spin(), 'offsetWidth', 'get').mockReturnValue(96);
      observer!.callback();
      expect(widthOf(spin())).toBe('96px');
      width.mockReturnValue(160);
      observer!.callback();
      expect(widthOf(spin())).toBe('160px');
      // On the row, which the steppers read too, and not among the styles of the consumer's input.
      expect(spin().getAttribute('style')).toBe('width: 96px;');
      expect(onRender).toHaveBeenCalledTimes(1);
      expect(observer!.disconnect).not.toHaveBeenCalled();
      unmount();
      expect(observer!.disconnect).toHaveBeenCalledTimes(1);
    });

    it('without ResizeObserver nothing is measured and the field works', () => {
      vi.stubGlobal('ResizeObserver', undefined);
      render(<NumberInput aria-label="Quantity" defaultValue={1} />);
      fireEvent.click(screen.getByRole('button', { name: 'Increase' }));
      expect(spin()).toHaveAttribute('aria-valuenow', '2');
      expect(widthOf(spin())).toBe('');
    });
  });

  it.each(['sm', 'md'] as const)('%s: 24px steppers, a 30px row and a 60px end padding, in px so that no root font size shrinks them (#1076)', (size) => {
    render(<NumberInput aria-label="Quantity" size={size} />);
    for (const name of ['Increase', 'Decrease']) expect(screen.getByRole('button', { name })).toHaveClass('min-w-[24px]');
    expect(spin().nextElementSibling).toHaveClass('min-h-[30px]');
    expect(spin()).toHaveClass('pe-[max(3.75rem,60px)]');
  });

  it('inset and invalid focus constants: the line is drawn on the border, red when invalid; a consumer className still wins (#1047)', () => {
    render(
      <Field label="Quantity" error="Too many.">
        <NumberInput />
      </Field>,
    );
    render(<NumberInput aria-label="Price" />);
    render(<NumberInput aria-label="Code" className="focus-visible:-outline-offset-4" />);
    const parts = [...FOCUS_RING_INSET.split(' '), ...FOCUS_RING_INVALID.split(' ')];
    const controls = [spin('Quantity'), spin('Price')];
    expect(controls[0]).toHaveAttribute('aria-invalid', 'true');
    for (const control of controls) {
      for (const part of parts) expect(control, part).toHaveClass(part);
      expect(control).not.toHaveClass('focus-visible:outline-offset-2');
    }
    // The outside ring is gone, and a consumer class still comes last (tailwind-merge drops the replaced offset).
    const custom = spin('Code');
    for (const part of parts.filter((p) => !p.includes('offset'))) expect(custom, part).toHaveClass(part);
    expect(custom.className.split(' ').filter((c) => c.includes('outline-offset'))).toEqual(['focus-visible:-outline-offset-4']);
    for (const control of [...controls, custom]) {
      for (const part of FOCUS_RING_OUTSET.split(' ').filter((p) => p.includes('offset'))) expect(control).not.toHaveClass(part);
    }
  });

  it('no leak of non-DOM props; min/max/step are not attributes of the text input', () => {
    const { container } = render(
      <NumberInput
        aria-label="Quantity"
        name="qty"
        min={0}
        max={10}
        step={2}
        locale="it-IT"
        labels={{ increment: 'Up' }}
        onValueChange={() => {}}
        defaultValue={4}
      />,
    );
    const attributes = Array.from(container.querySelectorAll('*')).flatMap((el) => Array.from(el.attributes, (a) => a.name.toLowerCase()));
    for (const leaked of ['onvaluechange', 'locale', 'labels', 'min', 'max', 'step', 'defaultvalue']) {
      expect(attributes, leaked).not.toContain(leaked);
    }
    expect(spin()).not.toHaveAttribute('name');
  });
});

// --- #1085: a text that was not accepted, under a transition, a block, or new limits ------------------------------------

/**
 * A parent that applies `onValueChange` inside `startTransition`. `gate.hold()` keeps the next transitions from
 * landing (a sibling suspends in them, so React keeps the committed screen) until `gate.release()`: the render with the
 * old value can be looked at. `outside.set` changes the value from outside, at once.
 */
function makeTransitionParent() {
  const gate = { held: false, promise: Promise.resolve(), resolve: () => {} };
  const outside: { set: (value: number | undefined) => void } = { set: () => {} };
  function Gate({ value }: { value: number | undefined }) {
    if (gate.held) throw gate.promise;
    return <output data-testid="value">{String(value)}</output>;
  }
  function Parent(props: Omit<NumberInputProps, 'value'> & { initial?: number | undefined }) {
    const { initial, onValueChange, ...rest } = props;
    const [value, setValue] = useState<number | undefined>(initial);
    outside.set = setValue;
    return (
      <>
        <NumberInput
          aria-label="Quantity"
          {...rest}
          value={value}
          onValueChange={(next) => {
            onValueChange?.(next);
            startTransition(() => setValue(next));
          }}
        />
        <Suspense fallback={null}>
          <Gate value={value} />
        </Suspense>
      </>
    );
  }
  return {
    Parent,
    gate: {
      hold: () => {
        gate.held = true;
        gate.promise = new Promise<void>((resolve) => (gate.resolve = resolve));
      },
      release: async () => {
        gate.held = false;
        await act(async () => gate.resolve());
      },
    },
    setFromOutside: (value: number | undefined) => act(() => outside.set(value)),
    applied: () => screen.getByTestId('value').textContent,
  };
}

describe('NumberInput: a text that was not accepted and the value that follows (#1085, decision 1)', () => {
  it('a parent that applies the value in startTransition: the text that was not accepted stays', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const { Parent, gate, applied } = makeTransitionParent();
    render(<Parent initial={10} max={100} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    gate.hold();
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    // The render with the old value: the parent has not applied `undefined` yet.
    expect(applied()).toBe('10');
    expect(spin()).toHaveValue('150');
    await gate.release();
    expect(applied()).toBe('undefined');
    expect(spin()).toHaveValue('150');
    expect(onValueChange.mock.calls).toEqual([[undefined]]);
    expect(onInvalidInput).toHaveBeenCalledExactlyOnceWith('150', 'out-of-range');
  });

  it('after the transition, a value from outside replaces the kept text', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const { Parent, gate, setFromOutside } = makeTransitionParent();
    render(<Parent initial={10} max={100} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    gate.hold();
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    await gate.release();
    setFromOutside(8);
    expect(spin()).toHaveValue('8');
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it('a kept text, the value applied, then the value from before the commit comes back: the text goes', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const { Parent, gate, setFromOutside, applied } = makeTransitionParent();
    render(<Parent initial={10} max={100} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    gate.hold();
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    await gate.release();
    expect(applied()).toBe('undefined');
    // `acceptTheirs`, a reset to the baseline, a rebase: the value from before the commit, from outside.
    setFromOutside(10);
    expect(spin()).toHaveValue('10');
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(onInvalidInput).toHaveBeenCalledTimes(1);
  });

  it('two commits before the transition lands: the last one wins', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { Parent, gate, applied } = makeTransitionParent();
    render(<Parent initial={10} max={100} onValueChange={onValueChange} />);
    gate.hold();
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    await user.click(spin());
    await user.clear(spin());
    await user.type(spin(), '10');
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[undefined], [10]]);
    expect(spin()).toHaveValue('10');
    await gate.release();
    expect(applied()).toBe('10');
    expect(spin()).toHaveValue('10');
  });

  it('a valid text applied in startTransition: the documented text in the render with the old value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { Parent, gate } = makeTransitionParent();
    render(<Parent initial={10} max={100} onValueChange={onValueChange} />);
    gate.hold();
    await user.clear(spin());
    await user.type(spin(), '42');
    await user.tab();
    // A valid text is never kept: the old value, until the transition lands (documented).
    expect(spin()).toHaveValue('10');
    await gate.release();
    expect(spin()).toHaveValue('42');
    expect(onValueChange.mock.calls).toEqual([[42]]);
  });
});

type Block = 'forced' | 'locked' | 'disabled (Field)' | 'readOnly' | 'disabled';
const BLOCKS: Block[] = ['forced', 'locked', 'disabled (Field)', 'readOnly', 'disabled'];
const fieldStateOf = (block: Block | null): FieldStateProps =>
  block === 'forced' || block === 'locked'
    ? { state: block, stateReason: 'Set by contract.' }
    : block === 'disabled (Field)'
      ? { state: 'disabled' }
      : {};
const ownStateOf = (block: Block | null) => (block === 'readOnly' ? { readOnly: true } : block === 'disabled' ? { disabled: true } : {});

describe('NumberInput: a field that becomes blocked (#1085, decision 2)', () => {
  /** Gets the field to the text state, as the user would. */
  const TEXT_STATES: [string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>][] = [
    [
      'a kept text',
      async (user) => {
        await user.clear(spin());
        await user.type(spin(), '150');
        await user.tab();
      },
    ],
    [
      'a draft',
      async (user) => {
        await user.clear(spin());
        await user.type(spin(), '42');
      },
    ],
    [
      'a kept text emptied and not committed',
      async (user) => {
        await user.clear(spin());
        await user.type(spin(), '150');
        await user.tab();
        await user.clear(spin());
      },
    ],
  ];
  const CASES = [false, true].flatMap((strict) =>
    BLOCKS.flatMap((block) => TEXT_STATES.map(([name, reach]) => [block, name, strict, reach] as const)),
  );

  it.each(CASES)('the field becomes %s with %s (StrictMode: %s): the text goes, the value shows, no callback', async (block, _name, strict, reach) => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    // What the DOM shows when a commit is done, before any effect of that commit runs.
    const atLayout: string[] = [];
    function Probe({ block: current }: { block: Block | null }) {
      useLayoutEffect(() => {
        atLayout.push(`${current ?? 'editable'}:${(document.querySelector('[role="spinbutton"]') as HTMLInputElement).value}`);
      });
      return null;
    }
    function Harness({ block: current }: { block: Block | null }) {
      const tree = (
        <>
          <Field label="Quantity" {...fieldStateOf(current)}>
            <NumberInput value={7} max={100} {...ownStateOf(current)} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />
          </Field>
          <Probe block={current} />
        </>
      );
      return strict ? <StrictMode>{tree}</StrictMode> : tree;
    }
    const { rerender } = render(<Harness block={null} />);
    await reach(user);
    // The text the user left, not the value.
    expect(spin()).not.toHaveValue('7');
    const reported = onInvalidInput.mock.calls.length;
    const changed = onValueChange.mock.calls.length;
    rerender(<Harness block={block} />);
    // The first commit of the blocked field already shows the value: no frame with the text.
    expect(atLayout.filter((entry) => entry.startsWith(`${block}:`))[0]).toBe(`${block}:7`);
    expect(spin()).toHaveValue('7');
    fireEvent.blur(spin());
    rerender(<Harness block={null} />);
    expect(spin()).toHaveValue('7');
    await user.click(spin());
    await user.tab();
    expect(spin()).toHaveValue('7');
    expect(onInvalidInput).toHaveBeenCalledTimes(reported);
    expect(onValueChange).toHaveBeenCalledTimes(changed);
  });
});

describe('NumberInput: limits that change under a kept text (#1085, decision 3)', () => {
  const inc = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Increase' });
  const dec = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Decrease' });

  it('max grows under a kept text: no commit until the next focus loss or Enter; the steppers follow the text', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const props = { 'aria-label': 'Quantity', defaultValue: 10, min: 0, onValueChange, onInvalidInput };
    const { rerender } = render(<NumberInput {...props} max={100} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    expect(inc()).toBeDisabled();
    onValueChange.mockClear();
    rerender(<NumberInput {...props} max={200} />);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(spin()).toHaveValue('150');
    expect(inc()).toBeEnabled();
    expect(dec()).toBeEnabled();
    await user.click(spin());
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[150]]);
    // Still refused by a lower max: nothing is reported again.
    const second = render(<NumberInput {...props} aria-label="Other" max={100} />);
    const other = screen.getByRole('spinbutton', { name: 'Other' });
    await user.clear(other);
    await user.type(other, '150');
    await user.tab();
    onValueChange.mockClear();
    second.rerender(<NumberInput {...props} aria-label="Other" max={120} />);
    await user.click(other);
    await user.tab();
    await user.click(other);
    await user.keyboard('{Enter}');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).toHaveBeenCalledTimes(2);
    expect(other).toHaveValue('150');
  });

  it('limits that change on every render: nothing is called', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    const { rerender } = render(<NumberInput aria-label="Quantity" max={100} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    await user.type(spin(), '150');
    await user.tab();
    onInvalidInput.mockClear();
    for (let i = 0; i < 10; i += 1) {
      rerender(<NumberInput aria-label="Quantity" min={i % 2 ? -i : undefined} max={i % 2 ? 200 + i : 100 - i} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />);
    }
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).not.toHaveBeenCalled();
    expect(spin()).toHaveValue('150');
  });

  it('focus lost during a composition: the next Enter commits', () => {
    const onValueChange = vi.fn();
    render(<NumberInput aria-label="Quantity" onValueChange={onValueChange} />);
    const box = spin();
    fireEvent.compositionStart(box);
    fireEvent.change(box, { target: { value: '12' } });
    // The composition is cut by the focus loss: no compositionend comes.
    fireEvent.blur(box);
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith(12);
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: '13' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onValueChange.mock.calls).toEqual([[12], [13]]);
  });
});

describe('NumberInput: what a commit compares with (#1085)', () => {
  it('a value from outside after a refused text: emptying the field then is reported', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const props = { 'aria-label': 'Quantity', max: 100, onValueChange };
    // A parent that applies nothing by itself: the value changes only from outside.
    const { rerender } = render(<NumberInput {...props} value={10} />);
    await user.clear(spin());
    await user.type(spin(), '150');
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[undefined]]);
    rerender(<NumberInput {...props} value={8} />);
    expect(spin()).toHaveValue('8');
    await user.clear(spin());
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[undefined], [undefined]]);
  });

  it('a form reset forgets the last value emitted: the same commit is reported again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onValueChange = vi.fn();
    const { container } = render(
      <form>
        <NumberInput aria-label="Quantity" value={5} onValueChange={onValueChange} />
      </form>,
    );
    await user.clear(spin());
    await user.type(spin(), '7{Enter}');
    expect(onValueChange.mock.calls).toEqual([[7]]);
    act(() => {
      container.querySelector('form')!.reset();
      vi.runAllTimers();
    });
    await user.clear(spin());
    await user.type(spin(), '7{Enter}');
    expect(onValueChange.mock.calls).toEqual([[7], [7]]);
    vi.useRealTimers();
  });

  it('a form reset forgets the last value emitted: typing the value shown then calls nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onValueChange = vi.fn();
    // A parent that applies nothing: after the reset the field shows 5 again, and 5 is what the parent holds.
    const { container } = render(
      <form>
        <NumberInput aria-label="Quantity" value={5} onValueChange={onValueChange} />
      </form>,
    );
    await user.clear(spin());
    await user.type(spin(), '7{Enter}');
    act(() => {
      container.querySelector('form')!.reset();
      vi.runAllTimers();
    });
    await user.clear(spin());
    await user.type(spin(), '5{Enter}');
    expect(onValueChange.mock.calls).toEqual([[7]]);
    vi.useRealTimers();
  });

  it('a value from outside after a commit: typing that value then calls nothing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const props = { 'aria-label': 'Quantity', onValueChange };
    const { rerender } = render(<NumberInput {...props} value={10} />);
    await user.clear(spin());
    await user.type(spin(), '42');
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[42]]);
    rerender(<NumberInput {...props} value={8} />);
    await user.click(spin());
    await user.clear(spin());
    await user.type(spin(), '8');
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[42]]);
  });

  /** A parent that ignores `onValueChange` while `gate.locked` (a cross-field rule, an edit lock, a save in flight). */
  function makeRefusingParent(initial: number) {
    const gate = { locked: true };
    function Parent({ onValueChange }: { onValueChange: (value: number | undefined) => void }) {
      const [value, setValue] = useState<number | undefined>(initial);
      return (
        <NumberInput
          aria-label="Quantity"
          value={value}
          onValueChange={(next) => {
            onValueChange(next);
            if (!gate.locked) setValue(next);
          }}
        />
      );
    }
    return { Parent, gate };
  }

  it('a value the parent refused, typed again once the parent accepts it: reported again and shown', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { Parent, gate } = makeRefusingParent(10);
    render(<Parent onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '42');
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[42]]);
    expect(spin()).toHaveValue('10');
    gate.locked = false;
    await user.click(spin());
    await user.clear(spin());
    await user.type(spin(), '42');
    await user.tab();
    expect(onValueChange.mock.calls).toEqual([[42], [42]]);
    expect(spin()).toHaveValue('42');
  });

  it('a value the parent refused, then the value shown typed: calls nothing again once it was reported', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { Parent } = makeRefusingParent(10);
    render(<Parent onValueChange={onValueChange} />);
    await user.clear(spin());
    await user.type(spin(), '42');
    await user.tab();
    // The parent may still be applying 42: the value shown is reported, once.
    for (let i = 0; i < 2; i += 1) {
      await user.click(spin());
      await user.clear(spin());
      await user.type(spin(), '10');
      await user.tab();
    }
    expect(onValueChange.mock.calls).toEqual([[42], [10]]);
    expect(spin()).toHaveValue('10');
  });
});
