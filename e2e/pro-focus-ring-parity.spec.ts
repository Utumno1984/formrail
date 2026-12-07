import { expect, test, type Locator, type Page } from '@playwright/test';
import { gotoStory } from './helpers/story';

// #486: the keyboard focus ring of the Pro RebaseNotice (focused from script, `tabIndex={-1}`) is the same line the
// core Button draws. No shared token (see scripts/pro-style-guard.test.mjs for the source comparison): the COMPUTED
// style, width and colour must be equal, the colour must be the focus token, and not an absent ring (two missing rings
// would also be "equal"). The offset is not compared: since #1031 each Button family draws its line at its own depth
// inside the box (a light Button at -2px), a geometry the notice does not share by design.
type Ring = { style: string; width: string; color: string };

const ringOf = (el: Locator): Promise<Ring> =>
  el.evaluate((node) => {
    const s = getComputedStyle(node);
    return { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
  });

/** `--color-rop-focus` as a computed colour, read like the rings (an outline of a probe). */
const focusToken = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.outline = '2px solid var(--color-rop-focus)';
    document.body.append(probe);
    const colour = getComputedStyle(probe).outlineColor;
    probe.remove();
    return colour;
  });

function expectVisibleRing(ring: Ring): void {
  expect(ring.style).not.toMatch(/^(none|hidden|)$/);
  expect(ring.width).not.toMatch(/^(0px|)$/);
  expect(ring.color).not.toBe('');
  expect(ring.color).not.toBe('rgba(0, 0, 0, 0)');
}

test('the Pro RebaseNotice focus ring equals the core Button focus ring (computed)', async ({ page }) => {
  await gotoStory(page, 'primitives-button--overview');
  // A light Button: its line is in the focus token (a filled one draws a white line inside its fill, #1031).
  const button = page.getByTestId('matrix-secondary-md');
  await page.keyboard.press('Shift');
  await button.focus();
  await expect(button).toBeFocused();
  const core = await ringOf(button);
  const token = await focusToken(page);

  await gotoStory(page, 'pro-rebasenotice--one-conflict');
  const notice = page.locator('.rop-pro-rebase-notice');
  await expect(notice).toBeVisible();
  // Keyboard modality first (so :focus-visible matches), then the focus from script, as the component does.
  await page.keyboard.press('Tab');
  await notice.evaluate((el) => (el as HTMLElement).focus());
  await expect(notice).toBeFocused();
  const pro = await ringOf(notice);

  expectVisibleRing(core);
  expectVisibleRing(pro);
  expect(core.color).toBe(token);
  expect(pro).toEqual(core);
});
