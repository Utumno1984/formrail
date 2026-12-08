import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { hasContent } from '../internal/react-nodes';
import { cn } from '../utils/cn';
import { actionsClass, bodyClass, rootClass, slotClass, titleAreaClass, titleClass, titleRowClass } from './page-layout-styles';

export interface PageLayoutProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  /** A line above the title row, inside the title area. */
  breadcrumbs?: ReactNode;
  /** The title area. */
  title?: ReactNode;
  /** At the inline end of the title row (below the title under 640px of viewport width). */
  actions?: ReactNode;
  /** The info row, under the title area. */
  info?: ReactNode;
  /** The filters row, always on a row of its own (never next to the actions). */
  filters?: ReactNode;
  /** After the body. */
  footer?: ReactNode;
  /** The body: it takes the remaining height. */
  children?: ReactNode;
}

/**
 * A page skeleton: a flex column with a fixed row order (breadcrumbs, title and actions, info, filters,
 * body, footer) and empty slots. A slot that is not given, or whose content renders nothing, takes no space
 * and leaves no gap. With a parent that has a height only the body shrinks and scrolls; without one the
 * layout takes its content height and the page scrolls. No padding, no frame and no landmark: every row is
 * a `div`. The rows clip nothing, so a focus indicator or a menu of a slot is never cut. No state.
 *
 * Limit: the title row is not laid out only when `title` and `actions` are both empty values. If both are given
 * and both components render nothing, the row stays with no height and its gap remains (the same holds for the
 * title area when only `breadcrumbs` is given and renders nothing). The `:empty` rule does not hide a wrapper
 * whose component renders only whitespace text (it is not empty for CSS). The body row is always rendered.
 */
export const PageLayout = /* @__PURE__ */ forwardRef<HTMLDivElement, PageLayoutProps>(function PageLayout(
  { breadcrumbs, title, actions, info, filters, footer, children, className, ...rest },
  ref,
) {
  const hasTitleRow = hasContent(title) || hasContent(actions);
  const hasTitleArea = hasTitleRow || hasContent(breadcrumbs);
  return (
    <div {...rest} ref={ref} className={cn(rootClass, className)}>
      {hasTitleArea ? (
        <div className={titleAreaClass}>
          {hasContent(breadcrumbs) ? <div className={slotClass}>{breadcrumbs}</div> : null}
          {hasTitleRow ? (
            <div className={titleRowClass}>
              {hasContent(title) ? <div className={titleClass}>{title}</div> : null}
              {hasContent(actions) ? <div className={actionsClass}>{actions}</div> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {hasContent(info) ? <div className={slotClass}>{info}</div> : null}
      {hasContent(filters) ? <div className={slotClass}>{filters}</div> : null}
      <div className={bodyClass}>{children}</div>
      {hasContent(footer) ? <div className={slotClass}>{footer}</div> : null}
    </div>
  );
});
