// Internal: the surface of the picking controls (Combobox, Select, MultiSelect, DatePicker) on a phone (#802). A bottom
// `Sheet` with a title, a search that stays in place, one part that scrolls and an optional footer. Focus trap and
// return, Escape, page scroll lock, close button and safe area are the Sheet's.
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { FieldContext } from '../field/FieldContext';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '../sheet/Sheet';
import { cn } from '../utils/cn';

// No padding on the panel: its sizes below are then the same whether the page resets the box model or not. The room for
// the safe area at the bottom is an element of its own, after the last part.
const PANEL = 'pb-0';
const SAFE_AREA = 'h-[env(safe-area-inset-bottom)] shrink-0';
// With a search the panel takes what is visible, less the safe area and 8px above it: a list that gets shorter as the
// user types, or as the keyboard comes, moves neither the top nor the search.
const PANEL_FULL = 'h-[calc(var(--rop-vv-h)-env(safe-area-inset-top)-0.5rem)] max-h-none';
const PANEL_CONTENT = 'max-h-[calc(var(--rop-vv-h)*0.85)]';
// The search closes the header: one line, below it.
const HEADER_WITH_SEARCH = 'border-b-0 pb-0';
const SEARCH_ROW = 'flex shrink-0 flex-col border-b border-rop-border px-6 py-3';
// 12px, and the 12px of a row: the texts of the rows start where the title does.
const LIST = 'px-3 py-2';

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

export function PickerSheet({ open, onOpenChange, title, search, footer, children, closeLabel, initialFocusRef }: PickerSheetProps) {
  const searchable = search !== undefined;
  return (
    // Rendered inside the Field of its control: without this the search would take the id and the state of that control.
    <FieldContext.Provider value={null}>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          data-presentation="sheet"
          aria-describedby={undefined}
          labels={{ close: closeLabel }}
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
          <SheetBody className={LIST}>{children}</SheetBody>
          {footer !== undefined ? <SheetFooter>{footer}</SheetFooter> : null}
          <div aria-hidden="true" className={SAFE_AREA} />
        </SheetContent>
      </Sheet>
    </FieldContext.Provider>
  );
}
