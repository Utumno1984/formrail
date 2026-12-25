// #1166: a field hidden with the focus in it that loses the focus with no `blur` (its node is moved or detached first).
// Shown again, `NumberInput` and `DatePicker` commit the text by the usual rules, once (`useCommitWhenShown`).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity, StrictMode, Suspense, createRef, use, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../calendar/date-math';
import { DatePicker } from '../date-picker/DatePicker';
import { NumberInput } from '../number-input/NumberInput';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageFooter } from '../object-page/ObjectPageFooter';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { useObjectPageForm } from '../object-page/use-object-page-form';
import { Field, type FieldStateProps } from './Field';
import { ValidationProvider } from './ValidationContext';

const NO_ERRORS = {};
const NEVER = new Promise<void>(() => {});

type Value = number | IsoDate | null | undefined;
type HideWith = 'activity' | 'suspense';

interface ControlCase {
  control: 'NumberInput' | 'DatePicker';
  saved: Value;
  /** A server value, and the text the field shows for it. */
  server: Value;
  serverText: string;
  typed: string;
  value: Value;
  /** Another accepted text, and its value. */
  other: string;
  otherValue: Value;
  /** A text over the limits of the field, accepted once they are lifted, and its value then. */
  beyond: string;
  beyondValue: Value;
}
const CONTROLS: ControlCase[] = [
  { control: 'NumberInput', saved: 10, server: 5, serverText: '5', typed: '42', value: 42, other: '43', otherValue: 43, beyond: '150', beyondValue: 150 },
  {
    control: 'DatePicker',
    saved: '2026-01-10',
    server: '2026-02-20',
    serverText: '02/20/2026',
    typed: '03/15/2026',
    value: '2026-03-15',
    other: '03/16/2026',
    otherValue: '2026-03-16',
    beyond: '01/01/2030',
    beyondValue: '2030-01-01',
  },
];

/** The focused node leaves the document and comes back, as a row that moves: the focus goes to the body, with no event. */
function loseFocusSilently(element: HTMLInputElement) {
  const events: string[] = [];
  const heard = (event: Event) => events.push(event.type);
  for (const type of ['blur', 'focusout']) window.addEventListener(type, heard, true);
  const { parentNode, nextSibling } = element;
  element.remove();
  parentNode!.insertBefore(element, nextSibling);
  for (const type of ['blur', 'focusout']) window.removeEventListener(type, heard, true);
  expect(events).toEqual([]);
  expect(document.body).toHaveFocus();
}

function Wait({ on }: { on: boolean }) {
  if (on) use(NEVER);
  return null;
}

/** Hides its content and shows it again, keeping its state. `Suspense` keeps the passive effects of what it hides. */
function Panel({ hideWith, hidden, children }: { hideWith: HideWith; hidden: boolean; children: ReactNode }) {
  if (hideWith === 'activity') return <Activity mode={hidden ? 'hidden' : 'visible'}>{children}</Activity>;
  return (
    <Suspense fallback={<p>Loading</p>}>
      <Wait on={hidden} />
      {children}
    </Suspense>
  );
}

interface HostProps {
  external: Value;
  hidden?: boolean;
  state?: 'default' | 'locked';
  limited?: boolean;
  mountKey?: string;
  onShown?: () => void;
}

describe.each(CONTROLS)('$control hidden, then shown without the focus', (field) => {
  const { control, saved, server, serverText, typed, value, other, otherValue, beyond, beyondValue } = field;
  const change = (next: Value) => `change:${String(next)}`;
  const input = () => screen.getByLabelText<HTMLInputElement>('Amount', { selector: 'input' });

  interface Options {
    strict?: boolean;
    hideWith?: HideWith;
    wrap?: (node: ReactNode) => ReactNode;
  }
  function setup({ strict = false, hideWith = 'activity', wrap = (node) => node }: Options = {}) {
    const log: string[] = [];
    function Control({ external, limited }: { external: Value; limited: boolean }) {
      const [current, setCurrent] = useState(external);
      const [seen, setSeen] = useState(external);
      if (!Object.is(seen, external)) {
        setSeen(external);
        setCurrent(external);
      }
      const onValueChange = (next: Value) => {
        log.push(change(next));
        setCurrent(next);
      };
      const onInvalidInput = (text: string, reason: string) => log.push(`invalid:${text}:${reason}`);
      return control === 'NumberInput' ? (
        <NumberInput locale="en-US" max={limited ? 100 : undefined} value={current as number | undefined} onValueChange={onValueChange} onInvalidInput={onInvalidInput} />
      ) : (
        <DatePicker
          locale="en-US"
          today="2026-03-10"
          max={limited ? '2027-01-01' : undefined}
          value={current as IsoDate | null}
          onValueChange={onValueChange}
          onInvalidInput={onInvalidInput}
        />
      );
    }
    function Host({ external, hidden = false, state = 'default', limited = true, mountKey, onShown }: HostProps) {
      useLayoutEffect(() => {
        if (!hidden) onShown?.();
      }, [hidden, onShown]);
      const stateProps = (state === 'default' ? {} : { state, stateReason: 'Approved.' }) as FieldStateProps;
      return (
        <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(_name, event) => log.push(event)}>
          <Panel hideWith={hideWith} hidden={hidden}>
            <Field key={mountKey} label="Amount" name="amount" {...stateProps}>
              <Control external={external} limited={limited} />
            </Field>
          </Panel>
          <button type="button">Elsewhere</button>
        </ValidationProvider>
      );
    }
    const tree = (props: HostProps) => wrap(strict ? <StrictMode><Host {...props} /></StrictMode> : <Host {...props} />);
    const view = render(tree({ external: saved }));
    return { log, update: (props: Partial<HostProps> = {}) => view.rerender(tree({ external: saved, ...props })) };
  }

  /** Changes the text with the focus in the field. */
  function type(text: string) {
    act(() => input().focus());
    fireEvent.change(input(), { target: { value: text } });
    expect(input()).toHaveFocus();
  }
  /** Typed, hidden, the focus lost with no `blur`. `props`: what changes while the panel is hidden. */
  function hideSilently(update: (props?: Partial<HostProps>) => void, props: Partial<HostProps> = {}, text = typed) {
    type(text);
    const element = input();
    update({ hidden: true });
    loseFocusSilently(element);
    update({ ...props, hidden: true });
  }

  it('the text is committed over the value that came meanwhile, once', () => {
    const { log, update } = setup();
    hideSilently(update, { external: server });
    expect(log).toEqual(['start', 'cancel']);
    update({ external: server });
    expect(log).toEqual(['start', 'cancel', 'resume', 'commit', change(value)]);
    expect(input()).toHaveValue(typed);
    // Nothing is left for a later focus loss, nor for the next time the panel is shown.
    act(() => input().focus());
    act(() => input().blur());
    update({ external: server, hidden: true });
    update({ external: server });
    expect(log).toEqual(['start', 'cancel', 'resume', 'commit', change(value)]);
  });

  it('the same under StrictMode, which runs the effects twice', () => {
    const { log, update } = setup({ strict: true });
    hideSilently(update, { external: server });
    update({ external: server });
    expect(log).toEqual(['start', 'cancel', 'resume', 'commit', change(value)]);
    expect(input()).toHaveValue(typed);
  });

  it('hidden by Suspense, which keeps the passive effects: committed too', async () => {
    const { log, update } = setup({ hideWith: 'suspense' });
    hideSilently(update, { external: server });
    expect(log).toEqual(['start']);
    update({ external: server });
    await waitFor(() => expect(input()).toBeVisible()); // React shows a suspended content after a short delay.
    expect(log).toEqual(['start', 'commit', change(value)]);
    expect(input()).toHaveValue(typed);
  });

  it('committed before the layout effects of the parent, so before the paint', () => {
    const { log, update } = setup();
    let atShow: string[] = [];
    hideSilently(update);
    update({
      onShown: () => {
        atShow = [...log];
        input().focus();
      },
    });
    expect(atShow).toContain(change(value));
    // A field focused by the page when shown: no second commit on leaving it.
    expect(input()).toHaveFocus();
    act(() => input().blur());
    expect(log.filter((entry) => entry.startsWith('change'))).toEqual([change(value)]);
  });

  it('the blur arrives while hidden: that one commits, nothing more when shown', () => {
    const { log, update } = setup();
    type(typed);
    const element = input();
    update({ hidden: true });
    // The browsers fire it after the hiding; jsdom fires nothing.
    fireEvent.blur(element);
    loseFocusSilently(element);
    expect(log).toEqual(['start', 'cancel', 'commit', change(value)]);
    update();
    expect(log).toEqual(['start', 'cancel', 'commit', change(value)]);
  });

  it.each<HideWith>(['activity', 'suspense'])('still with the focus when shown (%s): the draft stays, and its blur commits it', async (hideWith) => {
    const { log, update } = setup({ hideWith });
    type(typed);
    update({ hidden: true });
    update({ external: server });
    await waitFor(() => expect(input()).toBeVisible());
    expect(input()).toHaveFocus();
    expect(input()).toHaveValue(typed);
    expect(log).not.toContain(change(value));
    act(() => input().blur());
    expect(log.slice(-2)).toEqual(['commit', change(value)]);
  });

  it('with the focus inside a ShadowRoot: the draft stays', () => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'open' });
    const { log, update } = setup({ wrap: (node) => createPortal(node, root as unknown as Element) });
    const element = root.querySelector<HTMLInputElement>('input:not([type="hidden"])')!;
    act(() => element.focus());
    fireEvent.change(element, { target: { value: typed } });
    update({ hidden: true });
    update();
    expect(root.activeElement).toBe(element);
    expect(log).toEqual(['start', 'cancel', 'resume']);
    host.remove();
  });

  it('while the panel stays hidden nothing is committed, whatever changes', () => {
    const { log, update } = setup();
    hideSilently(update, { external: server });
    update({ external: saved, hidden: true, limited: false });
    expect(log).toEqual(['start', 'cancel']);
  });

  it('mounted again instead of shown: the text is gone, nothing is called', () => {
    const { log, update } = setup();
    hideSilently(update);
    update({ external: server, mountKey: 'again' });
    expect(input()).toHaveValue(serverText);
    expect(log).toEqual(['start', 'cancel']);
  });

  it('a text that is not accepted: the empty value and onInvalidInput, once, and the text stays', () => {
    const { log, update } = setup();
    hideSilently(update, {}, beyond);
    update();
    const empty = control === 'NumberInput' ? undefined : null;
    const expected = ['start', 'cancel', 'resume', 'commit', change(empty), `invalid:${beyond}:out-of-range`];
    expect(log).toEqual(expected);
    expect(input()).toHaveValue(beyond);
    act(() => input().focus());
    act(() => input().blur());
    expect(log).toEqual(expected);
  });

  it('limits changed while hidden: the text is checked against those it is shown with', () => {
    const { log, update } = setup();
    hideSilently(update, { limited: false }, beyond);
    update({ limited: false });
    expect(log).toEqual(['start', 'cancel', 'resume', 'commit', change(beyondValue)]);
  });

  it('a refused text already committed, hidden and shown with other limits: no draft, so nothing is called', () => {
    const { log, update } = setup();
    type(beyond);
    act(() => input().blur());
    const committed = [...log];
    expect(committed).toContain(`invalid:${beyond}:out-of-range`);
    update({ hidden: true, limited: false });
    update({ limited: false });
    expect(log).toEqual(committed);
    expect(input()).toHaveValue(beyond);
  });

  it('the text gives the value that came meanwhile: a cancel, no call', () => {
    const { log, update } = setup();
    hideSilently(update, { external: server }, serverText);
    update({ external: server });
    expect(log).toEqual(['start', 'cancel', 'resume', 'cancel']);
    expect(input()).toHaveValue(serverText);
  });

  it('blocked while hidden: the text is dropped, no call', () => {
    const { log, update } = setup();
    hideSilently(update, { external: server, state: 'locked' });
    update({ external: server, state: 'locked' });
    expect(input()).toHaveValue(serverText);
    expect(log).toEqual(['start', 'cancel', 'resume', 'cancel']);
  });

  it('hidden during a composition: the text is committed, and the next Enter commits too', () => {
    const { log, update } = setup();
    act(() => input().focus());
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: typed } });
    const element = input();
    update({ hidden: true });
    loseFocusSilently(element);
    update();
    expect(log).toEqual(['start', 'cancel', 'resume', 'commit', change(value)]);
    type(other);
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(log.slice(-3)).toEqual(['start', 'commit', change(otherValue)]);
  });

  it('hidden during a composition with no text yet: a cancel, no call', () => {
    const { log, update } = setup();
    act(() => input().focus());
    fireEvent.compositionStart(input());
    const element = input();
    update({ hidden: true });
    loseFocusSilently(element);
    update();
    expect(log).toEqual(['start', 'cancel', 'resume', 'cancel']);
  });

  it('a save of an ObjectPage as soon as the panel is shown again: the value on screen', async () => {
    const saves: unknown[] = [];
    const panel = createRef<(hidden: boolean) => void>();
    function Page() {
      const form = useObjectPageForm<{ amount: Value; notes: string }>({ baseline: { amount: saved, notes: '' } });
      const [hidden, setHidden] = useState(false);
      panel.current = setHidden;
      const onValueChange = (next: Value) => form.setValue('amount', next);
      return (
        <ObjectPage>
          <ObjectPageHeader title="Order" />
          <ObjectPageFooter visible={form.isDirty} label="Save actions">
            <button type="button" onClick={() => void form.save(async (values) => (saves.push(values), values))}>
              Save
            </button>
          </ObjectPageFooter>
          <ObjectPageSection id="general" title="General">
            <Activity mode={hidden ? 'hidden' : 'visible'}>
              <Field label="Amount" name="amount">
                {control === 'NumberInput' ? (
                  <NumberInput locale="en-US" value={form.values.amount as number | undefined} onValueChange={onValueChange} />
                ) : (
                  <DatePicker locale="en-US" value={form.values.amount as IsoDate | null} onValueChange={onValueChange} />
                )}
              </Field>
            </Activity>
          </ObjectPageSection>
        </ObjectPage>
      );
    }
    render(<Page />);
    type(typed);
    const element = input();
    act(() => panel.current!(true));
    loseFocusSilently(element);
    act(() => panel.current!(false));
    // Dirty with the text alone, so the save bar is there without another edit.
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saves).toEqual([{ amount: value, notes: '' }]);
    expect(input()).toHaveValue(typed);
  });
});

it('several fields in the panel: each text is committed once', () => {
  const log: string[] = [];
  const fields = (hidden: boolean) => (
    <Activity mode={hidden ? 'hidden' : 'visible'}>
      <NumberInput aria-label="First" onValueChange={(next) => log.push(`first:${String(next)}`)} />
      <NumberInput aria-label="Second" onValueChange={(next) => log.push(`second:${String(next)}`)} />
      <NumberInput aria-label="Untouched" defaultValue={7} onValueChange={(next) => log.push(`untouched:${String(next)}`)} />
    </Activity>
  );
  const view = render(fields(false));
  // Outside a Field too: nobody hears the reports, the text is committed the same.
  fireEvent.change(screen.getByLabelText('First'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Second'), { target: { value: '2' } });
  view.rerender(fields(true));
  expect(log).toEqual([]);
  view.rerender(fields(false));
  expect(log).toEqual(['first:1', 'second:2']);
});

it('hidden by Activity and shown with the focus, then hidden by Suspense and shown without: one resume, one commit', async () => {
  const log: string[] = [];
  const panel = (hidden: boolean, waiting: boolean) => (
    <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(_name, event) => log.push(event)}>
      <Panel hideWith="activity" hidden={hidden}>
        <Panel hideWith="suspense" hidden={waiting}>
          <Field label="Amount" name="amount">
            <NumberInput onValueChange={(next) => log.push(`change:${String(next)}`)} />
          </Field>
        </Panel>
      </Panel>
    </ValidationProvider>
  );
  const view = render(panel(false, false));
  const input = screen.getByLabelText<HTMLInputElement>('Amount', { selector: 'input' });
  act(() => input.focus());
  fireEvent.change(input, { target: { value: '42' } });
  view.rerender(panel(true, false));
  view.rerender(panel(false, false));
  view.rerender(panel(false, true));
  loseFocusSilently(input);
  view.rerender(panel(false, false));
  await waitFor(() => expect(input).toBeVisible());
  expect(log).toEqual(['start', 'cancel', 'resume', 'commit', 'change:42']);
});
