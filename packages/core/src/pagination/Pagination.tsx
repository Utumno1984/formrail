import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { Button } from '../button/Button';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { getPaginationForms, getPaginationRange, paginationSlotDigits, toInt, type PaginationFormSlot } from './pagination-range';

export interface PaginationLabels {
  /** Accessible name of the `<nav>`. Default `Pagination`. */
  navigation?: string;
  /** Name of the previous button. Default `Previous page`. */
  previous?: string;
  /** Name of the next button. Default `Next page`. */
  next?: string;
  /** Name of a page button (localization hook). Default `Page ${page}`. */
  page?: (page: number) => string;
}

export interface PaginationProps extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'onChange'> {
  /** Current page, 1-based (controlled). Out of range or invalid values are clamped for display only. */
  page: number;
  /**
   * Total number of pages. `0`, negative or invalid count as a single page.
   *
   * `null` means the total is unknown (a server that pages with a cursor, or does not count its
   * rows): the control renders only Previous, the current page and Next, `hasNextPage` decides
   * whether Next is enabled, and the width stays the same for every page from 1 to 999. `null` is
   * the only "unknown" value: `undefined` or `NaN` still count as a single page.
   */
  pageCount: number | null;
  /**
   * Whether a page after the current one exists. Read only when `pageCount` is `null`; ignored
   * with a numeric `pageCount`, where Next is enabled before the last page.
   * @default false
   */
  hasNextPage?: boolean;
  /**
   * Called ONLY by a user gesture, with the requested page. Changing `page` or `pageCount` from
   * outside never calls it, not even to "fix" an out-of-range `page`.
   */
  onPageChange?: (page: number) => void;
  /**
   * Pages shown on each side of the current one.
   * @default 1
   */
  siblingCount?: number;
  /**
   * Pages always shown at each end.
   * @default 1
   */
  boundaryCount?: number;
  /**
   * Disables every button (e.g. while loading) without changing the size.
   * @default false
   */
  disabled?: boolean;
  /** Texts for localization. */
  labels?: PaginationLabels;
}

/**
 * @internal Props of {@link Pagination} that only the List Report's pagination row passes. Not part of
 * `PaginationProps`; destructured like every prop, they never reach the DOM. Without them the control is the one of
 * before.
 */
export interface PaginationInternalProps {
  /**
   * A second, narrower form chosen by the CSS of the host (a container query): its `siblingCount`, and the classes
   * that hide (`display: none`, so out of the accessibility tree too) the slots of one form in the other. Both forms
   * are in the markup, so a server rendering is the one the client keeps.
   */
  narrowForm?: { siblingCount: number; wideOnlyClassName: string; narrowOnlyClassName: string };
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx, #549). */
export const DEFAULT_LABELS = {
  navigation: 'Pagination',
  previous: 'Previous page',
  next: 'Next page',
  page: (page: number) => `Page ${page}`,
};

// Inline arrows (decorative: the buttons are named by aria-label). Drawn pointing to the inline
// end/start; in RTL they are mirrored so "previous" still points towards the previous page.
// The direction comes from the computed style (a `rtl:` variant would emit a global `[dir=rtl]`
// selector from the library stylesheet, which the governance test forbids).
function Arrow({ direction, rtl }: { direction: 'previous' | 'next'; rtl: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('size-4 shrink-0', rtl && '[transform:scaleX(-1)]')}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={direction === 'next' ? 'm6 3 5 5-5 5' : 'M10 3 5 8l5 5'} />
    </svg>
  );
}

// SSR: useLayoutEffect warns on the server (React 18).
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** Displayed: in the document and laid out (`display: none`, on the element or an ancestor, gives no client rect). */
const isRendered = (el: Element) => el.isConnected && el.getClientRects().length > 0;

// Tight horizontal padding (px-0.5) keeps nine slots of a 3-digit control inside 375px.
// `min-h-8`: the arrow buttons (an svg, no text line box) are as tall as the numeric ones, 32px.
const BUTTON_CLASS = 'min-h-8 px-0.5 font-[500] [font-variant-numeric:tabular-nums]';

/**
 * Standalone, controlled pagination. The number of slots (numbers + ellipses) is constant for every
 * `page`, and each numeric slot has the width of the widest page number (tabular digits), so the
 * control never changes width while paging. When the button that has the focus is disabled or
 * removed by the page change (e.g. "Next" on the last page), the focus moves to the current page.
 * With `pageCount={null}` (unknown total) the control is compact: Previous, the current page and
 * Next, enabled by `hasNextPage`.
 */
export const Pagination = /* @__PURE__ */ forwardRef<HTMLElement, PaginationProps>(function Pagination(props, ref) {
  const {
    page: pageProp,
    pageCount: pageCountProp,
    hasNextPage = false,
    onPageChange,
    siblingCount: siblingProp,
    boundaryCount: boundaryProp,
    disabled = false,
    labels,
    className,
    onFocus,
    onBlur,
    'aria-label': ariaLabel,
    style,
    narrowForm,
    ...rest
  } = props as PaginationProps & PaginationInternalProps;

  // `?? default` per key: an explicit `undefined` behaves like an absent key (never an unnamed control).
  const text = {
    navigation: labels?.navigation ?? DEFAULT_LABELS.navigation,
    previous: labels?.previous ?? DEFAULT_LABELS.previous,
    next: labels?.next ?? DEFAULT_LABELS.next,
    page: labels?.page ?? DEFAULT_LABELS.page,
  };
  // `null` (and only `null`) is an unknown total: no upper bound for the page, no last page to show.
  const pageCount = pageCountProp === null ? null : Math.max(1, toInt(pageCountProp, 1, 0));
  const pageInt = toInt(pageProp, 1, 1);
  const page = pageCount === null ? pageInt : Math.min(pageInt, pageCount);
  const siblingCount = toInt(siblingProp, 1, 0);
  const boundaryCount = toInt(boundaryProp, 1, 0);
  const narrowSiblingCount = narrowForm ? toInt(narrowForm.siblingCount, 0, 0) : null;
  const slots = useMemo<PaginationFormSlot[]>(() => {
    if (pageCount === null) return [{ item: page }];
    const input = { page, pageCount, siblingCount, boundaryCount };
    if (narrowSiblingCount === null) return getPaginationRange(input).map((item) => ({ item }));
    return getPaginationForms(input, narrowSiblingCount);
  }, [page, pageCount, siblingCount, boundaryCount, narrowSiblingCount]);
  // The class of a slot that only one form has: hidden in the other.
  const formClass = (only: PaginationFormSlot['only']) =>
    only === 'wide' ? narrowForm?.wideOnlyClassName : only === 'narrow' ? narrowForm?.narrowOnlyClassName : undefined;

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && page !== pageProp) {
      console.error(
        `[formrail] <Pagination page={${String(pageProp)}}> is outside 1..${pageCount ?? '(unknown total)'}: showing page ${page}. onPageChange is not called to correct it.`,
      );
    }
  }, [page, pageProp, pageCount]);

  const navRef = useRef<HTMLElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, navRef), [ref]);
  const [rtl, setRtl] = useState(false);
  useIsomorphicLayoutEffect(() => {
    const node = navRef.current;
    if (node) setRtl(getComputedStyle(node).direction === 'rtl');
  });

  // --- focus never lost -------------------------------------------------------------------------
  const currentRef = useRef<HTMLButtonElement | null>(null);
  const lastFocused = useRef<HTMLElement | null>(null);

  const handleFocus = (event: FocusEvent<HTMLElement>) => {
    lastFocused.current = event.target as HTMLElement;
    onFocus?.(event);
  };
  // With the narrow form, the host's container query hides the slots of the wide form only (`display: none`) with
  // no render, so the layout effect below never sees it: the browser's focus fixup moves the focus to body and
  // reports only a blur with no related target. The next frame puts the focus on the current page, as React Aria's
  // FocusScope restores the focus when the focused element goes away.
  const fixupFrame = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (fixupFrame.current !== null) cancelAnimationFrame(fixupFrame.current);
    },
    [],
  );

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    // A blur to nothing from a slot that is no longer displayed: the fixup, not the user (a click outside leaves the
    // slot displayed; a move to another element has a related target).
    const hiddenByHost = narrowForm !== undefined && event.relatedTarget === null && !isRendered(target);
    // Otherwise the user left the control (or the focus was moved on): nothing to restore. A button disabled
    // or removed by a re-render is handled by the layout effect below, which runs before any focus-loss event
    // the browser may report for it. A hidden slot stays the last focused one, so a page change rendered before
    // the next frame (which removes it) restores the focus at once.
    lastFocused.current = hiddenByHost ? target : null;
    if (hiddenByHost) {
      if (fixupFrame.current !== null) cancelAnimationFrame(fixupFrame.current);
      fixupFrame.current = requestAnimationFrame(() => {
        fixupFrame.current = null;
        const active = document.activeElement;
        const current = currentRef.current;
        // Only if the focus is still on nothing: the user may have put it somewhere since. The current page is not
        // displayed either when the whole row is hidden: then there is nothing to restore.
        if ((active === null || active === document.body) && current && isRendered(current)) {
          current.focus({ preventScroll: true });
        }
        // Not restored: the hidden slot is no longer a focus to keep (no later render may pull the focus back).
        if (lastFocused.current === target) lastFocused.current = null;
      });
    }
    onBlur?.(event);
  };

  // The focused button was lost while the whole control is disabled (e.g. `disabled` while a page
  // loads): there is nowhere to move the focus yet, so the restore waits until the control is enabled.
  const restorePending = useRef(false);

  useIsomorphicLayoutEffect(() => {
    const active = document.activeElement;
    const onNothing = active === null || active === document.body;
    const current = currentRef.current;

    if (restorePending.current) {
      if (!onNothing) {
        restorePending.current = false; // the focus is somewhere real: nothing to restore
      } else if (current && !current.disabled) {
        restorePending.current = false;
        current.focus();
      }
      return;
    }

    const el = lastFocused.current;
    if (!el) return;
    const lost = !el.isConnected || (el as HTMLButtonElement).disabled;
    if (lost && (onNothing || active === el)) {
      if (current && !current.disabled) {
        current.focus();
      } else {
        lastFocused.current = null;
        restorePending.current = true;
      }
    }
  });

  // --- rendering --------------------------------------------------------------------------------
  const digits = paginationSlotDigits(page, pageCount);
  // Every slot is at least as wide as the widest page number, so 9 -> 10 -> 100 never moves anything.
  // Border-box: the digits (tabular, so `ch` is exact for every digit) + the px-0.5 padding + the 1px
  // borders and 1px of slack for sub-pixel text advances (a font may lay out "1200" a hair wider than 4ch), and never under 2rem (touch target >= 32px).
  // Set inline (not as a utility) so it holds whatever box-sizing the host app uses, and the
  // library stylesheet never declares a global-looking `box-sizing` rule.
  const slotStyle = {
    boxSizing: 'border-box' as const,
    minWidth: `max(2rem, calc(${digits}ch + 0.25rem + 3px))`,
  };

  // Previous/Next are disabled at the ends and the numbers are within range: no clamping needed.
  const go = (target: number) => {
    if (target !== page) onPageChange?.(target);
  };

  const nodes: ReactNode[] = slots.map(({ item, only }) => {
    if (typeof item !== 'number') {
      return (
        <li key={item} aria-hidden="true" className={cn('list-none', formClass(only))}>
          <span
            style={slotStyle}
            className="inline-flex min-h-5 items-center justify-center border border-transparent px-0.5 py-[5px] leading-5 text-rop-label font-[500] text-rop-text-muted [font-variant-numeric:tabular-nums]"
          >
            …
          </span>
        </li>
      );
    }
    const current = item === page;
    return (
      // Unknown total: one slot that follows the page, so it stays the same DOM node while paging.
      <li key={pageCount === null ? 'current' : `p${item}`} className={cn('list-none', formClass(only))}>
        <Button
          ref={current ? (currentRef as never) : undefined}
          size="sm"
          variant={current ? 'primary' : 'ghost'}
          disabled={disabled}
          aria-label={text.page(item)}
          aria-current={current ? 'page' : undefined}
          style={slotStyle}
          className={BUTTON_CLASS}
          onClick={() => go(item)}
        >
          {String(item)}
        </Button>
      </li>
    );
  });

  return (
    <nav
      {...rest}
      ref={mergedRef}
      aria-label={ariaLabel ?? text.navigation}
      style={style}
      className={cn('inline-block max-w-full font-rop-sans', className)}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <ul className="m-0 flex flex-wrap items-center gap-0.5 p-0">
        <li className="list-none">
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled || page <= 1}
            aria-label={text.previous}
            style={slotStyle}
            className={BUTTON_CLASS}
            onClick={() => go(page - 1)}
          >
            <Arrow direction="previous" rtl={rtl} />
          </Button>
        </li>
        {nodes}
        <li className="list-none">
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled || (pageCount === null ? !hasNextPage : page >= pageCount)}
            aria-label={text.next}
            style={slotStyle}
            className={BUTTON_CLASS}
            onClick={() => go(page + 1)}
          >
            <Arrow direction="next" rtl={rtl} />
          </Button>
        </li>
      </ul>
    </nav>
  );
});
