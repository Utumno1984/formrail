import { expect, type Locator, type Page } from '@playwright/test';

// The frames of a progressive row mount (`progressiveRows`, #1112 part 5b), held and released by the test: an init
// script wraps `requestAnimationFrame` so that, once `hold()` is called, every callback waits in a queue until the test
// releases it, one frame at a time (the callbacks queued before the release, in order; the ones they queue go to the
// next frame). A "during the mount" step is then run while rows are pending, never in a race with a timeout. The
// browser keeps rendering, scrolling and dispatching events while the frames are held: only the page's frame callbacks
// wait. `native` is the unwrapped `requestAnimationFrame`, for a reader that must run at the next real frame.

export const FIXTURE = 'internal-progressiverowsfixture--fixture';
export const PENDING = 'data-rop-rows-pending';

export interface FramesWindow {
  __frames: {
    hold: () => void;
    /** Frame callbacks waiting. */
    queued: () => number;
    /**
     * Frame callbacks of a progressive mount waiting: told from the others by their source (the next count of the rows,
     * `count` … `rows.length`, which survives minification: property names).
     */
    mountQueued: () => number;
    /** Runs `n` frames; returns how many ran a callback. */
    release: (n?: number) => number;
    native: (cb: FrameRequestCallback) => number;
    /** The height of the part of the spacer in view (inside the viewport and the scroller's visible box); 0 when none. */
    spacerInView: () => number;
    /**
     * Arms a reader for the next click: in the capture phase of that click it registers a frame callback with the
     * native `requestAnimationFrame` (so before every callback the click's own work schedules), which reads the page
     * before that frame's paint into `firstFrame`.
     */
    armFirstFrame: () => void;
    firstFrame: FirstFrame | null;
  };
}

export interface FirstFrame {
  pending: boolean;
  spacerInView: number;
  rows: number;
  scrollTop: number;
}

export async function installFrameHold(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Window & FramesWindow;
    const native = window.requestAnimationFrame.bind(window);
    const nativeCancel = window.cancelAnimationFrame.bind(window);
    let held = false;
    // Ids far above the browser's own, so a cancel finds the right queue.
    let nextId = 1_000_000_000;
    const queue = new Map<number, FrameRequestCallback>();
    window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
      if (!held) return native(cb);
      nextId += 1;
      queue.set(nextId, cb);
      return nextId;
    };
    window.cancelAnimationFrame = (id: number): void => {
      if (!queue.delete(id)) nativeCancel(id);
    };
    w.__frames = {
      hold: () => {
        held = true;
      },
      queued: () => queue.size,
      mountQueued: () => [...queue.values()].filter((cb) => /\bcount\b[\s\S]*\brows\.length\b/.test(String(cb))).length,
      release: (n = 1) => {
        let ran = 0;
        for (let i = 0; i < n; i += 1) {
          const batch = [...queue.values()];
          queue.clear();
          if (batch.length === 0) break;
          ran += 1;
          const now = performance.now();
          for (const cb of batch) cb(now);
        }
        return ran;
      },
      native,
      spacerInView: () => {
        const spacer = document.querySelector<HTMLElement>('tr[data-rop-pending]');
        if (!spacer) return 0;
        const container = spacer.closest('table')?.parentElement;
        if (!container) return 0;
        const box = container.getBoundingClientRect();
        const top = Math.max(0, box.top + container.clientTop);
        const bottom = Math.min(window.innerHeight, box.top + container.clientTop + container.clientHeight);
        const r = spacer.getBoundingClientRect();
        return Math.max(0, Math.min(bottom, r.bottom) - Math.max(top, r.top));
      },
      armFirstFrame: () => {
        w.__frames.firstFrame = null;
        const onClick = () => {
          window.removeEventListener('click', onClick, true);
          native(() => {
            const container = document.querySelector('table[aria-label="Records"]')?.parentElement;
            w.__frames.firstFrame = {
              pending: container?.hasAttribute('data-rop-rows-pending') ?? false,
              spacerInView: w.__frames.spacerInView(),
              rows: document.querySelectorAll('table[aria-label="Records"] > tbody > tr:not([data-rop-pending])').length,
              scrollTop: container?.scrollTop ?? 0,
            };
          });
        };
        window.addEventListener('click', onClick, true);
      },
      firstFrame: null,
    };
  });
}

export const hold = (page: Page) => page.evaluate(() => (window as unknown as FramesWindow).__frames.hold());
export const release = (page: Page, n = 1) => page.evaluate((k) => (window as unknown as FramesWindow).__frames.release(k), n);
export const queued = (page: Page) => page.evaluate(() => (window as unknown as FramesWindow).__frames.queued());
export const mountQueued = (page: Page) => page.evaluate(() => (window as unknown as FramesWindow).__frames.mountQueued());

export interface FixtureOptions {
  rows?: number;
  scroller?: 'box' | 'page';
  rowHeight?: 'default' | '1rem';
  progressive?: boolean;
  restore?: boolean;
  dir?: 'ltr' | 'rtl';
  container?: 'page' | 'dialog' | 'sheet';
}

/** Storybook's URL syntax for the fixture's args. */
export function fixtureArgs(o: FixtureOptions): string {
  const parts: string[] = [];
  if (o.rows !== undefined) parts.push(`rows:${o.rows}`);
  if (o.scroller) parts.push(`scroller:${o.scroller}`);
  if (o.rowHeight) parts.push(`rowHeight:${o.rowHeight}`);
  if (o.progressive !== undefined) parts.push(`progressive:!${o.progressive}`);
  if (o.restore !== undefined) parts.push(`restore:!${o.restore}`);
  if (o.dir) parts.push(`dir:${o.dir}`);
  if (o.container) parts.push(`container:${o.container}`);
  return parts.join(';');
}

export const table = (page: Page): Locator => page.getByRole('table', { name: 'Records' });
/** The scroll container: the table's parent. */
export const scroller = (page: Page): Locator => table(page).locator('xpath=..');
export const mountButton = (page: Page): Locator => page.getByRole('button', { name: 'Mount', exact: true });
export const unmountButton = (page: Page): Locator => page.getByRole('button', { name: 'Unmount', exact: true });

/** The codes of the real rows of the body, in DOM order (the spacer and the filler are not rows of data). */
export const realCodes = (page: Page): Promise<string[]> =>
  table(page)
    .locator('tbody > tr:not([data-rop-pending])')
    .evaluateAll((rows) =>
      rows.map((r) => r.querySelector('button')?.textContent ?? '').filter((code) => code !== ''),
    );

/** Releases frames one at a time until no row is pending; returns how many frames that took. Fails past `max`. */
export async function releaseUntilComplete(page: Page, max = 60): Promise<number> {
  for (let frames = 0; frames <= max; frames += 1) {
    if ((await scroller(page).getAttribute(PENDING)) === null) return frames;
    await release(page, 1);
  }
  throw new Error(`rows still pending after ${max} frames`);
}

/**
 * Waits until no table of the page has rows pending (`progressiveRows`, on by default): what a capture of the visual
 * tests waits for, so the picture is the complete table.
 */
export const noRowsPending = (page: Page) => expect(page.locator(`[${PENDING}]`)).toHaveCount(0);

/** Asserts that rows are pending: a "during the mount" step runs only then. */
export async function expectPending(page: Page): Promise<void> {
  await expect(scroller(page)).toHaveAttribute(PENDING, '');
  await expect(table(page).locator('tbody > tr[data-rop-pending]')).toHaveCount(1);
}

export const spacerInView = (page: Page) => page.evaluate(() => (window as unknown as FramesWindow).__frames.spacerInView());
export const armFirstFrame = (page: Page) => page.evaluate(() => (window as unknown as FramesWindow).__frames.armFirstFrame());
/** The reading of the reader armed by `armFirstFrame`, once its frame ran. */
export async function firstFrame(page: Page): Promise<FirstFrame> {
  await expect.poll(() => page.evaluate(() => (window as unknown as FramesWindow).__frames.firstFrame)).not.toBeNull();
  return (await page.evaluate(() => (window as unknown as FramesWindow).__frames.firstFrame)) as FirstFrame;
}

/** The fixture's records, as `fixtureRecords` builds them (the contract the tests hold the page to). */
export function fixtureRecords(count: number): { code: string; name: string; amount: number }[] {
  const names = ['Alder', 'Birch', 'Cedar', 'Dogwood', 'Elm', 'Fir', 'Ginkgo', 'Hazel'];
  return Array.from({ length: count }, (_, i) => {
    const code = `REC-${String(i + 1).padStart(4, '0')}`;
    return { code, name: `${names[i % names.length]} ${code}`, amount: (i * 97) % 1009 };
  });
}
