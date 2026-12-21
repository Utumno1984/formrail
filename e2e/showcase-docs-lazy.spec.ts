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
      // Mounts every copy of the page twice (two viewports): a heavy page by the end.
      test.setTimeout(900_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const atLoad = await openDocs(page, docs.docs);
      const view = page.viewportSize()!;
      // At load, only the stories near the viewport: every block that intersects it is mounted, none far below.
      expect(atLoad.filter((b) => b.top < view.height).every((b) => b.mounted)).toBe(true);
      expect(atLoad.filter((b) => b.top > view.height + MARGIN).some((b) => b.mounted)).toBe(false);
      expect(atLoad.filter((b) => !b.mounted).length).toBeGreaterThan(5);
      await expectHeightsKept(page, atLoad);
      // A window resized after load (the edge case of the ticket), then the phone viewport: the placeholders follow the
      // new size by themselves (the same CSS height as the stories), on a fresh page.
      await openDocs(page, docs.docs);
      await page.setViewportSize({ width: 375, height: 667 });
      await expectHeightsKept(page, await stable(() => readBlocks(page)));
    });

    test('scrolling and jumping to a story produce no layout shift', async ({ page }) => {
      test.setTimeout(600_000);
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
      // A jump to a story not mounted yet, in the middle of the page.
      const target = blocks.find((b, i) => i > blocks.length / 2 && !b.mounted)!;
      expect(target.anchor).toMatch(/^anchor--/);
      await page.evaluate((a) => (location.hash = `#${a}`), target.anchor);
      await expect.poll(() => mounted(blockOf(page, target.id)), { timeout: 60_000 }).toBe(true);
      await stable(() => readBlocks(page));
      // Then from the top to the bottom, with the wheel, one viewport at a time: every block mounts on the way.
      await page.evaluate(() => window.scrollTo(0, 0));
      // Over the page's own margin, not over a story: a story's list scrolls in a container of its own.
      await page.mouse.move(8, 400);
      for (;;) {
        const before = await scrollY(page);
        await page.mouse.wheel(0, 700);
        const after = await stable(() => scrollY(page));
        if (after === before) break;
      }
      const after = await stable(() => readBlocks(page));
      expect(after.every((b) => b.mounted)).toBe(true);
      const shifts = await page.evaluate((t) => (window as unknown as { __shifts: { value: number; at: number; input: boolean }[] }).__shifts.filter((s) => s.at >= t && !s.input), from);
      expect(shifts.reduce((sum, s) => sum + s.value, 0)).toBe(0);
    });

    test("Tab reaches every story's controls in order", async ({ page }) => {
      test.setTimeout(900_000);
      await page.setViewportSize({ width: 1280, height: 800 });
      const blocks = await openDocs(page, docs.docs);
      // From the top of the page, with Tab only between the stories.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const entered: { id: string; first: boolean }[] = [];
      for (let presses = 0; presses < 2000 && entered.length < blocks.length; presses++) {
        await page.keyboard.press('Tab');
        // A placeholder that took the focus hands it to its story's first control as it mounts.
        await expect.poll(() => page.evaluate(() => !!document.activeElement?.matches('[data-docs-lazy-placeholder]')), { timeout: 30_000 }).toBe(false);
        const where = await page.evaluate(() => {
          const active = document.activeElement as HTMLElement | null;
          const story = active?.closest('.sb-story');
          if (!active || !story) return null;
          if (active.matches('[data-docs-lazy-placeholder]')) return { id: story.id, first: false, placeholder: true };
          const stops = [...story.querySelectorAll<HTMLElement>('a[href],button,input:not([type="hidden"]),select,textarea,summary,[tabindex],[contenteditable=""],[contenteditable="true"]')].filter(
            (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.checkVisibility(),
          );
          return { id: story.id, first: stops[0] === active, placeholder: false };
        });
        if (!where || where.placeholder || entered.at(-1)?.id === where.id) continue;
        entered.push({ id: where.id, first: where.first });
        // What is inside a story is the story's own business: on to the block's own last control, its "Show code".
        await page.evaluate((id) => {
          document.getElementById(id)?.closest('[id^="anchor--"]')?.querySelector<HTMLElement>('.docblock-code-toggle')?.focus();
        }, where.id);
      }
      expect(entered.map((e) => e.id)).toEqual(blocks.map((b) => b.id));
      expect(entered.filter((e) => !e.first).map((e) => e.id)).toEqual([]);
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

/** Mounts every block not mounted yet, one at a time, and checks its height against its placeholder's (±1px). */
async function expectHeightsKept(page: Page, blocks: Awaited<ReturnType<typeof readBlocks>>) {
  const pending = blocks.filter((b) => !b.mounted);
  expect(pending.length).toBeGreaterThan(0);
  for (const b of pending) {
    const el = blockOf(page, b.id);
    await el.scrollIntoViewIfNeeded();
    await expect.poll(() => mounted(el), { timeout: 60_000 }).toBe(true);
    const height = await stable(() => el.evaluate((node) => node.getBoundingClientRect().height));
    expect(Math.abs(height - b.height), `${b.id}: ${b.height}px as a placeholder, ${height}px mounted`).toBeLessThanOrEqual(1);
  }
}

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
      expect(await stable(() => scrollY(page))).toBe(expected);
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
