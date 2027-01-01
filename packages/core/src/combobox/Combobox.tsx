import {
  forwardRef,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import * as Popover from '@radix-ui/react-popover';
import { FieldContext } from '../field/FieldContext';
import { useFieldControlProps } from '../field/useFieldControlProps';
import { Icon } from '../icon/Icon';
import { CONTROL_INVALID } from '../internal/field-control-styles';
import { splitHostClasses } from '../internal/margin-classes';
import {
  COMBOBOX_ANCHOR,
  COMBOBOX_INPUT,
  COMBOBOX_LIST,
  COMBOBOX_OPTION,
  COMBOBOX_SIZE,
  COMBOBOX_STATUS,
} from '../internal/combobox-styles';
import { CapIconSlot } from '../internal/CapIconSlot';
import { internalIcons } from '../internal/icons';
import { isNavigationKey, LIST_OPENING_KEYS } from '../internal/keyboard-navigation';
import { useKeyboardOpen } from '../internal/keyboard-open';
import {
  LISTBOX_CONTENT_POPOVER,
  LISTBOX_EMPTY,
  LISTBOX_ITEM,
  LISTBOX_ITEM_INDICATOR,
  LISTBOX_VIEWPORT,
} from '../internal/listbox-styles';
import { PickerActions, PickerEmpty, PickerOption, PickerSearch } from '../internal/picker-parts';
import { openInGesture, PickerSheet } from '../internal/picker-sheet';
import { overlayLayer } from '../overlay/layers';
import type { OverlayPresentationPreference } from '../overlay/presentation';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { useComboboxState } from './use-combobox';

export type ComboboxSize = 'sm' | 'md';

export interface ComboboxOption {
  /** Unique in the list. */
  value: string;
  /** Plain text: it is what the input shows and what the filter matches. */
  label: string;
  /** Shown but not selectable: the arrow keys skip it and a click does nothing (`aria-disabled`). */
  disabled?: boolean;
}

export interface ComboboxProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'defaultValue' | 'onChange' | 'size' | 'role' | 'type' | 'children'
> {
  /** The choices, filtered by the text typed in the input. Each has a unique `value`. */
  options: readonly ComboboxOption[];
  /**
   * Controlled value. `undefined` (the key being present) means "nothing selected" and shows the
   * placeholder: the consumer never handles a sentinel value. Omit the prop to leave it uncontrolled.
   */
  value?: string | undefined;
  /** Initial value of the uncontrolled Combobox. Ignored once `value` is passed. Default: nothing selected. */
  defaultValue?: string;
  /**
   * Called only when the user picks an option (click, Enter) or, with `clearOnEmpty`, empties the
   * text and leaves the field (`undefined`). Never called when `value` changes from outside,
   * whatever the new value is (an option that has just arrived, one that does not exist, `undefined`).
   */
  onValueChange?: (value: string | undefined) => void;
  /**
   * Shown in the open list when nothing matches.
   * @default 'No results'
   */
  emptyLabel?: string;
  /** Shown in the input when `value` matches no option. Default: the raw value. */
  unknownValueLabel?: string;
  /** Replaces the default filter (case- and diacritics-insensitive substring match on the label). */
  filter?: (options: readonly ComboboxOption[], inputValue: string) => readonly ComboboxOption[];
  /**
   * Emptying the text and leaving the field clears the selection; otherwise the selection stays.
   * @default false
   */
  clearOnEmpty?: boolean;
  /**
   * Where the options are: `popover`, next to the field; `sheet`, a panel at the bottom of the screen with its own
   * search. `auto` is the sheet on a screen narrower than 768px. Decided at each opening, kept until the close.
   * @default 'auto'
   */
  presentation?: OverlayPresentationPreference;
  /**
   * Height scale.
   * @default 'md'
   */
  size?: ComboboxSize;
  /**
   * Classes for the input, merged with its own: a conflicting class wins. Margin, width and placement utilities go on
   * the root instead, the `<div>` around the input that the list is anchored to, so the margin is around the whole
   * control, the width and the place in the parent are the control's, and the list starts at the input's edge and is
   * as wide. A margin set in another way (`style`, a class of your own) has no effect. A variant that reads the state
   * of the input (`focus:`, `disabled:`) reads the root instead, so it never matches and its negation always does.
   */
  className?: string;
}

// Keys that would open the list (the others only act on an open one): swallowed while the Field
// blocks interaction. Enter and Escape are left alone (implicit form submit, closing a Dialog).
const LIST_KEYS = new Set(['ArrowDown', 'ArrowUp']);

const COLLISION_PADDING = 8;

/** The name of the control, as its label shows it: the title of the sheet. Without the mark of a required field. */
function nameOf(input: HTMLInputElement | null): string {
  const own = input?.getAttribute('aria-label');
  if (own) return own;
  const ids = input?.getAttribute('aria-labelledby')?.split(/\s+/u) ?? [];
  const labels = ids.flatMap((id) => input!.ownerDocument.getElementById(id) ?? []);
  return (labels.length > 0 ? labels : [...(input?.labels ?? [])])
    .map((label) => {
      const copy = label.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
      return copy.textContent?.trim();
    })
    .join(' ');
}

/**
 * Synchronous combobox (input + filtered list), built on `useCombobox`: the list is a Popover in a
 * portal on the `popover` level (above a Dialog or Sheet), anchored to the input, and the focus
 * never leaves the input. Inside a `Field` it takes `id`, `aria-describedby`, `aria-invalid`,
 * `aria-required` and the state from it: `disabled` is out of the tab order; `forced`/`locked`
 * keep the focus and the value but never open (typing, arrows, Enter and click included).
 *
 * `onValueChange` is called only for a user gesture: a `value` that changes from outside, to an
 * option that has just arrived, an unknown value or `undefined`, is just a render.
 *
 * When the open list has nothing to show, `emptyLabel` is both the list's disabled option and the
 * text of a visually hidden `role="status"` region next to the input, announced once each time the
 * list enters that state and emptied when results come back or the list closes. A second query that
 * also matches nothing leaves the text as it is, so it is not announced again (the state has not
 * changed). The Combobox has no loading state: `options={[]}` while the parent is loading shows and
 * announces `emptyLabel`, exactly like the list does.
 */
export const Combobox = /* @__PURE__ */ forwardRef<HTMLInputElement, ComboboxProps>(function Combobox(props, ref) {
  const {
    options,
    value: valueProp,
    defaultValue,
    onValueChange,
    emptyLabel = 'No results',
    unknownValueLabel,
    filter,
    clearOnEmpty,
    presentation: preference = 'auto',
    size = 'md',
    className,
    ...rest
  } = props;
  const control = useContext(FieldContext);
  const blocked = control?.interactionBlocked ?? false;
  const controlled = 'value' in props;
  const anchorRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const inputRef = useMemo(() => composeRefs(ref, fieldRef), [ref]);
  const [title, setTitle] = useState('');
  // State, not a ref: the portal content mounts one render after the list opens, and the scroll
  // effect must run again once the node exists.
  const [listEl, setListEl] = useState<HTMLDivElement | null>(null);

  const byValue = useMemo(() => {
    const map = new Map<string, ComboboxOption>();
    for (const option of options) if (!map.has(option.value)) map.set(option.value, option);
    return map;
  }, [options]);

  // A value with no option still has to be seen: it becomes a selected item outside `options`.
  const toItem = (value: string | undefined): ComboboxOption | null => {
    if (value === undefined || value === '') return null;
    return byValue.get(value) ?? { value, label: unknownValueLabel ?? value };
  };

  const combobox = useComboboxState<ComboboxOption>({
    items: options,
    itemToString: (option) => option.label,
    itemToKey: (option) => option.value,
    isItemDisabled: (option) => !!option.disabled,
    selectedItem: controlled ? toItem(valueProp) : undefined,
    defaultSelectedItem: toItem(defaultValue),
    onSelectedItemChange: (item) => onValueChange?.(item?.value),
    filter,
    clearOnEmpty,
  }, preference);

  // The list never survives a block: hidden now, and closed for good so it does not reappear,
  // with a stale active option, when the Field is unblocked.
  const { close, isOpen } = combobox;
  useEffect(() => {
    if (blocked && isOpen) close();
  }, [blocked, isOpen, close]);
  const shown = isOpen && !blocked;
  const inSheet = combobox.presentation === 'sheet';
  const keyboardOpen = useKeyboardOpen(shown && !inSheet);
  // "Clear" stays while the sheet goes: taken away with the value, it would move the rows under the eyes.
  const clearable = !!clearOnEmpty && combobox.selectedItem !== null;
  const [hasClear, setHasClear] = useState(clearable);
  if (shown && hasClear !== clearable) setHasClear(clearable);
  // The focus line of the active option: on from a navigation key, off from a move of the pointer over the list. Typing
  // leaves it as it is.
  const [keyActive, setKeyActive] = useState(false);
  useEffect(() => {
    if (!shown) setKeyActive(false);
  }, [shown]);

  // Keep the active option in view inside the list (the focus stays on the input, so the browser
  // does not scroll it by itself). Measured against the list, never `scrollIntoView`, which would
  // also scroll the page.
  const activeOption = shown && combobox.activeIndex >= 0 ? combobox.filteredItems[combobox.activeIndex] : undefined;
  const activeValue = activeOption?.value;
  useEffect(() => {
    // In the sheet the part that scrolls is around the list.
    const list = inSheet ? listEl?.parentElement : listEl;
    if (!list || activeValue === undefined) return;
    const el = list.querySelector<HTMLElement>('[data-active="true"]');
    if (!el) return;
    const l = list.getBoundingClientRect();
    const o = el.getBoundingClientRect();
    if (o.top < l.top) list.scrollTop -= l.top - o.top;
    else if (o.bottom > l.bottom) list.scrollTop += o.bottom - l.bottom;
  }, [activeValue, listEl, inSheet]);

  const openSheet = () => {
    setTitle(nameOf(fieldRef.current));
    combobox.open();
  };
  const fieldProps = useFieldControlProps(rest);
  const { host, rest: inputClasses } = splitHostClasses(className, ['margin', 'width', 'placement']);
  const inputProps = combobox.getInputProps({
    ...rest,
    ref: inputRef,
    // The sheet has the search: a keyboard for this field would only come and go.
    inputMode: inSheet && !blocked ? 'none' : rest.inputMode,
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      rest.onKeyDown?.(event);
      // Blocked (forced/locked): the keys that would open or drive the list never reach the hook.
      if (blocked && LIST_KEYS.has(event.key)) event.preventDefault();
      if (inSheet) {
        const typed = event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey;
        if (blocked || event.defaultPrevented || !(typed || LIST_KEYS.has(event.key))) return;
        // A character goes to the search, which has the focus by the time it is written.
        if (!typed) event.preventDefault();
        openInGesture(openSheet, searchRef, fieldRef);
        return;
      }
      if (shown ? isNavigationKey(event.key) : LIST_OPENING_KEYS.has(event.key)) setKeyActive(true);
    },
    onClick: (event: MouseEvent<HTMLInputElement>) => {
      rest.onClick?.(event);
      if (event.defaultPrevented || blocked) return;
      if (inSheet) openInGesture(openSheet, searchRef, fieldRef);
      else combobox.open();
    },
  });

  const listbox = combobox.getListboxProps<HTMLDivElement>({ ref: setListEl });
  // While typing the focus stays on the input, so the disabled message option is never read on its
  // own: the state is announced by a live region instead. Its text depends only on "the open list
  // shows the message", so keystrokes that keep that state leave the DOM text untouched (React skips
  // an identical text) and nothing is re-announced; each entry into the state is a new announcement.
  const noResults = shown && combobox.filteredItems.length === 0;

  const search = combobox.getSearchProps();
  const inPopover = shown && !inSheet;

  return (
    <>
    <Popover.Root
      open={inPopover}
      onOpenChange={(next) => {
        if (!next) combobox.close();
      }}
    >
      <Popover.Anchor asChild>
        <div ref={anchorRef} className={cn(COMBOBOX_ANCHOR, host)}>
          <input
            {...inputProps}
            {...fieldProps}
            ref={inputProps.ref}
            className={cn(COMBOBOX_INPUT, CONTROL_INVALID, COMBOBOX_SIZE[size], inputClasses)}
          />
          {/* Always mounted and outside the portal: a live region inserted already filled is not
              announced. Out of the flex flow (absolute), so the anchor keeps the input's box. */}
          <div role="status" aria-live="polite" aria-atomic="true" className={COMBOBOX_STATUS}>
            {noResults && !inSheet ? emptyLabel : ''}
          </div>
        </div>
      </Popover.Anchor>
      {shown ? null : <div {...listbox} ref={undefined} hidden />}
      {inPopover ? (
        <Popover.Portal>
          <Popover.Content
            role="presentation"
            side="bottom"
            align="start"
            sideOffset={4}
            collisionPadding={COLLISION_PADDING}
            // The room is measured on the visual viewport (already without the keyboard); while the
            // keyboard is up the measure runs every frame, since nothing else tells the engine.
            updatePositionStrategy={keyboardOpen ? 'always' : 'optimized'}
            // The focus stays on the input: the popover neither takes it on open nor returns it.
            onOpenAutoFocus={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => event.preventDefault()}
            // Escape is Radix's here (dismiss -> `close`): while the list is the top layer a Dialog
            // underneath ignores it, so the first Escape closes only the list.
            // A click on the input is not "outside"; a click elsewhere blurs the input, which closes.
            onInteractOutside={(event) => {
              if (anchorRef.current?.contains(event.target as Node)) event.preventDefault();
            }}
            className={cn(LISTBOX_CONTENT_POPOVER, overlayLayer.popover)}
          >
            <div {...listbox} onPointerMove={() => setKeyActive(false)} className={cn(LISTBOX_VIEWPORT, COMBOBOX_LIST)}>
              {combobox.filteredItems.length === 0 ? (
                // A listbox may own only options: the message is one, disabled and outside
                // `filteredItems`, so the arrows, `aria-activedescendant` and Enter never reach it.
                <div role="option" aria-disabled="true" aria-selected="false" data-disabled="" className={LISTBOX_EMPTY}>
                  {emptyLabel}
                </div>
              ) : null}
              {combobox.filteredItems.map((option, index) => {
                const selected = combobox.selectedItem?.value === option.value;
                return (
                  <div
                    key={option.value}
                    {...combobox.getOptionProps(option, index)}
                    data-active={index === combobox.activeIndex}
                    data-highlighted={index === combobox.activeIndex ? '' : undefined}
                    data-rop-key-active={keyActive && index === combobox.activeIndex ? '' : undefined}
                    data-disabled={option.disabled ? '' : undefined}
                    className={cn(LISTBOX_ITEM, COMBOBOX_OPTION)}
                  >
                    {selected ? (
                      <span className={LISTBOX_ITEM_INDICATOR}>
                        <CapIconSlot>
                          <Icon size="sm">{internalIcons.check}</Icon>
                        </CapIconSlot>
                      </span>
                    ) : null}
                    {option.label}
                  </div>
                );
              })}
            </div>
          </Popover.Content>
        </Popover.Portal>
      ) : null}
    </Popover.Root>
    <PickerSheet
      open={shown && inSheet}
      onOpenChange={(next) => {
        if (!next) combobox.close();
      }}
      title={title}
      initialFocusRef={searchRef}
      returnFocusRef={fieldRef}
      search={
        <PickerSearch
          {...search}
          ref={searchRef}
          onValueChange={(text) => {
            // The rows of another search are read from the first.
            if (listEl?.parentElement) listEl.parentElement.scrollTop = 0;
            search.onValueChange(text);
          }}
          onKeyDown={(event) => {
            if (isNavigationKey(event.key)) setKeyActive(true);
            search.onKeyDown(event);
          }}
        />
      }
      footer={hasClear ? <PickerActions count={1} onClear={combobox.clear} /> : undefined}
      footerYields
    >
      {/* The page, with its region, is hidden from assistive technology while the sheet is open. */}
      <div role="status" aria-live="polite" aria-atomic="true" className={COMBOBOX_STATUS}>
        {noResults ? emptyLabel : ''}
      </div>
      {combobox.filteredItems.length === 0 ? (
        <PickerEmpty
          title={emptyLabel}
          {...(search.value === '' ? undefined : { help: 'Check the spelling or try fewer letters.', onClear: () => search.onValueChange('') })}
        />
      ) : null}
      <div {...listbox} aria-label={title} hidden={combobox.filteredItems.length === 0}>
        {combobox.filteredItems.map((option, index) => (
          <PickerOption
            key={option.value}
            {...combobox.getOptionProps(option, index)}
            label={option.label}
            selected={combobox.selectedItem?.value === option.value}
            disabled={option.disabled}
            data-active={index === combobox.activeIndex}
            data-rop-key-active={keyActive && index === combobox.activeIndex ? '' : undefined}
          />
        ))}
      </div>
    </PickerSheet>
    </>
  );
});
