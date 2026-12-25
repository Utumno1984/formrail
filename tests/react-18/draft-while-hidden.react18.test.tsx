import { fireEvent } from '@testing-library/dom';
import { Suspense, act, version } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { NumberInput } from '../../packages/core/src/number-input/NumberInput';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// React 18 hides content with `<Suspense>` only, and has no `use`: a component that throws the promise it waits for.
const NEVER = new Promise<void>(() => {});
function Wait({ on }: { on: boolean }) {
  if (on) throw NEVER;
  return null;
}

let unmount = () => {};
afterEach(() => {
  act(() => unmount());
  document.body.replaceChildren();
});

/** Types 42, hides the field, and takes its node out of the document and back: the focus goes with no event. */
function setup() {
  const calls: unknown[] = [];
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  unmount = () => root.unmount();
  const update = (value: number, { hidden = false, gone = false } = {}) =>
    act(() =>
      root.render(
        <form>
          {!gone && (
            <Suspense fallback={<p>Loading</p>}>
              <Wait on={hidden} />
              <NumberInput aria-label="Amount" name="amount" value={value} onValueChange={(next) => calls.push(next)} />
            </Suspense>
          )}
        </form>,
      ),
    );
  update(10);
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Amount"]')!;
  act(() => input.focus());
  act(() => void fireEvent.change(input, { target: { value: '42' } }));
  update(10, { hidden: true });
  expect(input.closest('[style*="display: none"]')).not.toBeNull();
  const { parentNode, nextSibling } = input;
  input.remove();
  parentNode!.insertBefore(input, nextSibling);
  return { calls, input, form: input.form!, update };
}
const nextTask = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

it('shown without the focus: the text is committed, once', () => {
  expect(version).toMatch(/^18\./);
  const { calls, update } = setup();
  update(10);
  expect(calls).toEqual([42]);
});

it('shown with another value: the text is dropped, no call', () => {
  const { calls, input, update } = setup();
  update(77);
  expect(input.value).toBe('77');
  expect(calls).toEqual([]);
});

it('a native form reset while hidden: the text is dropped, no call', async () => {
  const { calls, input, form, update } = setup();
  form.reset();
  await nextTask();
  update(10);
  expect(input.value).toBe('10');
  expect(calls).toEqual([]);
});

it('removed while hidden: the form keeps no listener', () => {
  const { form, update } = setup();
  const remove = vi.spyOn(form, 'removeEventListener');
  update(10, { hidden: true, gone: true });
  expect(remove.mock.calls.map(([type]) => type)).toEqual(['reset']);
});
