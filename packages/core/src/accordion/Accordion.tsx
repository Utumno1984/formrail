import {
  createContext,
  createElement,
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useId,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import * as RadixAccordion from '@radix-ui/react-accordion';
import { controlText, designWarn } from '../internal/design-warn';
import { joinIds, presentReason, ReasonDescription } from '../internal/disabled-reason';
import { TooltipInternal } from '../tooltip/Tooltip';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import {
  DISCLOSURE_CONTENT,
  DISCLOSURE_CONTENT_INNER,
  DISCLOSURE_TRIGGER,
  TriggerBody,
  useDisclosureInert,
  type DisclosureState,
} from './Collapsible';

export type AccordionHeadingLevel = 2 | 3 | 4 | 5 | 6;

interface AccordionBaseProps extends Omit<ComponentPropsWithoutRef<'div'>, 'defaultValue' | 'dir' | 'onChange' | 'value'> {
  /** Blocks every item (with the `disabled` attribute; an item's `disabledReason` is then not shown). */
  disabled?: boolean;
  /**
   * Arrow keys used between triggers.
   * @default 'vertical'
   */
  orientation?: 'vertical' | 'horizontal';
  /** Text direction (matters for `orientation="horizontal"`). Default: inherited from the document. */
  dir?: 'ltr' | 'rtl';
  /**
   * Level of the heading that wraps each trigger (2–6).
   * @default 3
   */
  headingLevel?: AccordionHeadingLevel;
}

export interface AccordionSingleProps extends AccordionBaseProps {
  /** Which items can be open: `single` (at most one item at a time) or `multiple` (any number at once). It decides the shape of `value`, `defaultValue` and `onValueChange`: a string with `single`, an array of strings with `multiple`. */
  type: 'single';
  /**
   * Whether the open item can be closed by clicking it. With `false` one item always
   * stays open once opened: clicking it does nothing and does not call `onValueChange`.
   * @default true
   */
  collapsible?: boolean;
  /**
   * Controlled: the `value` of the open item with `type="single"` (`''` for none), the `value`s of the open items with `type="multiple"` (an array). Leave it `undefined` for uncontrolled.
   * With `single`, a value that matches no item leaves every item closed.
   */
  value?: string;
  /** Initial open item when uncontrolled (a string with `type="single"`), or initial open items (an array of strings with `type="multiple"`). */
  defaultValue?: string;
  /** Called **only** for a user gesture, never when `value` changes from outside, with the new open item (`''` for none) with `type="single"`, or the new array of open items with `type="multiple"`. */
  onValueChange?: (value: string) => void;
}

export interface AccordionMultipleProps extends AccordionBaseProps {
  /** Which items can be open: `single` (at most one item at a time) or `multiple` (any number at once). It decides the shape of `value`, `defaultValue` and `onValueChange`: a string with `single`, an array of strings with `multiple`. */
  type: 'multiple';
  /**
   * Controlled: the `value` of the open item with `type="single"` (`''` for none), the `value`s of the open items with `type="multiple"` (an array). Leave it `undefined` for uncontrolled.
   * With `single`, a value that matches no item leaves every item closed.
   */
  value?: string[];
  /** Initial open item when uncontrolled (a string with `type="single"`), or initial open items (an array of strings with `type="multiple"`). */
  defaultValue?: string[];
  /** Called **only** for a user gesture, never when `value` changes from outside, with the new open item (`''` for none) with `type="single"`, or the new array of open items with `type="multiple"`. */
  onValueChange?: (value: string[]) => void;
}

export type AccordionProps = AccordionSingleProps | AccordionMultipleProps;

export interface AccordionItemProps extends Omit<ComponentPropsWithoutRef<'div'>, 'value'> {
  /**
   * Unique inside the accordion; this is what `value` / `onValueChange` carry. In `type="single"`
   * the empty string is reserved for "none open": an item with `value=""` never opens (logs an error
   * in development).
   */
  value: string;
  /**
   * A disabled item cannot be toggled and is skipped by the arrow keys. Give a `disabledReason` whenever the user may
   * wonder why it is unavailable: a disabled item with no reason logs a development warning
   * (`[formrail] design: disabled-reason`).
   */
  disabled?: boolean;
  /**
   * Why the item is unavailable right now (e.g. "Available once a delivery address is set"). Given, the item is
   * disabled (it implies `disabled`): a click, a tap, Enter or Space never opens or closes it, and the arrow keys
   * still skip it, as for `disabled`. It also explains itself:
   * - its trigger is `aria-disabled="true"` instead of `disabled`, so it stays in the Tab order: Tab reaches it and a
   *   keyboard or screen reader user hears why;
   * - the reason is the trigger's accessible description (`aria-describedby`); its accessible name does not change;
   * - a tooltip shows the reason on hover, on keyboard focus and on a tap (never at mount).
   *
   * Plain text only. `undefined`, a non-string and a blank string count as no reason. Ignored while the whole
   * `Accordion` is `disabled`.
   */
  disabledReason?: string;
}

export type AccordionTriggerProps = Omit<ComponentPropsWithoutRef<'button'>, 'type'>;
export type AccordionContentProps = ComponentPropsWithoutRef<'div'>;

interface AccordionState {
  type: 'single' | 'multiple';
  current: string | string[];
  headingLevel: AccordionHeadingLevel;
  /** The whole accordion is `disabled`. */
  disabled: boolean;
}

interface ItemState extends DisclosureState {
  /** The item's `disabledReason`, when it has one. */
  reason: string | undefined;
  /** The item takes the `disabledReason` prop (whatever its value): its trigger goes through the reason's tooltip. */
  explained: boolean;
}

const AccordionContext = /* @__PURE__ */ createContext<AccordionState>({ type: 'single', current: '', headingLevel: 3, disabled: false });
const ItemContext = /* @__PURE__ */ createContext<ItemState | null>(null);

/** Marks the trigger of an item unavailable with a reason (`aria-disabled`, still focusable). */
const UNAVAILABLE_ATTR = 'data-rop-unavailable';
const ARROW_KEYS = new Set(['Home', 'End', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']);

/**
 * The arrow keys between the triggers when an item is unavailable with a reason. Radix skips only the triggers with
 * the `disabled` attribute; these ones keep their focus (Tab reaches them), so they are skipped here, with Radix's
 * own rules otherwise (wrap, Home / End, the axis of `orientation`, the side of `dir`). The key's default is
 * prevented, so Radix's handler does nothing after it. Nothing changes for an accordion with no such item.
 */
function moveSkippingUnavailable(event: KeyboardEvent<HTMLDivElement>, orientation: 'vertical' | 'horizontal' | undefined, rtl: boolean): void {
  if (!ARROW_KEYS.has(event.key)) return;
  const root = event.currentTarget;
  const own = [...root.querySelectorAll<HTMLButtonElement>('[data-radix-collection-item]')].filter(
    (node) => node.closest('[data-rop-accordion]') === root,
  );
  if (!own.some((node) => node.hasAttribute(UNAVAILABLE_ATTR))) return;
  const at = own.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const stops = own.filter((node) => !node.disabled && !node.hasAttribute(UNAVAILABLE_ATTR));
  if (stops.length === 0) return;
  // Radix's own default: vertical.
  const vertical = orientation !== 'horizontal';
  let step = 0;
  if (event.key === 'ArrowDown' && vertical) step = 1;
  else if (event.key === 'ArrowUp' && vertical) step = -1;
  else if (event.key === 'ArrowRight' && !vertical) step = rtl ? -1 : 1;
  else if (event.key === 'ArrowLeft' && !vertical) step = rtl ? 1 : -1;
  // An arrow of the other axis moves nothing, as with Radix, which also takes the key.
  event.preventDefault();
  let next: HTMLButtonElement | undefined;
  if (event.key === 'Home') next = stops[0];
  else if (event.key === 'End') next = stops[stops.length - 1];
  else if (step !== 0) {
    // From the focused trigger, also when it is itself a skipped one: the next stop on that side, wrapping.
    const after = own.slice(at + 1).filter((node) => stops.includes(node));
    const before = own.slice(0, at).filter((node) => stops.includes(node));
    next = step > 0 ? (after[0] ?? before[0]) : (before[before.length - 1] ?? after[after.length - 1]);
  }
  next?.focus();
}

const ROOT = 'w-full min-w-0 max-w-full font-rop-sans text-rop-body text-rop-text';
// The border belongs to the item; `overflow` is NOT set here (it would clip the trigger's focus ring).
const ITEM = 'min-w-0 border-b border-rop-border-subtle';
const HEADING = 'm-0 min-w-0 text-rop-body font-medium';

const clampLevel = (level: unknown): AccordionHeadingLevel =>
  level === 2 || level === 3 || level === 4 || level === 5 || level === 6 ? level : 3;

/**
 * Accordion: a stack of items, each a heading with a button that opens / closes its panel
 * (`type="single"` or `"multiple"`). Arrow keys (with wrap), Home and End move between the triggers;
 * disabled items are skipped. Closed panels are unmounted and `inert` while they animate out.
 * Controlled or uncontrolled without echo: `onValueChange` is called only for user gestures. Built
 * on Radix Accordion.
 */
export const Accordion = /* @__PURE__ */ forwardRef<HTMLDivElement, AccordionProps>(function Accordion(props, ref) {
  // The union is resolved by `type`; internally the props are handled loosely, then handed to Radix.
  const {
    type,
    value,
    defaultValue,
    onValueChange,
    collapsible = true,
    headingLevel,
    className,
    onKeyDown,
    ...rest
  } = props as Omit<AccordionSingleProps, 'type' | 'value' | 'defaultValue' | 'onValueChange'> & {
    type: 'single' | 'multiple';
    value?: string | string[];
    defaultValue?: string | string[];
    onValueChange?: (value: string | string[]) => void;
  };
  const empty = type === 'multiple' ? [] : '';
  // The uncontrolled state remembers the `type` it belongs to: if `type` changes on the same mounted
  // instance (single <-> multiple), the old shape (string vs array) is dropped for the new empty one.
  const [internal, setInternal] = useState<{ type: string; value: string | string[] }>({
    type,
    value: defaultValue ?? empty,
  });
  const current = value !== undefined ? value : internal.type === type ? internal.value : empty;
  const handleValueChange = (next: string | string[]) => {
    if (value === undefined) setInternal({ type, value: next });
    onValueChange?.(next);
  };
  const disabled = !!rest.disabled;
  const state = useMemo(
    () => ({ type, current, headingLevel: clampLevel(headingLevel), disabled }),
    [type, current, headingLevel, disabled],
  );
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || disabled) return;
    moveSkippingUnavailable(event, rest.orientation, rest.dir === 'rtl');
  };
  const common = { ...rest, ref, onKeyDown: handleKeyDown, 'data-rop-accordion': '', className: cn(ROOT, className) };
  return (
    <AccordionContext.Provider value={state}>
      {type === 'multiple' ? (
        <RadixAccordion.Root
          {...common}
          type="multiple"
          value={current as string[]}
          onValueChange={handleValueChange}
        />
      ) : (
        <RadixAccordion.Root
          {...common}
          type="single"
          collapsible={collapsible}
          value={current as string}
          onValueChange={handleValueChange}
        />
      )}
    </AccordionContext.Provider>
  );
});

/** One item: a trigger inside a heading, plus its panel. */
export const AccordionItem = /* @__PURE__ */ forwardRef<HTMLDivElement, AccordionItemProps>(function AccordionItem(props, ref) {
  const { className, value, disabled, disabledReason, ...rest } = props;
  const { type, current } = useContext(AccordionContext);
  const reason = presentReason(disabledReason);
  const unavailable = reason !== undefined;
  // In `single`, `''` means "none open" (Radix reads it that way): an item can never be open with it.
  const open = Array.isArray(current) ? current.includes(value) : type === 'single' && current !== '' && current === value;
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && value === '' && type === 'single') {
      console.error('[formrail] <AccordionItem value=""> in a `type="single"` Accordion can never open: `""` means "none open". Use a non-empty value.');
    }
  }, [value, type]);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const missingReason = !!disabled && !unavailable;
  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || !missingReason) return;
    designWarn(
      'disabled-reason',
      `<AccordionItem value="${value}"> "${controlText(triggerRef.current)}" is disabled with no disabledReason. Say why it is ` +
        'unavailable (disabledReason), or leave the item out if it never applies there.',
    );
  }, [missingReason, value]);
  // Whenever the prop is passed, whatever its value: a reason that comes and goes never remounts the trigger.
  const explained = 'disabledReason' in props;
  const state = useMemo(() => ({ open, triggerRef, reason, explained }), [open, reason, explained]);
  return (
    <ItemContext.Provider value={state}>
      {/* With a reason the item is not disabled for Radix: its trigger stays focusable (and blocks the toggle itself). */}
      <RadixAccordion.Item {...rest} value={value} disabled={unavailable ? false : disabled} ref={ref} className={cn(ITEM, className)} />
    </ItemContext.Provider>
  );
});

/** The button of an item (wrapped in a heading, `<h3>` by default). Pass the label as children. */
export const AccordionTrigger = /* @__PURE__ */ forwardRef<HTMLButtonElement, AccordionTriggerProps>(
  function AccordionTrigger(props, ref) {
    const { className, children, onClick, ...rest } = props;
    const { headingLevel, disabled: allDisabled } = useContext(AccordionContext);
    const item = useContext(ItemContext);
    // Depends on the stable ref object, not on the item context (re-created at every toggle).
    const triggerRef = item?.triggerRef;
    const reason = allDisabled ? undefined : item?.reason;
    const unavailable = reason !== undefined;
    const mergedRef = useMemo(
      () =>
        composeRefs(ref, (node: HTMLButtonElement | null) => {
          if (triggerRef) triggerRef.current = node;
        }),
      [ref, triggerRef],
    );
    const trigger = (reasonId?: string) => (
      <RadixAccordion.Trigger
        {...rest}
        // Radix writes its own `aria-disabled` (an open item that cannot be closed): only a reason replaces it.
        {...(unavailable ? { 'aria-disabled': true, [UNAVAILABLE_ATTR]: '' } : {})}
        aria-describedby={unavailable ? joinIds(reasonId, rest['aria-describedby']) : rest['aria-describedby']}
        ref={mergedRef}
        // Prevented, the click (Enter and Space are a click on a button) does not toggle the item.
        onClick={(event) => {
          onClick?.(event);
          if (unavailable) event.preventDefault();
        }}
        className={cn(DISCLOSURE_TRIGGER, className)}
      >
        <TriggerBody>{children}</TriggerBody>
        {unavailable && reasonId ? <ReasonDescription id={reasonId}>{reason}</ReasonDescription> : null}
      </RadixAccordion.Trigger>
    );
    return (
      <RadixAccordion.Header asChild>
        {createElement(
          `h${headingLevel}`,
          { className: HEADING },
          item?.explained ? (
            <Explained reason={reason} render={trigger} />
          ) : (
            trigger()
          ),
        )}
      </RadixAccordion.Header>
    );
  },
);

/** The reason's tooltip around the trigger of an item that takes a `disabledReason`, and the id of its description. */
function Explained({ reason, render }: { reason: string | undefined; render: (reasonId: string) => ReactElement }) {
  const reasonId = useId();
  return (
    <TooltipInternal content={reason} explainsDisabled>
      {render(reasonId)}
    </TooltipInternal>
  );
}

/**
 * The panel of an item (`role="region"` labelled by its trigger). Unmounted when closed. Note:
 * `useFocusFirstInvalidField` does not open a closed panel (a field inside it is not in the DOM):
 * open the item yourself before focusing such a field.
 */
export const AccordionContent = /* @__PURE__ */ forwardRef<HTMLDivElement, AccordionContentProps>(
  function AccordionContent(props, ref) {
    const { className, children, ...rest } = props;
    const item = useContext(ItemContext);
    const node = useRef<HTMLDivElement | null>(null);
    const mergedRef = useMemo(() => composeRefs(ref, node), [ref]);
    const fallback = useRef<DisclosureState>({ open: false, triggerRef: { current: null } });
    const shared = item ?? fallback.current;
    useDisclosureInert(shared.open, node, shared);
    return (
      <RadixAccordion.Content {...rest} ref={mergedRef} className={cn(DISCLOSURE_CONTENT, className)}>
        <div className={DISCLOSURE_CONTENT_INNER}>{children}</div>
      </RadixAccordion.Content>
    );
  },
);
