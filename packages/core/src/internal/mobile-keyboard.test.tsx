import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Input } from '../input/Input';
import { MultiSelect } from '../multi-select/MultiSelect';
import { NumberInput } from '../number-input/NumberInput';
import { Textarea } from '../textarea/Textarea';
import { cn } from '../utils/cn';
import { COMBOBOX_INPUT } from './combobox-styles';
import { TEXT_CONTROL_BOX } from './field-control-styles';
import { MULTI_SELECT_BOX, MULTI_SELECT_INPUT } from './multi-select-styles';

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

const options = [{ value: 'a', label: 'Alpha' }];

describe('inputMode and enterKeyHint reach the native control (#808)', () => {
  it('Input', () => {
    render(<Input aria-label="Code" inputMode="tel" enterKeyHint="next" />);
    const el = screen.getByRole('textbox', { name: 'Code' });
    expect(el).toHaveAttribute('inputmode', 'tel');
    expect(el).toHaveAttribute('enterkeyhint', 'next');
  });

  it('Textarea', () => {
    render(<Textarea aria-label="Notes" inputMode="text" enterKeyHint="done" />);
    const el = screen.getByRole('textbox', { name: 'Notes' });
    expect(el).toHaveAttribute('inputmode', 'text');
    expect(el).toHaveAttribute('enterkeyhint', 'done');
  });

  it('Combobox', () => {
    render(<Combobox aria-label="City" options={options} inputMode="search" enterKeyHint="search" />);
    const el = screen.getByRole('combobox', { name: 'City' });
    expect(el).toHaveAttribute('inputmode', 'search');
    expect(el).toHaveAttribute('enterkeyhint', 'search');
  });

  it('MultiSelect', () => {
    render(<MultiSelect aria-label="Centers" options={options} inputMode="search" enterKeyHint="done" />);
    const el = screen.getByRole('combobox', { name: 'Centers' });
    expect(el).toHaveAttribute('inputmode', 'search');
    expect(el).toHaveAttribute('enterkeyhint', 'done');
  });

  it('NumberInput keeps its own inputMode and passes enterKeyHint through', () => {
    const { rerender } = render(<NumberInput aria-label="Qty" min={0} enterKeyHint="next" />);
    const el = screen.getByRole('spinbutton', { name: 'Qty' });
    expect(el).toHaveAttribute('inputmode', 'numeric');
    expect(el).toHaveAttribute('enterkeyhint', 'next');
    rerender(<NumberInput aria-label="Qty" step={0.5} enterKeyHint="done" />);
    expect(el).toHaveAttribute('inputmode', 'decimal');
    expect(el).toHaveAttribute('enterkeyhint', 'done');
  });

  it('DatePicker sets no numeric keypad by default (the locale format has separators)', () => {
    const { container } = render(<DatePicker aria-label="Due" />);
    expect(container.querySelector('input')).not.toHaveAttribute('inputmode');
  });
});

describe('control text token (#808)', () => {
  it.each([
    ['Input/Textarea', TEXT_CONTROL_BOX],
    ['Combobox', COMBOBOX_INPUT],
    ['MultiSelect box', MULTI_SELECT_BOX],
    ['MultiSelect input', MULTI_SELECT_INPUT],
  ])('%s uses text-rop-control-responsive, not text-rop-body', (_name, classes) => {
    expect(classes).toContain('text-rop-control-responsive');
    expect(classes).not.toContain('text-rop-body');
  });

  it('the responsive size is a font size to cn: it keeps a text color and yields to another size', () => {
    expect(cn('text-rop-control-responsive', 'text-rop-error')).toBe('text-rop-control-responsive text-rop-error');
    expect(cn('text-rop-control-responsive', 'text-rop-title-md')).toBe('text-rop-title-md');
    expect(cn('text-rop-control-responsive', 'text-rop-control-touch')).toBe('text-rop-control-touch');
  });

  it('a consumer text size still wins over the token (tailwind-merge)', () => {
    const merged = cn(TEXT_CONTROL_BOX, 'text-lg');
    expect(merged).not.toContain('text-rop-control-responsive');
    expect(merged).toContain('text-lg');
  });
});
