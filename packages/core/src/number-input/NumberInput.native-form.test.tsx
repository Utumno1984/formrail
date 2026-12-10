import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field, type FieldStateProps } from '../field/Field';
import { NumberInput, type NumberInputLabels, type NumberInputProps } from './NumberInput';

// #1084: the hidden input of a NumberInput sends an empty value while the visible one shows a text that was not
// accepted. The visible one carries a validation message, so the browser blocks the form. The submit itself is in
// `e2e/number-input-native-form.spec.ts`: here the form's own check (`checkValidity`) and the message.

afterEach(cleanup);

const spin = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Quantity' });
const form = () => document.querySelector('form')!;
const qty = () => new FormData(form()).get('qty');
const RANGE = 'Enter a number from 0 to 100.';

const input = (props: NumberInputProps = {}) => <NumberInput aria-label="Quantity" name="qty" min={0} max={100} locale="en-US" {...props} />;
const inForm = (children: ReactNode) => <form>{children}</form>;

async function commit(text: string) {
  const user = userEvent.setup();
  await user.clear(spin());
  if (text) await user.type(spin(), text);
  await user.tab();
}

function expectBlocked(message = RANGE) {
  expect(spin().validationMessage).toBe(message);
  expect(form().checkValidity()).toBe(false);
}
function expectFree() {
  expect(spin().validity.customError).toBe(false);
  expect(form().checkValidity()).toBe(true);
}

describe('NumberInput: a text that is not accepted blocks a native form (#1084)', () => {
  it.each([true, false])('required: %s. 150 blocks and says the limits; 50 in its place is sent', async (required) => {
    render(inForm(input({ required })));
    await commit('150');
    expectBlocked();
    expect(qty()).toBe('');
    await commit('50');
    expectFree();
    expect(qty()).toBe('50');
  });

  it('empty: as the browser does, blocked only when required', async () => {
    const { rerender } = render(inForm(input({ required: true })));
    expect(spin().validity).toMatchObject({ valueMissing: true, customError: false });
    rerender(inForm(input()));
    expectFree();
    expect(qty()).toBe('');
  });

  it('Enter commits and blocks, with the focus still in the field; emptied, it is free again', async () => {
    const user = userEvent.setup();
    render(inForm(input()));
    await user.type(spin(), 'abc{Enter}');
    expect(spin()).toHaveFocus();
    expectBlocked('Enter a number.');
    await commit('');
    expectFree();
  });

  it('typing: a text not committed never blocks; after a refusal, the message follows the text until it is acceptable', async () => {
    const user = userEvent.setup();
    render(inForm(input({ defaultValue: 7 })));
    await user.clear(spin());
    await user.type(spin(), '150');
    expectFree();
    expect(qty()).toBe('7');
    await user.tab();
    expectBlocked();
    await user.type(spin(), '0');
    expectBlocked();
    await user.type(spin(), 'x');
    expectBlocked('Enter a number.');
    await user.type(spin(), '{Backspace}{Backspace}{Backspace}');
    expect(spin()).toHaveValue('15');
    expectFree();
    await user.clear(spin());
    expectFree();
  });

  it('the name of the Field counts; without any name nothing is sent and nothing blocks', async () => {
    const { rerender } = render(inForm(<Field label="Quantity" name="qty">{input({ name: undefined })}</Field>));
    await commit('150');
    expectBlocked();
    rerender(inForm(<Field label="Quantity">{input({ name: undefined })}</Field>));
    expectFree();
  });

  it('outside the form, with the `form` attribute: blocks that form', async () => {
    render(
      <>
        <form id="order" />
        {input({ form: 'order' })}
      </>,
    );
    await commit('150');
    expectBlocked();
  });
});

describe('NumberInput: what frees a blocked form (#1084)', () => {
  it('a value from outside, on a controlled field', async () => {
    const { rerender } = render(inForm(input({ value: undefined })));
    await commit('150');
    expectBlocked();
    rerender(inForm(input({ value: 12 })));
    expectFree();
    expect(qty()).toBe('12');
  });

  it.each(['{ArrowUp}', '{Home}'])('a step with the keyboard (%s)', async (key) => {
    const user = userEvent.setup();
    render(inForm(input()));
    await commit('-5');
    expectBlocked();
    await user.type(spin(), key);
    expectFree();
    expect(qty()).toBe('0');
  });

  it('a stepper button', async () => {
    render(inForm(input()));
    await commit('150');
    await userEvent.click(screen.getByRole('button', { name: 'Decrease' }));
    expectFree();
    expect(qty()).toBe('100');
  });

  it('a reset of the form', async () => {
    render(inForm(input()));
    await commit('150');
    act(() => form().reset());
    await waitFor(() => expect(spin()).toHaveValue(''));
    expectFree();
  });

  it('a new key', async () => {
    const { rerender } = render(inForm(<div key="0">{input()}</div>));
    await commit('150');
    rerender(inForm(<div key="1">{input()}</div>));
    expectFree();
  });

  it.each([{ disabled: true }, { readOnly: true }])('%o: frees it, and blocks again when the field is editable again', async (props) => {
    const { rerender } = render(inForm(input()));
    await commit('150');
    rerender(inForm(input(props)));
    expect(spin()).toHaveValue('150');
    expectFree();
    rerender(inForm(input()));
    expectBlocked();
  });

  it.each(['disabled', 'forced', 'locked'] as const)('a Field that becomes %s', async (state) => {
    const field = (props: FieldStateProps) => inForm(<Field label="Quantity" {...props}>{input()}</Field>);
    const { rerender } = render(field({}));
    await commit('150');
    expectBlocked();
    rerender(field({ state, stateReason: 'Set by contract.' } as FieldStateProps));
    expectFree();
  });
});

describe('NumberInput: the message (#1084)', () => {
  it.each<[Partial<NumberInputProps>, string, string]>([
    [{ min: 0, max: undefined }, '-1', 'Enter a number that is 0 or more.'],
    [{ min: undefined, max: 100 }, '150', 'Enter a number that is 100 or less.'],
    [{ min: 5, max: 5 }, '150', 'Enter 5.'],
    [{ min: 0.5, max: 1200.5, locale: 'it-IT' }, '1300', 'Enter a number from 0,5 to 1200,5.'],
    [{ min: undefined, max: undefined }, 'abc', 'Enter a number.'],
  ])('%o: "%s" gives "%s"', async (props, text, expected) => {
    render(inForm(input(props)));
    await commit(text);
    expectBlocked(expected);
  });

  it('min > max: the only number accepted is min', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(inForm(input({ min: 100, max: 0 })));
    await commit('50');
    expectBlocked('Enter 100.');
    warn.mockRestore();
  });

  it('limits removed after the text was refused: still blocked, never with a limit that is not there', async () => {
    const { rerender } = render(inForm(input()));
    await commit('150');
    rerender(inForm(input({ min: undefined, max: undefined })));
    expectBlocked('Enter a number.');
  });

  it('labels translate it; one left out or blank is the default, never a form that goes', async () => {
    const outOfRange = vi.fn((min?: string, max?: string) => `Da ${min} a ${max}`);
    const { rerender } = render(inForm(input({ labels: { outOfRange, unparsable: 'Inserisci un numero' } })));
    await commit('150');
    expectBlocked('Da 0 a 100');
    expect(outOfRange).toHaveBeenLastCalledWith('0', '100');
    rerender(inForm(input({ labels: { outOfRange: undefined, unparsable: undefined } as unknown as Partial<NumberInputLabels> })));
    expectBlocked();
    rerender(inForm(input({ labels: { outOfRange: () => '', unparsable: '' } })));
    expectBlocked('Enter a number.');
    rerender(inForm(input({ labels: { unparsable: 'Inserisci un numero' } })));
    await commit('abc');
    expectBlocked('Inserisci un numero');
  });

  it('a label object with the stepper names only still has the type NumberInputLabels', () => {
    const labels: NumberInputLabels = { increment: 'Più', decrement: 'Meno' };
    render(inForm(input({ labels })));
    expect(screen.getByRole('button', { name: 'Più' })).toBeEnabled();
  });
});

describe('NumberInput: a validity the consumer sets on the input (#1084)', () => {
  const OWN = 'Out of stock.';

  it('set on an accepted value: no later commit removes it', async () => {
    render(inForm(input()));
    spin().setCustomValidity(OWN);
    await commit('50');
    expectBlocked(OWN);
    await commit('150');
    expectBlocked(OWN);
    await commit('60');
    expectBlocked(OWN);
  });

  it('set over ours: it stays when the text is accepted, and when the field is read-only in between', async () => {
    const { rerender } = render(inForm(input()));
    await commit('150');
    spin().setCustomValidity(OWN);
    rerender(inForm(input()));
    rerender(inForm(input({ readOnly: true })));
    rerender(inForm(input()));
    expectBlocked(OWN);
    await commit('50');
    expectBlocked(OWN);
  });

  it('removed by the consumer: ours comes back with the next text that is not accepted', async () => {
    render(inForm(input()));
    spin().setCustomValidity(OWN);
    await commit('150');
    expectBlocked(OWN);
    spin().setCustomValidity('');
    await commit('160');
    expectBlocked();
  });
});
