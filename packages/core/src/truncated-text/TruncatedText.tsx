import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type HTMLAttributes,
  type MutableRefObject,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from 'react';
import { isKeyboardNavigating, now, trackKeyboardNavigation } from '../internal/keyboard-navigation';
import { textOf } from '../internal/react-nodes';
import { TooltipInternal } from '../tooltip/Tooltip';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';

export interface TruncatedTextProps extends Omit<HTMLAttributes<HTMLElement>, 'children'> {
  /** The text (or inline content). The full content is always in the DOM. */
  children?: ReactNode;
  /**
   * What the tooltip shows. Default: the plain text of `children` (strings and numbers, depth
   * first); with `children` that carry no text and no `tooltipContent`, there is no tooltip.
   */
  tooltipContent?: ReactNode;
  /** Element to render. */
  as?: 'span' | 'div';
}

// Full literals (Tailwind scan). `block` so the overflow applies to a `span` too; `max-w-full` +
// `min-w-0` are the real width constraint on the element itself (without `min-w-0` a flex item
// would never shrink below its text, and the row would overflow instead of truncating).
const BASE = 'block min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap';

/** The trigger handlers of Radix's tooltip (`TooltipTrigger`): the only events its machinery hears on the text. */
const TRIGGER_EVENTS = ['onPointerMove', 'onPointerLeave', 'onPointerDown', 'onFocus', 'onBlur', 'onClick'] as const;
type TriggerEvent = (typeof TRIGGER_EVENTS)[number];
type GestureHandler = (event: SyntheticEvent<HTMLElement>) => void;
type TriggerHandlers = Partial<Record<TriggerEvent, GestureHandler>>;
/** A queued event; a queued press also carries the function that stops watching for its release. */
type Queued = [TriggerEvent, SyntheticEvent<HTMLElement>, (() => void)?];

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

const overflows = (node: HTMLElement | null): boolean => !!node && node.scrollWidth > node.clientWidth;

interface TriggerStandInProps extends TriggerHandlers {
  /** The text element: the trigger and the anchor of the tooltip. */
  target: MutableRefObject<HTMLElement | null>;
  /** Where the handlers Radix gives its trigger are kept for the text element to call. */
  sink: MutableRefObject<TriggerHandlers | null>;
  /** The events heard before the machinery mounted, replayed to it in order once it has. */
  queue: MutableRefObject<Queued[]>;
  /** The element type of the text: a new element (`as` changed) is handed to the tooltip again. */
  tag: string;
  /** The consumer set its own `data-state` on the text: it wins over the tooltip's, as on Radix's own trigger. */
  ownState: boolean;
}

/**
 * The trigger element of the tooltip, rendering nothing: Radix's trigger (`asChild`) gives it its handlers and
 * its `ref`, and it hands over the text element, which the tooltip mounted at the first gesture never re-creates
 * (its parent in the tree is the same before and after). Radix's `data-state` is written on the text, so its
 * attributes are those of a Radix trigger before the mount (`closed`, rendered by the text) and after; Radix's
 * `aria-describedby` stays off: the full content is the element's own text, and a description would make a
 * screen reader read it twice.
 */
const TriggerStandIn = /* @__PURE__ */ forwardRef<HTMLElement, TriggerStandInProps>(function TruncatedTextTrigger(
  { target, sink, queue, tag, ownState, ...props },
  ref,
) {
  const state = (props as { 'data-state'?: string })['data-state'];
  // `tag`: a new element type is a new DOM node behind the same ref object (the linter cannot see that).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useImperativeHandle(ref, () => target.current as HTMLElement, [target, tag]);
  useLayoutEffect(() => {
    const handlers: TriggerHandlers = {};
    for (const name of TRIGGER_EVENTS) handlers[name] = props[name];
    sink.current = handlers;
    if (!ownState && state) target.current?.setAttribute('data-state', state);
    // The gesture that mounted the machinery (and whatever followed it before the mount) reaches it now, in order.
    for (const [name, event, unwatch] of queue.current.splice(0)) {
      unwatch?.();
      handlers[name]?.(event);
    }
    return () => {
      sink.current = null;
    };
  });
  return null;
});

/**
 * Single-line text truncated with an ellipsis within the width of its parent, with the full text in
 * a `Tooltip` **only when it really is truncated**. Whether it is truncated is measured at the
 * gesture (the request to open: hover for the tooltip delay, keyboard focus), never at mount and
 * with no permanent `ResizeObserver`, so a container that was resized after the mount is judged by
 * its current width; an open tooltip closes when the text stops overflowing (new text, or a resize).
 * The open tooltip does not leave an `aria-describedby` on the element (the text is the element's
 * own content; a description would make a screen reader read it twice).
 *
 * Cost: until the first gesture that could open the tooltip (a pointer moving onto a truncated text,
 * a keyboard focus on one) the text is a single element and a single component; the tooltip mounts at
 * that gesture, around the same element, and stays.
 *
 * Not a tab stop (non-interactive text): pass `tabIndex={0}` to make the tooltip reachable from the
 * keyboard. Touch: a tap opens nothing, as for `Tooltip`.
 */
export const TruncatedText = /* @__PURE__ */ forwardRef<HTMLElement, TruncatedTextProps>(function TruncatedText(
  {
    children,
    tooltipContent,
    as = 'span',
    className,
    onPointerMove,
    onPointerLeave,
    onPointerDown,
    onFocus,
    onBlur,
    onClick,
    ...rest
  },
  ref,
) {
  const Tag = as as 'span';
  const element = useRef<HTMLElement | null>(null);
  const composedRef = useMemo(() => composeRefs<HTMLElement>(element, ref), [ref]);
  // A focus counts as the user's when its key is down and went down after the text existed (see
  // `isKeyboardNavigating`): the text's own mount, not the tooltip's, which the focus mounts. Each focus is judged
  // when it happens (`userFocus`), so the one that mounts the tooltip, replayed to it afterwards, keeps its verdict
  // even if the key is up by then. The keys are tracked from the commit of the text's mount on (the layout effect below:
  // a passive one may run a frame later, after a key pressed right after the mount, e.g. by a test).
  const mountedAt = useRef<number | null>(null);
  mountedAt.current ??= now();
  const userFocus = useRef<SyntheticEvent<HTMLElement> | null>(null);
  const isUserFocus = (event: SyntheticEvent<HTMLElement>) => event === userFocus.current;

  const [armed, setArmed] = useState(false);
  const [open, setOpen] = useState(false);
  const sink = useRef<TriggerHandlers | null>(null);
  const queue = useRef<Queued[]>([]);
  useIsomorphicLayoutEffect(() => {
    const stop = trackKeyboardNavigation();
    const pending = queue.current;
    return () => {
      stop();
      // Unmounted before the machinery mounted: no release watch is left on the document.
      for (const [, , unwatch] of pending) unwatch?.();
    };
  }, []);

  // Asked by the tooltip at the gesture, before it starts opening (a refusal never reaches the
  // shared provider), and while open after every render: text that changes under an open tooltip so
  // that it no longer overflows closes it.
  const isTruncated = () => overflows(element.current);

  // While open, a resize that leaves the text fitting (its container widened) closes it too: a render
  // makes the tooltip ask `isTruncated` again. Observed only while open: no observer per text.
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const node = element.current;
    if (!open || !node || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (!overflows(node)) recheck();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [open]);

  // The consumer's handler first, then the tooltip's, as when the text was Radix's own trigger. Before the
  // tooltip exists, only an opening gesture (`opens`) mounts it; that event, and every one after it until the
  // mount, wait in the queue.
  const relay =
    (name: TriggerEvent, own: GestureHandler | undefined, opens?: (event: SyntheticEvent<HTMLElement>) => boolean) =>
    (event: SyntheticEvent<HTMLElement>) => {
      own?.(event);
      if (sink.current) {
        sink.current[name]?.(event);
        return;
      }
      if (queue.current.length === 0 && !opens?.(event)) return;
      const entry: Queued = [name, event];
      queue.current.push(entry);
      if (name === 'onPointerDown') {
        // A press released before the mount leaves the queue: replayed after its release, it would leave Radix's
        // trigger pressed until the next release anywhere, and the next keyboard focus on the text would open nothing.
        const released = () => {
          const at = queue.current.indexOf(entry);
          if (at >= 0) queue.current.splice(at, 1);
        };
        document.addEventListener('pointerup', released, { once: true });
        entry[2] = () => document.removeEventListener('pointerup', released);
      }
      setArmed(true);
    };
  const opensOnPointer = (event: SyntheticEvent<HTMLElement>) =>
    (event as PointerEvent<HTMLElement>).pointerType !== 'touch' && isTruncated();
  const opensOnFocus = (event: SyntheticEvent<HTMLElement>) => isUserFocus(event) && isTruncated();
  const judgeFocus = (event: SyntheticEvent<HTMLElement>) => {
    userFocus.current = isKeyboardNavigating(mountedAt.current ?? 0) ? event : null;
    onFocus?.(event as Parameters<NonNullable<typeof onFocus>>[0]);
  };

  return (
    <>
      <Tag
        {...(rest as HTMLAttributes<HTMLElement>)}
        ref={composedRef as Ref<HTMLSpanElement>}
        className={cn(BASE, className)}
        // Radix's trigger attribute, the one a text whose tooltip has not mounted yet shows (see `TriggerStandIn`); a
        // consumer's own `data-state` wins, as it did on Radix's trigger.
        data-state={(rest as Record<string, unknown>)['data-state'] ?? 'closed'}
        onPointerMove={relay('onPointerMove', onPointerMove as GestureHandler | undefined, opensOnPointer)}
        onPointerLeave={relay('onPointerLeave', onPointerLeave as GestureHandler | undefined)}
        onPointerDown={relay('onPointerDown', onPointerDown as GestureHandler | undefined)}
        onFocus={relay('onFocus', judgeFocus, opensOnFocus)}
        onBlur={relay('onBlur', onBlur as GestureHandler | undefined)}
        onClick={relay('onClick', onClick as GestureHandler | undefined)}
      >
        {children}
      </Tag>
      {armed ? (
        <TooltipInternal
          content={tooltipContent !== undefined ? tooltipContent : textOf(children)}
          open={open}
          onOpenChange={setOpen}
          canOpen={isTruncated}
          isUserFocus={isUserFocus}
        >
          <TriggerStandIn
            target={element}
            sink={sink}
            queue={queue}
            tag={as}
            ownState={(rest as Record<string, unknown>)['data-state'] !== undefined}
          />
        </TooltipInternal>
      ) : null}
    </>
  );
});
