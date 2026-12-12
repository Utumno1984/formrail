import { expect, test } from '@playwright/test';
import {
  DISABLED_ROWS,
  expectDisabledColours,
  expectDisabledFocusLine,
  expectForcedColours,
  expectFullOpacity,
  openRow,
  optOutOfForcedColours,
  systemColour,
} from './helpers/disabled-contract';
import { expectPlayToPass } from './helpers/story';

// The disabled contract (#876): every disabled control, one row each (e2e/helpers/disabled-contract.ts), and the same
// checks for all of them. (a) its colours are the disabled tokens of its family; (b) nothing on it or above it has an
// opacity; (c) with forced colours, its content and borders are `GrayText` and its fill a system one; (d) a focusable one
// draws its focus line in the disabled grey, `Highlight` with forced colours.

test.use({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });

for (const row of DISABLED_ROWS) {
  test.describe(row.name, () => {
    test('(a) the colours are the disabled tokens of its family', async ({ page }) => {
      const target = await openRow(page, row);
      await expectDisabledColours(page, row, target);
    });

    test('(b) full opacity on the control and every ancestor', async ({ page }) => {
      const target = await openRow(page, row);
      await expectFullOpacity(row, target);
    });

    test('(c) forced colours: GrayText content and borders, a system fill', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      const target = await openRow(page, row);
      await expectForcedColours(page, row, target);
    });

    if (row.focusable) {
      test('(d) the keyboard focus line is the disabled grey', async ({ page }) => {
        const target = await openRow(page, row);
        await expectDisabledFocusLine(page, row, target, false);
      });

      test('(d) forced colours: the keyboard focus line is Highlight', async ({ page }) => {
        await page.emulateMedia({ forcedColors: 'active' });
        const target = await openRow(page, row);
        await expectDisabledFocusLine(page, row, target, true);
      });

      // With `forced-color-adjust: auto` Chromium replaces an author outline colour that is not a system colour, so the
      // test above passes whatever the forced-colors rule of the line says. A page region opted out of the system
      // colours (`forced-color-adjust: none`, inherited) keeps the author colours: there the line is `Highlight` only
      // because the component says so, never the disabled grey of the light theme.
      if (!row.bar) {
        test('(d) forced colours, in a region with forced-color-adjust: none: the focus line is still Highlight', async ({ page }) => {
          await page.emulateMedia({ forcedColors: 'active' });
          const target = await openRow(page, row);
          await optOutOfForcedColours(page);
          await expectDisabledFocusLine(page, row, target, true);
        });
      }
    }
  });
}

test('forced colours: a checked Checkbox under the pointer keeps its box filled (Highlight), never empty', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await expectPlayToPass(page, 'foundations-disabled-states--families');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  const box = page.locator('#storybook-root').getByRole('checkbox', { name: 'Invoiced', exact: true });
  const highlight = await systemColour(page, 'Highlight');
  const fill = () => box.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.mouse.move(0, 0);
  expect(await fill(), 'at rest').toBe(highlight);
  await box.locator('xpath=ancestor::label[1]').hover();
  expect(await fill(), 'under the pointer').toBe(highlight);
  await page.mouse.down();
  expect(await fill(), 'pressed').toBe(highlight);
  await page.mouse.up();
});
