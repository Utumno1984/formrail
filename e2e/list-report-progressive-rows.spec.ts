import { expect, test, type Page } from '@playwright/test';
import { expectPlayToPass, gotoStory } from './helpers/story';
import {
  FIXTURE,
  PENDING,
  armFirstFrame,
  expectPending,
  fixtureArgs,
  fixtureRecords,
  firstFrame,
  hold,
  installFrameHold,
  mountButton,
  queued,
  realCodes,
  release,
  releaseUntilComplete,
  scroller,
  spacerInView,
  table,
  unmountButton,
  type FixtureOptions,
} from './helpers/progressive-rows';

// `progressiveRows` (#1112 part 5b): the first rows of a large table at the first commit, a spacer as tall as the
// others, then one block per animation frame, 30 rows and then each block twice the one before (part 5c); a key, a
// scroll, a print or a change of the rows mounts them all at once.
// The tests hold the page's frame callbacks (helpers/progressive-rows.ts) and release them one by one: every "during
// the mount" step first asserts that rows are pending.

const CODES = (n: number) => fixtureRecords(n).map((r) => r.code);

async function open(page: Page, o: FixtureOptions, viewport = { width: 1280, height: 800 }): Promise<void> {
  await installFrameHold(page);
  await page.setViewportSize(viewport);
  await gotoStory(page, FIXTURE, fixtureArgs(o));
}

/** Opens the fixture, holds the frames and mounts the table: rows are pending (asserted). */
async function mountHeld(page: Page, o: FixtureOptions, viewport?: { width: number; height: number }): Promise<void> {
  await open(page, o, viewport);
  await hold(page);
  await mountButton(page).click();
  await expectPending(page);
}

const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el ? `${el.tagName.toLowerCase()}:${el.getAttribute('aria-label') ?? el.textContent ?? ''}` : 'none';
  });

test.describe('progressiveRows', () => {
  const VIEWS = [
    { name: '1280 × 800', viewport: { width: 1280, height: 800 }, rowHeight: 'default' as const },
    { name: '375 × 667', viewport: { width: 375, height: 667 }, rowHeight: 'default' as const },
    { name: '1280 × 2400', viewport: { width: 1280, height: 2400 }, rowHeight: 'default' as const },
    { name: '1280 × 800, 1rem rows', viewport: { width: 1280, height: 800 }, rowHeight: '1rem' as const },
  ];
  for (const view of VIEWS) {
    for (const scrollerKind of ['page', 'box'] as const) {
      test(`the rows in view are real rows at the first paint (${view.name}, ${scrollerKind} scroller)`, async ({ page }) => {
        await open(page, { rows: 200, scroller: scrollerKind, rowHeight: view.rowHeight }, view.viewport);
        await armFirstFrame(page);
        await mountButton(page).click();
        const read = await firstFrame(page);
        // Read in the first frame after the click, before the mount's own frame callbacks: rows are still pending.
        expect(read.pending).toBe(true);
        expect(read.spacerInView).toBe(0);
        expect(read.rows).toBeGreaterThanOrEqual(30);
        expect(read.rows).toBeLessThan(200);
      });
    }
  }

  test('200 rows are complete 3 frames after the first paint', async ({ page }) => {
    await mountHeld(page, { rows: 200, scroller: 'box' });
    const all = CODES(200);
    let previous = await realCodes(page);
    expect(previous).toEqual(all.slice(0, 30));
    const blocks: number[] = [];
    while ((await scroller(page).getAttribute(PENDING)) !== null) {
      expect(await release(page, 1)).toBe(1);
      const now = await realCodes(page);
      // In order, a prefix of the rows.
      expect(now).toEqual(all.slice(0, now.length));
      blocks.push(now.length - previous.length);
      previous = now;
    }
    // Each block twice the one before, from 30; the last one is what is left.
    expect(blocks).toEqual([30, 60, 80]);
    expect(previous).toEqual(all);
    await expect(table(page).locator('tr[data-rop-pending]')).toHaveCount(0);
  });

  test('the footprint does not change while the rows arrive', async ({ page }) => {
    const measure = () =>
      page.evaluate(() => {
        const t = document.querySelector<HTMLTableElement>('table[aria-label="Records"]')!;
        const c = t.parentElement!;
        return {
          scrollHeight: c.scrollHeight,
          clientWidth: c.clientWidth,
          boxHeight: c.getBoundingClientRect().height,
          tableWidth: t.getBoundingClientRect().width,
          bodyHeight: t.tBodies[0]!.getBoundingClientRect().height,
          pitch: t.tBodies[0]!.rows[0]!.getBoundingClientRect().height,
        };
      });
    // The reference: every row at the first commit.
    await open(page, { rows: 200, scroller: 'box', progressive: false });
    await mountButton(page).click();
    await expect(table(page).locator('tbody > tr')).toHaveCount(200);
    const reference = await measure();
    expect(reference.pitch).toBeCloseTo(47, 0);
    expect(Math.abs(reference.bodyHeight - 200 * reference.pitch)).toBeLessThanOrEqual(1);

    await page.evaluate(() => sessionStorage.clear());
    await open(page, { rows: 200, scroller: 'box' });
    await hold(page);
    // Loading first: the box of the container is the same through loading, pending and complete.
    await page.evaluate(() => (window as unknown as { __progressiveFixture: { setStatus: (s: string) => void } }).__progressiveFixture.setStatus('loading'));
    await mountButton(page).click();
    await expect(scroller(page)).toHaveAttribute('aria-busy', 'true');
    const loading = await measure();
    expect(loading.boxHeight).toBe(reference.boxHeight);
    await page.evaluate(() => (window as unknown as { __progressiveFixture: { setStatus: (s: string) => void } }).__progressiveFixture.setStatus('ready'));
    await expectPending(page);
    let frames = 0;
    for (;;) {
      const m = await measure();
      expect({ ...m, pitch: undefined, bodyHeight: undefined }).toEqual({ ...reference, pitch: undefined, bodyHeight: undefined });
      expect(Math.abs(m.bodyHeight - reference.bodyHeight)).toBeLessThanOrEqual(1);
      if ((await scroller(page).getAttribute(PENDING)) === null) break;
      await release(page, 1);
      frames += 1;
      expect(frames).toBeLessThanOrEqual(3);
    }
    expect(frames).toBe(3);
  });

  test('a change of the row height during the mount: the spacer follows it', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    const spacerHeight = () => table(page).locator('tr[data-rop-pending]').evaluate((r) => r.getBoundingClientRect().height);
    expect(Math.abs((await spacerHeight()) - 170 * 47)).toBeLessThanOrEqual(1);
    await scroller(page).evaluate((el) => el.style.setProperty('--rop-list-report-row-height', '1rem'));
    // Pitch 16 + 3 = 19 px: the spacer keeps standing for the 170 pending rows (the `Filler` formula). The real rows of
    // this fixture do not shrink that far (their checkbox is taller than 1rem): only the spacer is asserted.
    await expectPending(page);
    expect(Math.abs((await spacerHeight()) - 170 * 19)).toBeLessThanOrEqual(1);
  });

  test('right to left: the spacer spans every column', async ({ page }) => {
    await mountHeld(page, { rows: 200, dir: 'rtl' });
    const widths = await table(page).evaluate((t: HTMLTableElement) => ({
      table: t.getBoundingClientRect().width,
      spacer: t.querySelector('tr[data-rop-pending] > td')!.getBoundingClientRect().width,
      row: t.tBodies[0]!.rows[0]!.getBoundingClientRect().width,
    }));
    expect(Math.abs(widths.spacer - widths.row)).toBeLessThanOrEqual(1);
    expect(Math.abs(widths.spacer - widths.table)).toBeLessThanOrEqual(1);
  });

  test('a sort during the mount renders the new order complete', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    const header = page.getByRole('columnheader', { name: /Amount/ });
    await header.getByRole('button').click();
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    const direction = await header.getAttribute('aria-sort');
    const sorted = fixtureRecords(200)
      .slice()
      .sort((a, b) => (direction === 'descending' ? b.amount - a.amount : a.amount - b.amount))
      .map((r) => r.code);
    expect(direction === 'ascending' || direction === 'descending').toBe(true);
    // Every row of the new order in the next commit, no frame released: no row of the previous order stays.
    expect(await realCodes(page)).toEqual(sorted);
    await expect(table(page).locator('tr[data-rop-pending]')).toHaveCount(0);
  });

  test('a search during the mount renders its results complete', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    // `fill` types no key: the change of rows alone completes the mount.
    await page.getByRole('searchbox', { name: 'Search' }).fill('REC-01');
    const expected = CODES(200).filter((c) => c.includes('REC-01'));
    await expect.poll(() => realCodes(page)).toEqual(expected);
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    await expect(table(page).locator('tr[data-rop-pending]')).toHaveCount(0);
    expect(expected.length).toBeGreaterThan(30);
  });

  test('a search during the mount that leaves no result shows the no-results state, then a new mount', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    const search = page.getByRole('searchbox', { name: 'Search' });
    await search.fill('nothing matches this');
    await expect(table(page)).toContainText('No results for the current filters');
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    // Back from the no-results state: the body mounts again, the first rows and a spacer.
    await search.fill('');
    await expectPending(page);
    expect(await realCodes(page)).toEqual(CODES(30));
    expect(await releaseUntilComplete(page)).toBe(3);
    expect(await realCodes(page)).toEqual(CODES(200));
  });

  test('Tab and Shift+Tab during the mount reach the next row and the last row', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    // The last control of row 30, focused without scrolling (a scroll would mount everything).
    await table(page)
      .getByRole('button', { name: 'REC-0030', exact: true })
      .evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
    await expectPending(page);
    await page.keyboard.press('Tab');
    await expect(table(page).getByRole('checkbox', { name: 'Select REC-0031' })).toBeFocused();
    await expect(scroller(page)).not.toHaveAttribute(PENDING);

    await unmountButton(page).click();
    await mountButton(page).click();
    await expectPending(page);
    await page.getByRole('button', { name: 'After' }).evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
    await page.keyboard.press('Shift+Tab');
    await expect(table(page).getByRole('button', { name: 'REC-0200', exact: true })).toBeFocused();
    expect(await focused(page)).not.toBe('body:');
  });

  test('a key in a field outside the table completes the mount and keeps the typed text', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    const search = page.getByRole('searchbox', { name: 'Search' });
    await search.evaluate((el: HTMLElement) => el.focus({ preventScroll: true }));
    await page.keyboard.type('REC-00');
    await expect(search).toHaveValue('REC-00');
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    expect(await realCodes(page)).toEqual(CODES(99));
  });

  for (const key of ['Control+f', 'Meta+f', 'F3']) {
    test(`${key} during the mount: every row is in the document before the browser searches`, async ({ page }) => {
      await mountHeld(page, { rows: 200 });
      // A listener on `window` added after the table's: it sees the rows of that keydown.
      await page.evaluate(() => {
        const w = window as unknown as { __rowsAtKey: number[] };
        w.__rowsAtKey = [];
        window.addEventListener(
          'keydown',
          () => w.__rowsAtKey.push(document.querySelectorAll('table[aria-label="Records"] > tbody > tr:not([data-rop-pending])').length),
          true,
        );
      });
      await page.keyboard.press(key);
      expect(await page.evaluate(() => (window as unknown as { __rowsAtKey: number[] }).__rowsAtKey)).toEqual(
        key === 'F3' ? [200] : [30, 200],
      );
      await expect(scroller(page)).not.toHaveAttribute(PENDING);
      expect(await page.evaluate(() => (window as unknown as { find: (s: string) => boolean }).find('Hazel REC-0200'))).toBe(true);
    });
  }

  test('a scroll during the mount shows real rows at the next paint (wheel, scrollTop, page)', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    const queuedBefore = await queued(page);
    await scroller(page).hover();
    await page.mouse.wheel(0, 600);
    // Mounted in the scroll event: no frame of the mount was released.
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    expect(await queued(page)).toBeLessThanOrEqual(queuedBefore);
    expect(await spacerInView(page)).toBe(0);
    expect(await realCodes(page)).toEqual(CODES(200));

    await unmountButton(page).click();
    await mountButton(page).click();
    await expectPending(page);
    await scroller(page).evaluate((el) => {
      el.scrollTop = 5000;
    });
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    expect(await scroller(page).evaluate((el) => el.scrollTop)).toBe(5000);
    expect(await realCodes(page)).toEqual(CODES(200));

    // The page scrolls (no box of its own).
    await page.evaluate(() => sessionStorage.clear());
    await mountHeld(page, { rows: 200, scroller: 'page' });
    await page.mouse.wheel(0, 900);
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    expect(await spacerInView(page)).toBe(0);
    expect(await realCodes(page)).toEqual(CODES(200));
  });

  test('a touch scroll during the mount shows real rows at the next paint @touch', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    const box = (await scroller(page).boundingBox())!;
    // A finger that moves up over the scroller: the content scrolls down.
    const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height - 40), id: 1 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    for (let i = 1; i <= 10; i += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, y: point.y - 20 * i }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    expect(await scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await spacerInView(page)).toBe(0);
    expect(await realCodes(page)).toEqual(CODES(200));
  });

  test('a restored scroll position shows real rows at the first paint', async ({ page }) => {
    await open(page, { rows: 200, restore: true });
    await page.evaluate(() => sessionStorage.clear());
    await mountButton(page).click();
    await expect(table(page).locator('tbody > tr')).toHaveCount(200 + 0);
    await scroller(page).evaluate((el) => {
      el.scrollTop = 6000;
    });
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBe(6000);
    // The unmount saves the position.
    await unmountButton(page).click();
    await hold(page);
    await armFirstFrame(page);
    await mountButton(page).click();
    const read = await firstFrame(page);
    expect(read.scrollTop).toBe(6000);
    expect(read.pending).toBe(false);
    expect(read.spacerInView).toBe(0);
    expect(read.rows).toBe(200);
  });

  test('select all during the mount selects every result', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    await page.getByRole('checkbox', { name: 'Select all results' }).click();
    await expect(page.getByTestId('selected')).toHaveText('200 selected');
    await expectPending(page);
    // The rows mounted so far are checked, and the ones that arrive later mount checked.
    await expect(table(page).getByRole('checkbox', { name: 'Select REC-0030' })).toBeChecked();
    await releaseUntilComplete(page);
    const states = await table(page)
      .locator('tbody input[type="checkbox"]')
      .evaluateAll((boxes) => boxes.map((b) => (b as HTMLInputElement).checked));
    expect(states).toHaveLength(200);
    expect(states.every(Boolean)).toBe(true);
    await expect(page.getByTestId('selected')).toHaveText('200 selected');
  });

  for (const how of ['click', 'tap'] as const) {
    test(`a row selected by ${how} during the mount keeps its state${how === 'tap' ? ' @touch' : ''}`, async ({ page }) => {
      await mountHeld(page, { rows: 200 });
      const box = table(page).getByRole('checkbox', { name: 'Select REC-0002' });
      if (how === 'tap') await box.tap();
      else await box.click();
      await expect(box).toBeChecked();
      // A pointer on a mounted row does not mount the pending rows at once.
      await expectPending(page);
      await expect(page.getByTestId('selected')).toHaveText('1 selected');
      await releaseUntilComplete(page);
      await expect(box).toBeChecked();
      const checked = await table(page)
        .locator('tbody input[type="checkbox"]:checked')
        .evaluateAll((boxes) => boxes.map((b) => b.getAttribute('aria-label')));
      expect(checked).toEqual(['Select REC-0002']);
      await expect(page.getByTestId('selected')).toHaveText('1 selected');
    });
  }

  test('counts and announcements do not follow the mount', async ({ page }) => {
    await open(page, { rows: 200 });
    await hold(page);
    await mountButton(page).click();
    await expectPending(page);
    // Every text the live region takes from now on.
    await page.evaluate(() => {
      const w = window as unknown as { __announced: string[] };
      w.__announced = [];
      const region = document.querySelector('main [aria-live="polite"]')!;
      new MutationObserver(() => w.__announced.push(region.textContent ?? '')).observe(region, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    const announced = () => page.evaluate(() => (window as unknown as { __announced: string[] }).__announced);
    await release(page, 2);
    await expectPending(page);
    expect(await announced()).toEqual([]);
    await page.getByRole('searchbox', { name: 'Search' }).fill('REC-01');
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
    await expect.poll(announced).toEqual(['100 results']);
    // Selection counts all the results, mounted or not.
    await page.getByRole('checkbox', { name: 'Select all results' }).click();
    await expect(page.getByTestId('selected')).toHaveText('100 selected');
    expect(await announced()).toEqual(['100 results']);
  });

  test('printing during the mount prints every row', async ({ page }) => {
    await mountHeld(page, { rows: 200 });
    await page.evaluate(() => {
      const w = window as unknown as { __printed: number[] };
      w.__printed = [];
      // After the table's listener: the rows at the start of the print.
      window.addEventListener('beforeprint', () => w.__printed.push(document.querySelectorAll('table[aria-label="Records"] > tbody > tr:not([data-rop-pending])').length));
    });
    const pdf = await page.pdf();
    expect(pdf.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => (window as unknown as { __printed: number[] }).__printed)).toEqual([200]);
    await expect(scroller(page)).not.toHaveAttribute(PENDING);
  });

  // #1112 part 5c: on by default, the mount also runs in the overlays (a focus trap, a scroll lock, a portal).
  for (const container of ['dialog', 'sheet'] as const) {
    test(`in a ${container}: the rows complete by frames, a key and a scroll mount them all, the focus stays in the panel`, async ({ page }) => {
      const panel = page.getByRole('dialog', { name: `Records in a ${container}` });
      const focusInPanel = () => panel.evaluate((el) => el.contains(document.activeElement));
      const reopen = async () => {
        await page.keyboard.press('Escape');
        await expect(panel).toHaveCount(0);
        // The overlay gives the focus back to its opener in a frame callback, and the frames are held: release them
        // until it has.
        await expect
          .poll(async () => {
            await release(page, 1);
            return mountButton(page).evaluate((el) => el === document.activeElement);
          })
          .toBe(true);
        await mountButton(page).click();
        await expect(panel).toBeVisible();
        await expectPending(page);
      };
      // Frames: the panel opens with the first rows, the others arrive one block per frame, in order.
      await mountHeld(page, { rows: 200, container });
      await expect(panel).toBeVisible();
      await expect.poll(focusInPanel).toBe(true);
      expect(await realCodes(page)).toEqual(CODES(200).slice(0, 30));
      expect(await releaseUntilComplete(page)).toBeLessThanOrEqual(3);
      expect(await realCodes(page)).toEqual(CODES(200));
      await expect(table(page).locator('tbody > tr[data-rop-pending]')).toHaveCount(0);
      expect(await focusInPanel()).toBe(true);

      // A key: Tab mounts every row before it moves the focus, which stays in the panel (its focus trap).
      await reopen();
      const queuedBefore = await queued(page);
      await page.keyboard.press('Tab');
      await expect(scroller(page)).not.toHaveAttribute(PENDING);
      expect(await queued(page)).toBeLessThanOrEqual(queuedBefore);
      expect(await realCodes(page)).toEqual(CODES(200));
      expect(await focusInPanel()).toBe(true);

      // A scroll: the wheel over the table mounts every row, the box scrolls (the panel's scroll lock lets it), and its
      // end is the last row.
      await reopen();
      await scroller(page).hover();
      await page.mouse.wheel(0, 600);
      await expect(scroller(page)).not.toHaveAttribute(PENDING);
      await expect.poll(() => scroller(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await spacerInView(page)).toBe(0);
      expect(await realCodes(page)).toEqual(CODES(200));
      await page.mouse.wheel(0, 20_000);
      await expect.poll(() => scroller(page).evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
      await expect(table(page).getByRole('button', { name: 'REC-0200', exact: true })).toBeInViewport();
      expect(await focusInPanel()).toBe(true);
    });
  }

  for (const docs of ['floorplans-list-report--docs', 'data-listreporttable--docs']) {
    test(`the List Report Docs page says how to wait for the rows (${docs})`, async ({ page }) => {
      await page.goto(`/iframe.html?id=${docs}&viewMode=docs`);
      const content = page.locator('.sbdocs-content');
      const section = content.getByRole('heading', { name: 'Rows that arrive in a few frames' });
      await expect(section).toBeVisible({ timeout: 30_000 });
      // The rendered section, from its heading to the next one: the text a reader of the page gets.
      const text = await section.evaluate((heading) => {
        let out = '';
        for (let el = heading.nextElementSibling; el && !/^H[1-6]$/.test(el.tagName); el = el.nextElementSibling) out += `${el.textContent ?? ''}\n`;
        return out.replace(/\s+/g, ' ');
      });
      for (const needle of [
        // The contract: the first rows, the spacer and its token, what mounts every row at once.
        'mounts the first 30 in the first commit',
        'each block twice the one before',
        'data-rop-pending',
        '--rop-list-report-row-height',
        'rows taller than the token',
        'What mounts every row at once',
        // Find in page from the browser menu, and printing.
        'Find in page from the browser menu',
        'A print from an event handler (a button) has every row',
        'prints only the rows already mounted',
        'in the commit that mounts the table',
        // Server rendering: the first rows and the spacer until the hydration.
        'The HTML of the server has the first 30 rows and the spacer, until the hydration',
        // How to wait: Testing Library, Playwright, fake timers, or the previous behaviour.
        "await waitFor(() => expect(scroller).not.toHaveAttribute('data-rop-rows-pending'))",
        "await expect(scroller).not.toHaveAttribute('data-rop-rows-pending')",
        // Where the scroll container is, where it is not, and data that loads.
        "screen.getByRole('table').parentElement",
        "page.getByRole('table').locator('..')",
        'The attribute is never on the root of ListReport',
        'wait for your first data row first',
        'vi.advanceTimersToNextFrame()',
        'progressiveRows={false}',
      ]) {
        expect(text, needle).toContain(needle);
      }
    });
  }

  test('the Many rows story plays green', async ({ page }) => {
    await expectPlayToPass(page, 'floorplans-list-report--many-rows');
  });

  test('a requestAnimationFrame taken while the Many rows play holds the frames still runs its callbacks after it', async ({ page }) => {
    // A script that reads `requestAnimationFrame` while the play holds the frames keeps the play's function: Playwright
    // does so when its page script is created at that moment, and polls with it. That function must hand its callbacks
    // to the browser once the play is over, or they never run (the play then seems never to end).
    await page.addInitScript(() => {
      const w = window as unknown as { __takenRaf?: typeof requestAnimationFrame };
      const native = window.requestAnimationFrame;
      const timer = setInterval(() => {
        if (window.requestAnimationFrame === native) return;
        w.__takenRaf = window.requestAnimationFrame;
        clearInterval(timer);
      }, 1);
    });
    await expectPlayToPass(page, 'floorplans-list-report--many-rows');
    const ran = await page.evaluate(() => {
      const taken = (window as unknown as { __takenRaf?: typeof requestAnimationFrame }).__takenRaf;
      if (!taken) return 'not taken';
      return new Promise<string>((resolve) => {
        const timer = setTimeout(() => resolve('never ran'), 2_000);
        taken(() => {
          clearTimeout(timer);
          resolve('ran');
        });
      });
    });
    expect(ran).toBe('ran');
  });
});
