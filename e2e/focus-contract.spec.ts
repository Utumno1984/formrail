import { test, type Page } from '@playwright/test';
import { expectForcedColoursLine, expectIndicator, expectNoIndicatorFromPointer, FOCUS_ROWS, type FocusRow } from './helpers/focus-contract';
import { gotoStory } from './helpers/story';

// One focus indicator across every component (design principle 6): the same four checks on every row of the table in
// e2e/helpers/focus-contract.ts. A new component that takes the focus adds a row there, not a spec of its own.

async function open(page: Page, row: FocusRow): Promise<void> {
  if (row.viewport) await page.setViewportSize(row.viewport);
  await gotoStory(page, row.story, row.args);
  await row.open?.(page);
}

for (const row of FOCUS_ROWS) {
  test.describe(row.name, () => {
    test('keyboard: the indicator of its family', async ({ page }) => {
      await open(page, row);
      await expectIndicator(page, row);
    });

    if (typeof row.pointer !== 'string') {
      test('pointer: no indicator', async ({ page }) => {
        await open(page, row);
        await expectNoIndicatorFromPointer(page, row);
      });
    }

    test('forced colours: a Highlight line', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' });
      await open(page, row);
      await expectForcedColoursLine(page, row);
    });

    if (row.sides) {
      test('RTL: the indicator of its family', async ({ page }) => {
        await open(page, row);
        await page.evaluate(() => (document.documentElement.dir = 'rtl'));
        await expectIndicator(page, row);
      });
    }
  });
}
