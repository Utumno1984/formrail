import { fireEvent, render, screen } from '@testing-library/react';
import { Field } from '../field/Field';
import { FOCUS_RING_INSET, FOCUS_RING_INVALID, FOCUS_RING_OUTSET } from '../internal/focus-ring';
import { NumberInput } from '../number-input/NumberInput';
import { Textarea } from '../textarea/Textarea';
import { Input } from './Input';

function describedIds(el: HTMLElement): string[] {
  return (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
}

describe('Input', () => {
  it('works as a native styled input outside a Field: props, forwarded ref, merged className', () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<Input ref={ref} aria-label="Cerca" placeholder="Cerca" className="py-4" size="sm" />);
    const input = screen.getByRole('textbox', { name: 'Cerca' });
    expect(ref.current).toBe(input);
    expect(input).toHaveClass('py-4');
    expect(input).not.toHaveClass('py-[5px]');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('merges its own aria-describedby with the Field one', () => {
    render(
      <>
        <span id="extra">Extra</span>
        <Field label="Nome" help="Aiuto">
          <Input aria-describedby="extra" />
        </Field>
      </>,
    );
    const input = screen.getByRole('textbox', { name: 'Nome' });
    expect(describedIds(input)).toHaveLength(2);
    expect(input).toHaveAccessibleDescription('Aiuto Extra');
  });

  it('inside a Field the Field wins over id and aria-invalid passed to the Input', () => {
    render(
      <Field label="Nome" id="from-field">
        <Input id="own" aria-invalid />
      </Field>,
    );
    const input = screen.getByRole('textbox', { name: 'Nome' });
    expect(input.id).toBe('from-field');
  });

  it('a type=number forced input stays read-only', () => {
    render(
      <Field label="Qta" state="forced" stateReason="Regola">
        <Input type="number" defaultValue={5} />
      </Field>,
    );
    const input = screen.getByRole('spinbutton', { name: 'Qta' });
    expect(input).toHaveAttribute('readonly');
    fireEvent.wheel(input, { deltaY: -100 });
    expect(input).toHaveValue(5);
  });

  it('inset and invalid focus constants: Input, Textarea and NumberInput draw the line on their border (#1032)', () => {
    render(
      <Field label="Name" error="Required.">
        <Input />
      </Field>,
    );
    render(<Textarea aria-label="Notes" />);
    render(<NumberInput aria-label="Quantity" className="focus-visible:-outline-offset-4" />);
    const controls = [screen.getByRole('textbox', { name: 'Name' }), screen.getByRole('textbox', { name: 'Notes' })];
    for (const control of controls) {
      for (const part of [...FOCUS_RING_INSET.split(' '), ...FOCUS_RING_INVALID.split(' ')]) expect(control, part).toHaveClass(part);
      expect(control).not.toHaveClass('focus-visible:outline-offset-2');
    }
    expect(controls[0]).toHaveAttribute('aria-invalid', 'true');
    // The outside ring is gone, and a consumer class still comes last (tailwind-merge drops the replaced offset).
    const spin = screen.getByRole('spinbutton', { name: 'Quantity' });
    for (const part of [...FOCUS_RING_INSET.split(' '), ...FOCUS_RING_INVALID.split(' ')].filter((p) => !p.includes('offset'))) {
      expect(spin, part).toHaveClass(part);
    }
    expect(spin.className.split(' ').filter((c) => c.includes('outline-offset'))).toEqual(['focus-visible:-outline-offset-4']);
    for (const control of [...controls, spin]) expect(control.className).not.toContain(FOCUS_RING_OUTSET);
  });
});
