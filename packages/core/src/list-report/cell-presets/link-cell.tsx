import { Fragment, isValidElement, type ReactNode } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { FOCUS_RING_INSET } from '../../internal/focus-ring';
import { hasContent } from '../../internal/react-nodes';
import { TruncatedText } from '../../truncated-text/TruncatedText';
import { isAbsent } from './absent';
import { EmptyValue } from './EmptyValue';
import { shownText } from './shown-text';
import type { CellPresetBase } from './types';
import { warnOnce } from './warn-once';

/** What `render` of `linkCell` receives: everything the link needs, `target` and `rel` only when it is external. */
export interface LinkCellRenderProps {
  /** The address, already checked. */
  href: string;
  /** The look of the link: add your own classes to it, do not replace it. */
  className: string;
  /** The text, with the hidden "opens in a new tab" of an external link. */
  children: ReactNode;
  /** `'_blank'` for an external link. */
  target?: '_blank';
  /** `'noopener noreferrer'` for an external link. */
  rel?: string;
}

export interface LinkCellOptions<Row> extends CellPresetBase {
  /** The text of the link. Pass the same function to the column's `accessor`, so that it sorts by the text. */
  value: (row: Row) => string | number | null | undefined;
  /** The address of a row. Without one (`null`, `undefined`, a blank string) the text is plain. */
  href: (row: Row) => string | null | undefined;
  /**
   * Opens in a new tab, with `rel="noopener noreferrer"` and `labels.newTab` in the accessible name.
   * @default false
   */
  external?: boolean | ((row: Row) => boolean);
  /**
   * The link component of your router: return one element that takes these props. It must spread its props and
   * forward its `ref` onto the `<a>`, or a cut text has no tooltip. Without it the cell renders an `<a>` with the same props.
   */
  render?: (props: LinkCellRenderProps) => ReactNode;
  /** `newTab`: read after the text of an external link, in brackets; `opens in a new tab` when not given or blank. */
  labels?: { newTab?: string };
}

// Full literals (Tailwind scan). 2px of padding above and below a 20px line: a 24px target inside the row (WCAG 2.5.8).
// One step darker than the other links: on a selected row under the pointer `primary` is at 4.04:1, below AA.
// `relative`: the hidden "new tab" text stays inside the box, and does not widen the scroll area of the table. In a table
// the line of the keyboard focus is the cell's (FOCUS_RING_CELL_LINK, already on it), which removes this one; without
// corners of its own, because the ones a focused box takes would cut the ends of the underline.
const LINK = /* @__PURE__ */ (() =>
  'relative inline-block rounded-none min-w-6 max-w-full py-0.5 align-top text-rop-primary-text-hover underline underline-offset-2 ' +
  'rop-hover:text-rop-primary-text-active active:text-rop-primary-text-active ' +
  FOCUS_RING_INSET)();

/**
 * Whether an address runs a script or carries a document of its own. The scheme is the one the URL parser of the
 * platform reads: any case, without leading spaces and control characters, nor the tabs and line breaks inside it.
 */
export function isUnsafeHref(href: string): boolean {
  let scheme: string;
  try {
    scheme = new URL(href, 'https://localhost').protocol;
  } catch {
    // An address the parser refuses (`http://[`, `javascript://[/`): its scheme is read from the text, cleaned as the parser does.
    // eslint-disable-next-line no-control-regex -- the characters the parser drops
    scheme = href.replace(/^[\u0000-\u0020]+|[\t\n\r]/g, '').toLowerCase();
  }
  return /^(javascript|data|vbscript):/.test(scheme);
}

/**
 * The `cell` of a link column: an underlined link, truncated with the full text in a tooltip (hover, or keyboard focus
 * on the link) when it does not fit. `null`, `undefined` and `''` show `EmptyValue`, with an `href` too: a link needs a
 * text. A value that is not a string or a number shows as it is, and one with nothing to show (spaces only, `NaN`,
 * `[]`) shows `EmptyValue`; both warn once in development.
 *
 * A `javascript:`, `data:` or `vbscript:` address is never rendered: its text is plain, with a warning in
 * development. Every other address is passed on unchanged: relative, `#...`, `//host`, `mailto:`, `tel:`, the scheme of
 * an app.
 *
 * The options are read when `linkCell` is called, and table rows are memoized: a new `href` or `render` reaches the
 * cells only through a new `columns` array, built with it as a `useMemo` dependency. The column keeps `accessor`
 * (sort and search).
 */
export function linkCell<Row>(options: LinkCellOptions<Row>): (row: Row) => ReactNode {
  const { value, href, external = false, render, labels, empty } = options;
  const warn = warnOnce('linkCell');
  let newTab = 'opens in a new tab';
  if (labels?.newTab !== undefined) {
    if (typeof labels.newTab === 'string' && labels.newTab.trim()) newTab = labels.newTab;
    else warn(`a \`labels.newTab\` that is blank or not a text is replaced by "${newTab}".`);
  }

  /** The address to link to, `undefined` when the text stays plain. */
  const addressOf = (row: Row): string | undefined => {
    const address: unknown = href(row);
    if (isAbsent(address)) return undefined;
    if (typeof address !== 'string') {
      warn(`href() returned a value of type ${typeof address}, not a string: the text is not a link.`);
      return undefined;
    }
    if (!address.trim()) return undefined;
    if (isUnsafeHref(address)) {
      warn('href() returned a `javascript:`, `data:` or `vbscript:` address: the text is not a link.');
      return undefined;
    }
    return address;
  };

  return (row) => {
    const raw: unknown = value(row);
    if (isAbsent(raw) || raw === '') return <EmptyValue label={empty} />;
    const text = shownText(raw);
    if (!text || (typeof raw !== 'string' && typeof raw !== 'number')) {
      warn(`value() returned a value of type ${typeof raw}${text ? `, not a string or a number: shown as it is (${text})` : ' with nothing to show: the dash is shown'}.`);
      if (!text) return <EmptyValue label={empty} />;
    }
    const address = addressOf(row);
    if (address === undefined) return <TruncatedText>{text}</TruncatedText>;

    const inNewTab = typeof external === 'function' ? external(row) : external;
    const props: LinkCellRenderProps = {
      href: address,
      className: LINK,
      children: inNewTab ? (
        <>
          {text} <span className="sr-only">({newTab})</span>
        </>
      ) : (
        text
      ),
      ...(inNewTab && { target: '_blank' as const, rel: 'noopener noreferrer' }),
    };
    // The link itself is the truncated element (not a text inside it): one element, one tab stop, and the keyboard focus
    // on it opens the tooltip. `as` lists only the elements that suit a text; any tag or slot works.
    if (!render) return <TruncatedText as={'a' as 'span'} tooltipContent={text} {...props} />;
    const link = render(props);
    if (isValidElement(link) && link.type !== Fragment) {
      return (
        <TruncatedText as={Slot as unknown as 'span'} tooltipContent={text} className={LINK}>
          {link}
        </TruncatedText>
      );
    }
    if (hasContent(link)) return link;
    warn('render() returned nothing: the text is not a link.');
    return <TruncatedText>{text}</TruncatedText>;
  };
}
