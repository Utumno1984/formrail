import { expect, test, type Page } from '@playwright/test';
import { settleMotion } from './helpers/a11y';
import { gotoStory } from './helpers/story';

// #615: the panel of a Dialog / Sheet ends above the virtual keyboard, so the keyboard's height that a focused Field
// publishes on <html> must not be kept again, inside the panel, as a scroll margin or a padding. The keyboard is a
// stand-in for the visual viewport (as in e2e/object-page-keyboard-footer.spec.ts): chromium only.
const STORY = 'internal-modalkeyboardfixture--manual';
// A Field ends 0.5rem above the edge it is scrolled to (its own scroll margin).
const MARGIN = 8;

type KeyboardWindow = { __setKeyboard: (px: number) => void };
const setKeyboard = (page: Page, px: number) => page.evaluate((n) => (window as unknown as KeyboardWindow).__setKeyboard(n), px);

const installKeyboard = (page: Page) =>
  page.addInitScript(() => {
    const target = new EventTarget();
    let height = 0;
    const vv = Object.defineProperties(target, {
      offsetTop: { value: 0 },
      offsetLeft: { value: 0 },
      pageTop: { value: 0 },
      pageLeft: { value: 0 },
      scale: { value: 1 },
      height: { get: () => window.innerHeight - height },
      width: { get: () => window.innerWidth },
    });
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
    (window as unknown as KeyboardWindow).__setKeyboard = (px) => {
      height = px;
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
