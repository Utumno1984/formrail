import {
  createContext,
  forwardRef,
  useContext,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { Slot } from '@radix-ui/react-slot';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { isKeyboardNavigating, now, trackKeyboardNavigation } from '../internal/keyboard-navigation';
import { announceHidden, announceShown, closeOtherTooltips, opensAtOnceOutsideRadix } from '../internal/tooltip-coordination';
import { overlayLayer } from '../overlay/layers';
import { cn } from '../utils/cn';

/** Hover delay before a tooltip opens, in ms, unless a provider or a `Tooltip` says otherwise. */
export const TOOLTIP_DEFAULT_DELAY = 500;
/** After a tooltip closes, moving to another trigger within this time opens it with no delay. */
export const TOOLTIP_DEFAULT_SKIP_DELAY = 300;

export type TooltipSide = 'top' | 'right' | 'bottom' | 'left';
export type TooltipAlign = 'start' | 'center' | 'end';

// Full literals (Tailwind scan). The maximum width is a real one on the content element; long text
// wraps (`[overflow-wrap:anywhere]`, also for a single long word). Pointer events stay on (the
// tooltip is hoverable, see `Tooltip`) but it can never take the focus: it has no `tabindex`.
// The library ships no box-sizing reset (boxes are content-box): the 19rem maximum plus the 1rem of
// horizontal padding is exactly the 20rem outer width. On a narrow screen the maximum shrinks to the
// room Radix measures for the content (viewport minus the collision padding, or the room beside the
// trigger on the left/right sides), minus the padding, so the box always fits and the text wraps.
const CONTENT =
  'max-w-[min(19rem,calc(var(--radix-tooltip-content-available-width,100vw)-1rem))] rounded-rop-md bg-rop-text px-2 py-1 font-rop-sans text-rop-label text-rop-surface ' +
  '[overflow-wrap:anywhere] [box-shadow:0_2px_8px_rgb(0_0_0/0.25)]';

// Lets a `Tooltip` know whether it sits inside a `TooltipProvider`, to supply a local one if not.
const ProviderPresent = /* @__PURE__ */ createContext(false);

// Between Radix's trigger and the child: Radix sets `aria-describedby` on whatever it wraps, and a prop on its own
// trigger does not undo it (its `Slot` concatenates the two). A tooltip that is the label drops it here, before this
// `Slot` merges the child's own description back. Always in the tree, so a new `relationship` never remounts the trigger.
const TriggerDescription = /* @__PURE__ */ forwardRef<HTMLElement, HTMLAttributes<HTMLElement> & { describes: boolean }>(
  function TriggerDescription({ describes, ...props }, ref) {
    // Removed, not set to `undefined`: a child that spreads its props over its own description keeps it.
    const passed = { ...props };
    if (!describes) delete passed['aria-describedby'];
    return <Slot ref={ref} {...passed} />;
  },
);

export interface TooltipProviderProps {
  /** Hover delay in ms before a tooltip opens. */
  delayDuration?: number;
  /** Time in ms after a close during which the next tooltip opens with no delay. */
  skipDelayDuration?: number;
  /** The part of the app whose tooltips share these delays (usually the whole app). */
  children?: ReactNode;
}

/**
 * Shared timing for every `Tooltip` below it: one tooltip at a time, and moving between adjacent
 * triggers opens the next one at once. Optional: a `Tooltip` outside any provider creates its own
 * (with the default timings), at the price of losing the "skip the delay" behaviour across triggers.
 */
export function TooltipProvider({
  delayDuration = TOOLTIP_DEFAULT_DELAY,
  skipDelayDuration = TOOLTIP_DEFAULT_SKIP_DELAY,
  children,
}: TooltipProviderProps) {
  return (
    <ProviderPresent.Provider value>
      <RadixTooltip.Provider delayDuration={delayDuration} skipDelayDuration={skipDelayDuration}>
        {children}
      </RadixTooltip.Provider>
    </ProviderPresent.Provider>
  );
}

export interface TooltipProps {
  /**
   * The text. `""` (also whitespace only), `null`, `undefined` and `false` mean "no tooltip": nothing
   * opens and the trigger gets no `aria-describedby`. Plain, non-interactive content only.
   */
  content?: ReactNode;
  /**
   * What the text is to the trigger. `'description'` adds to what the trigger says (a shortcut, a
   * consequence, a longer explanation): the trigger gets `aria-describedby` while the tooltip is open.
   * `'label'` when the text only shows the name the trigger already has (an icon button with an
   * `aria-label`): no `aria-describedby` is added, so the name is not read twice. The tooltip never
   * creates a name, so give the trigger its own; a description the trigger already has is kept. With
   * `disabledTriggerFocusable` and a disabled child the focused wrapper has no name, so it is described.
   * @default 'description'
   */
  relationship?: 'description' | 'label';
  /**
   * Preferred side; flips to the opposite one when it would leave the viewport.
   * @default 'top'
   */
  side?: TooltipSide;
  /**
   * Alignment along that side.
   * @default 'center'
   */
  align?: TooltipAlign;
  /**
   * Distance from the trigger in px.
   * @default 6
   */
  sideOffset?: number;
  /** Hover delay in ms for this tooltip; defaults to the provider's (`500` without one). */
  delayDuration?: number;
  /**
   * Controlled open state. It is the consumer's responsibility not to open it at mount: the
   * "only on a real gesture" guarantee applies to the uncontrolled tooltip.
   */
  open?: boolean;
  /** Called with the requested state (hover, keyboard focus, Escape, click, scroll). */
  onOpenChange?: (open: boolean) => void;
  /**
   * A trigger with the `disabled` attribute gets no tooltip, because a disabled control receives no
   * pointer or focus events. With this prop it is wrapped in a focusable `span` that does: the
   * span (not the disabled control) is then the trigger and the tab stop. Wrapping happens only
   * while the child is disabled, so toggling `disabled` remounts the child (its internal state is
   * lost), and the span is `inline-flex`, which can change the child's layout (a `w-full` or
   * `flex-1` child no longer fills its parent). The span has no role of its own: the reason is
   * announced as its description, the disabled control inside keeps its name.
   * @default false
   */
  disabledTriggerFocusable?: boolean;
  /**
   * The trigger: exactly one element, which receives the handlers and `ref` (`asChild`). A custom
   * component must spread its props and forward its `ref` onto the DOM element, or the tooltip
   * never opens. `disabled` is read from this element's own props, so put it there. Compose with
   * other `asChild` triggers by wrapping them: `<Tooltip><DialogTrigger asChild><Button/></DialogTrigger></Tooltip>`,
   * not the other way round (`Tooltip` does not forward props or a `ref` to a parent trigger). A
   * missing child (`false`, `null`, e.g. `{allowed && <Button/>}`) renders nothing.
   */
  children: ReactElement | false | null | undefined;
}

function isEmptyContent(content: ReactNode): boolean {
  if (content === null || content === undefined || content === false) return true;
  return typeof content === 'string' && content.trim() === '';
}

/** Not exported from the package: options for the library's own components. */
export interface TooltipInternalProps extends TooltipProps {
  /**
   * Asked on the pointer move / focus that would start an opening, before Radix hears of it. When it
   * returns `false` the gesture is ignored (default prevented): Radix never notifies the shared
   * provider, so a refusal does not switch the other tooltips to "no delay". While open, it is asked
   * again after every render and the tooltip closes through Radix as soon as it returns `false`.
   */
  canOpen?: () => boolean;
  /**
   * Whether a focus of the trigger is the user's (default: a focus-moving key held down, see `isKeyboardNavigating`).
   * For a trigger whose tooltip mounts at its first gesture (`TruncatedText`), which judges each focus when it
   * happens: the focus that mounted the tooltip reaches it afterwards, when the key may be up already.
   */
  isUserFocus?: (event: FocusEvent<HTMLElement>) => boolean;
}

/**
 * Tooltip (wraps `@radix-ui/react-tooltip`). Opens on **real gestures only**: the pointer resting on
 * the trigger for `delayDuration`, or the focus arriving by keyboard (Tab, Shift+Tab, arrows). A
 * programmatic focus (a Dialog focusing its first button, `autoFocus`) never opens it, and nothing is
 * open at mount. Escape closes only the tooltip (the Dialog around it stays open); a click or tap
 * closes it; scrolling a scrollable ancestor of the trigger closes it. It sits on the `tooltip`
 * level, above popovers and modals, and is hoverable (moving the pointer onto it keeps it open, as
 * WCAG 1.4.13 asks) but never takes focus. Touch: a tap runs the trigger's action and opens nothing.
 *
 * The trigger is described by the tooltip through `aria-describedby`, only while it is open, unless
 * `relationship="label"` says the text is its name. A `Tooltip` outside a `TooltipProvider` works (it
 * supplies its own provider).
 *
 * One at a time with the hint of a control's `disabledReason` too (`Button`, an inline row action, a
 * tab, an accordion item): whichever opens closes the other, and the pointer moving from that hint to
 * this trigger opens the tooltip with no delay, as between two tooltips of the same provider.
 */
export function Tooltip(props: TooltipProps) {
  return <TooltipInternal {...props} />;
}

export function TooltipInternal({
  canOpen,
  isUserFocus,
  content,
  relationship = 'description',
  side = 'top',
  align = 'center',
  sideOffset = 6,
  delayDuration,
  open: openProp,
  onOpenChange,
  disabledTriggerFocusable = false,
  children,
}: TooltipInternalProps) {
  const hasProvider = useContext(ProviderPresent);
  useEffect(() => trackKeyboardNavigation(), []);
  // When this tooltip (and so its trigger) was first rendered: a focus that reaches a trigger mounted
  // after the key went down is the app's (a menu opened by ArrowDown), not the user's.
  const mountedAt = useRef<number | null>(null);
  mountedAt.current ??= now();

  // The open state lives here (never Radix's `defaultOpen`), so a tooltip can only open through
  // `onOpenChange`, i.e. through a gesture, and a blocked one is forced closed.
  const [innerOpen, setInnerOpen] = useState(false);
  const empty = isEmptyContent(content);
  const child = isValidElement<{ disabled?: boolean }>(children) ? children : null;
  const triggerDisabled = !!child?.props.disabled;
  const blocked = empty || (triggerDisabled && !disabledTriggerFocusable);
  // Derived reset: a state left `true` must not reopen the tooltip when it is unblocked.
  if (blocked && innerOpen) setInnerOpen(false);
  const open = blocked ? false : (openProp ?? innerOpen);

  // One tooltip-like overlay at a time with the library's reason hints (see `internal/tooltip-coordination`): this
  // tooltip says when it is shown, and opens at once when the pointer arrives from a hint, which Radix never hears of.
  // `outsideRadix`: the opening was that one, not Radix's own; `enteredAtOnce`: this pointer entry already used it.
  const outsideRadix = useRef(false);
  const enteredAtOnce = useRef(false);
  useEffect(() => {
    if (!open) return undefined;
    const owner = {};
    announceShown(owner, !outsideRadix.current);
    return () => {
      announceHidden(owner);
      outsideRadix.current = false;
    };
  }, [open]);

  const handleOpenChange = (next: boolean) => {
    if (blocked) return;
    outsideRadix.current = false;
    if (openProp === undefined) setInnerOpen(next);
    onOpenChange?.(next);
  };

  // Radix opens on every focus event; the only ones that count are the user's own. A prevented
  // handler is skipped by Radix's composed one, which also keeps a blocked tooltip from touching the
  // provider's shared "a tooltip is open" state (it would skip the delay of the next tooltip).
  const gateFocus = (event: FocusEvent<HTMLElement>) => {
    const fromUser = isUserFocus ? isUserFocus(event) : isKeyboardNavigating(mountedAt.current ?? 0);
    if (blocked || !fromUser || (canOpen && !canOpen())) event.preventDefault();
  };
  const gatePointer = (event: PointerEvent<HTMLElement>) => {
    if (blocked || (canOpen && !canOpen())) {
      event.preventDefault();
      return;
    }
    // A reason hint shown or just gone: open now, as Radix does from one of its own tooltips (`skipDelayDuration`).
    // Radix does not hear this move (it would start its delay); the hint closes on Radix's own "a tooltip opens" signal.
    if (open || enteredAtOnce.current || event.pointerType === 'touch' || !opensAtOnceOutsideRadix()) return;
    event.preventDefault();
    enteredAtOnce.current = true;
    closeOtherTooltips();
    handleOpenChange(true);
    outsideRadix.current = true;
  };

  // An open tooltip that may no longer be open (its trigger changed): close it through Radix, so the
  // provider hears the close too (a controlled `open` going `false` by itself would leave it
  // believing a tooltip is still up and the next one would skip its delay). Radix's own trigger
  // closes when the trigger loses the focus (`composeEventHandlers(props.onBlur, context.onClose)`,
  // same DOM node): a `focusout` dispatched on the trigger reaches that composed handler without the
  // focus actually moving. `stopPropagation` in our own `onBlur` - composed *before* Radix's - keeps
  // React from also calling `onBlur` on the trigger's ancestors (a `Field`, a consumer that saves on
  // focus loss),
  // while Radix's own handler on that same node still runs right after (same target, same phase:
  // `stopPropagation` only stops the climb to the next one up, not sibling handlers already queued
  // on this one). The synthetic event never reaches `document`, so it cannot dismiss a Dialog above
  // or reach the app's own `keydown` listeners either.
  const triggerRef = useRef<HTMLButtonElement>(null);
  const forcedCloseRef = useRef(false);
  useEffect(() => {
    if (open && canOpen && !canOpen()) {
      forcedCloseRef.current = true;
      triggerRef.current?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      forcedCloseRef.current = false;
    }
  });
  const handleTriggerBlur = (event: FocusEvent<HTMLElement>) => {
    if (forcedCloseRef.current) event.stopPropagation();
  };

  const wrapped = triggerDisabled && disabledTriggerFocusable;

  // Development only: a `'label'` that cannot be true, once per mount.
  const warned = useRef(false);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      const node = triggerRef.current;
      if (!open || relationship !== 'label' || warned.current || !node) return;
      // A few common sources of a name, not the accessible name computation: enough not to warn on a named trigger.
      const named =
        node.getAttribute('aria-label')?.trim() ||
        node.getAttribute('aria-labelledby')?.trim() ||
        node.textContent?.trim() ||
        node.getAttribute('title')?.trim() ||
        node.querySelector('img[alt]:not([alt=""]), [aria-label], [aria-labelledby]') ||
        (node as HTMLInputElement).labels?.length ||
        (node.matches('input[type="submit"], input[type="button"], input[type="reset"]') && node.getAttribute('value')?.trim());
      if (!wrapped && named) return;
      warned.current = true;
      console.warn(
        `[formrail] <Tooltip relationship="label">: ${
          wrapped
            ? 'the disabled trigger is wrapped in a focusable span that has no name, so the tooltip stays its description.'
            : 'the trigger seems to have no name (no `aria-label`, text, label, image `alt` or `title`). The tooltip does not name it: give it an `aria-label`.'
        }`,
      );
    }
  }, [open, relationship, wrapped]);

  if (!child) return <>{children}</>;

  const trigger = wrapped ? (
    // The disabled control would swallow the pointer events: let them reach the span.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the documented opt-in: the span is the tab stop
    <span tabIndex={0} className="inline-flex max-w-full [&>*]:pointer-events-none">
      {children}
    </span>
  ) : (
    children
  );

  const tree = (
    <RadixTooltip.Root open={open} onOpenChange={handleOpenChange} delayDuration={delayDuration}>
      <RadixTooltip.Trigger
        asChild
        ref={triggerRef}
        onFocus={gateFocus}
        onPointerMove={gatePointer}
        onPointerLeave={() => {
          enteredAtOnce.current = false;
        }}
        onBlur={handleTriggerBlur}
      >
        <TriggerDescription describes={wrapped || relationship !== 'label'}>{trigger}</TriggerDescription>
      </RadixTooltip.Trigger>
      {/* Mounted only while open: a closed tooltip must not cost a Portal and a Presence per trigger, and
          no exit animation needs them after the close. */}
      {open ? (
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={side}
            align={align}
            sideOffset={sideOffset}
            collisionPadding={8}
            className={cn(CONTENT, overlayLayer.tooltip)}
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      ) : null}
    </RadixTooltip.Root>
  );

  return hasProvider ? (
    tree
  ) : (
    <TooltipProvider>{tree}</TooltipProvider>
  );
}
