import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #791, part 1: the title, the status and the actions of an Object Page stay pinned while the content scrolls, with
// the Anchor Bar right below them, within 40% of the scroller's height.
const LAYOUT = (name: string) => `floorplans-object-page-layout--${name}`;
// The documented stories have the decisions in the footer (#1201): these pages keep the actions in the header.
const HEADER = (name: string) => `internal-objectpageheaderfixtures--${name}`;
const RECORD_PAGE = 'floorplans-list-report--server-side-pagination-record-page';
const ORDER = 'showcase-record-editing--sales-order-record-page-manual';
const SCROLLER = '[data-object-page-scroller]';
// Inside the page: Storybook's own document holds a hidden `h1` too.
const TITLE = `${SCROLLER} h1`;

const scroller = (page: Page): Locator => page.locator(SCROLLER);
const back = (page: Page): Locator => page.getByRole('button', { name: 'Back to list' });
const scrollTo = (page: Page, top: number) =>
  scroller(page).evaluate(async (el, y) => {
    el.scrollTop = y;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return el.scrollTop;
  }, top);
const END = 1_000_000;

/** What is at the top of the scroller, in px from its top edge. */
const pinned = (page: Page) =>
  scroller(page).evaluate((el) => {
    const top = el.getBoundingClientRect().top;
    const box = (target: Element | null | undefined) => {
      if (!target) return null;
      const r = target.getBoundingClientRect();
      return { top: r.top - top, bottom: r.bottom - top };
    };
    const header = [...el.children].find((child) => child.querySelector('h1'));
    return {
      header: box(header),
      title: box(header?.querySelector('h1')),
      actions: box(header?.children[1]),
      bar: box(el.querySelector(':scope > nav')),
      offset: parseFloat(getComputedStyle(el).getPropertyValue('--rop-object-page-sticky-offset')) || 0,
      height: el.clientHeight,
      headerPinned: !!header?.hasAttribute('data-object-page-pinned'),
      scrollHeight: el.scrollHeight,
    };
  });

/** The element is whole in the window and is what a pointer at its centre would press. */
async function expectUsable(target: Locator): Promise<void> {
  const state = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    return { inside: r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth, hit: !!hit && el.contains(hit) };
  });
  expect(state).toEqual({ inside: true, hit: true });
}

test.describe('Object Page: pinned header (#791)', () => {
  for (const [width, height, short] of [
    [375, 667, 420],
    [768, 1024, 420],
    [1280, 800, 420],
  ] as const) {
    test(`Back to list stays usable at the end of the page, ${width}px @engines`, async ({ page }) => {
      // The record is short: a lower window, so that it scrolls.
      await page.setViewportSize({ width, height: short });
      await gotoStory(page, RECORD_PAGE);
      await expect(back(page)).toBeVisible();
      expect(await scrollTo(page, END)).toBeGreaterThan(20);
      await expectUsable(back(page));
      await expectUsable(page.getByRole('heading', { level: 1 }));
      await back(page).click();
      await expect(page.getByRole('table', { name: 'Records' })).toBeVisible();

      await page.setViewportSize({ width, height });
      await gotoStory(page, ORDER);
      await expect(back(page)).toBeVisible();
      expect(await scrollTo(page, END)).toBeGreaterThan(100);
      await expectUsable(back(page));
      await expectUsable(page.getByRole('heading', { level: 1 }));
      await page.getByRole('textbox', { name: 'Delivery instructions' }).fill('Ring twice');
      await scrollTo(page, END);
      await back(page).click();
      await expect(page.getByRole('dialog', { name: 'Unsaved changes' })).toBeVisible();
    });
  }

  // On a phone one action is beside the title, two are under it (#1185).
  for (const [width, height, where, story, args] of [
    [375, 667, 'beside', LAYOUT('long-form'), undefined],
    [375, 667, 'under', HEADER('changing-header'), 'sectionCount:8'],
    [1280, 800, 'beside', LAYOUT('long-form'), undefined],
  ] as const) {
    test(`title and actions do not jump while scrolling, and nothing shifts, ${width}px, actions ${where} the title @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, story, args);
      const run = await scroller(page).evaluate(async (el) => {
        const header = [...el.children].find((child) => child.querySelector('h1'))!;
        const subtitle = header.children[0]!.children[1]!;
        // A button, not the row of actions: condensed, the row has room of its own around them.
        const parts = [header.querySelector('h1')!, header.children[1]!.querySelector('button')!];
        const section = el.querySelector('section')!;
        const top = (target: Element) => target.getBoundingClientRect().top - el.getBoundingClientRect().top;
        const steps = [];
        const positions = Array.from({ length: 51 }, (_, i) => i * 4);
        for (const y of [...positions, ...positions.slice().reverse()]) {
          el.scrollTop = y;
          // The observer that changes the form is called after the frame of the scroll.
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 0))));
          steps.push({
            y,
            condensed: header.hasAttribute('data-object-page-condensed'),
            title: top(parts[0]!),
            actions: top(parts[1]!),
            actionsCut: header.getBoundingClientRect().bottom - parts[1]!.getBoundingClientRect().bottom,
            sectionInContent: top(section) + el.scrollTop,
            scrollHeight: el.scrollHeight,
          });
        }
        el.scrollTop = 200;
        const s = subtitle.getBoundingClientRect();
        const covered = [s.top + 2, s.bottom - 2].map((y) => !subtitle.contains(document.elementFromPoint(s.left + 4, y)));
        return { steps, covered, below: header.children[1]!.getBoundingClientRect().top > header.children[0]!.children[0]!.getBoundingClientRect().bottom };
      });
      expect(run.below).toBe(where === 'under');
      const first = run.steps[0]!;
      // On a phone (the actions are below the title) the row takes the place of the header once the title has gone.
      expect(run.steps.some((s) => s.condensed)).toBe(run.below);
      const resting = (s: (typeof run.steps)[number]) => (run.below ? s.condensed : s.y >= 8);
      const atRest = run.steps.find(resting)!;
      for (const step of run.steps) {
        const where = `scrolled by ${step.y}`;
        if (resting(step)) {
          expect(Math.abs(step.title - atRest.title), `title, ${where}`).toBeLessThanOrEqual(1);
          expect(Math.abs(step.actions - atRest.actions), `actions, ${where}`).toBeLessThanOrEqual(1);
          expect(step.title, `title in view, ${where}`).toBeGreaterThanOrEqual(0);
        } else if (run.below) {
          expect(step.title, `not the row yet: the title is in view, ${where}`).toBeGreaterThan(-40);
        }
        expect(step.actions, `actions at the top, ${where}`).toBeGreaterThanOrEqual(7);
        expect(step.actionsCut, `actions inside the header, ${where}`).toBeGreaterThanOrEqual(0);
        expect(step.scrollHeight, `scrollHeight, ${where}`).toBe(first.scrollHeight);
        expect(Math.abs(step.sectionInContent - first.sectionInContent), `section, ${where}`).toBeLessThanOrEqual(1);
      }
      // The subtitle has gone behind the title: no strip of it is left.
      expect(run.covered).toEqual([true, true]);
    });
  }

  for (const [width, height, story, expected] of [
    // On a phone the row takes the place of a header that would fit too.
    [375, 667, LAYOUT('long-form'), 'condensed-both'],
    [768, 1024, HEADER('two-actions'), 'both'],
    [1280, 800, LAYOUT('long-form'), 'both'],
    [667, 375, LAYOUT('long-form'), 'both'],
    [320, 180, LAYOUT('long-form'), 'bar'],
    // Condensed: also in e2e/object-page-condensed-header.spec.ts.
    [320, 256, LAYOUT('long-form'), 'condensed'],
    [375, 667, HEADER('many-actions'), 'condensed-both'],
  ] as const) {
    test(`the pinned area respects the cap: ${story.replace(/.*--/, '')}, ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, story);
      await scrollTo(page, END);
      const p = await pinned(page);
      expect(p.headerPinned).toBe(expected !== 'bar');
      if (expected.startsWith('condensed')) {
        expect(p.offset).toBeLessThanOrEqual(p.height * 0.4);
        expect(p.title!.top).toBeGreaterThanOrEqual(0);
        const bar = p.bar!.bottom - p.bar!.top;
        expect(p.title!.bottom).toBeLessThanOrEqual(p.offset - (expected === 'condensed' ? 0 : bar));
      } else if (expected === 'both') {
        expect(p.bar!.bottom).toBeLessThanOrEqual(p.height * 0.4);
        expect(Math.abs(p.bar!.top - p.header!.bottom)).toBeLessThanOrEqual(1);
      } else {
        // Only the bar is pinned (a page that ends before the header has gone keeps it below the top).
        expect(p.header!.bottom).toBeLessThanOrEqual(p.bar!.top + 1);
        expect(p.bar!.top).toBeGreaterThanOrEqual(-1);
        expect(Math.abs(p.offset - (p.bar!.bottom - p.bar!.top))).toBeLessThanOrEqual(1);
      }
    });
  }

  test('the offset counts header and bar, and a jump lands 4px below them', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoStory(page, LAYOUT('long-form'));
    await page.getByRole('link', { name: 'Location' }).click();
    const p = await pinned(page);
    expect(Math.abs(p.offset - p.bar!.bottom)).toBeLessThanOrEqual(1);
    expect(p.offset).toBeGreaterThan(p.bar!.bottom - p.bar!.top + 40);
    const section = await page.locator('#location').evaluate((el, s) => el.getBoundingClientRect().top - document.querySelector(s)!.getBoundingClientRect().top, SCROLLER);
    expect(Math.abs(section - p.bar!.bottom - 4)).toBeLessThanOrEqual(2);
  });

  test('focusing a pinned action does not scroll the page @engines', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, LAYOUT('long-form'));
    const top = await scrollTo(page, 300);
    // From the page's scroller, the next Tab stop is the header's action.
    await scroller(page).evaluate((el) => el.focus({ preventScroll: true }));
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Edit' })).toBeFocused();
    expect(await scrollTo(page, await scroller(page).evaluate((el) => el.scrollTop))).toBe(top);
  });

  test('the save bar does not move the pinned header', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoStory(page, LAYOUT('long-form'));
    await scrollTo(page, 300);
    const before = await pinned(page);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('region', { name: 'Save actions' })).toBeHidden();
    expect(await pinned(page)).toEqual(before);
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('region', { name: 'Save actions' })).toBeVisible();
    expect(await pinned(page)).toEqual(before);
    // A lower scroller: the cap is evaluated again, with no scroll.
    await page.setViewportSize({ width: 1280, height: 280 });
    await expect.poll(async () => (await pinned(page)).bar!.top).toBeLessThan(0);
    expect((await pinned(page)).offset).toBeCloseTo(before.header!.bottom, 0);
  });

  test('overlays open above the pinned header', async ({ page }) => {
    // Low enough for the list of a Select at the bottom of the scroller to open upwards over the pinned area.
    await page.setViewportSize({ width: 1280, height: 320 });
    await gotoStory(page, ORDER);
    await expect(back(page)).toBeVisible();
    const select = page.getByRole('combobox', { name: 'Status' });
    await select.evaluate((el, selector) => {
      const box = document.querySelector<HTMLElement>(selector)!;
      box.scrollTop += el.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom + 4;
    }, SCROLLER);
    await select.click();
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    const top = await list.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { y: r.top, hit: el.parentElement!.contains(document.elementFromPoint((r.left + r.right) / 2, r.top + 6)) };
    });
    expect(top.y).toBeLessThan((await pinned(page)).offset);
    expect(top.hit, 'the list is over the pinned area').toBe(true);
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('textbox', { name: 'Delivery instructions' }).fill('Ring twice');
    await back(page).click();
    const dialog = page.getByRole('dialog', { name: 'Unsaved changes' });
    await expect(dialog).toBeVisible();
    const covered = await scroller(page).locator('h1').evaluate((el) => {
      const r = el.getBoundingClientRect();
      return !el.contains(document.elementFromPoint(r.left + 8, r.top + r.height / 2));
    });
    expect(covered, 'the backdrop is over the header').toBe(true);
  });

  test('print: nothing is pinned', async ({ page }) => {
    await gotoStory(page, LAYOUT('long-form'));
    await page.emulateMedia({ media: 'print' });
    const positions = await scroller(page).evaluate((el) => {
      const header = el.querySelector(':scope > [data-object-page-pinned]')!;
      return [header, header.children[0]!.children[0]!, header.children[1]!, el.querySelector(':scope > nav')!].map((part) => getComputedStyle(part).position);
    });
    expect(positions).toEqual(['static', 'static', 'static', 'static']);
  });

  for (const [name, story, args] of [
    ['with a bar', LAYOUT('long-form'), undefined],
    ['without a bar', HEADER('changing-header'), 'sectionCount:1'],
  ] as const) {
    test(`print: nothing covers the content, ${name} @engines`, async ({ page }) => {
      await page.setViewportSize({ width: 1000, height: 600 });
      await gotoStory(page, story, args);
      await page.emulateMedia({ media: 'print' });
      /** What a pointer at its start would not hit, among the parts whole in view, and how many of these there are. */
      const inPrint = () =>
        scroller(page).evaluate((el) => {
          const header = [...el.children].find((child) => child.querySelector('h1'))!;
          const parts = [...header.querySelectorAll('h1, [data-object-page-subtitle], button'), ...el.querySelectorAll('nav a, h2, label, input')];
          const box = el.getBoundingClientRect();
          const seen = parts.filter((part) => {
            const r = part.getBoundingClientRect();
            return r.width > 0 && r.top >= box.top && r.bottom <= box.bottom && r.right <= box.right;
          });
          const covered = seen.filter((part) => {
            const r = part.getBoundingClientRect();
            const hit = document.elementFromPoint(r.left + 6, (r.top + r.bottom) / 2);
            if (!hit) return true;
            if (part.contains(hit)) return false;
            // Firefox lets the pointer through the controls of a printed page: what holds the control is hit instead.
            return !(part.matches('button, input') && hit.contains(part) && !hit.matches('[data-object-page-scroller], [data-object-page-scroller] > *'));
          });
          return { seen: seen.length, subtitle: seen.some((part) => part.hasAttribute('data-object-page-subtitle')), covered: covered.map((part) => part.outerHTML.slice(0, 80)) };
        });
      // The top of the page: a story's play may leave it scrolled, and on paper the header scrolls with it.
      expect(await scrollTo(page, 0)).toBe(0);
      const top = await inPrint();
      expect(top.covered).toEqual([]);
      expect(top.subtitle).toBe(true);
      expect(top.seen).toBeGreaterThanOrEqual(4);
      await page.setViewportSize({ width: 1000, height: 260 });
      expect(await scrollTo(page, 150)).toBeGreaterThan(80);
      const scrolled = await inPrint();
      expect(scrolled.covered).toEqual([]);
      expect(scrolled.seen).toBeGreaterThan(0);
    });
  }

  test('axe is clean with the header pinned', async ({ page }) => {
    await gotoStory(page, HEADER('two-actions'));
    await scrollTo(page, END);
    await expectNoA11yViolations(page);
  });
});

/** Scrolls so that the control starts `gap` px below the pinned area (negative: under it), and focuses it. */
async function place(control: Locator, gap: number): Promise<void> {
  await control.focus();
  await control.evaluate(
    async (el, [selector, px]) => {
      const box = document.querySelector<HTMLElement>(selector)!;
      const offset = parseFloat(box.style.getPropertyValue('--rop-object-page-sticky-offset'));
      box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - offset - px;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    },
    [SCROLLER, gap] as const,
  );
}

/** The control in use against the pinned area, two frames later (the observers have run). */
const inUse = (page: Page) =>
  scroller(page).evaluate(async (el) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const control = document.activeElement!;
    const r = control.getBoundingClientRect();
    const pinned = parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset'));
    const top = r.top - el.getBoundingClientRect().top;
    return { control: control.tagName, pinned, top, clear: top - pinned, hit: document.elementFromPoint(r.left + 20, r.top + 3) === control, headerHeight: el.firstElementChild!.getBoundingClientRect().height };
  });

/** Renders the story again with other args, as an application does: the page stays mounted. */
const updateArgs = (page: Page, story: string, updatedArgs: Record<string, unknown>) =>
  page.evaluate(
    ([storyId, args]) => {
      const { channel } = (window as unknown as { __STORYBOOK_PREVIEW__: { channel: { emit: (type: string, payload: unknown) => void } } }).__STORYBOOK_PREVIEW__;
      channel.emit('updateStoryArgs', { storyId, updatedArgs: args });
    },
    [story, updatedArgs] as const,
  );

test.describe('Object Page: the pinned area grows with the focus in a field (#791)', () => {
  const WRAPPING = 'North distribution centre of the region '.repeat(3);
  /** Every text of the title from now on is `Record` and what is typed. */
  const titleFollows = (control: Locator) =>
    control.evaluate((el, selector) => {
      const text = document.querySelector(selector)!.firstChild as Text;
      el.addEventListener('input', () => (text.data = `Record ${(el as HTMLInputElement).value}`));
    }, TITLE);

  for (const width of [390, 768]) {
    test(`the title wraps while it is typed: the field stays clear, ${width}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoStory(page, LAYOUT('long-form'));
      const name = page.getByRole('textbox', { name: 'Street', exact: true });
      await titleFollows(name);
      await place(name, 4);
      const before = await inUse(page);
      expect(before).toMatchObject({ control: 'INPUT', hit: true });
      await name.pressSequentially(WRAPPING.slice(0, width === 390 ? 40 : 90));
      const after = await inUse(page);
      // On a phone what is pinned is one row, whatever the title.
      if (width === 390) expect(after.pinned, JSON.stringify(after)).toBe(before.pinned);
      else expect(after.pinned, JSON.stringify(after)).toBeGreaterThan(before.pinned + 20);
      expect(after.clear, JSON.stringify(after)).toBeGreaterThanOrEqual(0);
      expect(after.hit, JSON.stringify(after)).toBe(true);
    });

    test(`the actions appear: the field stays clear, ${width}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      const story = HEADER('changing-header');
      await gotoStory(page, story, 'showActions:!false');
      await scroller(page).evaluate((el) => el.append(Object.assign(document.createElement('div'), { style: 'height: 900px' })));
      await place(page.getByRole('textbox', { name: 'Internal notes' }), 1);
      const before = await inUse(page);
      await updateArgs(page, story, { showActions: true });
      await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
      const after = await inUse(page);
      expect(after.pinned, JSON.stringify(after)).toBeGreaterThan(before.pinned + 2);
      expect(after.clear, JSON.stringify(after)).toBeGreaterThanOrEqual(0);
      expect(after.hit, JSON.stringify(after)).toBe(true);
    });

    test(`the actions appear over a text area taller than the room left: its first line stays clear, ${width}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 560 });
      const story = HEADER('changing-header');
      await gotoStory(page, story, 'showActions:!false');
      await scroller(page).evaluate((el) => el.append(Object.assign(document.createElement('div'), { style: 'height: 900px' })));
      const notes = page.getByRole('textbox', { name: 'Internal notes' });
      await notes.evaluate((el) => (el.style.height = '520px'));
      await place(notes, 1);
      const before = await inUse(page);
      expect(before.hit, JSON.stringify(before)).toBe(true);
      await updateArgs(page, story, { showActions: true });
      await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
      const after = await inUse(page);
      expect(after.pinned, JSON.stringify(after)).toBeGreaterThan(before.pinned + 2);
      expect(after.clear, JSON.stringify(after)).toBeCloseTo(8, 0);
      expect(after.hit, JSON.stringify(after)).toBe(true);
    });

    test(`a field already scrolled away by hand is not brought back, ${width}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoStory(page, LAYOUT('long-form'));
      const name = page.getByRole('textbox', { name: 'Street', exact: true });
      await place(name, -10);
      const before = await inUse(page);
      await page.evaluate(([selector, text]) => void ((document.querySelector(selector)!.firstChild as Text).data = text), [TITLE, WRAPPING] as const);
      const after = await inUse(page);
      if (width === 390) expect(after.pinned, JSON.stringify(after)).toBe(before.pinned);
      else expect(after.pinned, JSON.stringify(after)).toBeGreaterThan(before.pinned + 20);
      // An engine that does not keep the content in place pushes it down with the header, and nothing else moves it.
      const anchored = await page.evaluate(() => CSS.supports('overflow-anchor', 'auto'));
      expect(Math.abs(after.top - before.top - (anchored ? 0 : after.headerHeight - before.headerHeight)), JSON.stringify([before, after])).toBeLessThanOrEqual(1);
    });
  }
});

test.describe('Object Page: a field brought back into view (#791)', () => {
  test('the window gets lower with the field scrolled away: it comes back whole below the pinned area @engines', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await gotoStory(page, LAYOUT('long-form'));
    await page.getByRole('textbox', { name: 'Owner', exact: true }).focus();
    const away = await scroller(page).evaluate((el) => (el.scrollTop += 700));
    expect(away).toBeGreaterThan(600);
    await page.setViewportSize({ width: 1280, height: 480 });
    await expect.poll(async () => (await inUse(page)).hit).toBe(true);
    const back = await inUse(page);
    expect(back.control).toBe('INPUT');
    expect(back.clear, JSON.stringify(back)).toBeGreaterThanOrEqual(0);
    // By the least: the whole Field, label included, 8px below the pinned area.
    const label = await page.getByText('Owner', { exact: true }).evaluate((el, s) => el.closest('[data-state]')!.getBoundingClientRect().top - document.querySelector(s)!.getBoundingClientRect().top, SCROLLER);
    expect(label - back.pinned, JSON.stringify(back)).toBeCloseTo(8, 0);
  });
});

test.describe('Object Page: the published height does not wait for the content (#791)', () => {
  const offset = (page: Page) => scroller(page).evaluate((el) => parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset')) || 0);
  /** The parent of the page: this height, or none. */
  const parentHeight = (page: Page, height: string) =>
    scroller(page).evaluate((el, value) => {
      for (let node = el.parentElement!.parentElement!.parentElement!; node !== document.documentElement; node = node.parentElement!) node.style.height = value ? 'auto' : '';
      el.parentElement!.parentElement!.parentElement!.style.height = value;
    }, height);

  for (const wrapper of ['none', 'form']) {
    for (const [name, window, parent] of [
      ['a window the story fits in', 1600, ''],
      ['a parent taller than the window', 800, '1600px'],
    ] as const) {
      test(`${name}, sections in ${wrapper === 'form' ? 'a form with display: contents' : 'the page'}: content added and scrolled to at once ends below the pinned area @engines`, async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: window });
        await gotoStory(page, HEADER('changing-header'));
        if (parent) await parentHeight(page, parent);
        if (wrapper === 'form') {
          await scroller(page).evaluate((el) => {
            const form = Object.assign(document.createElement('form'), { style: 'display: contents' });
            form.append(...el.querySelectorAll(':scope > section'));
            el.append(form);
          });
        }
        expect(await scroller(page).evaluate((el) => el.scrollHeight - el.clientHeight), 'the content fits').toBe(0);
        await expect.poll(() => offset(page)).toBeGreaterThan(80);
        // One task: no observer runs between the content and the scroll.
        const landed = await scroller(page).evaluate((el) => {
          const sections = el.querySelectorAll('section');
          for (const section of sections) section.style.minHeight = '1700px';
          sections[1]!.scrollIntoView();
          const edge = (el.querySelector(':scope > nav') as HTMLElement).getBoundingClientRect().bottom;
          return { scrolled: el.scrollTop, below: sections[1]!.getBoundingClientRect().top - edge };
        });
        expect(landed.scrolled).toBeGreaterThan(1000);
        expect(landed.below, JSON.stringify(landed)).toBeCloseTo(4, 0);
        // The jump of the bar, once the page is long.
        await scrollTo(page, 0);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const link = scroller(page).locator(':scope > nav a').nth(1);
        await link.click();
        await expect(link).toHaveAttribute('aria-current', /.+/);
        await expect.poll(() => scroller(page).evaluate((el) => Math.round(el.querySelectorAll('section')[1]!.getBoundingClientRect().top - el.querySelector(':scope > nav')!.getBoundingClientRect().bottom))).toBe(4);
      });
    }
  }

  test('no height from the parent, taller than the window: 0; with a height it is published, and back; the padding stays the same @engines', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await gotoStory(page, LAYOUT('no-parent-height'));
    const padding = () => scroller(page).evaluate((el) => el.style.paddingBottom);
    const before = await padding();
    expect(await scroller(page).evaluate((el) => el.clientHeight - innerHeight)).toBeGreaterThan(0);
    expect(await offset(page)).toBe(0);
    await parentHeight(page, '450px');
    await expect.poll(() => offset(page)).toBeGreaterThan(80);
    await parentHeight(page, '');
    await expect.poll(() => offset(page)).toBe(0);
    expect(await padding()).toBe(before);
    expect(before).not.toContain('1px');
  });
});

// The virtual keyboard is a stand-in for the visual viewport, chromium only, as in e2e/object-page-keyboard-footer.spec.ts.
test.describe('Object Page: pinned header with the virtual keyboard (#791)', () => {
  type KeyboardWindow = { __setKeyboard: (px: number) => void };
  const setKeyboard = (page: Page, px: number) => page.evaluate((n) => (window as unknown as KeyboardWindow).__setKeyboard(n), px);
  const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });

  test.use({ hasTouch: true });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const target = new EventTarget();
      let keyboard = 0;
      const vv = Object.defineProperties(target, {
        offsetTop: { value: 0 },
        offsetLeft: { value: 0 },
        pageTop: { value: 0 },
        pageLeft: { value: 0 },
        scale: { value: 1 },
        height: { get: () => window.innerHeight - keyboard },
        width: { get: () => window.innerWidth },
      });
      Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
      (window as unknown as KeyboardWindow).__setKeyboard = (px) => {
        keyboard = px;
        target.dispatchEvent(new Event('resize'));
      };
    });
  });

  /** Puts the Field of `name` just above the save bar, where the keyboard will cover it, and focuses it. */
  async function focusLow(page: Page, name: string): Promise<void> {
    await field(page, name).evaluate((el, selector) => {
      const box = document.querySelector<HTMLElement>(selector)!;
      box.scrollTop += el.closest('[data-state]')!.getBoundingClientRect().bottom - (box.getBoundingClientRect().bottom - 8);
    }, SCROLLER);
    await field(page, name).focus();
  }
  /** The Field of the focused control against the pinned area and the keyboard, once nothing has moved for two frames. */
  const strip = (page: Page) =>
    scroller(page).evaluate(async (el) => {
      for (let still = 0, last = -1; still < 2; last = el.scrollTop) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        still = el.scrollTop === last ? still + 1 : 0;
      }
      const box = el.getBoundingClientRect();
      const control = document.activeElement!;
      const whole = (control.closest('[data-state]') ?? control).getBoundingClientRect();
      const pinned = parseFloat(el.style.getPropertyValue('--rop-object-page-sticky-offset'));
      const edge = Math.min(box.bottom, window.visualViewport!.height);
      return {
        visible: edge - box.top,
        pinned,
        fieldBelowPinned: whole.top - box.top - pinned,
        controlBelowPinned: control.getBoundingClientRect().top - box.top - pinned,
        fieldAboveEdge: edge - whole.bottom,
        scrollTop: el.scrollTop,
      };
    });

  test('a low phone: the whole field is between the pinned area and the keyboard; the header is back when it closes, also after the focus has gone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    await gotoStory(page, LAYOUT('long-form'));
    const closed = await pinned(page);
    expect(closed.headerPinned).toBe(true);

    await focusLow(page, 'Site name');
    await setKeyboard(page, 190);
    const open = await strip(page);
    expect(open.pinned, JSON.stringify(open)).toBeLessThanOrEqual(open.visible * 0.4);
    expect(open.pinned, JSON.stringify(open)).toBeLessThan(closed.offset);
    expect(open.fieldBelowPinned, JSON.stringify(open)).toBeGreaterThanOrEqual(0);
    expect(open.fieldAboveEdge, JSON.stringify(open)).toBeGreaterThanOrEqual(0);

    // The field right below the bar, then the keyboard closes with the focus still there: the header does not cover it.
    await scrollTo(page, open.scrollTop + open.controlBelowPinned - 4);
    expect((await strip(page)).controlBelowPinned).toBeLessThanOrEqual(5);
    await setKeyboard(page, 0);
    const back = await strip(page);
    expect(back.pinned).toBe(closed.offset);
    expect(back.controlBelowPinned, JSON.stringify(back)).toBeGreaterThanOrEqual(0);

    await setKeyboard(page, 190);
    expect((await pinned(page)).offset).toBe(open.pinned);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    expect((await pinned(page)).offset, 'the keyboard is still open').toBe(open.pinned);
    await setKeyboard(page, 0);
    expect((await pinned(page)).headerPinned).toBe(true);
    expect((await pinned(page)).offset).toBe(closed.offset);
  });

  for (const width of [390, 768]) {
    test(`the subtitle and the actions appear with the keyboard open: closing it leaves the field clear, ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 420 });
      const story = HEADER('changing-header');
      await gotoStory(page, story, 'showActions:!false;subtitle:');
      await scroller(page).evaluate((el) => el.append(Object.assign(document.createElement('div'), { style: 'height: 900px' })));
      const notes = page.getByRole('textbox', { name: 'Internal notes' });
      for (const [gap, clear] of [
        [2, true],
        [-10, false],
      ] as const) {
        await notes.focus();
        await setKeyboard(page, 240);
        await updateArgs(page, story, { showActions: true, subtitle: 'Main warehouse' });
        await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
        await place(notes, gap);
        const before = await inUse(page);
        expect(before.pinned).toBeLessThan(60);
        await setKeyboard(page, 0);
        const after = await inUse(page);
        expect(after.pinned, JSON.stringify(after)).toBeGreaterThan(before.pinned + 40);
        if (clear) expect(after, JSON.stringify(after)).toMatchObject({ clear: 8, hit: true });
        else expect(after.top, 'scrolled away by hand: not brought back').toBeCloseTo(before.top, 0);
        await updateArgs(page, story, { showActions: false, subtitle: '' });
        await expect(page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
      }
    });
  }

  test('the keyboard closes with the field scrolled away: the whole control is below the pinned header', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoStory(page, LAYOUT('long-form'));
    // A title of two lines: with one, beside its action (#1185), the pinned area is 99px.
    await page.locator(TITLE).evaluate((el) => ((el.firstChild as Text).data = 'North distribution centre of the whole region'));
    await field(page, 'Owner').focus();
    await setKeyboard(page, 300);
    await scroller(page).evaluate((el) => (el.scrollTop += 500));
    const open = await strip(page);
    expect(open.controlBelowPinned).toBeLessThan(-100);
    await setKeyboard(page, 0);
    const back = await strip(page);
    expect(back.pinned, 'one row and the bar, with the keyboard or without').toBe(open.pinned);
    expect(back.fieldBelowPinned, JSON.stringify(back)).toBeGreaterThanOrEqual(0);
    expect(back.fieldAboveEdge, JSON.stringify(back)).toBeGreaterThanOrEqual(0);
    expect((await inUse(page)).hit).toBe(true);
  });

  for (const [width, height, keyboard] of [
    [667, 320, 180],
    [844, 390, 230],
    [320, 256, 120],
  ] as const) {
    for (const from of ['below', 'above'] as const) {
      test(`no parent height, ${width}x${height}: the field ${from} the window is whole above the keyboard`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await gotoStory(page, LAYOUT('no-parent-height'));
        const control = scroller(page).getByRole('textbox').last();
        await control.evaluate((el, where) => {
          // The document scrolls: room below the page, and the control half out of the window.
          document.body.append(Object.assign(document.createElement('div'), { style: 'height: 900px' }));
          const r = el.getBoundingClientRect();
          window.scrollBy(0, where === 'below' ? r.bottom - window.innerHeight + 10 : r.top + 20);
          el.focus({ preventScroll: true });
        }, from);
        await setKeyboard(page, keyboard);
        const seen = await control.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, room: window.visualViewport!.height - r.bottom, hit: document.elementFromPoint(r.left + 20, r.top + 3) === el };
        });
        expect(seen.top, JSON.stringify(seen)).toBeGreaterThanOrEqual(0);
        expect(seen.room, JSON.stringify(seen)).toBeGreaterThanOrEqual(0);
        expect(seen.hit, JSON.stringify(seen)).toBe(true);
      });
    }
  }

  // WebKit gives such a page a height in a grid: it keeps the one of the first layout, and the rest scrolls inside.
  // The pinned height is published there, and the cap on what fits in the window keeps the field in view.
  for (const [width, height, keyboard] of [
    [667, 320, 180],
    [844, 390, 230],
    [320, 256, 120],
  ] as const) {
    test(`no parent height in a grid, ${width}x${height}: the focused field is whole above the keyboard @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, LAYOUT('long-form'));
      await scroller(page).evaluate((el) => {
        let frame = el.parentElement!;
        while (!frame.style.height) frame = frame.parentElement!;
        Object.assign(frame.style, { height: '', display: 'grid' });
        document.body.append(Object.assign(document.createElement('div'), { style: 'height: 900px' }));
      });
      const control = field(page, 'City');
      await control.focus();
      await setKeyboard(page, keyboard);
      await expect
        .poll(() =>
          control.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const hit = (y: number) => document.elementFromPoint(r.left + 20, y) === el;
            return r.top >= 0 && r.bottom <= window.visualViewport!.height + 0.5 && hit(r.top + 3) && hit(r.bottom - 3);
          }),
        )
        .toBe(true);
    });
  }

  // The page is 600px tall in a window of 320: the cap is of what fits in the window, not of the page.
  for (const [width, height, keyboard] of [
    [568, 320, 180],
    [667, 375, 200],
    [844, 390, 230],
  ] as const) {
    for (const title of ['', 'Framework agreement for the maintenance of the northern sites and of the Milan warehouse, second renewal, 2027']) {
      test(`a parent taller than the window, ${width}x${height}, ${title ? 'a long title' : 'the title'} and actions: the focused field is not covered @engines`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await gotoStory(page, LAYOUT('long-form'));
        await scroller(page).evaluate((el, text) => {
          let frame = el.parentElement!;
          while (!frame.style.height) frame = frame.parentElement!;
          frame.style.height = '600px';
          if (text) el.querySelector('h1')!.textContent = text;
        }, title);
        for (const name of ['Name', 'Street', 'City']) {
          const control = field(page, name);
          await control.click();
          await setKeyboard(page, keyboard);
          await expect
            .poll(
              () =>
                control.evaluate((el) => {
                  const r = el.getBoundingClientRect();
                  return r.bottom <= window.visualViewport!.height + 0.5 && document.elementFromPoint(r.left + 20, r.top + 3) === el && document.elementFromPoint(r.left + 20, r.bottom - 3) === el;
                }),
              { message: name },
            )
            .toBe(true);
          await control.blur();
          await setKeyboard(page, 0);
        }
      });
    }
  }

  test('a Field taller than the room left: its control is the part in view', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 420 });
    await gotoStory(page, LAYOUT('long-form'));
    const control = field(page, 'Street');
    // A long help above the control.
    await control.evaluate((el) => el.closest('[data-state]')!.prepend(Object.assign(document.createElement('div'), { style: 'height: 300px' })));
    await control.focus();
    await setKeyboard(page, 190);
    // Scrolled back to the top: the Field is below, and its top edge would be the one brought into view.
    await scrollTo(page, 0);
    await setKeyboard(page, 0);
    const back = await strip(page);
    expect(back.scrollTop).toBeGreaterThan(100);
    expect(back.controlBelowPinned, JSON.stringify(back)).toBeGreaterThanOrEqual(0);
    expect((await inUse(page)).hit).toBe(true);
  });

  test('from a field to another one in view with the keyboard open: what is pinned stays, and nothing moves', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await gotoStory(page, LAYOUT('long-form'));
    // The second field of its section: the first one, right above it, is whole in view too.
    await focusLow(page, 'Registry code');
    await setKeyboard(page, 270);
    const before = await strip(page);
    // The condensed header and the bar are pinned; the same value written again is no change, any other value passed through is one.
    expect(await scroller(page).evaluate((el) => el.firstElementChild!.getAttribute('data-object-page-pinned'))).toBe('');
    await scroller(page).evaluate((el) => {
      const changes: string[] = [];
      (window as unknown as { __changes: string[] }).__changes = changes;
      new MutationObserver((records) => changes.push(...records.filter((r) => r.oldValue !== '').map((r) => `${r.attributeName} was ${r.oldValue}`))).observe(el, {
        attributes: true,
        attributeOldValue: true,
        subtree: true,
        attributeFilter: ['data-object-page-pinned', 'data-object-page-edge'],
      });
    });
    // Both ways, by touch: each is in view, so the browser has no reason to scroll.
    for (const target of [field(page, 'Site name'), field(page, 'Registry code')]) {
      await target.tap();
      await expect(target).toBeFocused();
      const after = await strip(page);
      expect(after.fieldBelowPinned, JSON.stringify(after)).toBeGreaterThanOrEqual(0);
      expect([after.pinned, after.scrollTop]).toEqual([before.pinned, before.scrollTop]);
    }
    expect(await page.evaluate(() => (window as unknown as { __changes: string[] }).__changes)).toEqual([]);
  });
});
