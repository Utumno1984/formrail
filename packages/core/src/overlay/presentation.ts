import { useState, useSyncExternalStore } from 'react';

/** `auto`: the sheet on a screen narrower than 768px, the popover from there up. The other two hold at every width. */
export type OverlayPresentationPreference = 'auto' | 'popover' | 'sheet';
export type OverlayPresentation = 'popover' | 'sheet';

/** From this width up `auto` is the popover. The query of `MenuContent`; in px, as the 16px text of the controls. */
export const OVERLAY_POPOVER_QUERY = '(min-width: 768px)';

// One listener for the page, whatever the number of controls on it: added with the first of them, removed with the last.
const watchers = new Set<() => void>();
let watched: MediaQueryList | undefined;

/** `undefined` without `matchMedia`, or with one that throws or answers nothing: the popover then. */
function match(): MediaQueryList | undefined {
  try {
    return window.matchMedia(OVERLAY_POPOVER_QUERY) ?? undefined;
  } catch {
    return undefined;
  }
}

const notify = () => watchers.forEach((watcher) => watcher());

function subscribe(watcher: () => void): () => void {
  if (watchers.size === 0) {
    watched = match();
    watched?.addEventListener?.('change', notify);
  }
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
    if (watchers.size > 0) return;
    watched?.removeEventListener?.('change', notify);
    watched = undefined;
  };
}

const isWide = () => (watched ?? match())?.matches ?? true;
const isWideOnServer = () => true;

/**
 * Whether a picking control opens as a popover or as a sheet. While it is closed the answer follows the screen; on
 * opening it is held until the close, so a rotation never mounts the content again. A control open at hydration keeps
 * the server's answer, the popover.
 *
 * Keep both forms mounted and open one of them (`open && presentation === 'sheet'`): after a rotation the answer changes
 * in the render that closes, and a sheet unmounted there would not give the focus back.
 */
export function useOverlayPresentation(preference: OverlayPresentationPreference, open: boolean): OverlayPresentation {
  const wide = useSyncExternalStore(subscribe, isWide, isWideOnServer);
  const current = preference === 'auto' ? (wide ? 'popover' : 'sheet') : preference;
  const [held, setHeld] = useState<OverlayPresentation | null>(null);
  if (open !== (held !== null)) setHeld(open ? current : null);
  return (open && held) || current;
}
