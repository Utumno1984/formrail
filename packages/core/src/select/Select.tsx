import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import * as RadixSelect from '@radix-ui/react-select';
import { FieldContext } from '../field/FieldContext';
import { useFieldControlProps } from '../field/useFieldControlProps';
import { CONTROL_INVALID } from '../internal/field-control-styles';
import { Icon } from '../icon/Icon';
import { CapIconSlot } from '../internal/CapIconSlot';
import { internalIcons } from '../internal/icons';
import {
  LISTBOX_CONTENT,
  LISTBOX_EMPTY,
  LISTBOX_ITEM,
  LISTBOX_ITEM_INDICATOR,
  LISTBOX_VIEWPORT,
} from '../internal/listbox-styles';
import { textOf } from '../internal/react-nodes';
import { overlayLayer } from '../overlay/layers';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { FOCUS_RING_INSET, FOCUS_RING_INVALID } from '../internal/focus-ring';
import { itemFocusProps } from '../internal/item-focus';
import { findTypeaheadMatch } from './typeahead';

export type SelectSize = 'sm' | 'md';

export interface SelectOption {
  /** Non-empty (the empty string is Radix's "no value" and is not accepted). Unique in the list. */
  value: string;
  /** What the option shows, in the list and in the trigger once selected. Its plain text is what typeahead matches, unless `textValue` is set. */
  label: ReactNode;
  /** Shown but not selectable, by pointer or keyboard (`aria-disabled`). */
  disabled?: boolean;
  /** Text used by typeahead. Default: the plain text of `label`. */
  textValue?: string;
}

export interface SelectProps
  extends Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    'value' | 'defaultValue' | 'onChange' | 'children' | 'role' | 'type' | 'dir' | 'name' | 'form'
  > {
  /** The choices, each with a unique `value` (a duplicate value is reported in development and the first wins). */
  options: readonly SelectOption[];
  /**
   * Controlled value. `undefined` (the key being present) means "nothing selected" and shows the
   * placeholder: the consumer never handles a sentinel value. Omit the prop to leave it uncontrolled.
   */
  value?: string | undefined;
  /** Initial value of the uncontrolled Select. Ignored once `value` is passed. Default: nothing selected. */
  defaultValue?: string;
  /**
   * Called with the chosen option's value, **only** when the user picks an option (click, Enter,
   * Space, typeahead on the trigger). Never called when `value` changes from outside, whatever the
   * new value is (an option that has just arrived, one that does not exist, `undefined`).
   */
  onValueChange?: (value: string) => void;
  /** Shown when nothing is selected. */
  placeholder?: string;
  /** Shown in the trigger when `value` matches no option. Default: the raw value. */
  unknownValueLabel?: ReactNode;
  /**
   * Shown in the open list when `options` is empty.
   * Rendered inside a disabled `role="option"`: it must not contain interactive or focusable elements,
   * which axe reports as `nested-interactive`.
   * @default 'No options'
   */
  emptyLabel?: ReactNode;
  /**
   * Height scale.
   * @default 'md'
   */
  size?: SelectSize;
}

// Full literals (Tailwind scan). Same box as Input (32px / 36px); the text is clipped by the value
// span, whose container (the trigger) has a real width cap and `min-w-0`, so a long label never
// widens the Field. The cap is the container's stretch size (see TEXT_CONTROL_BOX, #909): a `<button>` is
// border-box in every engine's UA stylesheet, so a cap that subtracted the padding would narrow it.
const TRIGGER = /* @__PURE__ */ (() =>
  'flex max-w-[var(--rop-fill-max-w,100%)] supports-[max-width:-webkit-fill-available]:[--rop-fill-max-w:-webkit-fill-available] supports-[max-width:-moz-available]:[--rop-fill-max-w:-moz-available] supports-[max-width:stretch]:[--rop-fill-max-w:stretch] ' +
  'min-w-0 items-center justify-between gap-2 rounded-rop-md border border-rop-border bg-rop-surface px-3 ' +
  'cursor-pointer font-rop-sans text-rop-control-responsive text-rop-text text-start ' + FOCUS_RING_INSET + ' ' + FOCUS_RING_INVALID + ' data-[placeholder]:text-rop-text-muted ' +
  'disabled:cursor-not-allowed disabled:border-rop-disabled-content disabled:bg-rop-disabled-surface disabled:text-rop-disabled-content forced-colors:disabled:text-[GrayText] forced-colors:disabled:border-[GrayText] ' +
  'aria-readonly:cursor-not-allowed aria-readonly:bg-rop-readonly-surface aria-readonly:border-dashed ' +
  'not-disabled:not-aria-readonly:rop-hover:bg-rop-surface-subtle not-disabled:not-aria-readonly:active:bg-rop-surface-pressed')();
const SIZE_CLASS: Record<SelectSize, string> = {
  sm: 'py-[5px]',
  md: 'py-[7px]',
};
const VALUE = 'block min-w-0 flex-1 truncate';
// Radix's typeahead buffer on the trigger is emptied this long after the last key.
const TYPEAHEAD_RESET_MS = 1000;

// Rendered after the items, inside the list: its effect runs after theirs (siblings in order, in the
// same commit), i.e. once Radix's collection has every item and its own typeahead can find them.
// `onListRemoved` runs when the open list has left the page: as a cleanup, in the same task as the removal when a
// key closes it, and after the cleanups of the Radix layers around it (the focus trap, the `aria-hidden` on the
// trigger). The node is read only while it is in the page: the closed list,
// which Radix renders detached, leaves the ref on the list removed before it. A node still in the page at the
// cleanup: StrictMode, where React runs the effects twice.
function ItemsRegistered({
  flag,
  list,
  onListRemoved,
}: {
  flag: { current: boolean };
  list: { readonly current: HTMLElement | null };
  onListRemoved: () => void;
}): null {
  useEffect(() => {
    flag.current = true;
    const node = list.current?.isConnected ? list.current : null;
    return () => {
      if (node && !node.isConnected) onListRemoved();
    };
  }, [flag, list, onListRemoved]);
  return null;
}

// Keys Radix's trigger reacts to while closed: the opening keys and the typeahead characters.
function opensOrSearches(event: KeyboardEvent<HTMLElement>): boolean {
  if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp') return true;
  return event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
}

/**
 * Single-choice select (wraps `@radix-ui/react-select`): a combobox trigger and a listbox in a
 * portal, on the `popover` level (above a Dialog or Sheet). Inside a `Field` it takes `id`,
 * `aria-labelledby`, `aria-describedby`, `aria-invalid`, `aria-required` and the state from it:
 * `disabled` is out of the tab order; `forced`/`locked` keep the focus and the value but never
 * open (click, Enter, Space, arrows and typeahead included) and do not even reach Radix.
 *
 * `onValueChange` is reached only through an explicit user-gesture gate: a pointer or key event
 * on the trigger or in the list arms it for the duration of that event, and a change that
 * arrives with the gate closed is dropped. Radix is always controlled by this component, so a new
 * `value` from outside is just a render, and the other ways Radix can report a value on its own
 * (a native `form.reset()` back to the value it mounted with, its hidden native `<select>`) never
 * get through. A listbox with a form around it still renders that hidden `<select>`; `name` and
 * `form` are not props of this component.
 */
export const Select = /* @__PURE__ */ forwardRef<HTMLButtonElement, SelectProps>(function Select(props, ref) {
  const {
    options,
    value: valueProp,
    defaultValue,
    onValueChange,
    placeholder,
    unknownValueLabel,
    emptyLabel = 'No options',
    size = 'md',
    className,
    ...rest
  } = props;
  const control = useContext(FieldContext);
  const controlled = 'value' in props;
  const [inner, setInner] = useState<string | undefined>(defaultValue);
  const current = controlled ? valueProp : inner;
  const blocked = control?.interactionBlocked ?? false;
  const [open, setOpen] = useState(false);
  // The list never survives a block: Radix does not report a controlled `open` going false, and
  // the stale `true` would reopen it, with the focus jumping in, when the Field is unblocked.
  if (blocked && open) setOpen(false);
  const gesture = useRef(false);
  // Set once `searchBeforeItems` has searched the current key (see there): Radix's search of the same key
  // is then dropped. Cleared by every new gesture event, so it only ever spans the rest of that key.
  const keySearched = useRef(false);
  // Disarmed by a timer, not a microtask: in a browser a microtask checkpoint runs between React's
  // capture and bubble listeners (two separate native listeners), i.e. before the option's handler.
  const arm = () => {
    gesture.current = true;
    keySearched.current = false;
    setTimeout(() => {
      gesture.current = false;
    }, 0);
  };
  const gestureProps = {
    onPointerDownCapture: arm,
    onPointerUpCapture: arm,
    onKeyDownCapture: arm,
    onClickCapture: arm,
  };
  // The list (Radix's content, its items and their native options) is mounted at the first need: the
  // trigger's first focus or pointer. Closed, Radix renders every item into a detached fragment (for
  // its typeahead and its hidden native select) and renders them again on every render of the page, so
  // an untouched Select would cost a component per option on every keystroke elsewhere in the form.
  // Once mounted the list stays mounted. A focus always comes before a key, but a key can arrive before
  // React has rendered that focus (a scripted `focus()` and a key in the same task, also from inside an
  // effect, as a grid that replays the key which opened its editor): Radix's typeahead then has no
  // items. Until they are registered, this component runs the same search on `options` itself (see
  // `searchBeforeItems`), with a copy of Radix's search buffer, so the first keys pick what they would
  // pick with the items mounted.
  const [listNeeded, setListNeeded] = useState(false);
  const needList = () => setListNeeded(true);
  const itemsRegistered = useRef(false);
  const search = useRef('');
  const searchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(searchTimer.current), []);
  const content = useRef<HTMLDivElement>(null);
  const duplicatesWarned = useRef(false);
  if (
    process.env.NODE_ENV !== 'production' &&
    !duplicatesWarned.current &&
    new Set(options.map((o) => o.value)).size !== options.length
  ) {
    duplicatesWarned.current = true;
    console.warn('[formrail] <Select> options must have unique values; the first of each duplicate wins.');
  }
  // Options that change under an open list: if the active option went away Radix leaves the
  // focus on the list container; put it on the first enabled option.
  // Deferred: Radix's focus scope moves the focus to the container after the removed option
  // unmounts (a mutation observer), later than this effect.
  useEffect(() => {
    const timer = setTimeout(() => {
      const list = content.current;
      if (!list) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.getAttribute('role') === 'option' && list.contains(active)) return;
      if (!list.contains(active) && active !== list) return;
      list.querySelector<HTMLElement>('[role="option"]:not([data-disabled])')?.focus();
    }, 0);
    return () => clearTimeout(timer);
    // Deliberately only on `options`: opening is Radix's to focus (the selected option).
  }, [options]);

  const byValue = useMemo(() => {
    const map = new Map<string, SelectOption>();
    for (const option of options) if (!map.has(option.value)) map.set(option.value, option);
    return map;
  }, [options]);

  const selected = current === undefined || current === '' ? undefined : byValue.get(current);
  const fieldProps = useFieldControlProps(rest);
  // `forced`/`locked`: the list never opens, whatever asks (the trigger keeps the focus).
  const shown = blocked ? false : open;

  // The focus goes back to the trigger in the task that removes the list. Radix gives it back in a timer:
  // until then it is on `body`, and a key pressed there is lost (#1212: Escape, then ArrowDown at once).
  const trigger = useRef<HTMLButtonElement>(null);
  const triggerRef = useMemo(() => composeRefs(ref, trigger), [ref]);
  // Two cases stay out. A focus no longer on `body`: the consumer has moved it (an effect on the new value).
  // A press outside the list: its `mousedown`, still to come, would take the focus away again (a false
  // `onBlur`), so Radix's timer, which runs after it, gives it back.
  const pressedOutside = useRef(false);
  const returnFocus = useCallback(() => {
    if (!pressedOutside.current && document.activeElement === document.body) trigger.current?.focus({ preventScroll: true });
  }, []);

  // The single path to the consumer: only while a user gesture is being handled (see `arm`), and
  // only for an enabled option. Anything else Radix reports (form reset, native select) is dropped.
  const handleValueChange = (next: string) => {
    if (blocked || !gesture.current || keySearched.current) return;
    const option = byValue.get(next);
    if (!option || option.disabled) return;
    if (!controlled) setInner(next);
    onValueChange?.(next);
  };

  // Radix's trigger typeahead, run on `options` while Radix has no items yet: the key reaches Radix
  // too (its own buffer grows the same way and its search finds nothing), so exactly one of the two
  // picks. Same keys (one character, no Ctrl/Alt/Meta, not prevented), same buffer (reset by an
  // opening and a second after the last key), same rule (`findTypeaheadMatch`). One difference: an
  // option with no `textValue` and no plain text in its label (a component) matches here by nothing,
  // where Radix would read its rendered text once mounted.
  const searchBeforeItems = (event: KeyboardEvent<HTMLElement>) => {
    if (itemsRegistered.current) return;
    if (event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey) return;
    search.current += event.key;
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      search.current = '';
    }, TYPEAHEAD_RESET_MS);
    const items = options
      .filter((option) => byValue.get(option.value) === option && !option.disabled)
      .map((option) => ({ value: option.value, textValue: option.textValue ?? textOf(option.label) }));
    const match = findTypeaheadMatch(items, search.current, current ?? '');
    if (match) handleValueChange(match.value);
    // This key has been searched: Radix's handler, right after this one, must not pick for it as well.
    // It searches nothing while it has no items, but a synchronous render in between (the consumer's
    // `onValueChange` calling `flushSync`) can mount and register them, and Radix would then pick the
    // next match from the new value. Set after the pick: a key the consumer sends from inside
    // `onValueChange` arms, and clears this, before it is handled. No timer needed to clear it: a
    // change only passes with the gesture armed, and every `arm` clears it first.
    keySearched.current = true;
  };

  return (
    <RadixSelect.Root
      value={current ?? ''}
      onValueChange={handleValueChange}
      open={shown}
      onOpenChange={(next) => {
        // Radix empties its search buffer on every opening request, blocked or not.
        if (next) {
          search.current = '';
          clearTimeout(searchTimer.current);
        }
        if (blocked) return;
        // Per opening: a press outside says nothing about how the next list closes.
        if (next) pressedOutside.current = false;
        setOpen(next);
        // Whatever opens the list mounts it, even with no focus or pointer before (same render).
        if (next) needList();
      }}
      disabled={fieldProps.disabled}
    >
      <RadixSelect.Trigger
        {...rest}
        ref={triggerRef}
        id={fieldProps.id}
        aria-describedby={fieldProps['aria-describedby']}
        aria-labelledby={fieldProps['aria-labelledby']}
        aria-invalid={fieldProps['aria-invalid']}
        aria-required={fieldProps['aria-required']}
        aria-readonly={fieldProps['aria-readonly']}
        data-rop-name={fieldProps['data-rop-name']}
        // Radix hides everything outside the open list with `aria-hidden`, trigger included; a
        // focusable control under `aria-hidden` is an axe violation. The focus is in the list while
        // open and comes back to the trigger on close (a programmatic focus ignores tabindex).
        tabIndex={shown ? -1 : rest.tabIndex}
        className={cn(TRIGGER, CONTROL_INVALID, SIZE_CLASS[size], className)}
        {...gestureProps}
        onPointerEnter={(event) => {
          rest.onPointerEnter?.(event);
          needList();
        }}
        onFocus={(event) => {
          rest.onFocus?.(event);
          needList();
        }}
        // Blocked (forced/locked): the events never reach Radix's trigger, which would otherwise
        // run its typeahead (and fire a native `change` from its hidden select) on a refused value.
        onKeyDown={(event) => {
          rest.onKeyDown?.(event);
          if (blocked && opensOrSearches(event)) event.preventDefault();
          // Radix's handler runs right after this one, only if the key is not prevented.
          if (!event.defaultPrevented) searchBeforeItems(event);
        }}
        onPointerDown={(event) => {
          rest.onPointerDown?.(event);
          if (blocked) event.preventDefault();
        }}
        onClick={(event) => {
          rest.onClick?.(event);
          if (blocked) event.preventDefault();
        }}
      >
        {/* Radix's Value drops `className`: the clipping box is this wrapper. */}
        <span className={VALUE}>
          <RadixSelect.Value placeholder={placeholder}>
            {selected ? selected.label : (unknownValueLabel ?? current)}
          </RadixSelect.Value>
        </span>
        <RadixSelect.Icon asChild>
          <Icon size="sm">{internalIcons['chevron-down']}</Icon>
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      {listNeeded ? (
        <RadixSelect.Portal>
          <RadixSelect.Content
            ref={content}
            {...gestureProps}
            {...itemFocusProps}
            onKeyDownCapture={(event) => {
              gestureProps.onKeyDownCapture();
              itemFocusProps.onKeyDownCapture(event);
            }}
            // Enter on an option closes the list and the trigger has the focus before the key is over: its
            // default action would be a click on the trigger, which opens the list again.
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            onPointerDownOutside={() => {
              pressedOutside.current = true;
            }}
            // Radix's own return, later: only for a focus still on `body` (a press outside the list). Else the
            // user is already elsewhere: in the list opened again, or on the next field.
            onCloseAutoFocus={(event) => {
              if (document.activeElement !== document.body) event.preventDefault();
            }}
            position="popper"
            sideOffset={4}
            collisionPadding={8}
            className={cn(LISTBOX_CONTENT, overlayLayer.popover)}
          >
            <RadixSelect.Viewport className={LISTBOX_VIEWPORT}>
              {options.length === 0 ? (
                // A listbox may own only options. A plain node, not a `RadixSelect.Item`: it stays out of
                // Radix's collection (focus, typeahead, the hidden native select) and can never be picked;
                // `data-disabled` keeps it out of the refocus on an options change above.
                <div role="option" aria-disabled="true" aria-selected="false" data-disabled="" className={LISTBOX_EMPTY}>
                  {emptyLabel}
                </div>
              ) : null}
              {options.map((option) =>
                byValue.get(option.value) === option ? (
                  <RadixSelect.Item
                    key={option.value}
                    value={option.value}
                    disabled={option.disabled}
                    textValue={option.textValue ?? textOf(option.label)}
                    // Radix sets this only on the highlighted option; a listbox shows the selection.
                    aria-selected={option.value === current}
                    className={cn(LISTBOX_ITEM, '[overflow-wrap:anywhere]')}
                  >
                    <RadixSelect.ItemIndicator className={LISTBOX_ITEM_INDICATOR}>
                      <CapIconSlot>
                        <Icon size="sm">{internalIcons.check}</Icon>
                      </CapIconSlot>
                    </RadixSelect.ItemIndicator>
                    <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                  </RadixSelect.Item>
                ) : null,
              )}
              <ItemsRegistered flag={itemsRegistered} list={content} onListRemoved={returnFocus} />
            </RadixSelect.Viewport>
          </RadixSelect.Content>
        </RadixSelect.Portal>
      ) : null}
    </RadixSelect.Root>
  );
});
