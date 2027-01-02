import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
} from 'react';
import * as RadixTabs from '@radix-ui/react-tabs';
import { controlText, designWarn } from '../internal/design-warn';
import { joinIds, presentReason, ReasonDescription } from '../internal/disabled-reason';
import { splitHostClasses } from '../internal/margin-classes';
import { ReasonHint } from '../internal/reason-hint';
import { SCROLL_EDGES_BOX, SCROLL_EDGES_LIST, useScrollEdges } from '../internal/scroll-edges';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { FOCUS_RING_DISABLED_DEEP, FOCUS_RING_INSET, FOCUS_RING_INSET_CLEAR, FOCUS_RING_INSET_DEEP } from '../internal/focus-ring';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

export type TabsActivationMode = 'automatic' | 'manual';
export type TabsOrientation = 'horizontal' | 'vertical';

export interface TabsProps extends Omit<ComponentPropsWithoutRef<'div'>, 'defaultValue' | 'dir' | 'onChange'> {
  /**
   * Controlled selection: the `value` of the selected tab. Omit the prop (leave it `undefined`)
   * to leave the tabs uncontrolled. A value that matches no tab shows no panel (and logs an error
   * in development); it is never "corrected" through `onValueChange`.
   */
  value?: string;
  /** Initial selection when uncontrolled. */
  defaultValue?: string;
  /**
   * Called with the tab's value **only** for a user gesture (click, arrow keys in `automatic`,
   * Enter/Space in `manual`). Never called when `value` changes from outside.
   */
  onValueChange?: (value: string) => void;
  /**
   * Direction of the arrow keys (and `aria-orientation`).
   * @default 'horizontal'
   */
  orientation?: TabsOrientation;
  /** Text direction; left/right arrows are swapped in `rtl`. Default: inherited from the document. */
  dir?: 'ltr' | 'rtl';
  /**
   * `automatic`: moving focus with the arrows selects the tab. `manual`: the arrows only
   * move focus; Enter or Space selects.
   * @default 'automatic'
   */
  activationMode?: TabsActivationMode;
  /**
   * Keep inactive panels mounted (with the `hidden` attribute), so their state (e.g. a typed
   * value) survives a tab change; inactive panels are unmounted otherwise. Can be
   * overridden per `TabsContent`.
   * @default false
   */
  keepMounted?: boolean;
}

export interface TabsListProps extends ComponentPropsWithoutRef<'div'> {
  /** Accessible name of the tab list. Required: this or `aria-labelledby`. */
  'aria-label'?: string;
  /** Id of the element that names the tab list (e.g. a visible heading). Required: this or `aria-label`. */
  'aria-labelledby'?: string;
  /**
   * Classes for the list (the `tablist` element), merged with its own: a conflicting class wins. Horizontal: margin
   * utilities go on the root instead, the scroll box around the list and the indicators of hidden tabs at its edges,
   * so the margin is around the whole control and the indicators stay on the list. A margin set in another way
   * (`style`, a class of your own) then has no effect. A variant that reads the state of the list
   * (`data-[orientation=horizontal]:`) reads the root instead, so it never matches and its negation always does.
   * Vertical: the list is the root, every class stays on it.
   */
  className?: string;
}

export interface TabsTriggerProps extends Omit<ComponentPropsWithoutRef<'button'>, 'value' | 'type'> {
  /** The value this tab stands for. Must be unique inside the `Tabs`; pairs with a `TabsContent`. */
  value: string;
  /**
   * A disabled tab is skipped by the arrow keys; if it is the selected one it stays selected. Give a
   * `disabledReason` whenever the user may wonder why it is unavailable: a disabled tab with no reason logs a
   * development warning (`[formrail] design: disabled-reason`).
   */
  disabled?: boolean;
  /**
   * Why the tab is unavailable right now (e.g. "Available once the record is saved"). Given, the tab is unavailable
   * (it implies `disabled`: a click, a tap, Enter, Space or the focus never selects it, and a selected tab stays
   * selected), but it explains itself, the same rule as a `MenuItem` with a reason:
   * - `aria-disabled="true"` instead of the `disabled` attribute;
   * - it is a stop of the arrow keys (the focus reaches it, nothing is selected), so a keyboard or screen reader
   *   user can hear and read why;
   * - the reason is its accessible description (`aria-describedby`); its accessible name does not change;
   * - a hint shows the reason on hover, on keyboard focus and on a tap (never at mount); Escape hides it.
   *
   * Plain text only.
   * `false`, `null`, `undefined` and a blank string count as no reason, so `!selected && reason` can be passed as is.
   * It wins over `disabled`.
   */
  disabledReason?: string | false | null | undefined;
}

export interface TabsContentProps extends Omit<ComponentPropsWithoutRef<'div'>, 'value'> {
  /** The tab this panel belongs to. */
  value: string;
  /** Overrides `Tabs`' `keepMounted` for this panel. */
  keepMounted?: boolean;
}

interface TabsState {
  orientation: TabsOrientation;
  keepMounted: boolean;
  /** The selected value (controlled or internal), so a panel can tell if it is the active one. */
  current: string | undefined;
  /** The effective text direction (the `dir` prop, else the inherited one once mounted). */
  dir: 'ltr' | 'rtl' | undefined;
}

const TabsContext = /* @__PURE__ */ createContext<TabsState>({
  orientation: 'horizontal',
  keepMounted: false,
  current: undefined,
  dir: undefined,
});

// Full literals (Tailwind scan). One line of 2px (#1188), the same width in every state: each tab draws its own part, grey
// or, selected, in the primary colour, so selecting a tab changes colours only, never the box: no layout shift. The rest of
// the line (after the last tab, in a gap a `className` adds) is drawn on the same 2px: horizontal, by the box around the
// list, which does not scroll; vertical, by the background of the list. The tabs are positioned to be painted over it,
// and an unselected one has a transparent line: the grey is painted once (no step at a fractional pixel density).
const ROOT =
  'flex min-w-0 max-w-full font-rop-sans text-rop-body text-rop-text ' +
  'data-[orientation=horizontal]:flex-col data-[orientation=vertical]:flex-row ' +
  // The side of the vertical line: the end one, by the `dir` the root always has (Radix). Not `:dir()`, which a CSS
  // build with older targets rewrites into a list of languages.
  '[--rop-tabs-line-side:right] [&[dir=rtl]]:[--rop-tabs-line-side:left]';
const LIST =
  'flex min-w-0 shrink-0 data-[orientation=horizontal]:flex-row ' +
  'data-[orientation=vertical]:flex-col data-[orientation=vertical]:overflow-y-auto ' +
  // A background, not a pseudo-element, so a gap between the tabs keeps its line. `local`: laid out on the content, as the
  // tabs are; on the box, a scrollbar that takes room would cover it.
  'data-[orientation=vertical]:bg-[linear-gradient(var(--color-rop-border-subtle),var(--color-rop-border-subtle))] ' +
  'data-[orientation=vertical]:bg-size-[2px_100%] data-[orientation=vertical]:bg-position-(--rop-tabs-line-side) data-[orientation=vertical]:bg-no-repeat data-[orientation=vertical]:bg-local ' +
  'data-[orientation=vertical]:supports-[print-color-adjust:exact]:print:[print-color-adjust:exact] ' +
  // Forced colours drop a gradient unless the list opts out; its children opt in again. Opted out, the list would keep a
  // background colour of the consumer under text in system colours: it takes `Canvas`.
  'forced-colors:data-[orientation=vertical]:bg-[linear-gradient(CanvasText,CanvasText)] ' +
  'supports-[forced-color-adjust:none]:forced-colors:data-[orientation=vertical]:[forced-color-adjust:none] ' +
  'supports-[forced-color-adjust:none]:forced-colors:data-[orientation=vertical]:bg-[Canvas]! ' +
  'supports-[forced-color-adjust:auto]:forced-colors:data-[orientation=vertical]:[&>*]:[forced-color-adjust:auto]';
const TRIGGER = /* @__PURE__ */ (() =>
  'relative inline-flex max-w-64 min-w-0 shrink-0 cursor-pointer items-center border-0 border-solid border-transparent bg-transparent bg-clip-padding ' +
  'px-3 py-2 font-rop-sans text-rop-body font-medium text-rop-text-muted ' +
  'data-[orientation=horizontal]:border-b-2 ' +
  'data-[orientation=vertical]:border-e-2 data-[orientation=vertical]:justify-start data-[orientation=vertical]:text-start ' +
  'not-forced-colors:data-[state=active]:border-rop-primary not-forced-colors:not-data-[disabled]:data-[state=active]:text-rop-text ' +
  'forced-colors:border-[CanvasText] forced-colors:data-[state=active]:border-[Highlight] ' +
  // `data-disabled`: a disabled tab, with the `disabled` attribute or, with a reason, `aria-disabled`.
  'not-data-[disabled]:not-data-[state=active]:rop-hover:bg-rop-surface-subtle not-data-[disabled]:not-data-[state=active]:rop-hover:text-rop-text ' +
  // Grey (#876), never an opacity: a tab unavailable with a reason is a focus stop, and its line is grey too.
  'data-[disabled]:cursor-not-allowed data-[disabled]:text-rop-disabled-content forced-colors:data-[disabled]:text-[GrayText] ' +
  // Drawn inside the box: never clipped by the scrolling list. Not after a click (see `handleMouseDown`).
  FOCUS_RING_INSET_DEEP + ' ' + FOCUS_RING_DISABLED_DEEP + ' data-[rop-pointer]:focus-visible:after:[outline-style:none] ' +
  'motion-safe:[transition-property:border-color,color,background-color] motion-safe:duration-[var(--motion-rop-feedback-duration)] ' +
  'motion-safe:ease-[var(--motion-rop-feedback-easing)]')();
const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),' +
  'textarea:not([disabled]),summary,[contenteditable]:not([contenteditable="false"]),[tabindex]:not([tabindex^="-"])';
const LABEL ='min-w-0 truncate';
const CONTENT = /* @__PURE__ */ (() =>
  // Clear of the edge: the line would touch the rule of the list.
  'min-w-0 flex-1 data-[state=inactive]:hidden ' + FOCUS_RING_INSET + ' ' + FOCUS_RING_INSET_CLEAR)();

/**
 * Tabs: tablist / tab / tabpanel pattern with roving tabindex and arrow keys (Home/End, wrap,
 * disabled tabs skipped, RTL and vertical aware), `automatic` or `manual` activation, and an
 * optional `keepMounted` for inactive panels. Built on Radix Tabs. `onValueChange` is called only
 * for user gestures, never when a controlled `value` changes from outside.
 */
export const Tabs = /* @__PURE__ */ forwardRef<HTMLDivElement, TabsProps>(function Tabs(props, ref) {
  const {
    orientation = 'horizontal',
    keepMounted = false,
    className,
    value,
    defaultValue,
    onValueChange,
    ...rest
  } = props;
  // The selection is kept here (not in Radix) so panels know whether they are the active one.
  // Radix only calls its callback for user gestures, which is what keeps `onValueChange` echo-free.
  const [internal, setInternal] = useState(defaultValue);
  const current = value !== undefined ? value : internal;
  // Radix reports a click on mousedown and again on focus (same task): the second report of the
  // same gesture is dropped, but a later gesture towards the same tab (a controlled parent that
  // refused the change) is a new request and goes through.
  const recent = useRef<string | undefined>(undefined);
  const handleValueChange = (next: string) => {
    if (next === current || next === recent.current) return;
    recent.current = next;
    setTimeout(() => {
      recent.current = undefined;
    }, 0);
    if (value === undefined) setInternal(next);
    onValueChange?.(next);
  };
  const root = useRef<HTMLDivElement>(null);
  const mergedRef = useMemo(() => composeRefs(ref, root), [ref]);
  // Radix falls back to LTR (and writes `dir="ltr"`) when no `dir` is given: inherit the real
  // direction of the surrounding document once mounted instead.
  const [inheritedDir, setInheritedDir] = useState<'ltr' | 'rtl' | undefined>(undefined);
  useIsomorphicLayoutEffect(() => {
    const parent = root.current?.parentElement;
    if (!parent || rest.dir) return;
    const computed = getComputedStyle(parent).direction === 'rtl' ? 'rtl' : 'ltr';
    setInheritedDir((prev) => (prev === computed ? prev : computed));
  }, [rest.dir]);
  const dir = rest.dir ?? inheritedDir;
  const state = useMemo(
    () => ({ orientation, keepMounted, current, dir }),
    [orientation, keepMounted, current, dir],
  );
  // Radix's root is always controlled and needs a string: "nothing selected" is a per-instance
  // value no consumer tab can have (an empty string would select a tab with `value=""`).
  const noSelection = `\u0000rop-no-selection:${useId()}`;

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' || value === undefined) return;
    const el = root.current;
    if (!el) return;
    const own = (node: Element) => node.closest('[data-rop-tabs]') === el;
    let warned = false;
    const check = () => {
      const tabs = Array.from(el.querySelectorAll('[role="tab"]')).filter(own);
      const unmatched = tabs.length > 0 && !tabs.some((t) => t.getAttribute('aria-selected') === 'true');
      if (unmatched && !warned) console.error(`[formrail] <Tabs value="${value}"> matches no tab: no panel is shown.`);
      warned = unmatched;
    };
    check();
    // The set of tabs can change without `Tabs` rendering (a child owns the list) while `value`
    // stays the same: look again whenever tabs are added or removed.
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(check);
    observer.observe(el, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [value]);

  return (
    <TabsContext.Provider value={state}>
      <RadixTabs.Root
        {...rest}
        dir={dir}
        value={current ?? noSelection}
        onValueChange={handleValueChange}
        orientation={orientation}
        ref={mergedRef}
        data-rop-tabs=""
        className={cn(ROOT, className)}
      />
    </TabsContext.Provider>
  );
});

/**
 * The row (or column, when vertical) of tabs. Scrolls on its own axis when it does not fit; the
 * focused tab is always brought into view, so every tab is reachable with the arrow keys. A
 * horizontal list that overflows shows an indicator on each side that hides tabs (a fade ending in
 * a chevron); clicking it scrolls one view towards that side.
 */
export const TabsList = /* @__PURE__ */ forwardRef<HTMLDivElement, TabsListProps>(function TabsList(props, ref) {
  const { className, ...rest } = props;
  const named = Boolean(rest['aria-label'] ?? rest['aria-labelledby']);
  const { orientation, dir } = useContext(TabsContext);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && !named) console.error('[formrail] <TabsList> has no accessible name: pass `aria-label` or `aria-labelledby`.');
  }, [named]);
  const horizontal = orientation === 'horizontal';
  // Horizontal: the scroll box holds the list and the edge indicators, so the consumer's margins go around the box and
  // any other margin is cancelled on the list, which would move away from the indicators (#1099). Vertical: the box is
  // `contents`, the list is the box.
  const { host: margin, rest: listClasses } = horizontal ? splitHostClasses(className, ['margin']) : { host: '', rest: className };
  const listEl = useRef<HTMLDivElement>(null);
  const mergedRef = useMemo(() => composeRefs(ref, listEl), [ref]);
  const edges = useScrollEdges(listEl, horizontal, dir);
  return (
    // Always rendered, so switching orientation never remounts the tablist (which would drop the
    // focus); vertical: `contents`, the list stays the flex item of the root as before.
    <div className={horizontal ? cn(SCROLL_EDGES_BOX, margin) : 'contents'} data-rop-tabs-scroll="">
      <RadixTabs.List {...rest} ref={mergedRef} data-orientation={orientation} className={cn(LIST, horizontal && SCROLL_EDGES_LIST, horizontal && 'm-0!', listClasses)} />
      {edges}
    </div>
  );
});

/** One tab. The selected one is drawn with a border of the same width as the others. */
export const TabsTrigger = /* @__PURE__ */ forwardRef<HTMLButtonElement, TabsTriggerProps>(
  function TabsTrigger(props, ref) {
    const { className, children, onFocus, onBlur, onMouseDown, onKeyDown, disabled, disabledReason, ...rest } = props;
    const { orientation, current } = useContext(TabsContext);
    const el = useRef<HTMLButtonElement>(null);
    const mergedRef = useMemo(() => composeRefs(ref, el), [ref]);
    const reason = presentReason(disabledReason);
    const unavailable = reason !== undefined;
    // Through the reason's hint whenever the prop is passed, whatever its value: a reason that comes and goes never
    // remounts the tab. Without the prop, nothing changes for the tab.
    const explained = 'disabledReason' in props;
    const labelEl = useRef<HTMLSpanElement>(null);

    const missingReason = !!disabled && !unavailable;
    useEffect(() => {
      if (process.env.NODE_ENV === 'production' || !missingReason) return;
      designWarn(
        'disabled-reason',
        `<TabsTrigger value="${rest.value}"> "${controlText(labelEl.current)}" is disabled with no disabledReason. Say why it is ` +
          'unavailable (disabledReason), or leave the tab out if it never applies there.',
      );
    }, [missingReason, rest.value]);

    // A removed tab that held the focus would leave it on <body>: hand it to the list's current tab.
    useLayoutEffect(() => {
      const node = el.current;
      const list = node?.closest<HTMLElement>('[role="tablist"]');
      return () => {
        if (!node || !list || document.activeElement !== node) return;
        queueMicrotask(() => {
          if (!list.isConnected) return;
          const active = document.activeElement;
          if (active && active !== document.body) return;
          // The selected tab first: focusing it changes nothing, whereas focusing another tab would
          // select it (automatic activation) and overwrite the consumer's choice.
          const next =
            list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]:not([disabled])') ??
            list.querySelector<HTMLElement>('[role="tab"]:not([disabled]):not([data-disabled])');
          next?.focus();
        });
      };
    }, []);

    const handleFocus = (event: FocusEvent<HTMLButtonElement>) => {
      onFocus?.(event);
      // Keep the focused tab visible inside the scrolling list without moving the page more than needed.
      event.currentTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      // Unavailable: Radix's handler (composed after this one) would select it in automatic mode.
      if (unavailable) event.preventDefault();
    };
    // Unavailable: Radix's own handlers, composed after these, would select the tab; prevented, they are skipped.
    const handleMouseDown = (event: MouseEvent<HTMLButtonElement>) => {
      onMouseDown?.(event);
      if (unavailable) event.preventDefault();
      // Radix focuses a clicked tab from script, which the browser takes for a keyboard focus. Only the press it focuses
      // the tab for: any other one leaves the focus where it is, so nothing would remove the mark, and the keyboard focus
      // would show no line.
      if (event.button === 0 && !event.ctrlKey && !event.defaultPrevented) event.currentTarget.setAttribute('data-rop-pointer', '');
    };
    const handleBlur = (event: FocusEvent<HTMLButtonElement>) => {
      onBlur?.(event);
      event.currentTarget.removeAttribute('data-rop-pointer');
    };
    const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
      onKeyDown?.(event);
      event.currentTarget.removeAttribute('data-rop-pointer');
      if (unavailable && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
    };

    // The child's own props win over Radix's (`asChild`): with a reason the tab is `aria-disabled` and marked
    // `data-disabled` (its look), never `disabled`, and described by its reason.
    const tab = (reasonId?: string) => (
      <button
        type="button"
        aria-disabled={unavailable ? true : rest['aria-disabled']}
        // Only with a reason: a key set to `undefined` here would drop Radix's own `data-disabled` of a disabled tab.
        {...(unavailable ? { 'data-disabled': '' } : {})}
        aria-describedby={unavailable ? joinIds(reasonId, rest['aria-describedby']) : rest['aria-describedby']}
      >
        <span ref={labelEl} className={LABEL}>
          {children}
        </span>
        {unavailable && reasonId ? <ReasonDescription id={reasonId}>{reason}</ReasonDescription> : null}
      </button>
    );

    return (
      <RadixTabs.Trigger
        {...rest}
        asChild
        // Not disabled for Radix with a reason: the tab is a stop of the arrow keys (the handlers above keep it
        // from being selected).
        disabled={unavailable ? false : disabled}
        // The tab stop follows the selection, not the last focused tab (Radix's own roving state):
        // otherwise Shift+Tab from a panel would land on a stale tab and, in automatic mode, select it.
        // After the spread: a consumer `tabIndex` must not break the single tab stop.
        tabIndex={current === rest.value ? 0 : -1}
        ref={mergedRef}
        data-orientation={orientation}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onMouseDown={handleMouseDown}
        onKeyDown={handleKeyDown}
        className={cn(TRIGGER, className)}
      >
        {explained ? <ExplainedTab reason={reason} render={tab} /> : tab()}
      </RadixTabs.Trigger>
    );
  },
);

interface ExplainedTabProps extends HTMLAttributes<HTMLElement> {
  reason: string | undefined;
  render: (reasonId: string) => ReactElement;
}

/**
 * A tab that takes a `disabledReason`: the reason's hint and the id of its description. Receives Radix's props and
 * forwards them to the tab. A component of its own, so that a tab without the prop calls no extra hook.
 */
const ExplainedTab = /* @__PURE__ */ forwardRef<HTMLElement, ExplainedTabProps>(function ExplainedTab({ reason, render, ...props }, ref) {
  const reasonId = useId();
  return (
    <ReasonHint {...props} reason={reason} ref={ref}>
      {render(reasonId)}
    </ReasonHint>
  );
});

/** The panel of one tab. Inactive panels are unmounted, or `hidden` with `keepMounted`. */
export const TabsContent = /* @__PURE__ */ forwardRef<HTMLDivElement, TabsContentProps>(
  function TabsContent(props, ref) {
    const { className, keepMounted, ...rest } = props;
    const state = useContext(TabsContext);
    const keep = keepMounted ?? state.keepMounted;
    const node = useRef<HTMLDivElement>(null);
    const mergedRef = useMemo(() => composeRefs(ref, node), [ref]);
    // The panel is a tab stop only when it has nothing focusable inside (otherwise Tab goes straight
    // to its first control).
    const [hasFocusable, setHasFocusable] = useState(false);
    useIsomorphicLayoutEffect(() => {
      const el = node.current;
      if (!el) return;
      const check = () => {
        const found = Boolean(el.querySelector(FOCUSABLE));
        setHasFocusable((prev) => (prev === found ? prev : found));
      };
      check();
      // Content can appear or change without this component rendering (Radix mounts it a beat
      // after the panel becomes active; children can be conditional).
      if (typeof MutationObserver === 'undefined') return;
      const observer = new MutationObserver(check);
      observer.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'tabindex', 'href'] });
      return () => observer.disconnect();
    }, []);
    // Radix only hides a panel that is not present: with `forceMount` it must be told explicitly.
    return (
      <RadixTabs.Content
        {...rest}
        // After the spread: a consumer `tabIndex` must not override this rule.
        tabIndex={hasFocusable ? undefined : 0}
        ref={mergedRef}
        forceMount={keep ? true : undefined}
        hidden={state.current !== rest.value}
        className={cn(CONTENT, className)}
      />
    );
  },
);
