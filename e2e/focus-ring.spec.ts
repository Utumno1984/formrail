import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The keyboard focus ring is drawn with --color-rop-focus (blue-800 by default), not with the primary (#863): a
// consumer that sets a light primary keeps a visible ring, and forced-colors mode uses the system Highlight colour.
const BLUE = [6, 68, 130];

/** Keyboard modality first (so `:focus-visible` matches), then the focus on the element, as the Pro RebaseNotice test does. */
async function focusFromKeyboard(page: Page, target: Locator): Promise<void> {
  await page.keyboard.press('Tab');
  await target.focus();
  await expect(target).toBeFocused();
}

const ringOf = (el: Locator) =>
  el.evaluate((node) => {
    const s = getComputedStyle(node);
    return { style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
  });

test.describe('focus token: independent of the primary', () => {
  // The theme is picked in the story itself, as a user does (the Switcher play ends back on Default, so story args
  // would not survive it): a preset radio, or "Custom colour" plus the colour input.
  for (const [name, preset, hex] of [
    ['a light custom primary', 'Custom colour', '#ffd84d'],
    ['the violet preset', 'Violet', null],
    ['the forest preset', 'Forest', null],
    ['a dark custom primary', 'Custom colour', '#10081c'],
  ] as const) {
    test(`Theming, ${name}: the ring of a focused Button is still blue-800`, async ({ page }) => {
      await gotoStory(page, 'foundations-theming--switcher');
      await page.getByRole('radio', { name: preset }).click();
      if (hex) await page.getByLabel('Primary').fill(hex);
      const approve = page.getByRole('button', { name: 'Approve' });
      const fill = await colourOf(approve, 'backgroundColor');
      expect(fill).not.toEqual(BLUE);
      if (hex) expect(fill).toEqual([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
      // The light Cancel draws the focus token; the filled Approve a line in its contrast colour inside the fill (#1031).
      const cancel = page.getByRole('button', { name: 'Cancel' });
      await focusFromKeyboard(page, cancel);
      expect(await colourOf(cancel, 'outlineColor')).toEqual(BLUE);
      expect((await ringOf(cancel)).style).toBe('solid');
      await focusFromKeyboard(page, approve);
      expect(await colourOf(approve, 'outlineColor')).toEqual(await colourOf(approve, 'color'));
      expect(await colourOf(approve, 'outlineColor')).not.toEqual(fill);
      expect((await ringOf(approve)).style).toBe('solid');
    });
  }

  test('a scoped primary (violet, then a nested forest) leaves the ring blue @engines', async ({ page }) => {
    await expectPlayToPass(page, 'foundations-theming--scoped-derived-states');
    const cancel = page.getByRole('button', { name: 'Cancel', exact: true });
    await focusFromKeyboard(page, cancel);
    expect(await colourOf(cancel, 'outlineColor')).toEqual(BLUE);
    // Filled: the line is the contrast colour inside the fill (#1031), never the scoped primary.
    for (const name of ['Approve', 'Approve nested']) {
      const button = page.getByRole('button', { name, exact: true });
      await focusFromKeyboard(page, button);
      expect(await colourOf(button, 'outlineColor'), name).toEqual(await colourOf(button, 'color'));
      expect(await colourOf(button, 'outlineColor'), name).not.toEqual(await colourOf(button, 'backgroundColor'));
    }
  });

  test('a consumer that redeclares --color-rop-focus wins in the whole subtree', async ({ page }) => {
    await gotoStory(page, 'primitives-button--overview');
    await page.addStyleTag({ content: ':root { --color-rop-focus: #b3125e; }' });
    // A light Button: a filled one draws its contrast colour inside the fill (#1031).
    const button = page.getByTestId('matrix-secondary-md');
    await focusFromKeyboard(page, button);
    expect(await colourOf(button, 'outlineColor')).toEqual([179, 18, 94]);
  });

  test('an aria-disabled Button stays in the Tab order and keeps the ring; a native disabled one is skipped', async ({ page }) => {
    await gotoStory(page, 'primitives-button--disabled-reason');
    const exportButton = page.getByRole('button', { name: 'Export' });
    await expect(exportButton).toHaveAttribute('aria-disabled', 'true');
    await focusFromKeyboard(page, exportButton);
    // Its line is in the disabled grey (#876), not in the focus colour.
    expect(await colourOf(exportButton, 'outlineColor')).toEqual(await colourOf(page, '--color-rop-disabled-content'));
    expect(await ringOf(exportButton)).toMatchObject({ style: 'solid', width: '2px' });

    await gotoStory(page, 'primitives-button--disabled');
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'After' })).toBeFocused();
    expect((await ringOf(page.getByRole('button', { name: 'Unavailable' }))).style).toBe('none');
  });

  test('the Pro RebaseNotice follows the redeclared focus token, and ignores the primary', async ({ page }) => {
    await gotoStory(page, 'pro-rebasenotice--one-conflict');
    await page.addStyleTag({ content: ':root { --color-rop-primary: #ffd84d; --color-rop-focus: #b3125e; }' });
    const notice = page.locator('.rop-pro-rebase-notice');
    await expect(notice).toBeVisible();
    await page.keyboard.press('Tab');
    await notice.evaluate((el) => (el as HTMLElement).focus());
    await expect(notice).toBeFocused();
    expect(await colourOf(notice, 'outlineColor')).toEqual([179, 18, 94]);
  });
});

// @engines: Chromium's forced-colors emulation forces every outline to its Highlight on its own, so only Firefox (an
// outline without the rule becomes CanvasText) and WebKit (no forcing: the token blue stays) prove the rule is there.
test.describe('forced-colors: the ring is the system Highlight colour @engines', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
  });

  /** What a system colour computes to as an outline colour in this browser: a probe read like the controls (colourOf). */
  async function systemColour(page: Page, name: 'Highlight' | 'CanvasText'): Promise<number[]> {
    await page.evaluate((colour) => {
      const probe = document.createElement('span');
      probe.id = 'focus-ring-probe';
      probe.style.outline = `2px solid ${colour}`;
      document.body.append(probe);
    }, name);
    const probe = page.locator('#focus-ring-probe');
    try {
      return await colourOf(probe, 'outlineColor');
    } finally {
      await probe.evaluate((el) => el.remove());
    }
  }

  /** `Highlight`, after checking it is told apart from the text colour the browser forces on an outline without the rule. */
  async function highlight(page: Page): Promise<number[]> {
    const hl = await systemColour(page, 'Highlight');
    expect(hl).not.toEqual(await systemColour(page, 'CanvasText'));
    expect(hl).not.toEqual(BLUE);
    return hl;
  }

  test('Button and Input', async ({ page }) => {
    await gotoStory(page, 'primitives-button--overview');
    const button = page.locator('#storybook-root button:not(:disabled)').first();
    await focusFromKeyboard(page, button);
    const hl = await highlight(page);
    expect(await colourOf(button, 'outlineColor')).toEqual(hl);
    expect((await ringOf(button)).style).toBe('solid');

    await gotoStory(page, 'forms-input--playground');
    const input = page.getByRole('textbox').first();
    await focusFromKeyboard(page, input);
    expect(await colourOf(input, 'outlineColor')).toEqual(hl);
    expect((await ringOf(input)).style).toBe('solid');
  });

  test('Pro RebaseNotice', async ({ page }) => {
    await gotoStory(page, 'pro-rebasenotice--one-conflict');
    const notice = page.locator('.rop-pro-rebase-notice');
    await expect(notice).toBeVisible();
    await page.keyboard.press('Tab');
    await notice.evaluate((el) => (el as HTMLElement).focus());
    await expect(notice).toBeFocused();
    expect(await colourOf(notice, 'outlineColor')).toEqual(await highlight(page));
    expect((await ringOf(notice)).style).toBe('solid');
  });

});

test('Foundations/Focus: every variant draws the expected ring (play) and the story is stable at rest', async ({ page }) => {
  await expectPlayToPass(page, 'foundations-focus--variants');
  await expectPlayToPass(page, 'foundations-focus--light-primary');
});
