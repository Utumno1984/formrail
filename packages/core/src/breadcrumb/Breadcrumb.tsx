import { Slot } from '@radix-ui/react-slot';
import {
  Children,
  cloneElement,
  createContext,
  Fragment,
  forwardRef,
  isValidElement,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type HTMLAttributes,
  type LiHTMLAttributes,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { OVERFLOW_INDEX, OVERFLOW_MORE, useMeasuredOverflow } from '../internal/measured-overflow';
import { textOf } from '../internal/react-nodes';
import { Menu, MenuContent, MenuItem, MenuLinkItem, MenuTrigger } from '../menu/Menu';
import { TruncatedText } from '../truncated-text/TruncatedText';
import { cn } from '../utils/cn';
import { FOCUS_FILL_LINK } from '../internal/focus-ring';

export type BreadcrumbSeparator = 'chevron' | 'slash';

const SeparatorContext = /* @__PURE__ */ createContext<BreadcrumbSeparator>('chevron');

/** Where an item is rendered. `closeMenu`: in the menu of the items that do not fit. `shortened`: on a line with that menu. */
interface Place {
  shortened?: boolean;
  closeMenu?: () => void;
}

const ON_LINE: Place = {};
const PlaceContext = /* @__PURE__ */ createContext<Place>(ON_LINE);

export interface BreadcrumbLabels {
  /** Accessible name of the "…" button, which opens the menu of the items that do not fit, and title of the panel the menu is on a phone. Default `Show hidden path items`. */
  more?: string;
  /** Name of the button that closes that panel. Default `Close`. */
  close?: string;
}

/** @internal Not public API: exported only for the test of the documented defaults (label-defaults.test.tsx). */
export const DEFAULT_LABELS = { more: 'Show hidden path items', close: 'Close' };

export interface BreadcrumbProps extends HTMLAttributes<HTMLElement> {
  /** Decorative separator between items (the chevron is mirrored in RTL). */
  separator?: BreadcrumbSeparator;
  /** Accessible name of the navigation landmark (pass your own for another language). */
  'aria-label'?: string;
  /** Texts for localization. */
  labels?: BreadcrumbLabels;
}

/** The items, with the ones inside fragments. */
function itemsOf(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((child) =>
    isValidElement<{ children?: ReactNode }>(child) && child.type === Fragment
      ? itemsOf(child.props.children).map((item) => (isValidElement(item) ? cloneElement(item, { key: `${child.key}${item.key}` }) : item))
      : [child],
  );
}

/** The shortest path that is shortened: the first item, at least one that goes, the parent and the current page. */
const SHORTEST = 4;

/**
 * Navigation landmark with an ordered list of `BreadcrumbItem`. The accessible name defaults to
 * "Breadcrumb" (pass your own `aria-label` for another language). The list never wraps: when four or more items do not
 * fit their container, the ones between the first and the parent of the current page go into the menu of a "…" button,
 * then the parent too. What still does not fit is cut with an ellipsis, the current item last.
 */
export const Breadcrumb = /* @__PURE__ */ forwardRef<HTMLElement, BreadcrumbProps>(function Breadcrumb(
  { separator = 'chevron', className, children, labels, 'aria-label': ariaLabel = 'Breadcrumb', ...rest },
  ref,
) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const more = labels?.more ?? DEFAULT_LABELS.more;
  const items = itemsOf(children);
  const parent = items.length - 2;
  const { inMenu, measuring } = useMeasuredOverflow({
    containerRef: listRef,
    menuRef,
    count: items.length,
    order: [items.map((_, index) => index).slice(1, parent), [parent]],
    signature: JSON.stringify([separator, items.map(textOf)]),
    enabled: items.length >= SHORTEST,
  });
  const inMenuPlace = useMemo<Place>(() => ({ closeMenu: () => setOpen(false) }), []);
  const shortened = !measuring && inMenu.length > 0;
  const whole = !measuring && inMenu.length === 0;
  // The menu goes away with the items in it: it must not come back open.
  useEffect(() => {
    if (whole) setOpen(false);
  }, [whole]);

  const line = items.filter((_, index) => measuring || !inMenu.includes(index));
  if (measuring || shortened) {
    line.splice(
      1,
      0,
      <li key="rop-more" className={cn(ITEM, 'shrink-0')} {...{ [OVERFLOW_MORE]: '' }}>
        <Separator />
        {/* Not modal, as in ActionBar: the scroll lock of a modal menu changes the room of the list. */}
        <Menu modal={false} open={open} onOpenChange={setOpen}>
          <MenuTrigger aria-label={more} className={MORE}>
            …
          </MenuTrigger>
          <MenuContent ref={menuRef} presentation="auto" title={more} labels={{ close: labels?.close ?? DEFAULT_LABELS.close }} className={MENU}>
            <PlaceContext.Provider value={inMenuPlace}>
              {inMenu.map((index) => (
                <div key={index} role="none" className={MENU_ROW} {...{ [OVERFLOW_INDEX]: index }}>
                  {items[index]}
                </div>
              ))}
            </PlaceContext.Provider>
          </MenuContent>
        </Menu>
      </li>,
    );
  }

  return (
    <SeparatorContext.Provider value={separator}>
      <PlaceContext.Provider value={shortened ? SHORTENED : ON_LINE}>
        <nav
          {...rest}
          ref={ref}
          aria-label={ariaLabel}
          // Shortened, the list takes all the room there is: as wide as its content, it would never see it grow.
          className={cn('block min-w-0 max-w-full font-rop-sans text-rop-body', shortened && 'w-full', className)}
        >
          <ol ref={listRef} className="m-0 flex min-w-0 list-none flex-nowrap items-center p-0">
            {line}
          </ol>
        </nav>
      </PlaceContext.Provider>
    </SeparatorContext.Provider>
  );
});

const SHORTENED: Place = { shortened: true };
const MENU = 'max-w-[min(20rem,calc(var(--radix-dropdown-menu-content-available-width)-10px))]';
// An item that is not a link is plain text in the menu too, aligned with the links.
const MENU_ROW = '[overflow-wrap:anywhere] not-has-[[role=menuitem]]:px-3 not-has-[[role=menuitem]]:py-1.5 not-has-[[role=menuitem]]:text-rop-text-muted';

// `group/item` + `group-first/item:hidden`: no separator before the first item, whatever the
// consumer renders. Logical properties only (no left/right), so RTL needs no override.
const ITEM =
  'group/item flex min-w-0 max-w-[16rem] shrink-[10] items-center last:max-w-full last:shrink';
// A previous item with real text never shrinks below a readable stub (separator + a few letters),
// so its link keeps a box (focus indicator, hover target). Short or icon-only items stay natural: a
// fixed minimum would inflate them (`min()` cannot take `min-content`).
const MIN_STUB = '[&:not(:last-child)]:min-w-[3rem]';
const STUB_FROM = 6;
// On a shortened line only the first item and the current page are cut: first the first one, down to about six
// letters (a short one, not at all), then the current page.
const FIRST_IS_CUT = '[&:first-child:not(:last-child)]:shrink-[9999]';
const FIRST_STUB = '[&:first-child:not(:last-child)]:min-w-[10ch]';
const FIRST_WHOLE = '[&:first-child:not(:last-child)]:min-w-min';

function Separator() {
  const separator = useContext(SeparatorContext);
  return (
    <span
      aria-hidden="true"
      data-rop-breadcrumb-separator=""
      className={cn(
        'inline-flex shrink-0 select-none items-center px-1.5 text-rop-text-muted group-first/item:hidden',
        separator === 'chevron' && 'text-[1.25em] leading-none',
      )}
    >
      {/* U+203A is a mirrored character: the browser draws it pointing the other way in RTL, so no direction-dependent CSS is needed (`:dir()` is rewritten by minifiers). */}
      {separator === 'slash' ? '/' : '›'}
    </span>
  );
}

/** One entry of the list (`li`). Renders the separator before itself, except when it is the first. */
export const BreadcrumbItem = /* @__PURE__ */ forwardRef<HTMLLIElement, LiHTMLAttributes<HTMLLIElement>>(
  function BreadcrumbItem({ className, children, ...rest }, ref) {
    const { shortened, closeMenu } = useContext(PlaceContext);
    if (closeMenu) return <>{children}</>;
    const stub = textOf(children).trim().length >= STUB_FROM;
    return (
      <li
        {...rest}
        ref={ref}
        className={cn(ITEM, stub && MIN_STUB, shortened && [FIRST_IS_CUT, stub ? FIRST_STUB : FIRST_WHOLE], className)}
      >
        <Separator />
        {children}
      </li>
    );
  },
);

const LINK = /* @__PURE__ */ (() =>
  'inline-flex min-w-0 max-w-full cursor-pointer rounded-rop-sm text-rop-primary-text no-underline rop-hover:text-rop-primary-text-hover rop-hover:underline ' +
  'active:text-rop-primary-text-active active:underline ' +
  FOCUS_FILL_LINK)();

// The "…" button: a link to the eye, one text line tall, with a 44px target under a finger.
const MORE = /* @__PURE__ */ (() =>
  LINK +
  " m-0 appearance-none border-0 bg-transparent px-1 py-0 [font:inherit] pointer-coarse:relative pointer-coarse:after:absolute pointer-coarse:after:-inset-x-[11px] pointer-coarse:after:-inset-y-3 pointer-coarse:after:content-['']")();

export interface BreadcrumbLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  /**
   * Render the single child element (e.g. the `Link` of your router) instead of an `<a>`, giving it
   * the classes, `aria-*` and ref. The child must forward its ref and spread unknown props.
   */
  asChild?: boolean;
  /**
   * Classes for the link (the `<a>`, or the `asChild` element), merged with its own: a conflicting class wins. The
   * link sits in the `<li>` of its `BreadcrumbItem`, after the separator: for the room around an item, put the class
   * on the `BreadcrumbItem`. A margin here moves the link away from the separator, not the whole item.
   */
  className?: string;
}

/** Link to an ancestor. The text is truncated inside the link, so the focus indicator is never clipped. */
export const BreadcrumbLink = /* @__PURE__ */ forwardRef<HTMLAnchorElement, BreadcrumbLinkProps>(
  function BreadcrumbLink({ asChild = false, className, children, onSelect, ...rest }, ref) {
    const { closeMenu } = useContext(PlaceContext);
    if (asChild) {
      if (!isValidElement(children)) {
        throw new Error(`${process.env.NODE_ENV !== 'production' ? '[formrail] ' : ''}<BreadcrumbLink asChild> expects exactly one React element as its child.`);
      }
      const child = children as ReactElement<{ className?: string; children?: ReactNode }>;
      // In the menu of the items that do not fit: the same element, as an item of the menu.
      if (closeMenu) return <PathMenuItem {...rest} ref={ref} child={child} closeMenu={closeMenu} />;
      // The class merge is done here (Slot only concatenates): the child's own classes go last.
      const merged = cloneElement(
        child,
        { className: cn(LINK, className, child.props.className) },
        <TruncatedText>{child.props.children}</TruncatedText>,
      );
      return (
        <Slot {...rest} onSelect={onSelect} ref={ref}>
          {merged}
        </Slot>
      );
    }
    if (closeMenu) {
      return (
        <PathMenuItem {...rest} ref={ref} closeMenu={closeMenu}>
          {children}
        </PathMenuItem>
      );
    }
    return (
      <a {...rest} onSelect={onSelect} ref={ref} className={cn(LINK, className)}>
        <TruncatedText>{children}</TruncatedText>
      </a>
    );
  },
);

interface PathMenuItemProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'onSelect'> {
  closeMenu: () => void;
  /** The element of an `asChild` link. Without it, and without an `href`, the item leads nowhere, as the link does on the line. */
  child?: ReactElement;
}

/** A link of the path, in the menu of the items that do not fit. */
const PathMenuItem = /* @__PURE__ */ forwardRef<HTMLAnchorElement, PathMenuItemProps>(
  function PathMenuItem({ closeMenu, child, href, onClick, children, ...rest }, ref) {
    // A router's link cancels the click, and a menu stays open after a cancelled click.
    const onItemClick = (event: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(event);
      closeMenu();
    };
    if (!child && href !== undefined) {
      return (
        <MenuLinkItem {...rest} ref={ref} href={href} onClick={onItemClick}>
          {children}
        </MenuLinkItem>
      );
    }
    const asChild = { ...rest, ...(href === undefined ? {} : { href }), ref, asChild: true, onClick: onItemClick, className: 'text-inherit no-underline' };
    return <MenuItem {...(asChild as object)}>{child ?? <span>{children}</span>}</MenuItem>;
  },
);

/** The current page: non-interactive text with `aria-current="page"`, no `href`, not a tab stop. */
export const BreadcrumbPage = /* @__PURE__ */ forwardRef<HTMLElement, HTMLAttributes<HTMLElement>>(
  function BreadcrumbPage({ className, children, ...rest }, ref) {
    return (
      <TruncatedText {...rest} ref={ref} aria-current="page" className={cn('text-rop-text', className)}>
        {children}
      </TruncatedText>
    );
  },
);
