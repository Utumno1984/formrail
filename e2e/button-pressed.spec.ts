import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf, contrastRatio } from './helpers/colour';
import { keyboardFocus, ringOf, systemColour } from './helpers/field-focus';
import { gotoStory } from './helpers/story';

// The pressed and open look of a transparent or icon-only Button: a filled plate in the colour its content has at rest.
// It is a state, not the focus (e2e/focus-contract.spec.ts).

const STORY = 'primitives-button--focus-state';
const sample = (page: Page, id: string) => page.getByTestId(`focus-${id}`);
const glyph = (button: Locator) => button.locator('svg').first();
/** The fill of the label: the colour of the text stays the one of the plate. */
const textFill = (button: Locator) => button.evaluate((el) => getComputedStyle(el).webkitTextFillColor);
/** As the trigger of a menu or of a panel that is showing. */
const open = (button: Locator) =>
  button.evaluate((el) => {
    el.setAttribute('aria-haspopup', 'menu');
    el.setAttribute('data-state', 'open');
  });
const settled = (page: Page) => page.addStyleTag({ content: '* { transition: none !important; }' });

async function expectPlate(page: Page, button: Locator, colour: number[], what: string): Promise<void> {
  const surface = await colourOf(page, '--color-rop-surface');
  expect(await colourOf(button, 'backgroundColor'), what).toEqual(colour);
  if (await glyph(button).count()) expect(await colourOf(glyph(button), 'color'), what).toEqual(surface);
  else expect(await textFill(button), what).toBe(`rgb(${surface.join(', ')})`);
  expect(contrastRatio(colour, surface), what).toBeGreaterThanOrEqual(4.5);
}

test('transparent and icon-only buttons: a plate in the colour of the content, pressed or open', async ({ page }) => {
  await gotoStory(page, STORY);
  await settled(page);
  for (const id of ['ghost-sm', 'ghost-md', 'ghost-icon-xs', 'ghost-icon-md', 'secondary-icon-xs', 'secondary-icon-md']) {
    const button = sample(page, id);
    const rest = await colourOf(button, 'color');
    const background = await colourOf(button, 'backgroundColor', { alpha: true });
    await button.hover();
    await page.mouse.down();
    await expectPlate(page, button, rest, `${id} pressed`);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    expect(await colourOf(button, 'backgroundColor', { alpha: true }), `${id} released`).toEqual(background);
    await open(button);
    await expectPlate(page, button, rest, `${id} open`);
    await button.hover();
    await expectPlate(page, button, rest, `${id} open, under the pointer`);
    await page.mouse.move(0, 0);
    // The trigger of a Collapsible is open too, but pops up nothing.
    await button.evaluate((el) => el.removeAttribute('aria-haspopup'));
    expect(await colourOf(button, 'backgroundColor', { alpha: true }), `${id}, trigger of a Collapsible`).toEqual(background);
  }
});

test('a danger icon and a consumer colour: the plate takes them', async ({ page }) => {
  await gotoStory(page, STORY);
  await settled(page);
  await page.addStyleTag({ content: '[data-testid="focus-ghost-icon-sm"] { color: var(--color-rop-error) !important; } [data-testid="focus-ghost-lg"] { color: rgb(179, 18, 94) !important; }' });
  for (const [id, colour] of [['ghost-icon-sm', await colourOf(page, '--color-rop-error')], ['ghost-lg', [179, 18, 94]]] as [string, number[]][]) {
    await open(sample(page, id));
    await expectPlate(page, sample(page, id), colour, id);
  }
});

test('filled and text buttons keep their own look; an unavailable button has no plate', async ({ page }) => {
  await gotoStory(page, STORY);
  await settled(page);
  for (const id of ['primary-icon-md', 'danger-icon-md', 'secondary-md']) {
    const rest = await colourOf(sample(page, id), 'backgroundColor');
    await open(sample(page, id));
    expect(await colourOf(sample(page, id), 'backgroundColor'), id).toEqual(rest);
  }
  for (const state of ['disabled', 'aria-disabled']) {
    const button = sample(page, 'ghost-icon-md');
    await button.evaluate((el, name) => el.setAttribute(name, 'true'), state);
    await open(button);
    expect(await colourOf(button, 'backgroundColor', { alpha: true }), state).not.toEqual(await colourOf(button, 'color', { alpha: true }));
    await button.evaluate((el, name) => el.removeAttribute(name), state);
  }
});

test('the focus line stays visible on the plate, and is told apart from it', async ({ page }) => {
  await gotoStory(page, STORY);
  await settled(page);
  for (const id of ['ghost-md', 'secondary-icon-md']) {
    const button = sample(page, id);
    await open(button);
    await keyboardFocus(page, button);
    expect(await ringOf(button), id).toEqual({ style: 'solid', width: '2px', offset: '-2px' });
    const line = await colourOf(button, 'outlineColor');
    expect(line, id).toEqual(await colourOf(page, '--color-rop-surface'));
    expect(contrastRatio(line, await colourOf(button, 'backgroundColor')), id).toBeGreaterThanOrEqual(3);
  }
});

test('forced colours: a filled plate without the focus, a Highlight line with it', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, STORY);
  await settled(page);
  const button = sample(page, 'ghost-icon-md');
  expect((await colourOf(button, 'backgroundColor', { alpha: true }))[3], 'no plate at rest').toBe(0);
  await open(button);
  const plate = await colourOf(button, 'backgroundColor');
  expect((await colourOf(button, 'backgroundColor', { alpha: true }))[3]).toBe(255);
  // The system colour, not the one the theme gives to the content.
  expect(await button.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(await systemColour(page, 'ButtonText'));
  expect(contrastRatio(plate, await colourOf(glyph(button), 'color'))).toBeGreaterThanOrEqual(4.5);
  expect((await ringOf(button)).style).toBe('none');
  await keyboardFocus(page, button);
  expect(await button.evaluate((el) => getComputedStyle(el).outlineColor)).toBe(await systemColour(page, 'Highlight'));
});

test('motion: the feedback tokens, none with reduced motion', async ({ page }) => {
  await gotoStory(page, STORY);
  const transition = () => sample(page, 'ghost-icon-md').evaluate((el) => `${getComputedStyle(el).transitionProperty} ${getComputedStyle(el).transitionDuration}`);
  expect(await transition()).toBe('background-color 0.12s');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await transition()).toBe('all 0s');
});
