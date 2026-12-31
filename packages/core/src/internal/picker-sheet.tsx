// Internal: the surface of the picking controls (Combobox, Select, MultiSelect, DatePicker) on a phone (#802). A bottom
// `Sheet` with a title, a search that stays in place, one part that scrolls and an optional footer. Focus trap and
// return, Escape, page scroll lock, close button and safe area are the Sheet's.
import { useLayoutEffect, useRef, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { FieldContext } from '../field/FieldContext';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '../sheet/Sheet';
import { cn } from '../utils/cn';

// No padding on the panel: its sizes below are then the same whether the page resets the box model or not. The room for
// the safe area at the bottom is an element of its own, after the last part.
// When the parts do not fit (a long title, large text, a phone on its side with the keyboard up), the panel scrolls too:
// nothing is out of reach. When they fit it has nothing to scroll, and only the list does.
const PANEL = 'overflow-x-hidden overflow-y-auto supports-[overscroll-behavior:contain]:overscroll-contain pb-0';
const SAFE_AREA = 'h-[env(safe-area-inset-bottom)] shrink-0';
// With a search the panel takes what is visible, less the safe area and 8px above it: a list that gets shorter as the
// user types, or as the keyboard comes, moves neither the top nor the search.
const PANEL_FULL = 'h-[calc(var(--rop-vv-h)-env(safe-area-inset-top)-0.5rem)] max-h-none';
const PANEL_CONTENT = 'max-h-[calc(var(--rop-vv-h)*0.85)]';
// The search closes the header: one line, below it.
const HEADER_WITH_SEARCH = 'border-b-0 pb-0';
// In a panel that scrolls the title goes up and the search stays, less some of the room above it.
const SEARCH_ROW = 'sticky -top-2 z-rop-sticky flex shrink-0 flex-col border-b border-rop-border bg-rop-surface px-6 py-3';
// The least height of the list: one row of 44px below its padding where the visible height is small (a phone on its side,
// the keyboard), one and a half elsewhere, so the cut row says that there is more. It is the `height` of a flex item that
// is not a scroller: the item gets no shorter than that, nor than its content when there is less of it (a `min-height`
// would stretch a short list), and `content` keeps it from being the starting size.
const LIST_ROOM = 'flex h-[clamp(44px+0.5rem,var(--rop-vv-h)*0.5-132px,66px+0.5rem)] flex-[1_1_content] flex-col';
// 12px, and the 12px of a row: the texts of the rows start where the title does. A drag that starts on a list with
// nothing more to scroll goes on to the panel, which keeps it from the page. (`!`: over the value of the Sheet's body,
// whose class has another condition.)
const LIST = 'flex-auto px-3 py-2 supports-[overscroll-behavior:auto]:overscroll-auto!';

export interface PickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shown, and the accessible name of the panel: the label of the field. */
  title: ReactNode;
  /** The search field. With it the panel has a fixed height; without it, the height of its content. */
  search?: ReactNode;
  footer?: ReactNode;
  /** The part that scrolls. */
  children?: ReactNode;
  /** Name of the close button; `Close: <title>` by default. */
  closeLabel?: string;
  /** What takes the focus when the opening did not go through `openInGesture`. Default: the first thing that can, the search. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /**
   * The field, for the focus at the close when what had it at the opening cannot take it, or nothing had it (an opening
   * from code). It is not asked first: an opening by the user goes through `openInGesture`, which gives the field the
   * focus to come back to.
   */
  returnFocusRef?: RefObject<HTMLElement | null>;
}

/** What React draws nothing for is no part at all: `footer={cond && <Button />}` leaves no empty bar. */
const isShown = (node: ReactNode) => node !== undefined && node !== null && typeof node !== 'boolean' && node !== '';

/**
 * The panel is a child of the Field for React, wherever its nodes are: without this the Field, and a form around it,
 * would take a focus in the panel as theirs. Not `stopPropagation()`: it stops the native event too, before it reaches
 * the document, where the focus trap listens.
 */
function keepFromField(event: FocusEvent) {
  event.isPropagationStopped = () => true;
}

/**
 * Opens and moves the focus within the event of the user: iOS shows its keyboard only for a focus given there. For a
 * `click` or a `keydown` handler, never an effect or a render.
 *
 * `field` is what was pressed, and gets the focus back at the close. It takes it before the opening, because it may not
 * have it: WebKit sends the click of a label before its focus, and Safari gives none to a button. What has it then is
 * whatever focusable box is around, a `<main tabindex="-1">` or the Dialog the field is in, and the focus would go back
 * there. On a field that has the focus this does nothing, and sends no event.
 */
export function openInGesture(open: () => void, target: RefObject<HTMLElement | null>, field: RefObject<HTMLElement | null>): void {
  field.current?.focus({ preventScroll: true });
  flushSync(open);
  target.current?.focus({ preventScroll: true });
}

/** Around an element that had to be moved into view. */
const REVEAL_GAP = 8;

/**
 * Keeps the element with the focus in view: the focus trap moves the focus with no scroll, and a panel that changes
 * height moves what is in it. Only the scrollers from the element up to the panel are moved, by hand: `scrollIntoView()`
 * would move the page too. An element that is in view moves nothing.
 */
function reveal(panel: HTMLElement, el: Element | null, search: HTMLElement | null) {
  if (!el || el === panel || !panel.contains(el)) return;
  const inSearch = !!search?.contains(el);
  // The list and the footer go under the search when the panel scrolls. Not the close button, last in the DOM but on top.
  const underSearch =
    !!search && !inSearch && !el.matches('[data-rop-default-close]') && !!(search.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box === panel || /auto|scroll/.test(getComputedStyle(box).overflowY)) {
      const { top, bottom } = el.getBoundingClientRect();
      const edges = box.getBoundingClientRect();
      const bar = box === panel && underSearch ? search.getBoundingClientRect() : null;
      const above = top - Math.max(edges.top, bar?.bottom ?? edges.top);
      const below = bottom - edges.bottom;
      // Half a pixel: the edges of a scrolled box are not whole numbers.
      if (above < -0.5 || below > 0.5) {
        // The search brings the list and the footer with it, as at the opening. An element taller than its room shows
        // its start.
        if (inSearch && box === panel) box.scrollTop = box.scrollHeight;
        else box.scrollTop += above < 0 ? above - REVEAL_GAP : Math.min(below + REVEAL_GAP, top - edges.top - (bar?.height ?? 0));
      }
    }
    if (box === panel) return;
  }
}

function SearchRow({ open, row, children }: { open: boolean; row: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  // At the close the panel takes the focus from the search, so the keyboard goes down with it. In an effect of a child:
  // the panel's own effect, which runs next, makes everything in it `inert`.
  useLayoutEffect(() => {
    if (!open && row.current?.contains(document.activeElement)) {
      row.current.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    }
  }, [open, row]);
  return (
    <div ref={row} className={SEARCH_ROW}>
      {children}
    </div>
  );
}

/**
 * The last part: the room of the safe area. A panel that has to scroll starts from here: the search, the list and the
 * footer are in view, and what is above is the title. When its height changes (the keyboard, a rotation) it comes back
 * here if it was here, or if the user is typing; else it stays where the user took it, with the focus in view. Where
 * everything fits there is nothing to scroll.
 */
function PanelEnd({ search }: { search: RefObject<HTMLElement | null> }) {
  const end = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = end.current?.closest<HTMLElement>('[role="dialog"]');
    if (!panel || typeof ResizeObserver === 'undefined') return undefined;
    // The farthest scroll position at the last height; 0 before the first, so the panel starts from its end.
    let last = 0;
    const observer = new ResizeObserver(() => {
      const max = panel.scrollHeight - panel.clientHeight;
      const active = document.activeElement;
      if (panel.scrollTop >= Math.min(last, max) - 1 || search.current?.contains(active)) panel.scrollTop = max;
      last = max;
      reveal(panel, active, search.current);
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [search]);
  return <div ref={end} aria-hidden="true" className={SAFE_AREA} />;
}

export function PickerSheet({
  open,
  onOpenChange,
  title,
  search,
  footer,
  children,
  closeLabel,
  initialFocusRef,
  returnFocusRef,
}: PickerSheetProps) {
  const searchable = isShown(search);
  const searchRow = useRef<HTMLDivElement>(null);
  // Whether the focus that comes is the one of a press. Not `:focus-visible`: after a click, WebKit answers "no" for the
  // focus the trap moves with Tab.
  const pressed = useRef(false);
  return (
    // Rendered inside the Field of its control: without this the search would take the id and the state of that control.
    <FieldContext.Provider value={null}>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          data-presentation="sheet"
          aria-describedby={undefined}
          labels={{ close: closeLabel }}
          returnFocusRef={returnFocusRef}
          onFocus={(event) => {
            keepFromField(event);
            // Not for a press: the panel would move under the finger, and the row it is on would not get its click.
            if (!pressed.current) reveal(event.currentTarget, event.target, searchRow.current);
          }}
          onBlur={keepFromField}
          onMouseDownCapture={() => {
            pressed.current = true;
            // The browser moves the focus in the task of the press.
            setTimeout(() => {
              pressed.current = false;
            }, 0);
          }}
          className={cn(PANEL, searchable ? PANEL_FULL : PANEL_CONTENT)}
          onOpenAutoFocus={(event) => {
            const target = initialFocusRef?.current;
            if (!target) return;
            event.preventDefault();
            target.focus({ preventScroll: true });
          }}
        >
          <SheetHeader className={searchable ? HEADER_WITH_SEARCH : undefined}>
            <SheetTitle>{title}</SheetTitle>
          </SheetHeader>
          {searchable ? (
            <SearchRow open={open} row={searchRow}>
              {search}
            </SearchRow>
          ) : null}
          <div className={LIST_ROOM}>
            <SheetBody className={LIST}>{children}</SheetBody>
          </div>
          {isShown(footer) ? <SheetFooter>{footer}</SheetFooter> : null}
          <PanelEnd search={searchRow} />
        </SheetContent>
      </Sheet>
    </FieldContext.Provider>
  );
}
