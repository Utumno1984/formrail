import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type ForwardRefExoticComponent,
  type KeyboardEvent,
  type Ref,
  type RefAttributes,
} from 'react';
import { Button } from '../button/Button';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { Icon } from '../icon/Icon';
import { internalIcons, searchIcon } from '../internal/icons';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import {
  clearButtonClass,
  searchBoxClass,
  searchBoxInBarClass,
  searchFieldRootClass,
  searchIconClass,
  searchInputClass,
} from './list-report-filter-bar-styles';
import type { UseListReportReturn } from './types';

export interface SearchFieldProps {
  /**
   * The search state, in the shape of what `useListReport` returns: the field shows `searchDraft`, and calls
   * `setSearchDraft` while the user types and `commitSearch` to apply it.
   *
   * A source of your own must keep one rule: `commitSearch` applies the last value passed to `setSearchDraft`,
   * also before a new render (keep it in a ref). The clear button and Escape call `setSearchDraft('')` and
   * `commitSearch()` in the same gesture: a `commitSearch` that reads state of the last render applies the old
   * text again. The "Your own search source" story has the code.
   */
  table: Pick<UseListReportReturn<unknown>, 'searchDraft' | 'setSearchDraft' | 'commitSearch'>;
  /**
   * Accessible name of the search box (visually hidden).
   * @default 'Search'
   */
  label?: string;
  /**
   * Placeholder of the search box.
   * @default `label`
   */
  placeholder?: string;
  /**
   * Accessible name of the button that clears the search.
   * @default 'Clear search'
   */
  clearLabel?: string;
  /** Extra classes for the root element, merged with the component's own (tailwind-merge: yours win on a conflict). */
  className?: string;
  /** Inline style of the root element. */
  style?: CSSProperties;
}

/** @internal Only `ListReportFilterBar` passes it: the field takes the column of the bar. */
export interface SearchFieldInternalProps {
  inBar?: boolean;
}

const isComposing = (event: KeyboardEvent | globalThis.KeyboardEvent): boolean => {
  const native = 'nativeEvent' in event ? event.nativeEvent : event;
  return native.isComposing || native.keyCode === 229;
};

function SearchFieldImpl(props: SearchFieldProps & SearchFieldInternalProps, ref: Ref<HTMLInputElement>) {
  const { table, label = 'Search', placeholder, clearLabel = 'Clear search', className, style, inBar } = props;
  const { searchDraft, setSearchDraft, commitSearch } = table;
  const inputRef = useRef<HTMLInputElement | null>(null);
  // Stable while the caller's ref is: React would otherwise detach and attach it at every render.
  const setInput = useCallback(
    (node: HTMLInputElement | null) => composeRefs<HTMLInputElement>(inputRef, ref)(node),
    [ref],
  );
  const latest = useRef({ draft: searchDraft, setSearchDraft, commitSearch });
  latest.current = { draft: searchDraft, setSearchDraft, commitSearch };

  const clearSearch = () => {
    const { draft, setSearchDraft: setDraft, commitSearch: commit } = latest.current;
    if (draft === '') return false;
    // Both in one gesture: the rows follow at once, not after the commit delay.
    setDraft('');
    commit();
    inputRef.current?.focus();
    return true;
  };

  // Escape clears a non-empty search and is consumed. A Dialog around the field closes on a keydown
  // listener of the *document* in the capture phase, which runs before any handler of the input: only
  // a capture listener on the window is earlier. Installed while the field is mounted, acts only for
  // Escape typed in its input; with an empty draft it does nothing and the event goes on.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.target !== inputRef.current || isComposing(event)) return;
      if (latest.current.draft === '') return;
      event.preventDefault();
      event.stopPropagation();
      clearSearch();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Escape is handled by the window listener above (it must run before a Dialog's).
    if (event.key !== 'Enter' || isComposing(event)) return;
    // Never submits a form around the field.
    event.preventDefault();
    commitSearch();
  };

  const onSearchChange = (event: ChangeEvent<HTMLInputElement>) => {
    setSearchDraft(event.target.value);
  };

  // A line break in pasted text is a space (the browser would drop it and glue the words together).
  const onSearchPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData('text');
    if (!/[\r\n]/.test(text)) return;
    event.preventDefault();
    const input = event.currentTarget;
    const normalized = text.replace(/\s*[\r\n]+\s*/g, ' ');
    // `insertText` keeps the browser's undo history (and fires `input`, so `onChange` does the rest);
    // where it is missing or refuses, the range is replaced by hand.
    if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, normalized)) return;
    input.setRangeText(normalized, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
    setSearchDraft(input.value);
  };

  return (
    <Field label={label} hideLabel reserveMessageSpace={false} className={cn(searchFieldRootClass, className)} style={style}>
      <div className={inBar ? cn(searchBoxClass, searchBoxInBarClass) : searchBoxClass}>
        <Input
          ref={setInput}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          placeholder={placeholder ?? label}
          value={searchDraft}
          className={searchInputClass}
          onChange={onSearchChange}
          onKeyDown={onSearchKeyDown}
          onPaste={onSearchPaste}
        />
        <Icon size="sm" className={searchIconClass}>
          {searchIcon}
        </Icon>
        {searchDraft !== '' ? (
          <Button variant="ghost" size="icon-xs" aria-label={clearLabel} className={clearButtonClass} onClick={clearSearch}>
            {internalIcons.close}
          </Button>
        ) : null}
      </div>
    </Field>
  );
}

/**
 * The search box of a list, on its own: a `Field` + `Input` wired to `useListReport`, with no state of its own.
 * `ref` points to the input. It fills the width of its container; in a flex row, give it `flex-1` (or a
 * width), and it shrinks with the row.
 *
 * - Typing edits `searchDraft`; Enter commits at once (it never submits an enclosing form, and is ignored
 *   while an IME is composing), otherwise `searchCommitDelay` of the hook does.
 * - The clear button and Escape (with a non-empty draft, consumed so that a Dialog around the field stays
 *   open) empty draft and committed query together and keep the focus in the input.
 * - A line break in pasted text becomes a space.
 * - It keeps itself clear of the on-screen keyboard.
 */
export const SearchField = /* @__PURE__ */ forwardRef(SearchFieldImpl) as ForwardRefExoticComponent<
  SearchFieldProps & RefAttributes<HTMLInputElement>
>;
