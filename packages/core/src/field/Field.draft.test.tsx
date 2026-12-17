import { act, render, screen } from '@testing-library/react';
import { Profiler, useState, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Field } from './Field';
import type { DraftEvent, FieldControlProps } from './FieldContext';
import { useFieldControl } from './useFieldControl';
import { ValidationProvider } from './ValidationContext';

// #1092: the draft channel of a Field. A module constant: the same `fieldErrors` on every render.
const NO_ERRORS = {};
const EVENTS: DraftEvent[] = ['start', 'resume', 'commit', 'cancel'];

/** Captures the control of every render of the Field it sits in. */
function capture(into: FieldControlProps[]) {
  return function Capture() {
    into.push(useFieldControl());
    return null;
  };
}

describe('Field draft channel', () => {
  it('reportDraft: no leak, stable control, forwarded with the name', () => {
    const onDraft = vi.fn();
    const controls: FieldControlProps[] = [];
    const Capture = capture(controls);
    const tree = (label: string) => (
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={onDraft}>
        <Field label={label} name="qty">
          {(control) => {
            controls.push(control);
            return <input {...control} />;
          }}
        </Field>
        <Field label="Unnamed">
          <Capture />
        </Field>
      </ValidationProvider>
    );
    const { rerender } = render(tree('Quantity'));
    const named = controls[0]!;

    // No leak: not an own enumerable key, so a spread never puts it on the DOM.
    expect(Object.keys(named)).not.toContain('reportDraft');
    expect(Object.getOwnPropertyDescriptor(named, 'reportDraft')?.enumerable).toBe(false);
    expect({ ...named }).not.toHaveProperty('reportDraft');
    const element = screen.getByRole('textbox', { name: 'Quantity' });
    expect(element.getAttributeNames().filter((attribute) => attribute.toLowerCase().includes('draft'))).toEqual([]);
    expect(typeof named.reportDraft).toBe('function');

    // Stable: a parent render that changes nothing the control is made of keeps its identity.
    rerender(tree('Quantity'));
    expect(controls.filter((control) => control !== named && control['data-rop-name'] === 'qty')).toEqual([]);

    // Forwarded with the Field's name, every event as it is.
    for (const event of EVENTS) named.reportDraft(event);
    expect(onDraft.mock.calls).toEqual(EVENTS.map((event) => ['qty', event]));

    // A Field with no name forwards nothing (and does not throw).
    onDraft.mockClear();
    const unnamed = controls.find((control) => control['data-rop-name'] === undefined)!;
    expect(typeof unnamed.reportDraft).toBe('function');
    for (const event of EVENTS) unnamed.reportDraft(event);
    expect(onDraft).not.toHaveBeenCalled();
  });

  it('a Field with no provider above it: reportDraft is a function that does nothing', () => {
    const controls: FieldControlProps[] = [];
    const Capture = capture(controls);
    render(
      <Field label="Quantity" name="qty">
        <Capture />
      </Field>,
    );
    expect(typeof controls[0]!.reportDraft).toBe('function');
    expect(() => EVENTS.forEach((event) => controls[0]!.reportDraft(event))).not.toThrow();
  });

  it('a provider with no onDraft: nothing is forwarded, nothing throws', () => {
    const controls: FieldControlProps[] = [];
    const Capture = capture(controls);
    render(
      <ValidationProvider fieldErrors={NO_ERRORS}>
        <Field label="Quantity" name="qty">
          <Capture />
        </Field>
      </ValidationProvider>,
    );
    expect(() => EVENTS.forEach((event) => controls[0]!.reportDraft(event))).not.toThrow();
  });

  it('an inline onDraft: no render of the Fields, the latest one is called', () => {
    const calls: string[] = [];
    let renders = 0;
    const controls: FieldControlProps[] = [];
    const Capture = capture(controls);
    let bump: () => void = () => {};
    // The children are created once, outside the host: only a context change can render them again.
    function Host({ children }: { children: ReactNode }) {
      const [version, setVersion] = useState(0);
      bump = () => setVersion((n) => n + 1);
      return (
        <ValidationProvider fieldErrors={NO_ERRORS} onDraft={(name, event) => calls.push(`${version}:${name}:${event}`)}>
          {children}
        </ValidationProvider>
      );
    }
    render(
      <Host>
        <Profiler id="fields" onRender={() => (renders += 1)}>
          <Field label="Quantity" name="qty">
            <Capture />
          </Field>
        </Profiler>
      </Host>,
    );
    expect(renders).toBe(1);
    controls[0]!.reportDraft('start');
    act(() => bump());
    act(() => bump());
    expect(renders).toBe(1);
    expect(controls).toHaveLength(1);
    controls[0]!.reportDraft('commit');
    expect(calls).toEqual(['0:qty:start', '2:qty:commit']);
  });

  it('nested providers: the documented onDraft', () => {
    const outer = vi.fn();
    const inner = vi.fn();
    const controls: FieldControlProps[] = [];
    const Capture = capture(controls);
    const { rerender } = render(
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={outer}>
        <ValidationProvider fieldErrors={NO_ERRORS}>
          <Field label="Quantity" name="qty">
            <Capture />
          </Field>
        </ValidationProvider>
      </ValidationProvider>,
    );
    // The innermost provider is the only source: with no onDraft, nobody hears the report.
    controls.at(-1)!.reportDraft('start');
    expect(outer).not.toHaveBeenCalled();
    rerender(
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={outer}>
        <ValidationProvider fieldErrors={NO_ERRORS} onDraft={inner}>
          <Field label="Quantity" name="qty">
            <Capture />
          </Field>
        </ValidationProvider>
      </ValidationProvider>,
    );
    controls.at(-1)!.reportDraft('start');
    expect(inner).toHaveBeenCalledWith('qty', 'start');
    expect(outer).not.toHaveBeenCalled();
  });

  it('a spread drops reportDraft; the documented pattern forwards it', () => {
    const onDraft = vi.fn();
    const seen: unknown[] = [];
    function Custom(props: { id: string; reportDraft?: (event: DraftEvent) => void }) {
      seen.push(props.reportDraft);
      return <input id={props.id} onChange={() => props.reportDraft?.('start')} />;
    }
    render(
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={onDraft}>
        <Field label="Spread" name="spread">
          {(control) => <Custom {...control} />}
        </Field>
        <Field label="Named" name="named">
          {(control) => <Custom {...control} reportDraft={control.reportDraft} />}
        </Field>
      </ValidationProvider>,
    );
    expect(seen[0]).toBeUndefined();
    expect(typeof seen[1]).toBe('function');
    (seen[1] as (event: DraftEvent) => void)('start');
    expect(onDraft.mock.calls).toEqual([['named', 'start']]);
  });

  it('a Field whose name changes forwards with the new name', () => {
    const onDraft = vi.fn();
    const controls: FieldControlProps[] = [];
    const Capture = capture(controls);
    const tree = (name: string) => (
      <ValidationProvider fieldErrors={NO_ERRORS} onDraft={onDraft}>
        <Field label="Quantity" name={name}>
          <Capture />
        </Field>
      </ValidationProvider>
    );
    const { rerender } = render(tree('items.0.qty'));
    controls.at(-1)!.reportDraft('start');
    rerender(tree('items.1.qty'));
    controls.at(-1)!.reportDraft('commit');
    expect(onDraft.mock.calls).toEqual([
      ['items.0.qty', 'start'],
      ['items.1.qty', 'commit'],
    ]);
  });
});
