import { expect, test, type Page } from '@playwright/test';
import { expectFocusRingInside } from './helpers/geometry';
import { expectPlayToPass, gotoStory } from './helpers/story';

// Further negative and positive cases of `expectFocusRingInside` (#864), on top of the fixtures of
// `Internal/GeometryFixtures` (e2e/focus-indicator-helpers.spec.ts). Each case is mounted in the story canvas of an
// existing fixture (so the real tokens are loaded), replacing its markup; nothing is added to the published stories.
// The pixel side of the same cases is in e2e/visual/focus-contrast-qa.spec.ts.

const CSS = `
  .q-row { display: flex; align-items: center; gap: 12px; padding: 16px; background: #ffffff; }
  .q-btn {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
    height: 36px; padding: 0 12px; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
    color: #1d2d3e; font: 14px/1 sans-serif; white-space: nowrap;
  }
  .q-in:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-mouse-only:focus:not(:focus-visible) { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-wrap {
    box-sizing: border-box; display: inline-flex; align-items: center; height: 36px; padding: 0 8px;
    border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
  }
  .q-wrap input { all: unset; box-sizing: border-box; height: 30px; width: 140px; font: 14px/1 sans-serif; color: #1d2d3e; }
  .q-wrap:focus-within { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-wrap.q-out:focus-within { outline-offset: 2px; }
  .q-wrap.q-double input:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .q-field { display: grid; gap: 0; width: 220px; padding: 16px; background: #ffffff; font: 14px/20px sans-serif; color: #1d2d3e; }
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

/** Replaces the canvas of a fixture story with `html` (plus the shared CSS) and returns the `target` locator. */
async function mount(page: Page, html: string) {
  await gotoStory(page, 'internal-geometryfixtures--focus-inside-healthy');
  await page.evaluate(
    ({ css, markup }) => {
      const root = document.querySelector('#storybook-root')!;
      root.innerHTML = `<style>${css}</style>${markup}`;
    },
    { css: CSS, markup: html },
  );
  return page.getByTestId('target');
}

test.describe('expectFocusRingInside: further negatives', () => {
  test('fails: a ring drawn only on mouse focus (:focus:not(:focus-visible)) is absent from the keyboard', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><button type="button" class="q-btn q-mouse-only" data-testid="target">Focus me</button></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /expectFocusRingInside: the owner <button data-testid="target"> "Focus me" draws no focus indicator \(no visible outline or box-shadow/,
    );
  });

  test('fails: a -2px ring on an owner that an overflow: hidden ancestor cuts on the right', async ({ page }) => {
    const target = await mount(
      page,
      `<div style="padding: 16px; background: #ffffff">
         <div style="overflow: hidden; width: 80px">
           <button type="button" class="q-btn q-in" style="width: 140px" data-testid="target">Focus me please</button>
         </div>
       </div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /ring overlaps the right clip edge of the ancestor <div> "Focus me please" \(overflow hidden\/hidden\) by \d+\.\dpx \(overlapping it\); it needs at least 1px/,
    );
  });

  test('fails: a field wrapper with :focus-within, measured without its owner', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(
      /the owner <input data-testid="target" aria-label="Amount"> draws no focus indicator .*pass the element that draws the ring as `owner`/,
    );
  });

  test('passes: the same field wrapper with owner: wrapper', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expectFocusRingInside(target, { owner: page.getByTestId('wrapper') });
  });

  test('fails: a :focus-within wrapper whose input keeps its own ring', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap q-double" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the target draws its own focus indicator as well as the owner <label data-testid="wrapper">/,
    );
  });

  test('fails: a :focus-within wrapper ring drawn 2px outside', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-row"><label class="q-wrap q-out" data-testid="wrapper"><input aria-label="Amount" data-testid="target" /></label></div>`,
    );
    await expect(expectFocusRingInside(target, { owner: page.getByTestId('wrapper') })).rejects.toThrow(
      /the ring lies 4\.0px outside the border box of the owner <label data-testid="wrapper">/,
    );
  });

  test('fails: a field whose error message sits right under the control (no line-height room)', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p style="margin: 0; line-height: 1">Enter an email address</p></div>`,
    );
    await expect(expectFocusRingInside(target)).rejects.toThrow(/ring (?:overlaps the text "Enter an email address" by \d+\.\dpx|-?0\.\dpx from the text "Enter an email address") \((?:below|overlapping) it\); it needs at least 1px/);
  });
});

test.describe('expectFocusRingInside: no false red', () => {
  test('passes: an invalid field whose red border becomes a 2px red line, between its label and its error', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p>Enter an email address</p></div>`,
    );
    await expectFocusRingInside(target);
  });

  test('passes: the invalid field that becomes valid while focused keeps a ring and moves nothing', async ({ page }) => {
    const target = await mount(
      page,
      `<div class="q-field"><label for="q-e">Email</label><input id="q-e" aria-invalid="true" data-testid="target" /><p>Enter an email address</p></div>`,
    );
    await expectFocusRingInside(target);
    await target.evaluate((el) => el.removeAttribute('aria-invalid'));
    await expect(target).toHaveCSS('outline-color', 'rgb(10, 110, 209)');
    await expectFocusRingInside(target);
  });

  test('passes: the real stacked Fields with errors, given the inside ring of the standard (the line of #865)', async ({ page }) => {
    await expectPlayToPass(page, 'forms-field--stacked-fields-with-errors');
    // The ring the field family moves to (FOCUS_RING_INSET, FOCUS_RING_INSET_ERROR), applied over today's ring: the
    // label above, the reason, the help and the error below must leave it 1px of room.
    await page.addStyleTag({
      content: `input:focus-visible { outline: 2px solid var(--color-rop-focus) !important; outline-offset: -2px !important; }
        input[aria-invalid='true']:focus-visible { outline-color: var(--color-rop-error) !important; }`,
    });
    for (const name of ['Email', 'Account', 'Postal code', 'City']) {
      await expectFocusRingInside(page.getByRole('textbox', { name, exact: true }));
    }
  });

  for (const [width, height] of [
    [1280, 720],
    [375, 667],
  ] as const) {
    test(`Foundations/Focus samples pass at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await gotoStory(page, 'foundations-focus--keyboard-focus');
      const sample = (ring: string) => page.locator(`[data-ring="${ring}"]`);
      for (const ring of ['inset', 'inset-error', 'filled', 'filled-xs', 'inset-deep']) {
        await expectFocusRingInside(sample(ring));
      }
      await expectFocusRingInside(sample('outset'), { allowOutset: 2 });
      await expect(expectFocusRingInside(sample('outset'))).rejects.toThrow(/the ring lies 4\.0px outside the border box/);
    });
  }
});
