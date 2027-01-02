import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Input } from '../input/Input';
import { KEYBOARD_INSET_EVENT, scrollFieldIntoView } from '../internal/keyboard-inset';
import tokensCss from '../styles/tokens.css?raw';
import { Field } from './Field';
import type { FieldControlProps } from './FieldContext';
import { useFieldControl } from './useFieldControl';

function describedIds(el: HTMLElement): string[] {
  return (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
}

/** Custom switch: a native button that refuses changes when the Field blocks interaction. */
function Toggle({ control, ...rest }: { control: FieldControlProps } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const [on, setOn] = useState(false);
  return (
    <button
      {...rest}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        if (!control.interactionBlocked) setOn((v) => !v);
      }}
    />
  );
}

describe('Field', () => {
  it('names the input after the label, through a generated id or the id prop', () => {
    const { rerender } = render(
      <Field label="Company name">
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Company name' });
    expect(screen.getByLabelText('Company name')).toBe(input);
    expect(input.id).not.toBe('');
    expect(screen.getByText('Company name').closest('label')).toHaveAttribute('for', input.id);

    rerender(
      <Field label="Company name" id="rs">
        <Input />
      </Field>,
    );
    expect(screen.getByLabelText('Company name').id).toBe('rs');
  });

  it('keeps htmlFor and aria-describedby coherent when the id prop changes after mount', () => {
    const { rerender } = render(
      <Field label="Nome" id="a" help="Aiuto">
        <Input />
      </Field>,
    );
    rerender(
      <Field label="Nome" id="b" help="Aiuto">
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Nome' });
    expect(input.id).toBe('b');
    expect(screen.getByText('Nome').closest('label')).toHaveAttribute('for', 'b');
    expect(describedIds(input)).toEqual(['b-help']);
    expect(document.getElementById('b-help')).toHaveTextContent('Aiuto');
  });

  it('gives two Fields with the same label distinct ids', () => {
    render(
      <>
        <Field label="Nome">
          <Input />
        </Field>
        <Field label="Nome">
          <Input />
        </Field>
      </>,
    );
    const [a, b] = screen.getAllByRole('textbox', { name: 'Nome' });
    expect(a?.id).not.toBe(b?.id);
  });

  it('lists exactly the rendered messages in aria-describedby, in the order shown: reason, help, error (#729)', () => {
    render(
      <Field label="Nome" state="locked" stateReason="Gestito dall'amministratore" error="Obbligatorio" help="Aiuto">
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Nome' });
    const ids = describedIds(input);
    expect(ids).toHaveLength(3);
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      "Gestito dall'amministratore",
      'Aiuto',
      'Obbligatorio',
    ]);
    expect(input).toHaveAccessibleDescription("Gestito dall'amministratore Aiuto Obbligatorio");
    // The same order as in the DOM (and on screen).
    const inDom = Array.from(document.querySelectorAll('[id$="-error"], [id$="-reason"], [id$="-help"]')).map((el) => el.id);
    expect(inDom).toEqual(ids);
  });

  it('has no aria-describedby when nothing is rendered, and never points to a missing node', () => {
    const { rerender } = render(
      <Field label="Nome" help="  " error={null}>
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-describedby');
    rerender(
      <Field label="Nome" help="Aiuto" error="Err">
        <Input />
      </Field>,
    );
    for (const id of describedIds(screen.getByRole('textbox'))) expect(document.getElementById(id)).not.toBeNull();
    rerender(
      <Field label="Nome" help="Aiuto">
        <Input />
      </Field>,
    );
    for (const id of describedIds(screen.getByRole('textbox'))) expect(document.getElementById(id)).not.toBeNull();
  });

  it('sets aria-invalid only while there is an error; an empty error counts as none', () => {
    const { rerender } = render(
      <Field label="Nome" error="Obbligatorio">
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    rerender(
      <Field label="Nome" error="">
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('hideLabel: the label is visually hidden but still names the input and is linked by for/id', () => {
    render(
      <Field label="Cerca" hideLabel>
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Cerca' });
    const label = screen.getByText('Cerca');
    expect(label.tagName).toBe('LABEL');
    expect(label).toHaveAttribute('for', input.id);
    expect(label.className).toContain('sr-only');
    // The visible label's margin (`mb-2`, was `mb-1` before #138) must not apply to the hidden one.
    expect(label.className).not.toMatch(/\bmb-\d/);
  });

  it('required: aria-required, a hidden marker, and the accessible name stays the label', () => {
    const { rerender } = render(
      <Field label="Company name" required>
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'Company name' })).toHaveAttribute('aria-required', 'true');
    const marker = screen.getByText('*');
    expect(marker).toHaveAttribute('aria-hidden', 'true');
    rerender(
      <Field label="Company name">
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'Company name' })).not.toHaveAttribute('aria-required');
    rerender(
      <Field label="Company name" required state="forced" stateReason="Regola aziendale">
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox', { name: 'Company name' })).toBeInTheDocument();
  });

  it('disabled -> native disabled; forced and locked -> focusable readOnly with aria-readonly', () => {
    const { rerender } = render(
      <Field label="Nome" state="disabled" stateReason="Non disponibile">
        <Input />
      </Field>,
    );
    let input = screen.getByRole('textbox', { name: 'Nome' });
    expect(input).toBeDisabled();
    expect(describedIds(input)).toHaveLength(1);

    for (const state of ['forced', 'locked'] as const) {
      rerender(
        <Field label="Nome" state={state} stateReason="Motivo">
          <Input />
        </Field>,
      );
      input = screen.getByRole('textbox', { name: 'Nome' });
      expect(input).not.toBeDisabled();
      expect(input).toHaveAttribute('readonly');
      expect(input).toHaveAttribute('aria-readonly', 'true');
      expect(input).toHaveAccessibleDescription('Motivo');
      input.focus();
      expect(input).toHaveFocus();
    }
  });

  it('forced -> default after mount drops readOnly and the reason, keeping the current value', () => {
    const { rerender } = render(
      <Field label="Nome" state="forced" stateReason="Regola">
        <Input defaultValue="Acme" />
      </Field>,
    );
    rerender(
      <Field label="Nome">
        <Input defaultValue="Acme" />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Nome' });
    expect(input).not.toHaveAttribute('readonly');
    expect(input).not.toHaveAttribute('aria-readonly');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Regola')).toBeNull();
    expect(input).toHaveValue('Acme');
  });

  it('a forced input ignores typing and Backspace and never calls onChange', async () => {
    const onChange = vi.fn();
    render(
      <Field label="Nome" state="forced" stateReason="Regola">
        <Input value="Acme" onChange={onChange} />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Nome' });
    await userEvent.type(input, 'xyz{Backspace}');
    expect(input).toHaveValue('Acme');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not call onChange when value changes from outside', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Field label="Nome">
        <Input value="" onChange={onChange} />
      </Field>,
    );
    rerender(
      <Field label="Nome">
        <Input value="Caricato" onChange={onChange} />
      </Field>,
    );
    expect(screen.getByRole('textbox')).toHaveValue('Caricato');
    expect(onChange).not.toHaveBeenCalled();
  });

  describe('render-prop and useFieldControl', () => {
    it('hands id, aria-describedby and the blocking flag to a custom control', async () => {
      render(
        <Field label="Attivo" state="locked" stateReason="Gestito dall'amministratore">
          {(control) => <Toggle control={control} {...control} />}
        </Field>,
      );
      const toggle = screen.getByRole('switch', { name: 'Attivo' });
      expect(toggle).toHaveAccessibleDescription("Gestito dall'amministratore");
      expect(toggle).toHaveAttribute('aria-readonly', 'true');
      // One gesture at a time: with an odd total a missing guard would flip the switch.
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      toggle.focus();
      await userEvent.keyboard(' ');
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      await userEvent.keyboard('{Enter}');
      expect(toggle).toHaveAttribute('aria-checked', 'false');
    });

    it('toggles when the Field is in the default state', async () => {
      render(<Field label="Attivo">{(control) => <Toggle control={control} {...control} />}</Field>);
      const toggle = screen.getByRole('switch', { name: 'Attivo' });
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-checked', 'true');
    });

    it('useFieldControl inside a child returns the same wiring', async () => {
      function Child() {
        const control = useFieldControl();
        return <Toggle control={control} {...control} />;
      }
      render(
        <Field label="Attivo" state="forced" stateReason="Regola">
          <Child />
        </Field>,
      );
      const toggle = screen.getByRole('switch', { name: 'Attivo' });
      expect(toggle).toHaveAccessibleDescription('Regola');
      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-checked', 'false');
    });

    it('useFieldControl outside a Field throws an explicit error', () => {
      function Orphan() {
        useFieldControl();
        return null;
      }
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      expect(() => render(<Orphan />)).toThrow(/useFieldControl\(\) must be called inside a <Field>/);
      spy.mockRestore();
    });
  });

  describe('no leak on the DOM', () => {
    it('keeps state and interactionBlocked readable but not enumerable', () => {
      let captured: FieldControlProps | undefined;
      render(
        <Field label="X" state="locked" stateReason="Motivo" error="E" required>
          {(control) => {
            captured = control;
            return <input {...control} />;
          }}
        </Field>,
      );
      expect(captured?.state).toBe('locked');
      expect(captured?.interactionBlocked).toBe(true);
      expect(Object.keys(captured ?? {})).not.toContain('state');
      expect(Object.keys(captured ?? {})).not.toContain('interactionBlocked');
      expect({ ...captured }).not.toHaveProperty('state');
      expect({ ...captured }).not.toHaveProperty('interactionBlocked');
    });

    it('spreading the control on a native <input> logs no React warning and adds exactly the valid attributes', () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { container } = render(
        <Field label="X" state="forced" stateReason="Motivo" error="E" help="H" required>
          {(c) => <input {...c} />}
        </Field>,
      );
      const el = container.querySelector('input') as HTMLElement;
      expect(
        Array.from(el.attributes)
          .map((a) => a.name)
          .sort(),
      ).toEqual(
        ['aria-describedby', 'aria-invalid', 'aria-labelledby', 'aria-readonly', 'aria-required', 'id', 'readonly'].sort(),
      );
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('spreading the control on any element logs no React warning (the non-DOM keys do not travel)', () => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      render(
        <Field label="X" state="locked" stateReason="Motivo">
          {(c) => <button {...c} />}
        </Field>,
      );
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('names a non-labelable custom control (div role=switch) through aria-labelledby, without the required marker', () => {
      render(
        <Field label="Attivo" required state="locked" stateReason="Motivo">
          {(c) => <div role="switch" tabIndex={0} aria-checked="false" id={c.id} aria-labelledby={c['aria-labelledby']} aria-describedby={c['aria-describedby']} />}
        </Field>,
      );
      const sw = screen.getByRole('switch', { name: 'Attivo' });
      expect(sw).toHaveAccessibleDescription('Motivo');
    });
  });
});

describe('keyboard-safe focus', () => {
  type Listener = () => void;
  function installVisualViewport(initial: { height: number; offsetTop?: number }) {
    const listeners = new Set<Listener>();
    const vv = {
      height: initial.height,
      offsetTop: initial.offsetTop ?? 0,
      scale: 1,
      addEventListener: (_t: string, l: Listener) => listeners.add(l),
      removeEventListener: (_t: string, l: Listener) => listeners.delete(l),
    };
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    return { vv, fire: () => listeners.forEach((l) => l()), count: () => listeners.size };
  }

  afterEach(() => {
    Reflect.deleteProperty(window, 'visualViewport');
    document.documentElement.style.removeProperty('--rop-keyboard-inset');
  });

  it('publishes the covered height, scrolls a hidden field into view on resize, and cleans up on blur', async () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire, count } = installVisualViewport({ height: 800 });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <>
        <Field label="Nome">
          <Input />
        </Field>
        <button>altro</button>
      </>,
    );
    const input = screen.getByRole('textbox');
    const field = input.closest('[data-state]') as HTMLElement;
    // The field sits at y=600..650, in the area a 300px keyboard will cover.
    field.getBoundingClientRect = () => ({ top: 600, bottom: 650 }) as DOMRect;
    act(() => input.focus());
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('0px');

    vv.height = 500;
    act(() => fire());
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('300px');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

    act(() => screen.getByRole('button').focus());
    expect(count()).toBe(0);
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('');
  });

  it.each([
    ['none', ['0px', '0px']],
    ['numeric', ['event', 'scroll', '300px', 'event', 'scroll', '0px']],
  ] as const)('a control with inputmode="%s" that is not in view, with a keyboard still up that then goes: %j', (inputMode, expected) => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire } = installVisualViewport({ height: 500 });
    const seen: string[] = [];
    Element.prototype.scrollIntoView = () => void seen.push('scroll');
    render(
      <Field label="City">
        <Input inputMode={inputMode} />
      </Field>,
    );
    const input = screen.getByRole('textbox');
    const field = input.closest('[data-state]') as HTMLElement;
    field.getBoundingClientRect = () => ({ top: 780, bottom: 830 }) as DOMRect;
    field.addEventListener(KEYBOARD_INSET_EVENT, () => seen.push('event'));
    const inset = () => document.documentElement.style.getPropertyValue('--rop-keyboard-inset');
    act(() => input.focus());
    seen.push(inset());
    vv.height = 800;
    act(() => fire());
    seen.push(inset());
    expect(seen).toEqual(expected);
  });

  /** A Field out of view, and what it does at each change of the visual viewport. */
  function fieldOutOfView(children: ReactNode) {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire } = installVisualViewport({ height: 800 });
    Object.assign(vv, { width: 400 });
    const seen: string[] = [];
    Element.prototype.scrollIntoView = () => void seen.push('scroll');
    render(<Field label="City">{children}</Field>);
    const field = screen.getAllByRole('textbox')[0]!.closest('[data-state]') as HTMLElement;
    field.getBoundingClientRect = () => ({ top: 780, bottom: 830 }) as DOMRect;
    field.addEventListener(KEYBOARD_INSET_EVENT, () => seen.push('event'));
    const resize = (size: { width?: number; height: number }) => {
      seen.length = 0;
      Object.assign(vv, size);
      act(() => fire());
      return [...seen];
    };
    return { seen, resize };
  }

  it('a control with inputmode="none" stays where it is with a keyboard that comes and grows, and is taken into view when the screen turns', () => {
    const { seen, resize } = fieldOutOfView(<Input inputMode="none" />);
    act(() => screen.getByRole('textbox').focus());
    expect(seen).toEqual([]);
    expect(resize({ height: 600 })).toEqual([]);
    expect(resize({ height: 500 })).toEqual([]);
    expect(resize({ width: 800, height: 400 })).toEqual(['event', 'scroll']);
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('400px');
    // At the new width it stays again, and so does what the page keeps above the keyboard.
    expect(resize({ width: 800, height: 300 })).toEqual([]);
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('0px');
  });

  it('with two controls in the Field, the one with the focus decides', () => {
    const { seen, resize } = fieldOutOfView(
      <>
        <input aria-label="Opens a list" inputMode="none" />
        <input aria-label="Typed" />
      </>,
    );
    act(() => screen.getByLabelText('Opens a list').focus());
    expect(seen).toEqual([]);
    expect(resize({ height: 500 })).toEqual([]);
    act(() => screen.getByLabelText('Typed').focus());
    expect(resize({ height: 450 })).toEqual(['event', 'scroll']);
    act(() => screen.getByLabelText('Opens a list').focus());
    expect(resize({ height: 400 })).toEqual([]);
  });

  it('the part of the screen above a visual viewport that has moved down is not counted as covered', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    installVisualViewport({ height: 500, offsetTop: 100 });
    render(
      <Field label="Name">
        <Input />
      </Field>,
    );
    act(() => screen.getByRole('textbox').focus());
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('200px');
  });

  it('announces each new height with a bubbling event, after publishing it and before scrolling (#498)', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire } = installVisualViewport({ height: 800 });
    const order: string[] = [];
    Element.prototype.scrollIntoView = vi.fn(() => order.push('scroll'));
    const { container } = render(
      <div>
        <Field label="Nome">
          <Input />
        </Field>
      </div>,
    );
    const host = container.firstElementChild as HTMLElement;
    host.addEventListener(KEYBOARD_INSET_EVENT, () =>
      order.push(`event ${document.documentElement.style.getPropertyValue('--rop-keyboard-inset')}`),
    );
    const input = screen.getByRole('textbox');
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: 600, bottom: 650 }) as DOMRect;
    act(() => input.focus());
    expect(order).toEqual(['event 0px']);

    vv.height = 500;
    act(() => fire());
    expect(order).toEqual(['event 0px', 'event 300px', 'scroll']);
    // Measured again with the same keyboard: nothing new to announce.
    act(() => fire());
    expect(order).toEqual(['event 0px', 'event 300px', 'scroll', 'scroll']);
  });

  it.each([
    [484, ['field']],
    [485, ['field', 'control']],
  ] as const)('a field %dpx tall in a 500px window, 8px of margin at each side: scrolled %j', (height, expected) => {
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });
    installVisualViewport({ height: 500 });
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this instanceof HTMLInputElement ? 'control' : 'field');
    };
    render(
      <Field label="Nome" style={{ scrollMarginTop: '8px', scrollMarginBottom: '8px' }}>
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox');
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: 100, bottom: 100 + height }) as DOMRect;
    act(() => input.focus());
    expect(scrolled).toEqual(expected);
  });

  it.each([
    ['as tall as its content, taller than the window', 2000, 485, ['field', 'control']],
    ['as tall as its content, the field fits in the window', 2000, 484, ['field']],
    ['lower than the window', 300, 285, ['field', 'control']],
  ] as const)('in an Object Page %s: the room is the part of it the window can show', (_name, scroller, height, expected) => {
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });
    installVisualViewport({ height: 500 });
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this instanceof HTMLInputElement ? 'control' : 'field');
    };
    render(
      <div data-object-page-scroller="" ref={(node) => void (node && Object.defineProperty(node, 'clientHeight', { value: scroller }))}>
        <Field label="Nome" style={{ scrollMarginTop: '8px', scrollMarginBottom: '8px' }}>
          <Input />
        </Field>
      </div>,
    );
    const input = screen.getByRole('textbox');
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: -10, bottom: height - 10 }) as DOMRect;
    act(() => input.focus());
    expect(scrolled).toEqual(expected);
  });

  it('a field too tall with the focus outside it (a list opened from it): only the field is scrolled', () => {
    Object.defineProperty(window, 'innerHeight', { value: 500, configurable: true });
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    render(
      <>
        <Field label="Name">
          <Input />
        </Field>
        <button>Option</button>
      </>,
    );
    const field = screen.getByRole('textbox').closest('[data-state]') as HTMLElement;
    field.getBoundingClientRect = () => ({ top: 0, bottom: 900 }) as DOMRect;
    act(() => screen.getByRole('button').focus());
    scrollFieldIntoView(field);
    expect(scrolled).toEqual([field]);
  });

  it('in a panel: scrolls when the keyboard grows or the screen turns, not when the keyboard closes (#615)', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire } = installVisualViewport({ height: 800 });
    const screenSize = Object.assign(vv, { width: 400 });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <div style={{ position: 'fixed' }}>
        <Field label="Name">
          <Input />
        </Field>
      </div>,
    );
    const input = screen.getByRole('textbox');
    act(() => input.focus());
    // Scrolled above the screen by the user.
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: -90, bottom: -40 }) as DOMRect;
    const resize = (height: number, width = 400) => {
      scrollIntoView.mockClear();
      Object.assign(screenSize, { height, width });
      act(() => fire());
      return scrollIntoView.mock.calls.length;
    };
    expect(resize(500)).toBe(1);
    expect(resize(456)).toBe(1);
    expect(resize(600)).toBe(0);
    // Closing still publishes the height.
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('200px');
    expect(resize(800)).toBe(0);
    expect(resize(500)).toBe(1);
    expect(resize(700, 900)).toBe(1);
  });

  it('brings back a field left out of its container only when the visual viewport becomes lower (#615)', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire } = installVisualViewport({ height: 500 });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <div data-testid="body" style={{ position: 'fixed', overflowY: 'auto' }}>
        <Field label="Name">
          <Input />
        </Field>
      </div>,
    );
    const body = screen.getByTestId('body');
    for (const [key, value] of Object.entries({ clientHeight: 300, offsetHeight: 300, scrollHeight: 900 })) {
      Object.defineProperty(body, key, { value });
    }
    body.getBoundingClientRect = () => ({ top: 0, bottom: 300 }) as DOMRect;
    const input = screen.getByRole('textbox');
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: 280, bottom: 330 }) as DOMRect;
    // The focus alone, and a resize to the same height, leave it where it is.
    act(() => input.focus());
    act(() => fire());
    expect(scrollIntoView).not.toHaveBeenCalled();
    vv.height = 499;
    act(() => fire());
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    // The screen turned with the keyboard open: lower, and wider.
    Object.assign(vv, { height: 400, width: 900 });
    act(() => fire());
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('does not scroll a field that is already inside the visual viewport', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    installVisualViewport({ height: 500 });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <Field label="Nome">
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox');
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: 100, bottom: 150 }) as DOMRect;
    act(() => input.focus());
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('stops listening when the focused control is unmounted without a blur', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { fire, count } = installVisualViewport({ height: 800 });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    function Demo({ show }: { show: boolean }) {
      return <Field label="Nome">{show ? <Input /> : <span />}</Field>;
    }
    const { rerender } = render(<Demo show />);
    act(() => screen.getByRole('textbox').focus());
    expect(count()).toBe(1);
    rerender(<Demo show={false} />);
    act(() => fire());
    expect(count()).toBe(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('');
  });

  it('does nothing while the page is pinch-zoomed (scale is not 1)', () => {
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
    const { vv, fire } = installVisualViewport({ height: 400 });
    vv.scale = 2;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    render(
      <Field label="Nome">
        <Input />
      </Field>,
    );
    const input = screen.getByRole('textbox');
    (input.closest('[data-state]') as HTMLElement).getBoundingClientRect = () => ({ top: 700, bottom: 750 }) as DOMRect;
    act(() => input.focus());
    act(() => fire());
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(document.documentElement.style.getPropertyValue('--rop-keyboard-inset')).toBe('');
  });

  it('is a no-op where visualViewport does not exist', () => {
    render(
      <Field label="Nome">
        <Input />
      </Field>,
    );
    expect(() => act(() => screen.getByRole('textbox').focus())).not.toThrow();
  });
});

describe('Field message area', () => {
  it('always renders the reserved area, empty and silent when there is no message', () => {
    const { container } = render(
      <Field label="Nome">
        <Input />
      </Field>,
    );
    const area = container.querySelector('[data-field-error-slot]') as HTMLElement;
    expect(area).not.toBeNull();
    expect(area).toBeEmptyDOMElement();
    // The message offset and one caption line (#147, #729).
    expect(area.className).toContain('min-h-[calc(var(--space-rop-field-message-offset)+var(--text-rop-caption--line-height))]');
    expect(screen.getByRole('textbox')).not.toHaveAttribute('aria-describedby');
  });

  it.each(['locked', 'forced'] as const)('%s with a reason and an error but no help: the error takes the message gap after the reason (#729)', (state) => {
    render(
      <Field label="Account" state={state} stateReason="Assigned by your organisation." error="This account is suspended.">
        <Input />
      </Field>,
    );
    const slot = document.querySelector('[data-field-error-slot]') as HTMLElement;
    const error = document.querySelector('[id$="-error"]') as HTMLElement;
    const reason = document.querySelector('[id$="-reason"]') as HTMLElement;
    expect(reason).toHaveClass('mt-[var(--space-rop-field-message-offset)]');
    expect(error).toHaveClass('mt-[var(--space-rop-field-message-gap)]');
    expect(error).not.toHaveClass('mt-[var(--space-rop-field-message-offset)]');
    expect(slot).toHaveClass('min-h-[calc(var(--space-rop-field-message-gap)+var(--text-rop-caption--line-height))]');
    const ids = (screen.getByRole('textbox').getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids).toEqual([reason.id, error.id]);
  });

  it('the error slot is last and reserves its own margin and one line: the offset alone, the message gap after a reason or help (#729)', () => {
    const first = 'min-h-[calc(var(--space-rop-field-message-offset)+var(--text-rop-caption--line-height))]';
    const next = 'min-h-[calc(var(--space-rop-field-message-gap)+var(--text-rop-caption--line-height))]';
    const offset = 'mt-[var(--space-rop-field-message-offset)]';
    const between = 'mt-[var(--space-rop-field-message-gap)]';
    const { container, rerender } = render(
      <Field label="Nome" state="locked" stateReason="Locked." help="Hint.">
        <Input />
      </Field>,
    );
    const slot = () => container.querySelector('[data-field-error-slot]') as HTMLElement;
    const field = () => slot().parentElement as HTMLElement;
    const msg = (kind: string) => document.querySelector(`[id$="-${kind}"]`) as HTMLElement;
    expect(slot()).toBeEmptyDOMElement();
    expect(slot()).toHaveClass(next);
    expect(field().lastElementChild).toBe(slot());
    expect(msg('reason')).toHaveClass(offset);
    expect(msg('help')).toHaveClass(between);
    // No padding of the Field under its messages: the slot is the reserved room.
    expect(field().className).not.toContain('pb-');
    // The error fills the slot after the help; reason and help keep their classes (their place).
    rerender(
      <Field label="Nome" state="locked" stateReason="Locked." help="Hint." error="Bad.">
        <Input />
      </Field>,
    );
    expect(slot()).toHaveTextContent('Bad.');
    expect(slot()).toHaveClass(next);
    expect(msg('error')).toHaveClass(between);
    expect(msg('error')).not.toHaveClass('mt-2');
    expect(msg('reason')).toHaveClass(offset);
    expect(msg('help')).toHaveClass(between);
    // Help alone: first, at the offset.
    rerender(
      <Field label="Nome" help="Hint.">
        <Input />
      </Field>,
    );
    expect(msg('help')).toHaveClass(offset);
    // No reason or help: the error is the first message.
    rerender(
      <Field label="Nome" error="Bad.">
        <Input />
      </Field>,
    );
    expect(slot()).toHaveClass(first);
    expect(msg('error')).toHaveClass(offset);
    // Without the reserved room, the slot takes none.
    rerender(
      <Field label="Nome" help="Hint." reserveMessageSpace={false}>
        <Input />
      </Field>,
    );
    expect(slot().className).toBe('');
  });

  it('carries the distance to the next field with the field-gap token (#729)', () => {
    for (const props of [{}, { help: 'Hint.' }, { error: 'Bad.' }]) {
      const { container, unmount } = render(
        <Field label="Name" {...props}>
          <Input />
        </Field>,
      );
      const slot = container.querySelector('[data-field-error-slot]') as HTMLElement;
      const field = slot.parentElement as HTMLElement;
      // One declared distance, with and without messages, as a margin of the Field, dropped by the last child of a
      // container (nothing follows it there).
      expect(field).toHaveClass('mb-[var(--space-rop-field-gap)]', 'last:mb-0');
      expect(slot.className).not.toContain('mb-');
      unmount();
    }
  });

  it('a consumer margin wins over the field gap, and reserveMessageSpace={false} takes no gap (#729)', () => {
    const { container, rerender } = render(
      <Field label="Name" className="mb-0">
        <Input />
      </Field>,
    );
    const field = () => (container.querySelector('[data-field-error-slot]') as HTMLElement).parentElement as HTMLElement;
    expect(field().className).not.toContain('space-rop-field-gap');
    expect(field()).toHaveClass('mb-0');
    rerender(
      <Field label="Search" reserveMessageSpace={false}>
        <Input />
      </Field>,
    );
    expect(field().className).not.toContain('mb-');
  });

  it('declares the rhythm tokens: 4px offset, 2px between messages, 24px to the next field, a 44px step (#729, #1040)', () => {
    const rem = (name: string) => {
      const decl = new RegExp(`--space-rop-${name}:\\s*([\\d.]+)rem;`).exec(tokensCss);
      expect(decl, name).not.toBeNull();
      return Number(decl?.[1]) * 16;
    };
    expect(rem('field-message-offset')).toBe(4);
    expect(rem('field-message-gap')).toBe(2);
    expect(rem('field-gap')).toBe(24);
    // Every gap inside a field is smaller than the gap to the next one.
    expect(rem('field-message-offset')).toBeLessThan(rem('field-gap'));
    // The step between two fields with no message stays 44px: offset + one caption line (16px) + field gap. The
    // offset and gap change together (4 + 16 + 24 since the focus line is drawn inside, #1040): this catches one
    // changed without the other.
    expect(rem('field-message-offset') + 16 + rem('field-gap')).toBe(44);
  });

  it('reserveMessageSpace={false} takes no room when there is no message', () => {
    const { container } = render(
      <Field label="Search" hideLabel reserveMessageSpace={false}>
        <Input />
      </Field>,
    );
    expect((container.querySelector('[data-field-error-slot]') as HTMLElement).className).toBe('');
  });

  it('renders the error inside the slot, last; reason and help come before it, right after the control (#729)', () => {
    const { container } = render(
      <Field label="Nome" state="locked" stateReason="Locked." error="Bad." help="Hint.">
        <Input />
      </Field>,
    );
    const slot = container.querySelector('[data-field-error-slot]') as HTMLElement;
    expect(slot.children).toHaveLength(1);
    expect(slot).toHaveTextContent('Bad.');
    // DOM (and visual) order: label, control, reason, help, error slot.
    const field = slot.parentElement as HTMLElement;
    const order = Array.from(field.children).map((el) => el.tagName === 'LABEL' ? 'label' : el.id || (el as HTMLElement).dataset.fieldErrorSlot);
    expect(order[0]).toBe('label');
    expect(order.slice(-3)).toEqual([expect.stringMatching(/-reason$/), expect.stringMatching(/-help$/), '']);
    expect(field.children[1]?.contains(screen.getByRole('textbox'))).toBe(true);
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Locked. Hint. Bad.');
  });
});

describe('scroll margin given by the application (#791)', () => {
  it.each([
    ['none', undefined, false],
    ['another style', { color: 'red', scrollMarginBottom: 4 }, false],
    ['the top one', { scrollMarginTop: 200 }, true],
    ['the shorthand', { scrollMargin: 200 }, true],
    ['the block shorthand', { scrollMarginBlock: 200 }, true],
    ['the logical one', { scrollMarginBlockStart: 200 }, true],
  ] as const)('%s: marked on the root only when it is the top one, so that an Object Page leaves it alone', (_name, style, own) => {
    render(
      <Field label="Nome" style={style}>
        <Input />
      </Field>,
    );
    expect(screen.getByRole('textbox').closest('[data-state]')!.hasAttribute('data-rop-own-scroll-margin')).toBe(own);
  });
});
