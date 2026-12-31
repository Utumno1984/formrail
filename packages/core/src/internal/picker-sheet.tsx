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
   * The field, for the focus at the close when it did not have it at the opening: a click on its label (WebKit sends the
   * click before the focus), a button in Safari.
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
 */
export function openInGesture(open: () => void, target: RefObject<HTMLElement | null>): void {
  flushSync(open);
  target.current?.focus({ preventScroll: true });
}

function SearchRow({ open, children }: { open: boolean; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  // At the close the panel takes the focus from the search, so the keyboard goes down with it. In an effect of a child:
  // the panel's own effect, which runs next, makes everything in it `inert`.
  useLayoutEffect(() => {
    if (!open && row.current?.contains(document.activeElement)) {
      row.current.closest<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    }
  }, [open]);
  return (
    <div ref={row} className={SEARCH_ROW}>
      {children}
    </div>
  );
}

/**
 * The last part: the room of the safe area. A panel that has to scroll starts from here, and comes back here when its
 * height changes (the keyboard, a rotation): the search, the list and the footer are in view, and what is above is the
 * title. Where everything fits there is nothing to scroll.
 */
function PanelEnd() {
  const end = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = end.current?.closest('[role="dialog"]');
    if (!panel || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      panel.scrollTop = panel.scrollHeight;
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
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
          onFocus={keepFromField}
          onBlur={keepFromField}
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
          {searchable ? <SearchRow open={open}>{search}</SearchRow> : null}
          <div className={LIST_ROOM}>
            <SheetBody className={LIST}>{children}</SheetBody>
          </div>
          {isShown(footer) ? <SheetFooter>{footer}</SheetFooter> : null}
          <PanelEnd />
        </SheetContent>
      </Sheet>
    </FieldContext.Provider>
  );
}
