import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type RefObject } from 'react';
import { cn } from '../utils/cn';
import { isGridNavigationKey, type GridNavigationKey } from './date-math';

// SSR: useLayoutEffect warns on the server (React 18).
export const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** A month (1-12) or a year. */
export interface PanelItem {
  value: number;
  text: string;
  /** Accessible name, when the text alone is not enough. */
  name?: string | undefined;
  unavailable: boolean;
  /** A longer text (a month with its year), in smaller letters and a wider face, to take fewer lines in the same room. */
  small?: boolean;
}

/** Of the click that chose: when and where it was, to tell the second tap of a double tap. */
export type ChoiceClick = Pick<MouseEvent, 'timeStamp' | 'clientX' | 'clientY'>;

interface CalendarPanelProps {
  columns: number;
  /** In order, row by row; `null` = an empty cell. */
  items: readonly (PanelItem | null)[];
  /** The visible month or year: selected, and where the focus goes on opening. */
  current: number;
  labelledBy: string;
  disabled: boolean;
  fieldName: string | undefined;
  isRtl: () => boolean;
  /** The button that opened the panel: takes the focus when the panel goes away with the focus inside. */
  opener: RefObject<HTMLButtonElement | null>;
  /** Where a key moves the focus (the owner may turn the page), or the same value. */
  onMove: (from: number, index: number, key: GridNavigationKey, rtl: boolean, columns: number) => number;
  /** `click`: the click that chose, `null` when chosen with a key. */
  onChoose: (value: number, click: ChoiceClick | null) => void;
  classes: { cell: string; face: string; available: string; underPointer: string; unavailable: string; current: string };
}

/**
 * @internal The months or the years of a `Calendar`, over the days (which keep their room, so nothing moves). A grid with
 * one tab stop: the item the user moved to, else the current one, else the first available. Texts wrap between words; where a
 * single word of the 3-column grid (the months) is wider than its cell, as with enlarged text on a phone, it has 2 columns.
 */
export function CalendarPanel(props: CalendarPanelProps) {
  const { items, current, labelledBy, disabled, fieldName, isRtl, opener, onMove, onChoose, classes } = props;
  const ref = useRef<HTMLDivElement>(null);
  const [moved, setMoved] = useState<number | null>(null);
  const [tight, setTight] = useState(false);
  // The cells move to other rows when the columns change, so they are new nodes: the focus follows them.
  const refocus = useRef(false);
  const columns = tight ? 2 : props.columns;
  const find = (value: number | null) => items.find((item) => item?.value === value);
  const tabStop = (find(moved) ?? find(current) ?? items.find((item) => item && !item.unavailable) ?? items.find(Boolean))?.value;

  const focusTabStop = () => ref.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  // The focus comes in on opening. On closing (a choice, Escape, a value from outside) it goes to the opener while the
  // panel is still in the document, so it is never on <body>.
  useIsomorphicLayoutEffect(() => {
    const panel = ref.current;
    const button = opener.current;
    focusTabStop();
    return () => {
      if (panel?.contains(document.activeElement)) button?.focus();
    };
  }, []);
  // The cells are keyed by position: after a move the focus follows the tab stop.
  useIsomorphicLayoutEffect(() => {
    if (!disabled && (refocus.current || ref.current?.contains(document.activeElement))) focusTabStop();
    refocus.current = false;
  });
  // Measured after each render, never back to 3 columns while open: the text itself (its widest line), with 1px of room on
  // each side. Both are read as drawn, so the opening animation scales them alike. No layout (jsdom): no `Range` box.
  useIsomorphicLayoutEffect(() => {
    const panel = ref.current!;
    if (columns !== 3) return;
    const text = document.createRange();
    const spills = Array.from(panel.querySelectorAll<HTMLElement>('[data-value]')).some((cell) => {
      text.selectNodeContents(cell.firstElementChild!);
      return (text.getBoundingClientRect?.().width ?? 0) > Math.max(cell.getBoundingClientRect().width - 2, 0);
    });
    if (spills) {
      refocus.current = panel.contains(document.activeElement);
      setTight(true);
    }
  });

  const valueOf = (target: EventTarget) => {
    const cell = (target as HTMLElement).closest<HTMLElement>('[data-value]');
    return cell ? Number(cell.dataset.value) : null;
  };
  const choose = (value: number | null, click: ChoiceClick | null) => {
    if (value !== null && !disabled && !find(value)?.unavailable) onChoose(value, click);
  };
  const handleKeyDown = (event: KeyboardEvent) => {
    const from = valueOf(event.target);
    if (from === null || disabled || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      // Not the repeat of the key that opened the panel, still held down.
      if (!event.repeat) choose(from, null);
    } else if (isGridNavigationKey(event.key)) {
      event.preventDefault();
      setMoved(onMove(from, items.findIndex((item) => item?.value === from), event.key, isRtl(), columns));
    }
  };

  const rows = Array.from({ length: items.length / columns }, (_, r) => items.slice(r * columns, (r + 1) * columns));
  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- a composite: the focus is on its cells
    <div
      ref={ref}
      role="grid"
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      className="absolute inset-0 flex flex-col motion-safe:animate-rop-overlay-in"
      onKeyDown={handleKeyDown}
      onClick={(event) => choose(valueOf(event.target), event)}
      onFocus={(event) => setMoved(valueOf(event.target))}
      onBlur={(event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMoved(null);
      }}
    >
      {rows.map((row, r) => (
        <div key={r} role="row" className="flex min-h-0 flex-1">
          {row.map((item, c) => {
            const isCurrent = item?.value === current;
            return item ? (
              <div
                key={c}
                role="gridcell"
                data-value={item.value}
                data-rop-name={item.value === tabStop ? fieldName : undefined}
                aria-label={item.name}
                aria-selected={isCurrent}
                aria-disabled={item.unavailable || undefined}
                tabIndex={disabled ? undefined : item.value === tabStop ? 0 : -1}
                className={cn('flex min-w-0 flex-1 items-center justify-center', classes.cell, item.unavailable ? 'cursor-not-allowed' : classes.available)}
              >
                <span
                  aria-hidden={item.name ? true : undefined}
                  className={cn(
                    classes.face,
                    'h-auto max-h-full min-h-11 max-w-[calc(100%-2px)] text-center',
                    item.small ? 'w-22 text-rop-caption @max-[17rem]:text-[0.5625rem]' : 'w-18',
                    isCurrent ? classes.current : item.unavailable ? classes.unavailable : classes.underPointer,
                  )}
                >
                  {item.text}
                </span>
              </div>
            ) : (
              <div key={c} role="gridcell" className="flex-1" />
            );
          })}
        </div>
      ))}
    </div>
  );
}
