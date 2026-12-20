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

/** The page global that holds the browser's own `performance` (keepPerformance). */
type MarkWindow = Window & { __formrailPerformance?: Performance };

/**
 * Saves the browser's own `performance` before Playwright's clock (the gestures' fixed date, setUpGesturePage) replaces
 * it with a fake whose `mark` records nothing: the marks of the function list's window must reach the trace. An init
 * script of the context, added before the clock is installed: the clock is installed once per context, by the first
 * gesture, and from then on its script runs before every script of a page, so a page-level script would save the fake
 * `performance` of every gesture but the first. Saved once: a script that runs after the clock must not replace it.
 */
export function keepPerformance(): void {
  const w = window as MarkWindow;
  w.__formrailPerformance ??= window.performance;
}

/** Places a user timing mark with the browser's own `performance` (the fake one if it was not saved: no mark then). */
const placeMark = (name: string) => ((window as MarkWindow).__formrailPerformance ?? performance).mark(name);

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
    await context.addInitScript(keepPerformance);
    const ctx = await setUpGesturePage(page, cdp, gesture, 'time');
    tracing = browser.startTracing(page, { path: file, categories: TRACE_CATEGORIES }).then(() => true);
    await tracing;
    // The window of the function list (scripts/perf-profile.mjs): user timing marks around the gesture.
    await page.evaluate(placeMark, MARK_START);
    await gesture.act(page, ctx);
    await waitFor(page, gesture, ctx);
    await waitQuiet(page);
    await page.evaluate(placeMark, MARK_END);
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
