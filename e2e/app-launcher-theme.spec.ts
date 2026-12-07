import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf, contrastRatio } from './helpers/colour';
import { gotoStory } from './helpers/story';

// The pressed fill of a tile follows the primary. `userEvent.hover` does not trigger `:active`, so the mouse is
// Playwright's real one; it moves away before `mouse.up()` so the press never becomes a click (no navigation).
// Expected colours: `color-mix(in srgb, <primary> 16%, white)`, computed from the formula in tokens.css.
type Rgb = [number, number, number];

const DEFAULT_PRESSED: Rgb = [216, 232, 248]; // #0a6ed1 at 16% over white
const VIOLET_PRESSED: Rgb = [231, 224, 240]; // #6b3fa0 at 16% over white
const OLD_BLUE_50: Rgb = [235, 243, 251];
const VIOLET = '#6b3fa0';
const BLUE: Rgb = [10, 110, 209];

// Transitions off: every style is read in its final state.
test.use({ reducedMotion: 'reduce' });

const tile = (page: Page, id: string) => page.locator(`[data-rop-app-id="${id}"]`);

/** Redeclares the primary on the list item that wraps a tile (a scope around part of the launcher). */
const scope = (target: Locator, value: string) => target.evaluate((el, v) => el.closest('li')!.style.setProperty('--color-rop-primary', v), value);

/** Holds the real mouse down on the tile and returns its background; the caller releases with `release`. */
async function press(page: Page, target: Locator) {
  await target.hover();
  await page.mouse.down();
}
async function release(page: Page) {
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

test.describe('Navigation/AppLauncher: pressed tile and theme', () => {
  test.beforeEach(async ({ page }) => {
    await gotoStory(page, 'navigation-applauncher--apps');
    await page.mouse.move(0, 0);
  });

  test('pressed tile uses the primary tint (default theme)', async ({ page }) => {
    const one = tile(page, 'one');
    await press(page, one);
    expect(await colourOf(one, 'backgroundColor')).toEqual(DEFAULT_PRESSED);
    expect(await colourOf(one, 'backgroundColor')).not.toEqual(OLD_BLUE_50);
    expect(await colourOf(one, 'borderTopColor')).toEqual(BLUE);
    await release(page);
  });

  test('pressed tile follows a scoped primary', async ({ page }) => {
    const one = tile(page, 'one');
    const three = tile(page, 'three');
    await scope(one, VIOLET);
    await press(page, one);
    expect(await colourOf(one, 'backgroundColor')).toEqual(VIOLET_PRESSED);
    await release(page);
    // A tile outside the wrapper keeps the default tint.
    await press(page, three);
    expect(await colourOf(three, 'backgroundColor')).toEqual(DEFAULT_PRESSED);
    await release(page);
  });

  test('a nested scope: the tile follows the nearest primary', async ({ page }) => {
    const one = tile(page, 'one');
    await one.evaluate((el, v) => el.closest('ul')!.style.setProperty('--color-rop-primary', v), '#b3125e');
    await scope(one, VIOLET);
    await press(page, one);
    expect(await colourOf(one, 'backgroundColor')).toEqual(VIOLET_PRESSED);
    await release(page);
  });

  test('pressed tile keeps AA contrast', async ({ page }) => {
    for (const primary of [null, VIOLET]) {
      const one = tile(page, 'one');
      if (primary) await scope(one, primary);
      await press(page, one);
      const fill = await colourOf(one, 'backgroundColor');
      const colours = await one.evaluate((el) => {
        const texts: string[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (n.textContent?.trim() && n.parentElement) texts.push(n.parentElement.tagName + ':' + getComputedStyle(n.parentElement).color);
        }
        return texts;
      });
      expect(colours.length).toBeGreaterThan(0);
      for (const entry of colours) {
        const m = entry.match(/(\d+), (\d+), (\d+)/)!;
        expect(contrastRatio([+m[1]!, +m[2]!, +m[3]!], fill), `text ${entry} on ${fill}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrastRatio(await colourOf(one, 'borderTopColor'), fill), 'border').toBeGreaterThanOrEqual(3);
      await release(page);
    }
  });

  test('the current app tile keeps its inset ring and start bar while pressed', async ({ page }) => {
    const two = tile(page, 'two');
    await press(page, two);
    expect(await colourOf(two, 'backgroundColor')).toEqual(DEFAULT_PRESSED);
    expect(await two.evaluate((el) => getComputedStyle(el).boxShadow)).toContain('inset');
    expect(await two.evaluate((el) => getComputedStyle(el, '::before').width)).toBe('4px');
    await release(page);
  });
});

test('a disabled tile gets no pressed fill', async ({ page }) => {
  await gotoStory(page, 'navigation-applauncher--disabled-app');
  await page.mouse.move(0, 0);
  const disabled = page.locator('[data-rop-app-id][aria-disabled="true"]').first();
  const rest = await colourOf(disabled, 'backgroundColor');
  await press(page, disabled);
  expect(await colourOf(disabled, 'backgroundColor')).toEqual(rest);
  expect(await colourOf(disabled, 'backgroundColor')).not.toEqual(DEFAULT_PRESSED);
  await release(page);
});

// forced-colors: the pressed fill is not relied upon; the browser substitutes system colours, so the tile never
// shows the tint (and the primary border becomes a system colour too).
test('forced colors: the pressed tile does not rely on the tint fill', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await gotoStory(page, 'navigation-applauncher--apps');
  await page.mouse.move(0, 0);
  const one = tile(page, 'one');
  await press(page, one);
  const fill = await colourOf(one, 'backgroundColor');
  expect(fill).not.toEqual(DEFAULT_PRESSED);
  expect(fill).not.toEqual(OLD_BLUE_50);
  expect(await one.evaluate((el) => getComputedStyle(el).borderTopStyle)).not.toBe('none');
  await release(page);
});

// Smoke test 3: released outside the tile, the press ends without a click and the tile returns to rest.
test('released outside the tile, the tile returns to rest', async ({ page }) => {
  await gotoStory(page, 'navigation-applauncher--apps');
  await page.mouse.move(0, 0);
  const three = tile(page, 'three');
  const rest = await colourOf(three, 'backgroundColor');
  await press(page, three);
  expect(await colourOf(three, 'backgroundColor')).toEqual(DEFAULT_PRESSED);
  await release(page);
  await expect.poll(() => colourOf(three, 'backgroundColor')).toEqual(rest);
});
