import { useContext, useEffect, useInsertionEffect, useMemo, useRef } from 'react';
import { FieldContext } from './FieldContext';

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
}

/**
 * Internal (not exported from the package): the one place where `NumberInput` and `DatePicker` report their drafts to
 * the enclosing Field (`FieldControlProps.reportDraft`). Reports come from event handlers and effects, never from the
 * render: under `StrictMode` each one is sent once. The hook keeps whether a draft is open, so every `'commit'` or
 * `'cancel'` follows a `'start'`:
 *
 * - `blocked` becoming true ends an open draft as a `'cancel'` (the control dropped it in that render);
 * - an unmount, or `<Activity>` hiding the control, ends it as a `'cancel'`; shown again with the draft it kept, the
 *   control reports `'resume'`.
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
      report.current?.(event);
    };
    return {
      start,
      end,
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
    if (open.current) report.current?.('resume');
    return () => {
      // Unmounted or hidden with a draft open: the change callback will not be called for it.
      if (open.current) report.current?.('cancel');
    };
  }, []);

  useEffect(() => {
    if (blocked) draft.end('cancel');
  }, [blocked, draft]);

  return draft;
}
