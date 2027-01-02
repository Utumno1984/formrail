import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from 'react';
import { SCROLL_EDGES_BOX, SCROLL_EDGES_LIST, useScrollEdges } from '../internal/scroll-edges';
import { cn } from '../utils/cn';
import { useObjectPageContext } from './ObjectPageContext';
import {
  anchorBarBelowHeaderClass,
  anchorBarClass,
  anchorBarFirstClass,
  anchorBarItemClass,
  anchorBarLinkActiveClass,
  anchorBarLinkClass,
  anchorBarLinkIdleClass,
  anchorBarListClass,
  SECTION_GAP_PX,
} from './object-page-styles';
import { useScrollSpy } from './use-scroll-spy';

interface ObjectPageAnchorBarProps {
  label: string;
  barRef: RefObject<HTMLElement | null>;
  /** Height pinned at the top of the scroller, this bar included (see `usePinnedArea`). */
  pinnedHeight: RefObject<number>;
  /** Rendered right after the header, not first in the scroller. */
  belowHeader: boolean;
}

/**
 * The Anchor Bar: a sticky `<nav>` with one link per section (`href="#id"`, so open-in-new-tab and
 * copy-link keep working). A plain click scrolls the page's own scroller instead of the document,
 * leaves the URL alone and moves the focus to the section's title. Created by `ObjectPage`, which
 * hands it to the header to render right after itself.
 */
export function ObjectPageAnchorBar({ label, barRef, pinnedHeight, belowHeader }: ObjectPageAnchorBarProps) {
  const page = useObjectPageContext('ObjectPageAnchorBar');
  const scrollerRef = page?.scrollerRef;
  const sections = page?.sections ?? [];
  const getSection = page?.getSection;
  const listRef = useRef<HTMLUListElement | null>(null);
  const noScroller = useRef<HTMLElement | null>(null);
  const ids = sections.map((s) => s.id);
  const getElement = useCallback((id: string) => getSection?.(id)?.element, [getSection]);
  const { activeId, pin } = useScrollSpy({ scrollerRef: scrollerRef ?? noScroller, barRef, pinnedHeight, ids, getElement });

  // Keeps the active link centered in the (horizontally scrolling) list. Scrolls the list itself, never
  // `scrollIntoView`, which would also move the vertical scroller.
  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeId) return;
    const links = Array.from(list.querySelectorAll('a'));
    const link = links.find((a) => a.dataset.sectionId === activeId);
    // A link the keyboard is on keeps its place: the section can change without a key press (late content, a scroll that settles).
    if (!link || links.some((a) => a !== link && a.matches(':focus-visible'))) return;
    const listBox = list.getBoundingClientRect();
    const linkBox = link.getBoundingClientRect();
    // Always centers, even when the link is already visible: the native focus scroll of a click centers
    // the link while it still has the idle weight (the active style then widens it), and a scroll that
    // only acts on an off-screen link would leave that position or its own depending on which links
    // were active on the way. Centering with the final geometry makes the position a function of the
    // active link alone. The browser clamps at both ends of the list.
    list.scrollLeft += (linkBox.left + linkBox.right) / 2 - (listBox.left + listBox.right) / 2;
  }, [activeId]);

  const edges = useScrollEdges(listRef);

  const navigate = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    // Modified clicks keep their default (new tab, copy link...); the href is real.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const scroller = scrollerRef?.current;
    const target = getSection?.(id);
    if (!scroller || !target) return;
    event.preventDefault();
    // Where the scroller has to be for the section to sit just below the pinned area (SECTION_GAP_PX of room for
    // the title's focus indicator), clamped to what the browser can do: it cannot go past the end.
    const landing = () => {
      const wanted = target.element.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - pinnedHeight.current - SECTION_GAP_PX;
      return Math.min(Math.max(0, wanted), Math.max(0, scroller.scrollHeight - scroller.clientHeight));
    };
    const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scrollTo = (top: number) => {
      if (typeof scroller.scrollTo === 'function') scroller.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
      else scroller.scrollTop = top;
    };
    const top = landing();
    pin(id, top, { landing, scrollTo });
    scrollTo(top);
    target.focusTitle();
  };

  return (
    <nav ref={barRef} aria-label={label} data-object-page-anchor-bar="" className={cn(anchorBarClass, belowHeader ? anchorBarBelowHeaderClass : anchorBarFirstClass)}>
      <div className={SCROLL_EDGES_BOX}>
        <ul ref={listRef} className={cn(anchorBarListClass, SCROLL_EDGES_LIST)}>
          {sections.map(({ id, title }) => {
            const active = id === activeId;
            return (
              <li key={id} className={anchorBarItemClass}>
                <a
                  href={'#' + id}
                  data-section-id={id}
                  aria-current={active ? 'location' : undefined}
                  className={cn(anchorBarLinkClass, active ? anchorBarLinkActiveClass : anchorBarLinkIdleClass)}
                  // From the keyboard only: clear of the indicators at the edges. A press must not move the link under the pointer.
                  onFocus={({ currentTarget: link }) => {
                    if (link.matches(':focus-visible')) link.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
                  }}
                  onClick={(event) => navigate(event, id)}
                >
                  {title}
                </a>
              </li>
            );
          })}
        </ul>
        {edges}
      </div>
    </nav>
  );
}
