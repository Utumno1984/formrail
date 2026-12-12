import { expect, test, type Locator, type Page } from '@playwright/test';
import { colourOf, contrastRatio } from './helpers/colour';
import { optOutOfForcedColours } from './helpers/disabled-contract';
import { itemBand } from './helpers/focus-contract';
import { settleMotion } from './helpers/a11y';
import { expectPlayToPass } from './helpers/story';

// An item that stays reachable while unavailable, highlighted from the keyboard (#876, design principle 6): never blue nor
// red. One rule in internal/focus-ring.ts (FOCUS_RING_ITEM) for every family of items:
//
// | Family                                   | Reachable when disabled?            | Test                                   |
// |------------------------------------------|-------------------------------------|----------------------------------------|
// | Menu item with a reason                  | yes (`aria-disabled`, arrow keys)   | "Archive" below                        |
// | Menu item, danger, with a reason         | yes                                 | "Delete record" below                  |
// | Menu link item with a reason             | yes                                 | "Billing" below                        |
// | Select / Combobox / MultiSelect option   | no: the arrow keys skip it          | "a disabled option is never highlighted"|
// | Tab with a reason (`data-disabled`)      | yes (arrow keys), line on `::after` | "a tab unavailable with a reason"      |
//
// The line, whatever width a theme gives it (`--focus-rop-item-line`), and the bar are `--color-rop-disabled-content`;
// the fill is the neutral `--color-rop-surface-subtle` of the pointer highlight, on which the reason under the item stays
// at 4.5:1 or more. Forced colours: the line is `Highlight`, also in a region opted out of them.

const STATES = 'foundations-disabled-states--families';
const LINKS = 'overlays-menu--navigation-items-open';

/** The theme of Foundations/Theming that gives the highlighted item a line around it (and no bar). */
const LINE_THEME = '--focus-rop-item-line: 2px';

const setTheme = (page: Page, declarations: string) =>
  page.evaluate((css) => {
    document.documentElement.style.cssText += `;${css}`;
  }, declarations);

async function openStatesMenu(page: Page): Promise<void> {
  await expectPlayToPass(page, STATES);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Record actions' }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeFocused();
  await settleMotion(page);
}

/** Moves the highlight with ArrowDown until `item` has the focus, and checks it is a keyboard focus. */
async function reach(page: Page, item: Locator): Promise<void> {
  for (let i = 0; i < 6 && !(await item.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('ArrowDown');
  await expect(item).toBeFocused();
  expect(await item.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
}

interface ItemLook {
  outline: { style: string; width: number; colour: number[] };
  fill: number[];
  bar: number[] | null;
}

async function lookOf(item: Locator): Promise<ItemLook> {
  const outline = await item.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  const barShown = await item.evaluate((el) => {
    const after = getComputedStyle(el, '::after');
    return after.content !== 'none' && after.display !== 'none' && parseFloat(after.width) > 0;
  });
  return {
    outline: { ...outline, colour: await colourOf(item, 'outlineColor') },
    fill: await colourOf(item, 'backgroundColor'),
    bar: barShown ? await colourOf(item, 'backgroundColor', { pseudo: '::after' }) : null,
  };
}

const tokens = async (page: Page) => ({
  grey: await colourOf(page, '--color-rop-disabled-content'),
  neutral: await colourOf(page, '--color-rop-surface-subtle'),
  focus: await colourOf(page, '--color-rop-focus'),
  tint: await colourOf(page, '--color-rop-focus-item'),
  error: await colourOf(page, '--color-rop-error'),
});

/** What `Highlight` computes to as an outline colour in this browser. */
const highlight = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.outline = '2px solid Highlight';
    document.body.append(probe);
    const value = getComputedStyle(probe).outlineColor;
    probe.remove();
    return value;
  });

for (const theme of ['default', 'line'] as const) {
  test.describe(`an unavailable item highlighted from the keyboard, ${theme} theme`, () => {
    test('Menu: the item and the danger item are grey, on the neutral fill; an available one keeps the focus look', async ({ page }) => {
      await openStatesMenu(page);
      if (theme === 'line') await setTheme(page, LINE_THEME);
      const t = await tokens(page);
      // The available item first: the focus colours, which the unavailable ones must not take.
      const duplicate = page.getByRole('menuitem', { name: 'Duplicate' });
      const available = await lookOf(duplicate);
      expect(available.fill, 'available: the focus tint').toEqual(t.tint);
      if (theme === 'line') expect(available.outline, 'available: the line in the focus colour').toMatchObject({ style: 'solid', width: 2, colour: t.focus });
      else expect(available.bar, 'available: the bar in the focus colour').toEqual(t.focus);

      if (theme === 'default') {
        expect(await itemBand(duplicate)).toEqual({ band: true, bar: true });
        expect(await itemBand(duplicate, '--color-rop-disabled-content', '--color-rop-surface-subtle')).toEqual({ band: false, bar: false });
      }
      for (const name of ['Archive', 'Delete record']) {
        const item = page.getByRole('menuitem', { name });
        await reach(page, item);
        const look = await lookOf(item);
        expect(look.fill, `${name}: the neutral fill, not the focus tint`).toEqual(t.neutral);
        expect(look.fill, name).not.toEqual(t.tint);
        if (theme === 'line') {
          expect(look.outline, `${name}: the line of the theme, in the disabled grey`).toMatchObject({ style: 'solid', width: 2, colour: t.grey });
          expect(look.outline.colour, name).not.toEqual(t.focus);
          expect(look.outline.colour, name).not.toEqual(t.error);
        } else {
          expect(look.outline.width, `${name}: no line in the default theme`).toBe(0);
          expect(look.bar, `${name}: the bar in the disabled grey`).toEqual(t.grey);
          expect(look.bar, name).not.toEqual(t.focus);
          expect(look.bar, name).not.toEqual(t.error);
        }
        if (theme === 'default') {
          // The band helper of the focus contract tells the two looks apart: the grey bar on the neutral band, never the
          // focus ones (and, below, the reverse on the available item).
          expect(await itemBand(item, '--color-rop-disabled-content', '--color-rop-surface-subtle'), name).toEqual({ band: true, bar: true });
          expect(await itemBand(item), name).toEqual({ band: false, bar: false });
        }
        // The reason under the item: text the user must read, 4.5:1 or more on the fill it sits on.
        const reason = await colourOf(item.locator('[data-rop-menu-item-reason]'), 'color');
        const ratio = contrastRatio(reason, look.fill);
        expect(ratio, `${name}: the reason at ${ratio.toFixed(2)}:1 on the neutral fill`).toBeGreaterThanOrEqual(4.5);
      }
    });

    test('Menu link item: the same rule as an item', async ({ page }) => {
      await expectPlayToPass(page, LINKS);
      if (theme === 'line') await setTheme(page, LINE_THEME);
      const t = await tokens(page);
      await expect(page.getByRole('menu')).toBeVisible();
      await settleMotion(page);
      const billing = page.getByRole('menuitem', { name: 'Billing' });
      await reach(page, billing);
      const look = await lookOf(billing);
      expect(look.fill).toEqual(t.neutral);
      if (theme === 'line') expect(look.outline).toMatchObject({ style: 'solid', width: 2, colour: t.grey });
      else expect(look.bar).toEqual(t.grey);
      const reason = await colourOf(billing.locator('[data-rop-menu-item-reason]'), 'color');
      expect(contrastRatio(reason, look.fill)).toBeGreaterThanOrEqual(4.5);
    });
  });
}

for (const optOut of [false, true]) {
  test(`forced colours${optOut ? ', in a region opted out of them' : ''}: the line of an unavailable item is Highlight, never the grey`, async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await openStatesMenu(page);
    await setTheme(page, LINE_THEME);
    if (optOut) await optOutOfForcedColours(page);
    const archive = page.getByRole('menuitem', { name: 'Archive' });
    await reach(page, archive);
    const line = await archive.evaluate((el) => {
      const s = getComputedStyle(el);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth), colour: s.outlineColor, bar: getComputedStyle(el, '::after').display };
    });
    expect(line).toEqual({ style: 'solid', width: 2, colour: await highlight(page), bar: 'none' });
  });
}

test('a tab unavailable with a reason: the line in the disabled grey, no fill', async ({ page }) => {
  await expectPlayToPass(page, STATES);
  await page.keyboard.press('Escape');
  const overview = page.getByRole('tab', { name: 'Overview' });
  const history = page.getByRole('tab', { name: 'History' });
  await overview.focus();
  await page.keyboard.press('ArrowRight');
  await expect(history).toBeFocused();
  expect(await history.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
  const t = await tokens(page);
  expect(await colourOf(history, 'outlineColor', { pseudo: '::after' })).toEqual(t.grey);
  expect(await colourOf(history, 'backgroundColor', { alpha: true })).toEqual([0, 0, 0, 0]);
});

test('a disabled option of Select, Combobox and MultiSelect is never highlighted from the keyboard', async ({ page }) => {
  await expectPlayToPass(page, STATES);
  await page.keyboard.press('Escape');
  for (const name of ['Destination', 'Ship to market', 'Ship to regions']) {
    await page.getByRole('combobox', { name, exact: true }).focus();
    await page.keyboard.press('ArrowDown');
    const list = page.getByRole('listbox');
    await expect(list).toBeVisible();
    const germany = list.getByRole('option', { name: 'Germany (not served)' });
    await expect(germany).toHaveAttribute('aria-disabled', 'true');
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowDown');
      expect(await germany.evaluate((el) => el.matches(':is(:focus-visible,[data-rop-key-active])')), `${name}: step ${i}`).toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(list).toHaveCount(0);
  }
});
