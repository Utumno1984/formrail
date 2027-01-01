// Internal: what the picking controls draw inside `PickerSheet` (#802): the search, the rows, the groups, the actions and
// the two states without rows. Only the look and what belongs to it: the options, the query and the keys are the control's.
// Every size is made of padding and line height, never a height with a border: it is the same whether the page resets the
// box model or not. Text in rem, margins and targets in px: at 200% the room goes to the text.
import { cloneElement, forwardRef, useId, useMemo, useRef, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Button } from '../button/Button';
import { Skeleton } from '../skeleton/Skeleton';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { FOCUS_RING_CONTENT, FOCUS_RING_INSET, FOCUS_RING_ITEM } from './focus-ring';
import { internalIcons, searchIcon } from './icons';

const ICON = 'block shrink-0 size-[clamp(20px,1.25rem,28px)]';
const icon = (svg: typeof searchIcon, className?: string) => cloneElement(svg, { className: cn(ICON, className), 'aria-hidden': true });

// A native search is a border box in every engine. Its own clear button is replaced: Firefox has none.
const SEARCH =
  'm-0 h-[max(44px,1.75rem)] min-w-0 appearance-none rounded-rop-md border border-rop-border bg-rop-surface py-0 ps-[calc(clamp(20px,1.25rem,28px)+19px)] pe-[44px] ' +
  'font-rop-sans text-rop-title-sm font-[400] text-rop-text placeholder:text-rop-text-muted placeholder:opacity-100 [&::-webkit-search-cancel-button]:hidden';
const SEARCH_CLEAR =
  'absolute end-0 inset-y-0 my-auto flex size-[44px] cursor-pointer items-center justify-center rounded-rop-md border-0 bg-transparent p-0 text-rop-control-ink active:bg-rop-surface-pressed';

export interface PickerSearchProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'className'> {
  value: string;
  onValueChange: (value: string) => void;
  /** Accessible name and placeholder. */
  label?: string;
  clearLabel?: string;
}

/** The search of the panel. Its clear button empties it and leaves the focus there. */
export const PickerSearch = /* @__PURE__ */ forwardRef<HTMLInputElement, PickerSearchProps>(function PickerSearch(
  { value, onValueChange, label = 'Search', clearLabel = 'Clear search', ...rest },
  ref,
) {
  const input = useRef<HTMLInputElement>(null);
  const merged = useMemo(() => composeRefs(ref, input), [ref]);
  return (
    <div className="relative flex flex-col">
      <span className="pointer-events-none absolute inset-y-0 start-[12px] flex items-center text-rop-text-muted">{icon(searchIcon)}</span>
      <input
        autoComplete="off"
        enterKeyHint="search"
        placeholder={label}
        aria-label={label}
        {...rest}
        ref={merged}
        type="search"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        className={cn(SEARCH, FOCUS_RING_INSET)}
      />
      {value !== '' ? (
        <button
          type="button"
          aria-label={clearLabel}
          // The press would take the focus from the search, and the keyboard would go down and come back.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onValueChange('');
            input.current?.focus({ preventScroll: true });
          }}
          className={cn(SEARCH_CLEAR, FOCUS_RING_CONTENT)}
        >
          {icon(internalIcons.close)}
        </button>
      ) : null}
    </div>
  );
});

const ROW =
  'group/option relative flex cursor-pointer select-none items-stretch gap-[12px] ps-[16px] font-rop-sans text-rop-text [overflow-wrap:anywhere] ' +
  'not-data-[disabled]:active:bg-rop-surface-pressed data-[disabled]:cursor-not-allowed data-[disabled]:text-rop-disabled-content forced-colors:data-[disabled]:text-[GrayText]';
// The line between two rows goes from the start of the text to the edge of the panel. Drawn over the row, as a border that
// forced colours keep: it adds nothing to the height. Not over the first of its type: the title of a group is a `span`.
const ROW_TEXT =
  'relative flex min-w-0 flex-1 items-center gap-[12px] pe-[16px] py-[12px] group-data-[two-lines]/option:py-[8px] ' +
  'before:pointer-events-none before:absolute before:inset-x-0 before:top-0 group-not-first-of-type/option:before:border-t before:border-rop-border-subtle before:opacity-60 forced-colors:before:opacity-100';
// A chosen label is bold, and a bold label may need one line more: an unseen bold copy gives every row that room from the
// start, so a choice moves nothing.
const LABEL =
  'grid text-[length:1rem] leading-[1.5rem] group-data-[two-lines]/option:leading-[1.25rem] group-aria-selected/option:font-[600] ' +
  'after:invisible after:font-[600] after:content-[attr(data-label)] after:[grid-area:1/1]';

export interface PickerOptionProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'className'> {
  label: string;
  /** Second line. Of an option that cannot be chosen, the reason. */
  description?: string;
  selected: boolean;
  /** Draws a box at the start, in place of the check at the end. */
  multiple?: boolean;
  disabled?: boolean;
}

/** One option. Mark the one the keys are on with `data-rop-key-active`, as in the lists of the popovers. */
export const PickerOption = /* @__PURE__ */ forwardRef<HTMLDivElement, PickerOptionProps>(function PickerOption(
  { label, description, selected, multiple = false, disabled = false, ...rest },
  ref,
) {
  return (
    <div
      {...rest}
      ref={ref}
      role="option"
      aria-selected={selected}
      aria-disabled={disabled || undefined}
      data-disabled={disabled ? '' : undefined}
      data-rop-picker-row=""
      data-two-lines={description ? '' : undefined}
      className={cn(ROW, FOCUS_RING_ITEM)}
    >
      {multiple ? <span className="flex items-center">{icon(selected ? boxChecked : boxEmpty, cn(selected ? BOX_ON : BOX, BOX_DISABLED))}</span> : null}
      <span className={ROW_TEXT}>
        <span className="min-w-0 flex-1">
          <span data-label={label} className={LABEL}>
            <span className="[grid-area:1/1]">{label}</span>
          </span>
          {description ? <span className="block text-rop-body text-rop-text-muted">{description}</span> : null}
        </span>
        {/* Its room is there before the choice, for the same reason as the bold copy. The glyph ends at the margin. */}
        {multiple ? null : icon(internalIcons.check, cn('-me-[4px] text-rop-primary-text forced-colors:text-inherit', !selected && 'invisible'))}
      </span>
    </div>
  );
});

// The box of the Checkbox at the size of this list, drawn: the row is the control, an input in it would be a second one.
// With forced colours a drawing keeps its own, so each part names the system one the Checkbox has there.
const BOX_DISABLED =
  'group-data-[disabled]/option:text-rop-disabled-content group-data-[disabled]/option:[--rop-picker-box:var(--color-rop-disabled-surface)] ' +
  'forced-colors:group-data-[disabled]/option:text-[GrayText] forced-colors:group-data-[disabled]/option:[--rop-picker-box:Canvas]';
const BOX = 'text-rop-text-muted [--rop-picker-box:var(--color-rop-surface)] forced-colors:text-[ButtonText] forced-colors:[--rop-picker-box:Canvas]';
// A fill stays on the primary: a theme with a light one has a dark `primary-text`, and the tick would not show on it.
const BOX_ON = 'text-rop-primary-text [--rop-picker-box:var(--color-rop-primary)] forced-colors:text-[Highlight] forced-colors:[--rop-picker-box:currentColor]';
const square = /* @__PURE__ */ (() => <rect x="0.5" y="0.5" width="19" height="19" rx="3.5" fill="var(--rop-picker-box)" stroke="currentColor" />)();
const boxEmpty = /* @__PURE__ */ (() => <svg viewBox="0 0 20 20">{square}</svg>)();
const boxChecked = /* @__PURE__ */ (() => (
  <svg viewBox="0 0 20 20">
    {square}
    <path
      d="m5 10.3 3.5 3.5L15 7"
      fill="none"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="stroke-rop-primary-contrast group-data-[disabled]/option:stroke-rop-disabled-content forced-colors:stroke-[HighlightText] forced-colors:group-data-[disabled]/option:stroke-[GrayText]"
    />
  </svg>
))();

/** Options under a title that stays in place while they scroll. An option brought into view stops below it. */
export function PickerGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="group/section [&>[role=option]]:scroll-mt-[calc(1.25rem+18px)] group-data-rop-picker-low/picker-list:[&>[role=option]]:scroll-mt-0">
      <span
        id={id}
        className="sticky top-0 group-data-rop-picker-low/picker-list:static block z-rop-sticky border-y border-rop-border-subtle bg-rop-surface-subtle px-[16px] py-[8px] text-rop-body font-[600] text-rop-text-muted [overflow-wrap:anywhere] group-first/section:border-t-0 forced-colors:[clip-path:inset(0_1px)]"
      >
        {label}
      </span>
      {children}
    </div>
  );
}

// 44px, and 56px at 200%, where the padding of a large Button would grow with the text.
const ACTION = 'px-[16px] py-[calc((max(44px,1.75rem)-1.25rem)/2-1px)] text-[length:1rem]';

export interface PickerActionsProps {
  /** How many are chosen: what "Clear" and "Done" depend on. */
  count: number;
  onClear: () => void;
  /** Given by a control that takes more than one value. Without it, "Clear" is the only action, as wide as the panel. */
  onDone?: () => void;
  clearLabel?: string;
  doneLabel?: (count: number) => string;
}

/** The footer of the panel. */
export function PickerActions({
  count,
  onClear,
  onDone,
  clearLabel = 'Clear',
  doneLabel = (n) => (n > 0 ? `Done (${n})` : 'Done'),
}: PickerActionsProps) {
  const done = useRef<HTMLButtonElement>(null);
  return (
    <>
      <Button
        variant="secondary"
        size="lg"
        disabled={onDone !== undefined && count === 0}
        // A press leaves the focus, and the keyboard, where they are.
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          // Disabled by this very click, it could not keep the focus.
          if (document.activeElement === event.currentTarget) done.current?.focus();
          onClear();
        }}
        className={cn(ACTION, !onDone && 'flex-1')}
      >
        {clearLabel}
      </Button>
      {onDone ? (
        <Button ref={done} variant="primary" size="lg" onClick={onDone} className={cn(ACTION, 'flex-auto')}>
          {doneLabel(count)}
        </Button>
      ) : null}
    </>
  );
}

/** No row to show. Silent: the control announces it from a live region that is there before. */
export function PickerEmpty({ title, help, clearLabel = 'Clear search', onClear }: { title: string; help?: string; clearLabel?: string; onClear?: () => void }) {
  return (
    <div className="px-[24px] py-[32px] text-center font-rop-sans text-rop-body text-rop-text-muted [overflow-wrap:anywhere]">
      <p className="m-0 text-rop-title-sm font-[600] text-rop-text">{title}</p>
      {help ? <p className="m-0 mt-[4px]">{help}</p> : null}
      {onClear ? (
        <Button
          variant="secondary"
          size="lg"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            // The button goes away with the text: the focus goes where the next one is typed.
            event.currentTarget.closest('[role="dialog"]')?.querySelector<HTMLElement>('input[type="search"]')?.focus({ preventScroll: true });
            onClear();
          }}
          className={cn(ACTION, 'mt-[16px]')}
        >
          {clearLabel}
        </Button>
      ) : null}
    </div>
  );
}

/** Eight rows as tall as the real ones, for the first loading. During a search the rows of the last one stay. */
export function PickerLoading({ twoLines = false }: { twoLines?: boolean }) {
  return [46, 62, 38, 55, 70, 42, 58, 50].map((width, i) => (
    <div key={i} aria-hidden="true" data-rop-picker-row="" data-two-lines={twoLines ? '' : undefined} className={cn(ROW, 'cursor-default')}>
      <span className={ROW_TEXT}>
        <span className="min-w-0 flex-1">
          <Skeleton textVariant={twoLines ? 'body' : 'title-sm'} width={`${width}%`} />
          {twoLines ? <Skeleton width={`${width / 2 + 20}%`} /> : null}
        </span>
      </span>
    </div>
  ));
}
