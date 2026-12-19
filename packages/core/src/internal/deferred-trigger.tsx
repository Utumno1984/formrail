// Internal: the trigger of an overlay whose machinery (a Radix tooltip or menu, a reason's hint) mounts at the first
// gesture instead of with the element, around an element that exists before it and stays the same DOM node.
//
// - The element renders itself, always at the same place in the tree, with its own handlers wrapped by `relay`.
// - The machinery is rendered beside it once armed, with a `TriggerStandIn` as its `asChild` trigger: the stand-in
//   renders nothing, hands the element over as the trigger's node (`ref`), keeps the handlers the machinery gives its
//   trigger (`sink`) for `relay` to call, and copies onto the element the attributes it is told to (`reflect`).
// - The events heard before the machinery mounted (the one that armed it and what followed it before the commit) wait
//   in `queue` and reach the machinery once it has mounted, in order. A press released before the mount leaves the
//   queue: replayed after its release, it would leave the trigger pressed until the next release anywhere.
//
// Used by `TruncatedText` (its tooltip) and by the List Report row actions (their menu, tooltip and hint).
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type MutableRefObject,
  type SyntheticEvent,
} from 'react';

export type GestureHandler = (event: SyntheticEvent<HTMLElement>) => void;
export type TriggerHandlers = Partial<Record<string, GestureHandler>>;
/** A queued event; a queued press also carries the function that stops watching for its release. */
type Queued = [string, SyntheticEvent<HTMLElement>, (() => void)?];

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

export interface DeferredTrigger {
  /** The handlers of the mounted machinery, `null` before it mounts. */
  sink: MutableRefObject<TriggerHandlers | null>;
  /** The events heard before the machinery mounted. */
  queue: MutableRefObject<Queued[]>;
  /**
   * The element's handler for the event `name`: `own` first (the element's or its consumer's), then the machinery's
   * once it exists. Before that, an event that `opens` (or any event after one) is queued and arms the machinery; an
   * event that neither opens nor follows one is dropped.
   */
  relay: (name: string, own?: GestureHandler, opens?: (event: SyntheticEvent<HTMLElement>) => boolean) => GestureHandler;
}

/** `arm` mounts the machinery (a state update of the caller); it is called by every queued event. */
export function useDeferredTrigger(arm: () => void): DeferredTrigger {
  const sink = useRef<TriggerHandlers | null>(null);
  const queue = useRef<Queued[]>([]);
  useIsomorphicLayoutEffect(() => {
    const pending = queue.current;
    // Unmounted before the machinery mounted: no release watch is left on the document.
    return () => {
      for (const [, , unwatch] of pending) unwatch?.();
    };
  }, []);
  const relay: DeferredTrigger['relay'] = (name, own, opens) => (event) => {
    own?.(event);
    if (sink.current) {
      sink.current[name]?.(event);
      return;
    }
    if (queue.current.length === 0 && !opens?.(event)) return;
    const entry: Queued = [name, event];
    queue.current.push(entry);
    if (name === 'onPointerDown') {
      // A press released before the mount leaves the queue: replayed after its release, it would leave the machinery's
      // trigger pressed until the next release anywhere (Radix's tooltip: the next keyboard focus would open nothing).
      const released = () => {
        const at = queue.current.indexOf(entry);
        if (at >= 0) queue.current.splice(at, 1);
      };
      document.addEventListener('pointerup', released, { once: true });
      entry[2] = () => document.removeEventListener('pointerup', released);
    }
    arm();
  };
  return { sink, queue, relay };
}

/**
 * Hands a queued event to the machinery's handler as during React's own dispatch. React sets `currentTarget` only while
 * it dispatches, and clears it when that is over, before the machinery has mounted: a handler reading it (the menu
 * trigger's ArrowUp reads `currentTarget.disabled`) would throw inside a layout effect and unmount the whole tree. The
 * element is set for the handler's run, then the cleared value comes back. The same event object, never a copy: the
 * handlers compare it with the one their element's own handler saw (a focus judged when it happened), and read what
 * that handler did to it (`defaultPrevented`).
 */
function replay(event: SyntheticEvent<HTMLElement>, element: HTMLElement | null, handler: GestureHandler | undefined) {
  if (!handler) return;
  const live = event as { currentTarget: EventTarget | null };
  const cleared = live.currentTarget;
  live.currentTarget = element;
  try {
    handler(event);
  } finally {
    live.currentTarget = cleared;
  }
}

export interface TriggerStandInProps {
  /** The element: the trigger and the anchor of the machinery. */
  target: MutableRefObject<HTMLElement | null>;
  /** Where the handlers the machinery gives its trigger are kept for the element to call. */
  sink: MutableRefObject<TriggerHandlers | null>;
  /** The events heard before the machinery mounted, replayed to it in order once it has. */
  queue: MutableRefObject<Queued[]>;
  /** The handler names the machinery gives its trigger. */
  events: readonly string[];
  /** The attributes the machinery gives its trigger that the element takes over (set, or removed when absent). */
  reflect?: readonly string[];
  /** Changes when the element behind `target` is a new DOM node (it is handed to the machinery again). */
  node?: unknown;
}

/**
 * The trigger element of the machinery, rendering nothing: the machinery's trigger (`asChild`) gives it its handlers,
 * its attributes and its `ref`, and it hands over the element, which the machinery mounted at the first gesture never
 * re-creates (the element's parent in the tree is the same before and after).
 */
export const TriggerStandIn = /* @__PURE__ */ forwardRef<HTMLElement, TriggerStandInProps>(function TriggerStandIn(
  { target, sink, queue, events, reflect, node, ...props },
  ref,
) {
  const given = props as Record<string, unknown>;
  // `node`: a new DOM node behind the same ref object (the linter cannot see that).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => target.current as HTMLElement, [target, node]);
  useLayoutEffect(() => {
    const handlers: TriggerHandlers = {};
    for (const name of events) handlers[name] = given[name] as GestureHandler | undefined;
    sink.current = handlers;
    const element = target.current;
    for (const name of reflect ?? []) {
      const value = given[name];
      if (value === undefined || value === null) element?.removeAttribute(name);
      else element?.setAttribute(name, String(value));
    }
    // The gesture that mounted the machinery (and whatever followed it before the mount) reaches it now, in order.
    for (const [name, event, unwatch] of queue.current.splice(0)) {
      unwatch?.();
      replay(event, element, handlers[name]);
    }
    return () => {
      sink.current = null;
    };
  });
  return null;
});
