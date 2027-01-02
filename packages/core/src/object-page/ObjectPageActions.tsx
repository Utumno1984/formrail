import { useCallback, useEffect, useLayoutEffect, useRef, type ComponentType } from 'react';
import { ActionBar, type ActionBarAction, type ActionBarInternalProps, type ActionBarProps } from '../action-bar/ActionBar';
import { LEAST_ROOM, type OverflowMeasure } from '../internal/measured-overflow';
import { actionsBarClass, headerShareClass } from './object-page-styles';

const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

export interface ObjectPageActionsLabels {
  /** Title of the menu, and the start of the name of the button that opens it. Default `More actions`. */
  more?: string;
  /** Name of that button, given how many actions are in the menu. It starts with `more` when only that is given. Default `More actions, ${count}`. */
  moreCount?: (count: number) => string;
  /** Name of the button that closes the panel the menu is on a phone. Default `Close`. */
  close?: string;
}

export interface ObjectPageActionsProps {
  /**
   * The actions of the page, as data (see `ActionBar`). The `primary` one is always in view, last; with none, the one with
   * the highest `priority` that is not destructive. The array may be a new one at every render. With none, nothing is rendered.
   */
  items: readonly ActionBarAction[];
  /** Accessible name of the toolbar. */
  'aria-label'?: string;
  /** Texts for localization. */
  labels?: ObjectPageActionsLabels;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx). */
export const DEFAULT_LABELS = { more: 'More actions', moreCount: (count: number, more = 'More actions') => `${more}, ${count}`, close: 'Close' };

const Bar = ActionBar as ComponentType<ActionBarProps & ActionBarInternalProps>;

/** Written on the header: how wide the actions would be with none behind "⋯". Read by the styles alone, for the place of the actions. */
export const ALL_ACTIONS_VAR = '--rop-object-page-actions-all';
/** The same for the ones in view: how wide they are on one line, when no label wraps. */
export const LINE_VAR = '--rop-object-page-actions-line';

/** Room to spare, in px, for an action to come back: more than a scrollbar that comes takes away from the share. */
const SLACK = 8;

// The breakpoint of the header: from there on the actions are beside the title.
const presentation = () => (window.matchMedia?.('(width < 40rem)').matches ? 'sheet' : 'menu');

/**
 * The actions of an `ObjectPageHeader`, given to its `actions`: the ones that do not fit in their share of the header go
 * into a "⋯" menu, the least important first, and come back when there is room. Destructive actions are in the menu, last.
 * The main action never leaves the header, and a single action has no menu.
 *
 * Only the width of the header counts, never the title nor the scroll: the same actions are in view in the header and in its
 * one-row form. On a phone the menu is a panel at the bottom of the screen. A `role="toolbar"`: one Tab stop, then the arrow keys.
 *
 * On a server only the main action and "⋯" are rendered: the others that fit appear when the page is hydrated.
 */
export function ObjectPageActions({ items, 'aria-label': name = 'Page actions', labels }: ObjectPageActionsProps) {
  const probe = useRef<HTMLElement | null>(null);
  /** What the header is told: how wide all the actions are on one line, and the ones in view, and the least room these can do with. */
  const told = useRef<Record<string, string>>({});
  // Kept for a header that is hidden and shown again (Activity), which measures nothing when its width is the same.
  const tell = () => Object.entries(told.current).forEach(([name, value]) => probe.current?.parentElement?.style.setProperty(name, value));
  // The bar is as wide as its content, and the header cannot be observed itself: its height answers to what is in it. An
  // empty element of the header is as wide as the share of the actions, whatever is in them. It is there as long as the bar is.
  const roomOf = useCallback((bar: HTMLElement) => {
    const header = bar.closest('.rop-op-header');
    probe.current?.remove();
    probe.current = null;
    if (header) {
      const share = document.createElement('div');
      share.className = headerShareClass;
      share.ariaHidden = 'true';
      probe.current = header.appendChild(share);
      tell();
    } else if (process.env.NODE_ENV !== 'production') {
      console.warn('[formrail] <ObjectPageActions> is made for the `actions` of an <ObjectPageHeader>. Elsewhere use <ActionBar>.');
    }
    return probe.current;
  }, []);
  const onMeasure = useCallback(({ widths, gap }: OverflowMeasure, least: number, line: number) => {
    told.current = { [ALL_ACTIONS_VAR]: `${widths.reduce((sum, width) => sum + width + gap, -gap)}px`, [LEAST_ROOM]: `${least}px`, [LINE_VAR]: `${line}px` };
    tell();
  }, []);
  const empty = items.length === 0;
  useIsomorphicLayoutEffect(
    () => () => {
      for (const name of [ALL_ACTIONS_VAR, LEAST_ROOM, LINE_VAR]) probe.current?.parentElement?.style.removeProperty(name);
      probe.current?.remove();
      probe.current = null;
    },
    [empty],
  );
  const more = labels?.more ?? DEFAULT_LABELS.more;
  return (
    <Bar
      aria-label={name}
      actions={items}
      labels={{ more, close: labels?.close ?? DEFAULT_LABELS.close }}
      moreName={labels?.moreCount ?? ((count) => DEFAULT_LABELS.moreCount(count, more))}
      pinned
      roomOf={roomOf}
      slack={SLACK}
      onMeasure={onMeasure}
      presentation={presentation}
      className={actionsBarClass}
    />
  );
}
