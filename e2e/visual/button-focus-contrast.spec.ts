import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from '../helpers/colour';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { gotoStory } from '../helpers/story';

// The 3:1 pixel check of the Button focus line (#1031, WCAG 1.4.11), on the rest, hover and pressed fills. It lives in
// e2e/visual/ because the pixel helper runs only in the pinned image of the `visual` job (see focus-contrast.spec.ts);
// the geometry and colour of the same states are in e2e/button-focus.spec.ts, under the same test names.

const STORY = 'primitives-button--focus-state';
const sample = (page: Page, variant: string, size: string) => page.getByTestId(`focus-${variant}-${size}`);

/** The check at rest, with the pointer over the button, and while it is pressed. */
async function contrastAtRestHoverAndPressed(page: Page, target: Locator): Promise<void> {
  await expectFocusContrastChange(target);
  await target.hover();
  await expectFocusContrastChange(target);
  await page.mouse.down();
  try {
    await expectFocusContrastChange(target);
  } finally {
    await page.mouse.up();
    await page.mouse.move(0, 0);
  }
}

test.describe('Button focus: contrast of the line', () => {
  test('secondary: inset focus line in the focus colour, every size', async ({ page }) => {
    await gotoStory(page, STORY);
    for (const size of ['sm', 'md', 'lg']) await contrastAtRestHoverAndPressed(page, sample(page, 'secondary', size));
  });

  test('primary and danger: white line inside the fill, -3px on icon-xs', async ({ page }) => {
    await gotoStory(page, STORY);
    for (const variant of ['primary', 'danger']) {
      for (const size of ['md', 'icon-xs']) await contrastAtRestHoverAndPressed(page, sample(page, variant, size));
    }
  });

  test('transparent and icon-only buttons: the line is in the content colour', async ({ page }) => {
    await gotoStory(page, STORY);
    for (const [variant, size] of [['ghost', 'md'], ['ghost', 'icon-xs'], ['secondary', 'icon-sm']]) {
      await expectFocusContrastChange(sample(page, variant!, size!));
    }
  });

  // A disabled control that stays focusable draws its line in the disabled grey, `--color-rop-disabled-content`: the
  // scoped rule of design principle 6, as WCAG 1.4.11 exempts an inactive control from 3:1. The exemption is by name
  // (INACTIVE_FOCUS_LINES): the line must still be there and change pixels, in that grey, with no 3:1 threshold.
  test('aria-disabled with a reason: inset line in the disabled grey, exempt from 3:1 by name', async ({ page }) => {
    for (const variant of ['primary', 'secondary', 'ghost', 'danger']) {
      await gotoStory(page, STORY, `variant:${variant};ariaDisabled:!true`);
      const target = page.getByTestId('focus-marked');
      await expectFocusContrastChange(target, { inactive: 'Button, aria-disabled with a reason' });
      expect(await target.evaluate((el) => getComputedStyle(el).outlineStyle), `${variant}: a solid line`).toBe('solid');
      expect(await colourOf(target, 'outlineColor'), `${variant}: the line is the disabled grey`).toEqual(
        await colourOf(page, '--color-rop-disabled-content'),
      );
    }
  });
});
