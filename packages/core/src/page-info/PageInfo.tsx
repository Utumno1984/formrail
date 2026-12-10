import { forwardRef, useEffect, useMemo, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode } from 'react';
import { CapIconSlot } from '../internal/CapIconSlot';
import { FOCUS_RING_INSET_OVER_CHILD } from '../internal/focus-ring';
import { hasContent } from '../internal/react-nodes';
import { getNumberFormat } from '../list-report/number-format';
import { useOverflowEdges, type OverflowEdgesSink } from '../list-report/use-overflow-edges';
import { cn } from '../utils/cn';
import * as styles from './page-info-styles';

type PageInfoVariant = 'flat' | 'cards';

export interface PageInfoItem {
  /** Stable identity of the item: its DOM node is kept while the id stays. Unique within the list. */
  id: string;
  /**
   * The label, read before the value: text, or phrasing content (a `span`, a `strong`, an `abbr`). In the flat row a
   * plain `div` or `p` (no class, no style) is laid out as inline text too, so it reads as one label. The library sets
   * no specificity on it: a `display` from your own CSS replaces it, but not one in the `base` or `components` layer of
   * your own Tailwind build. Text next to the block (`text<div>other</div>`) is read and copied attached (`textother`):
   * put the whole label inside the block, or use a `span`. Any other block content (a block with a class or a style,
   * two blocks, a heading, a list) splits the flat line: give it as phrasing content instead.
   */
  label: ReactNode;
  /**
   * The value. A number is formatted with `Intl.NumberFormat` in `locale`; a string or a node is shown as is. An
   * absent value shows a dash, read as `labels.empty`: `null` and `undefined`, and any value that would render nothing
   * (an empty or blank string, a boolean, an empty fragment). Presentation only: the value itself is never changed. A
   * value never breaks inside a number: in a card it stays on one line and the card grows to it.
   */
  value?: ReactNode;
  /** A decorative icon before the label (hidden from assistive technology), sized by the small icon step. */
  icon?: ReactNode;
}

export interface PageInfoLabels {
  /** Accessible name of the list when `label` is not given. Default `Summary`. */
  list?: string;
  /** Text read in place of an absent value (shown as a dash). Default `Not available`. */
  empty?: string;
}

export interface PageInfoProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /**
   * The items, in order. An empty list renders nothing. The `label` of an item is text or phrasing content (a plain `div`
   * or `p`, with no class and no style, around the whole label reads as inline text in the flat row); other block
   * content splits the flat line.
   */
  items: readonly PageInfoItem[];
  /**
   * `flat`: one line of running text that wraps. `cards`: small read-only cards (label above, value larger); below
   * 40rem of its own width they stay on one line and scroll sideways, with a shade on each clipped side.
   * @default 'flat'
   */
  variant?: PageInfoVariant;
  /**
   * Accessible name of the list.
   * @default `labels.list`
   */
  label?: string;
  /** Texts for localization. */
  labels?: PageInfoLabels;
  /** Locale of the number values (`Intl.NumberFormat`). Without one, the runtime default. */
  locale?: string | readonly string[];
}

/** How far one arrow key scrolls the cards, in px (the native step of a scroll container). */
const ARROW_STEP = 40;

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx). */
export const DEFAULT_LABELS = { list: 'Summary', empty: 'Not available' } as const;

/**
 * A row of key figures for the `info` slot of `PageLayout`: a list (`ul`) of label and value items, as a line of text
 * (`flat`) or as read-only stat cards (`cards`). Nothing is interactive. The values never take the size of a title nor
 * the primary colour. A changed value keeps its node; a changed `variant` keeps every node.
 *
 * When to use `flat` or `cards`: `flat` for a few short figures that support the title (a count, a total, a last
 * update), read as one line of text; `cards` when the figures are what the user came to read, so each one gets its own
 * small card and a larger value. Neither replaces filters or tabs: nothing in the row is interactive.
 *
 * The cards scroller is a named, focusable region only while it scrolls sideways: arrow keys and touch scroll it. In
 * the cards mode the root is a size container (`container-type: inline-size`): give a shrink-to-fit parent a width.
 */
export const PageInfo = /* @__PURE__ */ forwardRef<HTMLDivElement, PageInfoProps>(function PageInfo(
  { variant = 'flat', ...props },
  ref,
) {
  return !props.items || props.items.length === 0 ? null : <PageInfoRow {...props} variant={variant} ref={ref} />;
});

const PageInfoRow = /* @__PURE__ */ forwardRef<HTMLDivElement, PageInfoProps>(function PageInfoRow(
  { items, variant, label, labels, locale, className, ...rest },
  ref,
) {
  const cards = variant === 'cards';
  const name = label ?? labels?.list ?? DEFAULT_LABELS.list;
  const empty = labels?.empty ?? DEFAULT_LABELS.empty;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  // The edge engine of the List Report: it writes `data-rop-overflow-start/end` on the scroller (the shades follow in
  // CSS) and gives a geometry only while the content overflows, which is all this row needs to know.
  const sinkRef = useRef<OverflowEdgesSink>({ setGeometry: (geometry) => setScrolls(geometry !== null) });
  useOverflowEdges(scrollerRef, sinkRef);
  // The focus hold: `focus` while the scroller has the focus. A region that stops scrolling while it has the focus (its
  // container grew past 40rem, or the variant changed to `flat`) stays a focusable region until it loses the focus:
  // dropping its `tabIndex` then would send the focus to the body of the document. `window`: the hold is kept only
  // because the window lost the focus (see `onBlur`), and waits for the window to get it back.
  const [hold, setHold] = useState<false | 'focus' | 'window'>(false);
  const scrolling = cards && scrolls;
  const region = scrolling || hold !== false;
  // While the window is in the background the browser sends the scroller no event when a script moves the focus away
  // (`focus()` on another control, a call that drops the focus): the hold is checked again when the window gets the
  // focus back, and ends unless the scroller is still the active element. One listener, removed as soon as the hold
  // stops waiting for the window, and on unmount.
  const waitsForWindow = hold === 'window';
  useEffect(() => {
    const scroller = scrollerRef.current;
    const win = scroller?.ownerDocument.defaultView;
    if (!waitsForWindow || !win) return;
    const onWindowFocus = () => setHold(win.document.activeElement === scroller ? 'focus' : false);
    win.addEventListener('focus', onWindowFocus);
    return () => win.removeEventListener('focus', onWindowFocus);
  }, [waitsForWindow]);
  // The arrow keys scroll the region in script, the same in every engine and for a scripted key press (which the
  // browser never scrolls for). Left and right are physical, as the native ones, in both directions.
  const onScrollerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!scrolling || event.altKey || event.ctrlKey || event.metaKey) return;
    const delta = event.key === 'ArrowRight' ? ARROW_STEP : event.key === 'ArrowLeft' ? -ARROW_STEP : 0;
    if (delta === 0) return;
    event.preventDefault();
    event.currentTarget.scrollLeft += delta;
  };

  const ids = items.map((item) => item.id).join('\u0000');
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const seen = new Set<string>();
    for (const id of ids.split('\u0000')) {
      if (seen.has(id)) console.warn(`[formrail] <PageInfo> duplicate item id "${id}": ids must be unique within the list.`);
      seen.add(id);
    }
  }, [ids]);
  const keys = useMemo(() => {
    const count = new Map<string, number>();
    return ids.split('\u0000').map((id) => {
      const n = count.get(id) ?? 0;
      count.set(id, n + 1);
      return n === 0 ? id : `${id}\u0000${n}`;
    });
  }, [ids]);

  return (
    <div
      {...rest}
      ref={ref}
      className={cn(styles.rootClass, cards && styles.rootCardsClass, cards && FOCUS_RING_INSET_OVER_CHILD, className)}
    >
      <div
        ref={scrollerRef}
        role={region ? 'region' : undefined}
        aria-label={region ? name : undefined}
        // A region that scrolls must be reachable from the keyboard: the arrow keys scroll it.
        tabIndex={region ? 0 : undefined}
        onKeyDown={onScrollerKeyDown}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setHold('focus');
        }}
        onBlur={(event) => {
          // The window losing the focus (another app, the browser's own UI, a parent frame) takes the focus off the
          // scroller but leaves it the active element of its document, and the browser gives it the focus back with
          // the window:
          // the hold stays, or a region that stopped scrolling meanwhile would have dropped its `tabIndex` and the
          // focus would come back to the body. It then waits for the window (see `waitsForWindow`). Any other loss of
          // focus (Tab, a click, a script call while the window has the focus) moves the active element away, and
          // ends the hold.
          if (event.target !== event.currentTarget) return;
          const doc = event.currentTarget.ownerDocument;
          setHold(!doc.hasFocus() && doc.activeElement === event.currentTarget ? 'window' : false);
        }}
        // Its focus line is drawn by the root (FOCUS_RING_INSET_OVER_CHILD), 2px inside this box, in its 4px padding:
        // clear of the cards and of the shades, and painted above them.
        data-rop-focus-child=""
        className={cards ? styles.scrollerCardsClass : styles.scrollerFlatClass}
      >
        <ul aria-label={name} className={cards ? styles.listCardsClass : styles.listFlatClass}>
          {items.map((item, index) => {
            const value = typeof item.value === 'number' ? getNumberFormat(locale).format(item.value) : item.value;
            return (
              <li key={keys[index]} className={cards ? styles.itemCardsClass : styles.itemFlatClass}>
                {index > 0 && !cards ? (
                  <span aria-hidden="true" className={styles.separatorClass}>
                    ·
                  </span>
                ) : null}
                {hasContent(item.icon) ? (
                  <CapIconSlot aria-hidden="true" className={cn(styles.iconClass, !cards && styles.iconFlatClass)}>
                    {item.icon}
                  </CapIconSlot>
                ) : null}
                <span className={cards ? styles.labelCardsClass : styles.labelFlatClass}>{item.label}</span>{' '}
                <span data-rop-page-info-value="" className={cards ? styles.valueCardsClass : styles.valueFlatClass}>
                  {hasContent(value) ? (
                    value
                  ) : (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{empty}</span>
                    </>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
      {cards ? <span aria-hidden="true" data-rop-page-info-edge="start" className={styles.shadeStartClass} /> : null}
      {cards ? <span aria-hidden="true" data-rop-page-info-edge="end" className={styles.shadeEndClass} /> : null}
    </div>
  );
});
