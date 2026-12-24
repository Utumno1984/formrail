import { memo, useEffect, useRef, useState } from 'react';
import { asyncActionTiming } from '../async-action/async-action-timing';
import { ProgressBar } from '../progress-bar/ProgressBar';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';
import { reloadBarClass, reloadLayerClass } from './list-report-table-styles';

interface ListReportTableReloadProps {
  /** `status` is `loading`. */
  loading: boolean;
  /** The rows are on screen: without them (skeletons, error, no rows) the line goes away at once. */
  hasRows: boolean;
  /** Name of the bar (required by `ProgressBar`; the bar is hidden from assistive technology). */
  label: string;
}

/** `fresh` is within the minimum stay, `stayed` past it. */
type Phase = 'hidden' | 'fresh' | 'stayed';

/**
 * @internal The cue of a reload with the rows on screen: an indeterminate line at the bottom edge of the header. A layer
 * placed before the `<table>`, inside the scroller: sticky at the top and at the inline start of the scrollport, as wide
 * as it and 0px tall, with the line hanging at the header's height (measured: a header may be taller than a row). It takes
 * no click and is hidden from assistive technology, which has `aria-busy`. It appears after a delay, then stays a
 * minimum time (`asyncActionTiming`), and keeps that state to itself: its timers never re-render the table.
 */
export const ListReportTableReload = /* @__PURE__ */ memo(function ListReportTableReload({ loading, hasRows, label }: ListReportTableReloadProps) {
  const [phase, setPhase] = useState<Phase>('hidden');
  // Derived while rendering: no frame with a line that should be gone.
  if (phase !== 'hidden' && (!hasRows || (phase === 'stayed' && !loading))) setPhase('hidden');
  const waiting = phase === 'hidden' && loading && hasRows;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setPhase('fresh'), asyncActionTiming.pendingDelayMs);
    return () => clearTimeout(timer);
  }, [waiting]);
  useEffect(() => {
    if (phase !== 'fresh') return undefined;
    const timer = setTimeout(() => setPhase('stayed'), asyncActionTiming.minPendingMs);
    return () => clearTimeout(timer);
  }, [phase]);

  const shown = phase !== 'hidden';
  const layerRef = useRef<HTMLDivElement | null>(null);
  useResizeAndMutationEffect(() => {
    const layer = layerRef.current;
    const table = layer?.parentElement?.querySelector(':scope > table');
    const head = table?.querySelector<HTMLElement>(':scope > thead');
    if (!layer || !table || !head) return undefined;
    // The table is observed: it grows with its header.
    return { target: table, update: () => layer.style.setProperty('--rop-list-report-head-height', `${head.offsetHeight}px`) };
  }, [shown]);

  if (!shown) return null;
  return (
    <div ref={layerRef} aria-hidden="true" data-rop-reload="" className={reloadLayerClass}>
      {/* The sweep of an indeterminate bar runs on the physical axis: left to right in every direction. */}
      <ProgressBar dir="ltr" aria-label={label} className={reloadBarClass} />
    </div>
  );
});
