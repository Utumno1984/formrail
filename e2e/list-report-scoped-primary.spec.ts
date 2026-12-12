import { expect, test, type Locator, type Page } from '@playwright/test';
import { expectNoA11yViolations } from './helpers/a11y';
import { expectPlayToPass, gotoStory } from './helpers/story';

// The row selection and the count flash (#293) are drawn with tints of --color-rop-primary, so they must
// follow a primary redeclared on a wrapper or on :root, not stay the default blue. A `play` function cannot
// prove hover or pressed (`userEvent.hover` does not trigger the CSS `:hover`, and `rop-hover` needs
// `(hover: hover) and (pointer: fine)`): the mouse here is Playwright's real one. Expected colours are
// computed independently of tokens.css, from the mix formula (8% / 16% / 50% of the primary on white).
const STORY = 'floorplans-list-report--selection-scoped-primary';
const NO_PLAY = 'floorplans-list-report--selection-scoped-primary-no-play';

type Rgb = [number, number, number];
const VIOLET: Rgb = [107, 63, 160]; // #6b3fa0, the wrapper of the story
const FOREST: Rgb = [31, 107, 58]; // #1f6b3a, dark, declared on :root
const YELLOW: Rgb = [255, 216, 77]; // #ffd84d, light, declared on :root
const BLUE: Rgb = [10, 110, 209]; // the default primary

/** `color-mix(in srgb, <base> <percent>%, white)`, in 8-bit channels. */
const tint = (base: Rgb, percent: number): Rgb =>
  base.map((c) => Math.round((c * percent) / 100 + (255 * (100 - percent)) / 100)) as Rgb;

type Property = 'backgroundColor' | 'borderTopColor';

/** A computed colour as 8-bit channels, whatever serialization the browser uses (rgb() or color(srgb ...)). */
function colour(target: Locator, property: Property = 'backgroundColor'): Promise<number[]> {
  return target.evaluate((el, prop) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.fillStyle = getComputedStyle(el)[prop];
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, property);
}

/** Within one 8-bit step per channel: the browser and the formula may round a half differently. */
async function expectColour(target: Locator, expected: Rgb, label: string, property?: Property): Promise<void> {
  const actual = await colour(target, property);
  actual.forEach((c, i) => expect(Math.abs(c - expected[i]!), `${label}: channel ${i} is ${c}, expected ${expected[i]}`).toBeLessThanOrEqual(1));
}

const table = (page: Page): Locator => page.getByRole('table', { name: 'Records' });
const selectedRow = (page: Page): Locator => table(page).locator('tbody tr[data-selected]').first();
const plainRow = (page: Page): Locator => table(page).locator('tbody tr:not([data-selected]):not([aria-hidden])').first();

/** Moves away before releasing, so the press never turns into a click. */
async function cancelPress(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

/** Rest, real mouse over, real mouse down on a row: the three fills of the selected row. */
async function expectRowStates(page: Page, base: Rgb): Promise<void> {
  const row = selectedRow(page);
  await expectColour(row, tint(base, 8), 'rest');
  await row.locator('td').nth(2).hover();
  await expectColour(row, tint(base, 16), 'hover');
  await page.mouse.down();
  await expectColour(row, tint(base, 16), 'pressed');
  await cancelPress(page);
  await expectColour(row, tint(base, 8), 'back to rest');
}

/**
 * The count is a small muted text and its flash a stronger grey: whatever the primary, every colour it takes from its
 * first appearance to rest is one of the two greys of the text (or a step between them).
 */
async function expectNeutralCountFlash(page: Page, rootPrimary?: string): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await gotoStory(page, NO_PLAY);
  if (rootPrimary) {
    await page.evaluate((value) => {
      document.querySelector<HTMLElement>('[data-testid="violet-scope"]')!.style.removeProperty('--color-rop-primary');
      document.documentElement.style.setProperty('--color-rop-primary', value);
    }, rootPrimary);
  }
  // A selection has the place of the count.
  await page.getByRole('button', { name: 'Clear selection' }).click();
  // A frame of the flash is easy to miss: the colours are read from the moment the count is there, with no transition.
  await page.addStyleTag({ content: '[data-rop-count] { transition: none !important; }' });
  await page.getByRole('searchbox', { name: 'Search' }).fill('Plan');
  await page.evaluate(() => {
    const w = window as unknown as { __seen: Record<string, string[]> };
    w.__seen = { flash: [], rest: [], box: [] };
    const tick = () => {
      const el = document.querySelector('[data-rop-count]');
      if (el) {
        const s = getComputedStyle(el);
        w.__seen[el.hasAttribute('data-changed') ? 'flash' : 'rest']!.push(s.color);
        w.__seen.box!.push(`${s.backgroundColor} ${s.borderWidth} ${s.borderTopColor}`);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.getByRole('searchbox', { name: 'Search' }).press('Enter');
  const count = page.locator('[data-rop-count]');
  await expect(count).toHaveCount(1);
  await expect(count).not.toHaveAttribute('data-changed');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __seen: { rest: string[] } }).__seen.rest.length)).toBeGreaterThan(1);
  const [seen, strong, rest, line] = await page.evaluate(() => {
    const colour = (token: string) => {
      const probe = document.createElement('div');
      probe.style.color = `var(${token})`;
      document.querySelector('[data-testid="violet-scope"]')!.append(probe);
      const out = getComputedStyle(probe).color;
      probe.remove();
      return out;
    };
    const { __seen: all } = window as unknown as { __seen: Record<string, string[]> };
    const unique = Object.fromEntries(Object.entries(all).map(([key, values]) => [key, [...new Set(values)]]));
    return [unique, colour('--color-rop-text'), colour('--color-rop-text-muted'), colour('--color-rop-border-subtle')] as const;
  });
  // no box: its one line is the one that closes the table, in the grey of the lines of the rows
  expect(seen).toEqual({ flash: [strong], rest: [rest], box: [`rgba(0, 0, 0, 0) 1px 0px 0px ${line}`] });
}

test.describe('Floorplans/List Report: selection follows a redeclared primary', () => {
  test.describe('on a wrapper', () => {
    test.use({ reducedMotion: 'reduce' });

    test.beforeEach(async ({ page }) => {
      await expectPlayToPass(page, STORY);
      await page.mouse.move(0, 0);
    });

    test('the story passes axe', async ({ page }) => {
      await expectNoA11yViolations(page);
    });

    test('selected row: rest, hover and pressed are tints of the scoped violet, never the default blue', async ({ page }) => {
      await expectRowStates(page, VIOLET);
      const blue = tint(BLUE, 8);
      const actual = await colour(selectedRow(page));
      expect(actual.some((c, i) => Math.abs(c - blue[i]!) > 1), 'not the blue family').toBe(true);
    });

    test('an unselected row keeps the neutral hover (the tint is only for the selection)', async ({ page }) => {
      const row = plainRow(page);
      await row.locator('td').nth(2).hover();
      const actual = await colour(row);
      // neutral grey-ish surface-subtle, not a violet tint
      expect(Math.abs(actual[0]! - actual[2]!)).toBeLessThan(12);
      await page.mouse.move(0, 0);
    });
  });

  test('count flash: neutral under a scoped primary too, like the rest of the count', async ({ page }) => {
    await expectNeutralCountFlash(page);
  });

  for (const [name, hex, base] of [
    ['dark forest', '#1f6b3a', FOREST],
    ['light yellow', '#ffd84d', YELLOW],
  ] as const) {
    test.describe(`primary declared on :root (${name})`, () => {
      test.use({ reducedMotion: 'reduce' });

      test.beforeEach(async ({ page }) => {
        await expectPlayToPass(page, NO_PLAY);
        // the wrapper stops redeclaring it: the page's :root is the only source of the primary
        await page.evaluate((value) => {
          document.querySelector<HTMLElement>('[data-testid="violet-scope"]')!.style.removeProperty('--color-rop-primary');
          document.documentElement.style.setProperty('--color-rop-primary', value);
        }, hex);
        await page.mouse.move(0, 0);
      });

      test('selected row: rest, hover and pressed follow the :root primary', async ({ page }) => {
        await expectRowStates(page, base);
      });

      test('count flash: neutral, the :root primary does not colour it', async ({ page }) => {
        await expectNeutralCountFlash(page, hex);
      });
    });
  }
});
