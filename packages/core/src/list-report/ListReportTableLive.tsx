import { memo, useEffect, useState } from 'react';
import type { LiveText } from './selection-announcement';

/** A paginated table says that it loads only when the wait lasts this long: paging with quick answers is not noisy. */
export const LOADING_ANNOUNCEMENT_DELAY_MS = 1000;

interface ListReportTableLiveProps {
  /** The text of the table (or of its selection): a new object when there is something new to say. */
  live: LiveText;
  /** The table loads and has not said it: `live` says nothing about this wait. */
  waiting: boolean;
  /** Paginated: say it after `LOADING_ANNOUNCEMENT_DELAY_MS`. Otherwise on the next frame. */
  delayed: boolean;
  /** `labels.loading`: absent when the labels hand it so (texts still on their way), and then nothing is said. */
  label: string | null | undefined;
}

/** What became of the current wait: nothing yet, its moment has come, or said, in the place of `over`. */
type Wait = null | 'due' | { over: LiveText; text: string };

/**
 * @internal The live region of the table, the only one. Always mounted (a live region inserted already filled is not
 * announced), and the one place that says a wait `live` says nothing about: a table mounted while it loads, and every
 * load of a paginated one. Once per wait, whatever renders during it; a wait that ends first says nothing. The newest
 * text wins, as in `nextLiveText`. Its timer is its own state: it never re-renders the table.
 */
export const ListReportTableLive = /* @__PURE__ */ memo(function ListReportTableLive({ live, waiting, delayed, label }: ListReportTableLiveProps) {
  const [wait, setWait] = useState<Wait>(null);
  // Derived while rendering, so with the label and the text of now, and also while the table is hidden (no effect runs then).
  if (!waiting) {
    if (wait !== null) setWait(null);
  } else if (wait === 'due') {
    setWait({ over: live, text: label ?? '' });
  }

  const pending = waiting && wait === null;
  useEffect(() => {
    if (!pending) return undefined;
    const due = () => setWait('due');
    if (delayed) {
      const timer = setTimeout(due, LOADING_ANNOUNCEMENT_DELAY_MS);
      return () => clearTimeout(timer);
    }
    const frame = requestAnimationFrame(due);
    return () => cancelAnimationFrame(frame);
  }, [pending, delayed]);

  const said = wait !== null && wait !== 'due' && wait.over === live && wait.text.trim() !== '' ? wait.text : live.text;
  return (
    <div aria-live="polite" aria-atomic="true" className="sr-only">
      {said}
    </div>
  );
});
