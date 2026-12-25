import { useContext, useEffect, useInsertionEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { FieldContext } from './FieldContext';
import { DraftContext } from './ValidationContext';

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
  /** Whether somebody hears the reports: a `Field` with a `name`, under a `ValidationProvider` with an `onDraft`. */
  heard: () => boolean;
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
  const sink = useContext(DraftContext);
  const heard = useRef<(() => boolean) | undefined>(undefined);
  useInsertionEffect(() => {
    report.current = reportDraft;
    heard.current = control?.['data-rop-name'] ? sink?.heard : undefined;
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
      heard: () => heard.current?.() ?? false,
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

/** Internal: what `useCommitWhenShown` needs of the control, from its render. */
export interface DraftOwner<V> {
  /** A text is being typed. */
  typing: boolean;
  /** The value of this render, compared with `Object.is` as the controls do. */
  value: V;
  /** The last value the control emitted since `value` came. */
  sent: { value: V } | null;
  composing: RefObject<boolean>;
  /** What the control does on focus loss. */
  commit: () => void;
  /** Drops the text (and ends its draft as a `'cancel'`), so the control shows its value. Calls nothing. */
  clear: () => void;
}

/**
 * Internal: a draft never stays pending in a field that has lost the focus with no event (#1166). A field hidden with the
 * focus in it usually gets its `focusout` after the hiding, but none when its node is moved or detached first. So when
 * `<Activity>` or `<Suspense>` shows the control again with a draft open and the focus is not in `input`, the draft ends:
 *
 * - `commit` runs, as on focus loss;
 * - but when nobody hears the drafts (no `onDraft`) and the value is not the one the text was typed over (another record,
 *   a value emptied by the app), `clear` runs: a text never goes over a value the user has not seen, with nothing to tell
 *   it. A receiver of the drafts can tell it (`useFormRebase` opens a conflict), so there the text is committed.
 *
 * In a layout effect: both run it again when they show the content (`<Suspense>` leaves the passive effects alone), and
 * the text is committed before the browser paints it. A field that still has the focus keeps its draft; one whose
 * `focusout` came has none left. `resetting`: see `useFormReset`.
 */
export function useCommitWhenShown<V>(
  draft: DraftReport,
  input: RefObject<HTMLInputElement | null>,
  resetting: RefObject<unknown>,
  owner: DraftOwner<V>,
): void {
  const { typing, value, sent } = owner;
  // The value the text was typed over: it follows the value until the user types, and then only to the value the control
  // itself emitted before this text (a parent may apply it late).
  const [base, setBase] = useState<{ value: V }>({ value });
  if (!Object.is(base.value, value) && (!typing || (sent !== null && Object.is(sent.value, value)))) setBase({ value });
  const moved = !Object.is(base.value, value);

  // Of the last committed render, so with the value and the limits the field is shown with.
  const latest = useRef({ owner, moved });
  useInsertionEffect(() => {
    latest.current = { owner, moved };
  });
  useIsomorphicLayoutEffect(() => {
    const node = input.current;
    // The root of the node, not the document: inside a ShadowRoot the document's active element is the host.
    if (!node || (node.getRootNode() as Document | ShadowRoot).activeElement === node) return;
    // A native reset is about to drop the text.
    if (resetting.current !== null || !draft.resume()) return;
    const { owner: now, moved: overAnother } = latest.current;
    now.composing.current = false;
    if (overAnother && !draft.heard()) now.clear();
    else now.commit();
  }, [draft, input, resetting]);
}

/**
 * Internal: `onReset` on the task after the `reset` event of the form that owns `input` (the event fires before the browser
 * resets the controls). Heard while `<Activity>` hides the control too, which runs the clean-up of every effect but the
 * insertion ones: the listener is removed by one of those, so only on unmount. It is set in a layout effect, as the node is
 * not known earlier. Returns a ref that is not `null` from the event to `onReset`.
 */
export function useFormReset(input: RefObject<HTMLInputElement | null>, onReset: () => void): RefObject<unknown> {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // React empties `input` while the control is hidden.
  const node = useRef<HTMLInputElement | null>(null);
  const latest = useRef(onReset);

  const { follow, stop } = useMemo(() => {
    let form: HTMLFormElement | null = null;
    const cancel = () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
    const listener = () => {
      cancel();
      timer.current = setTimeout(() => {
        timer.current = null;
        latest.current();
      }, 0);
    };
    const move = (to: HTMLFormElement | null) => {
      if (form === to) return;
      form?.removeEventListener('reset', listener);
      cancel();
      form = to;
      form?.addEventListener('reset', listener);
    };
    return { follow: () => move(node.current?.form ?? null), stop: () => move(null) };
  }, []);

  // On every render: the field may have moved to another form (its `form` attribute), hidden or not.
  useInsertionEffect(() => {
    latest.current = onReset;
    follow();
  });
  useIsomorphicLayoutEffect(() => {
    node.current = input.current;
    follow();
  });
  useInsertionEffect(() => stop, [stop]);
  // React 18 skips that clean-up for a control removed while `<Suspense>` hides it, but runs this one. A hiding, which runs
  // it too, leaves the node in the document.
  useEffect(
    () => () => {
      if (!node.current?.isConnected) stop();
    },
    [stop],
  );
  return timer;
}
