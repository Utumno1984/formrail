// #1166: what may change under a text typed in a `NumberInput` or a `DatePicker` while its panel is hidden: the value
// (another record, a discard, a value emptied by the app), a native form reset, and where the focus goes meanwhile.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Activity, Component, StrictMode, Suspense, use, useState, type FocusEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '../calendar/date-math';
import { DatePicker } from '../date-picker/DatePicker';
import { NumberInput } from '../number-input/NumberInput';
import { useObjectPageForm, type UseObjectPageFormReturn } from '../object-page/use-object-page-form';
import { Field } from './Field';
import { ValidationProvider } from './ValidationContext';

afterEach(() => {
  vi.restoreAllMocks();
});

type Value = number | IsoDate | null | undefined;
type HideWith = 'activity' | 'suspense';
type Order = 'no blur' | 'blur';

interface ControlCase {
  control: 'NumberInput' | 'DatePicker';
  saved: Value;
  savedText: string;
  sent: string;
  typed: string;
  value: Value;
  /** Another typed text, and its value. */
  earlier: string;
  earlierValue: Value;
  /** The value of another record, and its text. */
  other: Value;
  otherText: string;
  empty: Value;
}
const CONTROLS: ControlCase[] = [
  { control: 'NumberInput', saved: 10, savedText: '10', sent: '10', typed: '42', value: 42, earlier: '41', earlierValue: 41, other: 77, otherText: '77', empty: undefined },
  {
    control: 'DatePicker',
    saved: '2026-01-10',
    savedText: '01/10/2026',
    sent: '2026-01-10',
    typed: '03/15/2026',
    value: '2026-03-15',
    earlier: '03/14/2026',
    earlierValue: '2026-03-14',
    other: '2026-07-07',
    otherText: '07/07/2026',
    empty: null,
  },
];

const NO_ERRORS = {};
const NEVER = new Promise<void>(() => {});
function Wait({ on }: { on: boolean }) {
  if (on) use(NEVER);
  return null;
}
function Panel({ hideWith = 'activity', hidden, children }: { hideWith?: HideWith; hidden: boolean; children: ReactNode }) {
  if (hideWith === 'activity') return <Activity mode={hidden ? 'hidden' : 'visible'}>{children}</Activity>;
  return (
    <Suspense fallback={<p>Loading</p>}>
      <Wait on={hidden} />
      {children}
    </Suspense>
  );
}

/** The focused node leaves the document and comes back, as a row that moves: the focus goes with no event. */
function loseFocus(element: HTMLInputElement, order: Order = 'no blur') {
  // The browsers fire it after the hiding; jsdom fires nothing.
  if (order === 'blur') fireEvent.blur(element);
  const { parentNode, nextSibling } = element;
  element.remove();
  parentNode!.insertBefore(element, nextSibling);
}
const nextTask = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

interface ControlProps {
  /** Absent: uncontrolled, from `saved`. */
  value?: Value;
  onValueChange?: (value: Value) => void;
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void;
  form?: string;
}

describe.each(CONTROLS)('$control, a text typed when its panel is hidden', (field) => {
  const { control, saved, savedText, sent, typed, value, earlier, earlierValue, other, otherText, empty } = field;
  const input = () => screen.getByLabelText<HTMLInputElement>('Amount', { selector: 'input' });
  const Control = (props: ControlProps) => {
    const all = { locale: 'en-US', ...('value' in props ? {} : { defaultValue: saved }), ...props };
    return control === 'NumberInput' ? <NumberInput {...(all as object)} /> : <DatePicker today="2026-03-10" {...(all as object)} />;
  };
  function type(text: string, element = input()) {
    act(() => element.focus());
    fireEvent.change(element, { target: { value: text } });
  }

  describe('the value changes under it', () => {
    interface Rec {
      id: string;
      amount: Value;
    }
    let form!: UseObjectPageFormReturn<Rec>;
    let setHidden!: (hidden: boolean) => void;
    const log: Value[] = [];
    interface PageProps {
      keyed?: boolean;
      hideWith?: HideWith;
      /** Around the Field: a provider with no `onDraft`, or one that hears a Field without a `name`. */
      unheard?: 'no provider' | 'no onDraft' | 'no name';
    }
    function Page({ keyed = false, hideWith = 'activity', unheard = 'no provider' }: PageProps) {
      form = useObjectPageForm<Rec>({ baseline: { id: 'A', amount: saved } });
      const [hidden, set] = useState(false);
      setHidden = set;
      const onValueChange = (next: Value) => {
        log.push(next);
        form.setValue('amount', next);
      };
      const content = (
        <Panel hideWith={hideWith} hidden={hidden}>
          <Field key={keyed ? form.resetCount : 'field'} label="Amount" {...(unheard === 'no name' ? {} : { name: 'amount' })}>
            <Control value={form.values.amount} onValueChange={onValueChange} />
          </Field>
        </Panel>
      );
      if (unheard === 'no provider') return content;
      return (
        <ValidationProvider fieldErrors={NO_ERRORS} onDraft={unheard === 'no name' ? () => {} : undefined}>
          {content}
        </ValidationProvider>
      );
    }
    function start(props: PageProps = {}, strict = false) {
      log.length = 0;
      render(strict ? <StrictMode><Page {...props} /></StrictMode> : <Page {...props} />);
      type(typed);
    }
    /** Hides the panel, loses the focus, applies `change`, shows the panel. */
    function hideAndShow(change: () => void, order: Order = 'no blur') {
      const element = input();
      act(() => setHidden(true));
      loseFocus(element, order);
      act(change);
      act(() => setHidden(false));
    }
    const recordB = () => form.reset({ id: 'B', amount: other });
    const clear = () => form.setValue('amount', empty);
    /** The field and the form agree on `expected`, and leaving the field again changes nothing. */
    function expectShown(text: string, expected: Value, calls: Value[]) {
      expect(input()).toHaveValue(text);
      expect(form.values.amount).toBe(expected);
      act(() => input().focus());
      act(() => input().blur());
      expect(input()).toHaveValue(text);
      expect(form.values.amount).toBe(expected);
      expect(log).toEqual(calls);
    }

    it.each([false, true])('another record (keyed by resetCount: %s): the text is dropped, no call, the form is clean', (keyed) => {
      start({ keyed });
      hideAndShow(recordB);
      expect(form.isDirty).toBe(false);
      expectShown(otherText, other, []);
    });

    it.each([false, true])('a value emptied by the app (keyed by resetCount: %s): the text is dropped, no call', (keyed) => {
      start({ keyed });
      hideAndShow(clear);
      expectShown('', empty, []);
    });

    // The value does not change, so the control cannot tell a discard: the documented limit without the key.
    it('a discard, without the key: the text is committed', () => {
      start();
      hideAndShow(() => form.reset());
      expectShown(typed, value, [value]);
      expect(form.isDirty).toBe(true);
    });
    it('a discard, keyed by resetCount: the text goes, no call, the form is clean', () => {
      start({ keyed: true });
      hideAndShow(() => form.reset());
      expect(form.isDirty).toBe(false);
      expectShown(savedText, saved, []);
    });

    it.each([
      ['another record', recordB, otherText, other],
      ['a discard', () => form.reset(), savedText, saved],
      ['a value emptied by the app', clear, '', empty],
    ] as const)('the blur arrives while hidden, then %s: that one shows', (_what, change, text, expected) => {
      start();
      hideAndShow(change, 'blur');
      expectShown(text, expected, [value]);
    });

    it('another record in the same update that hides the panel, or that shows it: the text is dropped', () => {
      start();
      const element = input();
      act(() => {
        setHidden(true);
        recordB();
      });
      loseFocus(element);
      act(() => setHidden(false));
      expectShown(otherText, other, []);
      type(typed);
      act(() => setHidden(true));
      loseFocus(input());
      act(() => {
        setHidden(false);
        form.reset({ id: 'A', amount: saved });
      });
      expectShown(savedText, saved, []);
    });

    it('the same under StrictMode, and with Suspense', async () => {
      start({ hideWith: 'suspense' }, true);
      hideAndShow(recordB);
      await waitFor(() => expect(input()).toBeVisible());
      expectShown(otherText, other, []);
    });

    it.each(['no onDraft', 'no name'] as const)('nobody hears the drafts (%s): dropped too', (unheard) => {
      start({ unheard });
      hideAndShow(recordB);
      expectShown(otherText, other, []);
    });

    it('another value, then the one the text was typed over: committed', () => {
      start();
      hideAndShow(() => {
        act(recordB);
        act(() => form.setValue('amount', saved));
      });
      expectShown(typed, value, [value]);
    });

    it('a text typed again after the change, on the value shown: committed', () => {
      start();
      hideAndShow(recordB);
      type(typed);
      hideAndShow(() => {});
      expectShown(typed, value, [value]);
    });

    it('dropped during a composition: the next Enter commits', () => {
      start();
      fireEvent.compositionStart(input());
      hideAndShow(recordB);
      type(typed);
      fireEvent.keyDown(input(), { key: 'Enter' });
      expect(log).toEqual([value]);
    });
  });

  it.each([
    ['the value the field itself emitted, applied late by the parent, is not another value: the text is committed', earlierValue, earlier, [value]],
    ['another record after the field emitted a value the parent did not apply: the text is dropped', other, otherText, []],
  ] as const)('%s', (_what, next, text, calls) => {
    // The parent only records the calls, so a committed text gives way to the value it holds.
    const log: Value[] = [];
    const page = (current: Value, hidden: boolean) => (
      <Panel hidden={hidden}>
        <Field label="Amount">
          <Control value={current} onValueChange={(emitted) => log.push(emitted)} />
        </Field>
      </Panel>
    );
    const view = render(page(saved, false));
    type(earlier);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(log).toEqual([earlierValue]);
    type(typed);
    const element = input();
    view.rerender(page(saved, true));
    loseFocus(element);
    view.rerender(page(next, true));
    view.rerender(page(next, false));
    expect(input()).toHaveValue(text);
    expect(log).toEqual([earlierValue, ...calls]);
  });

  it('shown with the focus on another element (the button that shows it): the text is committed', () => {
    const log: Value[] = [];
    function Page() {
      const [hidden, setHidden] = useState(false);
      return (
        <>
          <Panel hidden={hidden}>
            <Field label="Amount">
              <Control onValueChange={(next) => log.push(next)} />
            </Field>
          </Panel>
          <button type="button" onClick={() => setHidden((now) => !now)}>
            Toggle
          </button>
        </>
      );
    }
    render(<Page />);
    const toggle = screen.getByRole('button', { name: 'Toggle' });
    type(typed);
    const element = input();
    fireEvent.click(toggle); // No focus change: `fireEvent` does not move it.
    loseFocus(element);
    act(() => toggle.focus());
    fireEvent.click(toggle);
    expect(toggle).toHaveFocus();
    expect(log).toEqual([value]);
    expect(input()).toHaveValue(typed);
  });

  it('a change callback that throws when the panel is shown reaches the error boundary', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    class Boundary extends Component<{ children: ReactNode }, { message: string | null }> {
      override state = { message: null };
      static getDerivedStateFromError = (error: Error) => ({ message: error.message });
      override render() {
        return this.state.message === null ? this.props.children : <p>{this.state.message}</p>;
      }
    }
    const page = (hidden: boolean) => (
      <Boundary>
        <Panel hidden={hidden}>
          <Field label="Amount">
            <Control
              onValueChange={() => {
                throw new Error('Not saved');
              }}
            />
          </Field>
        </Panel>
      </Boundary>
    );
    const view = render(page(false));
    type(typed);
    const element = input();
    view.rerender(page(true));
    loseFocus(element);
    view.rerender(page(false));
    expect(screen.getByText('Not saved')).toBeInTheDocument();
  });

  it(`onBlur runs ${control === 'NumberInput' ? 'before' : 'after'} the commit`, () => {
    const log: string[] = [];
    render(
      <Field label="Amount">
        <Control onValueChange={() => log.push('change')} onBlur={() => log.push('blur')} />
      </Field>,
    );
    type(typed);
    act(() => input().blur());
    expect(log).toEqual(control === 'NumberInput' ? ['blur', 'change'] : ['change', 'blur']);
  });

  describe('a native form reset', () => {
    const log: string[] = [];
    interface FormsProps {
      hidden: boolean;
      hideWith?: HideWith;
      owner?: 'one' | 'two' | undefined;
      gone?: boolean;
      controlled?: boolean;
    }
    /** The form around the panel, and two more that the field can name. */
    function Forms({ hidden, hideWith = 'activity', owner, gone = false, controlled = false }: FormsProps) {
      return (
        <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(_name, event) => log.push(event)}>
          <form id="one" />
          <form id="two" />
          <form id="around">
            {!gone && (
              <Panel hideWith={hideWith} hidden={hidden}>
                <Field label="Amount" name="amount">
                  <Control
                    onValueChange={(next) => log.push(`change:${String(next)}`)}
                    {...(owner ? { form: owner } : {})}
                    {...(controlled ? { value: saved } : {})}
                  />
                </Field>
              </Panel>
            )}
          </form>
        </ValidationProvider>
      );
    }
    function setup(props: Partial<FormsProps> = {}, root: Document | ShadowRoot = document) {
      log.length = 0;
      const tree = (next: Partial<FormsProps>) => {
        const forms = <Forms hidden={false} {...props} {...next} />;
        return root === document ? forms : createPortal(forms, root as unknown as Element);
      };
      const view = render(tree({}));
      const element = root.querySelector<HTMLInputElement>('input:not([type="hidden"])')!;
      type(typed, element);
      return {
        element,
        update: (next: Partial<FormsProps>) => view.rerender(tree(next)),
        unmount: view.unmount,
        form: (id: string) => root.querySelector<HTMLFormElement>(`#${id}`)!,
      };
    }
    const changes = () => log.filter((entry) => entry.startsWith('change'));

    describe.each(['document', 'ShadowRoot'])('in a %s', (where) => {
      it.each<[Order, HideWith]>([
        ['no blur', 'activity'],
        ['blur', 'activity'],
        ['no blur', 'suspense'],
      ])('while hidden (%s, %s): the default value is shown and sent, no call', async (order, hideWith) => {
        const host = document.body.appendChild(document.createElement('div'));
        const { element, update, form } = setup({ hideWith }, where === 'document' ? document : host.attachShadow({ mode: 'open' }));
        update({ hidden: true });
        loseFocus(element, order);
        const calls = changes();
        expect(calls).toEqual(order === 'blur' ? [`change:${String(value)}`] : []);
        form('around').reset();
        await nextTask();
        update({ hidden: false });
        await waitFor(() => expect(element).toBeVisible());
        expect(element).toHaveValue(savedText);
        expect(new FormData(form('around')).get('amount')).toBe(sent);
        expect(changes()).toEqual(calls);
        // The draft is over: nothing for a later focus loss.
        act(() => element.focus());
        act(() => element.blur());
        expect(changes()).toEqual(calls);
        host.remove();
      });
    });

    it('while hidden, a controlled field: its value is shown, no call', async () => {
      const { element, update, form } = setup({ controlled: true });
      update({ hidden: true });
      loseFocus(element);
      form('around').reset();
      await nextTask();
      update({ hidden: false });
      expect(element).toHaveValue(savedText);
      expect(changes()).toEqual([]);
    });

    it('in the task that shows the panel: the text is not committed before it goes', async () => {
      const { element, update, form } = setup();
      update({ hidden: true });
      loseFocus(element);
      form('around').reset();
      update({ hidden: false });
      await nextTask();
      expect(element).toHaveValue(savedText);
      expect(log).toEqual(['start', 'cancel', 'resume', 'cancel']);
      // The next text is committed as usual.
      type(typed);
      update({ hidden: true });
      loseFocus(element);
      update({ hidden: false });
      expect(changes()).toEqual([`change:${String(value)}`]);
    });

    it.each([false, true])('the field moved to another form (while hidden: %s): the new one resets it, the old one no longer', async (hidden) => {
      const { element, update, form } = setup({ owner: 'one' });
      update({ hidden, owner: 'two' });
      // Hidden content is rendered later than the rest of the update.
      await waitFor(() => expect(element.form).toBe(form('two')));
      const before = [...log];
      form('one').reset();
      form('around').reset();
      await nextTask();
      expect(log).toEqual(before);
      if (!hidden) expect(element).toHaveValue(typed);
      form('two').reset();
      await nextTask();
      loseFocus(element);
      update({ hidden: false, owner: 'two' });
      expect(element).toHaveValue(savedText);
      expect(changes()).toEqual([]);
    });

    it.each([false, true])('unmounted (while hidden: %s): the form keeps no listener, and a reset on its way does nothing', async (hidden) => {
      const add = vi.spyOn(HTMLFormElement.prototype, 'addEventListener');
      const remove = vi.spyOn(HTMLFormElement.prototype, 'removeEventListener');
      const { update, form } = setup();
      const around = form('around');
      const listeners = (spy: typeof add | typeof remove) =>
        spy.mock.calls.filter((call, i) => spy.mock.contexts[i] === around && call[0] === 'reset').map((call) => call[1]);
      if (hidden) update({ hidden });
      const added = listeners(add);
      expect(added).toHaveLength(1);
      expect(listeners(remove)).toEqual([]);
      around.reset();
      const before = [...log];
      update({ hidden, gone: true });
      expect(listeners(remove)).toEqual(added);
      await nextTask();
      expect(log.slice(before.length)).toEqual(hidden ? [] : ['cancel']);
    });
  });
});
