import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { contentBox } from '../internal/content-box';
import { handleNavigationClick, hasNavigableHref } from '../internal/navigation';
import { backIcon } from '../internal/icons';
import { hasContent } from '../internal/react-nodes';
import { Text } from '../typography/Text';
import { Title } from '../typography/Title';
import { cn } from '../utils/cn';
import { composeRefs } from '../utils/compose-refs';
import { useObjectPageContext } from './ObjectPageContext';
import {
  headerActionsClass,
  headerBackClass,
  headerClass,
  headerFirstLevelClass,
  headerIdentityClass,
  headerLeadClass,
  headerStatusClass,
  headerSubtitleClass,
  headerTitleClass,
  headerTitleFocusClass,
  headerTitleRowClass,
  headerTopClass,
  SUBTITLE_ATTR,
} from './object-page-styles';

/** The way back of an `ObjectPageHeader`. */
export interface ObjectPageHeaderBack {
  /** The accessible name of the arrow: where it leads ("Back to orders"), in the language of the app. */
  label: string;
  /** Where the arrow leads. With it the arrow is a link, without it (or empty) a button. */
  href?: string | undefined;
  /**
   * Called once on a plain click or Enter, for the app's own router (the browser's navigation is cancelled). A click with a
   * modifier or the middle button on a link belongs to the browser. With unsaved changes, call the guard of
   * `useDirtyGuard` here: `onNavigate: () => guard(leave)`.
   */
  onNavigate?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
}

export type ObjectPageHeaderProps = Omit<HTMLAttributes<HTMLDivElement>, 'title' | 'children'> & {
  /** Identity of the object. Wraps when long; cut by an ellipsis only in the one-row header of a scrolled, low page. */
  title: ReactNode;
  /** Secondary line under the title (an id, a date, a customer). Wraps when long, never truncated. */
  subtitle?: ReactNode;
  /** Next to the title (a status badge, say). Out of sight, still read aloud, in the one-row header of a phone, unless focused or with a menu, a list or a calendar open. */
  status?: ReactNode;
  /**
   * The way back to where the page was opened from (a list): an arrow before the title, at every width, always in view
   * while the header is pinned. It takes no room among the `actions`. Below 640px a long title of text, with or without
   * icons in the line of the text, wraps under it; a title with any other element in it (a link, a block) stays beside it on
   * every line, and may take one line more. An `svg` or an `img` that a reset turns into a block is drawn over the arrow: set
   * it back in the line. Give it from the first render: when it comes or goes the title is mounted again.
   */
  back?: ObjectPageHeaderBack | undefined;
  /**
   * Buttons for the object: Edit and the other actions on it. The way back goes in `back`. The actions that close the work on it
   * (Approve and Reject, Save and Cancel, Submit) go in `ObjectPageFooter`. Below 640px they are at the end of the title row when the title and the status fit on one
   * line beside them and the subtitle on two or three, fewer the wider the row (one with an element in it: when none
   * of its lines wraps there), otherwise under the title, where they fill the row. A label that grows ("Save", then
   * "Saving changes...") or an action that comes or goes can move them under the title, and the content down: give a
   * label room for its longest text, and keep an action that is not available for now in its place, disabled. An
   * icon-only action is not widened: one with an `aria-label` or `aria-labelledby` and nothing in it but an `<svg>` or
   * an `<img>`. An icon in another element, or beside a counter or a visually hidden text, is widened as a text is; a
   * bare text beside an icon in an action with an `aria-label` is not seen: put it in an element. In the one-row
   * header they are in a line that scrolls sideways and cuts what leaves it: a menu opened from here must be rendered
   * in a portal, as `Menu` does.
   *
   * More than two or three actions: give them as data to `ObjectPageActions`. The ones that do not fit go into a "⋯" menu, and
   * nothing scrolls sideways.
   */
  actions?: ReactNode;
  /** Texts for assistive technology. `scrollToTop`: the control behind the title of the one-row header (default, also when empty: "Scroll to top"). */
  labels?: { scrollToTop?: string | undefined } | undefined;
};

// SSR: useLayoutEffect warns on the server (React 18).
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/**
 * Identity of the object (title, subtitle, status) and its actions. The title, the status and the actions stay pinned
 * at the top of the page while the content scrolls; the subtitle scrolls away. Where that would take too much of the page
 * (a long title or many actions on a phone, 400% zoom) the header becomes one row once the title has scrolled away: the
 * title is cut by an ellipsis, with its whole text still read by assistive technology, and the actions are in a line
 * that scrolls sideways. On a phone the status leaves its room to the title there: only assistive technology reads it,
 * until the page is back at the top, the focus is in it or a popup opened from it (a menu, a `Select`, a calendar) is open.
 * In that row a click on the title, or the "Scroll to top" control behind it, goes to the top of the page and gives the
 * title the focus. Must be a direct child of
 * `ObjectPage` (a fragment is fine): wrapped in another element, it scrolls away with it.
 */
export const ObjectPageHeader = /* @__PURE__ */ forwardRef<HTMLDivElement, ObjectPageHeaderProps>(function ObjectPageHeader(
  { title, subtitle, status, back, actions, labels, className, ...rest },
  ref,
) {
  const page = useObjectPageContext('ObjectPageHeader');
  const registerHeaderTitle = page?.registerHeaderTitle;
  const titleRef = useCallback((node: HTMLHeadingElement | null) => registerHeaderTitle?.(node), [registerHeaderTitle]);
  const id = useId();
  const level = page?.headingLevel ?? 1;
  const elementRef = useRef<HTMLDivElement | null>(null);
  const mergedRef = useMemo(() => composeRefs(ref, elementRef), [ref]);
  const registerHeader = page?.registerHeader;
  const withSubtitle = hasContent(subtitle);
  const withActions = hasContent(actions);
  // Before paint, so the first frame is already pinned; again when a part comes or goes.
  useIsomorphicLayoutEffect(
    () => (elementRef.current ? registerHeader?.(id, elementRef.current) : undefined),
    [id, registerHeader, withSubtitle, withActions],
  );
  const heading = (
    <Title ref={titleRef} level={level} tabIndex={-1} className={cn(headerTitleClass, headerTitleFocusClass)}>
      {title}
    </Title>
  );
  const native = hasNavigableHref(back?.href);
  // One element for both: the attributes tell the link from the button.
  const Back = (native ? 'a' : 'button') as 'a';
  const scrollToTop = () => {
    // The focus first: the control goes away with the condensed row. At once, not smoothly: the content is kept in place
    // while the header changes form, and a smooth scroll can stop before the top.
    elementRef.current?.querySelector<HTMLElement>(`h${level}`)?.focus({ preventScroll: true });
    elementRef.current?.parentElement?.scrollTo({ top: 0, behavior: 'instant' });
  };
  const header = (
    <div {...rest} ref={mergedRef} className={cn(headerClass, level === 1 && headerFirstLevelClass, className)}>
      <div className={headerIdentityClass}>
        {/* Its height counts the room it leaves to the actions on the line under it. */}
        <div className={headerTitleRowClass} style={{ boxSizing: 'border-box' }}>
          {back ? (
            <div className={headerLeadClass} style={contentBox}>
              <Back
                {...(native ? { href: back.href } : ({ type: 'button' } as object))}
                aria-label={back.label}
                className={headerBackClass}
                onClick={(event) => handleNavigationClick(event, back.onNavigate, { native })}
              >
                {backIcon}
              </Back>
              {heading}
            </div>
          ) : (
            heading
          )}
          {/* The stylesheet shows it, in the condensed row only. */}
          <button
            type="button"
            aria-label={labels?.scrollToTop || 'Scroll to top'}
            className={headerTopClass}
            style={{ display: 'none' }}
            onClick={scrollToTop}
          />
          {hasContent(status) ? <div className={headerStatusClass}>{status}</div> : null}
        </div>
        {withSubtitle ? <Text {...{ [SUBTITLE_ATTR]: '' }} className={headerSubtitleClass}>{subtitle}</Text> : null}
      </div>
      {withActions ? <div className={headerActionsClass} style={contentBox}>{actions}</div> : null}
    </div>
  );
  // The bar comes from the page (importing it here would add its code to every use of the header).
  return (
    <>
      {header}
      {page?.headerId === id ? page.anchorBar : null}
    </>
  );
});
