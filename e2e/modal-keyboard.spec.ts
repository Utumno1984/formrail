import { expect, test, type Page } from '@playwright/test';
import { settleMotion } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #615: the panel of a Dialog / Sheet ends above the virtual keyboard, so the keyboard's height that a focused Field
// publishes on <html> must not be kept again, inside the panel, as a scroll margin or a padding. The keyboard is a
// stand-in for the visual viewport (as in e2e/object-page-keyboard-footer.spec.ts): chromium only.
const STORY = 'internal-modalkeyboardfixture--manual';
// A Field ends 0.5rem above the edge it is scrolled to (its own scroll margin).
const MARGIN = 8;

type KeyboardWindow = { __setKeyboard: (px: number) => void; __setZoom: (scale: number) => void };
const setKeyboard = (page: Page, px: number) => page.evaluate((n) => (window as unknown as KeyboardWindow).__setKeyboard(n), px);

const installKeyboard = (page: Page) =>
  page.addInitScript(() => {
    const target = new EventTarget();
    let height = 0;
    let scale = 1;
    const vv = Object.defineProperties(target, {
      offsetTop: { value: 0 },
      offsetLeft: { value: 0 },
      pageTop: { value: 0 },
      pageLeft: { value: 0 },
      scale: { get: () => scale },
      height: { get: () => (window.innerHeight - height) / scale },
      width: { get: () => window.innerWidth / scale },
    });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    (window as unknown as KeyboardWindow).__setKeyboard = (px) => {
      height = px;
      target.dispatchEvent(new Event('resize'));
    };
    (window as unknown as KeyboardWindow).__setZoom = (to) => {
      scale = to;
      target.dispatchEvent(new Event('resize'));
    };
  });

async function open(page: Page, panel: string, content: string): Promise<void> {
  await installKeyboard(page);
  await gotoStory(page, STORY, `panel:${panel};content:${content}`);
  await expect(page.getByRole('dialog', { name: 'Edit supplier' })).toBeVisible();
  await settleMotion(page);
}

/** Scrolls the panel's body so the Field ends just above its lower edge (where the keyboard will be), and focuses it. */
async function focusLow(page: Page): Promise<void> {
  const input = page.getByRole('textbox', { name: 'Company name' });
  await input.evaluate((el) => {
    const field = el.closest('[data-state]') as HTMLElement;
    let body = field.parentElement as HTMLElement;
    while (!/auto|scroll/.test(getComputedStyle(body).overflowY) || body.scrollHeight <= body.clientHeight) body = body.parentElement!;
    body.setAttribute('data-test-body', '');
    body.scrollTop += field.getBoundingClientRect().bottom - (body.getBoundingClientRect().bottom - 8);
  });
  await input.focus();
}

/** The focused Field and control against the scrolling body and the keyboard, once the body stands still. */
const spot = (page: Page) =>
  page.evaluate(async () => {
    const body = document.querySelector('[data-test-body]') as HTMLElement;
    await new Promise<void>((resolve) => {
      let last = '';
      let still = 0;
      const tick = () => {
        const now = `${body.scrollTop} ${body.getBoundingClientRect().bottom}`;
        still = now === last ? still + 1 : 0;
        last = now;
        if (still >= 2) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const control = document.activeElement as HTMLElement;
    const box = control.getBoundingClientRect();
    const edge = body.getBoundingClientRect();
    return {
      fieldToEdge: edge.bottom - control.closest('[data-state]')!.getBoundingClientRect().bottom,
      controlTop: box.top - edge.top,
      controlBottom: edge.bottom - box.bottom,
      edgeToKeyboard: window.visualViewport!.height - edge.bottom,
      marginBottom: parseFloat(getComputedStyle(control.closest('[data-state]')!).scrollMarginBottom),
    };
  });

const keyboardOf = (height: number) => Math.round(height * 0.45);

async function openKeyboard(page: Page, height: number) {
  await focusLow(page);
  await setKeyboard(page, keyboardOf(height));
  // The keyboard reaches the page: published by the Field, on the document's root.
  expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--rop-keyboard-inset'))).toBe(`${keyboardOf(height)}px`);
  return spot(page);
}

const PANELS = [
  ['dialog', 'Dialog'],
  ['sheet', 'side Sheet'],
  ['bottom-sheet', 'bottom Sheet'],
] as const;

test.describe('Dialog / Sheet: the keyboard is counted once (#615)', () => {
  test.use({ hasTouch: true });

  for (const [panel, name] of PANELS) {
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 412, height: 830 },
      { width: 412, height: 915 },
    ]) {
      for (const content of ['input', 'textarea', 'object-page'] as const) {
        test(`the keyboard is counted once: ${content} in a ${name} at ${viewport.width}x${viewport.height}`, async ({ page }) => {
          await page.setViewportSize(viewport);
          await open(page, panel, content);
          const s = await openKeyboard(page, viewport.height);
          // A footer sits between the body and the keyboard: the distance is measured from the body.
          expect(s.edgeToKeyboard).toBeGreaterThan(0);
          expect(Math.abs(s.fieldToEdge - MARGIN), `Field ends ${s.fieldToEdge}px above the body's edge`).toBeLessThanOrEqual(1);
          expect(s.marginBottom).toBe(MARGIN);
          if (content === 'object-page') {
            // The page inside leaves its own 1rem under its content, not the keyboard's height again.
            await expect(page.locator('[data-object-page-scroller]')).toHaveCSS('padding-bottom', '16px');
          }
        });
      }
    }

    test(`the keyboard is counted once: on a short screen (390x500) the control is whole and visible in a ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 500 });
      await open(page, panel, 'input');
      const s = await openKeyboard(page, 500);
      expect(s.controlTop).toBeGreaterThanOrEqual(-0.5);
      expect(s.controlBottom).toBeGreaterThanOrEqual(-0.5);
      expect(s.edgeToKeyboard).toBeGreaterThanOrEqual(-0.5);
      expect(s.marginBottom).toBe(MARGIN);
    });
  }

  // The toast is portalled to the body: it reads the root's value, not the panel's.
  test('a Toast above an open Dialog still clears the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, 'dialog', 'input');
    await page.getByRole('button', { name: 'Notify' }).click();
    await expect(page.getByRole('status')).toContainText('Draft saved');
    await openKeyboard(page, 844);
    const visible = 844 - keyboardOf(844);
    const toast = page.getByRole('status').locator('> *').first();
    await settleMotion(page);
    const room = async () => {
      const box = (await toast.boundingBox())!;
      return visible - (box.y + box.height);
    };
    // Above the keyboard, and close to it: the viewport's 1rem, plus the gap to the other (empty) live region.
    await expect.poll(room).toBeGreaterThanOrEqual(16);
    expect(await room()).toBeLessThanOrEqual(32);
  });
});

interface Arrangement {
  /** Where the control ends in the panel's body before the keyboard: 1 is the body's lower edge. */
  at: number;
  /** Extra height between the label and the control, in px. */
  tall?: number;
  /** Height of a scroll container of the consumer's own around the content, in px. */
  nested?: number;
}

/** Lays the field out, focuses its control without scrolling, and makes the page behind the panel scrollable. */
async function arrange(page: Page, { at, tall = 0, nested }: Arrangement): Promise<void> {
  await page.getByRole('textbox', { name: 'Company name' }).evaluate(
    (input, { at, tall, nested }) => {
      const field = input.closest('[data-state]') as HTMLElement;
      const body = field.parentElement as HTMLElement;
      if (tall) {
        const spacer = document.createElement('div');
        spacer.style.cssText = `height: ${tall}px; flex-shrink: 0`;
        field.insertBefore(spacer, field.children[1]!);
      }
      if (nested) {
        const box = document.createElement('div');
        box.style.cssText = `height: ${nested}px; overflow-y: auto; flex-shrink: 0`;
        body.insertBefore(box, field);
        box.append(...[...body.children].filter((child) => child !== box));
        const below = document.createElement('div');
        below.style.cssText = 'height: 600px; flex-shrink: 0';
        body.append(below);
        box.scrollTop = field.offsetTop - box.offsetTop - nested + field.offsetHeight + 8;
      }
      // Long enough that a taller body never reaches the end of its content (which would scroll it by itself).
      const rest = document.createElement('div');
      rest.style.cssText = 'height: 1000px; flex-shrink: 0';
      body.append(rest);
      const behind = document.createElement('div');
      behind.style.height = '3000px';
      document.querySelector('main')!.append(behind);
      window.scrollTo(0, 200);
      body.setAttribute('data-test-body', '');
      const edge = body.getBoundingClientRect();
      body.scrollTop += input.getBoundingClientRect().bottom - (edge.top + edge.height * at);
      input.focus({ preventScroll: true });
    },
    { at, tall, nested },
  );
}

/** What hides the focused control and its Field: px of each past the edges of the body and of the visual viewport. */
async function look(page: Page) {
  await spot(page);
  return page.evaluate(() => {
    const body = document.querySelector('[data-test-body]') as HTMLElement;
    const edge = body.getBoundingClientRect();
    const control = document.activeElement as HTMLElement;
    const top = Math.max(edge.top, 0);
    const bottom = Math.min(edge.bottom, window.visualViewport!.height);
    const hidden = (el: Element) => {
      const box = el.getBoundingClientRect();
      return Math.round(Math.max(0, top - box.top, box.bottom - bottom));
    };
    return {
      control: hidden(control),
      field: hidden(control.closest('[data-state]')!),
      scrollTop: Math.round(body.scrollTop),
      page: window.scrollY,
    };
  });
}

/** Opens the keyboard through `heights`, and checks after each one that what `whole` names is whole in the body. */
async function grow(page: Page, heights: number[], whole: 'field' | 'control'): Promise<void> {
  for (const px of heights) {
    await setKeyboard(page, px);
    expect((await look(page))[whole], `px of the ${whole} hidden with a keyboard of ${px}px`).toBe(0);
  }
}

const inSteps = (to: number, step: number) => Array.from({ length: Math.ceil(to / step) }, (_, i) => Math.min(to, step * (i + 1)));

test.describe('Dialog / Sheet: the focused field stays in the body the keyboard lowers (#615)', () => {
  for (const [panel, name] of PANELS) {
    test.describe(name, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await open(page, panel, 'input');
      });

      test('@engines the keyboard grows again once open (a suggestion bar)', async ({ page }) => {
        await arrange(page, { at: 0.9 });
        await grow(page, [380, 424], 'field');
        expect((await look(page)).page).toBe(200);
      });

      for (const step of [20, 60]) {
        test(`@engines the keyboard opens in steps of ${step}px`, async ({ page }) => {
          await arrange(page, { at: 0.9 });
          await grow(page, inSteps(380, step), 'field');
        });
      }

      test('@engines a field under the footer once the keyboard is open, but above the keyboard', async ({ page }) => {
        await arrange(page, { at: 0.5 });
        // The height that leaves the field just above the keyboard: the footer covers it.
        const px = await page.evaluate(() => 844 - Math.ceil(document.activeElement!.closest('[data-state]')!.getBoundingClientRect().bottom) - 4);
        await grow(page, [px], 'field');
      });

      for (const [width, height, tall] of [
        [390, 844, 500],
        [390, 500, 250],
        [667, 375, 150],
      ] as const) {
        test(`@engines a field taller than the body at ${width}x${height}: its control is whole`, async ({ page }) => {
          await page.setViewportSize({ width, height });
          await arrange(page, { at: 0.95, tall });
          await grow(page, [keyboardOf(height), keyboardOf(height) + 10], 'control');
        });
      }

      test('@engines a field inside a scroll container of its own in the body', async ({ page }) => {
        await arrange(page, { at: 0.9, nested: 300 });
        await grow(page, [380, 424], 'field');
      });

      test('@engines a field that stays whole does not move while the keyboard opens', async ({ page }) => {
        await arrange(page, { at: 0.25 });
        const before = await look(page);
        await grow(page, inSteps(380, 60), 'field');
        expect(await look(page)).toEqual(before);
      });

      test('@engines a field scrolled away by the user stays there, with the keyboard still and while it closes', async ({ page }) => {
        await arrange(page, { at: 0.9 });
        await grow(page, [380], 'field');
        const away = await page.evaluate(() => {
          const body = document.querySelector('[data-test-body]') as HTMLElement;
          // Past the top of the screen.
          body.scrollTop += document.activeElement!.closest('[data-state]')!.getBoundingClientRect().bottom + 20;
          return Math.round(body.scrollTop);
        });
        const still = await look(page);
        expect(still.scrollTop).toBe(away);
        expect(still.control).toBeGreaterThan(0);
        for (const px of [320, 200, 80, 0]) {
          await setKeyboard(page, px);
          expect((await look(page)).scrollTop, `keyboard closing, ${px}px left`).toBe(away);
        }
      });
    });
  }
});

/**
 * An Object Page in the panel scrolls inside a body that scrolls too. px of the focused control and of its Field hidden
 * by any of them, by the page's pinned header or by the keyboard; and how much of the save bar the content covers.
 */
async function lookInPage(page: Page) {
  await settleMotion(page);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  return page.evaluate(() => {
    const scroller = document.querySelector('[data-object-page-scroller]') as HTMLElement;
    const inner = scroller.getBoundingClientRect();
    let body = scroller.parentElement as HTMLElement;
    while (getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!;
    const outer = body.getBoundingClientRect();
    const pinned = parseFloat(scroller.style.getPropertyValue('--rop-object-page-sticky-offset')) || 0;
    const top = Math.max(outer.top, inner.top + pinned);
    const bottom = Math.min(outer.bottom, inner.bottom, window.visualViewport!.height);
    const hidden = (el: Element) => {
      const box = el.getBoundingClientRect();
      return Math.round(Math.max(0, top - box.top, box.bottom - bottom));
    };
    const control = document.activeElement as HTMLElement;
    const bar = document.querySelector('[data-object-page-footer-slot]')!.getBoundingClientRect();
    return {
      control: hidden(control),
      field: hidden(control.closest('[data-state]')!),
      barCovered: Math.round(Math.max(0, inner.bottom - bar.top)),
    };
  });
}

test.describe('Object Page in a side Sheet on a short screen: the panel scrolls it when it has no room (#615)', () => {
  for (const [width, height, whole] of [
    [390, 500, 'field'],
    [667, 375, 'control'],
  ] as const) {
    test.describe(`${width}x${height}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page, 'sheet', 'object-page');
        await focusLow(page);
      });

      const keyboard = keyboardOf(height);
      // The last one grows by a suggestion bar once open.
      for (const [name, heights] of [
        ['opens at once', [keyboard]],
        ['opens in steps of 20px', inSteps(keyboard, 20)],
        ['grows by 44px once open', [keyboard, keyboard + 44]],
      ] as const) {
        test(`@engines the keyboard ${name}: the ${whole} is whole, the save bar under the content`, async ({ page }) => {
          for (const px of heights) await setKeyboard(page, px);
          const seen = await lookInPage(page);
          expect(seen[name.startsWith('grows') ? 'control' : whole], `px of the ${whole} hidden`).toBe(0);
          expect(seen.barCovered).toBe(0);
        });
      }

      test('@engines the save bar is reached by scrolling the panel with the keyboard open', async ({ page }) => {
        await setKeyboard(page, keyboard);
        const apply = page.getByRole('button', { name: 'Apply' });
        await apply.evaluate((button) => {
          let body = button.parentElement as HTMLElement;
          while (getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!;
          body.scrollTop = body.scrollHeight;
        });
        // Nothing covers it: a click reaches it.
        await apply.click({ trial: true });
        await expect(apply).toBeInViewport({ ratio: 1 });
      });
    });
  }
});

/** The side Sheet's body and the Object Page in it: their heights, and px of the save bar's button out of the body. */
async function lookAtBar(page: Page) {
  await settleMotion(page);
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  return page.getByRole('button', { name: 'Apply' }).evaluate((button) => {
    let body = button.parentElement as HTMLElement;
    while (getComputedStyle(body).overflowY !== 'auto') body = body.parentElement!;
    const box = button.getBoundingClientRect();
    const edge = body.getBoundingClientRect();
    return {
      body: body.clientHeight,
      pastBody: body.scrollHeight - body.clientHeight,
      page: document.querySelector('[data-object-page-scroller]')!.clientHeight,
      applyHidden: Math.round(Math.max(0, edge.top - box.top, box.bottom - edge.bottom)),
    };
  });
}

test.describe('Object Page in a side Sheet on a low window without the keyboard: the save bar stays in view (#615)', () => {
  for (const [width, height, text] of [
    [667, 331, 100],
    [568, 320, 100],
    [1280, 600, 200],
  ] as const) {
    test.describe(`${width}x${height}, text at ${text}%`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page, 'sheet', 'object-page');
        await page.addStyleTag({ content: `html { font-size: ${text}% }` });
      });

      test('@engines the page is as tall as the body, which does not scroll', async ({ page }) => {
        expect(await lookAtBar(page)).toMatchObject({ pastBody: 0, applyHidden: 0 });
        await page.getByRole('button', { name: 'Apply' }).click({ trial: true });
      });

      test('@engines a keyboard that closes gives the same heights back, and the field keeps the focus', async ({ page }) => {
        const before = await lookAtBar(page);
        await focusLow(page);
        await setKeyboard(page, keyboardOf(height));
        const withKeyboard = await lookAtBar(page);
        expect(withKeyboard.pastBody, 'the body scrolls the page with the keyboard open').toBeGreaterThan(0);
        // The whole 10rem, although the keyboard of these screens takes less.
        expect(withKeyboard.page).toBe((160 * text) / 100);
        await setKeyboard(page, 0);
        expect(await lookAtBar(page)).toEqual(before);
        expect(before.applyHidden).toBe(0);
        await expect(page.getByRole('textbox', { name: 'Company name' })).toBeFocused();
      });
    });
  }

  // Pinch-zoom lowers the visual viewport, and the panel with it, but takes no room as the keyboard does.
  test('@engines pinch-zoom is not taken for the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 667, height: 375 });
    await open(page, 'sheet', 'object-page');
    const { body } = await lookAtBar(page);
    await page.evaluate(() => (window as unknown as KeyboardWindow).__setZoom(1.5));
    const zoomed = await lookAtBar(page);
    expect(zoomed.body).toBe(body - 125);
    expect(zoomed).toMatchObject({ pastBody: 0, applyHidden: 0 });
  });
});
