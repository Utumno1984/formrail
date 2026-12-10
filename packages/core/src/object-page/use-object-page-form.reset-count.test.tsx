import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState, type FocusEvent, type KeyboardEvent, type ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { IsoDate } from '../calendar/date-math';
import { DatePicker } from '../date-picker/DatePicker';
import { Field } from '../field/Field';
import { NumberInput } from '../number-input/NumberInput';
import { useObjectPageForm, type UseObjectPageFormOptions, type UseObjectPageFormReturn } from './use-object-page-form';

afterEach(cleanup);

interface Line {
  qty: number | undefined;
  due: IsoDate | null;
}
/** A new record: the fields that can keep a text start empty. */
const EMPTY: Line = { qty: undefined, due: null };

describe('useObjectPageForm: resetCount (#1078)', () => {
  function setup(options?: Partial<UseObjectPageFormOptions<Line>>, strict = false) {
    let renders = 0;
    const view = renderHook(
      () => {
        renders += 1;
        return useObjectPageForm<Line>({ baseline: EMPTY, ...options });
      },
      strict ? { wrapper: StrictMode } : {},
    );
    return { result: view.result, renders: () => renders };
  }

  it('starts from 0', () => {
    expect(setup().result.current.resetCount).toBe(0);
  });

  it('grows by one per reset, with and without a baseline, and re-renders also when nothing else changes', () => {
    const { result, renders } = setup();
    const resets: (() => void)[] = [
      () => result.current.reset(),
      () => result.current.reset(EMPTY), // the very same object
      () => result.current.reset({ ...EMPTY }), // equal content
      () => result.current.reset({ qty: 5, due: null }),
      () => result.current.reset(),
    ];
    resets.forEach((reset, i) => {
      const before = renders();
      act(reset);
      expect(result.current.resetCount).toBe(i + 1);
      expect(renders()).toBe(before + 1);
    });
  });

  it('counts each of two resets in the same event, and one each under StrictMode', () => {
    const { result } = setup(undefined, true);
    act(() => {
      result.current.reset();
      result.current.reset(EMPTY);
    });
    expect(result.current.resetCount).toBe(2);
    act(() => result.current.reset());
    expect(result.current.resetCount).toBe(3);
  });

  it('does not change on an edit', () => {
    const { result } = setup();
    act(() => result.current.reset());
    act(() => result.current.setValue('qty', 3));
    act(() => result.current.setValues({ qty: undefined, due: '2026-03-15' }));
    expect(result.current.resetCount).toBe(1);
  });

  it('does not change on a save: successful, returning a new baseline, failed', async () => {
    const { result } = setup();
    act(() => result.current.reset());
    await act(async () => void (await result.current.save(() => undefined)));
    expect(result.current.resetCount).toBe(1);
    await act(async () => void (await result.current.save(() => ({ qty: 9, due: null }))));
    expect(result.current.baseline.qty).toBe(9);
    expect(result.current.resetCount).toBe(1);
    await act(async () => void (await result.current.save(() => Promise.reject(new Error('down')))));
    expect(result.current.saveError).toBeInstanceOf(Error);
    expect(result.current.resetCount).toBe(1);
  });

  it('does not change on a rejected validation', async () => {
    const { result } = setup({ validate: () => ({ qty: 'Required' }) });
    await act(async () => void (await result.current.save(() => undefined)));
    expect(result.current.validationAttempt).toBe(1);
    expect(result.current.resetCount).toBe(0);
  });

  it('a reset while saving counts once, the save that ends after it adds nothing', async () => {
    const { result } = setup();
    let finish!: () => void;
    let saved!: Promise<boolean>;
    act(() => {
      saved = result.current.save(() => new Promise<void>((resolve) => (finish = resolve)));
    });
    act(() => result.current.reset());
    expect(result.current.resetCount).toBe(1);
    await act(async () => {
      finish();
      await saved;
    });
    expect(result.current.resetCount).toBe(1);
  });

  it('reset keeps its identity while the count grows', () => {
    const { result } = setup();
    const { reset } = result.current;
    act(() => reset());
    act(() => reset({ qty: 1, due: null }));
    expect(result.current.resetCount).toBe(2);
    expect(result.current.reset).toBe(reset);
  });
});

// A reset for data that arrives while the user works (#1083): the same reset, not counted.
describe('useObjectPageForm: reset with keepResetCount (#1083)', () => {
  const KEEP = { keepResetCount: true };
  function setup(options?: Partial<UseObjectPageFormOptions<Line>>) {
    return renderHook(() => useObjectPageForm<Line>({ baseline: EMPTY, ...options })).result;
  }

  it('hydrates and discards as reset does, and leaves the count as it is', () => {
    const result = setup();
    const next: Line = { qty: 5, due: null };
    act(() => result.current.setValue('qty', 3));
    act(() => result.current.reset(next, KEEP));
    expect(result.current.baseline).toBe(next);
    expect(result.current.values).toBe(next);
    act(() => result.current.setValue('qty', 3));
    act(() => result.current.reset(undefined, KEEP));
    expect(result.current.values).toBe(next);
    expect(result.current.resetCount).toBe(0);
  });

  it('clears fieldErrors, formErrors and saveError', async () => {
    let invalid = true;
    const result = setup({
      schema: {
        '~standard': {
          version: 1,
          vendor: 'test',
          validate: (value) => (invalid ? { issues: [{ message: 'Required', path: ['qty'] }, { message: 'Incomplete' }] } : { value }),
        },
      },
    });
    await act(async () => void (await result.current.save(() => undefined)));
    expect(result.current.fieldErrors).toEqual({ qty: 'Required' });
    expect(result.current.formErrors).toEqual(['Incomplete']);
    act(() => result.current.reset(undefined, KEEP));
    expect(result.current.fieldErrors).toEqual({});
    expect(result.current.formErrors).toEqual([]);
    invalid = false;
    await act(async () => void (await result.current.save(() => Promise.reject(new Error('down')))));
    expect(result.current.saveError).toBeInstanceOf(Error);
    act(() => result.current.reset(undefined, KEEP));
    expect(result.current.saveError).toBeNull();
  });

  it('a reset that counts adds one, whatever the resets not counted before it', () => {
    const result = setup();
    act(() => {
      result.current.reset(undefined, KEEP);
      result.current.reset(EMPTY, KEEP);
    });
    act(() => result.current.reset());
    expect(result.current.resetCount).toBe(1);
    act(() => {
      result.current.reset(undefined, KEEP);
      result.current.reset();
      result.current.reset(undefined, { keepResetCount: false });
      result.current.reset(undefined, {});
    });
    expect(result.current.resetCount).toBe(4);
  });

  it.each(['succeeds', 'fails'])('wins over a save in flight that then %s, as every reset', async (outcome) => {
    const result = setup();
    let finish!: () => void;
    let saved!: Promise<boolean>;
    act(() => result.current.setValue('qty', 3));
    act(() => {
      saved = result.current.save(
        () => new Promise<void>((resolve, reject) => (finish = outcome === 'succeeds' ? resolve : () => reject(new Error('down')))),
      );
    });
    const hydrated: Line = { qty: 8, due: null };
    act(() => result.current.reset(hydrated, KEEP));
    await act(async () => {
      finish();
      await saved;
    });
    expect(result.current.baseline).toBe(hydrated);
    expect(result.current.values).toBe(hydrated);
    expect(result.current.saveError).toBeNull();
    expect(result.current.resetCount).toBe(0);
  });
});

// The documented use: `key={form.resetCount}` on a field that can keep a text it did not accept. Each field starts
// empty, so a reset to an empty value changes no prop of it.
interface FieldCase {
  control: string;
  /** Not accepted. */
  typed: string;
  /** Accepted, and the value it gives. */
  accepted: string;
  value: number | IsoDate;
  input: () => HTMLElement;
  Control: (props: { form: UseObjectPageFormReturn<Line> }) => ReactElement;
}
const FIELDS: FieldCase[] = [
  {
    control: 'NumberInput',
    typed: '150',
    accepted: '42',
    value: 42,
    input: () => screen.getByRole('spinbutton', { name: 'Quantity' }),
    Control: ({ form }) => (
      <NumberInput aria-label="Quantity" max={100} value={form.values.qty} onValueChange={(qty) => form.setValue('qty', qty)} />
    ),
  },
  {
    control: 'DatePicker',
    typed: '13/45/2026',
    accepted: '03/15/2026',
    value: '2026-03-15',
    input: () => screen.getByRole('textbox', { name: 'Due date' }),
    Control: ({ form }) => (
      <DatePicker aria-label="Due date" locale="en-US" value={form.values.due} onValueChange={(due) => form.setValue('due', due)} />
    ),
  },
];
const PATHS: [string, (form: UseObjectPageFormReturn<Line>) => void][] = [
  ['discard, reset():', (form) => form.reset()],
  ['hydration to an empty value, reset({ ...empty }):', (form) => form.reset({ ...EMPTY })],
];

describe.each(FIELDS)('$control with key={form.resetCount}', ({ typed, accepted, value, input, Control }) => {
  let form!: UseObjectPageFormReturn<Line>;
  function Page({ keyed }: { keyed: boolean }) {
    form = useObjectPageForm<Line>({ baseline: EMPTY });
    return <Control key={keyed ? form.resetCount : 'fixed'} form={form} />;
  }
  /** Types a text the field does not accept and leaves it: the text stays on a form that is clean. */
  async function keepText() {
    await userEvent.type(input(), typed);
    await userEvent.tab();
    expect(input()).toHaveValue(typed);
    expect(form.isDirty).toBe(false);
  }

  it.each(PATHS)('%s drops a text that was not accepted, every time', async (_path, reset) => {
    render(<Page keyed />);
    for (let i = 0; i < 2; i++) {
      await keepText();
      act(() => reset(form));
      expect(input()).toHaveValue('');
      expect(form.isDirty).toBe(false);
    }
  });

  // The reason for the key: the value is empty before and after, so the field sees no change.
  it.each(PATHS)('%s without the key leaves the text', async (_path, reset) => {
    render(<Page keyed={false} />);
    await keepText();
    act(() => reset(form));
    expect(input()).toHaveValue(typed);
  });

  it('hydration of other data with keepResetCount, while typing: the focus and the text stay, then the text is the value', async () => {
    render(<Page keyed />);
    await userEvent.type(input(), accepted);
    const node = input();
    act(() => form.reset({ ...EMPTY }, { keepResetCount: true }));
    expect(input()).toBe(node);
    expect(node).toHaveFocus();
    expect(node).toHaveValue(accepted);
    await userEvent.tab();
    expect(Object.values(form.values)).toContain(value);
  });

  it('a save of the form leaves the field mounted, with its text as typed', async () => {
    render(<Page keyed />);
    await keepText();
    const node = input();
    await act(async () => void (await form.save(() => undefined)));
    expect(input()).toBe(node);
    expect(node).toHaveValue(typed);
  });
});

// Mounting the field again is not a user gesture (dirty tracking): no callback, whatever the field held at that moment.
describe('a field mounted again by key={form.resetCount} calls nothing', () => {
  interface SpiedCase {
    control: string;
    texts: string[];
    hydrated: string;
    input: () => HTMLElement;
    Control: (props: { form: UseObjectPageFormReturn<Line>; log: (call: string) => void }) => ReactElement;
  }
  const CASES: SpiedCase[] = [
    {
      control: 'NumberInput',
      texts: ['42', '150', 'abc'],
      hydrated: '5',
      input: () => screen.getByRole('spinbutton', { name: 'Quantity' }),
      Control: ({ form, log }) => (
        <NumberInput
          aria-label="Quantity"
          max={100}
          locale="en-US"
          value={form.values.qty}
          onValueChange={(qty) => {
            log(`value:${String(qty)}`);
            form.setValue('qty', qty);
          }}
          onInvalidInput={(text, reason) => log(`invalid:${text}:${reason}`)}
        />
      ),
    },
    {
      control: 'DatePicker',
      texts: ['03/15/2026', '13/45/2026', 'abc'],
      hydrated: '01/02/2026',
      input: () => screen.getByRole('textbox', { name: 'Due date' }),
      Control: ({ form, log }) => (
        <DatePicker
          aria-label="Due date"
          locale="en-US"
          value={form.values.due}
          onValueChange={(due) => {
            log(`value:${String(due)}`);
            form.setValue('due', due);
          }}
          onInvalidInput={(text, reason) => log(`invalid:${text}:${reason}`)}
        />
      ),
    },
  ];

  describe.each(CASES)('$control', ({ texts, hydrated, input, Control }) => {
    let form!: UseObjectPageFormReturn<Line>;
    const calls: string[] = [];
    function Page() {
      form = useObjectPageForm<Line>({ baseline: EMPTY });
      return <Control key={form.resetCount} form={form} log={(call) => calls.push(call)} />;
    }
    afterEach(() => void calls.splice(0));

    it.each(texts)('focused, with "%s" typed and not committed: the typing goes, the form stays clean', async (text) => {
      render(<Page />);
      await userEvent.type(input(), text);
      expect(calls).toEqual([]);
      act(() => form.reset());
      expect(input()).toHaveValue('');
      await userEvent.click(input());
      await userEvent.tab();
      expect(calls).toEqual([]);
      expect(form.isDirty).toBe(false);
    });

    it.each([false, true])('a saved value that arrives late, StrictMode %s: shown, nothing emitted, the form stays clean', async (strict) => {
      render(strict ? <StrictMode><Page /></StrictMode> : <Page />);
      act(() => form.reset({ qty: 5, due: '2026-01-02' }));
      expect(input()).toHaveValue(hydrated);
      await userEvent.click(input());
      await userEvent.tab();
      expect(calls).toEqual([]);
      expect(form.isDirty).toBe(false);
    });
  });
});

/** The documented pattern: the message of `onInvalidInput` in the component that takes the key. */
function QuantityField({ form }: { form: UseObjectPageFormReturn<Line> }) {
  const [message, setMessage] = useState<string | null>(null);
  const clearIfBlank = (event: FocusEvent<HTMLInputElement> | KeyboardEvent<HTMLInputElement>) => {
    if (event.currentTarget.value.trim() === '') setMessage(null);
  };
  return (
    <Field label="Quantity" error={message ?? undefined}>
      <NumberInput
        max={100}
        value={form.values.qty}
        onValueChange={(qty) => {
          setMessage(null);
          form.setValue('qty', qty);
        }}
        onInvalidInput={() => setMessage('Maximum 100')}
        onBlur={clearIfBlank}
        onKeyDown={(event) => {
          if (event.key === 'Enter') clearIfBlank(event);
        }}
      />
    </Field>
  );
}

describe('NumberInput: the message of onInvalidInput, as documented (#1078)', () => {
  const input = () => screen.getByRole('spinbutton', { name: 'Quantity' });
  let form!: UseObjectPageFormReturn<Line>;
  function Page() {
    form = useObjectPageForm<Line>({ baseline: EMPTY });
    return <QuantityField key={form.resetCount} form={form} />;
  }
  async function keep150() {
    render(<Page />);
    await userEvent.type(input(), '150');
    await userEvent.tab();
    expect(input()).toHaveAccessibleDescription('Maximum 100');
  }

  it.each(['{Tab}', '{Enter}', ' {Tab}'])('emptying the text and committing with "%s" clears it', async (keys) => {
    await keep150();
    await userEvent.clear(input());
    await userEvent.keyboard(keys);
    expect(input()).not.toHaveAccessibleDescription(/Maximum/);
    expect(input()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('leaving the text as it was keeps the message', async () => {
    await keep150();
    await userEvent.click(input());
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(input()).toHaveValue('150');
    expect(input()).toHaveAccessibleDescription('Maximum 100');
  });

  it('a reset drops the message with the text', async () => {
    await keep150();
    act(() => form.reset());
    expect(input()).toHaveValue('');
    expect(input()).not.toHaveAccessibleDescription(/Maximum/);
  });
});
