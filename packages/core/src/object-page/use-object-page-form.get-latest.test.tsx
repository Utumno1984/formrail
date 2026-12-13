import { act, renderHook } from '@testing-library/react';
import { startTransition } from 'react';
import { describe, expect, it } from 'vitest';
import { useObjectPageForm } from './use-object-page-form';

// `getLatest` (#1092): the state the next render shows once React has applied every change made so far, a change still
// queued in a transition included. `useFormRebase` merges a server update on it, so the update never replaces that
// change in silence.
interface Order {
  qty: number;
  notes: string;
}
const SAVED: Order = { qty: 10, notes: '' };

const setup = () => renderHook(() => useObjectPageForm<Order>({ baseline: SAVED }));

describe('useObjectPageForm: getLatest', () => {
  it('at mount: the baseline as both sides, the same object as the rendered state', () => {
    const { result } = setup();
    const latest = result.current.getLatest();
    expect(latest.baseline).toBe(SAVED);
    expect(latest.values).toBe(SAVED);
    expect(result.current.getLatest()).toBe(latest);
  });

  it('a setValue still in its transition: in getLatest before it is rendered, the same objects once rendered', () => {
    const { result } = setup();
    let queued: { baseline: Order; values: Order } | undefined;
    let rendered: Order | undefined;
    act(() => {
      startTransition(() => result.current.setValue('qty', 42));
      queued = result.current.getLatest();
      rendered = result.current.values;
    });
    expect(rendered).toBe(SAVED);
    expect(queued?.values).toEqual({ qty: 42, notes: '' });
    expect(queued?.baseline).toBe(SAVED);
    expect(result.current.values).toBe(queued?.values);
    expect(result.current.getLatest()).toBe(queued);
  });

  it('a reset still in its transition: in getLatest before it is rendered', () => {
    const { result } = setup();
    const next: Order = { qty: 20, notes: 'hydrated' };
    act(() => result.current.setValue('notes', 'typed'));
    act(() => {
      startTransition(() => result.current.reset(next));
      expect(result.current.getLatest()).toEqual({ baseline: next, values: next });
      startTransition(() => result.current.reset());
      expect(result.current.getLatest()).toEqual({ baseline: next, values: next });
    });
    expect(result.current.values).toBe(next);
  });

  it('stable identity', () => {
    const { result } = setup();
    const { getLatest } = result.current;
    act(() => result.current.setValue('qty', 42));
    expect(result.current.getLatest).toBe(getLatest);
    expect(getLatest().values.qty).toBe(42);
  });
});
