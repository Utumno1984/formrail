import { act, cleanup, render } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setFocusHeir, useReturnFocus } from './use-return-focus';

// jsdom focuses an element inside an `inert` part, a browser does not (e2e/object-page-footer-decisions.spec.ts): here
// an opener that is not skipped takes the focus, there the focus stays on `body`.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Waits for the animation frame in which the hook returns the focus. */
const nextFrame = () => act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

interface HostProps {
  open?: boolean;
  /** Which parts are `inert`, by test id. */
  inert?: string[];
  /** The fieldset around `in-legend` and `in-fieldset` is disabled. */
  fieldsetDisabled?: boolean;
  withFallback?: boolean;
  /** `in-part` is in the page. */
  part?: boolean;
  /** The overlay has a field that takes the focus. */
  content?: boolean;
}

function Host({ open = false, inert = [], fieldsetDisabled, withFallback = true, part = true, content = true }: HostProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const fallbackRef = useRef<HTMLButtonElement>(null);
  useReturnFocus({ open, fallbackRef: withFallback ? fallbackRef : undefined });
  // By hand, as the components do: React 18 does not know the property.
  useLayoutEffect(() => {
    for (const el of rootRef.current!.querySelectorAll<HTMLElement>('[data-testid]')) {
      el.toggleAttribute('inert', inert.includes(el.dataset.testid!));
    }
  });
  return (
    <div ref={rootRef}>
      <div data-testid="bar" tabIndex={-1}>
        <span>
          <button data-testid="in-bar" />
        </span>
      </div>
      <fieldset disabled={fieldsetDisabled}>
        <legend>
          <button data-testid="in-legend" />
        </legend>
        <button data-testid="in-fieldset" />
      </fieldset>
      {part && (
        <div data-testid="part">
          <button data-testid="in-part" />
        </div>
      )}
      <button ref={fallbackRef} data-testid="fallback" />
      <button data-testid="heir" />
      {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the overlay takes the focus, as a dialog does */}
      {open && content && <input data-testid="inside" autoFocus />}
    </div>
  );
}

/** Opens the overlay from `opener`, closes it with `closed` and waits for the return. */
async function closeWith(opener: string, closed: HostProps, always: HostProps = {}) {
  const view = render(<Host {...always} />);
  const get = (id: string) => view.getByTestId(id);
  if (closed.part === false) setFocusHeir(get('part'), () => [get('heir'), { preventScroll: true }]);
  act(() => get(opener).focus());
  expect(document.activeElement).toBe(get(opener));
  view.rerender(<Host {...always} open />);
  view.rerender(<Host {...always} {...closed} />);
  await nextFrame();
  return (document.activeElement as HTMLElement).dataset.testid ?? document.activeElement!.nodeName;
}

describe('useReturnFocus, an opener that cannot take the focus where it is', () => {
  it('inside an inert part: the fallback', async () => {
    expect(await closeWith('in-bar', { inert: ['bar'] })).toBe('fallback');
  });

  it('inert itself, a bar that had the focus: the fallback', async () => {
    expect(await closeWith('bar', { inert: ['bar'] })).toBe('fallback');
  });

  it('made inert by the commit that closes, with the focus still on it: the fallback', async () => {
    expect(await closeWith('in-bar', { inert: ['bar'] }, { content: false })).toBe('fallback');
  });

  it('inert only while the overlay is open: the opener', async () => {
    const view = render(<Host />);
    act(() => view.getByTestId('in-bar').focus());
    view.rerender(<Host open inert={['bar']} />);
    view.rerender(<Host />);
    await nextFrame();
    expect(document.activeElement).toBe(view.getByTestId('in-bar'));
  });

  it('another part inert: the opener', async () => {
    expect(await closeWith('in-bar', { inert: ['part'] })).toBe('in-bar');
  });

  it('no fallback, or an inert one: nothing is focused and nothing throws', async () => {
    expect(await closeWith('in-bar', { inert: ['bar'] }, { withFallback: false })).toBe('BODY');
    cleanup();
    expect(await closeWith('in-bar', { inert: ['bar', 'fallback'] })).toBe('BODY');
  });

  it('gone, with the heir of its part: the fallback first, the heir when the fallback is inert, nothing when both are', async () => {
    expect(await closeWith('in-part', { part: false })).toBe('fallback');
    cleanup();
    expect(await closeWith('in-part', { part: false, inert: ['fallback'] })).toBe('heir');
    cleanup();
    expect(await closeWith('in-part', { part: false, inert: ['fallback', 'heir'] })).toBe('BODY');
  });

  it('the heir takes the focus as its part says, the fallback as the browser does', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    await closeWith('in-part', { part: false, inert: ['fallback'] });
    expect(focus.mock.lastCall).toEqual([{ preventScroll: true }]);
    cleanup();
    await closeWith('in-part', { part: false });
    expect(focus.mock.lastCall).toEqual([undefined]);
  });

  it('in a disabled fieldset: the fallback; in its first legend, which stays enabled: the opener', async () => {
    expect(await closeWith('in-fieldset', { fieldsetDisabled: true })).toBe('fallback');
    cleanup();
    expect(await closeWith('in-legend', { fieldsetDisabled: true })).toBe('in-legend');
  });
});
