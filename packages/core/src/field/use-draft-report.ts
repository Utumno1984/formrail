import { useContext, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { FieldContext } from './FieldContext';

// No layout effect on the server (React 18 warns about it).
const useIsomorphicLayoutEffect = typeof document === 'undefined' ? useEffect : useLayoutEffect;

/** Internal: the draft reports of a control that commits when the focus leaves it (see `DraftEvent`). */
export interface DraftReport {
  /** The user changed the text: reports `'start'` when no draft is open, else nothing. */
  start: () => void;
  /** Ends the open draft with this event; nothing when none is open. */
  end: (event: 'commit' | 'cancel') => void;
  /** `compositionstart`: opens the draft, and remembers the text when this composition is what opened it. */
  composeStart: (text: string) => void;
  /**
   * `compositionend`: true when the composition that opened the draft ends on the text it started from (cancelled with
   * no change); the draft is then ended as a `'cancel'`, and the control drops its draft.
   */
  composeEnd: (text: string) => boolean;
  /** Reports `'resume'` for an open draft whose hiding was reported as a `'cancel'`. True when a draft is open. */
  resume: () => boolean;
}

/**
 * Internal (not exported from the package): the one place where `NumberInput` and `DatePicker` report their drafts to
 * the enclosing Field (`FieldControlProps.reportDraft`). Reports come from event handlers and effects, never from the
 * render: under `StrictMode` each one is sent once. The hook keeps whether a draft is open, so every `'commit'` or
 * `'cancel'` follows a `'start'`:
 *
 * - `blocked` becoming true ends an open draft as a `'cancel'` (the control dropped it in that render);
 * - an unmount, or `<Activity>` hiding the control, ends it as a `'cancel'`; shown again with the draft it kept, the
 *   control reports `'resume'`, unless `useCommitWhenShown` finds it without the focus and ends the draft at once.
 */
export function useDraftReport(blocked: boolean): DraftReport {
  const control = useContext(FieldContext);
  // The latest Field's function (its `name` may follow a row that moved), also for the clean-up below. Set in an
  // insertion effect, before any other effect of this commit: a render React discards never reaches it.
  const report = useRef(control?.reportDraft);
  const reportDraft = control?.reportDraft;
  useInsertionEffect(() => {
    report.current = reportDraft;
  });
  const open = useRef(false);
  // The open draft was reported as ended when `<Activity>` hid the control.
  const paused = useRef(false);
  // The text before the composition that opened the draft; `null` when the draft was open before it.
  const composition = useRef<string | null>(null);

  const draft = useMemo<DraftReport>(() => {
    const start = () => {
      if (open.current) return;
      open.current = true;
      report.current?.('start');
    };
    const end = (event: 'commit' | 'cancel') => {
      if (!open.current) return;
      open.current = false;
      paused.current = false;
      report.current?.(event);
    };
    return {
      start,
      end,
      resume: () => {
        if (paused.current) {
          paused.current = false;
          report.current?.('resume');
        }
        return open.current;
      },
      composeStart: (text) => {
        composition.current = open.current ? null : text;
        start();
      },
      composeEnd: (text) => {
        const before = composition.current;
        composition.current = null;
        // Not opened by this composition (`null`), or the text changed: the draft goes on. A draft already ended
        // makes the `end` below do nothing.
        if (before !== text) return false;
        end('cancel');
        return true;
      },
    };
  }, []);

  useEffect(() => {
    // Shown again by `<Activity>` with the draft it kept: the clean-up ended it, so it opens again, as the same draft.
    draft.resume();
    return () => {
      // Unmounted or hidden with a draft open: the change callback will not be called for it, unless the browser takes
      // the focus out of the hidden field (`focusout`), or `useCommitWhenShown` finds it without the focus.
      if (!open.current) return;
      paused.current = true;
      report.current?.('cancel');
    };
  }, [draft]);

  useEffect(() => {
    if (blocked) draft.end('cancel');
  }, [blocked, draft]);

  return draft;
}

/**
 * Internal: a draft never stays pending in a field that has lost the focus with no event (#1166). A field hidden with the
 * focus in it usually gets its `focusout` after the hiding, but none when its node is moved or detached first. So when
 * `<Activity>` or `<Suspense>` shows the control again with a draft open and the focus is not in `input`, `leave` runs:
 * what the control does on focus loss. In a layout effect: both run it again when they show the content (`<Suspense>` leaves
 * the passive effects alone), and the text is committed before the browser paints it. A field that still has the focus
 * keeps its draft; one whose `focusout` came has none left.
 */
export function useCommitWhenShown(draft: DraftReport, input: RefObject<HTMLInputElement | null>, leave: () => void): void {
  // Of the last committed render, so with the value and the limits the field is shown with.
  const latest = useRef(leave);
  useInsertionEffect(() => {
    latest.current = leave;
  });
  useIsomorphicLayoutEffect(() => {
    const node = input.current;
    // The root of the node, not the document: inside a ShadowRoot the document's active element is the host.
    if (!node || (node.getRootNode() as Document | ShadowRoot).activeElement === node) return;
    if (draft.resume()) latest.current();
  }, [draft, input]);
}
