// Internal: the surface of the picking controls (Combobox, Select, MultiSelect, DatePicker) on a phone (#802). A bottom
// `Sheet` with a title, a search that stays in place, one part that scrolls and an optional footer. Focus trap and
// return, Escape, page scroll lock, close button and safe area are the Sheet's.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { flushSync } from 'react-dom';
import { FieldContext } from '../field/FieldContext';
import { Sheet, SheetBody, SheetClose, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '../sheet/Sheet';
import { cn } from '../utils/cn';
import { isSecondTap, type Tap } from './double-tap';
import { TABBABLE } from './focus';
import { useKeyboardOpen } from './keyboard-open';

// No padding on the panel: its sizes below are then the same whether the page resets the box model or not. The room for
// the safe area at the bottom is an element of its own, after the last part.
// When the parts do not fit (a long title, large text, a phone on its side with the keyboard up), the panel scrolls too:
// nothing is out of reach. When they fit it has nothing to scroll, and only the list does.
// The browser does not anchor it to a row: with fewer rows after a character, that would undo the move to its end.
// On its side an iPhone would make the text of some rows larger, and not of others: not here. (The zoom of the page and the
// text size of the system still count.)
// From 560px the title, the search and the close button share one line. In px: a phone on its side has no height for two,
// and least of all with large text. There, when the keyboard leaves little, so is the room around the controls (`pad`).
const PANEL =
  'group/picker overflow-x-hidden overflow-y-auto supports-[overscroll-behavior:contain]:overscroll-contain supports-[overflow-anchor:none]:[overflow-anchor:none] pb-0 ' +
  '[-webkit-text-size-adjust:100%] supports-[text-size-adjust:100%]:[text-size-adjust:100%] ' +
  '[--rop-picker-pad:8px] min-[560px]:[--rop-picker-pad:clamp(2px,var(--rop-vv-h)_*_0.5_-_5.625rem,8px)]';
const SAFE_AREA = 'h-[env(safe-area-inset-bottom)] shrink-0';
// With a search the panel takes what is visible, less what shows of the page above it: a list that gets shorter as the user
// types, or as the keyboard comes, moves neither the top nor the search. That is 40px on a phone held upright (from
// 22.5rem of width, so 8px with large text, where every line counts), 8px elsewhere, and never less than 8px below the
// safe area. The factor makes a step of the difference: a media query does not read the text size of the page.
const PANEL_FULL =
  'h-[calc(var(--rop-vv-h)-max(var(--rop-picker-gap),env(safe-area-inset-top)+8px))] max-h-none ' +
  '[--rop-picker-gap:8px] max-[559.98px]:[--rop-picker-gap:clamp(8px,(100vw_-_22.49rem)_*_999,40px)]';
const PANEL_CONTENT = 'max-h-[calc(var(--rop-vv-h)*0.85)]';
// With forced colours the line around the panel is drawn under the parts that stay in place: they leave its pixel free.
const EDGE = 'forced-colors:[clip-path:inset(1px_1px_0_round_calc(var(--radius-rop-lg)_-_1px)_calc(var(--radius-rop-lg)_-_1px)_0_0)]';
// Around title, search and close button: no box of its own on a narrow screen, where the title scrolls away and the search
// does not.
const TOP =
  'contents min-[560px]:sticky min-[560px]:top-0 min-[560px]:z-rop-sticky min-[560px]:flex min-[560px]:shrink-0 min-[560px]:items-center min-[560px]:gap-[16px] ' +
  'min-[560px]:border-b min-[560px]:border-rop-border-subtle min-[560px]:bg-rop-surface-subtle min-[560px]:ps-[16px] min-[560px]:py-(--rop-picker-pad)';
// The room at the end is the one of the close button, which is not in the flow.
const HEADER = 'block border-rop-border-subtle bg-rop-surface-subtle ps-[16px] pe-[calc(clamp(20px,1.25rem,28px)/2+42px)] py-[4px]';
const HEADER_WITH_SEARCH = 'border-b-0 pb-0 min-[560px]:max-w-[45%] min-[560px]:flex-initial min-[560px]:p-0';
// 20px, and 32px rather than 40 with text at 200%: large text grows less, as in the non-linear scale of Android, and the
// zoom of the page still doubles it (WCAG 1.4.4). One line is 48px tall, as the close button and its room.
const TITLE =
  'line-clamp-2 text-[length:max(1rem,min(1.25rem,24px))] leading-[1.4] my-[max(0px,calc((48px-1.4em)/2))] group-data-[keyboard]/picker:line-clamp-1 group-data-[keyboard]/picker:break-all';
// On one line it ends where the room ends, not at the last whole word: at 320px "Account manager" was "Account…".
const TITLE_WITH_SEARCH = 'min-[560px]:line-clamp-1 min-[560px]:break-all min-[560px]:my-0';
// In a panel that scrolls the title goes up and the search stays, with 2px above it: at rest they are the room under the
// title. No more, or it would cover the edge of the close button. On one line the search takes what the title leaves, with
// no least width: the one a browser gives an input grows with the text, and would push the title and the button out.
const SEARCH_ROW =
  'sticky top-0 z-rop-sticky -mt-[2px] flex shrink-0 flex-col border-b border-rop-border-subtle bg-rop-surface-subtle px-[16px] pt-[2px] pb-[12px] ' +
  'min-[560px]:static min-[560px]:m-0 min-[560px]:min-w-0 min-[560px]:flex-1 min-[560px]:border-b-0 min-[560px]:p-0';
// 44px, and its icon ends at the margin of the panel.
const CLOSE =
  'absolute top-[6px] end-[calc(clamp(20px,1.25rem,28px)/2-6px)] size-[44px] pointer-coarse:size-[44px] rounded-rop-md text-rop-control-ink ' +
  '[&_svg]:size-[clamp(20px,1.25rem,28px)] pointer-coarse:[&_svg]:size-[clamp(20px,1.25rem,28px)]';
const CLOSE_WITH_SEARCH =
  'min-[560px]:static min-[560px]:order-last min-[560px]:-ms-[12px] min-[560px]:me-[calc(clamp(20px,1.25rem,28px)/2-6px)]';
// The least height of the list: one row where the visible height is small (a phone on its side, the keyboard), one and a
// half elsewhere, so the cut row says that there is more. It is the `height` of a flex item that is not a scroller: the
// item gets no shorter than that, nor than its content when there is less of it (a `min-height` would stretch a short
// list), and `content` keeps it from being the starting size. Its own stacking, for the titles of the groups.
const LIST_ROOM =
  'isolate flex flex-[1_1_content] flex-col [--rop-picker-row:calc(1.5rem_+_24px)] has-[[data-two-lines]]:[--rop-picker-row:calc(2.5rem_+_16px)] ' +
  'h-[clamp(var(--rop-picker-row),var(--rop-vv-h)*0.5-132px,var(--rop-picker-row)*1.5)]';
// A drag that starts on a list with nothing more to scroll goes on to the panel, which keeps it from the page. (`!`: over
// the value of the Sheet's body, whose class has another condition.)
// Not anchored to a row, as the panel: its padding follows what is covered (`clearCovered`), and Firefox would undo that.
const LIST = 'group/picker-list flex-auto p-0 supports-[overflow-anchor:none]:[overflow-anchor:none] supports-[overscroll-behavior:auto]:overscroll-auto!';
const FOOTER =
  'gap-[8px] border-rop-border-subtle bg-rop-surface px-[16px] pt-[12px] pb-[16px] group-data-[keyboard]/picker:py-(--rop-picker-pad)';

export interface PickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Shown, and the accessible name of the panel: the label of the field. */
  title: ReactNode;
  /** The search field. With it the panel has a fixed height; without it, the height of its content. */
  search?: ReactNode;
  footer?: ReactNode;
  /** Takes the footer away while the on-screen keyboard is up, for actions that can wait. */
  footerYields?: boolean;
  /** The part that scrolls. */
  children?: ReactNode;
  /** Name of the close button; `Close: <title>` by default. */
  closeLabel?: string;
  /** What takes the focus when the opening did not go through `openInGesture`. Default: the search, or the first thing that can. A control to type in gives the search; one to choose from gives its list, and no keyboard comes up until the search is touched. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** The list takes the focus itself: the part that scrolls is then no stop of its own for Tab. */
  listTakesFocus?: boolean;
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
 * would take a focus in the panel as theirs, and the text of the search as a change of the form. Not `stopPropagation()`:
 * it stops the native event too, before it reaches the document, where the focus trap listens.
 */
export function keepFromField(event: SyntheticEvent) {
  event.isPropagationStopped = () => true;
}

const KEPT = {
  onChange: keepFromField,
  onBeforeInput: keepFromField,
  onKeyUp: keepFromField,
  onCompositionStart: keepFromField,
  onCompositionUpdate: keepFromField,
  onCompositionEnd: keepFromField,
  onPaste: keepFromField,
  onCut: keepFromField,
  // A card around the field that is pressed as a whole is not pressed by what is in the panel.
  onPointerDown: keepFromField,
  onMouseDown: keepFromField,
  onClick: keepFromField,
};

/** A character to write: not a command, and not a space, which presses what has the focus. With AltGr both Ctrl and Alt are down. */
export const isCharacter = ({ key, ctrlKey, altKey, metaKey }: KeyboardEvent) =>
  key.length === 1 && key !== ' ' && !metaKey && ctrlKey === altKey;

/** The press that opened the last panel, then each one of the same series: a double tap, and a third. Not for a key. */
let opening: Tap | undefined;

/** The panel has come under the finger, or the page above it: that press is still for the field. */
const isOfOpening = (event: Tap) => !!opening && isSecondTap(opening, event);

/**
 * Opens and moves the focus within the event of the user: iOS shows its keyboard only for a focus given there. For a
 * `click` or a `keydown` handler, never an effect or a render.
 *
 * `field` is what was pressed, and gets the focus back at the close. It takes it before the opening, because it may not
 * have it: WebKit sends the click of a label before its focus, and Safari gives none to a button. What has it then is
 * whatever focusable box is around, a `<main tabindex="-1">` or the Dialog the field is in, and the focus would go back
 * there. On a field that has the focus this does nothing, and sends no event.
 */
export function openInGesture(
  { nativeEvent }: SyntheticEvent,
  open: () => void,
  target: RefObject<HTMLElement | null>,
  field: RefObject<HTMLElement | null>,
): void {
  opening = nativeEvent.type === 'click' ? (nativeEvent as MouseEvent) : undefined;
  field.current?.focus({ preventScroll: true });
  flushSync(open);
  target.current?.focus({ preventScroll: true });
}

/** What stays in place while the panel scrolls: the search, with the whole line where it shares one. */
const barOf = (search: HTMLElement | null) => (search?.parentElement?.offsetHeight ? search.parentElement : search);

/** In a list, the title of the group stays over the rows. */
const marginOf = (el: Element) => parseFloat(getComputedStyle(el).scrollMarginTop) || 0;

/** Where the room of a scroller starts: below the part of the list that is covered (`clearCovered`). */
const startOf = (box: HTMLElement) => box.getBoundingClientRect().top + (parseFloat(box.style.paddingTop) || 0);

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
  // The list and the footer go under the search when the panel scrolls.
  const stays = barOf(search);
  const underSearch = !!search && !inSearch && !!(search.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
  for (let box = el.parentElement; box; box = box.parentElement) {
    if (box === panel || /auto|scroll/.test(getComputedStyle(box).overflowY)) {
      const { top, bottom } = el.getBoundingClientRect();
      const start = startOf(box);
      const bar = box === panel && underSearch ? stays!.getBoundingClientRect() : null;
      const margin = box === panel ? 0 : marginOf(el);
      const above = top - margin - Math.max(start, bar?.bottom ?? start);
      const below = bottom - box.getBoundingClientRect().bottom;
      // Half a pixel: the edges of a scrolled box are not whole numbers.
      // What fills its room, as a list that has the focus, stays where the user, or the chosen row, put it.
      const fills = above < -0.5 && below > -0.5;
      if (!fills && (above < -0.5 || below > 0.5)) {
        // The search brings the list and the footer with it, as at the opening. An element taller than its room shows
        // its start.
        if (inSearch && box === panel) box.scrollTop = box.scrollHeight;
        else box.scrollTop += above < 0 ? above - REVEAL_GAP : Math.min(below + REVEAL_GAP, top - start - (bar?.height ?? 0));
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
    <div ref={row} className={cn(SEARCH_ROW, EDGE, 'min-[560px]:forced-colors:[clip-path:none]')}>
      {children}
    </div>
  );
}

/**
 * Where the panel is too low for the list, the start of the list is above its edge or under the search. The list gives that
 * part no row, so the first one too can be read without a scroll of the panel, which would take the footer away.
 */
function clearCovered(panel: HTMLElement, list: HTMLElement | null, search: HTMLElement | null) {
  if (!list) return;
  const edge = Math.max(panel.getBoundingClientRect().top, barOf(search)?.getBoundingClientRect().bottom ?? -Infinity);
  const covered = edge - list.getBoundingClientRect().top;
  // Less than 1px is rounding.
  const isLow = covered >= 1;
  list.style.paddingTop = list.style.scrollPaddingTop = isLow ? `${covered}px` : '';
  // What is left is no taller than the title of a group: there the titles scroll away.
  list.toggleAttribute('data-rop-picker-low', isLow);
}

/** Brings the chosen row to the middle of the list, if it is not in view or `always`. One taller than its room shows its start. */
function centreChosen(list: HTMLElement | null, always: boolean) {
  const option = list?.querySelector('[role="option"][aria-selected="true"]');
  if (!list || !option) return;
  const row = option.getBoundingClientRect();
  const top = startOf(list);
  const { bottom } = list.getBoundingClientRect();
  const above = row.top - marginOf(option) - top;
  if (always || above < 0 || row.bottom > bottom) list.scrollTop += Math.min(above, (row.top + row.bottom - top - bottom) / 2);
}

/** How long after the release its click may come: a browser that waits for a second tap takes about 350ms. */
const CLICK_WAIT = 400;

/**
 * The press that is on in the panel, from `pointerdown` to its click. Nothing moves by our hand until then, or the click
 * would be for another row: what has to move waits for the end.
 */
interface Press {
  isOn: boolean;
  waiting: Set<() => void>;
}

const afterPress = (press: Press, run: () => void) => () => {
  if (press.isOn) press.waiting.add(run);
  else run();
};

/**
 * The row, the button or the field that an event is for, whatever part of it is under the pointer. A list that scrolls is
 * a stop for Tab, and nothing to press.
 */
const controlOf = (el: Element) => {
  const control = el.closest(`[role="option"],${TABBABLE}`);
  return control?.querySelector('[role="option"]') ? null : control;
};

/**
 * `onTaken`: the list is where the user has it. The finger scrolls, or has chosen a row while something was waiting.
 *
 * What the browser moves is not ours to hold: the footer goes up with a panel that gets lower. A browser gives the click
 * of a touch to what is under the finger at its end, so "Clear" would take the one of a row, and a row that has just come
 * the one of a finger on nothing. So a click is done only on what was pressed.
 */
function watchPress(panel: HTMLElement, press: Press, onTaken: () => void) {
  const pointers = new Set<number>();
  // What the click may be for. More than one with a second finger, or a second tap before the click of the first. With a
  // place, it is a control near a finger on nothing: a browser may give it the click, and it has to be where it was. Never a
  // row: the one that the user meant is under the finger.
  const pressed = new Map<Element | null, DOMRect | undefined>();
  let timer: ReturnType<typeof setTimeout>;
  let isTouch = false;
  const stop = () => {
    clearTimeout(timer);
    press.isOn = false;
  };
  const end = () => {
    stop();
    const runs = [...press.waiting];
    press.waiting.clear();
    runs.forEach((run) => run());
  };
  const onDown = (event: PointerEvent) => {
    clearTimeout(timer);
    // The first finger: one that is still here was lifted where nobody saw it.
    if (event.isPrimary) pointers.clear();
    pointers.add(event.pointerId);
    isTouch = event.pointerType === 'touch';
    if (!press.isOn) pressed.clear();
    press.isOn = true;
    // Still of the series that opened the panel: nothing in it is pressed.
    if (isOfOpening(event)) return;
    const control = controlOf(event.target as Element);
    pressed.set(control, undefined);
    if (control) return;
    for (const near of panel.querySelectorAll(TABBABLE)) {
      if (!pressed.has(near) && controlOf(near) === near && !near.matches('[role="option"]')) pressed.set(near, near.getBoundingClientRect());
    }
  };
  const isPressed = (control: Element | null) => {
    const place = pressed.get(control);
    if (!place) return pressed.has(control);
    const { left, top } = control!.getBoundingClientRect();
    return Math.hypot(left - place.left, top - place.top) < 1;
  };
  // On the page above the panel too, where a press would take the focus from the search, and the keyboard with it.
  const onSeries = (event: MouseEvent) => {
    if (!isOfOpening(event)) return;
    if (event.type === 'mousedown') event.preventDefault();
    else opening = event;
  };
  const isLast = (event: PointerEvent) => pointers.delete(event.pointerId) && pointers.size === 0;
  const onUp = (event: PointerEvent) => {
    // The click of a touch comes later, in a task of its own, and a finger that has slid gives none.
    if (isLast(event)) timer = setTimeout(end, CLICK_WAIT);
  };
  const onCancel = (event: PointerEvent) => {
    if (!isLast(event)) return;
    onTaken();
    end();
  };
  const onClick = (event: MouseEvent) => {
    // From the keyboard, with a finger down.
    if (pointers.size > 0) return;
    // `detail` is 0 for a click with no pointer: of a key, of code, of an assistive technology. One with no press in the
    // panel is done, unless the finger came down before the panel did.
    if (event.detail > 0 && (press.isOn ? !isPressed(controlOf(event.target as Element)) : isOfOpening(event))) {
      event.preventDefault();
      event.stopPropagation();
    } else if (press.waiting.size > 0 && (event.target as Element).closest('[role="option"]:not([aria-disabled="true"])')) onTaken();
    end();
  };
  const onMenu = () => {
    // It takes the release of a mouse. Of a finger held still it is only a sign: its click can still come.
    if (!isTouch) end();
  };
  const doc = panel.ownerDocument;
  panel.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointerdown', onSeries, true);
  doc.addEventListener('mousedown', onSeries, true);
  // On the document: the release may be out of the panel, or on a row that is gone.
  doc.addEventListener('pointerup', onUp, true);
  doc.addEventListener('pointercancel', onCancel, true);
  doc.addEventListener('click', onClick, true);
  doc.addEventListener('contextmenu', onMenu, true);
  return () => {
    stop();
    press.waiting.clear();
    panel.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('pointerdown', onSeries, true);
    doc.removeEventListener('mousedown', onSeries, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onCancel, true);
    doc.removeEventListener('click', onClick, true);
    doc.removeEventListener('contextmenu', onMenu, true);
  };
}

/**
 * The last part: the room of the safe area. A panel that has to scroll starts from here: the search, the list and the
 * footer are in view, and what is above is the title. When its height changes (the keyboard, a rotation) it comes back
 * here if it was here, or if the user is typing; else it stays where the user took it, with the focus in view. When only
 * the list changes height (the rows are back after "no results") it comes back here if the user is typing. When the footer
 * does ("Done (10)" takes a second line) it comes back also if the last action was in view, whatever has the focus: it
 * stays in view. Where everything fits there is nothing to scroll.
 */
function PanelEnd({
  search,
  list,
  footer,
  press,
  isKeyboardUp,
  keyboard,
  setKeyboard,
}: Record<'search' | 'list' | 'footer', RefObject<HTMLElement | null>> & {
  press: Press;
  isKeyboardUp: boolean;
  keyboard: boolean;
  setKeyboard: (isUp: boolean) => void;
}) {
  const end = useRef<HTMLDivElement>(null);
  const onKeyboard = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const panel = end.current?.closest<HTMLElement>('[role="dialog"]');
    if (!panel || typeof ResizeObserver === 'undefined') return undefined;
    // The farthest scroll position at the last height; 0 before the first, so the panel starts from its end.
    let last = 0;
    let height = 0;
    // Where the list was put: a keyboard that comes leaves less of it, and the chosen row is centred again, until the
    // user scrolls or types, or has chosen a row while the keyboard was coming.
    let placed = 0;
    const leavePlace = () => {
      placed = NaN;
    };
    const stopPress = watchPress(panel, press, leavePlace);
    const clear = () => clearCovered(panel, list.current, search.current);
    const isTyping = () => !!search.current?.contains(document.activeElement);
    const settle = (atEnd: boolean) => {
      const max = panel.scrollHeight - panel.clientHeight;
      if (atEnd) panel.scrollTop = max;
      last = max;
      clear();
    };
    const measure = (isLower: boolean) => {
      const box = list.current;
      // A list that gets taller has less to scroll, and the browser takes it back: that is not the user.
      const isPlaced = !!box && Math.abs(box.scrollTop - Math.min(placed, box.scrollHeight - box.clientHeight)) <= 1;
      settle(panel.scrollTop >= last - 1 || isTyping());
      if (isPlaced) {
        // Lower: the keyboard is there, and a row that is still in view may be at the edge of what is left.
        centreChosen(box, isLower);
        placed = box.scrollTop;
      }
      height = panel.clientHeight;
      reveal(panel, document.activeElement, search.current);
    };
    onKeyboard.current = afterPress(press, () => measure(true));
    const observer = new ResizeObserver(afterPress(press, () => measure(panel.clientHeight < height)));
    observer.observe(panel);
    // The room of the list, which the panel does not follow when it has a height of its own.
    const room = list.current?.parentElement;
    const listObserver = new ResizeObserver(
      afterPress(press, () => {
        if (isTyping()) settle(true);
      }),
    );
    if (room) listObserver.observe(room);
    const actions = footer.current;
    const footerObserver = new ResizeObserver(
      afterPress(press, () => {
        // Below the last action there are the room of the footer and the safe area, the same on one line and on two.
        const below = (parseFloat(getComputedStyle(actions!).paddingBottom) || 0) + end.current!.offsetHeight + 1;
        settle(isTyping() || panel.scrollTop >= last - below);
      }),
    );
    // With its padding, which a keyboard makes smaller: the end is then another.
    if (actions) footerObserver.observe(actions, { box: 'border-box' });
    panel.addEventListener('scroll', clear);
    panel.addEventListener('input', leavePlace);
    return () => {
      stopPress();
      observer.disconnect();
      listObserver.disconnect();
      footerObserver.disconnect();
      panel.removeEventListener('scroll', clear);
      panel.removeEventListener('input', leavePlace);
    };
  }, [search, list, footer, press]);
  // A long title then takes one line, and the rows go up: not under a finger either.
  useLayoutEffect(() => afterPress(press, () => setKeyboard(isKeyboardUp))(), [press, isKeyboardUp, setKeyboard]);
  // The next opening has a keyboard of its own.
  useLayoutEffect(() => () => setKeyboard(false), [setKeyboard]);
  // The parts take less room with a keyboard, maybe a frame after the panel: what was placed before is not in place.
  useLayoutEffect(() => {
    if (keyboard) onKeyboard.current?.();
  }, [keyboard]);
  return <div ref={end} aria-hidden="true" className={SAFE_AREA} />;
}

export function PickerSheet({
  open,
  onOpenChange,
  title,
  search,
  footer,
  footerYields = false,
  children,
  closeLabel,
  initialFocusRef,
  listTakesFocus = false,
  returnFocusRef,
}: PickerSheetProps) {
  const searchable = isShown(search);
  const searchRow = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const searchInput = () => searchRow.current?.querySelector('input');
  // Without a search nothing in the panel brings a keyboard up: one that is there is the page's, and going.
  const isKeyboardUp = useKeyboardOpen(open) && searchable;
  const [keyboard, setKeyboard] = useState(false);
  const close = <SheetClose {...(closeLabel === undefined ? undefined : { 'aria-label': closeLabel })} data-rop-picker-close="" className={cn(CLOSE, searchable && CLOSE_WITH_SEARCH)} />;
  const [press] = useState<Press>(() => ({ isOn: false, waiting: new Set() }));
  return (
    // Rendered inside the Field of its control: without this the search would take the id and the state of that control.
    <FieldContext.Provider value={null}>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          data-presentation="sheet"
          aria-describedby={undefined}
          data-keyboard={keyboard ? '' : undefined}
          returnFocusRef={returnFocusRef}
          {...KEPT}
          onFocus={(event) => {
            keepFromField(event);
            // Not for the focus of a press. Not `:focus-visible`: after a click, WebKit answers "no" for the focus the trap
            // moves with Tab.
            if (!press.isOn) reveal(event.currentTarget, event.target, searchRow.current);
          }}
          onBlur={keepFromField}
          onPointerDownOutside={(event) => {
            if (isOfOpening(event.detail.originalEvent)) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            // It cancels the composition of an IME, not the sheet. 229: the key that some engines send right after its end.
            if (event.isComposing || event.keyCode === 229) event.preventDefault();
          }}
          onInput={(event) => {
            keepFromField(event);
            // Typing is no focus and no change of height: the user may have scrolled up to the title before.
            if (searchRow.current?.contains(event.target as Node)) event.currentTarget.scrollTop = event.currentTarget.scrollHeight;
          }}
          onKeyDown={(event) => {
            keepFromField(event);
            // A character typed on the list is for the search, which has the focus by the time it is written.
            if (isCharacter(event) && !event.defaultPrevented && list.current?.contains(event.target as Node)) searchInput()?.focus({ preventScroll: true });
          }}
          className={cn(PANEL, searchable ? PANEL_FULL : PANEL_CONTENT)}
          onOpenAutoFocus={(event) => {
            const target = initialFocusRef?.current ?? searchInput();
            if (!target) return;
            event.preventDefault();
            target.focus({ preventScroll: true });
          }}
        >
          {searchable ? (
            // The close button before the search, as they are on a narrow screen.
            <div className={cn(TOP, EDGE)}>
              <SheetHeader className={cn(HEADER, HEADER_WITH_SEARCH)}>
                <SheetTitle className={cn(TITLE, TITLE_WITH_SEARCH)}>{title}</SheetTitle>
              </SheetHeader>
              {close}
              <SearchRow open={open} row={searchRow}>
                {search}
              </SearchRow>
            </div>
          ) : (
            <SheetHeader className={HEADER}>
              <SheetTitle className={TITLE}>{title}</SheetTitle>
            </SheetHeader>
          )}
          <div className={LIST_ROOM}>
            <SheetBody ref={list} tabIndex={listTakesFocus ? -1 : undefined} className={cn(LIST, !searchable && !isShown(footer) && 'pb-[16px]')}>
              {children}
            </SheetBody>
          </div>
          {isShown(footer) ? (
            <SheetFooter ref={actions} className={cn(FOOTER, footerYields && 'group-data-[keyboard]/picker:hidden')}>{footer}</SheetFooter>
          ) : null}
          {/* With no search the opening focus is the first thing that can take it: not this. */}
          {searchable ? null : close}
          <PanelEnd search={searchRow} list={list} footer={actions} press={press} isKeyboardUp={isKeyboardUp} keyboard={keyboard} setKeyboard={setKeyboard} />
        </SheetContent>
      </Sheet>
    </FieldContext.Provider>
  );
}
