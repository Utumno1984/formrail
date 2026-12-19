import { act, cleanup, render } from '@testing-library/react';
import { useRef, useState, type SyntheticEvent } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TriggerStandIn, useDeferredTrigger, type GestureHandler } from './deferred-trigger';

afterEach(cleanup);

interface Seen {
  name: string;
  currentTarget: EventTarget | null;
  defaultPrevented: boolean;
  type: string;
}

const always = () => true;

/**
 * A button whose machinery (here a stand-in that records what its handlers see) mounts at the first event. `own`
 * prevents the default of the key, as an element's own handler may before the machinery hears the event.
 */
function Deferred({ seen, events }: { seen: Seen[]; events: SyntheticEvent<HTMLElement>[] }) {
  const [armed, setArmed] = useState(false);
  const { sink, queue, relay } = useDeferredTrigger(() => setArmed(true));
  const target = useRef<HTMLButtonElement | null>(null);
  const record =
    (name: string): GestureHandler =>
    (event) => {
      seen.push({ name, currentTarget: event.currentTarget, defaultPrevented: event.defaultPrevented, type: event.type });
      events.push(event);
    };
  const machinery = { onFocus: record('onFocus'), onKeyDown: record('onKeyDown') };
  return (
    <>
      <button
        ref={target}
        type="button"
        onFocus={relay('onFocus', undefined, always)}
        onKeyDown={relay('onKeyDown', (event) => event.preventDefault(), always)}
        // An event the machinery has no handler for: queued like the others, then left out of the replay.
        onClick={relay('onClick', undefined, always)}
      >
        More
      </button>
      {armed ? (
        <TriggerStandIn target={target} sink={sink} queue={queue} events={['onFocus', 'onKeyDown', 'onClick']} {...machinery} />
      ) : null}
    </>
  );
}

describe('deferred-trigger: events replayed after the mount', () => {
  it('each replayed handler sees the element as currentTarget, then the event is left as React left it; one with no handler is skipped', () => {
    const seen: Seen[] = [];
    const events: SyntheticEvent<HTMLElement>[] = [];
    const { getByRole } = render(<Deferred seen={seen} events={events} />);
    const button = getByRole('button');
    // Focus and key in one batch: both are queued and reach the machinery in its layout effect, after React's dispatch.
    act(() => {
      button.focus();
      button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      button.click();
    });
    expect(seen).toEqual([
      { name: 'onFocus', currentTarget: button, defaultPrevented: false, type: 'focus' },
      // What the element's own handler did to the event is still there.
      { name: 'onKeyDown', currentTarget: button, defaultPrevented: true, type: 'keydown' },
    ]);
    // Restored: React had cleared it.
    expect(events.map((event) => event.currentTarget)).toEqual([null, null]);
  });

  it('a handler that throws still leaves currentTarget restored', () => {
    const events: SyntheticEvent<HTMLElement>[] = [];
    function Throwing() {
      const [armed, setArmed] = useState(false);
      const { sink, queue, relay } = useDeferredTrigger(() => setArmed(true));
      const target = useRef<HTMLButtonElement | null>(null);
      const onKeyDown: GestureHandler = (event) => {
        events.push(event);
        throw new Error('machinery failed');
      };
      return (
        <>
          <button ref={target} type="button" onKeyDown={relay('onKeyDown', undefined, always)}>
            More
          </button>
          {armed ? <TriggerStandIn target={target} sink={sink} queue={queue} events={['onKeyDown']} onKeyDown={onKeyDown} /> : null}
        </>
      );
    }
    const { getByRole } = render(<Throwing />);
    const button = getByRole('button');
    expect(() =>
      act(() => {
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      }),
    ).toThrow('machinery failed');
    expect(events).toHaveLength(1);
    expect(events[0]!.currentTarget).toBeNull();
  });
});
