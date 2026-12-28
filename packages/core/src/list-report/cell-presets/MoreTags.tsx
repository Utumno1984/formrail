import { Fragment, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent, type RefObject, type SyntheticEvent } from 'react';
import { TriggerStandIn, useDeferredTrigger, type GestureHandler } from '../../internal/deferred-trigger';
import { FOCUS_RING_INSET } from '../../internal/focus-ring';
import { isKeyboardNavigating, now, trackKeyboardNavigation } from '../../internal/keyboard-navigation';
import { closeOtherTooltips } from '../../internal/tooltip-coordination';
import { TooltipInternal } from '../../tooltip/Tooltip';

/** The trigger handlers of the tooltip, as in `TruncatedText`. */
const TRIGGER_EVENTS = ['onPointerMove', 'onPointerLeave', 'onPointerDown', 'onFocus', 'onBlur', 'onClick'] as const;

// Full literals (Tailwind scan). One ink for the border and the text on a surface of its own, so the contrast does not
// depend on the row (hovered, selected). As tall as the tags beside it (20px: a caption line, the border and the padding;
// the 1px of the border comes out of a rem padding, so that both grow alike with the root font). The ends are fully
// rounded, against the 4px corners of a tag: the shape, not more weight or colour, tells the control from the labels.
// The `before:` box is the hit area, taller than the drawing and never wider (the tags are 4px away): its height, and the
// room for it, come from the wrapper (`MORE_ROOM`). The 1px margin keeps the focus line clear of the edge where the cell
// cuts its content.
const MORE = /* @__PURE__ */ (() =>
  'relative me-px inline-flex min-w-[max(1.5rem,24px)] shrink-0 cursor-pointer select-none items-center justify-center rounded-full border border-current ' +
  "before:absolute before:inset-x-0 before:top-1/2 before:h-(--rop-list-report-more-area) before:[translate:0_-50%] before:content-[''] " +
  'bg-rop-surface px-1 py-[calc(0.125rem-1px)] font-rop-sans text-rop-caption text-rop-control-ink tabular-nums ' +
  'rop-hover:bg-rop-surface-subtle active:bg-rop-surface-pressed ' +
  FOCUS_RING_INSET)();

/**
 * For the wrapper of the "+N": the height of its hit area, and the room for it. The cell cuts its content, and a hit area
 * taller than the wrapper would be cut with it. 24px with a mouse (WCAG 2.5.8); with a finger 44px, or the room of the row
 * when it is less, never under 24px. That room is the row height less the 3px of padding and line of a body cell
 * (`ROW_PITCH_EXTRA_PX`, which a class literal cannot interpolate; a unit test pins the two together): an app that sets
 * `box-sizing: border-box` on every element counts them inside the row height, and the row would grow by them.
 */
export const MORE_ROOM =
  'min-h-(--rop-list-report-more-area) [--rop-list-report-more-area:max(1.5rem,24px)] ' +
  'pointer-coarse:[--rop-list-report-more-area:max(24px,min(2.75rem,calc(var(--rop-list-report-row-height,2.75rem)-3px)))]';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * The "+N" button of `tagsCell`: one panel, the library's tooltip, for every gesture. It opens on hover and keyboard
 * focus as every tooltip does, and a click, a tap, Enter or Space toggles it (the public `Tooltip` closes on a click and
 * never opens on a tap). A mouse click on the panel the hover has just opened keeps it: closing it there would make it
 * flash, as the two gestures come together.
 *
 * The tooltip mounts at the first gesture (`internal/deferred-trigger`), and is not referenced by the button, whose
 * name already holds the same tags.
 */
export function MoreTags({ hidden, label }: { hidden: readonly string[]; label: string }) {
  const button = useRef<HTMLElement | null>(null);
  const [armed, setArmed] = useState(false);
  const [open, setOpen] = useState(false);
  /**
   * The panel was opened, or kept, by a click. Forgotten when it is really closed, not at each request to close: a hover
   * whose delay ends after the click asks to close and to open again at once, and the next click must still close it.
   */
  const clicked = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (!open) clicked.current = false;
  }, [open]);
  /**
   * The primary button of the pointer is down with the panel open: the click decides, not the press, which closes a
   * tooltip, nor the loss of focus that follows it in Safari. Over with the press, also when no click comes (the pointer went
   * away, the press was cancelled or opened the context menu): from then on Escape and leaving the button close it.
   */
  const pressed = useRef(false);
  const release = () => {
    pressed.current = false;
  };
  const { sink, queue, relay } = useDeferredTrigger(() => setArmed(true));

  // Each focus is judged when it happens: the one that mounts the tooltip reaches it later (see `TruncatedText`).
  const mountedAt = useRef<number | null>(null);
  mountedAt.current ??= now();
  const userFocus = useRef<SyntheticEvent<HTMLElement> | null>(null);
  const isUserFocus = (event: SyntheticEvent<HTMLElement>) => event === userFocus.current;
  useIsomorphicLayoutEffect(() => trackKeyboardNavigation(), []);

  const change = (next: boolean) => {
    if (!next && pressed.current) return;
    setOpen(next);
  };
  const click = (event: SyntheticEvent<HTMLElement>) => {
    // `detail` is 0 for a click from the keyboard.
    const keep = open && !clicked.current && (event as MouseEvent<HTMLElement>).detail > 0;
    // The tooltip's own handler, which runs next, closes it.
    if (open && !keep) return;
    // Prevented, that handler does nothing.
    event.preventDefault();
    // Opened here and not by Radix, which would have closed the tooltip of another element (a cut text under the pointer).
    if (!open) closeOtherTooltips();
    clicked.current = true;
    setOpen(true);
  };

  return (
    <>
      <button
        ref={button as RefObject<HTMLButtonElement | null>}
        type="button"
        aria-label={label}
        className={MORE}
        onPointerMove={relay('onPointerMove', undefined, (event) => (event as PointerEvent<HTMLElement>).pointerType !== 'touch')}
        onPointerLeave={relay('onPointerLeave', release)}
        onPointerDown={relay('onPointerDown', (event) => {
          pressed.current = open && (event as PointerEvent<HTMLElement>).button === 0;
        })}
        onPointerUp={release}
        onPointerCancel={release}
        onContextMenu={release}
        onFocus={relay(
          'onFocus',
          (event) => {
            userFocus.current = isKeyboardNavigating(mountedAt.current ?? 0) ? event : null;
          },
          isUserFocus,
        )}
        onBlur={relay('onBlur')}
        onClick={relay('onClick', click as GestureHandler, () => true)}
      >
        {/* "+2" has no letter to take a direction from: in a right-to-left page it would read "2+". */}
        <span dir="ltr">+{hidden.length}</span>
      </button>
      {armed ? (
        <TooltipInternal
          // Each tag keeps its own direction inside the list.
          content={hidden.map((tag, index) => (
            <Fragment key={index}>
              {index > 0 ? ', ' : null}
              <bdi>{tag}</bdi>
            </Fragment>
          ))}
          open={open}
          onOpenChange={change}
          isUserFocus={isUserFocus as (event: FocusEvent<HTMLElement>) => boolean}
        >
          <TriggerStandIn target={button} sink={sink} queue={queue} events={TRIGGER_EVENTS} />
        </TooltipInternal>
      ) : null}
    </>
  );
}
