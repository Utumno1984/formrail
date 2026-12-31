import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../button/Button';
import { contentBox } from '../internal/content-box';
import { TriggerStandIn, useDeferredTrigger } from '../internal/deferred-trigger';
import { designWarn, DisabledReasonReported } from '../internal/design-warn';
import { presentReason, ReasonDescription } from '../internal/disabled-reason';
import { isLaidOut } from '../internal/focus';
import { moreIcon } from '../internal/icons';
import { followsKeyboardNavigation, isKeyboardNavigating, now, trackKeyboardNavigation } from '../internal/keyboard-navigation';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { ReasonHint } from '../internal/reason-hint';
import { TooltipInternal } from '../tooltip/Tooltip';
import { cn } from '../utils/cn';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';
import { useKeepFocusInTable } from './keep-focus-in-table';
import {
  rowActionsBodyCellClass,
  rowActionsButtonClass,
  rowActionsInlineDangerClass,
  rowActionsInlineIconClass,
  rowActionsItemIconClass,
  rowActionsItemLabelClass,
  rowActionsNarrowClass,
  rowActionsTriggerSlotClass,
  rowActionsWideClass,
  selectBoxClass,
} from './list-report-table-styles';
import type { ListReportRowAction, ListReportRowActionContext } from './types';

/** @internal Props of {@link ListReportRowActionsCell}. */
export interface ListReportRowActionsCellProps {
  /** What `rowActions(row)` returned for the row. Empty: an empty cell (the column keeps its width). */
  actions: readonly ListReportRowAction[];
  /** Accessible name of the trigger (`labels.rowActions(rowLabel)`). */
  triggerLabel: string;
  /**
   * How many actions with an `icon` are inline buttons in the wide form (`rowActionsInline`, already a
   * whole number ≥ 0). `0` (default): the menu alone, the cell of #362 exactly.
   */
  inline?: number;
  /** `labels.rowAction`: names the inline button of an action from its label and `rowLabel`. */
  rowActionLabel?: (actionLabel: string, rowLabel: string) => string;
  /** The row's name (`selection.getRowLabel(row)`), for `rowActionLabel`. */
  rowLabel?: string;
}

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

// The machinery of the cell (the menus, the label tooltips and the reasons' hints) mounts when the row's actions are
// first used: the pointer enters the actions cell, the focus enters it, or an event reaches one of its controls. Until
// then each control is a plain button with the attributes it has once the machinery is there, and the same DOM node
// after it (`internal/deferred-trigger`): every event reaches the machinery, the one that mounted it included. A pointer
// crossing the row, or a click on its other cells (opening the record), mounts nothing.
/** Every event before the mount is queued: the cell mounts its machinery at the first one. */
const always = () => true;
/** The handlers Radix's menu trigger gives its element. */
const MENU_TRIGGER_EVENTS = ['onPointerDown', 'onKeyDown'] as const;
/** The menu's id for its trigger (its name) and the menu it controls while open: the rest is rendered by the button. */
const MENU_TRIGGER_REFLECTED = ['id', 'aria-controls'] as const;
/** The handlers Radix's tooltip trigger and the reason's hint give their element. */
const INLINE_EVENTS = ['onPointerEnter', 'onPointerMove', 'onPointerLeave', 'onPointerDown', 'onFocus', 'onBlur', 'onClick'] as const;
/** The tooltip's state on its trigger (no `aria-describedby`: the button sets its own, see `InlineRowAction`). */
const INLINE_REFLECTED = ['data-state'] as const;

/** The first control of the cell in the form that is laid out: the first inline button, or the trigger. */
const firstRenderedControl = (cell: Element | null | undefined): HTMLElement | null =>
  [...(cell?.querySelectorAll('[data-rop-row-actions-form]') ?? [])].find(isLaidOut)?.querySelector('button') ?? null;

/**
 * The `returnFocusRef` given to `onSelect` by one control of the cell (an inline button or a trigger):
 * the control itself while it is in the document and laid out; the visible control of the same cell
 * when the form changed in the meantime (the control is now under `display: none` and cannot take the
 * focus); the table's scroll container once the control is gone (the action deleted its row, e.g.
 * after `await confirm(…)`). Read when the focus is returned, not when the action runs: dialogs read
 * `returnFocusRef.current` after their exit, which can be well after the row went away. Also keeps the
 * focus in the table when the control, or `extraOwners` (the portalled menu), go away with the focus.
 */
function useControlReturnFocus(extraOwners?: () => readonly (Element | null | undefined)[]) {
  const nodeRef = useRef<HTMLElement | null>(null);
  const { containerRef, capture } = useKeepFocusInTable(() => [nodeRef.current, ...(extraOwners?.() ?? [])]);
  const setNode = useCallback(
    (node: HTMLElement | null) => {
      nodeRef.current = node;
      capture(node);
    },
    [capture],
  );
  const context = useMemo<ListReportRowActionContext>(() => {
    const returnFocusRef: RefObject<HTMLElement | null> = {
      get current() {
        const node = nodeRef.current;
        if (!node || !node.isConnected) return containerRef.current;
        if (isLaidOut(node)) return node;
        return firstRenderedControl(node.closest('td')) ?? node;
      },
    };
    return { returnFocusRef };
  }, [containerRef]);
  return { nodeRef, containerRef, setNode, context };
}

function RowActionsMenu({
  actions,
  triggerLabel,
  watchForm = false,
  armed,
  arm,
}: {
  actions: readonly ListReportRowAction[];
  triggerLabel: string;
  /** One of the two forms of an inline cell: close the menu when its trigger is hidden by a change of form. */
  watchForm?: boolean;
  /** The machinery of the cell is mounted. */
  armed: boolean;
  /** Mounts it. */
  arm: () => void;
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  // The trigger or the (portalled, so outside the row) menu going away with the focus (the row deleted
  // or filtered out, also synchronously by one of its own actions, or its actions becoming empty): the
  // focus goes to the table's scroll container instead of `body` (`useKeepFocusInTable`).
  const { nodeRef: triggerRef, containerRef, setNode: setTrigger, context } = useControlReturnFocus(() => [contentRef.current]);
  const [open, setOpen] = useState(false);
  const { sink, queue, relay } = useDeferredTrigger(arm);

  // A change of form while the menu is open (a tablet rotated, a panel resized across the threshold):
  // the trigger goes under `display: none`, and the menu would stay anchored to nothing, with the focus
  // returning to a control that cannot take it. The only JS of the forms, and only while a menu is
  // open: an observer on the trigger, whose box collapses when it is hidden. The focus goes first to
  // the visible control of the same row (the first inline button or the other trigger), then the menu
  // closes without running anything; its own return of the focus sees the focus already outside the
  // panel and leaves it there. It acts only on a trigger that was laid out when the menu opened (an
  // environment without layout never closes it).
  useResizeAndMutationEffect(() => {
    const trigger = triggerRef.current;
    if (!watchForm || !open || !trigger) return undefined;
    const wasLaidOut = isLaidOut(trigger);
    return {
      target: trigger,
      update: () => {
        if (!wasLaidOut || !trigger.isConnected || isLaidOut(trigger)) return;
        (firstRenderedControl(trigger.closest('td')) ?? containerRef.current)?.focus({ preventScroll: true });
        setOpen(false);
      },
    };
  }, [watchForm, open, triggerRef, containerRef]);

  return (
    <div className={selectBoxClass}>
      <Button
        ref={setTrigger}
        variant="ghost"
        size="icon-sm"
        aria-label={triggerLabel}
        className={rowActionsButtonClass}
        // The menu trigger's attributes, rendered here from the controlled state: the same before the menu mounts.
        aria-haspopup="menu"
        aria-expanded={open}
        data-state={open ? 'open' : 'closed'}
        // A press does not focus the trigger (the menu keeps the focus off it while it opens), so the
        // menu would give the focus back, on close, to whatever had it before: e.g. another row's
        // inline button, clicked a moment ago. The trigger takes it first: the focus comes back here.
        onPointerDown={relay('onPointerDown', focusOnPress, always)}
        onKeyDown={relay('onKeyDown', undefined, always)}
      >
        {moreIcon}
      </Button>
      {armed ? (
        <Menu
          open={open}
          onOpenChange={setOpen}
          // Not modal: a modal menu hides the rest of the page with `aria-hidden`, and a report is full of
          // focusable controls (search, pills, links, the other rows' triggers): an accessibility tree with
          // hidden focusable content. Non-modal, the page stays as it is; a click outside closes the menu
          // and reaches its target (e.g. another row's trigger opens that menu).
          modal={false}
        >
          <MenuTrigger asChild>
            <TriggerStandIn target={triggerRef} sink={sink} queue={queue} events={MENU_TRIGGER_EVENTS} reflect={MENU_TRIGGER_REFLECTED} />
          </MenuTrigger>
          {/* The library's own menu: its smallest width leaves the padding out, also under a page reset. */}
          <MenuContent ref={contentRef} align="end" style={contentBox}>
            {actions.map((action) => (
              <MenuItem
                key={action.id}
                disabled={action.disabled}
                // Read here as in the inline button: the same reason in both forms.
                disabledReason={action.disabledReason}
                tone={action.tone}
                style={contentBox}
                // Direct assignment from the descriptor; `MenuItem` never calls it while `disabled`.
                onSelect={() => action.onSelect(context)}
              >
                {action.icon ? (
                  <span aria-hidden="true" className={rowActionsItemIconClass}>
                    {action.icon}
                  </span>
                ) : null}
                <span className={rowActionsItemLabelClass}>{action.label}</span>
              </MenuItem>
            ))}
          </MenuContent>
        </Menu>
      ) : null}
    </div>
  );
}

function focusOnPress(event: SyntheticEvent<HTMLElement>) {
  const press = event as PointerEvent<HTMLElement>;
  if (press.button === 0 && !press.ctrlKey) press.currentTarget.focus({ preventScroll: true });
}

/**
 * The text of the reason's hint: "<label>: <reason>". A trailing ellipsis of the label ("Delete…", "Export...": the
 * action asks for more before it runs) is left out there, where it would run into the colon; the button's name
 * keeps it.
 */
function labelWithReason(label: string, reason: string): string {
  return `${label.replace(/\s*(?:…|\.{3})\s*$/u, '')}: ${reason}`;
}

/** The cell of the row actions around a control: the reason's hint goes beside it. */
const actionsCellOf = (control: HTMLElement): Element | null => control.closest('td');

/**
 * An action as an inline icon button (wide form). From the same descriptor as its menu item: `onSelect`,
 * `disabled` and `disabledReason` are read from the action of this render, never from a copy. Disabled, it
 * stays focusable (`aria-disabled`, so the tooltip still explains it) and a click, Enter or Space does nothing.
 * With a reason, the label's tooltip gives way to the reason's hint, which reads "<label>: <reason>" and also
 * shows on a tap, and the reason is the button's description. The hint opens beside the cell, on its inline-start
 * side, so it never covers the controls of the rows above and below.
 */
function InlineRowAction({
  action,
  label,
  armed,
  arm,
}: {
  action: ListReportRowAction;
  label: string;
  armed: boolean;
  arm: () => void;
}) {
  const { nodeRef, containerRef, setNode, context } = useControlReturnFocus();
  const { sink, queue, relay } = useDeferredTrigger(arm);
  // A focus is the user's when its key went down after the button existed: the button's mount, not the machinery's,
  // which the focus mounts (see `isKeyboardNavigating`). Each focus is judged when it happens, so the one that mounts
  // the machinery, replayed to it afterwards, keeps its verdict. The keys are tracked from the button's mount on.
  const mountedAt = useRef<number | null>(null);
  mountedAt.current ??= now();
  const lastFocus = useRef<{ event: SyntheticEvent<HTMLElement>; tooltip: boolean; hint: boolean } | null>(null);
  useIsomorphicLayoutEffect(() => trackKeyboardNavigation(), []);
  const judgeFocus = (event: SyntheticEvent<HTMLElement>) => {
    const at = mountedAt.current ?? 0;
    // The tooltip's rule and the hint's rule (`Tooltip`, `ReasonHint`), each on the button's mount.
    lastFocus.current = { event, tooltip: isKeyboardNavigating(at), hint: followsKeyboardNavigation(at) };
    setFocused(true);
  };
  // A change of form while this button has the focus (a panel resized across the threshold): the wide
  // form goes under `display: none` and the browser drops the focus to `body`. As for a menu left open
  // (`RowActionsMenu`), an observer, only while the button has the focus, hands the focus to the visible
  // control of the row. Losing the focus together with being hidden keeps the observer: it is what
  // reacts to that very change. (Prose here is read by the Tailwind scan: no utility names as bare words.)
  const [focused, setFocused] = useState(false);
  useResizeAndMutationEffect(() => {
    const node = nodeRef.current;
    if (!focused || !node) return undefined;
    const wasLaidOut = isLaidOut(node);
    return {
      target: node,
      update: () => {
        if (!wasLaidOut || !node.isConnected || isLaidOut(node)) return;
        setFocused(false);
        // The focus moved elsewhere on purpose in the meantime: leave it.
        const active = document.activeElement;
        if (active && active !== document.body && active !== node) return;
        (firstRenderedControl(node.closest('td')) ?? containerRef.current)?.focus({ preventScroll: true });
      },
    };
  }, [focused, nodeRef, containerRef]);
  const { onSelect } = action;
  const reason = presentReason(action.disabledReason);
  const disabled = !!action.disabled || reason !== undefined;
  const reasonId = useId();
  return (
    <>
      <Button
        ref={setNode}
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-disabled={disabled ? true : undefined}
        // The button describes itself with the reason (the tooltip's own `aria-describedby` never reaches it).
        aria-describedby={reason === undefined ? undefined : reasonId}
        // The tooltip trigger's state before the tooltip mounts (`INLINE_REFLECTED` after it).
        data-state="closed"
        // Unavailable, the button draws its icon and its focus line in the disabled grey (#876), a danger one too.
        className={cn(rowActionsButtonClass, action.tone === 'danger' && rowActionsInlineDangerClass)}
        onPointerEnter={relay('onPointerEnter', undefined, always)}
        onPointerMove={relay('onPointerMove', undefined, always)}
        onPointerLeave={relay('onPointerLeave', undefined, always)}
        onPointerDown={relay('onPointerDown', undefined, always)}
        onFocus={relay('onFocus', judgeFocus, always)}
        onBlur={relay(
          'onBlur',
          (event) => {
            if (isLaidOut(event.currentTarget)) setFocused(false);
          },
          always,
        )}
        // Enter and Space on a `<button>` are a click: one path for pointer and keyboard.
        onClick={relay(
          'onClick',
          () => {
            if (!disabled) onSelect(context);
          },
          always,
        )}
      >
        <span aria-hidden="true" className={rowActionsInlineIconClass}>
          {action.icon}
        </span>
        {reason === undefined ? null : <ReasonDescription id={reasonId}>{reason}</ReasonDescription>}
      </Button>
      {armed ? (
        // The same tree with or without a reason (no remount when one appears while the button has the focus): the
        // label's tooltip, empty while there is a reason, around the reason's hint, empty while there is none.
        <TooltipInternal
          content={reason === undefined ? action.label : undefined}
          isUserFocus={(event) => lastFocus.current?.event === event && lastFocus.current.tooltip}
        >
          <ReasonHint
            reason={reason === undefined ? undefined : labelWithReason(action.label, reason)}
            // Beside the actions cell, over the row's own text: above or below the button it would cover the controls of
            // the rows around it (and, hoverable, take their pointer). Above or below only without room on that side.
            preferredSide="inline-start"
            sideAnchor={actionsCellOf}
            isUserFocus={(event) => lastFocus.current?.event === event && lastFocus.current.hint}
          >
            <TriggerStandIn target={nodeRef} sink={sink} queue={queue} events={INLINE_EVENTS} reflect={INLINE_REFLECTED} />
          </ReasonHint>
        </TooltipInternal>
      ) : null}
    </>
  );
}

/**
 * @internal The trailing, sticky cell of a data row with `rowActions`: a "…" icon button that opens a
 * `Menu` with one item per action. Each item takes `onSelect`, `disabled` and `tone` from its
 * descriptor as they are; `onSelect` receives `returnFocusRef`: the trigger, or the table's scroll
 * container once the trigger is gone (an overlay opened by the action, e.g. a confirmation, that
 * closes after the action deleted its row gives the focus to the container, never `body`).
 *
 * - The menu is not modal: the rest of the page keeps its accessibility tree and stays interactive;
 *   Escape, Tab and a click outside close it.
 * - One `onSelect` per activation: the menu closes and its panel unmounts with the first one (it has
 *   no exit animation), so the second click of a fast double click never reaches an item.
 * - The trigger or the menu going away while it has the focus (the row deleted elsewhere or by one of
 *   its own actions, filtered out, or its actions becoming empty) closes the menu (`Menu`'s own rule);
 *   the focus then goes to the table's scroll container instead of being lost to `body`.
 *
 * With `inline` > 0 the cell holds two forms of the same descriptors, only one of them displayed (a
 * container query on the table's scroll container, see `rowActionsWideClass`):
 * - wide: the first `inline` actions with an `icon` as icon buttons (`Tooltip` = label, name =
 *   `rowActionLabel(label, rowLabel)`, `aria-disabled` when disabled), then the trigger of a menu with the other
 *   actions (no trigger when none is left; its slot stays);
 * - narrow: the trigger of a menu with every action.
 * `returnFocusRef` is the control that was used. A menu open when its form is hidden closes without
 * running anything, and the focus goes to the visible control of the row.
 */
export function ListReportRowActionsCell({ actions, triggerLabel, inline = 0, rowActionLabel, rowLabel = '' }: ListReportRowActionsCellProps) {
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const seen = new Set<string>();
    for (const action of actions) {
      if (seen.has(action.id)) {
        console.error(`[formrail] rowActions: duplicate action id "${action.id}" in the same row; ids must be unique within a row.`);
      }
      seen.add(action.id);
      // Once per action for the whole page (the message is the same in every row), here rather than in its menu item.
      if (action.disabled && presentReason(action.disabledReason) === undefined) {
        designWarn(
          'disabled-reason',
          `rowActions: the action "${action.label}" (id "${action.id}") is disabled with no disabledReason. Say why it is ` +
            'unavailable for the row (disabledReason), or leave it out of the row actions.',
        );
      }
    }
  }, [actions]);

  return (
    <DisabledReasonReported.Provider value>
      <RowActionsCellContent
        actions={actions}
        triggerLabel={triggerLabel}
        inline={inline}
        rowActionLabel={rowActionLabel}
        rowLabel={rowLabel}
      />
    </DisabledReasonReported.Provider>
  );
}

function RowActionsCellContent({ actions, triggerLabel, inline = 0, rowActionLabel, rowLabel = '' }: ListReportRowActionsCellProps) {
  // Mounted once, and kept: a row used once keeps its menus, tooltips and hints (one state for the whole cell, held
  // by the cell: neither its row nor the other rows render for it).
  const [armed, setArmed] = useState(false);
  const arm = useCallback(() => setArmed(true), []);
  const waiting = !armed && actions.length > 0;
  // The pointer entering the cell mounts the machinery at once, within that event: the press that follows (a tap
  // dispatches the entry and the press together) reaches the menu itself, which keeps the focus where it belongs as it
  // opens. The focus entering the cell mounts it with the focus event (the control's own focus reaches the machinery
  // once mounted), never synchronously: a focus moved by a script can come while React renders.
  const armOnPointer = waiting ? () => flushSync(arm) : undefined;
  const armOnFocus = waiting ? arm : undefined;

  if (inline <= 0) {
    return (
      <td className={rowActionsBodyCellClass} onPointerEnter={armOnPointer} onFocusCapture={armOnFocus}>
        {actions.length > 0 ? <RowActionsMenu actions={actions} triggerLabel={triggerLabel} armed={armed} arm={arm} /> : null}
      </td>
    );
  }

  const inlineActions: ListReportRowAction[] = [];
  const menuActions: ListReportRowAction[] = [];
  for (const action of actions) {
    if (action.icon && inlineActions.length < inline) inlineActions.push(action);
    else menuActions.push(action);
  }
  return (
    <td className={rowActionsBodyCellClass} onPointerEnter={armOnPointer} onFocusCapture={armOnFocus}>
      <div data-rop-row-actions-form="wide" className={rowActionsWideClass}>
        {inlineActions.map((action) => (
          <InlineRowAction
            key={action.id}
            action={action}
            label={rowActionLabel ? rowActionLabel(action.label, rowLabel) : action.label}
            armed={armed}
            arm={arm}
          />
        ))}
        <div className={rowActionsTriggerSlotClass}>
          {menuActions.length > 0 ? (
            <RowActionsMenu actions={menuActions} triggerLabel={triggerLabel} watchForm armed={armed} arm={arm} />
          ) : null}
        </div>
      </div>
      <div data-rop-row-actions-form="narrow" className={rowActionsNarrowClass}>
        {actions.length > 0 ? <RowActionsMenu actions={actions} triggerLabel={triggerLabel} watchForm armed={armed} arm={arm} /> : null}
      </div>
    </td>
  );
}
