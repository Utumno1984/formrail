import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations, settleMotion } from './helpers/a11y';
import { colourOf, contrastRatio } from './helpers/colour';
import { keyboardFocus, ringOf, systemColour } from './helpers/field-focus';
import { inkOf } from './helpers/control-ink';
import { expectPlayToPass, gotoStory } from './helpers/story';
import { VIEWPORTS } from './helpers/viewports';

// The pressed and open look of a transparent or icon-only Button: a filled plate in the colour its content has at rest.
// It is a state, not the focus (e2e/focus-contract.spec.ts). The second half is about a toggle, `pressed` (#1116).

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

// `pressed`: a toggle that is on is the same plate for as long as it lasts, in the control ink whatever the variant.

const FIXTURES = 'internal-buttonpressedfixtures--';
const LIGHT = ['secondary-sm', 'secondary-md', 'secondary-lg', 'secondary-inline', 'ghost-sm', 'ghost-md', 'ghost-lg', 'ghost-inline', 'secondary-icon-xs', 'secondary-icon-sm', 'secondary-icon-md', 'ghost-icon-xs', 'ghost-icon-sm', 'ghost-icon-md'];
const byId = (page: Page, id: string) => page.getByTestId(id);

/** Turns every toggle of the fixture on or off, and waits for the plate to be there. */
async function setPressed(page: Page, pressed: boolean): Promise<void> {
  await page.evaluate(async (detail) => {
    window.dispatchEvent(new CustomEvent('rop-pressed', { detail }));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  }, pressed);
  await settleMotion(page);
}

/** What is drawn on the button: the colour of its icon and the fill of its text, as 8-bit channels. */
const contentColours = (button: Locator) =>
  button.evaluate((el) => {
    const channels = (value: string) => {
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    const svg = el.querySelector('svg');
    return [getComputedStyle(el).webkitTextFillColor, ...(svg ? [getComputedStyle(svg).color] : [])].map(channels);
  });

for (const [viewport, width, height] of VIEWPORTS) {
  test(`a toggle keeps its box, and its neighbours theirs, at ${viewport}, also with text at 200% @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await gotoStory(page, `${FIXTURES}geometry`);
    const boxes = () =>
      page.locator('#storybook-root :is(button, button svg, [data-neighbour])').evaluateAll((all) =>
        all.map((el) => {
          const { x, y, width: w, height: h } = el.getBoundingClientRect();
          return { name: `${el.tagName} ${el.closest('button')?.dataset.testid ?? el.textContent}`, values: [x, y, w, h] };
        }),
      );
    for (const font of ['100%', '200%']) {
      await page.evaluate(async (size) => {
        document.documentElement.style.fontSize = size;
        await document.fonts.ready;
      }, font);
      await setPressed(page, false);
      const rest = await boxes();
      expect(rest.length).toBeGreaterThan(60);
      // The two-line case is one: taller than a button of one line.
      expect((await byId(page, 'two-lines').boundingBox())!.height).toBeGreaterThan((await byId(page, 'secondary-md').boundingBox())!.height);
      for (const pressed of [true, false]) {
        await setPressed(page, pressed);
        await expect(page.locator(`button[aria-pressed="${pressed}"]`)).toHaveCount(await page.locator('#storybook-root button').count());
        const moved = (await boxes()).flatMap(({ name, values }, i) =>
          values.some((value, j) => Math.abs(value - rest[i]!.values[j]!) > 0.5) ? [`${name}: ${rest[i]!.values} -> ${values}`] : [],
        );
        expect(moved, `${pressed}, text at ${font}`).toEqual([]);
      }
    }
  });
}

for (const primary of ['default', '#ffe08a', '#1b1464']) {
  test(`the plate of a toggle does not follow the primary (${primary}): fill, content and the difference from off`, async ({ page }) => {
    await gotoStory(page, `${FIXTURES}geometry`);
    if (primary !== 'default') await page.evaluate((value) => document.documentElement.style.setProperty('--color-rop-primary', value), primary);
    const surfaces = [await colourOf(page, '--color-rop-surface'), await colourOf(page, '--color-rop-surface-subtle')];
    const ink = await inkOf(page.locator('#storybook-root button').first(), 'text-rop-control-ink');
    const off = new Map<string, number[]>();
    for (const id of LIGHT) {
      const [red, green, blue, alpha] = await colourOf(byId(page, id), 'backgroundColor', { alpha: true });
      off.set(id, alpha === 0 ? surfaces[0]! : [red!, green!, blue!]);
    }
    await setPressed(page, true);
    for (const id of LIGHT) {
      const button = byId(page, id);
      expect(await colourOf(button, 'backgroundColor'), id).toEqual(ink);
      for (const state of ['at rest', 'under the pointer']) {
        if (state === 'under the pointer') {
          await button.hover();
          await settleMotion(page);
        }
        const fill = await colourOf(button, 'backgroundColor');
        for (const surface of surfaces) expect(contrastRatio(fill, surface), `${id} ${state}`).toBeGreaterThanOrEqual(3);
        for (const content of await contentColours(button)) expect(contrastRatio(content, fill), `${id} ${state}`).toBeGreaterThanOrEqual(4.5);
        // In greyscale: the ratio is of the luminances alone.
        expect(contrastRatio(fill, off.get(id)!), `${id} ${state}`).toBeGreaterThanOrEqual(3);
        // The hover never lowers the contrast, and is a colour of its own.
        if (state === 'under the pointer') expect(contrastRatio(fill, surfaces[0]!), id).toBeGreaterThan(contrastRatio(ink, surfaces[0]!));
      }
    }
  });
}

test('held down while on: the same plate; a filled toggle has the fill it has while held down', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}geometry`);
  const ink = await inkOf(page.locator('#storybook-root button').first(), 'text-rop-control-ink');
  for (const id of ['secondary-md', 'ghost-md', 'ghost-inline', 'ghost-icon-md', 'primary-md', 'danger-md']) {
    await setPressed(page, false);
    const button = byId(page, id);
    await button.hover();
    await page.mouse.down();
    await settleMotion(page);
    const held = await colourOf(button, 'backgroundColor');
    await setPressed(page, true);
    const filled = /primary|danger/.test(id);
    expect(await colourOf(button, 'backgroundColor'), id).toEqual(filled ? held : ink);
    await page.mouse.up();
    await page.mouse.move(0, 0);
    await settleMotion(page);
    expect(await colourOf(button, 'backgroundColor'), id).toEqual(filled ? held : ink);
  }
});

test('focused, on, and on with the focus are three looks: the line is inside the plate', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}geometry`);
  for (const id of LIGHT) {
    const button = byId(page, id);
    const look = async () => ({ fill: await colourOf(button, 'backgroundColor', { alpha: true }), ring: await ringOf(button) });
    await setPressed(page, false);
    await keyboardFocus(page, button);
    const focused = await look();
    await setPressed(page, true);
    const both = await look();
    expect(both.ring, id).toEqual({ style: 'solid', width: '2px', offset: /icon-xs|inline/.test(id) ? '-3px' : '-4px' });
    const line = await colourOf(button, 'outlineColor');
    const plate = both.fill.slice(0, 3);
    expect(contrastRatio(line, plate), id).toBeGreaterThanOrEqual(3);
    // An inline button has the fill of a focused link otherwise: here the content stays readable.
    for (const content of await contentColours(button)) expect(contrastRatio(content, plate), id).toBeGreaterThanOrEqual(4.5);
    await button.blur();
    const on = await look();
    expect(on.ring.style, id).toBe('none');
    expect(on.fill, id).toEqual(both.fill);
    expect(focused.fill, id).not.toEqual(on.fill);
  }
});

test('forced colours: on and off are told apart, and the focus line shows on the plate', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, `${FIXTURES}geometry`);
  const text = await systemColour(page, 'ButtonText');
  const canvas = await inkOf(page.locator('#storybook-root button').first(), 'Canvas');
  for (const id of LIGHT) {
    const button = byId(page, id);
    await page.mouse.move(0, 0);
    await setPressed(page, false);
    // Transparent, a ghost shows the page.
    const [red, green, blue, alpha] = await colourOf(button, 'backgroundColor', { alpha: true });
    const off = alpha === 0 ? canvas : [red!, green!, blue!];
    await setPressed(page, true);
    for (const state of ['at rest', 'under the pointer']) {
      if (state === 'under the pointer') await button.hover();
      await settleMotion(page);
      const style = await button.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopColor]);
      expect(style, `${id} ${state}`).toEqual([text, text]);
      const plate = await colourOf(button, 'backgroundColor');
      expect(contrastRatio(plate, off), id).toBeGreaterThanOrEqual(3);
      for (const content of await contentColours(button)) expect(contrastRatio(content, plate), id).toBeGreaterThanOrEqual(4.5);
    }
    await keyboardFocus(page, button);
    // Not Highlight, which may be as dark or as light as the plate.
    const line = await colourOf(button, 'outlineColor');
    expect((await ringOf(button)).style, id).toBe('solid');
    expect(contrastRatio(line, await colourOf(button, 'backgroundColor')), id).toBeGreaterThanOrEqual(3);
  }
});

test('print: the look at rest, never surface-coloured text without its plate', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}geometry`);
  await setPressed(page, true);
  await page.emulateMedia({ media: 'print' });
  await settleMotion(page);
  const surface = await colourOf(page, '--color-rop-surface');
  for (const id of LIGHT) {
    const button = byId(page, id);
    for (const content of await contentColours(button)) expect(contrastRatio(content, surface), id).toBeGreaterThanOrEqual(4.5);
    const [red, green, blue, alpha] = await colourOf(button, 'backgroundColor', { alpha: true });
    if (alpha !== 0) expect([red, green, blue], id).toEqual(surface);
  }
});

test('disabled, unavailable, pending, your own colour, a menu trigger and a raw aria-pressed', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}states`);
  const [ink, surface, grey] = [await inkOf(page.locator('#storybook-root button').first(), 'text-rop-control-ink'), await colourOf(page, '--color-rop-surface'), await colourOf(page, '--color-rop-disabled-content')];
  const look = (id: string) =>
    byId(page, id).evaluate((el) => {
      const s = getComputedStyle(el);
      return [s.color, s.webkitTextFillColor, s.backgroundColor, s.borderTopColor, s.outlineOffset, s.transitionProperty];
    });
  for (const id of ['disabled', 'reason']) {
    await setPressed(page, false);
    const off = await look(id);
    await setPressed(page, true);
    await expect(byId(page, id)).toHaveAttribute('aria-pressed', 'true');
    expect(await look(id), id).toEqual(off);
    expect(await contentColours(byId(page, id)), id).toEqual([grey, grey]);
  }
  await expect(byId(page, 'pending')).toHaveAttribute('aria-busy', 'true');
  expect(await colourOf(byId(page, 'pending'), 'backgroundColor')).toEqual(ink);
  expect(await contentColours(byId(page, 'pending'))).toEqual([surface, surface]);
  // Pending does nothing, so the pointer changes nothing.
  await byId(page, 'pending').hover();
  await settleMotion(page);
  expect(await colourOf(byId(page, 'pending'), 'backgroundColor')).toEqual(ink);
  expect(await colourOf(byId(page, 'consumer'), 'backgroundColor')).toEqual(await colourOf(page, '--color-rop-error'));
  expect(await contentColours(byId(page, 'consumer'))).toEqual([surface, surface]);
  await expect(byId(page, 'raw')).toHaveAttribute('aria-pressed', 'true');
  expect(await look('raw')).toEqual(await look('plain'));
  // One plate, also while its menu is open.
  const menu = byId(page, 'menu');
  await menu.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await settleMotion(page);
  await expect(menu).toHaveAttribute('aria-pressed', 'true');
  expect(await colourOf(menu, 'backgroundColor')).toEqual(ink);
  expect(await contentColours(menu)).toEqual([surface, surface]);
});

test('a click, Enter and Space each call onClick once @engines', async ({ page }) => {
  await gotoStory(page, `${FIXTURES}activation`);
  const toggle = page.getByRole('button', { name: 'Follow', exact: true });
  const does = async (count: number) => {
    await expect(page.getByTestId('clicks')).toHaveText(`clicks ${count}`);
    await expect(toggle).toHaveAttribute('aria-pressed', String(count % 2 === 1));
  };
  await toggle.click();
  await does(1);
  await toggle.focus();
  await page.keyboard.press('Enter');
  await does(2);
  await page.keyboard.press('Space');
  await does(3);
});

test.describe('on a phone', () => {
  // `isMobile` gives the media features of a phone; Firefox does not have it.
  test.skip(({ browserName }) => browserName === 'firefox', 'isMobile is not supported in Firefox');
  test.use({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  test('a tap calls onClick once, and leaves no hover look @engines', async ({ page }) => {
    await gotoStory(page, `${FIXTURES}activation`);
    expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
    const toggle = page.getByRole('button', { name: 'Follow', exact: true });
    const ink = await inkOf(page.locator('#storybook-root button').first(), 'text-rop-control-ink');
    const off = await colourOf(toggle, 'backgroundColor');
    for (const count of [1, 2]) {
      await toggle.tap();
      await expect(page.getByTestId('clicks')).toHaveText(`clicks ${count}`);
      // A phone leaves `:hover` on what was tapped; the emulated tap does not, so the pointer is put there.
      await toggle.hover();
      expect(await toggle.evaluate((el) => el.matches(':hover'))).toBe(true);
      await settleMotion(page);
      expect(await colourOf(toggle, 'backgroundColor'), `after tap ${count}`).toEqual(count === 1 ? ink : off);
    }
  });
});

test('the Toggle story: its play function, from either state and variant, and no accessibility violation', async ({ page }) => {
  await expectPlayToPass(page, 'primitives-button--toggle');
  await expectNoA11yViolations(page);
  await expectPlayToPass(page, 'primitives-button--toggle', 'variant:ghost;initiallyPressed:!true');
  await expectPlayToPass(page, 'primitives-button--playground', 'variant:secondary;pressed:!true');
});

for (const [width, font] of [[360, '100%'], [375, '200%'], [412, '200%']] as const) {
  test(`the Toggle story with text at ${font} fits ${width}px, each label on one line @engines`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await gotoStory(page, 'primitives-button--toggle');
    await page.evaluate(async (size) => {
      document.documentElement.style.fontSize = size;
      await document.fonts.ready;
    }, font);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const heights = await page.getByRole('button', { name: 'Follow', exact: true }).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height));
    expect(heights.length).toBeGreaterThan(8);
    // The button of the first row has the whole width for itself.
    expect(Math.max(...heights) - heights[0]!).toBeLessThanOrEqual(0.5);
  });
}
