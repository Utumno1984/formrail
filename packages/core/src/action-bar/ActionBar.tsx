import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type ReactElement,
  type RefObject,
  type SVGProps,
} from 'react';
import { flushSync } from 'react-dom';
import { presentStatus, type AsyncActionStatus } from '../async-action/async-action-status';
import { Button, slotIcon, type ButtonVariant } from '../button/Button';
import { Icon, iconElement } from '../icon/Icon';
import { designWarn } from '../internal/design-warn';
import { presentReason } from '../internal/disabled-reason';
import { moreIcon as dotsIcon, statusIcons } from '../internal/icons';
import { heirOfTrigger, OVERFLOW_INDEX, OVERFLOW_MORE, useMeasuredOverflow, type OverflowMeasure } from '../internal/measured-overflow';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger, type MenuPresentation } from '../menu/Menu';
import { setFocusHeir } from '../overlay/use-return-focus';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

type IconElement = ReactElement<SVGProps<SVGSVGElement>>;

export type ActionBarEmphasis = 'primary' | 'secondary' | 'tertiary';

export interface ActionBarAction {
  /** Identifies the action: unique in the bar. */
  id: string;
  /** The text of the button and of the menu item. */
  label: string;
  /** Called once per activation, from the button or from the menu item. Never while the action is disabled. */
  onSelect: () => void;
  /** An `<svg>` before the label. Decorative: never part of the name. */
  icon?: IconElement;
  /**
   * How much the button stands out. One action per bar is `primary`, the last to leave the line: of several, the one
   * with the highest `priority` (the first, when equal) stays so and the others are drawn as `secondary`.
   * Default `secondary`.
   */
  emphasis?: ActionBarEmphasis;
  /** `danger`: a destructive action. It is in the menu at every width, unless `overflow` says otherwise. Default `default`. */
  tone?: 'default' | 'danger';
  /** The actions with the lowest number leave the line first; of equal ones, the last in the array. Default `0`. */
  priority?: number;
  /** Unavailable, with no explanation: prefer `disabledReason`. */
  disabled?: boolean;
  /**
   * Why the action is unavailable right now. The button, or the menu item, can still be reached and explains itself,
   * but does nothing (as `disabledReason` of `Button` and `MenuItem`). Plain text only.
   * `false`, `null`, `undefined` and a blank string count as no reason, so `!selected && reason` can be passed as is.
   */
  disabledReason?: string | false | null | undefined;
  /**
   * The status of the asynchronous action, set by you (see `actionStatus` of `Button`). Its shape takes the place of `icon`,
   * on the button and on the menu item, also while the menu is open. Pending, the action does nothing and keeps its place,
   * its width and the focus (`aria-busy`, `aria-disabled`); in the menu, a press on it leaves the menu open.
   * - Pass `'idle'`, not `undefined`, between runs, and an `icon`: without one an empty space is kept for the status.
   * - Keep the same `label`: another one is another width, and the line is split again.
   * - `disabled` and `disabledReason` win over `pending`.
   * - Nothing is announced, and the button that opens the menu does not show the status of an action inside it: say the
   *   outcome yourself (a toast, or a `role="status"` region), or keep the action on the line (`overflow: 'never'`).
   */
  actionStatus?: AsyncActionStatus | undefined;
  /**
   * `auto`: in the menu when it does not fit. `always`: in the menu at every width. `never`: always on the line; keep
   * these few, they have to fit the narrowest container. Default `auto`, `always` with `tone: 'danger'`.
   */
  overflow?: 'auto' | 'always' | 'never';
}

export interface ActionBarLabels {
  /** Text of the button that opens the menu, and title of the panel the menu is on a phone. Default `More actions`. */
  more?: string;
  /** Name of the button that closes that panel. Default `Close`. */
  close?: string;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx). */
export const DEFAULT_LABELS = { more: 'More actions', close: 'Close' };

export interface ActionBarProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'role' | 'aria-label'> {
  /** Accessible name of the toolbar. */
  'aria-label': string;
  /** The actions, in the order they are shown; the primary one is always last, after the menu. The array may be a new one at every render. With none, nothing is rendered. */
  actions: readonly ActionBarAction[];
  /** At most this many actions on the line, even when more would fit. Without it, as many as fit. */
  maxVisible?: number;
  /** Texts for localization. */
  labels?: ActionBarLabels;
  /** An `<svg>` for the button that opens the menu, instead of the three dots. */
  moreIcon?: IconElement;
}

/**
 * A line of actions: the ones that do not fit its container go into a "More actions" menu, the least important first,
 * and come back when there is room. On a phone the menu is a panel at the bottom of the screen. The line takes the width its container gives it, and its height never changes.
 *
 * A `role="toolbar"` (APG): one Tab stop, then the arrow keys, Home and End move between the buttons. If the focused
 * button goes into the menu, the focus goes to the button that opens it.
 *
 * While the menu is open no action changes place, whatever happens to the room or to `actions`: a new action is in the
 * menu. The line is split again when the menu closes.
 */
export const ActionBar = /* @__PURE__ */ forwardRef<HTMLDivElement, ActionBarProps>(function ActionBar(props, ref) {
  return props.actions.length > 0 ? <Bar {...props} ref={ref} /> : null;
});

/** @internal For the parts of the library that hold a bar: never documented, nor in the public types. */
export interface ActionBarInternalProps {
  /** The actions that can leave the line leave it all at once, the primary last. */
  together?: boolean;
  /** An element around the bar, told the least room the bar can do with (`LEAST_ROOM`). */
  leastRef?: RefObject<HTMLElement | null>;
  /**
   * One action is on the line at every width, last: the primary or, with none, the one with the highest `priority` that
   * is neither destructive nor `overflow: 'always'`. A single action never goes into the menu, whatever it is.
   */
  pinned?: boolean;
  /** The element whose width is the room of the bar (higher in the page than the bar, and there as long as it is), and the room to spare for an action to come back (see `useMeasuredOverflow`). */
  roomOf?: (bar: HTMLElement) => Element | null;
  slack?: number;
  /** Told the natural widths of all the actions, and the least room and the natural width of the line as it is, with the menu open too (see `useMeasuredOverflow`). */
  onMeasure?: (measure: OverflowMeasure, least: number, line: number) => void;
  /** The button of the menu is its icon alone, with this name: given how many actions are in the menu. */
  moreName?: (count: number) => string;
  /** What the menu opens as, asked at each opening and kept until the next. The rows of a `sheet` are at least 44px tall, under a mouse too. */
  presentation?: () => MenuPresentation;
}

const BAR = 'flex w-full min-w-0 flex-nowrap items-center gap-2';
// One line each, whatever the room: a label that does not fit is in the menu, never wrapped nor cut.
const BUTTON = 'max-w-none whitespace-nowrap pointer-coarse:min-h-11 pointer-coarse:min-w-11';
const MENU = 'max-w-[min(20rem,calc(var(--radix-dropdown-menu-content-available-width)-10px))]';
// 32px and the padding of the item, important against a global `border-box` (no reset is assumed); under a finger the panel asks for more.
const TALL_ROW = 'box-content! min-h-8';
const MENU_LABEL = 'min-w-0 [overflow-wrap:anywhere]';

const VARIANT: Record<ActionBarEmphasis, ButtonVariant> = { primary: 'primary', secondary: 'secondary', tertiary: 'ghost' };

/** The Tab stop of the bar: the button of the menu, or the button of an action. */
const MORE = 'more';
const stopOf = (action: ActionBarAction) => `action:${action.id}`;

/** How long after the end of a press its click can come, and after a click the next one of a double click, in ms. */
const CLICK_WAIT = 400;

const indexesOf = (actions: readonly ActionBarAction[], test: (action: ActionBarAction) => boolean) =>
  actions.flatMap((action, index) => (test(action) ? [index] : []));

/** @internal Where an action goes when none is said. Exported for the selection bar of the List Report. */
export const overflowOf = ({ overflow, tone }: ActionBarAction) => overflow ?? (tone === 'danger' ? 'always' : 'auto');

/** Where the actions were when the menu opened, by `id`: by index, one that comes or goes would move the others. */
interface Frozen {
  line: readonly string[];
  primary?: string;
}

/** The actions as they are drawn: the primary at the end of the line, whatever is in the menu, so it never moves. `primary`: its index there (-1: none). `frozen`: the one that was, while the menu is open. */
function primaryLast(given: readonly ActionBarAction[], pinned = false, frozen?: Frozen | null) {
  const priority = (index: number) => given[index]!.priority ?? 0;
  // Chosen here, once, in the order given: among the actions as they are drawn, another one of the same priority would come first.
  const best = (test: (action: ActionBarAction) => boolean) => indexesOf(given, test).sort((a, b) => priority(b) - priority(a) || a - b)[0];
  const chosen = frozen
    ? best(({ id }) => id === frozen.primary)
    : (best((action) => action.emphasis === 'primary') ??
      (pinned ? best((action) => given.length === 1 || (action.tone !== 'danger' && action.overflow !== 'always')) : undefined));
  if (chosen === undefined) return { actions: given, primary: -1 };
  return { actions: [...given.filter((_, index) => index !== chosen), given[chosen]!], primary: given.length - 1 };
}

/** Which actions leave the line and in which order, given which one is the primary. */
function plan(actions: readonly ActionBarAction[], primary: number, together = false, pinned = false) {
  const priority = (index: number) => actions[index]!.priority ?? 0;
  const kept = pinned ? primary : -1;
  const order = indexesOf(actions, (action) => overflowOf(action) === 'auto').filter((index) => index !== kept).sort(
    (a, b) => Number(a === primary) - Number(b === primary) || priority(a) - priority(b) || b - a,
  );
  return {
    others: indexesOf(actions, (action) => action.emphasis === 'primary').filter((index) => index !== primary),
    // A menu with one action in it says less than the action itself.
    order: actions.length < 2 ? [] : together ? [order.filter((index) => index !== primary), order.filter((index) => index === primary)] : order.map((index) => [index]),
    always: indexesOf(actions, (action) => overflowOf(action) === 'always').filter((index) => index !== kept),
    /** Out of the menu whatever the room: what a server can tell. */
    initial: actions.length < 2 ? [] : order.filter((index) => index !== primary),
  };
}

const Bar = /* @__PURE__ */ forwardRef<HTMLDivElement, ActionBarProps & ActionBarInternalProps>(function Bar(props, ref) {
  const { actions: given, together, leastRef, pinned, roomOf, slack, onMeasure, moreName, presentation, maxVisible, labels, moreIcon, className, onKeyDown, 'aria-label': name, ...rest } = props;
  const barRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const composed = useMemo(() => composeRefs(ref, barRef), [ref]);
  const [stop, setStop] = useState<string | null>(null);
  const [opensAs, setOpensAs] = useState<MenuPresentation>('auto');
  const [open, setOpen] = useState(false);
  // From the opening of the menu until the focus is back from it.
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const next = primaryLast(given, pinned);
  const { actions, primary } = frozen ? primaryLast(given, pinned, frozen) : next;
  const { others, order, always, initial } = plan(next.actions, next.primary, together, pinned);
  const more = labels?.more ?? DEFAULT_LABELS.more;

  // An action that gets to the other side of the menu (another primary) has a new button, and the focus goes with the old
  // one: the new one takes it. Before the line is split, which sends it to the button of the menu when the action goes there.
  // The focus of an item of the menu that goes away stays in the menu.
  const stopRef = useRef<HTMLElement>(null);
  const held = useRef<Element | null>(null);
  const ofMenu = useRef(false);
  const [lost, setLost] = useState(false);
  const hasFocus = (ref: RefObject<HTMLElement | null>) => !!ref.current?.contains(document.activeElement);
  ofMenu.current = hasFocus(menuRef);
  held.current = ofMenu.current || hasFocus(barRef) ? document.activeElement : null;
  useIsomorphicLayoutEffect(() => {
    if (held.current?.isConnected !== false || document.activeElement !== document.body) return;
    if (ofMenu.current) setLost(true);
    else stopRef.current?.focus({ preventScroll: true });
  });
  // One render later: until then the menu still counts the item that is gone, and fails when it gets the focus.
  useIsomorphicLayoutEffect(() => {
    if (!lost) return;
    setLost(false);
    menuRef.current?.focus({ preventScroll: true });
  }, [lost]);

  const { inMenu, measuring } = useMeasuredOverflow({
    containerRef: barRef,
    menuRef,
    leastRef,
    count: given.length,
    order,
    always,
    max: maxVisible,
    initial: [...always, ...initial],
    primary: next.primary,
    roomOf,
    slack,
    onMeasure,
    frozen: !!frozen,
    signature: JSON.stringify([
      more,
      next.primary,
      // Whether there is room for a status, never which one: an action that runs is not measured again, and does not move.
      next.actions.map(({ id, label, icon, actionStatus, emphasis, tone }) => [id, label, !!icon || !!presentStatus(actionStatus), emphasis, tone]),
    ]),
  });

  const extraPrimaries = others.map((index) => `"${next.actions[index]!.label}"`).join(', ');
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && extraPrimaries) {
      designWarn('single-primary', `<ActionBar> "${name}" has more than one primary action. Drawn as secondary: ${extraPrimaries}.`);
    }
  }, [extraPrimaries, name]);
  const unnamed = !name?.trim() && !rest['aria-labelledby'];
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && unnamed) {
      console.error('[formrail] <ActionBar> needs an accessible name: pass an aria-label.');
    }
  }, [unnamed]);

  const hides = (index: number) => (frozen ? !frozen.line.includes(actions[index]!.id) : inMenu.includes(index));
  const onLine = indexesOf(actions, () => true).filter((index) => measuring || !hides(index));
  const hidden = actions.map((action, index) => ({ action, index })).filter(({ index }) => hides(index));
  const hasMenu = measuring || !!frozen || hidden.length > 0;

  // The press that closes the menu is on a button of the line, which stays under the pointer until its click.
  const pressed = useRef<Element | null>(null);
  /** No click of the pointer runs an action before this time: it would be the second one of a double click. */
  const deafUntil = useRef(0);
  const onOpenChange = (opens: boolean) => {
    setOpen(opens);
    if (!opens) return;
    pressed.current = null;
    // Opened again before the focus is back: still the same.
    setFrozen((before) => before ?? { line: onLine.map((index) => actions[index]!.id), primary: actions[primary]?.id });
    if (presentation) setOpensAs(presentation());
  };
  // A press in the menu gets here too, through React.
  const onPress = (event: PointerEvent<HTMLDivElement>) => {
    rest.onPointerDownCapture?.(event);
    const target = event.target as Element;
    pressed.current = event.button === 0 && event.currentTarget.contains(target) ? (target.closest('button') ?? target) : null;
  };
  const onClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    rest.onClickCapture?.(event);
    // A key has no count.
    if (event.detail > 0 && performance.now() < deafUntil.current) event.stopPropagation();
  };
  const empty = open && hidden.length === 0;
  useIsomorphicLayoutEffect(() => {
    if (empty) setOpen(false);
  }, [empty]);
  // In the frame in which the menu gives the focus back, and after it (its effect comes first): the split finds the focus
  // on the button of the menu, and moves it to the line if the button goes away. After a press on the line, some time after
  // its click: the second click of a double one is for the same button, never for the one that takes its place.
  useEffect(() => {
    if (open || !frozen) return undefined;
    let frame = 0;
    let timer = 0;
    const split = () => void (frame ||= requestAnimationFrame(() => flushSync(() => setFrozen(null))));
    // Any sign that the pointer is up will do: a release can be missed (a drag, another window: the page gets the focus back). Then the click, if there is one.
    const up = (event: Event) => {
      if (!((event as MouseEvent).buttons & 1)) timer ||= window.setTimeout(split, CLICK_WAIT);
    };
    // The next press ends the wait, its click starts it again.
    const again = (event: Event) => {
      clearTimeout(timer);
      timer = 0;
      up(event);
    };
    const listeners = new AbortController();
    const { signal } = listeners;
    if (pressed.current) {
      for (const type of ['pointerup', 'pointercancel', 'pointermove']) window.addEventListener(type, up, { capture: true, signal });
      window.addEventListener('focus', up, { signal });
      for (const type of ['pointerdown', 'click']) window.addEventListener(type, again, { capture: true, signal });
    } else split();
    return () => {
      listeners.abort();
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [open, frozen]);
  // Its click can put other actions in the place of these ("Edit": "Save" and "Cancel"). With the button gone there is nothing
  // to wait for: the new ones are split at once, before they are painted, and do not take the second click of a double one.
  useIsomorphicLayoutEffect(() => {
    if (!frozen || pressed.current?.isConnected !== false) return;
    deafUntil.current = performance.now() + CLICK_WAIT;
    setFrozen(null);
  });
  // A dialog opened from the menu or from the line, closed when the button it gives the focus back to is gone: the focus goes to
  // the button of the menu, else to the line, as when that button goes away with the focus. With the bar gone too, never to what
  // is in it (they would send the search to one another for ever): the part around it says where.
  const primaryAt = useRef(0);
  const inherit = useCallback((el: HTMLElement | null) => {
    const bar = el?.closest<HTMLElement>('[role="toolbar"]');
    if (bar) setFocusHeir(el!, () => [bar.isConnected ? (bar.querySelector<HTMLElement>(`[${OVERFLOW_MORE}]`) ?? heirOfTrigger(bar, primaryAt.current)) : bar]);
  }, []);
  // One Tab stop: where the focus was last, or the first button that takes it.
  const line = onLine.filter((index) => index !== primary);
  const last = onLine.filter((index) => index === primary);
  primaryAt.current = line.length;
  const stopsOf = (indexes: number[]) =>
    indexes.map((index) => actions[index]!).filter((action) => !action.disabled || presentReason(action.disabledReason)).map(stopOf);
  const stops = [...stopsOf(line), ...(hasMenu ? [MORE] : []), ...stopsOf(last)];
  const current = stop !== null && stops.includes(stop) ? stop : stops[0];
  const tabStop = (key: string) => ({ tabIndex: key === current ? 0 : -1, onFocus: (event: FocusEvent<HTMLElement>) => (inherit(event.currentTarget), setStop(key)), onBlur: () => void (held.current = null) });

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    const bar = event.currentTarget;
    // The keys pressed in the menu get here too, through React, not through the page.
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !bar.contains(event.target as Node)) return;
    const buttons = [...bar.querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const rtl = getComputedStyle(bar).direction === 'rtl';
    const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[event.key];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : step ? (at + step + buttons.length) % buttons.length : -1;
    if (to < 0) return;
    event.preventDefault();
    buttons[to]?.focus();
  };

  const items = (wanted: typeof hidden) =>
    wanted.map(({ action, index }) => {
      const status = presentStatus(action.actionStatus);
      // As on the button: unavailable wins over pending, an outcome is drawn whatever the action is.
      const pending = status === 'pending' && !action.disabled && !presentReason(action.disabledReason);
      const shape = status && status !== 'idle' && (status !== 'pending' || pending) ? statusIcons[status] : undefined;
      return (
        <MenuItem
          key={action.id}
          {...{ [OVERFLOW_INDEX]: index }}
          tone={action.tone}
          disabled={action.disabled}
          disabledReason={action.disabledReason}
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
          className={cn(opensAs === 'sheet' && TALL_ROW, pending && 'cursor-not-allowed')}
          // As on the button: a key held down runs the action once.
          onKeyDown={status && ((event) => void (event.repeat && (event.key === 'Enter' || event.key === ' ') && event.preventDefault()))}
          onSelect={(event) => (pending ? event.preventDefault() : action.onSelect())}
        >
          {status ? (
            // With no icon of its own, a destructive item keeps its bin: the slot does not count as an icon.
            slotIcon(shape, action.icon, 'sm', { className: 'me-2', ...(iconElement(action.icon) ? {} : { 'data-rop-menu-danger': '' }) })
          ) : action.icon ? (
            <Icon size="sm" className="me-2">
              {action.icon}
            </Icon>
          ) : null}
          <span className={MENU_LABEL}>{action.label}</span>
        </MenuItem>
      );
    });
  const dangers = hidden.filter(({ action }) => action.tone === 'danger');
  const safe = hidden.filter(({ action }) => action.tone !== 'danger');

  const button = (index: number) => {
    const action = actions[index]!;
    const emphasis = action.emphasis === 'primary' && action.id !== next.actions[next.primary]?.id ? 'secondary' : (action.emphasis ?? 'secondary');
    return (
      <Button
        key={action.id}
        ref={stopOf(action) === stop ? stopRef : undefined}
        variant={action.tone === 'danger' ? 'danger' : VARIANT[emphasis]}
        leadingIcon={action.icon}
        disabled={presentReason(action.disabledReason) ? undefined : action.disabled}
        // Passed even when there is none: a reason that comes and goes must not remount the button.
        disabledReason={action.disabledReason}
        actionStatus={action.actionStatus}
        className={BUTTON}
        onClick={() => action.onSelect()}
        {...tabStop(stopOf(action))}
      >
        {action.label}
      </Button>
    );
  };

  return (
    <div {...rest} ref={composed} role="toolbar" aria-label={name} onPointerDownCapture={onPress} onClickCapture={onClickCapture} onKeyDown={moveFocus} className={cn(BAR, frozen && 'overflow-x-clip', className)}>
      {/* Not one list with keys: React would move the buttons that keep their role too, and a moved button loses the focus. */}
      {line.map(button)}
      {hasMenu ? (
        // Not modal: a modal menu locks the scroll of the page, and the scrollbar that goes changes the room of the bar.
        <Menu modal={false} open={open} onOpenChange={onOpenChange}>
          <MenuTrigger ref={inherit} asChild {...tabStop(MORE)}>
            {moreName ? (
              <Button size="icon-md" aria-label={moreName(hidden.length)} className={cn(BUTTON, 'shrink-0')} {...{ [OVERFLOW_MORE]: '' }}>
                {moreIcon ?? dotsIcon}
              </Button>
            ) : (
              <Button leadingIcon={moreIcon ?? dotsIcon} className={BUTTON} {...{ [OVERFLOW_MORE]: '' }}>
                {more}
              </Button>
            )}
          </MenuTrigger>
          <MenuContent ref={menuRef} presentation={opensAs} title={more} labels={{ close: labels?.close ?? DEFAULT_LABELS.close }} align="end" sticky="always" className={MENU}>
            {items(safe)}
            {safe.length > 0 && dangers.length > 0 ? <MenuSeparator /> : null}
            {items(dangers)}
          </MenuContent>
        </Menu>
      ) : null}
      {last.map(button)}
    </div>
  );
});
