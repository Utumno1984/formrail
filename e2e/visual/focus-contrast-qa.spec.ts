import { expect, test, type Page } from '@playwright/test';
import { expectFocusContrastChange } from '../helpers/focus-contrast';
import { gotoStory } from '../helpers/story';

// Further negative and positive cases of the pixel check `expectFocusContrastChange` (#864), on top of
// e2e/visual/focus-contrast.spec.ts. It lives in e2e/visual/ so that it runs only in the `visual` job (pinned image).
// Each case is mounted in the canvas of an existing fixture story (the real tokens are loaded), replacing its markup.

const CSS = `
  .q-row { display: flex; align-items: center; gap: 12px; padding: 16px; background: #ffffff; }
  .q-btn {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
    height: 36px; padding: 0 12px; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
    color: #1d2d3e; font: 14px/1 sans-serif; white-space: nowrap;
  }
  .q-in:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-29:focus-visible { outline: 2px solid #989898; outline-offset: -2px; }
  .q-light { border-color: #c4cdd5; }
  .q-light:focus-visible { outline: 2px solid #c4cdd5; outline-offset: -2px; }
  .q-oklch:focus-visible { outline: 2px solid oklch(0.5 0.15 250 / 0); outline-offset: -2px; }
  .q-cell td { padding: 0; height: 36px; font: 14px/36px sans-serif; color: #1d2d3e; }
  .q-cell td:has(button:focus-visible) { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-cover { position: relative; display: block; height: 36px; background: #ffffff; }
  .q-cover button { all: unset; display: block; height: 36px; padding: 0 12px; }
  .q-field { display: grid; width: 220px; padding: 16px; background: #ffffff; font: 14px/20px sans-serif; color: #1d2d3e; }
  .q-field input {
    all: unset; box-sizing: border-box; height: 36px; padding: 0 8px; border: 1px solid #7b8fa5; border-radius: 8px;
    background: #ffffff; font: 14px/1 sans-serif;
  }
  .q-field input[aria-invalid='true'] { border-color: var(--color-rop-error); }
  .q-field input:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-field input[aria-invalid='true']:focus-visible { outline-color: var(--color-rop-error); }
  .q-field label { margin-bottom: 8px; }
  .q-field p { margin: 4px 0 0; color: var(--color-rop-error); }
`;

async function mount(page: Page, html: string) {
  await gotoStory(page, 'internal-geometryfixtures--focus-inside-healthy');
  await page.evaluate(
    ({ css, markup }) => {
      document.querySelector('#storybook-root')!.innerHTML = `<style>${css}</style>${markup}`;
    },
    { css: CSS, markup: html },
  );
  return page.getByTestId('target');
}

test.describe('expectFocusContrastChange: further negatives', () => {
  test('fails: a -2px ring at about 2.9:1 on white', async ({ page }) => {
    const target = await mount(page, `<div class="q-row"><button class="q-btn q-29" data-testid="target">Focus me</button></div>`);
    await expect(expectFocusContrastChange(target)).rejects.toThrow(
      /expectFocusContrastChange: no pixel changes with a contrast of at least 3:1 \(\d+ pixels change, the strongest by 2\.(8\d|9\d):1\)/,
    );
  });

  test('fails: a ring in the colour of a light border (about 1.6:1)', async ({ page }) => {
    const target = await mount(page, `<div class="q-row"><button class="q-btn q-light" data-testid="target">Focus me</button></div>`);
    await expect(expectFocusContrastChange(target)).rejects.toThrow(/no pixel changes with a contrast of at least 3:1 .*the strongest by 1\.[5-6]\d:1/);
  });

  test('fails: an outline whose colour is fully transparent (alpha 0 in oklch)', async ({ page }) => {
    const target = await mount(page, `<div class="q-row"><button class="q-btn q-oklch" data-testid="target">Focus me</button></div>`);
    await expect(expectFocusContrastChange(target)).rejects.toThrow(/nothing changes in the owner area when it gets the focus|no pixel changes with a contrast of at least 3:1/);
  });

  test('fails: a cell ring painted under a positioned child that covers the cell', async ({ page }) => {
    const target = await mount(
      page,
      `<div style="padding: 16px; background: #ffffff"><table class="q-cell" style="border-collapse: separate; border-spacing: 8px"><tr>
         <td>Alpha</td><td data-testid="cell"><div class="q-cover"><button data-testid="target">Sort</button></div></td><td>Gamma</td>
       </tr></table></div>`,
    );
    await expect(expectFocusContrastChange(target, { owner: page.getByTestId('cell') })).rejects.toThrow(/nothing changes in the owner area/);
  });

  test('fails: a ring cut by an ancestor with contain: paint', async ({ page }) => {
    const target = await mount(
      page,
      `<div style="padding: 16px; background: #ffffff"><div style="contain: paint; width: 80px">
         <button class="q-btn q-in" style="width: 140px" data-testid="target">Focus me please</button>
       </div></div>`,
    );
    await expect(expectFocusContrastChange(target)).rejects.toThrow(/do not go around the owner: they stop short of its edge \(right /);
  });
});

test.describe('expectFocusContrastChange: no false red', () => {
  test('passes: an invalid field whose 1px red border becomes a 2px red line', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p>Enter an email address</p></div>`,
    );
    await expectFocusContrastChange(target);
  });

  test('passes: a valid field whose grey border becomes the 2px focus line', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" data-testid="target" /><p>&nbsp;</p></div>`,
    );
    await expectFocusContrastChange(target);
  });

  test('passes: every sample of Foundations/Focus', async ({ page }) => {
    await gotoStory(page, 'foundations-focus--keyboard-focus');
    for (const ring of ['inset', 'inset-error', 'filled', 'filled-xs', 'inset-deep', 'outset']) {
      await expectFocusContrastChange(page.locator(`[data-ring="${ring}"]`));
    }
  });
});
