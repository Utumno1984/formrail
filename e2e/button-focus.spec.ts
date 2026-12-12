import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf } from './helpers/colour';
import { expectFocusRingInside } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The keyboard focus of Button drawn inside its box (#1031, design principle 6): the geometry and the colour of each
// family, read from the computed style, and `expectFocusRingInside` (inside the box, no contact, nothing moves). The
// 3:1 pixel check of the same states lives in e2e/visual/button-focus-contrast.spec.ts (it needs the pinned image).

const STORY = 'primitives-button--focus-state';
const sample = (page: Page, variant: string, size: string) => page.getByTestId(`focus-${variant}-${size}`);
const marked = (page: Page) => page.getByTestId('focus-marked');

type Ring = { style: string; width: string; offset: string; radius: string };
const ringOf = (el: Locator): Promise<Ring> =>
  el.evaluate((node) => {
    const s = getComputedStyle(node);
    return { style: s.outlineStyle, width: s.outlineWidth, offset: s.outlineOffset, radius: s.borderTopLeftRadius };
  });

/** Keyboard modality first (so `:focus-visible` matches), then the focus on the element. */
async function keyboardFocus(page: Page, target: Locator): Promise<void> {
  await page.keyboard.press('Shift');
  await target.focus();
  expect(await target.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
}

/** The geometry check at rest, with the pointer over the button, and while it is pressed. */
async function insideAtRestHoverAndPressed(page: Page, target: Locator): Promise<void> {
  await expectFocusRingInside(target);
  await target.hover();
  await expectFocusRingInside(target);
  await page.mouse.down();
  try {
    await expectFocusRingInside(target);
  } finally {
    await page.mouse.up();
    await page.mouse.move(0, 0);
  }
}

test.describe('Button focus inside the box', () => {
  test('the FocusState play passes (Tab, offset of the family, Enter)', async ({ page }) => {
    await expectPlayToPass(page, STORY);
    await expectPlayToPass(page, STORY, 'variant:ghost;size:icon-xs');
    await expectPlayToPass(page, STORY, 'ariaDisabled:!true');
  });

  test('secondary: inset focus line in the focus colour, every size', async ({ page }) => {
    await gotoStory(page, STORY);
    const focus = await colourOf(page, '--color-rop-focus');
    for (const size of ['sm', 'md', 'lg']) {
      const button = sample(page, 'secondary', size);
      await keyboardFocus(page, button);
      expect(await ringOf(button), size).toMatchObject({ style: 'solid', width: '2px', offset: '-2px' });
      expect(await colourOf(button, 'outlineColor'), size).toEqual(focus);
      await insideAtRestHoverAndPressed(page, button);
    }
  });

  test('primary and danger: white line inside the fill, -3px on icon-xs', async ({ page }) => {
    await gotoStory(page, STORY);
    const contrast = await colourOf(page, '--color-rop-primary-contrast');
    for (const variant of ['primary', 'danger']) {
      for (const size of ['sm', 'md', 'lg', 'icon-xs', 'icon-sm', 'icon-md']) {
        const button = sample(page, variant, size);
        await keyboardFocus(page, button);
        expect(await ringOf(button), `${variant} ${size}`).toMatchObject({ style: 'solid', width: '2px', offset: size === 'icon-xs' ? '-3px' : '-4px' });
        expect(await colourOf(button, 'outlineColor'), `${variant} ${size}`).toEqual(contrast);
        if (size === 'md' || size === 'icon-xs') await insideAtRestHoverAndPressed(page, button);
        else await expectFocusRingInside(button);
      }
    }
    // An asChild link takes the rule of its variant.
    await gotoStory(page, 'primitives-button--as-link');
    const link = page.getByRole('link', { name: 'Go to details' });
    await keyboardFocus(page, link);
    expect(await ringOf(link)).toMatchObject({ style: 'solid', width: '2px', offset: '-4px' });
    expect(await colourOf(link, 'outlineColor')).toEqual(contrast);
  });

  test('transparent and icon-only buttons: the line is in the content colour', async ({ page }) => {
    await gotoStory(page, STORY);
    const cases = [
      ...['sm', 'md', 'lg', 'icon-xs', 'icon-sm', 'icon-md'].map((size) => ['ghost', size]),
      ...['icon-xs', 'icon-sm', 'icon-md'].map((size) => ['secondary', size]),
    ];
    for (const [variant, size] of cases) {
      const button = sample(page, variant!, size!);
      await keyboardFocus(page, button);
      expect(await ringOf(button), `${variant} ${size}`).toEqual({ style: 'solid', width: '2px', offset: '-2px', radius: '8px' });
      expect(await colourOf(button, 'outlineColor'), `${variant} ${size}`).toEqual(await colourOf(button, 'color'));
      await expectFocusRingInside(button);
    }
    // A consumer text colour: the line follows it.
    const ghost = sample(page, 'ghost', 'md');
    await page.addStyleTag({ content: '[data-testid="focus-ghost-md"] { color: rgb(179, 18, 94) !important; }' });
    await keyboardFocus(page, ghost);
    expect(await colourOf(ghost, 'outlineColor')).toEqual([179, 18, 94]);
  });

  test('aria-disabled with a reason: inset 2px line in the disabled grey, kept inside, the hint opens on Tab and nothing moves', async ({ page }) => {
    for (const variant of ['primary', 'secondary', 'ghost', 'danger']) {
      for (const size of ['md', 'icon-xs']) {
        await gotoStory(page, STORY, `variant:${variant};size:${size};ariaDisabled:!true`);
        // A disabled control that keeps the focus draws its line in the disabled grey (#876), whatever the variant.
        const focus = await colourOf(page, '--color-rop-disabled-content');
        const button = marked(page);
        await expect(button).toHaveAttribute('aria-disabled', 'true');
        await keyboardFocus(page, button);
        expect(await ringOf(button), `${variant} ${size}`).toMatchObject({ style: 'solid', width: '2px', offset: '-2px' });
        expect(await colourOf(button, 'outlineColor'), `${variant} ${size}`).toEqual(focus);
        await expectFocusRingInside(button);
        // The hint opens on a real Tab (never on a focus moved by a script, as the helper's) and moves nothing.
        await page.locator('body').click({ position: { x: 1, y: 1 } });
        const boxes = () =>
          page.locator('#storybook-root button').evaluateAll((els) => els.map((el) => JSON.stringify(el.getBoundingClientRect())));
        const before = await boxes();
        await page.keyboard.press('Tab');
        await expect(button).toBeFocused();
        await expect(page.getByRole('tooltip')).toHaveText('Select at least one record');
        expect(await boxes(), `${variant} ${size}`).toEqual(before);
      }
    }
  });

  test('aria-disabled toggled while the button has the focus: the line stays, nothing moves', async ({ page }) => {
    await gotoStory(page, STORY);
    for (const [variant, before] of [['primary', '-4px'], ['secondary', '-2px']] as const) {
      await setArgs(page, { variant, ariaDisabled: false });
      const button = marked(page);
      await expect(button).not.toHaveAttribute('aria-disabled');
      await keyboardFocus(page, button);
      await expect.poll(async () => (await ringOf(button)).offset, variant).toBe(before);
      const box = await button.boundingBox();
      await setArgs(page, { ariaDisabled: true });
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      await expect(button).toBeFocused();
      expect(await ringOf(button), variant).toMatchObject({ style: 'solid', width: '2px', offset: '-2px' });
      expect(await button.boundingBox(), variant).toEqual(box);
    }
  });

  test('pointer focus draws no line', async ({ page }) => {
    await gotoStory(page, STORY);
    for (const [variant, size] of [['primary', 'md'], ['secondary', 'md'], ['ghost', 'md'], ['danger', 'icon-xs'], ['secondary', 'icon-sm']]) {
      const button = sample(page, variant!, size!);
      await button.click();
      await expect(button).toBeFocused();
      expect(await button.evaluate((el) => el.matches(':focus-visible')), `${variant} ${size}`).toBe(false);
      expect((await ringOf(button)).style, `${variant} ${size}`).toBe('none');
    }
  });

  test('custom radius: the line stays concentric', async ({ page }) => {
    await gotoStory(page, STORY);
    // What a consumer `rounded-full` computes to (the host's own Tailwind build generates it).
    await page.addStyleTag({ content: '[data-testid="focus-secondary-md"], [data-testid="focus-primary-md"], [data-testid="focus-ghost-icon-md"] { border-radius: 9999px; }' });
    for (const id of ['secondary-md', 'primary-md', 'ghost-icon-md']) {
      const button = page.getByTestId(`focus-${id}`);
      await keyboardFocus(page, button);
      expect((await ringOf(button)).radius, id).toBe('9999px');
      await expectFocusRingInside(button);
    }
  });
});

// @engines: Chromium's forced-colors emulation forces every outline to Highlight on its own, so Firefox and WebKit are
// the engines that prove the rule is there (see e2e/focus-ring.spec.ts).
test('forced colours: Highlight on every variant @engines', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, STORY);
  const system = (name: string) =>
    page.evaluate((colour) => {
      const probe = document.createElement('span');
      probe.style.outline = `2px solid ${colour}`;
      document.body.append(probe);
      const value = getComputedStyle(probe).outlineColor;
      probe.remove();
      return value;
    }, name);
  const highlight = await system('Highlight');
  // Told apart from the text colour an engine forces on an outline without the rule.
  expect(highlight).not.toBe(await system('CanvasText'));
  const cases = ['primary', 'secondary', 'ghost', 'danger'].flatMap((variant) => [sample(page, variant, 'md'), sample(page, variant, 'icon-xs')]);
  for (const button of cases) {
    await keyboardFocus(page, button);
    expect(await button.evaluate((el) => getComputedStyle(el).outlineColor)).toBe(highlight);
  }
  await gotoStory(page, STORY, 'ariaDisabled:!true');
  await keyboardFocus(page, marked(page));
  expect(await marked(page).evaluate((el) => getComputedStyle(el).outlineColor)).toBe(highlight);
});

/** Updates the args of the current story the way the Controls panel does (no remount). */
const setArgs = (page: Page, updatedArgs: Record<string, unknown>) =>
  page.evaluate((args) => {
    const w = window as unknown as {
      __STORYBOOK_ADDONS_CHANNEL__: { emit: (e: string, p: unknown) => void };
      __STORYBOOK_PREVIEW__: { currentRender: { id: string } };
    };
    w.__STORYBOOK_ADDONS_CHANNEL__.emit('updateStoryArgs', { storyId: w.__STORYBOOK_PREVIEW__.currentRender.id, updatedArgs: args });
  }, updatedArgs);
