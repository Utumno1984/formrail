import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field, type FieldStateProps } from '../field/Field';
import { useFocusFirstInvalidField } from '../object-page/use-focus-first-invalid-field';
import { DatePicker, type DatePickerLabels, type DatePickerProps } from './DatePicker';
import { formatDateText, getDateTextFormat } from './date-format';

// #1094: in a native form a named DatePicker sends its value as YYYY-MM-DD through a hidden input, and a committed text
// that was not accepted blocks the submit (the hidden input would send an empty value), with the rules of NumberInput
// (#1084). The submit with the real browser is in `e2e/date-picker.spec.ts`: here the form's own check, the message, the
// FormData and the reset.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Due date' });
const form = () => document.querySelector('form')!;
const hidden = () => document.querySelectorAll<HTMLInputElement>('input[type="hidden"]');
const due = (name = 'due') => new FormData(form()).getAll(name);
const MAX = 'Enter a date on or before 03/31/2026.';

const picker = (props: DatePickerProps = {}) => <DatePicker aria-label="Due date" name="due" locale="en-US" today="2026-03-10" {...props} />;
const inForm = (children: ReactNode, props: { noValidate?: boolean } = {}) => <form {...props}>{children}</form>;
const inField = (children: ReactNode, props: FieldStateProps & { name?: string; required?: boolean } = {}) => (
  <Field label="Due date" {...props}>
    {children}
  </Field>
);

async function commit(text: string) {
  const user = userEvent.setup();
  await user.clear(box());
  if (text) await user.type(box(), text);
  await user.tab();
}

function expectBlocked(message: string) {
  expect(box().validationMessage).toBe(message);
  expect(form().checkValidity()).toBe(false);
}
function expectFree() {
  expect(box().validity.customError).toBe(false);
  expect(form().checkValidity()).toBe(true);
}

/** Submits the form as a button would (`requestSubmit` runs the browser's check): the entries sent, or `null` when blocked. */
function submit(): FormDataEntryValue[] | null {
  let sent: FormDataEntryValue[] | null = null;
  const onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    sent = new FormData(form()).getAll('due');
  };
  form().addEventListener('submit', onSubmit);
  act(() => form().requestSubmit());
  form().removeEventListener('submit', onSubmit);
  return sent;
}

describe('DatePicker: what a native form receives (#1094)', () => {
  it.each(['en-US', 'it-IT', 'de-DE'])("FormData holds YYYY-MM-DD in every locale, one entry, '' when empty: %s", async (locale) => {
    render(inForm(picker({ locale })));
    const text = formatDateText('2026-03-15', getDateTextFormat(locale));
    await commit(text);
    expect(box()).toHaveValue(text);
    expect(due()).toEqual(['2026-03-15']);
    await commit('');
    expect(due()).toEqual(['']);
  });

  it('a date picked in the calendar is sent as YYYY-MM-DD', async () => {
    const user = userEvent.setup();
    render(inForm(picker({ locale: 'it-IT' })));
    await user.click(screen.getByRole('button', { name: /^Choose date/ }));
    await user.click(screen.getByRole('gridcell', { name: /15/ }));
    expect(box()).toHaveValue('15/03/2026');
    expect(due()).toEqual(['2026-03-15']);
  });

  it('inside a named Field the visible input has no name', () => {
    render(inForm(inField(picker({ name: undefined, defaultValue: '2026-03-15' }), { name: 'dueDate' })));
    expect(box()).not.toHaveAttribute('name');
    expect(box()).toHaveAttribute('data-rop-name', 'dueDate');
    expect(due('dueDate')).toEqual(['2026-03-15']);
  });

  it('own name and Field name: one entry under the own name', () => {
    render(inForm(inField(picker({ defaultValue: '2026-03-15' }), { name: 'dueDate' })));
    expect(due('due')).toEqual(['2026-03-15']);
    expect(due('dueDate')).toEqual([]);
  });

  it('without any name nothing is sent and no hidden input is rendered', () => {
    render(inForm(inField(picker({ name: undefined, defaultValue: '2026-03-15' }))));
    expect(hidden()).toHaveLength(0);
    expect([...new FormData(form()).keys()]).toEqual([]);
  });

  it('the hidden input carries only name, value, disabled and form', async () => {
    function Page() {
      const ref = useRef<HTMLFormElement>(null);
      const [errors, setErrors] = useState<Record<string, string>>({});
      useFocusFirstInvalidField({ containerRef: ref, fieldErrors: errors });
      return (
        <>
          <form ref={ref} id="order">
            {inField(picker({ name: undefined, form: 'order', defaultValue: '2026-03-15' }), { name: 'dueDate', required: true })}
          </form>
          <button type="button" onClick={() => setErrors({ dueDate: 'Required.' })}>
            Validate
          </button>
        </>
      );
    }
    // jsdom has no scrolling.
    HTMLElement.prototype.scrollIntoView ??= () => undefined;
    render(<Page />);
    const [input] = hidden();
    expect(hidden()).toHaveLength(1);
    expect(input!.getAttributeNames().sort()).toEqual(['form', 'name', 'type', 'value']);
    expect(input).toHaveAttribute('value', '2026-03-15');
    await userEvent.click(screen.getByRole('button', { name: 'Validate' }));
    expect(box()).toHaveFocus();
  });

  it('a disabled field sends nothing; read-only, forced and locked fields send their value', () => {
    const { rerender } = render(inForm(picker({ defaultValue: '2026-03-15', disabled: true })));
    expect(hidden()[0]).toBeDisabled();
    expect(due()).toEqual([]);
    rerender(inForm(picker({ defaultValue: '2026-03-15', readOnly: true })));
    expect(due()).toEqual(['2026-03-15']);
    for (const state of ['forced', 'locked', 'disabled'] as const) {
      rerender(inForm(inField(picker({ defaultValue: '2026-03-15' }), { state, stateReason: 'Set by contract.' } as FieldStateProps)));
      expect(due()).toEqual(state === 'disabled' ? [] : ['2026-03-15']);
    }
  });

  it('empty: blocked only when required, by the browser\'s own check', () => {
    const { rerender } = render(inForm(picker({ required: true })));
    expect(box().validity).toMatchObject({ valueMissing: true, customError: false });
    expect(submit()).toBeNull();
    // A Field `required` only marks the input (`aria-required`): the empty value is sent.
    rerender(inForm(inField(picker(), { required: true })));
    expect(box()).toHaveAttribute('aria-required', 'true');
    expectFree();
    expect(submit()).toEqual(['']);
  });
});

describe('DatePicker: a text that is not accepted blocks a native form (#1094)', () => {
  it.each<[string, DatePickerProps, string]>([
    ['99/99/2026', {}, 'Enter a date.'],
    ['04/15/2026', { max: '2026-03-31' }, MAX],
    ['03/15/2026', { isDateDisabled: (date) => date === '2026-03-15' }, 'This date is not available.'],
  ])('a refused text blocks the submit: %s', async (text, props, message) => {
    const onInvalid = vi.fn();
    render(inForm(picker(props)));
    await commit(text);
    expect(box()).toHaveValue(text);
    expect(due()).toEqual(['']);
    expectBlocked(message);
    // The browser reports, and focuses, the first control the `invalid` event reaches: the visible input.
    form().addEventListener('invalid', (event) => onInvalid(event.target), true);
    expect(submit()).toBeNull();
    expect(onInvalid.mock.calls).toEqual([[box()]]);
  });

  it('Enter commits and blocks, with the focus still in the field; emptied, it is free again', async () => {
    const user = userEvent.setup();
    render(inForm(picker()));
    await user.type(box(), '99/99/2026{Enter}');
    expect(box()).toHaveFocus();
    expectBlocked('Enter a date.');
    await commit('');
    expectFree();
    expect(submit()).toEqual(['']);
  });

  it('typing after a refusal: the message follows the text until it is acceptable', async () => {
    const user = userEvent.setup();
    render(inForm(picker({ max: '2026-03-31' })));
    await commit('04/15/2026');
    expectBlocked(MAX);
    await user.clear(box());
    await user.type(box(), '99/');
    expectBlocked('Enter a date.');
    await user.clear(box());
    await user.type(box(), '03/15/2026');
    expectFree();
    await user.clear(box());
    expectFree();
  });

  it.each<[string, DatePickerProps, string, string]>([
    ['min only', { min: '2026-03-01' }, '02/15/2026', 'Enter a date on or after 03/01/2026.'],
    ['max only', { max: '2026-03-31' }, '04/15/2026', MAX],
    ['both', { min: '2026-03-01', max: '2026-03-31' }, '02/15/2026', 'Enter a date from 03/01/2026 to 03/31/2026.'],
    ['the same', { min: '2026-03-01', max: '2026-03-01' }, '03/02/2026', 'Enter 03/01/2026.'],
    ['in the format of the field', { min: '2026-03-01', max: '2026-03-31', locale: 'it-IT' }, '15/04/2026', 'Enter a date from 01/03/2026 to 31/03/2026.'],
  ])('the limits in the message: %s', async (_name, props, text, message) => {
    render(inForm(picker(props)));
    await commit(text);
    expectBlocked(message);
  });

  it('min > max: every date is refused, and the message says both limits', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(inForm(picker({ min: '2026-03-31', max: '2026-03-01' })));
    await commit('03/15/2026');
    expectBlocked('Enter a date from 03/31/2026 to 03/01/2026.');
  });

  it('labels translate it, and get the limits in the format of the field', async () => {
    const outOfRange = vi.fn((min?: string, max?: string) => `Dal ${min} al ${max}`);
    const labels = { unparsable: 'Inserisci una data', outOfRange, disabledDate: 'Data non disponibile' };
    const disabled = (date: string) => date === '2026-03-16';
    render(inForm(picker({ locale: 'it-IT', min: '2026-03-01', max: '2026-03-31', isDateDisabled: disabled, labels })));
    await commit('15/04/2026');
    expectBlocked('Dal 01/03/2026 al 31/03/2026');
    expect(outOfRange).toHaveBeenLastCalledWith('01/03/2026', '31/03/2026');
    await commit('abc');
    expectBlocked('Inserisci una data');
    await commit('16/03/2026');
    expectBlocked('Data non disponibile');
  });

  it.each<[string, Partial<DatePickerLabels>, string, DatePickerProps, string]>([
    ['outOfRange', { outOfRange: () => '' }, '04/15/2026', { max: '2026-03-31' }, MAX],
    ['disabledDate', { disabledDate: '' }, '03/15/2026', { isDateDisabled: () => true }, 'This date is not available.'],
    ['unparsable', { unparsable: '' }, '99/99/2026', {}, 'Enter a date.'],
    ['left out', { outOfRange: undefined } as unknown as Partial<DatePickerLabels>, '04/15/2026', { max: '2026-03-31' }, MAX],
  ])('a blank label gives its own default: %s', async (_key, labels, text, props, message) => {
    render(inForm(picker({ ...props, labels })));
    await commit(text);
    expectBlocked(message);
  });

  // Firefox cuts `validationMessage` to 256 characters and turns `\r\n` into `\n`.
  it('shortened by the browser: still ours, so it changes with the text and goes away', async () => {
    const full = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'validationMessage')!;
    vi.spyOn(HTMLInputElement.prototype, 'validationMessage', 'get').mockImplementation(function (this: HTMLInputElement) {
      return (full.get!.call(this) as string).slice(0, 10);
    });
    render(inForm(picker({ max: '2026-03-31' })));
    await commit('99/99/2026');
    expectBlocked('Enter a da');
    await commit('04/15/2026');
    expectBlocked('Enter a da');
    expect(box().validity.customError).toBe(true);
    await commit('03/15/2026');
    expectFree();
    expect(box().validationMessage).toBe('');
  });

  it('outside the form, with the `form` attribute: blocks that form', async () => {
    render(
      <>
        <form id="order" />
        {picker({ form: 'order' })}
      </>,
    );
    await commit('99/99/2026');
    expectBlocked('Enter a date.');
  });

  it('the name of the Field counts; without any name nothing blocks', async () => {
    const { rerender } = render(inForm(inField(picker({ name: undefined }), { name: 'dueDate' })));
    await commit('99/99/2026');
    expectBlocked('Enter a date.');
    rerender(inForm(inField(picker({ name: undefined }))));
    expectFree();
  });

  it('a parent that keeps its value: the kept text blocks the submit, the old date is never sent in silence', async () => {
    render(inForm(picker({ value: '2026-03-01', onValueChange: () => {} })));
    await commit('99/99/2026');
    expect(box()).toHaveValue('99/99/2026');
    expect(due()).toEqual(['2026-03-01']);
    expectBlocked('Enter a date.');
  });

  it('a value from outside frees it', async () => {
    const { rerender } = render(inForm(picker({ value: null })));
    await commit('99/99/2026');
    expectBlocked('Enter a date.');
    rerender(inForm(picker({ value: '2026-03-12' })));
    expectFree();
    expect(due()).toEqual(['2026-03-12']);
  });
});

describe('DatePicker: never blocks (#1094)', () => {
  /** Commits a refused text in `before`, then renders `after`. */
  async function refuseThen(before: ReactNode, after: ReactNode) {
    const { rerender } = render(before);
    await commit('99/99/2026');
    expectBlocked('Enter a date.');
    rerender(after);
  }

  it.each<[string, () => ReactNode]>([
    ['own disabled', () => inForm(picker({ disabled: true }))],
    ['own read-only', () => inForm(picker({ readOnly: true }))],
    ['a forced Field', () => inForm(inField(picker(), { state: 'forced', stateReason: 'Set by contract.' }))],
    ['a locked Field', () => inForm(inField(picker(), { state: 'locked', stateReason: 'Approved.' }))],
    ['a disabled Field', () => inForm(inField(picker(), { state: 'disabled', stateReason: 'Not yet.' }))],
  ])('never blocks: %s', async (_name, after) => {
    await refuseThen(inForm(inField(picker())), after());
    expect(box()).toHaveValue('');
    expectFree();
  });

  it('never blocks: noValidate', async () => {
    render(inForm(picker(), { noValidate: true }));
    await commit('99/99/2026');
    expect(box().validationMessage).toBe('Enter a date.');
    expect(submit()).toEqual(['']);
  });

  it('never blocks: a disabled fieldset, which sends nothing for it', async () => {
    const page = (disabled: boolean) => inForm(<fieldset disabled={disabled}>{picker()}</fieldset>);
    await refuseThen(page(false), page(true));
    expect(box()).toBeDisabled();
    expect(submit()).toEqual([]);
  });

  it('never blocks: typed text that has not been committed (the last committed value is sent)', async () => {
    render(inForm(picker({ defaultValue: '2026-03-15' })));
    await userEvent.clear(box());
    await userEvent.type(box(), '99/99/2026');
    expect(box()).toHaveFocus();
    expectFree();
    expect(submit()).toEqual(['2026-03-15']);
  });
});

describe('DatePicker: limits changed after a refusal (#1094)', () => {
  const enter = async () => {
    const user = userEvent.setup();
    await user.click(box());
    await user.keyboard('{Enter}');
  };
  const leave = async () => {
    act(() => box().focus());
    await userEvent.tab();
  };

  it.each([
    ['leaving the field', leave],
    ['Enter', enter],
  ])('limits changed after a refusal: the next focus loss or Enter frees the form (%s)', async (_way, gesture) => {
    const onValueChange = vi.fn();
    const { rerender } = render(inForm(picker({ max: '2026-03-31', onValueChange })));
    await commit('04/15/2026');
    expect(onValueChange.mock.calls).toEqual([]);
    rerender(inForm(picker({ max: '2026-04-30', onValueChange })));
    // Still blocked, with the limit of now: never a message saying the text is not a date.
    expectBlocked('Enter a date on or before 04/30/2026.');
    expect(submit()).toBeNull();
    await gesture();
    expectFree();
    expect(onValueChange.mock.calls).toEqual([['2026-04-15']]);
    expect(submit()).toEqual(['2026-04-15']);
  });

  it('isDateDisabled changed after a refusal, no limits: blocked with labels.disabledDate until Enter', async () => {
    const { rerender } = render(inForm(picker({ isDateDisabled: (date) => date === '2026-03-15' })));
    await commit('03/15/2026');
    rerender(inForm(picker({ isDateDisabled: () => false })));
    expectBlocked('This date is not available.');
    await enter();
    expectFree();
    expect(due()).toEqual(['2026-03-15']);
  });
});

describe('DatePicker: a validity the consumer sets on the input (#1094)', () => {
  const OWN = 'Not a working day.';

  it('a message set through the ref is kept: no later commit removes it', async () => {
    render(inForm(picker()));
    box().setCustomValidity(OWN);
    await commit('03/15/2026');
    expectBlocked(OWN);
    await commit('99/99/2026');
    expectBlocked(OWN);
    await commit('03/16/2026');
    expectBlocked(OWN);
  });

  it('set over ours: it stays when the text is accepted, and when the field is read-only in between', async () => {
    const { rerender } = render(inForm(picker()));
    await commit('99/99/2026');
    box().setCustomValidity(OWN);
    rerender(inForm(picker()));
    rerender(inForm(picker({ readOnly: true })));
    rerender(inForm(picker()));
    expectBlocked(OWN);
    await commit('03/15/2026');
    expectBlocked(OWN);
  });

  it('removed by the consumer: ours comes back with the next text that is not accepted', async () => {
    render(inForm(picker()));
    box().setCustomValidity(OWN);
    await commit('99/99/2026');
    expectBlocked(OWN);
    box().setCustomValidity('');
    await commit('98/98/2026');
    expectBlocked('Enter a date.');
  });

  it('set before a refusal that comes with a disabled fieldset, in the same step: it stays', async () => {
    function Page() {
      const [disabled, setDisabled] = useState(false);
      return inForm(
        <>
          <fieldset disabled={disabled}>{picker({ onBlur: () => setDisabled(true) })}</fieldset>
          <button type="button" onClick={() => setDisabled(false)}>
            Enable
          </button>
        </>,
      );
    }
    render(<Page />);
    box().setCustomValidity(OWN);
    await commit('99/99/2026');
    expect(box()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Enable' }));
    expectBlocked(OWN);
  });

  it.each([{ readOnly: true }, { disabled: true }])('unless the field becomes %o in the same step: then it goes with ours', async (props) => {
    const { rerender } = render(inForm(picker()));
    await commit('99/99/2026');
    box().setCustomValidity(OWN);
    rerender(inForm(picker(props)));
    rerender(inForm(picker()));
    expectFree();
  });
});

describe('DatePicker: native reset (#1094, the DatePicker part of #328)', () => {
  const reset = async () => {
    act(() => form().reset());
    // The browser resets the controls after the `reset` event: the field follows on the next task.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  };

  it('native reset: uncontrolled, back to defaultValue, nothing called, the form free', async () => {
    const onValueChange = vi.fn();
    const onInvalidInput = vi.fn();
    render(inForm(picker({ defaultValue: '2026-03-01', onValueChange, onInvalidInput })));
    await commit('99/99/2026');
    expectBlocked('Enter a date.');
    expect(due()).toEqual(['']);
    onValueChange.mockClear();
    onInvalidInput.mockClear();
    await reset();
    expect(box()).toHaveValue('03/01/2026');
    expect(hidden()[0]).toHaveValue('2026-03-01');
    expectFree();
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onInvalidInput).not.toHaveBeenCalled();
  });

  it('native reset: uncontrolled with no defaultValue, an accepted date goes', async () => {
    render(inForm(picker()));
    await commit('03/15/2026');
    await reset();
    expect(box()).toHaveValue('');
    expect(due()).toEqual(['']);
  });

  it('native reset: a draft being typed goes', async () => {
    render(inForm(picker({ defaultValue: '2026-03-01' })));
    await userEvent.clear(box());
    await userEvent.type(box(), '03/2');
    await reset();
    expect(box()).toHaveValue('03/01/2026');
  });

  it('native reset: controlled, it keeps its value and loses the text, nothing called', async () => {
    const onValueChange = vi.fn();
    render(inForm(picker({ value: '2026-03-01', onValueChange })));
    await commit('99/99/2026');
    expect(onValueChange.mock.calls).toEqual([[null]]);
    expectBlocked('Enter a date.');
    await reset();
    expect(box()).toHaveValue('03/01/2026');
    expect(due()).toEqual(['2026-03-01']);
    expectFree();
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it('native reset: controlled, emptying the text afterwards is a change from the value it shows', async () => {
    const onValueChange = vi.fn();
    render(inForm(picker({ value: '2026-03-01', onValueChange })));
    await commit('99/99/2026');
    await reset();
    await commit('');
    expect(onValueChange.mock.calls).toEqual([[null], [null]]);
  });

  it('native reset: the latest defaultValue', async () => {
    const { rerender } = render(inForm(picker({ defaultValue: '2026-03-01' })));
    rerender(inForm(picker({ defaultValue: '2026-03-20' })));
    await commit('03/15/2026');
    await reset();
    expect(box()).toHaveValue('03/20/2026');
    expect(due()).toEqual(['2026-03-20']);
  });

  it('native reset: reset then requestSubmit in one task: the submit finds the field as it was', async () => {
    render(inForm(picker({ defaultValue: '2026-03-01' })));
    await commit('99/99/2026');
    let sent: FormDataEntryValue[] | null = null;
    form().addEventListener('submit', (event) => {
      event.preventDefault();
      sent = new FormData(form()).getAll('due');
    });
    act(() => {
      form().reset();
      form().requestSubmit();
    });
    expect(sent).toBeNull();
    // Not even once the reset event is over: the field follows on the next task.
    expect(box()).toHaveValue('99/99/2026');
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expectFree();
    act(() => form().requestSubmit());
    expect(sent).toEqual(['2026-03-01']);
  });

  it('form attribute: submitted and reset with its form', async () => {
    render(
      <>
        <form id="other" />
        {picker({ form: 'other', defaultValue: '2026-03-01' })}
      </>,
    );
    await commit('03/15/2026');
    expect(due()).toEqual(['2026-03-15']);
    await reset();
    expect(box()).toHaveValue('03/01/2026');
    expect(due()).toEqual(['2026-03-01']);
  });

  it('form attribute changed after mount: the reset of the new form reaches the field, the old one no longer', async () => {
    const page = (id: string) => (
      <>
        <form id="a" />
        <form id="b" />
        {picker({ form: id, defaultValue: '2026-03-01' })}
      </>
    );
    const { rerender } = render(page('a'));
    rerender(page('b'));
    const [a, b] = document.querySelectorAll('form');
    await commit('03/15/2026');
    act(() => a!.reset());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(box()).toHaveValue('03/15/2026');
    act(() => b!.reset());
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(box()).toHaveValue('03/01/2026');
  });

  it('the listener follows the form and is removed on unmount', async () => {
    const remove = vi.spyOn(HTMLFormElement.prototype, 'removeEventListener');
    const { unmount } = render(inForm(picker()));
    const target = form();
    unmount();
    expect(remove.mock.contexts.filter((context, i) => context === target && remove.mock.calls[i]![0] === 'reset')).toHaveLength(1);
  });
});
