import { createContext, forwardRef, useContext, useMemo, type HTMLAttributes, type ReactNode } from 'react';
import { hasContent } from '../internal/react-nodes';
import { cn } from '../utils/cn';
import { DETAILS, ITEM_CLASS, LIST, SUMMARY_ITEM, TERM } from './description-list-styles';

export type DescriptionListLayout = 'auto' | 'inline' | 'stacked';
export type DescriptionListItemVariant = 'default' | 'summary';

const DEFAULT_EMPTY_LABEL = 'Not specified';
const DEFAULT_EMPTY_PLACEHOLDER = '—';

interface DescriptionListContextValue {
  layout: DescriptionListLayout;
  emptyLabel: string;
  emptyPlaceholder: ReactNode;
}

const DescriptionListContext = /* @__PURE__ */ createContext<DescriptionListContextValue | null>(null);

export interface DescriptionListProps extends HTMLAttributes<HTMLDListElement> {
  /**
   * `inline`: value to the side of the label, in one shared column. `stacked`: value under the
   * label. `auto`: decided by a CSS container query on the content width of the `<dl>`
   * itself (so a `className`/`style` that changes its width is taken into account; padding would
   * too, but see the note on padding below),
   * not of the window: inline from `--container-rop-description-list` (24rem) up (a container
   * exactly at the threshold is inline; the query is a plain `min-width`, so there is no flicker
   * around it). Below it each item decides for itself: the value sits at the end of the label's
   * row when both fit on one line, otherwise it goes under the label, start-aligned, with the whole
   * width available. No JavaScript measures anything and there is no transition: the switch is
   * instantaneous.
   *
   * Below the threshold a value is as wide as its content, so a block that fills its parent elsewhere
   * (`Card`, `MessageStrip`) shrinks to its text. One with no width of its own (a chart or a custom bar
   * with `width: 100%`) would shrink to nothing, and text in a box with a percentage width would break into
   * pieces, because the percentage is of its own content: give it a `min-width`, or use `layout="stacked"`.
   * `ProgressBar`, `Skeleton` and a horizontal `Divider` are handled, also inside a wrapper (not one sized by
   * its content, `fit-content`): without a
   * width they fill the rest of the row (or a row of their own when less than 4rem are left), with one they
   * keep it, at the end of the row. A percentage, a `maxWidth`, a width set with a class and a wrapper with
   * a width of its own keep their size too, but still ask for at least 4rem, and when they have to go under
   * the label they sit at the end there as well, while text under a label is at the start. An inline box
   * (`inline-block`, `inline-flex`: a `circle` skeleton with a percentage, a `StatusBadge` around a skeleton)
   * sits at the start of the room beside the label, not at its end, and so does a
   * percentage, a `maxWidth` or a width set with a class on a skeleton or a bar inside a wrapper that has no width of its own. Give that
   * skeleton a width in pixels. A nested
   * list always goes under its label at full width. All of this needs CSS `:has()` (Chrome 105,
   * Firefox 121, Safari 15.4): on an older browser a bar, a skeleton or a divider shrinks to nothing
   * below the threshold.
   *
   * The threshold is a Tailwind theme token, but a container query condition cannot use `var()`:
   * Tailwind writes its value into the compiled CSS. Change it by redefining
   * `--container-rop-description-list` in the `@theme` of your own Tailwind build (the `theme.css`
   * mode); overriding the variable at runtime, or on top of the precompiled `styles.css`, has no
   * effect. Use `layout="inline"` / `"stacked"` to decide yourself.
   *
   * This is the only control over the columns: do not pass `grid-cols-*` classes to the list or to
   * an item (a variant-qualified rule of the component, e.g. the `auto` inline one, would still win
   * from the threshold up). Inline mode needs CSS subgrid (Chrome 117, Firefox 71, Safari 16); on an
   * older browser the value stays under its label.
   */
  layout?: DescriptionListLayout;
  /** Visually hidden text read in place of an empty value. */
  emptyLabel?: string;
  /** Visible stand-in for an empty value (hidden from assistive technology). */
  emptyPlaceholder?: ReactNode;
}

/**
 * Read-only key/value pairs: a semantic `<dl>` of `DescriptionListItem`s. `className`, `style` and
 * `ref` go to the `<dl>`, which is also the size container `auto` measures.
 *
 * Sizing: the list fills the width of its parent. A container-query element has no intrinsic
 * width, so give a shrink-to-fit parent (auto-width table cell, `inline-block`,
 * `width: fit-content`) a real width; without one the list falls back to a minimum of 8rem.
 * Below 8rem of available width it overflows rather than shrinks. Like every box of the
 * library it is `content-box` (no box-sizing reset): put padding on a parent, not on the list
 * (`width: 100%` plus padding would stick out of the parent). Empty values (`null`, `undefined`, `false`, `''`, an empty fragment or array) show a
 * placeholder; `0` and `NaN` are values.
 */
export const DescriptionList = /* @__PURE__ */ forwardRef<HTMLDListElement, DescriptionListProps>(
  function DescriptionList(
    {
      layout = 'auto',
      emptyLabel = DEFAULT_EMPTY_LABEL,
      emptyPlaceholder = DEFAULT_EMPTY_PLACEHOLDER,
      className,
      ...rest
    },
    ref,
  ) {
    const context = useMemo(() => ({ layout, emptyLabel, emptyPlaceholder }), [layout, emptyLabel, emptyPlaceholder]);
    return (
      <DescriptionListContext.Provider value={context}>
        <dl {...rest} ref={ref} className={cn(LIST, className)} />
      </DescriptionListContext.Provider>
    );
  },
);

export interface DescriptionListItemProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** The term (`<dt>`). A string or a node (e.g. with an icon). */
  label: ReactNode;
  /** The value (`<dd>`): any node. Empty values render the list's placeholder. */
  children?: ReactNode;
  /** Overrides the list's `emptyLabel` for this item. */
  emptyLabel?: string;
  /**
   * `summary`: a row of totals, emphasised (semibold, tabular figures) with one separator above
   * the first item of each consecutive run of summaries (none if it is the first item of the list).
   * Same value column as the other items. The separator keys on the previous sibling: a hand-written
   * non-item element between an item and a summary removes it, and a `hidden` normal item inside a
   * run of summaries adds one. To drop the separator of one item use the important modifier
   * (`className="border-0! pt-0!"`): the rule is a sibling-dependent variant, which a plain
   * `border-0` does not beat. An unknown value acts as `default`.
   * @default 'default'
   */
  variant?: DescriptionListItemVariant;
}

/** One term/value pair. Must be a child of `DescriptionList` (throws in development otherwise). */
export const DescriptionListItem = /* @__PURE__ */ forwardRef<HTMLDivElement, DescriptionListItemProps>(
  function DescriptionListItem({ label, children, emptyLabel, variant, className, ...rest }, ref) {
    const context = useContext(DescriptionListContext);
    if (process.env.NODE_ENV !== 'production' && !context) {
      throw new Error('[formrail] <DescriptionListItem> must be rendered inside a <DescriptionList>.');
    }
    const filled = hasContent(children);
    const summary = variant === 'summary';
    return (
      <div
        {...rest}
        ref={ref}
        {...(summary ? { 'data-rop-summary': '' } : null)}
        className={cn(ITEM_CLASS[context?.layout ?? 'auto'], summary && SUMMARY_ITEM, className)}
      >
        <dt className={TERM}>{label}</dt>
        <dd className={DETAILS}>
          {filled ? (
            children
          ) : (
            <>
              <span aria-hidden="true">{context?.emptyPlaceholder ?? DEFAULT_EMPTY_PLACEHOLDER}</span>
              <span className="sr-only">{emptyLabel ?? context?.emptyLabel ?? DEFAULT_EMPTY_LABEL}</span>
            </>
          )}
        </dd>
      </div>
    );
  },
);
