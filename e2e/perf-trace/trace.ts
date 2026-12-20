// The Chromium trace of one gesture (#1112, part 0d), for the diagnosis of a red `perf` gate. The page is set up by the
// measuring harness itself (`setUpGesturePage`, e2e/helpers/perf.ts), exactly as a time sample: tracing starts on the
// loaded, quiet page, right before the gesture, so the recording holds the gesture's own window and no page load.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { BrowserContext, Page } from '@playwright/test';
import { MARK_END, MARK_START } from '../../scripts/perf-profile.mjs';
import { GESTURE_CAP_MS, TRACE_CATEGORIES } from '../../scripts/perf-trace.mjs';
import { setUpGesturePage, waitFor, waitQuiet, type Gesture } from '../helpers/perf';

/** Finds a gesture by its budget line name; an unknown name is that gesture's error. */
export function gestureNamed(gestures: Gesture[], name: string): Gesture {
  const gesture = gestures.find((g) => g.name === name);
  if (!gesture) throw new Error(`unknown gesture "${name}" (known: ${gestures.map((g) => g.name).join(', ')})`);
  return gesture;
}

/**
 * Traces one gesture into `file`. Stopped after `capMs`. Tracing is always stopped and the page always closed, also when
 * the gesture fails: the browser allows one recording at a time, and the next gesture must be able to start its own.
 */
export async function traceGesture(context: BrowserContext, gesture: Gesture, file: string, capMs = GESTURE_CAP_MS): Promise<void> {
  const browser = context.browser();
  if (!browser) throw new Error('no browser to trace');
  mkdirSync(dirname(file), { recursive: true });
  const page: Page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  // Settles to whether a recording was started (also when the cap fired while it was starting).
  let tracing: Promise<boolean> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = (async () => {
    const ctx = await setUpGesturePage(page, cdp, gesture, 'time');
    tracing = browser.startTracing(page, { path: file, categories: TRACE_CATEGORIES }).then(() => true);
    await tracing;
    // The window of the function list (scripts/perf-profile.mjs): user timing marks around the gesture.
    await page.evaluate((name) => performance.mark(name), MARK_START);
    await gesture.act(page, ctx);
    await waitFor(page, gesture, ctx);
    await waitQuiet(page);
    await page.evaluate((name) => performance.mark(name), MARK_END);
  })();
  // A gesture stopped by its cap still runs until its page closes, below: its own failure is not this one.
  work.catch(() => {});
  try {
    await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${gesture.name}: stopped after ${capMs / 1000} s`)), capMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    try {
      if (tracing && (await tracing.catch(() => false))) await browser.stopTracing();
    } finally {
      await page.close();
    }
  }
}
