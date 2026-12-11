import { expect, test } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectNoHorizontalOverflow } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { VIEWPORTS } from './helpers/viewports';

// #384: Pro/RebaseNotice, the component on its own.
const PLAYGROUND = 'pro-rebasenotice--playground';

test.describe('Pro/RebaseNotice', () => {
  test('the play function passes (resolves both conflicts, the Actions called, the focus kept on a live element)', async ({ page }) => {
    await expectPlayToPass(page, PLAYGROUND);
  });

  for (const [name, width, height] of VIEWPORTS) {
    test(`three conflicts with long values at ${name} width: no horizontal overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, 'pro-rebasenotice--three-conflicts');
      await expect(page.getByRole('list', { name: 'Conflicts' }).getByRole('listitem')).toHaveCount(3);
      await expectNoHorizontalOverflow(page.locator('#storybook-root'));
    });
  }

  test('no a11y violations: applied only, one conflict, three conflicts', async ({ page }) => {
    for (const story of ['applied-only', 'one-conflict', 'three-conflicts']) {
      await gotoStory(page, `pro-rebasenotice--${story}`);
      await expect(page.locator('.rop-pro-rebase-notice')).toBeVisible();
      await expectNoA11yViolations(page);
    }
  });

  test('tone: information with applied changes only, warning with conflicts', async ({ page }) => {
    await gotoStory(page, 'pro-rebasenotice--applied-only');
    await expect(page.locator('.rop-pro-rebase-notice')).toContainText('Information:');
    await gotoStory(page, 'pro-rebasenotice--one-conflict');
    await expect(page.locator('.rop-pro-rebase-notice')).toContainText('Warning:');
  });

  test('more than three applied fields: a real Enter on the summary closes and reopens the list, the focus stays', async ({ page }) => {
    // The play function leaves the list open (it opened it with a click).
    await expectPlayToPass(page, 'pro-rebasenotice--many-applied');
    const summary = page.locator('.rop-pro-rebase-notice summary');
    const details = page.locator('.rop-pro-rebase-notice details');
    await expect(details).toHaveAttribute('open');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(details).not.toHaveAttribute('open');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(details).toHaveAttribute('open');
    await expect(summary).toBeFocused();
    await expect(page.getByRole('list', { name: 'Updated fields' }).getByRole('listitem')).toHaveCount(6);
  });

  test('six applied fields scroll under the default cap (20rem), with the cut inside a row', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await expectPlayToPass(page, 'pro-rebasenotice--many-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    // 6 rows are about 390px, the default cap 20rem = 320px (the rem decides here: 40dvh of 1400 is 560px).
    expect(await list.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(320);
    await expectCutInsideARow(page, 6);
  });

  test('six applied fields with a cap of 30rem on a tall viewport: all rows are visible, nothing scrolls, and the list is not a tab stop', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await gotoStory(page, 'pro-rebasenotice--many-applied');
    await page.addStyleTag({ content: ':root { --rop-pro-rebase-applied-max-height: 30rem; }' });
    const list = page.getByRole('list', { name: 'Updated fields' });
    const rows = list.getByRole('listitem');
    await expect(rows).toHaveCount(6);
    await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(false);
    for (let i = 0; i < 6; i++) await expect(rows.nth(i)).toBeInViewport();
    // The cap always applies (overflow auto): a list that fits simply has nothing to scroll.
    expect(await list.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
    await expect(list).not.toHaveAttribute('tabindex');
    await expect(list).not.toHaveAttribute('data-more');
  });

  test('beyond the threshold the list scrolls, signals the hidden rows, and is a tab stop only while it scrolls', async ({ page }) => {
    await expectPlayToPass(page, 'pro-rebasenotice--beyond-scroll-threshold');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expect(list.getByRole('listitem')).toHaveCount(16);
    await expect(list).toHaveAttribute('tabindex', '0');
    await expect(list).toHaveAttribute('data-more', '');
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(true);
    expect(await list.evaluate((el) => getComputedStyle(el).maskImage)).toContain('linear-gradient');
    // The cut is at or below the default cap (20rem) or 40% of the viewport, within one row pitch of it, and inside a row.
    const cut = await list.evaluate((el) => ({ shown: el.clientHeight, cap: 20 * parseFloat(getComputedStyle(document.documentElement).fontSize), viewport: window.innerHeight }));
    const limit = Math.min(cut.cap, cut.viewport * 0.4);
    expect(cut.shown).toBeLessThanOrEqual(limit + 1);
    expect(cut.shown).toBeGreaterThan(limit - 70);
    await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(list).not.toHaveAttribute('data-more');
    await expect(list).toHaveAttribute('tabindex', '0');
  });
  test('twelve fields on a short viewport (375x667): the height cap applies, the list is a tab stop and signals hidden rows', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'pro-rebasenotice--twelve-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expect(list.getByRole('listitem')).toHaveCount(12);
    await expect(list).toHaveAttribute('tabindex', '0');
    await expect(list).toHaveAttribute('data-more', '');
    const { shown, scroll } = await list.evaluate((el) => ({ shown: el.clientHeight, scroll: el.scrollHeight }));
    expect(scroll).toBeGreaterThan(shown);
    // 40dvh of 667 is 267px, less than 20rem: the viewport decides here.
    expect(shown).toBeLessThanOrEqual(667 * 0.4 + 1);
  });

  test('twelve fields on a tall viewport (1280x1400): the cut falls visibly inside a row, never a few pixels short of a row end', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1400 });
    await gotoStory(page, 'pro-rebasenotice--twelve-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    const geometry = await list.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const rows = [...el.querySelectorAll('li:not([aria-hidden])')].map((li) => li.getBoundingClientRect());
      return { scrolls: el.scrollHeight > el.clientHeight + 1, bottom: box.bottom, rows: rows.map((r) => [r.top, r.bottom]) };
    });
    expect(geometry.scrolls).toBe(true);
    // Some row straddles the bottom edge with at least 8px on both sides: the cut is visible, not a sliver.
    expect(geometry.rows.some(([top = 0, bottom = 0]) => top < geometry.bottom - 8 && bottom > geometry.bottom + 8)).toBe(true);
    await expect(list).toHaveAttribute('tabindex', '0');
  });

  /**
   * A change made at run time that moves the rows: a style sheet (`css`), or an inline style property on the element
   * that matches `selector` (on its parent with `parent`).
   */
  type RowChange = { css: string } | { selector: string; parent?: boolean; property: string; value: string };

  /**
   * When the list scrolls, a row straddles its bottom edge with at least a third of the row on each side, and at least half a row is hidden.
   *
   * With `change`, the change is made in the page and the geometry is read in the same `evaluate`, with no round trip
   * to the test runner in between (a round trip can last longer than a frame): the cut must be right in the second
   * frame after the change. The list's ResizeObserver sees the moved rows in the first rendering update after the
   * change (frame 1) and the list re-measures in frame 2; it never measures inside the observer callback, because
   * resizing the list there would raise the browser's "ResizeObserver loop" error (see `AppliedList`). The read runs in
   * a task posted from the test's own frame-2 callback, which is registered in frame 1 before the list's, so the read
   * comes after every frame-2 callback, the list's included. That task normally runs before frame 3, but this is not
   * guaranteed under load; when it does not, the test cannot turn red by mistake: it only lets a re-measure that
   * happens one frame later survive the check now and then. A read right after the change, with
   * no frame at all, would see the rows moved and the previous cut: no browser runs an observer synchronously.
   */
  const expectCutInsideARow = async (page: import('@playwright/test').Page, count: number, change?: RowChange) => {
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expect(list.getByRole('listitem')).toHaveCount(count);
    const g = await list.evaluate(
      (el, change) =>
        new Promise<{ scrolls: boolean; excess: number; shown: number; top: number; fade: number; bottom: number; rows: [number, number][] }>((resolve) => {
          const read = () => {
            const box = el.getBoundingClientRect();
            // Layout lengths (scrollHeight, the fade) are in CSS px; rects are zoomed or scaled when an ancestor says so.
            const ratio = (el as HTMLElement).offsetHeight > 0 ? box.height / (el as HTMLElement).offsetHeight : 1;
            return {
              scrolls: el.scrollHeight > el.clientHeight + 1,
              excess: (el.scrollHeight - el.clientHeight) * ratio,
              shown: box.height,
              top: box.top,
              fade: Number(/calc\(100% - ([\d.]+)px\)/.exec(getComputedStyle(el).maskImage)?.[1]) * ratio,
              bottom: box.bottom,
              rows: [...el.querySelectorAll('li:not([aria-hidden])')].map((li) => {
                const r = li.getBoundingClientRect();
                return [r.top, r.bottom] as [number, number];
              }),
            };
          };
          if (change === null) {
            resolve(read());
            return;
          }
          if ('css' in change) {
            const style = document.createElement('style');
            style.textContent = change.css;
            document.head.append(style);
          } else {
            const target = document.querySelector<HTMLElement>(change.selector)!;
            (change.parent ? target.parentElement! : target).style.setProperty(change.property, change.value);
          }
          // Frame 1, frame 2, then a task: after the frame-2 callbacks, before frame 3.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const channel = new MessageChannel();
              channel.port1.onmessage = () => resolve(read());
              channel.port2.postMessage(null);
            }),
          );
        }),
      change ?? null,
    );
    expect(g.scrolls).toBe(true);
    const row = g.rows.find(([top, bottom]) => top < g.bottom && bottom > g.bottom)!;
    expect(row).toBeDefined();
    const height = row[1] - row[0];
    expect(g.bottom - row[0]).toBeGreaterThanOrEqual(height / 3);
    expect(row[1] - g.bottom).toBeGreaterThanOrEqual(height / 3);
    // The edge is at the middle of that row (to the pixel), not merely somewhere inside it.
    expect(Math.abs(g.bottom - row[0] - height / 2)).toBeLessThanOrEqual(2);
    expect(g.excess).toBeGreaterThanOrEqual(height / 2 - 1);
    // Every whole row is at full contrast: the fade starts below the last whole row (the mask is opaque down to there).
    const fadeStart = g.shown - g.fade;
    const lastWhole = g.rows.filter(([, bottom]) => bottom <= g.bottom).at(-1)!;
    expect(lastWhole[1] - g.top).toBeLessThanOrEqual(fadeStart + 1);
    await expect(list).toHaveAttribute('tabindex', '0');
    await expect(list).toHaveAttribute('data-more', '');
  };

  /** Records the "ResizeObserver loop" errors of the page: an `error` event on the window, not a console message. Call before `gotoStory`. */
  const trackResizeObserverLoops = (page: import('@playwright/test').Page) =>
    page.addInitScript(() => {
      const w = window as unknown as { __ropResizeObserverLoops: string[] };
      w.__ropResizeObserverLoops = [];
      window.addEventListener('error', (event) => {
        if (/ResizeObserver loop/.test(event.message)) w.__ropResizeObserverLoops.push(event.message);
      });
    });

  /** No "ResizeObserver loop" error so far, two frames later (fails as well when `trackResizeObserverLoops` was not installed). */
  const expectNoResizeObserverLoop = async (page: import('@playwright/test').Page) => {
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    expect(await page.evaluate(() => (window as unknown as { __ropResizeObserverLoops?: string[] }).__ropResizeObserverLoops ?? null)).toEqual([]);
  };

  test('seven fields on 1366x652 (40dvh = 261px decides): the cut goes through the middle of a row', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 652 });
    await gotoStory(page, 'pro-rebasenotice--seven-applied');
    await expectCutInsideARow(page, 7);
  });

  test('ten fields on 1280x945 (20rem = 320px decides): the cut goes through the middle of a row', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await expectCutInsideARow(page, 10);
  });

  test('labels on two lines (375x667): taller rows, the cut still goes through the middle of a row', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, 'pro-rebasenotice--wrapped-labels');
    const rowHeight = await page.locator('.rop-pro-rebase-notice__applied li:not([aria-hidden])').first().evaluate((li) => li.getBoundingClientRect().height);
    // A row with single-line label and values is 44px: this one wraps.
    expect(rowHeight).toBeGreaterThan(55);
    await expectCutInsideARow(page, 9);
  });

  test('the cut follows a viewport resize (40dvh decides at each size): still inside a row, growing and shrinking with it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expectCutInsideARow(page, 10);
    const small = await list.evaluate((el) => el.clientHeight);
    expect(small).toBeLessThanOrEqual(600 * 0.4 + 1);
    await page.setViewportSize({ width: 1280, height: 780 });
    await expect.poll(() => list.evaluate((el) => el.clientHeight)).toBeGreaterThan(small);
    await expectCutInsideARow(page, 10);
    await page.setViewportSize({ width: 1280, height: 420 });
    await expect.poll(() => list.evaluate((el) => el.clientHeight)).toBeLessThan(small);
    await expectCutInsideARow(page, 10);
  });

  test('the list keeps the focus when it stops scrolling under it, and loses the tab stop on blur', async ({ page }) => {
    // Only the custom property changes (no viewport change): a cap that goes UP must be noticed by the list.
    // 3000px tall: 40dvh is 1200px, so the 20rem default decides, and a 1000rem value is limited by the viewport to 1200px.
    await page.setViewportSize({ width: 1280, height: 3000 });
    await gotoStory(page, 'pro-rebasenotice--twelve-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expect(list).toHaveAttribute('tabindex', '0');
    await list.focus();
    await expect(list).toBeFocused();
    await page.addStyleTag({ content: ':root { --rop-pro-rebase-applied-max-height: 1000rem; }' });
    await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(false);
    await expect(list).toBeFocused();
    await expect(list).toHaveAttribute('tabindex', '0');
    await list.evaluate((el) => el.blur());
    await expect(list).not.toHaveAttribute('tabindex');
    await expect(list).not.toHaveAttribute('data-more');
  });

  test('a lower cap (only the custom property changes) applies at once and the cut stays inside a row', async ({ page }) => {
    await trackResizeObserverLoops(page);
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await expectCutInsideARow(page, 10);
    // The stylesheet clamps the height at once; the cut moves to the middle of a row once the list has re-measured.
    await expectCutInsideARow(page, 10, { css: ':root { --rop-pro-rebase-applied-max-height: 12rem; }' });
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expect.poll(() => list.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(192);
    await expectNoResizeObserverLoop(page);
  });

  test('a higher cap (only the custom property changes) is noticed: the list grows, and stops scrolling when it fits', async ({ page }) => {
    // 3000px tall: 40dvh is 1200px, the custom property decides until the content (about 800px) fits under it.
    await page.setViewportSize({ width: 1280, height: 3000 });
    await gotoStory(page, 'pro-rebasenotice--twelve-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expectCutInsideARow(page, 12);
    const before = await list.evaluate((el) => el.clientHeight);
    expect(before).toBeLessThanOrEqual(320);
    await page.addStyleTag({ content: ':root { --rop-pro-rebase-applied-max-height: 30rem; }' });
    await expect.poll(() => list.evaluate((el) => el.clientHeight)).toBeGreaterThan(before);
    await expectCutInsideARow(page, 12);
    await page.addStyleTag({ content: ':root { --rop-pro-rebase-applied-max-height: 1000rem; }' });
    await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(false);
    await expect(list).not.toHaveAttribute('tabindex');
  });

  test('rows that change height with no text change (a style sheet, a font size) keep the cut inside a row', async ({ page }) => {
    await trackResizeObserverLoops(page);
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await expectCutInsideARow(page, 10);
    await expectCutInsideARow(page, 10, { css: '.rop-pro-rebase-notice__item { padding-block: 1.1rem; }' });
    await expectCutInsideARow(page, 10, { css: '.rop-pro-rebase-notice__item { font-size: 1.4rem; }' });
    await expectNoResizeObserverLoop(page);
  });

  test('a gap that changes at run time keeps the cut inside a row (the gap is part of the observed content)', async ({ page }) => {
    await trackResizeObserverLoops(page);
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await expectCutInsideARow(page, 10);
    await expectCutInsideARow(page, 10, { css: '.rop-pro-rebase-notice__applied { row-gap: 2.4rem; }' });
    await expectCutInsideARow(page, 10, { css: '.rop-pro-rebase-notice__applied { row-gap: 1.3rem; }' });
    await expectNoResizeObserverLoop(page);
  });

  test('a container that gets narrower (no window resize) wraps the rows, and the cut still falls inside a row', async ({ page }) => {
    await trackResizeObserverLoops(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, 'pro-rebasenotice--wrapped-labels');
    const rowBefore = await page.locator('.rop-pro-rebase-notice__applied li:not([aria-hidden])').first().evaluate((li) => li.getBoundingClientRect().height);
    // The rows wrap at once (layout). This checks that the cut stays inside a row after the narrowing, but it does NOT
    // detect a list that never re-measures: with this fixture the stale cut sits about 1 px from the row centre
    // (0 px when re-measured), inside the tolerance (see #862).
    await expectCutInsideARow(page, 9, { selector: '.rop-pro-rebase-notice', property: 'width', value: '380px' });
    await expect
      .poll(() => page.locator('.rop-pro-rebase-notice__applied li:not([aria-hidden])').first().evaluate((li) => li.getBoundingClientRect().height))
      .toBeGreaterThan(rowBefore + 10);
    await expectNoResizeObserverLoop(page);
  });

  test('a CSS zoom on an ancestor (1.25): the cut still falls inside a row', async ({ page }) => {
    await trackResizeObserverLoops(page);
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    // The zoom applies at once (layout). A re-measure is not required here: the snap is in CSS px and a zoom does not
    // change the layout, so the cut stays inside a row even if the list never re-measures.
    await expectCutInsideARow(page, 10, { selector: '.rop-pro-rebase-notice', parent: true, property: 'zoom', value: '1.25' });
    await expect.poll(() => page.evaluate(() => (document.querySelector('.rop-pro-rebase-notice')!.parentElement as HTMLElement).style.zoom)).toBe('1.25');
    await expectNoResizeObserverLoop(page);
  });

  test('a transform scale(.6) on an ancestor: the cut still falls inside a row', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await page.evaluate(() => {
      const parent = document.querySelector('.rop-pro-rebase-notice')!.parentElement as HTMLElement;
      parent.style.transform = 'scale(.6)';
      parent.style.transformOrigin = 'top left';
      // A transform changes no layout size, so no observer fires: a resize makes the list measure under the scale.
      window.dispatchEvent(new Event('resize'));
    });
    await expectCutInsideARow(page, 10);
  });

  test('a lower cap applies synchronously: right after the custom property changes, the list is already within it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await expectCutInsideARow(page, 10);
    const height = await page.evaluate(() => {
      document.documentElement.style.setProperty('--rop-pro-rebase-applied-max-height', '8rem');
      // Same task, no frame in between: the stylesheet alone (the snap is clamped by min()) must already respect the new cap.
      return (document.querySelector('.rop-pro-rebase-notice__applied') as HTMLElement).clientHeight;
    });
    expect(height).toBeLessThanOrEqual(128);
  });

  test('the details closed, a viewport resize, then opened again: the cut falls inside a row', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 945 });
    await gotoStory(page, 'pro-rebasenotice--ten-applied');
    await expectCutInsideARow(page, 10);
    const summary = page.locator('.rop-pro-rebase-notice summary');
    await summary.click();
    await expect(page.locator('.rop-pro-rebase-notice details')).not.toHaveAttribute('open');
    await page.setViewportSize({ width: 1280, height: 700 });
    await summary.click();
    await expect(page.locator('.rop-pro-rebase-notice details')).toHaveAttribute('open', '');
    await expectCutInsideARow(page, 10);
  });

  test('four fields on a wide viewport (1440): nothing is cut, the list is not a tab stop', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoStory(page, 'pro-rebasenotice--four-applied');
    const list = page.getByRole('list', { name: 'Updated fields' });
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(false);
    await expect(list).not.toHaveAttribute('tabindex');
    await expect(list).not.toHaveAttribute('data-more');
  });

  test('the focus ring of the scrolling list is visible while rows are hidden (the fade mask must not clip it)', async ({ page }) => {
    await gotoStory(page, 'pro-rebasenotice--beyond-scroll-threshold');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await expect(list).toHaveAttribute('data-more', '');
    const ring = page.locator('.rop-pro-rebase-notice__applied-ring');
    const box = (await ring.boundingBox())!;
    // The strip between the left edge of the wrapper and the list, where the 2px ring (inside the wrapper) is drawn.
    const clip = { x: box.x, y: box.y + 40, width: 6, height: 200 };
    const before = await page.screenshot({ clip });
    await list.focus();
    await expect(list).toBeFocused();
    await expect(list).toHaveAttribute('data-more', '');
    const after = await page.screenshot({ clip });
    expect(after.equals(before)).toBe(false);
    expect(await list.evaluate((el) => getComputedStyle(el).maskImage)).toContain('linear-gradient');
    expect(await ring.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');
    expect(await list.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
  });

  test('the fade covers only the cut row: it starts at the top of that row, not 72px above the edge', async ({ page }) => {
    await gotoStory(page, 'pro-rebasenotice--beyond-scroll-threshold');
    const list = page.getByRole('list', { name: 'Updated fields' });
    const m = await list.evaluate((el) => {
      const mask = getComputedStyle(el).maskImage;
      const box = el.getBoundingClientRect();
      const cut = [...el.querySelectorAll('li:not([aria-hidden])')].map((li) => li.getBoundingClientRect()).find((r) => r.top < box.bottom && r.bottom > box.bottom)!;
      return { mask, shown: el.clientHeight, cutTop: cut.top - box.top, cutHeight: cut.height };
    });
    expect(m.mask).toContain('linear-gradient');
    const px = Number(/calc\(100% - ([\d.]+)px\)/.exec(m.mask)?.[1]);
    expect(Math.abs(px - (m.shown - m.cutTop))).toBeLessThanOrEqual(1);
    expect(px).toBeLessThan(m.cutHeight);
  });

  test('a consumer value of --rop-pro-rebase-applied-fade wins over the measured one', async ({ page }) => {
    await gotoStory(page, 'pro-rebasenotice--beyond-scroll-threshold');
    const list = page.getByRole('list', { name: 'Updated fields' });
    await page.addStyleTag({ content: ':root { --rop-pro-rebase-applied-fade: 10px; }' });
    await expect.poll(() => list.evaluate((el) => getComputedStyle(el).maskImage)).toContain('calc(100% - 10px)');
  });

  test.describe('coarse pointer', () => {
    test.use({ hasTouch: true, isMobile: true });
    test('the summary takes the touch over its whole 44px box', async ({ page }) => {
      await gotoStory(page, 'pro-rebasenotice--beyond-scroll-threshold');
      const summary = page.locator('.rop-pro-rebase-notice summary');
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      const box = (await summary.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      for (const y of [box.y + 2, box.y + box.height - 2]) {
        const hit = await page.evaluate(([x, yy]) => !!document.elementFromPoint(x!, yy!)?.closest('summary'), [box.x + 20, y]);
        expect(hit).toBe(true);
      }
    });

    test('a tap near the top and the bottom edge of the summary opens and closes the details', async ({ page }) => {
      await gotoStory(page, 'pro-rebasenotice--four-applied');
      const details = page.locator('.rop-pro-rebase-notice details');
      const summary = page.locator('.rop-pro-rebase-notice summary');
      await expect(details).toHaveAttribute('open', '');
      const box = (await summary.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      await page.touchscreen.tap(box.x + 20, box.y + 3);
      await expect(details).not.toHaveAttribute('open');
      const closed = (await summary.boundingBox())!;
      await page.touchscreen.tap(closed.x + 20, closed.y + closed.height - 3);
      await expect(details).toHaveAttribute('open', '');
    });

    test('the 44px box overlaps nothing: the title above and the first row below are not taken by the summary', async ({ page }) => {
      await gotoStory(page, 'pro-rebasenotice--beyond-scroll-threshold');
      const summary = page.locator('.rop-pro-rebase-notice summary');
      const box = (await summary.boundingBox())!;
      const firstRow = (await page.locator('.rop-pro-rebase-notice__applied li:not([aria-hidden])').first().boundingBox())!;
      const title = (await page.getByText('This invoice was updated while you were editing.').first().boundingBox())!;
      const hits = await page.evaluate(
        ([x, yRow, yTitle]) => [yRow, yTitle].map((y) => !!document.elementFromPoint(x!, y!)?.closest('summary')),
        [box.x + 20, firstRow.y + 1, title.y + title.height - 1],
      );
      expect(hits).toEqual([false, false]);
      expect(box.y + box.height).toBeLessThanOrEqual(firstRow.y);
      expect(box.y).toBeGreaterThanOrEqual(title.y + title.height);
    });
  });
});
