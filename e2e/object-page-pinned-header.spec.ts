import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #791, part 1: the title, the status and the actions of an Object Page stay pinned while the content scrolls, with
// the Anchor Bar right below them, within 40% of the scroller's height.
const LAYOUT = (name: string) => `floorplans-object-page-layout--${name}`;
const RECORD_PAGE = 'floorplans-list-report--server-side-pagination-record-page';
const ORDER = 'showcase-record-editing--sales-order-record-page-manual';
const SCROLLER = '[data-object-page-scroller]';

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

  for (const [width, height] of [
    [375, 667],
    [1280, 800],
  ] as const) {
    test(`title and actions do not jump while scrolling, and nothing shifts, ${width}px @engines`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, LAYOUT('long-form'));
      const run = await scroller(page).evaluate(async (el) => {
        const header = [...el.children].find((child) => child.querySelector('h1'))!;
        const subtitle = header.children[0]!.children[1]!;
        const parts = [header.querySelector('h1')!, header.children[1]!];
        const section = el.querySelector('section')!;
        const top = (target: Element) => target.getBoundingClientRect().top - el.getBoundingClientRect().top;
        const steps = [];
        const positions = Array.from({ length: 51 }, (_, i) => i * 4);
        for (const y of [...positions, ...positions.slice().reverse()]) {
          el.scrollTop = y;
          await new Promise((resolve) => requestAnimationFrame(resolve));
          steps.push({
            y,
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
      expect(run.below).toBe(width < 640);
      const first = run.steps[0]!;
      const atRest = run.steps.find((s) => s.y === 8)!;
      for (const step of run.steps) {
        const where = `scrolled by ${step.y}`;
        if (step.y >= 8) expect(Math.abs(step.title - atRest.title), `title, ${where}`).toBeLessThanOrEqual(1);
        // Below the title, the actions take the place of the subtitle first.
        if (step.y >= (run.below ? 40 : 8)) {
          const reference = run.steps.find((s) => s.y === (run.below ? 40 : 8))!;
          expect(Math.abs(step.actions - reference.actions), `actions, ${where}`).toBeLessThanOrEqual(1);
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
    [375, 667, 'long-form', 'both'],
    [768, 1024, 'overview', 'both'],
    [1280, 800, 'long-form', 'both'],
    [667, 375, 'long-form', 'both'],
    [320, 256, 'long-form', 'bar'],
    [375, 667, 'many-actions', 'bar'],
  ] as const) {
    test(`the pinned area respects the cap: ${story}, ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, LAYOUT(story));
      await scrollTo(page, END);
      const p = await pinned(page);
      expect(p.headerPinned).toBe(expected === 'both');
      if (expected === 'both') {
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

  test('axe is clean with the header pinned', async ({ page }) => {
    await gotoStory(page, LAYOUT('overview'));
    await scrollTo(page, END);
    await expectNoA11yViolations(page);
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
    expect((await pinned(page)).headerPinned).toBe(false);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    expect((await pinned(page)).headerPinned, 'the keyboard is still open').toBe(false);
    await setKeyboard(page, 0);
    expect((await pinned(page)).headerPinned).toBe(true);
    expect((await pinned(page)).offset).toBe(closed.offset);
  });

  test('from a field to another one in view with the keyboard open: what is pinned stays, and nothing moves', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 600 });
    await gotoStory(page, LAYOUT('long-form'));
    // The second field of its section: the first one, right above it, is whole in view too.
    await focusLow(page, 'Registry code');
    await setKeyboard(page, 270);
    const before = await strip(page);
    // The header alone is pinned; the same value written again is no change, any other value passed through is one.
    expect(await scroller(page).evaluate((el) => el.firstElementChild!.getAttribute('data-object-page-pinned'))).toBe('alone');
    await scroller(page).evaluate((el) => {
      const changes: string[] = [];
      (window as unknown as { __changes: string[] }).__changes = changes;
      new MutationObserver((records) => changes.push(...records.filter((r) => r.oldValue !== 'alone').map((r) => `${r.attributeName} was ${r.oldValue}`))).observe(el, {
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
