import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { compareDocumentOrder } from '../internal/focus';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { ObjectPageAnchorBar } from './ObjectPageAnchorBar';
import {
  ObjectPageContext,
  type ObjectPageContextValue,
  type ObjectPageSectionEntry,
  type ObjectPageSectionInfo,
} from './ObjectPageContext';
import { footerSlotClass, rootClass, rootStyle, scrollerClass, scrollerFrameClass, scrollerStyle } from './object-page-styles';
import { useBottomGap } from './use-bottom-gap';
import { useFocusNotObscured } from './use-focus-not-obscured';
import { usePinnedArea } from './use-pinned-area';

export type ObjectPageProps = HTMLAttributes<HTMLDivElement> & {
  /** Level of the header's title (1-4); the sections' titles get the next one. */
  headingLevel?: 1 | 2 | 3 | 4;
  /**
   * Navigation between the sections: `anchors` shows an Anchor Bar, sticky below the pinned
   * header, once there are two or more sections; `none` shows nothing.
   */
  sectionNavigation?: 'anchors' | 'none';
  /** Texts for assistive technology. `anchorBar`: the name of the Anchor Bar's `<nav>` (default "Sections"). */
  labels?: { anchorBar?: string };
  /** An `ObjectPageHeader` (a direct child, or it cannot stay pinned) followed by the `ObjectPageSection`s (and an `ObjectPageFooter` if the page has a save-bar). */
  children?: ReactNode;
};

const sameSections = (a: readonly ObjectPageSectionInfo[], b: readonly ObjectPageSectionInfo[]): boolean =>
  a.length === b.length && a.every((s, i) => s.id === b[i]?.id && s.title === b[i]?.title);

/**
 * Root of an Object Page: fills the height of its parent and has ONE scroll container, which holds
 * the header, the Anchor Bar and the sections, in this order. The header's title, status and actions
 * and the bar stay pinned at its top (the subtitle scrolls away), as long as they take at most 40% of
 * its height that fits in the window, less the virtual keyboard. Otherwise the first of these that fits:
 * the header condensed to one row and the bar, the header alone, the condensed header alone, the bar alone.
 * On a phone (below 640px) the condensed header takes the place of any header taller than its row.
 * Below it there is a slot for the footer.
 * Sections register in a registry kept in DOM order. Without a parent height the page grows with its
 * content, the document is the single scroller and nothing is pinned.
 */
export const ObjectPage = /* @__PURE__ */ forwardRef<HTMLDivElement, ObjectPageProps>(function ObjectPage(
  { headingLevel = 1, sectionNavigation = 'anchors', labels, children, className, style, ...rest },
  ref,
) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLElement | null>(null);
  // In DOM order; the first one counts. A new object at each registration: the header's parts are measured again.
  const [headers, setHeaders] = useState<readonly { id: string; element: HTMLElement; direct: boolean }[]>([]);
  const headerTitle = useRef<HTMLElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, rootRef), [ref]);
  const [footerClaims, setFooterClaims] = useState<readonly string[]>([]);
  const [footerSlot, setFooterSlot] = useState<HTMLDivElement | null>(null);
  const entries = useRef(new Map<string, ObjectPageSectionEntry>());
  const [sections, setSections] = useState<readonly ObjectPageSectionInfo[]>([]);
  // Tab never leaves a control under the pinned area or past the bottom edge (see the scroller's class).
  useFocusNotObscured(scrollerRef);
  // The virtual keyboard covers the save bar first: the scroll margins inside the scroller count it once (#498).
  useBottomGap(scrollerRef);

  // Recomputes the list in DOM order (the order of mounting says nothing about it) and keeps the previous
  // array when nothing changed, so a re-render of the page does not ripple through the consumers.
  const sync = useCallback(() => {
    // A detached element (removed, its cleanup not run yet) has no position to compare: it is left out.
    const connected = Array.from(entries.current.values()).filter((entry) => entry.element.isConnected);
    const sorted = connected.sort((a, b) => compareDocumentOrder(a.element, b.element));
    const next = sorted.map(({ id, readTitle }) => ({ id, title: readTitle() }));
    setSections((prev) => (sameSections(prev, next) ? prev : next));
  }, []);

  const registerSection = useCallback(
    (key: string, entry: ObjectPageSectionEntry) => {
      entries.current.set(key, entry);
      sync();
    },
    [sync],
  );
  const unregisterSection = useCallback(
    (key: string) => {
      entries.current.delete(key);
      sync();
    },
    [sync],
  );

  // Moving a section (a keyed reorder) changes neither its id nor its title: only the DOM tells.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(sync);
    // Text changes too: a title rendered by a component can change without its section re-rendering.
    observer.observe(scroller, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [sync]);

  // Warned once per change of the list, not at every render.
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const seen = new Set<string>();
    for (const { id } of sections) {
      if (seen.has(id)) console.warn(`ObjectPageSection: duplicate id "${id}". Section ids must be unique within a page.`);
      seen.add(id);
    }
  }, [sections]);

  const getSection = useCallback((id: string) => {
    for (const entry of entries.current.values()) if (entry.id === id && entry.element.isConnected) return entry;
    return undefined;
  }, []);

  const claimFooter = useCallback((key: string) => {
    setFooterClaims((prev) => (prev.includes(key) ? prev : [...prev, key]));
    return () => setFooterClaims((prev) => prev.filter((k) => k !== key));
  }, []);

  const registerHeader = useCallback((id: string, element: HTMLElement) => {
    // Asked to the DOM: the scroller's own ref is set only after the effects of what is inside it.
    const direct = !!element.parentElement?.hasAttribute('data-object-page-scroller');
    if (process.env.NODE_ENV !== 'production' && !direct) {
      console.warn('ObjectPageHeader: not a direct child of ObjectPage, so it cannot stay pinned while the page scrolls. Remove the element around it.');
    }
    setHeaders((prev) => [...prev, { id, element, direct }].sort((a, b) => compareDocumentOrder(a.element, b.element)));
    return () => setHeaders((prev) => prev.filter((h) => h.id !== id));
  }, []);

  const hasBar = sectionNavigation === 'anchors' && sections.length >= 2;
  const header = headers[0];
  const pinnedHeader = header?.direct ? header : null;
  const pinnedHeight = usePinnedArea(scrollerRef, barRef, pinnedHeader?.element ?? null, header, hasBar, sections.length > 0);
  const headerId = pinnedHeader?.id;
  const barLabel = labels?.anchorBar ?? 'Sections';
  // Rendered by the header, right after itself; first in the scroller without a header (or with a wrapped one, whose
  // wrapper would hold the bar back).
  const anchorBar = useMemo(
    () => (hasBar ? <ObjectPageAnchorBar label={barLabel} barRef={barRef} pinnedHeight={pinnedHeight} belowHeader={!!headerId} /> : null),
    [hasBar, barLabel, pinnedHeight, headerId],
  );

  const registerHeaderTitle = useCallback((element: HTMLElement | null) => {
    headerTitle.current = element;
  }, []);

  // Where the focus goes when what had it disappears: the header's title, or the root made focusable
  // for the occasion (a permanent `tabindex` would make every click inside the page focus it).
  const focusFallback = useCallback(() => {
    const target = headerTitle.current?.isConnected ? headerTitle.current : rootRef.current;
    if (!target) return;
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
      // Given only for as long as it holds the focus.
      // `focusout` bubbles: only the target's own counts (the button that just lost the focus fires one too).
      const release = (event: FocusEvent) => {
        if (event.target !== target) return;
        target.removeAttribute('tabindex');
        target.removeEventListener('focusout', release);
      };
      target.addEventListener('focusout', release);
    }
    target.focus({ preventScroll: true });
  }, []);

  const context = useMemo<ObjectPageContextValue>(
    () => ({
      headingLevel,
      scrollerRef,
      footerSlot,
      sections,
      registerSection,
      unregisterSection,
      getSection,
      footerClaims,
      claimFooter,
      registerHeaderTitle,
      registerHeader,
      anchorBar,
      headerId,
      focusFallback,
    }),
    [headingLevel, footerSlot, sections, registerSection, unregisterSection, getSection, footerClaims, claimFooter, registerHeaderTitle, registerHeader, anchorBar, headerId, focusFallback],
  );

  return (
    <ObjectPageContext.Provider value={context}>
      <div {...rest} ref={mergedRef} className={cn(rootClass, className)} style={{ ...rootStyle, ...style }}>
        <div className={scrollerFrameClass}>
          {/* Focusable on purpose: a scroll area with only text in it would otherwise be out of reach of the keyboard.
              It has no role or name: it is one extra Tab stop, announced as a bare group by some screen readers. */}
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
          <div ref={scrollerRef} tabIndex={0} data-object-page-scroller="" data-rop-focus-child="" className={scrollerClass} style={scrollerStyle}>
            {headerId ? null : anchorBar}
            {children}
          </div>
        </div>
        <div ref={setFooterSlot} data-object-page-footer-slot="" className={footerSlotClass} />
      </div>
    </ObjectPageContext.Provider>
  );
});
