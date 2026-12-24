import { expect, test, type Locator, type Page } from '@playwright/test';

// #1112, part 7: on the showcase Docs pages (Free and Pro) a story mounts when its block comes near the viewport
// (`docsLazyMount`, packages/core/src/showcase/docs-lazy-mount.tsx); until then its block holds a placeholder of the
// story's height. Every position or focus is read once the layout is stable (two equal readings in a row), never
// after a fixed sleep; the one fixed wait is the deep link's "two seconds later", which is the criterion itself.
//
// The story that focuses an element when it mounts is a fixture (`Internal/DocsLazyMountFixture`, same decorator):
// no showcase story does that at mount.

const PAGES = [
  { name: 'Free showcase', docs: 'showcase-record-editing--docs', deep: 'showcase-record-editing--sales-order-list-to-record' },
  { name: 'Pro showcase', docs: 'pro-showcase-record-editing-integrity--docs', deep: 'pro-showcase-record-editing-integrity--sales-order-conflicts' },
];
const FIXTURE = 'internal-docslazymountfixture--docs';
/** `DOCS_LAZY_MARGIN`: how far below the viewport a block still mounts at load. */
const MARGIN = 200;

const stories = (page: Page): Locator => page.locator('.sbdocs-content .sb-story');

/** Two equal readings in a row of `read` (no fixed sleep), then the value. */
async function stable<T>(read: () => Promise<T>, timeout = 60_000): Promise<T> {
  let last = JSON.stringify(await read());
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await read());
        const same = now === last;
        last = now;
        return same;
      },
      { timeout, intervals: [100, 200, 250] },
    )
    .toBe(true);
  return JSON.parse(last) as T;
}

/** Every story block of the page, in document order: its id, top (page coordinate), height and whether it is mounted. */
const readBlocks = (page: Page) =>
  stories(page).evaluateAll((els) =>
    els.map((el) => {
      const box = el.getBoundingClientRect();
      const anchor = el.closest('[id^="anchor--"]')?.id ?? '';
      return { id: el.id, anchor, top: box.top + window.scrollY, height: box.height, mounted: !el.querySelector('[data-docs-lazy-placeholder]') };
    }),
  );

/**
 * Opens a Docs page and waits until Storybook has rendered every story block (a placeholder or the story: Storybook
 * renders the blocks of a page one after the other), with a stable layout.
 */
async function openDocs(page: Page, id: string, hash = '') {
  await page.goto(`/iframe.html?id=${id}&viewMode=docs${hash}`);
  await page.waitForSelector('.sbdocs-content', { timeout: 30_000 });
  await expect
    .poll(() => stories(page).evaluateAll((els) => els.length > 0 && els.every((el) => !!el.firstElementChild?.firstElementChild || !!el.querySelector('[data-docs-lazy-placeholder]'))), {
      timeout: 120_000,
    })
    .toBe(true);
  return stable(() => readBlocks(page));
}

const blockOf = (page: Page, id: string): Locator => page.locator(`.sbdocs-content [id="${id}"]`);
const mounted = (block: Locator) => block.evaluate((el) => !el.querySelector('[data-docs-lazy-placeholder]'));
const scrollY = (page: Page) => page.evaluate(() => window.scrollY);

for (const docs of PAGES) {
  test.describe(`${docs.name} Docs page: stories mounted when they come into view (#1112)`, () => {
    test('every story block keeps its height when its story mounts', async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const atLoad = await openDocs(page, docs.docs);
      const view = page.viewportSize()!;
      // At load, only the stories near the viewport: every block that intersects it is mounted, none far below.
      expect(atLoad.filter((b) => b.top < view.height).every((b) => b.mounted)).toBe(true);
      expect(atLoad.filter((b) => b.top > view.height + MARGIN).some((b) => b.mounted)).toBe(false);
      expect(atLoad.filter((b) => !b.mounted).length).toBeGreaterThan(5);
      const declared = await declaredHeights(page, atLoad);
      // Nothing mounted: every placeholder is as tall as the CSS height its story declares.
      await expectPlaceholders(page, atLoad, declared);
      // Mounted (the first two blocks, one in the middle, the last, every block declaring a height of its own): as tall
      // as before. A full scroll would mount every copy again, the cost this part removes; the per-block guarantee is in
      // the wrapper's unit tests.
      const picked = sample(atLoad, declared);
      await release(page);
      await expectHeightsKept(page, picked, declared);
      // The window resized after load (the edge case of the ticket), to the phone viewport: the placeholders and the
      // mounted stories follow the new size by themselves (the same CSS height).
      await page.setViewportSize({ width: 375, height: 667 });
      const small = await stable(() => readBlocks(page));
      await expectPlaceholders(page, small, declared);
      await expectHeightsKept(page, small.filter((b) => picked.some((p) => p.id === b.id)), declared);
    });

    test('the listed source files are highlighted only near the viewport, with the same text and height', async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      await openDocs(page, docs.docs);
      const listed = page.locator('.sbdocs-content [data-listed-source]');
      const read = () =>
        listed.evaluateAll((els) =>
          els.map((el) => ({
            state: el.getAttribute('data-listed-source'),
            text: el.querySelector('pre')?.innerText ?? '',
            height: el.getBoundingClientRect().height,
            nodes: el.querySelectorAll('*').length,
          })),
        );
      const atLoad = await stable(read);
      expect(atLoad.length).toBeGreaterThan(1);
      // At the bottom of the page, far from the viewport at load: the code as plain text (find-in-page sees it).
      for (const s of atLoad) {
        expect(s.state).toBe('plain');
        expect(s.text.length).toBeGreaterThan(100);
      }
      await release(page);
      for (let i = 0; i < atLoad.length; i++) {
        await listed.nth(i).scrollIntoViewIfNeeded();
        await expect(listed.nth(i)).toHaveAttribute('data-listed-source', 'highlighted', { timeout: 30_000 });
      }
      // Highlighted: the same text in a block of the same height, a node per token.
      const after = await stable(read);
      expect(after).toHaveLength(atLoad.length);
      after.forEach((s, i) => {
        expect(s.text, `file ${i}`).toBe(atLoad[i]!.text);
        expect(Math.abs(s.height - atLoad[i]!.height), `file ${i}: ${atLoad[i]!.height}px plain, ${s.height}px highlighted`).toBeLessThanOrEqual(1);
        expect(s.nodes, `file ${i}`).toBeGreaterThan(atLoad[i]!.nodes * 3);
      });
    });

    test('a listed source file that turns highlighted in view moves nothing and keeps the focus on its control', async ({ page }) => {
      test.setTimeout(240_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.addInitScript(recordShifts);
      await openDocs(page, docs.docs);
      await release(page);
      const listed = page.locator('.sbdocs-content [data-listed-source]');
      const count = await listed.count();
      expect(count).toBeGreaterThan(1);
      const from = await page.evaluate(() => performance.now());
      // The keyboard on a control of a plain block ("Copy", its second one after the code's scroll area): the focus
      // brings the block into view, it turns highlighted, and the same control of the new block has the focus.
      const last = listed.nth(count - 1);
      expect(await last.getAttribute('data-listed-source')).toBe('plain');
      await last.evaluate((el) => {
        const copy = [...el.querySelectorAll<HTMLElement>('a[href],button,[tabindex]')].filter((c) => c.tabIndex >= 0)[1]!;
        if (copy.textContent !== 'Copy') throw new Error(`the second control is "${copy.textContent}"`);
        copy.focus();
      });
      await expect(last).toHaveAttribute('data-listed-source', 'highlighted', { timeout: 30_000 });
      await expect
        .poll(() => last.evaluate((el) => el.contains(document.activeElement) && document.activeElement?.textContent === 'Copy'), { timeout: 10_000 })
        .toBe(true);
      // Every other block brought into view by the page's scroll, its top at 300px: it turns highlighted in view.
      for (let i = 0; i < count - 1; i++) {
        const block = listed.nth(i);
        await block.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 300));
        await expect(block).toHaveAttribute('data-listed-source', 'highlighted', { timeout: 30_000 });
        await stable(() => block.evaluate((el) => el.getBoundingClientRect().top));
      }
      expect(await unprompted(page, from)).toEqual([]);
    });

    test('scrolling and jumping to a story produce no layout shift', async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.addInitScript(() => {
        const w = window as unknown as { __shifts: { value: number; at: number; input: boolean }[] };
        w.__shifts = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; startTime: number; hadRecentInput: boolean }[]) {
            w.__shifts.push({ value: e.value, at: e.startTime, input: e.hadRecentInput });
          }
        }).observe({ type: 'layout-shift', buffered: true });
      });
      const blocks = await openDocs(page, docs.docs);
      const from = await page.evaluate(() => performance.now());
      // From the top, with the wheel, one step at a time, over the first six blocks: each mounts on the way.
      const sixth = blocks[Math.min(5, blocks.length - 1)]!;
      expect(blocks.slice(0, 6).some((b) => !b.mounted)).toBe(true);
      // Over the page's own margin, not over a story: a story's list scrolls in a container of its own.
      await page.mouse.move(8, 400);
      while ((await scrollY(page)) < sixth.top + sixth.height) {
        const before = await scrollY(page);
        await page.mouse.wheel(0, 700);
        // A wheel step is applied a little later on a busy machine: wait until the page moved.
        await expect.poll(() => scrollY(page), { timeout: 10_000 }).not.toBe(before);
        await stable(() => scrollY(page));
      }
      const scrolled = await stable(() => readBlocks(page));
      expect(scrolled.slice(0, 6).every((b) => b.mounted)).toBe(true);
      // Then a jump to the anchor of the last story, not mounted yet.
      const last = scrolled.at(-1)!;
      expect(last.mounted).toBe(false);
      expect(last.anchor).toMatch(/^anchor--/);
      await page.evaluate((a) => (location.hash = `#${a}`), last.anchor);
      await expect.poll(() => mounted(blockOf(page, last.id)), { timeout: 60_000 }).toBe(true);
      await stable(() => readBlocks(page));
      const shifts = await page.evaluate((t) => (window as unknown as { __shifts: { value: number; at: number; input: boolean }[] }).__shifts.filter((s) => s.at >= t && !s.input), from);
      expect(shifts.reduce((sum, s) => sum + s.value, 0)).toBe(0);
    });

    test("Tab reaches every story's controls in order", async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const blocks = await openDocs(page, docs.docs);
      // The first four stories, some of them not mounted yet (the per-block guarantee is in the wrapper's unit tests).
      const first = blocks.slice(0, 4);
      expect(first.some((b) => !b.mounted)).toBe(true);
      // From the top of the page, with Tab only between the stories.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const entered: { id: string; first: boolean }[] = [];
      for (let presses = 0; presses < 200 && entered.length < first.length; presses++) {
        await page.keyboard.press('Tab');
        const where = await focusedStop(page);
        if (!where || entered.at(-1)?.id === where.id) continue;
        entered.push({ id: where.id, first: where.index === 0 });
        // What is inside a story is the story's own business: on to the block's own last control, its "Show code",
        // except in the last one, where Shift+Tab starts from its first control.
        if (entered.length < first.length) {
          await page.evaluate((id) => {
            document.getElementById(id)?.closest('[id^="anchor--"]')?.querySelector<HTMLElement>('.docblock-code-toggle')?.focus();
          }, where.id);
        }
      }
      expect(entered.map((e) => e.id)).toEqual(first.map((b) => b.id));
      expect(entered.filter((e) => !e.first).map((e) => e.id)).toEqual([]);
      // Shift+Tab from the first control of a mounted story: past the block's own Docs controls, the last control of the
      // story before it.
      let back: Awaited<ReturnType<typeof focusedStop>> = null;
      for (let presses = 0; presses < 50; presses++) {
        await page.keyboard.press('Shift+Tab');
        back = await focusedStop(page);
        if (back && back.id !== first[3]!.id) break;
      }
      expect(back?.id).toBe(first[2]!.id);
      expect(back && back.index === back.count - 1).toBe(true);
    });

    test('a deep link to a story lands on it and stays', async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const anchor = `anchor--${docs.deep}`;
      await page.goto(`/iframe.html?id=${docs.docs}&viewMode=docs#${anchor}`);
      const target = page.locator(`[id="${anchor}"] .sb-story`);
      await expect.poll(() => target.evaluate((el) => !!el.firstElementChild && !el.querySelector('[data-docs-lazy-placeholder]')), { timeout: 120_000 }).toBe(true);
      const top = await stable(() => target.evaluate((el) => Math.round(el.getBoundingClientRect().top)));
      const height = page.viewportSize()!.height;
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThan(height);
      await page.waitForTimeout(2_000);
      const later = await target.evaluate((el) => el.getBoundingClientRect().top);
      expect(Math.abs(later - top)).toBeLessThanOrEqual(1);
    });

    test('a mounted story keeps its state when scrolled away and back', async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const blocks = await openDocs(page, docs.docs);
      // Same precondition as the other tests: a real gesture before scripted scrolls (Docs scroll guard, #663).
      await release(page);
      // The first story not mounted at load whose copy shows a list: open a record in it.
      const candidates = blocks.filter((b) => !b.mounted);
      let block: Locator | null = null;
      for (const b of candidates) {
        const el = blockOf(page, b.id);
        await el.scrollIntoViewIfNeeded();
        await expect.poll(() => mounted(el), { timeout: 60_000 }).toBe(true);
        if (await el.locator('a[data-record-id]').first().isVisible({ timeout: 15_000 }).catch(() => false)) {
          block = el;
          break;
        }
      }
      expect(block, 'a copy with a list').not.toBeNull();
      const link = block!.locator('a[data-record-id]').first();
      const number = (await link.textContent()) ?? '';
      await link.click();
      await expect(block!.getByRole('heading', { level: 1 })).toHaveText(number);
      // Far away (the bottom of the page, well past the margin) and back.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await stable(() => scrollY(page));
      expect(await block!.evaluate((el) => el.getBoundingClientRect().bottom < -400 || el.getBoundingClientRect().top > window.innerHeight + 400)).toBe(true);
      expect(await mounted(block!)).toBe(true);
      await block!.scrollIntoViewIfNeeded();
      await expect(block!.getByRole('heading', { level: 1 })).toHaveText(number);
      expect(await mounted(block!)).toBe(true);
    });
  });
}

type Block = Awaited<ReturnType<typeof readBlocks>>[number];

type Shift = { value: number; at: number; input: boolean; sources: string[] };
/** An init script: every layout-shift entry of the page, in `window.__shifts`. */
function recordShifts() {
  const w = window as unknown as { __shifts: Shift[] };
  w.__shifts = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as unknown as { value: number; startTime: number; hadRecentInput: boolean; sources: { node: Node | null }[] }[]) {
      const sources = e.sources.map((s) => `${s.node?.nodeName ?? '?'} in ${(s.node instanceof Element ? s.node : s.node?.parentElement)?.closest('[data-listed-source], .sb-story')?.outerHTML.slice(0, 80) ?? 'the page'}`);
      w.__shifts.push({ value: e.value, at: e.startTime, input: e.hadRecentInput, sources });
    }
  }).observe({ type: 'layout-shift', buffered: true });
}
/** The layout-shift entries with no recent input since `from` (a `performance.now()`), with their sources. */
const unprompted = (page: Page, from: number) =>
  page.evaluate((t) => (window as unknown as { __shifts: Shift[] }).__shifts.filter((s) => s.at >= t && !s.input), from);

/** The showcase stories' height (`SHOWCASE_STORY_HEIGHT`), for a story that declares no `docsLazyHeight`. */
const DEFAULT_HEIGHT = 'var(--rop-demo-viewport-height, 100dvh)';

/** The CSS height each block's story declares (`parameters.docsLazyHeight`, or the default), read from Storybook's store. */
async function declaredHeights(page: Page, blocks: Block[]): Promise<Record<string, string>> {
  const ids = blocks.map((b) => b.anchor.replace(/^anchor--(primary--)?/, ''));
  const heights = await page.evaluate(async (storyIds) => {
    const preview = (window as unknown as { __STORYBOOK_PREVIEW__: { storyStoreValue: { loadStory: (a: { storyId: string }) => Promise<{ parameters: { docsLazyHeight?: string } }> } } }).__STORYBOOK_PREVIEW__;
    return Promise.all(storyIds.map(async (storyId) => (await preview.storyStoreValue.loadStory({ storyId })).parameters.docsLazyHeight ?? null));
  }, ids);
  return Object.fromEntries(blocks.map((b, i) => [b.id, heights[i] ?? DEFAULT_HEIGHT]));
}

/** A CSS height resolved in the page, at the current viewport (an element of that height, measured, removed). */
const resolve = (page: Page, height: string) =>
  page.evaluate((h) => {
    const probe = document.createElement('div');
    probe.style.cssText = `position:absolute;top:0;left:0;width:1px;visibility:hidden;height:${h}`;
    document.body.append(probe);
    const px = probe.getBoundingClientRect().height;
    probe.remove();
    return px;
  }, height);

/** Every block still a placeholder is as tall as the CSS height its story declares (±1px). */
async function expectPlaceholders(page: Page, blocks: Block[], declared: Record<string, string>) {
  const pending = blocks.filter((b) => !b.mounted);
  expect(pending.length).toBeGreaterThan(0);
  for (const b of pending) {
    const px = await resolve(page, declared[b.id]!);
    expect(Math.abs(b.height - px), `${b.id}: a ${b.height}px placeholder, ${declared[b.id]} is ${px}px`).toBeLessThanOrEqual(1);
  }
}

/** The first two blocks, one in the middle, the last, and every block whose story declares a height of its own. */
function sample(blocks: Block[], declared: Record<string, string>): Block[] {
  const at = new Set([0, 1, Math.floor(blocks.length / 2), blocks.length - 1]);
  return blocks.filter((b, i) => at.has(i) || declared[b.id] !== DEFAULT_HEIGHT);
}

/** A first gesture of the reader: the Docs scroll guard of preview-head.html stops holding the top. */
async function release(page: Page) {
  await page.mouse.move(8, 400);
  await page.mouse.wheel(0, 10);
  await stable(() => scrollY(page));
}

/**
 * Mounts each of `blocks` (one at a time) and checks its height: as tall as its placeholder was, when it was one, and as
 * the CSS height its story declares (±1px).
 */
async function expectHeightsKept(page: Page, blocks: Block[], declared: Record<string, string>) {
  expect(blocks.length).toBeGreaterThan(0);
  for (const b of blocks) {
    const el = blockOf(page, b.id);
    await el.scrollIntoViewIfNeeded();
    await expect.poll(() => mounted(el), { timeout: 60_000 }).toBe(true);
    const height = await stable(() => el.evaluate((node) => node.getBoundingClientRect().height));
    if (!b.mounted) expect(Math.abs(height - b.height), `${b.id}: ${b.height}px as a placeholder, ${height}px mounted`).toBeLessThanOrEqual(1);
    const px = await resolve(page, declared[b.id]!);
    expect(Math.abs(height - px), `${b.id}: ${height}px mounted, ${declared[b.id]} is ${px}px`).toBeLessThanOrEqual(1);
  }
}

/**
 * The story block the focus is in (never a placeholder: one that took the focus hands it to its story as it mounts),
 * with the focused element's place among the story's tab stops.
 */
async function focusedStop(page: Page) {
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.matches('[data-docs-lazy-placeholder]')), { timeout: 30_000 }).toBe(false);
  return page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const story = active?.closest('.sb-story');
    if (!active || !story) return null;
    const stops = [...story.querySelectorAll<HTMLElement>('a[href],button,input:not([type="hidden"]),select,textarea,summary,[tabindex],[contenteditable=""],[contenteditable="true"]')].filter(
      (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.checkVisibility(),
    );
    return { id: story.id, index: stops.indexOf(active), count: stops.length };
  });
}

test.describe('Free showcase Docs page: the keyboard on a story still loading (#1112)', () => {
  // A record page shows "Loading …" (no control) for 300 ms after it mounts: Tab onto its placeholder must still bring the
  // focus into the story, never leave it on the page, and the next key goes on inside the story.
  const DOCS = 'showcase-record-editing--docs';
  const STORY = 'story--showcase-record-editing--customer-record-page';
  for (const backwards of [false, true]) {
    const key = backwards ? 'Shift+Tab' : 'Tab';
    test(`${key} onto a record page still loading reaches its ${backwards ? 'last' : 'first'} control, never the page`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const blocks = await openDocs(page, DOCS);
      await release(page);
      const target = blocks.find((b) => b.id === STORY);
      expect(target?.mounted).toBe(false);
      // A button right before (or after) the placeholder, focused without scrolling: the block stays far from the viewport,
      // so it mounts because the keyboard reached it, not because it came into view.
      await page.evaluate(
        ({ id, after }) => {
          const block = document.getElementById(id)!;
          const start = document.createElement('button');
          start.textContent = 'Start';
          block.parentElement!.insertBefore(start, after ? block.nextSibling : block);
          start.focus({ preventScroll: true });
          // Every frame from now on: whether the focus was ever on the page itself.
          const w = window as unknown as { __sawBody: boolean };
          w.__sawBody = false;
          const sample = () => {
            if (document.activeElement === document.body || !document.activeElement) w.__sawBody = true;
            requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        },
        { id: STORY, after: backwards },
      );
      expect(await mounted(blockOf(page, STORY))).toBe(false);
      await page.keyboard.press(key);
      await expect.poll(async () => (await focusedStop(page))?.index ?? -1, { timeout: 30_000 }).toBeGreaterThanOrEqual(0);
      const landed = (await stable(() => focusedStop(page)))!;
      expect(landed.id).toBe(STORY);
      expect(landed.index).toBe(backwards ? landed.count - 1 : 0);
      expect(landed.count).toBeGreaterThan(2);
      // The next key goes on inside the story: none of its controls is skipped.
      await page.keyboard.press(key);
      const next = await stable(() => focusedStop(page));
      expect(next).toEqual({ id: STORY, index: backwards ? landed.count - 2 : 1, count: landed.count });
      expect(await page.evaluate(() => (window as unknown as { __sawBody: boolean }).__sawBody)).toBe(false);
    });
  }
});

/**
 * A button right before (`after`: right after) the placeholder of `id`, focused without scrolling: the block stays far
 * from the viewport, so a key from there mounts it because the keyboard reached it. From then on, every frame records
 * whether the focus was ever on the page itself (`sawBody`).
 */
async function startNextTo(page: Page, id: string, after: boolean) {
  await page.evaluate(
    ({ id, after }) => {
      const block = document.getElementById(id)!;
      const start = document.createElement('button');
      start.textContent = 'Start';
      block.parentElement!.insertBefore(start, after ? block.nextSibling : block);
      start.focus({ preventScroll: true });
      const w = window as unknown as { __sawBody: boolean };
      w.__sawBody = false;
      const sample = () => {
        if (document.activeElement === document.body || !document.activeElement) w.__sawBody = true;
        requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    },
    { id, after },
  );
}
const sawBody = (page: Page) => page.evaluate(() => (window as unknown as { __sawBody: boolean }).__sawBody);

test.describe('Free showcase Docs page: the wait that follows the arriving controls after a keyboard mount (#1112)', () => {
  const DOCS = 'showcase-record-editing--docs';

  test('Tab onto a record page still loading, then the wheel: the controls arrive and the page stays where the reader scrolled it', async ({ page }) => {
    test.setTimeout(180_000);
    const STORY = 'story--showcase-record-editing--customer-record-page';
    // The page's own clock: once the page is ready it is paused, so the record page stays "Loading …" until the test lets
    // its 300 ms pass, after the wheel (never a race between the wheel and the load).
    await page.clock.install();
    await page.setViewportSize({ width: 1280, height: 800 });
    const blocks = await openDocs(page, DOCS);
    await release(page);
    expect(blocks.find((b) => b.id === STORY)?.mounted).toBe(false);
    await startNextTo(page, STORY, false);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await page.keyboard.press('Tab');
    const holding = blockOf(page, STORY).locator('[data-docs-lazy-mounted][role="group"]');
    await expect(holding).toBeFocused();
    await expect(holding).toHaveAttribute('aria-label', 'Customer Record Page (loading)');
    const before = await stable(() => scrollY(page));
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 1500);
    const scrolled = await stable(() => scrollY(page));
    expect(scrolled).toBeGreaterThan(before + 1000);
    // Still loading when the wheel came: the wheel is what this test is about.
    await expect(holding).toBeFocused();
    await page.clock.resume();
    // The controls arrive; the focus stays on the block, the page where the reader scrolled it.
    await expect.poll(() => blockOf(page, STORY).evaluate((el) => el.querySelectorAll('button,input').length), { timeout: 30_000 }).toBeGreaterThan(2);
    expect(await stable(() => scrollY(page))).toBe(scrolled);
    await expect(blockOf(page, STORY).locator('[data-docs-lazy-mounted]')).toBeFocused();
    expect(await sawBody(page)).toBe(false);
  });

  test('Shift+Tab onto a list story: the focus ends on its last control once the rows arrive, not on the last one of the toolbar', async ({ page }) => {
    test.setTimeout(180_000);
    const STORY = 'story--showcase-record-editing--customer-list';
    await page.setViewportSize({ width: 1280, height: 800 });
    const blocks = await openDocs(page, DOCS);
    await release(page);
    expect(blocks.find((b) => b.id === STORY)?.mounted).toBe(false);
    await startNextTo(page, STORY, true);
    await page.keyboard.press('Shift+Tab');
    // The rows arrive after the story mounts: until then its last control is in the toolbar.
    await expect.poll(async () => (await focusedStop(page))?.count ?? 0, { timeout: 30_000 }).toBeGreaterThan(50);
    const landed = (await stable(() => focusedStop(page)))!;
    expect(landed.id).toBe(STORY);
    expect(landed.index).toBe(landed.count - 1);
    expect(await sawBody(page)).toBe(false);
    // The next Shift+Tab goes on inside the story, to the control before.
    await page.keyboard.press('Shift+Tab');
    expect(await stable(() => focusedStop(page))).toEqual({ id: STORY, index: landed.count - 2, count: landed.count });
  });
});

test.describe('Docs page lazy mount fixture (#1112)', () => {
  test('a story that mounts while scrolling takes neither the focus nor the scroll', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const blocks = await openDocs(page, FIXTURE);
    const focusStory = blockOf(page, blocks.find((b) => b.id.includes('focus-on-mount'))!.id);
    expect(await mounted(focusStory)).toBe(false);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    // The reader scrolls with the wheel, a little at a time, until the story mounts.
    await page.mouse.move(8, 400);
    let expected = await scrollY(page);
    while (!(await mounted(focusStory))) {
      await page.mouse.wheel(0, 150);
      expected += 150;
      // A wheel step is applied a little later on a busy machine: wait for it, then the next one.
      await expect.poll(() => scrollY(page), { timeout: 10_000 }).toBe(expected);
    }
    // The story did focus its input (once), and that focus was undone: the page did not move, the focus is where it was.
    const input = focusStory.getByRole('textbox', { name: 'Focused on mount' });
    await expect(input).toHaveAttribute('data-focus-calls', '1');
    expect(await stable(() => scrollY(page))).toBe(expected);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    // Its input is below the viewport: a focus that was not undone would have scrolled the page to it.
    expect(await input.evaluate((el) => el.getBoundingClientRect().top > window.innerHeight)).toBe(true);
  });

  test('a story taller than the viewport mounts when its top comes near', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    const blocks = await openDocs(page, FIXTURE);
    const tall = blocks.find((b) => b.id.includes('taller-than-viewport'))!;
    expect(tall.height).toBeGreaterThan(800);
    expect(tall.mounted).toBe(false);
    // A first gesture of the reader (the Docs scroll guard of preview-head.html stops holding the top), then the block's
    // top 100px above the bottom of the viewport: most of it is still below.
    await page.mouse.move(8, 400);
    await page.mouse.wheel(0, 10);
    await stable(() => scrollY(page));
    await page.evaluate((top) => window.scrollTo(0, top - 700), tall.top);
    await expect.poll(() => mounted(blockOf(page, tall.id)), { timeout: 30_000 }).toBe(true);
    const height = await stable(() => blockOf(page, tall.id).evaluate((el) => el.getBoundingClientRect().height));
    expect(Math.abs(height - tall.height)).toBeLessThanOrEqual(1);
  });
});

test.describe('List Report Docs page: stories mounted when they come into view (#1112)', () => {
  const DOCS = 'floorplans-list-report--docs';
  const near = (b: Block, viewport: number) => b.top < viewport + MARGIN;

  /** One block per declared height, except the reports in the flow of the page (thousands of px: their rows' text sets it). */
  function onePerHeight(blocks: Block[], declared: Record<string, string>): Block[] {
    const seen = new Set<string>();
    return blocks.filter((b) => {
      const height = declared[b.id]!;
      if (/^\d{4}px$/.test(height) || seen.has(height)) return false;
      seen.add(height);
      return true;
    });
  }

  // The copy-paste example, at the top, is rendered as it is: no placeholder, no block around it.
  const EXAMPLE = 'story--floorplans-list-report--example--primary';

  test('at load only the stories near the viewport are mounted, and a story keeps the height of its placeholder', async ({ page }) => {
    test.setTimeout(240_000);
    for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 667 }]) {
      await page.setViewportSize(viewport);
      const atLoad = await openDocs(page, DOCS);
      expect(atLoad.length).toBeGreaterThan(50);
      expect(atLoad.filter((b) => b.top < viewport.height).every((b) => b.mounted)).toBe(true);
      expect(atLoad.filter((b) => !near(b, viewport.height) && b.mounted && b.id !== EXAMPLE).map((b) => b.id)).toEqual([]);
      expect(atLoad.find((b) => b.id === EXAMPLE)?.mounted).toBe(true);
      expect(await blockOf(page, EXAMPLE).locator('[data-docs-lazy-mounted]').count()).toBe(0);
      const declared = await declaredHeights(page, atLoad);
      await expectPlaceholders(page, atLoad, declared);
      await release(page);
      const picked = onePerHeight(atLoad.filter((b) => b.id !== EXAMPLE), declared);
      expect(picked.length).toBeGreaterThan(8);
      for (const b of picked) {
        const el = blockOf(page, b.id);
        await el.scrollIntoViewIfNeeded();
        await expect.poll(() => mounted(el), { timeout: 60_000 }).toBe(true);
        // The story's own root, not only its block (whose `min-height` would hide a shorter story): never a gap under it
        // (3px: a sub-line rounding), and at most one line of a demo text that wraps with the font (24px) more.
        const px = await resolve(page, declared[b.id]!);
        const story = await stable(() =>
          el.evaluate((node) => {
            const block = node.querySelector('[data-docs-lazy-mounted]')!;
            return block.lastElementChild!.getBoundingClientRect().bottom - block.getBoundingClientRect().top;
          }),
        );
        const what = `${b.id} at ${viewport.width}px: a ${story}px story, ${declared[b.id]} is ${px}px`;
        expect(px - story, what).toBeLessThanOrEqual(3);
        expect(story - px, what).toBeLessThanOrEqual(24);
      }
    }
  });

  test('scrolling mounts the stories on the way and moves nothing', async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(recordShifts);
    const blocks = await openDocs(page, DOCS);
    const from = await page.evaluate(() => performance.now());
    const sixth = blocks[5]!;
    expect(sixth.mounted).toBe(false);
    await page.mouse.move(8, 400);
    while ((await scrollY(page)) < sixth.top) {
      const before = await scrollY(page);
      await page.mouse.wheel(0, 700);
      await expect.poll(() => scrollY(page), { timeout: 10_000 }).not.toBe(before);
      await stable(() => scrollY(page));
    }
    const scrolled = await stable(() => readBlocks(page));
    expect(scrolled.slice(0, 6).every((b) => b.mounted)).toBe(true);
    const last = scrolled.at(-1)!;
    expect(last.mounted).toBe(false);
    await page.evaluate((a) => (location.hash = `#${a}`), last.anchor);
    await expect.poll(() => mounted(blockOf(page, last.id)), { timeout: 60_000 }).toBe(true);
    await stable(() => readBlocks(page));
    expect(await unprompted(page, from)).toEqual([]);
  });

  // The second has a decorator of its own, which must call the story function while its story still waits.
  for (const { story, needle } of [
    { story: 'floorplans-list-report--with-active-filter', needle: 'defaultFilter="pending"' },
    { story: 'floorplans-list-report--selection-scoped-primary', needle: 'preselected="some"' },
  ]) {
    test(`"Show code" of a story not mounted yet prints its JSX: ${story}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      await openDocs(page, DOCS);
      const anchor = page.locator(`[id="anchor--${story}"]`);
      const toggle = anchor.locator('button.docblock-code-toggle');
      // No pointer: a click would scroll the story into view and mount it.
      await toggle.evaluate((el: HTMLElement) => el.click());
      const code = page.locator(`[id="${await toggle.getAttribute('aria-controls')}"] pre.prismjs`);
      await expect(code).toContainText(needle);
      expect((await code.innerText()).trim()).toMatch(/^</);
      expect(await mounted(anchor.locator('.sb-story'))).toBe(false);
    });
  }
});
